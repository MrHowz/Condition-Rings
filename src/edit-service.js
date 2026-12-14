import OBR from '@owlbear-rodeo/sdk';
import { EDIT, RESULT, applyEdit, createQueue } from './edits.js';
import { createOrder, EditQueueTimeout } from './edit-order.js';
import { canEditToken } from './model.js';

export const BATCH_EDIT = EDIT + '/batch-op';
export const BATCH_RESULT = RESULT + '/batch-op';

const laneCache = new Map();

function fallbackLane(tokenId) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < tokenId.length; i++) {
    const ch = tokenId.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca77) >>> 0;
  }
  return `${h1}.${h2}`;
}

async function laneFor(tokenId) {
  const cached = laneCache.get(tokenId);
  if (cached) return cached;
  let lane;
  if (globalThis.crypto?.subtle?.digest) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tokenId));
    lane = Array.from(new Uint8Array(hash, 0, 16)).join('.');
  } else {
    lane = fallbackLane(tokenId);
  }
  if (laneCache.size >= 1024) laneCache.delete(laneCache.keys().next().value);
  laneCache.set(tokenId, lane);
  return lane;
}

export function registerEdits(context, previewEffects) {
  const queue = createQueue();
  const recent = new Map();
  const recentBatches = new Map();
  const channel = EDIT + '/order';
  const peers = new Set();
  const mutedPeers = new Map();
  const knownParty = new Set();
  let announced = false;
  let lastReannounce = 0;
  const hello = EDIT + '/online';
  const announce = (request) => OBR.broadcast.sendMessage(hello, { request }, { destination: 'REMOTE' }).catch(console.warn);
  OBR.broadcast.onMessage(hello, ({ connectionId, data }) => {
    if (!connectionId || connectionId === context().self) return;
    peers.add(connectionId);
    mutedPeers.delete(connectionId);
    if (data?.request) void announce(false);
  });

  // Only coordinate through a responsive client currently in the room.
  const leader = () => {
    const { gms = [], self, party } = context();
    if (!self) return undefined;
    const active = new Set(party.map((p) => p.connectionId));
    const now = Date.now();
    const alive = (id) => active.has(id) && peers.has(id) && !(mutedPeers.get(id) > now);
    const activeGm = gms.find((id) => id === self || alive(id));
    if (activeGm) return activeGm;
    const others = party.map((p) => p.connectionId).filter((id) => id !== self && alive(id));
    return others.length ? [self, ...others].sort()[0] : undefined;
  };

  const order = createOrder(
    (data) => OBR.broadcast.sendMessage(channel, data, { destination: 'REMOTE' }),
    () => context().self,
    leader,
    {
      onUnresponsive(id) {
        if (!id || id === context().self) return;
        peers.delete(id);
        mutedPeers.set(id, Date.now() + 30000);
        const now = Date.now();
        if (now - lastReannounce > 5000) {
          lastReannounce = now;
          void announce(true);
        }
      },
    },
  );
  OBR.broadcast.onMessage(channel, event => {
    const { data, connectionId } = event;
    if (connectionId && connectionId !== context().self) {
      mutedPeers.delete(connectionId);
      // A peer may have joined before our online listener was ready.
      if (!peers.has(connectionId) && context().party.some(p => p.connectionId === connectionId)) {
        peers.add(connectionId);
      }
    }
    order.receive(event);
  });

  function syncPeers() {
    const { self, party } = context();
    const active = new Set(party.map((p) => p.connectionId));
    for (const id of peers) {
      if (!active.has(id)) peers.delete(id);
    }
    for (const id of mutedPeers.keys()) {
      if (!active.has(id)) mutedPeers.delete(id);
    }
    let joined = false;
    for (const id of active) {
      if (id !== self && !knownParty.has(id)) joined = true;
    }
    knownParty.clear();
    for (const id of active) knownParty.add(id);
    if (!self) return;
    if (!announced) {
      announced = true;
      void announce(true);
    } else if (joined) {
      void announce(false);
    }
  }

  function reportTimeout(results, version) {
    if (context().version !== version || !results.some(result => result.timeout)) return;
    void OBR.notification.show(
      'Condition Rings รอคิวบันทึกเกินเวลา บางสถานะยังไม่ได้บันทึก กรุณาลองอีกครั้ง', 'ERROR'
    ).catch(console.warn);
  }

  async function save(op, version, previous) {
    const current = () => context().ready && version === context().version;
    if (!current()) throw new Error('Scene changed');
    let [token] = await OBR.scene.items.getItems([op.tokenId]);
    if (previous && token && token.metadata[EDIT] !== previous) {
      for (const delay of [25, 50, 100, 200, 400]) {
        await new Promise((resolve) => setTimeout(resolve, delay));
        if (!current()) throw new Error('Scene changed');
        [token] = await OBR.scene.items.getItems([op.tokenId]);
        if (token?.metadata[EDIT] === previous) break;
      }
    }
    const { role } = context();
    if (!current() || !canEditToken(token, { role })) {
      throw new Error('Token unavailable or read only');
    }
    const next = { ...token, metadata: { ...token.metadata } };
    const affected = applyEdit(next, op);
    const committed = next.metadata[EDIT] === op.key && token.metadata[EDIT] !== op.key;
    if (committed) {
      await OBR.scene.items.updateItems([token], ([draft]) => { draft.metadata = next.metadata; });
    }
    return { ok: true, affected, committed };
  }

  async function saveSingle(op, version, deadline) {
    try {
      if (Date.now() >= deadline || context().version !== version) throw new Error('Expired edit');
      const lane = await laneFor(op.tokenId);
      return await order.run(lane, op.key, (previous) => {
        if (Date.now() >= deadline) throw new Error('Expired edit');
        return save(op, version, previous);
      });
    } catch (error) {
      console.error('Condition Rings', error);
      return { ok: false, key: op.key, timeout: error instanceof EditQueueTimeout };
    }
  }

  function runSingleOp(op, version, deadline) {
    return queue(op.tokenId, () => saveSingle(op, version, deadline));
  }

  // Coalesce multi-token batch edits into a single scene getItems + updateItems roundtrip
  // when this client coordinates (GM or solo). Falls back to per-token ordering for remote leaders.
  async function runBatchOps(ops, version, deadline) {
    const coordinator = leader();
    const uniqueTokenIds = new Set(ops.map((op) => op.tokenId));
    if ((coordinator && coordinator !== context().self) || uniqueTokenIds.size !== ops.length) {
      const results = await Promise.all(ops.map(async (op) => ({
        ...(await runSingleOp(op, version, deadline)),
        key: op.key,
        tokenId: op.tokenId,
      })));
      return results;
    }

    return queue([...uniqueTokenIds], () => saveBatch(ops, version, deadline, coordinator));
  }

  async function saveBatch(ops, version, deadline, coordinator) {
    const withLanes = await Promise.all(ops.map(async (op) => ({ op, lane: await laneFor(op.tokenId) })));
    const uniqueLanes = new Set(withLanes.map((entry) => entry.lane));
    if (uniqueLanes.size !== ops.length) {
      const results = await Promise.all(ops.map(async (op) => ({
        ...(await saveSingle(op, version, deadline)),
        key: op.key,
        tokenId: op.tokenId,
      })));
      return results;
    }
    // Acquire lanes in strict sorted order to guarantee freedom from deadlock.
    const sorted = [...withLanes].sort((a, b) => a.lane.localeCompare(b.lane));
    const byToken = new Map(sorted.map(entry => [entry.op.tokenId, entry]));
    const previousByKey = new Map();
    const resultByKey = new Map();

    const executeBatch = async () => {
      const current = () => context().ready && version === context().version;
      if (!current() || Date.now() >= deadline) {
        for (const { op } of sorted) resultByKey.set(op.key, { ok: false, key: op.key, tokenId: op.tokenId });
        return;
      }

      const uniqueIds = [...new Set(sorted.map(({ op }) => op.tokenId))];
      const fetched = await OBR.scene.items.getItems(uniqueIds);
      const tokenMap = new Map(fetched.map((item) => [item.id, item]));

      // Wait briefly only for any token whose preceding remote receipt hasn't replicated yet.
      const staleIds = sorted
        .filter(({ op }) => {
          const prev = previousByKey.get(op.key);
          const tok = tokenMap.get(op.tokenId);
          return prev && tok && tok.metadata[EDIT] !== prev;
        })
        .map(({ op }) => op.tokenId);

      if (staleIds.length) {
        let pendingIds = [...new Set(staleIds)];
        for (const delay of [25, 50, 100, 200, 400]) {
          await new Promise((resolve) => setTimeout(resolve, delay));
          if (!current()) break;
          const refreshed = await OBR.scene.items.getItems(pendingIds);
          for (const item of refreshed) tokenMap.set(item.id, item);
          pendingIds = pendingIds.filter((id) => {
            const entry = byToken.get(id);
            const prev = entry && previousByKey.get(entry.op.key);
            const tok = tokenMap.get(id);
            return prev && tok && tok.metadata[EDIT] !== prev;
          });
          if (!pendingIds.length) break;
        }
      }

      if (!current()) {
        for (const { op } of sorted) resultByKey.set(op.key, { ok: false, key: op.key, tokenId: op.tokenId });
        return;
      }

      const tokensToWrite = [];
      const nextMetadata = new Map();
      const { role } = context();

      for (const { op } of sorted) {
        const token = tokenMap.get(op.tokenId);
        if (!token || !canEditToken(token, { role })) {
          resultByKey.set(op.key, { ok: false, key: op.key, tokenId: op.tokenId });
          continue;
        }
        const next = { ...token, metadata: { ...token.metadata } };
        const affected = applyEdit(next, op);
        const committed = next.metadata[EDIT] === op.key && token.metadata[EDIT] !== op.key;
        if (committed) {
          tokensToWrite.push(token);
          nextMetadata.set(token.id, next.metadata);
          tokenMap.set(token.id, next);
        }
        resultByKey.set(op.key, { ok: true, affected, committed, key: op.key, tokenId: op.tokenId });
      }

      if (tokensToWrite.length) {
        try {
          await OBR.scene.items.updateItems(tokensToWrite, (drafts) => {
            for (const draft of drafts) {
              const meta = nextMetadata.get(draft.id);
              if (meta) draft.metadata = meta;
            }
          });
        } catch (error) {
          console.error('Condition Rings batch write', error);
          for (const token of tokensToWrite) {
            const entry = byToken.get(token.id);
            if (entry) resultByKey.set(entry.op.key, { ok: false, key: entry.op.key, tokenId: token.id });
          }
          return;
        }
      }

    };

    const acquireNext = (index) => {
      if (index >= sorted.length) return executeBatch();
      const { op, lane } = sorted[index];
      return order.run(lane, op.key, async (previous) => {
        previousByKey.set(op.key, previous);
        await acquireNext(index + 1);
        return resultByKey.get(op.key) ?? { committed: false };
      });
    };

    try {
      await acquireNext(0);
    } catch (error) {
      console.error('Condition Rings batch', error);
    }

    return ops.map((op) => resultByKey.get(op.key) ?? { ok: false, key: op.key, tokenId: op.tokenId });
  }

  OBR.broadcast.onMessage(EDIT, ({ data: op, connectionId }) => {
    const { self, version } = context();
    if (!self || connectionId !== self || typeof op?.key !== 'string' || typeof op.tokenId !== 'string') return;
    if (!recent.has(op.key)) {
      const deadline = Date.now() + 13500;
      const task = runSingleOp(op, version, deadline);
      previewEffects([op], task.then(result => new Map([[op.key, result]])));
      void task.then((result) => {
        reportTimeout([result], version);
      });
      recent.set(op.key, task);
      if (recent.size > 128) recent.delete(recent.keys().next().value);
    }
    void recent.get(op.key).then((result) =>
      OBR.broadcast.sendMessage(RESULT, { ...result, key: op.key }, { destination: 'LOCAL' })).catch(console.warn);
  });

  OBR.broadcast.onMessage(BATCH_EDIT, ({ data, connectionId }) => {
    const { self, version } = context();
    if (!self || connectionId !== self || typeof data?.batchKey !== 'string' || !Array.isArray(data.ops)) return;
    const ops = data.ops.filter((op) => typeof op?.key === 'string' && typeof op.tokenId === 'string');
    if (!ops.length) return;
    if (!recentBatches.has(data.batchKey)) {
      const deadline = Date.now() + 13500;
      const task = runBatchOps(ops, version, deadline);
      void task.then(results => reportTimeout(results, version)).catch(console.warn);
      previewEffects(ops, task.then(results => new Map(results.map(result => [result.key, result]))));
      recentBatches.set(data.batchKey, task);
      if (recentBatches.size > 64) recentBatches.delete(recentBatches.keys().next().value);
    }
    void recentBatches.get(data.batchKey).then((results) =>
      OBR.broadcast.sendMessage(BATCH_RESULT, { batchKey: data.batchKey, results }, { destination: 'LOCAL' })).catch(console.warn);
  });

  return syncPeers;
}

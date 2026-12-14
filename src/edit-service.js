import OBR from '@owlbear-rodeo/sdk';
import { EDIT, RESULT, applyEdit, createQueue } from './edits.js';
import { createOrder } from './edit-order.js';
import { canEditToken, MARKER_KEY, MARKER_CONDITION_KEY } from './model.js';
import { markerChanges, markerItem, tokenMarkers } from './map-markers.js';

// With a GM present the existing scene reconciler owns all shared badges.
async function playerBadges(token, permissions, current, layout) {
  const allow = action => permissions.includes('ATTACHMENT_' + action);
  if (!['CREATE', 'UPDATE', 'DELETE'].some(allow)) return;
  const [dpi, items] = await Promise.all([
    OBR.scene.grid.getDpi(), OBR.scene.items.getItemAttachments([token.id]),
  ]);
  const desired = new Map(tokenMarkers(token, dpi, undefined, layout).map(m => [m.status.id, m]));
  const remove = [], update = [];
  for (const item of items) {
    if (item.type !== 'IMAGE' || item.layer !== 'ATTACHMENT' || item.attachedTo !== token.id
      || item.metadata?.[MARKER_KEY] !== true) continue;
    const id = item.metadata[MARKER_CONDITION_KEY];
    const marker = desired.get(id);
    if (!marker) remove.push(item.id);
    else if (Object.keys(markerChanges(item, marker)).length) update.push(item);
    desired.delete(id);
  }
  const add = allow('CREATE') ? await Promise.all([...desired.values()].map(markerItem)) : [];
  if (!current()) return;
  const writes = [];
  if (add.length) writes.push(OBR.scene.items.addItems(add));
  if (remove.length && allow('DELETE')) writes.push(OBR.scene.items.deleteItems(remove));
  if (update.length && allow('UPDATE')) {
    const markers = new Map(tokenMarkers(token, dpi, undefined, layout).map(m => [m.status.id, m]));
    writes.push(OBR.scene.items.updateItems(update, drafts => {
      for (const item of drafts) Object.assign(item, markerChanges(item, markers.get(item.metadata[MARKER_CONDITION_KEY])));
    }));
  }
  await Promise.all(writes);
}

// A temporary, non-interactive badge is visible only to the originating
// client. It never participates in the shared marker or effect indexes.
function previewBadge(op, context, previews) {
  const { token, dpi, version, ready, hasBadge, roomIcons, iconsReady } = context(op.tokenId, op.id);
  if (!ready || !token || hasBadge || !iconsReady) return;
  const next = { ...token, metadata: { ...token.metadata } };
  for (const pending of previews.values()) {
    if (pending.op.tokenId === op.tokenId) applyEdit(next, pending.op);
  }
  if (!applyEdit(next, op).length) return;
  const marker = tokenMarkers(next, dpi, undefined, roomIcons).find(m => m.status.id === op.id);
  if (!marker) return;
  let stopped = false;
  const id = crypto.randomUUID();
  const added = markerItem(marker).then(async item => {
    if (stopped || version !== context().version) return false;
    await OBR.scene.local.addItems([{ ...item, id, disableHit: true }]);
    return true;
  }).catch(error => { console.warn('Preview unavailable', error); return false; });
  return async () => {
    stopped = true;
    if (await added && version === context().version) await OBR.scene.local.deleteItems([id]);
  };
}

export function registerEdits(context) {
  const previews = new Map();
  function stopPreview(key) {
    const preview = previews.get(key);
    if (!preview) return;
    previews.delete(key);
    clearTimeout(preview.timer);
    void preview.stop().catch(console.warn);
  }
  const queue = createQueue();
  const recent = new Map();
  const channel = EDIT + '/order';
  const peers = new Set();
  const hello = EDIT + '/online';
  const announce = request => OBR.broadcast.sendMessage(hello, { request }, { destination: 'REMOTE' }).catch(console.warn);
  OBR.broadcast.onMessage(hello, ({ connectionId, data }) => {
    if (!connectionId || connectionId === context().self) return;
    peers.add(connectionId);
    if (data?.request) void announce(false);
  });
  void announce(true);
  // Only coordinate through a player who has actually loaded this version.
  const leader = () => {
    const { leader: gm, self, party } = context();
    if (gm && (gm === self || peers.has(gm))) return gm;
    const others = party.map(p => p.connectionId).filter(id => id !== self && peers.has(id));
    return others.length ? [self, ...others].sort()[0] : undefined;
  };
  const order = createOrder(data => OBR.broadcast.sendMessage(channel, data, { destination: 'REMOTE' }),
    () => context().self, leader);
  OBR.broadcast.onMessage(channel, order.receive);

  async function save(op, version, previous) {
    const coordinator = leader();
    const current = () => context().ready && version === context().version && coordinator === leader();
    if (!current()) throw new Error('Scene changed');
    let [[token], permissions, role] = await Promise.all([
      OBR.scene.items.getItems([op.tokenId]), OBR.room.getPermissions(), OBR.player.getRole(),
    ]);
    if (previous && token && token.metadata[EDIT] !== previous) {
      for (const delay of [25, 50, 100, 200, 400, 800]) {
        await new Promise(resolve => setTimeout(resolve, delay));
        if (!current()) throw new Error('Scene changed');
        [token] = await OBR.scene.items.getItems([op.tokenId]);
        if (token?.metadata[EDIT] === previous) break;
      }
      if (token?.metadata[EDIT] !== previous) throw new Error('Scene has not caught up');
      [permissions, role] = await Promise.all([OBR.room.getPermissions(), OBR.player.getRole()]);
    }
    if (!current() || !canEditToken(token, { id: OBR.player.id, role }, permissions)) {
      throw new Error('Token unavailable or read only');
    }
    const next = { ...token, metadata: { ...token.metadata } };
    const affected = applyEdit(next, op);
    const committed = next.metadata[EDIT] === op.key && token.metadata[EDIT] !== op.key;
    if (committed) {
      await OBR.scene.items.updateItems([token], ([draft]) => { draft.metadata = next.metadata; });
    }
    if (current() && role === 'PLAYER' && !context().leader && context().iconsReady) {
      const layout = context().roomIcons;
      try { await playerBadges(next, permissions, () => current() && !context().leader && context().roomIcons === layout, layout); }
      catch (error) { console.warn('Badge update deferred until GM returns', error); }
    }
    return { ok: true, affected, committed };
  }

  OBR.broadcast.onMessage(EDIT, ({ data: op, connectionId }) => {
    const { self, version } = context();
    if (!self || connectionId !== self || typeof op?.key !== 'string' || typeof op.tokenId !== 'string') return;
    if (!recent.has(op.key)) {
      const badgeKey = op.tokenId + '/' + op.id;
      if (op.kind === 'clear') {
        for (const [key, preview] of previews) if (preview.op.tokenId === op.tokenId) stopPreview(key);
      }
      if (op.kind === 'set') {
        stopPreview(badgeKey);
        if (op.enabled) {
          const stop = previewBadge(op, context, previews);
          if (stop) previews.set(badgeKey, { op, stop, timer: setTimeout(() => stopPreview(badgeKey), 3500) });
        }
      }
      const deadline = Date.now() + 13500;
      const task = queue(op.tokenId, async () => {
        if (Date.now() >= deadline || context().version !== version) throw new Error('Expired edit');
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(op.tokenId));
        const lane = Array.from(new Uint8Array(hash, 0, 16)).join('.');
        return order.run(lane, op.key, previous => {
          if (Date.now() >= deadline) throw new Error('Expired edit');
          return save(op, version, previous);
        });
      }).catch(error => {
        console.error('Condition Rings', error);
        return { ok: false };
      });
      void task.then(result => {
        if (previews.get(badgeKey)?.op === op && (!result.ok || !result.committed)) stopPreview(badgeKey);
      });
      recent.set(op.key, task);
      if (recent.size > 128) recent.delete(recent.keys().next().value);
    }
    void recent.get(op.key).then(result =>
      OBR.broadcast.sendMessage(RESULT, { ...result, key: op.key }, { destination: 'LOCAL' })).catch(console.warn);
  });
  return () => {
    for (const [key, { op }] of previews) {
      const { ready, hasBadge, token } = context(op.tokenId, op.id);
      if (!ready || !token || hasBadge) stopPreview(key);
    }
  };
}

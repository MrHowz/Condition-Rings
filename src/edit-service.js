import OBR from '@owlbear-rodeo/sdk';
import { EDIT, RESULT, applyEdit, createQueue } from './edits.js';
import { canEditToken } from './model.js';

export const BATCH_EDIT = EDIT + '/batch-op';
export const BATCH_RESULT = RESULT + '/batch-op';

export function registerEdits(context, previewEffects) {
  const queue = createQueue();
  const recent = new Map();
  const recentBatches = new Map();

  async function save(op, version) {
    const current = () => context().ready && version === context().version;
    if (!current()) throw new Error('Scene changed');
    const [token] = await OBR.scene.items.getItems([op.tokenId]);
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
      return await save(op, version);
    } catch (error) {
      console.error('Condition Rings', error);
      return { ok: false, key: op.key };
    }
  }

  function runSingleOp(op, version, deadline) {
    return queue(op.tokenId, () => saveSingle(op, version, deadline));
  }

  async function saveBatch(ops, version, deadline) {
    const current = () => context().ready && version === context().version;
    const resultByKey = new Map();
    if (!current() || Date.now() >= deadline) {
      return ops.map((op) => ({ ok: false, key: op.key, tokenId: op.tokenId }));
    }

    const uniqueIds = [...new Set(ops.map((op) => op.tokenId))];
    let fetched;
    try {
      fetched = await OBR.scene.items.getItems(uniqueIds);
    } catch (error) {
      console.error('Condition Rings batch read', error);
      return ops.map((op) => ({ ok: false, key: op.key, tokenId: op.tokenId }));
    }
    if (!current() || Date.now() >= deadline) {
      return ops.map((op) => ({ ok: false, key: op.key, tokenId: op.tokenId }));
    }

    const tokenMap = new Map(fetched.map((item) => [item.id, item]));
    const tokensToWrite = [];
    const nextMetadata = new Map();
    const opByToken = new Map();
    const { role } = context();

    for (const op of ops) {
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
        opByToken.set(token.id, op);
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
        if (tokensToWrite.length > 1 && current() && Date.now() < deadline) {
          // If one token in a mixed batch lacks room permission, still commit the rest.
          await Promise.all(tokensToWrite.map(async (token) => {
            const op = opByToken.get(token.id);
            if (!op) return;
            try {
              const meta = nextMetadata.get(token.id);
              await OBR.scene.items.updateItems([token], ([draft]) => { draft.metadata = meta; });
            } catch (itemError) {
              console.error('Condition Rings batch item write', itemError);
              resultByKey.set(op.key, { ok: false, key: op.key, tokenId: token.id });
            }
          }));
        } else {
          console.error('Condition Rings batch write', error);
          for (const token of tokensToWrite) {
            const op = opByToken.get(token.id);
            if (op) resultByKey.set(op.key, { ok: false, key: op.key, tokenId: token.id });
          }
        }
      }
    }

    return ops.map((op) => resultByKey.get(op.key) ?? { ok: false, key: op.key, tokenId: op.tokenId });
  }

  function runBatchOps(ops, version, deadline) {
    const uniqueTokenIds = new Set(ops.map((op) => op.tokenId));
    if (uniqueTokenIds.size !== ops.length) {
      return Promise.all(ops.map(async (op) => ({
        ...(await runSingleOp(op, version, deadline)),
        key: op.key,
        tokenId: op.tokenId,
      })));
    }
    return queue([...uniqueTokenIds], () => saveBatch(ops, version, deadline));
  }

  OBR.broadcast.onMessage(EDIT, ({ data: op, connectionId }) => {
    const { self, version } = context();
    if (!self || connectionId !== self || typeof op?.key !== 'string' || typeof op.tokenId !== 'string') return;
    if (!recent.has(op.key)) {
      const deadline = Date.now() + 13500;
      const task = runSingleOp(op, version, deadline);
      previewEffects([op], task.then(result => new Map([[op.key, result]])));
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
      previewEffects(ops, task.then(results => new Map(results.map(result => [result.key, result]))));
      recentBatches.set(data.batchKey, task);
      if (recentBatches.size > 64) recentBatches.delete(recentBatches.keys().next().value);
    }
    void recentBatches.get(data.batchKey).then((results) =>
      OBR.broadcast.sendMessage(BATCH_RESULT, { batchKey: data.batchKey, results }, { destination: 'LOCAL' })).catch(console.warn);
  });
}

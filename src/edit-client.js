import OBR from '@owlbear-rodeo/sdk';
import { EDIT, RESULT, projected } from './edits.js';

const BATCH_EDIT = EDIT + '/batch-op';
const BATCH_RESULT = RESULT + '/batch-op';

// Popovers can close while writes are pending. The background owns the queue.
export function editClient(getToken, setToken, redraw) {
  const pending = new Map();
  function track(op) {
    const list = pending.get(op.tokenId);
    if (list) list.push(op);
    else pending.set(op.tokenId, [op]);
  }

  function forget(op) {
    const list = pending.get(op.tokenId);
    if (!list) return;
    const index = list.indexOf(op);
    if (index >= 0) list.splice(index, 1);
    if (!list.length) pending.delete(op.tokenId);
  }
  let generation = 0;
  const replies = new Map();
  const batchReplies = new Map();
  let subscribed = false;

  function ensureSubscribed() {
    if (subscribed) return;
    OBR.broadcast.onMessage(RESULT, ({ data }) => replies.get(data?.key)?.(data));
    OBR.broadcast.onMessage(BATCH_RESULT, ({ data }) => batchReplies.get(data?.batchKey)?.(data));
    subscribed = true;
  }

  function reset() {
    generation++;
    pending.clear();
  }

  async function submit(change, tokenId = getToken()?.id) {
    const op = { ...change, tokenId, key: crypto.randomUUID() };
    const version = generation;
    track(op);
    let timer;
    try {
      const reply = await new Promise((resolve, reject) => {
        ensureSubscribed();
        replies.set(op.key, resolve);
        timer = setTimeout(() => reject(new Error('No edit acknowledgement')), 15000);
        OBR.broadcast.sendMessage(EDIT, op, { destination: 'LOCAL' }).catch(reject);
        redraw();
      });
      if (!reply.ok) throw new Error('Edit rejected');
      return { ...reply, key: op.key };
    } finally {
      clearTimeout(timer);
      replies.delete(op.key);
      forget(op);
      const snapshot = getToken(tokenId);
      if (version === generation && snapshot?.id === tokenId && snapshot.metadata?.[EDIT] !== op.key) {
        try {
          const [fresh] = await OBR.scene.items.getItems([tokenId]);
          if (version === generation && snapshot === getToken(tokenId)) setToken(fresh, tokenId);
        } catch (error) { console.warn('Condition Rings refresh', error); }
      }
      if (version === generation) redraw();
    }
  }

  async function submitBatch(tasks) {
    const batchKey = crypto.randomUUID();
    const ops = tasks.map(({ change, tokenId }) => ({ ...change, tokenId, key: crypto.randomUUID() }));
    const version = generation;
    for (const op of ops) track(op);
    let timer;
    try {
      const reply = await new Promise((resolve, reject) => {
        ensureSubscribed();
        batchReplies.set(batchKey, resolve);
        timer = setTimeout(() => reject(new Error('No batch acknowledgement')), 15000);
        OBR.broadcast.sendMessage(BATCH_EDIT, { batchKey, ops }, { destination: 'LOCAL' }).catch(reject);
        redraw();
      });
      const byKey = new Map((reply?.results ?? []).map((entry) => [entry.key, entry]));
      return tasks.map((task, idx) => {
        const op = ops[idx];
        const res = byKey.get(op.key);
        return res?.ok ? { ...task, reply: { ...res, key: op.key } } : task;
      });
    } finally {
      clearTimeout(timer);
      batchReplies.delete(batchKey);
      for (const op of ops) forget(op);
      if (version === generation) {
        const snapshots = new Map();
        const staleIds = [];
        for (const op of ops) {
          const snapshot = getToken(op.tokenId);
          if (snapshot?.id === op.tokenId && snapshot.metadata?.[EDIT] !== op.key && !snapshots.has(op.tokenId)) {
            snapshots.set(op.tokenId, snapshot);
            staleIds.push(op.tokenId);
          }
        }
        if (staleIds.length) {
          try {
            const refreshed = await OBR.scene.items.getItems(staleIds);
            if (version === generation) {
              const refreshedById = new Map(refreshed.map((item) => [item.id, item]));
              for (const id of staleIds) {
                if (snapshots.get(id) === getToken(id)) setToken(refreshedById.get(id), id);
              }
            }
          } catch (error) { console.warn('Condition Rings batch refresh', error); }
        }
      }
      if (version === generation) redraw();
    }
  }

  function preview(id) {
    const token = getToken(id);
    if (!token) return token;
    const list = pending.get(token.id);
    return list ? projected(token, list) : token;
  }
  return { submit, submitBatch, reset, preview };
}

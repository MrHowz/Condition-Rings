import { EDIT, projected } from './edits.js';
import { statusesOf } from './model.js';

function matchesToken(token, op) {
  const statuses = statusesOf(token);
  if (op.kind === 'set') return statuses.some((entry) => entry.id === op.id) === op.enabled;
  if (op.kind === 'clear') return statuses.length === 0;
  return false;
}

// Local VFX only. Shared icons always use the confirmed scene snapshot.
export function effectPreview(invalidate, timeout = 15000) {
  const pending = new Map();

  function drop(id, count) {
    const list = pending.get(id);
    for (const entry of list.splice(0, count)) clearTimeout(entry.timer);
    if (!list.length) pending.delete(id);
  }

  function begin(ops, task) {
    if (!ops.length) return;
    const ids = new Set();
    const entries = [];
    for (const op of ops) {
      const id = op.tokenId;
      const list = pending.get(id) ?? [];
      const entry = { op };
      function cancel(changed) {
        const index = list.indexOf(entry);
        if (index < 0) return;
        list.splice(index, 1);
        if (!list.length) pending.delete(id);
        clearTimeout(entry.timer);
        changed.add(id);
      }
      function expire() {
        const expired = new Set();
        cancel(expired);
        if (expired.size) invalidate(expired);
      }
      entry.timer = setTimeout(expire, timeout);
      list.push(entry);
      pending.set(id, list);
      ids.add(id);
      entries.push({ entry, list, cancel, expire });
    }
    function settle(results) {
      const changed = new Set();
      for (const { entry, list, cancel, expire } of entries) {
        if (!list.includes(entry)) continue;
        if (!results?.get(entry.op.key)?.committed) cancel(changed);
        else {
          // A coalesced scene event may skip our receipt. Once saved, allow
          // only a short grace period before deferring to the latest scene.
          clearTimeout(entry.timer);
          entry.timer = setTimeout(expire, Math.min(timeout, 1500));
        }
      }
      if (changed.size) invalidate(changed);
    }
    task.then(settle, () => settle());
    invalidate(ids);
  }

  function reconcile(tokens, changed) {
    for (const [id, list] of pending) {
      const token = tokens.get(id);
      let count;
      if (!token) {
        count = list.length;
      } else {
        count = list.findIndex(e => e.op.key === token.metadata?.[EDIT]) + 1;
        while (count < list.length && matchesToken(token, list[count].op)) count++;
      }
      if (count) {
        drop(id, count);
        changed.add(id);
      }
    }
  }

  return {
    begin, reconcile,
    token(token) {
      if (!token) return token;
      const list = pending.get(token.id);
      return list ? projected(token, list.map(e => e.op)) : token;
    },
    reset() {
      for (const [id, list] of pending) drop(id, list.length);
    },
  };
}

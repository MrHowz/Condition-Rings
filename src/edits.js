import { namespace, statusesOf, writeStatus, clearStatuses, restoreStatuses } from './model.js';
import { byId } from './conditions.js';

export const EDIT = namespace + '/edit';
export const RESULT = EDIT + '/result';
const BATCH = EDIT + '/batch';
const CLEARED = EDIT + '/cleared';
const RECEIPT_TTL_MS = 10 * 60 * 1000;

// A clear owns only the entries it removed. Any later edit invalidates its
// claim on that condition, even if the condition is subsequently removed.
export function applyEdit(token, op) {
  const before = statusesOf(token);
  if (!token.metadata || typeof token.metadata !== 'object') token.metadata = {};
  const meta = token.metadata;
  const now = Date.now();
  let affected = [];
  if (op.kind === 'clear') {
    if (!before.length || (op.expected && JSON.stringify(op.expected) !== JSON.stringify(before))) return [];
    meta[CLEARED] = { key: op.key, ids: before.map(s => s.id), at: now };
    clearStatuses(token);
    affected = before;
  } else if (op.kind === 'undo') {
    const claim = meta[CLEARED];
    if (!claim || claim.key !== op.clearKey) return [];
    const entries = Array.isArray(op.entries) ? op.entries : [];
    affected = entries.filter(s => claim.ids.includes(s.id) && !before.some(t => t.id === s.id));
    restoreStatuses(token, [...before, ...affected]);
    delete meta[CLEARED];
  } else {
    if (!byId.has(op.id)) throw new Error('Unknown condition');
    const current = before.find(s => s.id === op.id);
    if (op.kind === 'reverse') {
      const receipt = meta[BATCH]?.[op.id];
      if (!receipt || receipt.key !== op.originalKey || receipt.after !== (current ? current.level ?? 1 : 0)) return [];
      writeStatus(token, op.id, receipt.before > 0, receipt.before);
    } else if (op.kind === 'step' && op.id === 'exhaustion' && (op.delta === 1 || op.delta === -1)) {
      if (!current && !op.batch) return [];
      const previous = current?.level ?? 0;
      const level = Math.min(6, Math.max(op.batch ? 0 : 1, previous + op.delta));
      if (level === previous) return [];
      writeStatus(token, op.id, level > 0, level);
    } else if (op.kind === 'set' && typeof op.enabled === 'boolean') {
      if (Boolean(current) === op.enabled) return [];
      writeStatus(token, op.id, op.enabled);
    } else throw new Error('Invalid edit');
    const claim = meta[CLEARED];
    if (claim && Number.isFinite(claim.at) && now - claim.at > RECEIPT_TTL_MS) {
      delete meta[CLEARED];
    } else if (claim?.ids?.includes(op.id)) {
      const ids = claim.ids.filter(id => id !== op.id);
      if (ids.length) meta[CLEARED] = { ...claim, ids };
      else delete meta[CLEARED];
    }
    affected = [{ id: op.id }];
  }
  // One receipt per condition. A later edit of the same condition
  // invalidates Undo even if a subsequent change restores the same value.
  if (meta[BATCH] || op.batch) {
    const receipts = {};
    for (const [id, entry] of Object.entries(meta[BATCH] ?? {})) {
      if (entry && (!Number.isFinite(entry.at) || now - entry.at <= RECEIPT_TTL_MS)) {
        receipts[id] = entry;
      }
    }
    for (const { id } of affected) delete receipts[id];
    if (op.batch && affected.length) {
      const from = before.find(s => s.id === op.id);
      const to = statusesOf(token).find(s => s.id === op.id);
      receipts[op.id] = { key: op.key, before: from ? from.level ?? 1 : 0, after: to ? to.level ?? 1 : 0, at: now };
    }
    if (Object.keys(receipts).length) meta[BATCH] = receipts;
    else delete meta[BATCH];
  }
  meta[EDIT] = op.key;
  return affected;
}

export function projected(token, pending) {
  if (!token || !pending.length) return token;
  const result = { ...token, metadata: { ...token.metadata } };
  // An item event can precede the acknowledgement of a step.
  const applied = pending.findLastIndex(op => op.key === token.metadata?.[EDIT]);
  for (let index = applied + 1; index < pending.length; index++) {
    const op = pending[index];
    if (op.tokenId === token.id) applyEdit(result, op);
  }
  return result;
}

export function createQueue() {
  const tails = new Map();
  return (target, work) => {
    // Reserve every token before any asynchronous lane lookup. A later
    // single edit must wait even for the last token in a large batch.
    const ids = Array.isArray(target) ? target : [target];
    const previous = new Set();
    for (const id of ids) if (tails.has(id)) previous.add(tails.get(id));
    const task = Promise.all(previous).then(() => work());
    const tail = task.catch(() => {}).finally(() => {
      for (const id of ids) if (tails.get(id) === tail) tails.delete(id);
    });
    for (const id of ids) tails.set(id, tail);
    return task;
  };
}

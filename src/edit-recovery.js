import { applyEdit, EDIT } from './edits.js';
import { canEditToken } from './model.js';

// Keep a short ancestry of write IDs, never player data or copies of a token.
// Two writes based on the same parent can race even after both clients get an ACK.
const PARENTS = EDIT + '/parents';
const HISTORY = 12;
const WINDOW_MS = 6000;
const MAX_REPAIRS = 3;

function parents(token) {
  const ids = token.metadata?.[PARENTS];
  if (!Array.isArray(ids)) return [];
  return ids.length <= HISTORY ? ids : ids.slice(-HISTORY);
}

export function prepareEdit(token, op) {
  const next = { ...token, metadata: { ...token.metadata } };
  const base = token.metadata?.[EDIT] ?? null;
  const ancestry = parents(token);
  if (base === op.key || ancestry.includes(op.key)) {
    return { next, affected: [], committed: false };
  }
  const affected = applyEdit(next, op);
  const committed = next.metadata[EDIT] === op.key;
  if (committed) next.metadata[PARENTS] = [...ancestry, base].slice(-HISTORY);
  return { next, affected, committed };
}

function diverged(token, entry) {
  const head = token?.metadata?.[EDIT];
  if (!head || head === entry.op.key || head === entry.base) return false;
  const ids = parents(token);
  return ids.includes(entry.base) && !ids.includes(entry.op.key);
}

export function editRecovery(items, context, queue) {
  const recent = new Map();
  const dirty = new Set();
  let timer;
  let expiry;

  function reset() {
    recent.clear();
    dirty.clear();
    clearTimeout(timer);
    clearTimeout(expiry);
    timer = expiry = undefined;
  }

  function prune() {
    const now = Date.now();
    for (const [id, entries] of recent) {
      while (entries.length && entries[0].until <= now) entries.shift();
      if (!entries.length) recent.delete(id);
    }
  }

  // Re-read inside the same per-token queue as normal writes. A later deliberate
  // removal already contains our write ID, so it must never resurrect a status.
  async function repair(ids, version) {
    const current = () => context().ready && context().version === version;
    if (!current()) return;
    const fresh = await items.getItems(ids);
    if (!current()) return;
    prune();
    const changes = new Map();
    for (const token of fresh) {
      if (!canEditToken(token, context())) continue;
      let next = token;
      for (const entry of recent.get(token.id) ?? []) {
        // The next local action may depend on one we just replayed (add then
        // remove, two exhaustion steps, or clear then undo).
        const followsReplay = next !== token && next.metadata[EDIT] === entry.base;
        if (entry.attempts >= MAX_REPAIRS || (!followsReplay && !diverged(next, entry))) continue;
        const edit = prepareEdit(next, entry.op);
        if (!edit.committed) {
          // Already satisfied, or clear/undo no longer matches its original snapshot.
          entry.attempts = MAX_REPAIRS;
          continue;
        }
        entry.attempts++;
        next = edit.next;
      }
      if (next !== token) changes.set(token.id, next.metadata);
    }
    if (!changes.size || !current()) return;
    await items.updateItems(fresh.filter(t => changes.has(t.id)), drafts => {
      for (const draft of drafts) draft.metadata = changes.get(draft.id);
    });
  }

  function schedule(id) {
    dirty.add(id);
    if (timer !== undefined) return;
    const { version } = context();
    // Coalesce a whole batch and stagger competing clients without delaying the UI.
    timer = setTimeout(() => {
      timer = undefined;
      if (!dirty.size) return;
      const ids = [...dirty];
      dirty.clear();
      void queue(ids, () => repair(ids, version)).catch(error => console.warn('Condition Rings merge', error));
    }, 55 + Math.random() * 45);
  }

  function committed(token, op, version) {
    if (context().version !== version) return;
    const entries = recent.get(token.id) ?? [];
    while (entries.length && entries[0].until <= Date.now()) entries.shift();
    entries.push({ op, base: token.metadata?.[EDIT] ?? null, until: Date.now() + WINDOW_MS, attempts: 0 });
    if (entries.length > HISTORY) entries.shift();
    recent.set(token.id, entries);
    // Usually onChange has already delivered our write. Only verify a missing
    // echo, or a competing branch discovered by observe().
    if (context().tokens?.get(token.id)?.metadata?.[EDIT] !== op.key) schedule(token.id);
    if (expiry === undefined) expiry = setTimeout(expire, WINDOW_MS + 1);
  }

  function expire() {
    prune();
    expiry = recent.size ? setTimeout(expire, WINDOW_MS + 1) : undefined;
  }

  function observe(tokens) {
    if (!recent.size) return;
    prune();
    for (const [id, entries] of recent) {
      const token = tokens.get(id);
      if (!token) {
        recent.delete(id);
        dirty.delete(id);
      } else if (entries.some(entry => entry.attempts < MAX_REPAIRS && diverged(token, entry))) {
        schedule(id);
      } else if (token.metadata?.[EDIT] === entries.at(-1).op.key) {
        dirty.delete(id);
      }
    }
  }

  return { committed, observe, reset };
}

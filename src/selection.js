import { canEditToken, isToken, statusesOf } from './model.js';

export function summarize(tokens, selected, player, permissions) {
  const visible = tokens.filter(t => isToken(t) && (t.visible || player?.role === 'GM'));
  const editable = visible.filter(t => canEditToken(t, player, permissions));
  // When everything is read-only, still allow inspection of visible statuses.
  const scope = editable.length ? editable : visible;
  const counts = new Map();
  const levels = [];
  let total = 0;
  let affected = 0;
  for (const token of scope) {
    const entries = statusesOf(token);
    if (entries.length) affected++;
    total += entries.length;
    for (const { id } of entries) counts.set(id, (counts.get(id) ?? 0) + 1);
    levels.push(entries.find(s => s.id === 'exhaustion')?.level ?? 0);
  }
  const min = levels.length ? Math.min(...levels) : 0;
  const max = levels.length ? Math.max(...levels) : 0;
  const statuses = Array.from(counts, ([id, count]) => ({
    id, count, partial: count < scope.length, ratio: count + '/' + scope.length,
    ...(id === 'exhaustion' && min === max ? { level: min } : {}),
  }));
  return { selected, visible, editable, skipped: selected - editable.length,
    statuses, total, affected, min, max, levels };
}

// Plan only the required transitions. A fresh permission check and the final
// delta computation happen in the background on each token's own queue.
export function planBatch(group, change) {
  const tasks = [];
  for (const token of group.editable) {
    const entries = statusesOf(token);
    const current = entries.find(s => s.id === change.id);
    if (change.kind === 'set' && Boolean(current) === change.enabled) continue;
    if (change.kind === 'step' && (change.delta > 0 ? current?.level === 6 : !current)) continue;
    if (change.kind === 'clear' && !entries.length) continue;
    tasks.push({ tokenId: token.id, change: change.kind === 'clear'
      ? { kind: 'clear', expected: entries } : { ...change, batch: true } });
  }
  return tasks;
}

export function undoTasks(results) {
  return results.flatMap(({ tokenId, change, reply }) => {
    if (!reply?.affected?.length) return [];
    const reverse = change.kind === 'clear'
      ? { kind: 'undo', clearKey: reply.key, entries: reply.affected }
      : { kind: 'reverse', id: change.id, originalKey: reply.key };
    return [{ tokenId, change: reverse }];
  });
}

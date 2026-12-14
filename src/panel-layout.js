export function panelSize(view, width, height) {
  const grid = view === 'grid';
  return {
    width: Math.min(grid ? 340 : 380, Math.max(1, width - 16)),
    height: Math.min(view === 'settings' ? 620 : grid ? 460 : 560, Math.max(1, height - 16)),
  };
}

export function stripLayout(width, count, expanded) {
  const columns = Math.max(1, Math.floor((width + 4) / 40));
  const overflow = count > 2 * columns;
  const shown = overflow && !expanded ? columns * 2 - 1 : count;
  return { columns, shown, overflow, hidden: count - shown };
}

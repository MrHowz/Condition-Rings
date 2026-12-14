import { planBatch, undoTasks } from './selection.js';
import { statusesOf, writeStatus } from './model.js';
import { badge } from './view.js';
import { byId } from './conditions.js';
import { escapeAttr } from './html.js';

export function demoSelection() {
  return [0, 2, 4, 6, 1, 3].map((level, index) => {
    const token = { type: 'IMAGE', layer: 'CHARACTER', visible: true, id: 'demo-' + index,
      createdUserId: index < 4 ? 'me' : 'other', metadata: {} };
    if (level) writeStatus(token, 'exhaustion', true, level);
    if (index % 2 === 0) writeStatus(token, 'poisoned', true);
    if (index === 1 || index === 5) writeStatus(token, 'restrained', true);
    return token;
  });
}

export function renderGroup(group) {
  const controls = document.querySelector('#group-controls');
  controls.hidden = !group || !group.visible.length;
  if (!group) return;
  const { editable, skipped, min, max, levels } = group;
  document.querySelector('#count').textContent = `แก้ได้ ${editable.length} · ข้าม ${skipped}`;
  controls.querySelector('output').textContent = min === max ? String(min) : min + '–' + max;
  controls.querySelector('output').title = levels.join(', ');
  controls.querySelector('[data-step="-1"]').disabled = !editable.length || max === 0;
  controls.querySelector('[data-step="1"]').disabled = !editable.length || min === 6;
  const board = document.querySelector('#group-board');
  if (!board) return;
  board.innerHTML = group.visible.map((token, index) => {
    const entries = statusesOf(token);
    const images = entries.map((s) => `<span title="${escapeAttr(byId.get(s.id).name)}">${badge(s.id, s)}</span>`);
    return `<div class="member"><b>โทเคน ${index + 1}</b>
      <small>${editable.includes(token) ? 'แก้ไขได้' : 'อ่านอย่างเดียว'}</small>
      <div>${images.join('') || 'ไม่มีสถานะ'}</div></div>`;
  }).join('');
}

// Keep a single five-second undo for the newest group action. Completion
// order across different tokens need not match the order of clicks.
export function batchPanel(getGroup, submit, announce, submitBatch) {
  const dialog = document.querySelector('#confirm-clear');
  let pendingClear;
  let sequence = 0;
  let timer;
  let reversals = [];

  function reset() {
    sequence++;
    clearTimeout(timer);
    reversals = [];
    pendingClear = undefined;
    if (dialog.open) dialog.close();
    announce('');
  }

  async function execute(tasks, undo = false) {
    if (!tasks.length || !getGroup()) return;
    reset();
    const request = sequence;
    const editable = new Set(getGroup().editable.map((t) => t.id));
    const runnable = tasks.filter((task) => editable.has(task.tokenId));
    let results;
    if (submitBatch && runnable.length > 1) {
      try {
        const batchResults = await submitBatch(runnable);
        const byTask = new Map(runnable.map((task, idx) => [task, batchResults[idx] ?? task]));
        results = tasks.map((task) => byTask.get(task) ?? task);
      } catch (error) {
        console.warn('Condition Rings batch', error);
        results = tasks;
      }
    } else {
      results = await Promise.all(tasks.map(async (task) => {
        if (!editable.has(task.tokenId)) return task;
        try {
          return { ...task, reply: await submit(task.change, task.tokenId) };
        } catch (error) {
          console.warn('Condition Rings batch', task.tokenId, error);
          return task;
        }
      }));
    }
    if (sequence !== request) return;
    let changed = 0, skipped = 0;
    for (const { change, reply } of results) {
      const expected = change.expected?.length ?? change.entries?.length ?? 1;
      const written = reply?.affected.length ?? 0;
      changed += written;
      skipped += expected - written;
    }
    if (!undo) reversals = undoTasks(results);
    const verb = undo ? 'ย้อนกลับ' : tasks[0].change.kind === 'clear' ? 'ล้าง' : 'แก้ไข';
    const summary = `${verb} ${changed} รายการ` + (skipped ? ` · ข้าม ${skipped} รายการ` : '');
    announce(summary, {
      tone: skipped ? 'error' : 'info',
      undoLabel: reversals.length ? 'เลิกทำ (Undo)' : '',
      autoClearMs: reversals.length ? 0 : 3500,
    });
    if (reversals.length) timer = setTimeout(() => {
      reversals = [];
      announce('');
    }, 5000);
  }

  function change(op) {
    const group = getGroup();
    if (!group?.editable.length) return;
    const tasks = planBatch(group, op);
    if (op.kind !== 'clear') return execute(tasks);
    if (!tasks.length) return;
    pendingClear = tasks;
    dialog.querySelector('p').textContent = `ล้าง ${group.total} สถานะจาก ${group.affected} โทเคนที่แก้ไขได้?`;
    dialog.showModal();
  }

  dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
  dialog.oncancel = () => { pendingClear = undefined; };
  dialog.querySelector('[data-confirm]').onclick = () => {
    const tasks = pendingClear;
    dialog.close();
    if (tasks) void execute(tasks);
  };
  return { change, reset, undo: () => execute(reversals, true) };
}

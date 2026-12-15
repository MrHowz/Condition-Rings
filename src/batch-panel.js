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
  let reversals = [];
  let undoing = false;
  let latestPending = false;
  let deferredSkipped = 0;

  function reset() {
    sequence++;
    reversals = [];
    undoing = false;
    latestPending = false;
    deferredSkipped = 0;
    pendingClear = undefined;
    if (dialog.open) dialog.close();
    announce('');
  }

  function sync(group) {
    if (!dialog.open) return;
    if (!group?.editable.length || !group.total) {
      pendingClear = undefined;
      dialog.close();
      return;
    }
    const tasks = planBatch(group, { kind: 'clear' });
    if (!tasks.length) {
      pendingClear = undefined;
      dialog.close();
      return;
    }
    pendingClear = tasks;
    dialog.querySelector('p').textContent = `ล้าง ${group.total} สถานะจาก ${group.affected} โทเคนที่แก้ไขได้?`;
  }

  async function execute(tasks, undo = false) {
    if (!tasks.length || !getGroup()) return;
    if (undo && undoing) return;

    let request;
    if (undo) {
      undoing = true;
      request = sequence;
      announce('กำลังย้อนกลับ…', { undoLabel: 'เลิกทำ (Undo)' });
    } else {
      request = ++sequence;
      if (!latestPending) deferredSkipped = 0;
      latestPending = true;
      reversals = [];
      undoing = false;
      pendingClear = undefined;
      if (dialog.open) dialog.close();
    }

    const editable = new Set(getGroup().editable.map((t) => t.id));
    const runnable = tasks.filter((task) => editable.has(task.tokenId));
    let results;
    try {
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
    } finally {
      if (undo) undoing = false;
      else if (sequence === request) latestPending = false;
    }

    let changed = 0;
    let skipped = 0;
    const failedTasks = [];
    for (const result of results) {
      const { change, reply } = result;
      const expected = change.expected?.length ?? change.entries?.length ?? 1;
      const written = reply?.affected?.length ?? 0;
      changed += written;
      skipped += Math.max(0, expected - written);
      if (!reply) failedTasks.push(result);
    }

    const verb = undo ? 'ย้อนกลับ' : tasks[0].change.kind === 'clear' ? 'ล้าง' : 'แก้ไข';

    // Keep failure reporting independent of the Undo sequence so overlapping
    // batches never silently swallow errors from an earlier batch.
    if (sequence !== request) {
      if (skipped > 0) {
        // Carry skipped count into the newer batch summary only while that newer
        // batch is still in flight; otherwise the banner below already reports it.
        if (latestPending) deferredSkipped += skipped;
        const currentSequence = sequence;
        announce(`คำสั่ง${verb}ก่อนหน้าข้าม ${skipped} รายการ`, {
          tone: 'error',
          undoLabel: reversals.length ? 'เลิกทำ (Undo)' : '',
          autoClearMs: reversals.length ? 5000 : 4000,
          onExpire: reversals.length ? () => { if (sequence === currentSequence) reversals = []; } : undefined,
        });
      }
      return;
    }

    if (undo) {
      if (failedTasks.length > 0) {
        reversals = failedTasks;
        const retryText = changed > 0
          ? `ย้อนกลับ ${changed} รายการ · ไม่สำเร็จ ${failedTasks.length} รายการ`
          : 'ย้อนกลับไม่สำเร็จ ลองใหม่อีกครั้ง';
        announce(retryText, {
          tone: 'error',
          undoLabel: 'เลิกทำ (Undo)',
          autoClearMs: 5000,
          onExpire: () => { if (sequence === request) reversals = []; },
        });
        return;
      }
      reversals = [];
      const summary = `ย้อนกลับ ${changed} รายการ` + (skipped ? ` · ข้าม ${skipped} รายการ` : '');
      announce(summary, {
        tone: skipped ? 'error' : 'info',
        autoClearMs: 3500,
      });
      return;
    }

    reversals = undoTasks(results);
    const priorSkipped = deferredSkipped;
    deferredSkipped = 0;
    const summary = `${verb} ${changed} รายการ`
      + (skipped ? ` · ข้าม ${skipped} รายการ` : '')
      + (priorSkipped ? ` · คำสั่งก่อนหน้าข้าม ${priorSkipped} รายการ` : '');
    announce(summary, {
      tone: (skipped || priorSkipped) ? 'error' : 'info',
      undoLabel: reversals.length ? 'เลิกทำ (Undo)' : '',
      autoClearMs: reversals.length ? 5000 : 3500,
      onExpire: reversals.length ? () => { if (sequence === request) reversals = []; } : undefined,
    });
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

  dialog.addEventListener('close', () => { pendingClear = undefined; });
  dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
  dialog.querySelector('[data-confirm]').onclick = () => {
    const tasks = pendingClear;
    pendingClear = undefined;
    dialog.close();
    if (tasks) void execute(tasks);
  };
  return { change, reset, sync, undo: () => execute(reversals, true) };
}

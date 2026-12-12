import OBR from '@owlbear-rodeo/sdk';
import { byId } from './conditions.js';
import { DETAIL, MARKER_CONDITION_KEY, MARKER_KEY, namespace } from './constants.js';
import { canEditToken, isToken, statusesOf, writeStatus } from './model.js';
import { markerChanges, tokenMarkers } from './map-markers.js';
import { conditionCard } from './view.js';
import { followTheme } from './theme.js';
import './style.css';

const params = new URLSearchParams(location.search);
const tokenId = params.get('token');
const condition = byId.get(params.get('condition'));
const detail = document.querySelector('#detail');

followTheme();
detail.innerHTML = `${OBR.isAvailable ? '<button type="button" class="close detail-close" aria-label="ปิดรายละเอียด">×</button>' : ''}
<div id="detail-content"></div>
<p id="detail-status" class="detail-status" role="status" aria-live="polite" hidden></p>`;

const content = detail.querySelector('#detail-content');
const statusEl = detail.querySelector('#detail-status');

let previousCard;
let latestToken;
let player;
let permissions = [];
let loaded = !OBR.isAvailable;
let loadError = false;
let pending = false;

function setStatusMessage(text, { error = false } = {}) {
  statusEl.textContent = text;
  statusEl.hidden = !text;
  statusEl.classList.toggle('error', error);
  statusEl.setAttribute('role', error ? 'alert' : 'status');
}

function fitPopover() {
  const maxHeight = Number(params.get('maxHeight')) || 390;
  let lastHeight;
  let update = Promise.resolve();
  const observer = new ResizeObserver(() => {
    update = update.then(() => {
      const height = Math.min(Math.floor(maxHeight), Math.ceil(document.body.getBoundingClientRect().height));
      if (height <= 0 || height === lastHeight) return;
      lastHeight = height;
      return OBR.popover.setHeight(DETAIL, height);
    }).catch((error) => console.error('Condition Rings', error));
  });
  observer.observe(document.body, { box: 'border-box' });
}

function canWriteAttachment(operation) {
  return player?.role === 'GM' || permissions.includes(`ATTACHMENT_${operation}`);
}

function render(token = latestToken) {
  if (!loaded) return;
  if (loadError) {
    const errorHtml = '<p class="empty">เชื่อมกับฉากไม่ได้ ลองเปิดใหม่อีกครั้ง</p>';
    if (errorHtml !== previousCard) {
      content.innerHTML = errorHtml;
      previousCard = errorHtml;
    }
    return;
  }

  const visible = token?.visible || player?.role === 'GM';
  const status = visible && isToken(token) && condition
    && statusesOf(token).find(({ id }) => id === condition.id);
  const editable = Boolean(status && canEditToken(token, player, permissions));
  const disabled = pending ? 'aria-disabled="true"' : '';

  let nextContent;
  if (!status) {
    nextContent = '<p class="empty">สถานะนี้ไม่แสดงบนโทเคนแล้ว</p>';
  } else {
    const stepperHtml = editable && condition.id === 'exhaustion' && status.level
      ? `<div class="stepper" aria-label="ปรับระดับอ่อนล้า">
          <span>ระดับอ่อนล้า</span>
          <button type="button" data-delta="-1" aria-label="ลดระดับอ่อนล้า" ${status.level === 1 ? 'disabled' : ''} ${disabled}>−</button>
          <b>${status.level}</b>
          <button type="button" data-delta="1" aria-label="เพิ่มระดับอ่อนล้า" ${status.level === 6 ? 'disabled' : ''} ${disabled}>+</button>
        </div>`
      : '';
    const actionsHtml = editable
      ? `<div class="detail-actions">
          ${stepperHtml}
          <button type="button" class="detail-remove-btn" data-remove="condition" ${disabled}>นำสถานะนี้ออก</button>
        </div>`
      : '';
    nextContent = conditionCard(condition, status, { headingTag: 'h1' }) + actionsHtml;
  }

  if (nextContent !== previousCard) {
    content.innerHTML = nextContent;
    previousCard = nextContent;
  }
}

async function saveQuickAction(enabled, level) {
  const [token] = await OBR.scene.items.getItems([tokenId]);
  if (!canEditToken(token, player, permissions)) return false;

  const next = { ...token, metadata: { ...token.metadata } };
  writeStatus(next, condition.id, enabled, level);
  await OBR.scene.items.updateItems([token], ([draft]) => writeStatus(draft, condition.id, enabled, level));

  const operation = enabled ? 'UPDATE' : 'DELETE';
  if (!canWriteAttachment(operation)) return true;

  try {
    const [dpi, attachments] = await Promise.all([
      OBR.scene.grid.getDpi(),
      OBR.scene.items.getItemAttachments([tokenId]),
    ]);
    const owned = attachments.filter((item) => item.type === 'IMAGE' && item.layer === 'ATTACHMENT'
      && item.attachedTo === tokenId && item.metadata[MARKER_KEY] === true);
    const match = owned.filter((item) => item.metadata[MARKER_CONDITION_KEY] === condition.id);
    const desired = new Map(tokenMarkers(next, dpi).map((marker) => [marker.status.id, marker]));

    const writes = [];
    if (!enabled && match.length && canWriteAttachment('DELETE')) {
      writes.push(OBR.scene.items.deleteItems(match.map((item) => item.id)));
    }
    if (canWriteAttachment('UPDATE')) {
      const changed = owned.filter((item) => desired.has(item.metadata[MARKER_CONDITION_KEY])
        && Object.keys(markerChanges(item, desired.get(item.metadata[MARKER_CONDITION_KEY]))).length);
      if (changed.length) {
        writes.push(OBR.scene.items.updateItems(changed, (drafts) => {
          for (const draft of drafts) {
            Object.assign(draft, markerChanges(draft, desired.get(draft.metadata[MARKER_CONDITION_KEY])));
          }
        }));
      }
    }
    await Promise.all(writes);
  } catch (error) {
    console.warn('Condition Rings: background will reconcile detail action', error);
  }
  return true;
}

async function applyQuickAction(enabled, level) {
  if (!OBR.isAvailable || !tokenId || !condition || pending) return;
  pending = true;
  render();
  setStatusMessage(enabled ? 'กำลังอัปเดตระดับ…' : 'กำลังนำสถานะออก…');
  try {
    const run = () => saveQuickAction(enabled, level);
    const ok = navigator.locks ? await navigator.locks.request(`${namespace}/edit/${tokenId}`, run) : await run();
    if (!ok) {
      setStatusMessage('โทเคนไม่อยู่ในฉากแล้ว หรือคุณไม่มีสิทธิ์แก้ไข', { error: true });
      return;
    }
    setStatusMessage('');
    if (!enabled) {
      await OBR.popover.close(DETAIL);
    }
  } catch (error) {
    console.error('Condition Rings', error);
    setStatusMessage('บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง', { error: true });
  } finally {
    pending = false;
    render();
  }
}

detail.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') return;
  if (button.classList.contains('close')) {
    if (OBR.isAvailable) void OBR.popover.close(DETAIL);
    return;
  }
  const { remove, delta } = button.dataset;
  if (remove === 'condition') {
    void applyQuickAction(false);
  } else if (delta && condition?.id === 'exhaustion') {
    const current = statusesOf(latestToken).find(({ id }) => id === 'exhaustion');
    if (current) {
      const nextLevel = Math.max(1, Math.min(6, current.level + Number(delta)));
      if (nextLevel !== current.level) void applyQuickAction(true, nextLevel);
    }
  }
});

if (OBR.isAvailable) {
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') void OBR.popover.close(DETAIL);
  });

  OBR.onReady(() => {
    fitPopover();
    if (!tokenId || !condition) {
      loaded = true;
      render();
      return;
    }

    let updated = false;
    let roleLoaded = false;
    let permissionsLoaded = false;

    OBR.player.onChange((currentPlayer) => {
      roleLoaded = true;
      player = currentPlayer;
      render();
    });
    OBR.room.onPermissionsChange((currentPermissions) => {
      permissionsLoaded = true;
      permissions = currentPermissions;
      render();
    });
    OBR.scene.onReadyChange((ready) => {
      if (!ready) {
        updated = true;
        latestToken = undefined;
        render();
      }
    });
    OBR.scene.items.onChange((items) => {
      updated = true;
      latestToken = items.find(({ id }) => id === tokenId);
      render();
    });

    Promise.all([
      OBR.player.getRole(),
      OBR.room.getPermissions(),
      OBR.scene.items.getItems([tokenId]),
    ]).then(([role, initialPermissions, [item]]) => {
      if (!roleLoaded) player = { id: OBR.player.id, role };
      if (!permissionsLoaded) permissions = initialPermissions;
      if (!updated) latestToken = item;
      loadError = false;
      loaded = true;
      render();
    }).catch((error) => {
      console.error('Condition Rings', error);
      loadError = true;
      loaded = true;
      render();
    });
  });
} else {
  render();
}

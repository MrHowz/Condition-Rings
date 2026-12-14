import OBR from '@owlbear-rodeo/sdk';
import { byId } from './conditions.js';
import { DETAIL, STATUS_KEY } from './constants.js';
import { EDIT } from './edits.js';
import { canEditToken, isToken, statusesOf } from './model.js';
import { editClient } from './edit-client.js';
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
const edits = editClient(() => latestToken, token => { latestToken = token; }, () => render());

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

function render(token = edits.preview()) {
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

  let nextContent;
  if (!status) {
    nextContent = '<p class="empty">สถานะนี้ไม่แสดงบนโทเคนแล้ว</p>';
  } else {
    const stepperHtml = editable && condition.id === 'exhaustion' && status.level
      ? `<div class="stepper" aria-label="ปรับระดับอ่อนล้า">
          <span>ระดับอ่อนล้า</span>
          <button type="button" data-delta="-1" aria-label="ลดระดับอ่อนล้า" ${status.level === 1 ? 'disabled' : ''}>−</button>
          <b>${status.level}</b>
          <button type="button" data-delta="1" aria-label="เพิ่มระดับอ่อนล้า" ${status.level === 6 ? 'disabled' : ''}>+</button>
        </div>`
      : '';
    const actionsHtml = editable
      ? `<div class="detail-actions">
          ${stepperHtml}
          <button type="button" class="detail-remove-btn" data-remove="condition">นำสถานะนี้ออก</button>
        </div>`
      : '';
    nextContent = conditionCard(condition, status, { headingTag: 'h1' }) + actionsHtml;
  }

  if (nextContent !== previousCard) {
    content.innerHTML = nextContent;
    previousCard = nextContent;
  }
}

async function applyQuickAction(delta) {
  if (!OBR.isAvailable || !condition || !canEditToken(latestToken, player, permissions)) return;
  setStatusMessage('');
  try {
    await edits.submit(delta ? { kind: 'step', id: condition.id, delta }
      : { kind: 'set', id: condition.id, enabled: false });
    if (!delta) await OBR.popover.close(DETAIL);
  } catch (error) {
    console.error('Condition Rings', error);
    setStatusMessage('บันทึกไม่สำเร็จ ตรวจสอบสิทธิ์แล้วลองอีกครั้ง', { error: true });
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
    void applyQuickAction(Number(delta));
  }
});

function sameRawStatuses(a, b) {
  if (a === b) return true;
  const al = Array.isArray(a) ? a : [];
  const bl = Array.isArray(b) ? b : [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (al[i]?.id !== bl[i]?.id || al[i]?.level !== bl[i]?.level) return false;
  }
  return true;
}

function sameDetailToken(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id
    && a.type === b.type
    && a.layer === b.layer
    && a.visible === b.visible
    && a.createdUserId === b.createdUserId
    && a.metadata?.[EDIT] === b.metadata?.[EDIT]
    && sameRawStatuses(a.metadata?.[STATUS_KEY], b.metadata?.[STATUS_KEY]);
}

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
        edits.reset();
        updated = true;
        latestToken = undefined;
        render();
      }
    });
    OBR.scene.items.onChange((items) => {
      const next = items.find(({ id }) => id === tokenId);
      if ((updated || loaded) && sameDetailToken(latestToken, next)) {
        updated = true;
        return;
      }
      updated = true;
      latestToken = next;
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

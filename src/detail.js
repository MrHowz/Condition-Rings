import OBR from '@owlbear-rodeo/sdk';
import { byId } from './conditions.js';
import { DETAIL, STATUS_KEY, namespace } from './constants.js';
import { EDIT } from './edits.js';
import { escapeSelector } from './html.js';
import { canEditToken, isToken, statusesOf } from './model.js';
import { editClient } from './edit-client.js';
import { conditionCard } from './view.js';
import { followTheme } from './theme.js';
import './style.css';

const UI_SYNC_CHANNEL = `${namespace}/ui-sync`;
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
let loaded = !OBR.isAvailable;
let loadError = false;
let closing = false;
let popoverFitted = false;
const edits = editClient(() => latestToken, token => { latestToken = token; }, () => render());

function setStatusMessage(text, { error = false } = {}) {
  statusEl.textContent = text;
  statusEl.hidden = !text;
  statusEl.classList.toggle('error', error);
  statusEl.setAttribute('role', error ? 'alert' : 'status');
}

function fitPopover() {
  if (popoverFitted) return;
  popoverFitted = true;
  const parsedMax = Number(params.get('maxHeight'));
  const maxHeight = Math.max(96, Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 390);
  let lastHeight;
  let update = Promise.resolve();
  const measure = () => {
    update = update.then(() => {
      const height = Math.min(Math.floor(maxHeight), Math.ceil(document.body.getBoundingClientRect().height));
      if (height <= 0 || height === lastHeight) return;
      return OBR.popover.setHeight(DETAIL, height).then(() => {
        lastHeight = height;
      });
    }).catch((error) => console.error('Condition Rings', error));
  };
  const observer = new ResizeObserver(measure);
  observer.observe(document.body, { box: 'border-box' });
  measure();
}

function render(token = edits.preview()) {
  if (!loaded || closing) return;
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
  const editable = Boolean(status && canEditToken(token, player));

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
    const focused = document.activeElement;
    const focusedDelta = focused?.dataset?.delta;
    const focusedRemove = focused?.dataset?.remove;
    const keyboardFocus = Boolean(focused?.matches?.(':focus-visible'));
    content.innerHTML = nextContent;
    previousCard = nextContent;
    if (focused && document.activeElement !== focused) {
      const replacement = focusedDelta
        ? content.querySelector(`[data-delta="${escapeSelector(focusedDelta)}"]:enabled`)
          ?? content.querySelector('[data-delta]:enabled')
          ?? content.querySelector('[data-remove="condition"]')
        : focusedRemove
          ? content.querySelector('[data-remove="condition"]')
          : undefined;
      replacement?.focus({ preventScroll: !keyboardFocus });
    }
  }
}

async function applyQuickAction(delta) {
  if (!OBR.isAvailable || !condition || closing || !canEditToken(latestToken, player)) return;
  setStatusMessage('');
  if (!delta) {
    closing = true;
    for (const button of content.querySelectorAll('.detail-actions button')) button.disabled = true;
  }
  try {
    await edits.submit(delta ? { kind: 'step', id: condition.id, delta }
      : { kind: 'set', id: condition.id, enabled: false });
    if (!delta) await OBR.popover.close(DETAIL);
  } catch (error) {
    console.error('Condition Rings', error);
    if (!delta) {
      closing = false;
      previousCard = undefined;
      render();
    }
    setStatusMessage('บันทึกสถานะไม่ได้ กรุณาลองอีกครั้ง', { error: true });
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
    if (!tokenId || !condition) {
      loaded = true;
      render();
      fitPopover();
      return;
    }

    const clientId = crypto.randomUUID();
    const RESUBSCRIBE_DELAYS = [1000, 2500, 5000];
    let selfConnectionId;
    let updated = false;
    let roleLoaded = false;
    let receivedSnapshot = false;
    let syncedSceneVersion;
    let fallbackTimer;
    let resubscribeTimer;
    let resubscribeAttempt = 0;
    let keepaliveTimer;
    let resolveInitial;
    let rejectInitial;
    let initialSettled = false;

    const settleInitial = (error) => {
      if (initialSettled) return;
      initialSettled = true;
      clearTimeout(fallbackTimer);
      if (error) rejectInitial?.(error);
      else resolveInitial?.();
    };

    const initialSync = new Promise((resolve, reject) => {
      resolveInitial = resolve;
      rejectInitial = reject;
    });

    const sendSubscribe = () => OBR.broadcast.sendMessage(UI_SYNC_CHANNEL, {
      kind: 'subscribe',
      clientId,
      tokenIds: [tokenId],
    }, { destination: 'LOCAL' }).catch(() => {});

    const scheduleResubscribe = () => {
      clearTimeout(resubscribeTimer);
      if (receivedSnapshot || unsubscribed || resubscribeAttempt >= RESUBSCRIBE_DELAYS.length) return;
      const delay = RESUBSCRIBE_DELAYS[resubscribeAttempt++];
      resubscribeTimer = setTimeout(() => {
        if (receivedSnapshot || unsubscribed) return;
        void sendSubscribe();
        scheduleResubscribe();
      }, delay);
    };

    let unsubscribed = false;
    const sendUnsubscribe = () => {
      if (unsubscribed) return;
      unsubscribed = true;
      clearTimeout(fallbackTimer);
      clearTimeout(resubscribeTimer);
      clearInterval(keepaliveTimer);
      void OBR.broadcast.sendMessage(UI_SYNC_CHANNEL, {
        kind: 'unsubscribe',
        clientId,
      }, { destination: 'LOCAL' }).catch(() => {});
    };
    window.addEventListener('pagehide', sendUnsubscribe);
    window.addEventListener('beforeunload', sendUnsubscribe);
    keepaliveTimer = setInterval(() => {
      if (!unsubscribed && receivedSnapshot) void sendSubscribe();
    }, 20 * 60 * 1000);

    const applySync = (data) => {
      if (typeof data.sceneVersion === 'number') {
        if (syncedSceneVersion !== undefined && data.sceneVersion !== syncedSceneVersion) {
          edits.reset();
        }
        syncedSceneVersion = data.sceneVersion;
      }
      if (data.ready === false) {
        edits.reset();
        updated = true;
        latestToken = undefined;
        render();
        return;
      }
      if (!Array.isArray(data.tokens)) return;
      const next = data.tokens.find((item) => item?.id === tokenId);
      if ((updated || loaded) && sameDetailToken(latestToken, next)) {
        updated = true;
        return;
      }
      updated = true;
      latestToken = next;
      render();
    };

    OBR.broadcast.onMessage(UI_SYNC_CHANNEL, (event) => {
      if (selfConnectionId && event.connectionId && event.connectionId !== selfConnectionId) return;
      const { data } = event;
      if (!data || typeof data !== 'object') return;
      if (data.kind === 'snapshot') {
        if (data.to !== clientId) return;
        receivedSnapshot = true;
        clearTimeout(resubscribeTimer);
        applySync(data);
        settleInitial();
        return;
      }
      if (data.kind === 'update') {
        // Ignore updates from other popovers until this client is registered via its own snapshot.
        if (!receivedSnapshot) return;
        applySync(data);
      }
    });

    OBR.player.onChange((currentPlayer) => {
      if (currentPlayer?.connectionId) selfConnectionId = currentPlayer.connectionId;
      roleLoaded = true;
      player = currentPlayer;
      render();
    });

    OBR.scene.onReadyChange((ready) => {
      if (!ready) {
        edits.reset();
        updated = true;
        latestToken = undefined;
        render();
        return;
      }
      void sendSubscribe();
      if (!receivedSnapshot) {
        void OBR.scene.items.getItems([tokenId]).then(([item]) => {
          updated = true;
          latestToken = item;
          render();
        }).catch((error) => console.error('Condition Rings', error));
      }
    });

    fallbackTimer = setTimeout(() => {
      if (receivedSnapshot) return;
      scheduleResubscribe();
      void OBR.scene.items.getItems([tokenId]).then(([item]) => {
        if (!updated) {
          updated = true;
          latestToken = item;
        }
        settleInitial();
      }).catch((error) => settleInitial(error));
    }, 250);

    const connectionPromise = OBR.player.getConnectionId()
      .then((id) => { if (id) selfConnectionId = id; })
      .catch(() => {});

    void sendSubscribe();

    Promise.all([
      OBR.player.getRole(),
      connectionPromise,
      initialSync,
    ]).then(([role]) => {
      if (!roleLoaded) player = { id: OBR.player.id, role };
      loadError = false;
      loaded = true;
      render();
      fitPopover();
    }).catch((error) => {
      console.error('Condition Rings', error);
      loadError = true;
      loaded = true;
      render();
      fitPopover();
    });
  });
} else {
  render();
}

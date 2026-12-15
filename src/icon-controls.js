import { badgeImageUrl, byId, iconUrl } from './conditions.js';
import { escapeAttr, escapeSelector } from './html.js';
import { badge, conditionCard } from './view.js';
import { stripLayout } from './panel-layout.js';

export function tile(condition, status, editable, pinned, groupSize, loadedIcons) {
  const { id, name, thai } = condition;
  const ratio = status?.ratio ?? (groupSize ? '0/' + groupSize : '');
  const action = editable ? (status && !status.partial ? 'นำออก' : 'เพิ่ม') : 'รายละเอียด';
  const url = status ? badgeImageUrl(status) : iconUrl(id);
  const lazy = !status && 'IntersectionObserver' in window && !loadedIcons?.has(url);
  return `<button class="tile" type="button" data-icon="${escapeAttr(id)}"
    ${editable ? `data-toggle="${escapeAttr(id)}"` : ''}
    aria-label="${escapeAttr(action + ' ' + name + ' · ' + thai + ' ' + ratio)}" aria-pressed="${status?.partial ? 'mixed' : Boolean(status)}"
    aria-description="คลิกขวาหรือกดค้างเพื่อดูรายละเอียดและปักหมุด" aria-haspopup="dialog">
    ${badge(id, status, { lazy })}
    ${status?.ratio ? `<span class="ratio">${status.ratio}</span>` : ''}
    ${pinned ? '<span class="star" aria-hidden="true">★</span>' : ''}
  </button>`;
}

export function setupIcons(app, getActive, state) {
  const strip = app.querySelector('#active-strip');
  const dialog = app.querySelector('#icon-detail');
  const tip = app.querySelector('#icon-tip');
  let expanded = false;
  let detailId;
  let opener;
  let hold;
  let suppressed;
  let lastWidth;

  function renderStrip() {
    const active = getActive();
    strip.hidden = !active.length;
    if (!active.length) {
      expanded = false;
      strip.replaceChildren();
      return;
    }
    const width = strip.clientWidth;
    if (!width) return;
    lastWidth = width;
    const { columns, shown, overflow, hidden } = stripLayout(width, active.length, expanded);
    if (!overflow) expanded = false;
    strip.style.setProperty('--columns', columns);
    const buttons = active.slice(0, shown).map(status => {
      const { id, name, thai } = byId.get(status.id);
      const label = escapeAttr((state.editable ? 'นำออก ' : 'รายละเอียด ') + name + ' · ' + thai + ' ' + (status.ratio ?? ''));
      return `<button type="button" class="strip-icon" data-remove="${escapeAttr(id)}"
        aria-label="${label}" title="${label}">${badge(id, status)}${status.ratio ? `<span class="ratio">${status.ratio}</span>` : ''}</button>`;
    });
    if (overflow) {
      const control = `<button type="button" data-expand aria-expanded="${expanded}"
      aria-label="${expanded ? 'ย่อแถบสถานะ' : 'แสดงอีก ' + hidden + ' สถานะ'}">${expanded ? 'ย่อ' : '+' + hidden}</button>`;
      if (expanded) buttons.unshift(control);
      else buttons.push(control);
    }
    strip.innerHTML = buttons.join('');
    if (!expanded) strip.scrollTop = 0;
  }
  new ResizeObserver(() => {
    if (strip.clientWidth && lastWidth !== strip.clientWidth) renderStrip();
  }).observe(strip);

  function refreshDialog() {
    if (!dialog.open) return;
    if (!state.token) return dialog.close();
    const status = getActive().find(s => s.id === detailId);
    const pinned = state.prefs.pinned.includes(detailId);
    const focus = document.activeElement?.dataset.delta;
    dialog.querySelector('.card-body').innerHTML = conditionCard(byId.get(detailId), status)
      + (!state.group && status?.level && state.editable ? `<div class="stepper">
        <span>ระดับอ่อนล้า</span>
        <button data-delta="-1" aria-label="ลดระดับ" ${status.level === 1 ? 'disabled' : ''}>−</button>
        <b>${status.level}</b>
        <button data-delta="1" aria-label="เพิ่มระดับ" ${status.level === 6 ? 'disabled' : ''}>+</button>
      </div>` : '');
    const pin = dialog.querySelector('[data-pin]');
    pin.dataset.pin = detailId;
    pin.textContent = pinned ? '★ เลิกปักหมุด' : '☆ ปักหมุด';
    pin.setAttribute('aria-pressed', String(pinned));
    if (focus) (dialog.querySelector(`[data-delta="${escapeSelector(focus)}"]:enabled`) ?? pin).focus();
  }

  function open(id, source) {
    tip.hidden = true;
    detailId = id;
    opener = source;
    if (!dialog.open) dialog.showModal();
    refreshDialog();
    dialog.scrollTop = 0;
  }
  dialog.addEventListener('close', () => {
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    else if (detailId) app.querySelector(`[data-icon="${escapeSelector(detailId)}"]`)?.focus({ preventScroll: true });
  });
  dialog.querySelector('[data-dismiss]').onclick = () => dialog.close();
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right
      || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  };

  function showTip(button) {
    if (!button || dialog.open) return;
    const c = byId.get(button.dataset.icon);
    if (!c) return;
    const status = getActive().find(s => s.id === c.id);
    const ratio = state.group
      ? status?.ratio ?? (state.editable ? '0/' + state.group.editable.length : '')
      : '';
    tip.querySelector('strong').textContent = ratio ? `${c.name} · ${c.thai} ${ratio}` : `${c.name} · ${c.thai}`;
    tip.querySelector('span').textContent = c.summary;
    tip.style.left = '0px';
    tip.style.top = '0px';
    tip.hidden = false;
    const rect = button.getBoundingClientRect();
    const x = rect.left + (rect.width - tip.offsetWidth) / 2;
    const y = rect.top > tip.offsetHeight + 10 ? rect.top - tip.offsetHeight - 6 : rect.bottom + 6;
    tip.style.left = Math.max(6, Math.min(x, innerWidth - tip.offsetWidth - 6)) + 'px';
    tip.style.top = Math.max(6, Math.min(y, innerHeight - tip.offsetHeight - 6)) + 'px';
  }
  app.addEventListener('pointerover', e => {
    if (e.pointerType === 'mouse') showTip(e.target.closest('[data-icon]'));
  });
  app.addEventListener('focusin', e => {
    if (e.target.matches(':focus-visible')) showTip(e.target.closest('[data-icon]'));
  });
  for (const type of ['pointerout', 'focusout', 'scroll']) {
    app.addEventListener(type, () => { tip.hidden = true; }, true);
  }

  function cancelHold() {
    clearTimeout(hold?.timer);
    hold = undefined;
  }
  app.addEventListener('contextmenu', event => {
    const button = event.target.closest('[data-icon]');
    if (!button) return;
    event.preventDefault();
    cancelHold();
    open(button.dataset.icon, button);
  });
  app.addEventListener('keydown', event => {
    const button = event.target.closest('[data-icon]');
    if (button && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
      event.preventDefault();
      open(button.dataset.icon, button);
    }
  });
  app.addEventListener('pointerdown', event => {
    cancelHold();
    suppressed = undefined;
    const button = event.target.closest('[data-icon]');
    tip.hidden = true;
    if (!button || event.pointerType === 'mouse' || !event.isPrimary) return;
    const timer = setTimeout(() => {
      if (!button.isConnected) return;
      suppressed = button;
      open(button.dataset.icon, button);
    }, 480);
    hold = { timer, x: event.clientX, y: event.clientY };
  });
  app.addEventListener('pointermove', e => {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 9) cancelHold();
  });
  for (const type of ['pointerup', 'pointercancel', 'scroll']) {
    app.addEventListener(type, cancelHold, true);
  }
  app.addEventListener('click', event => {
    if (suppressed && suppressed.contains(event.target) && event.detail) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressed = undefined;
    }
  }, true);

  return {
    open, refreshDialog,
    expand() {
      expanded = !expanded;
      renderStrip();
      strip.querySelector('[data-expand]')?.focus({ preventScroll: true });
      strip.scrollTop = 0;
    },
    refresh() {
      tip.hidden = true;
      renderStrip();
      refreshDialog();
    },
  };
}

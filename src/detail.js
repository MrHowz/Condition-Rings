import OBR from '@owlbear-rodeo/sdk';
import { byId } from './conditions.js';
import { DETAIL, statusesOf } from './model.js';
import { conditionCard } from './view.js';
import './style.css';

const params = new URLSearchParams(location.search);
const tokenId = params.get('token');
const condition = byId.get(params.get('condition'));
const detail = document.querySelector('#detail');

function render(token) {
  const status = statusesOf(token).find((entry) => entry.id === condition?.id);
  if (!token?.visible || !status || !condition) {
    detail.innerHTML = '<p class="empty">สถานะนี้ไม่แสดงบน Token แล้ว</p>';
    return;
  }
  detail.innerHTML = `<div class="detail-header"><span></span><button type="button" class="close" aria-label="ปิดรายละเอียด">×</button></div>${conditionCard(condition, status)}`;
  detail.querySelector('.detail-header span').textContent = token.name || 'Token';
  detail.querySelector('button').onclick = () => void OBR.popover.close(DETAIL);
}

if (OBR.isAvailable && tokenId && condition) {
  OBR.onReady(() => {
    let updated = false;
    OBR.scene.items.onChange((items) => {
      updated = true;
      render(items.find(({ id }) => id === tokenId));
    });
    OBR.scene.items.getItems([tokenId]).then(([item]) => {
      if (!updated) render(item);
    }).catch(() => render());
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') void OBR.popover.close(DETAIL);
  });
} else render();

import OBR from '@owlbear-rodeo/sdk';
import { byId } from './conditions.js';
import { DETAIL, isToken, statusesOf } from './model.js';
import { conditionCard } from './view.js';
import { followTheme } from './theme.js';
import './style.css';

const params = new URLSearchParams(location.search);
const tokenId = params.get('token');
const condition = byId.get(params.get('condition'));
const detail = document.querySelector('#detail');
followTheme();
detail.innerHTML = `${OBR.isAvailable ? '<button type="button" class="close detail-close" aria-label="ปิดรายละเอียด">×</button>' : ''}
<div id="detail-content" aria-live="polite"></div>`;
const content = detail.querySelector('#detail-content');
let previousCard;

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

function render(token) {
  const status = token?.visible && isToken(token) && condition && statusesOf(token).find(({ id }) => id === condition.id);
  const nextContent = status ? conditionCard(condition, status) : '<p class="empty">สถานะนี้ไม่แสดงบน Token แล้ว</p>';
  if (nextContent !== previousCard) {
    content.innerHTML = nextContent;
    previousCard = nextContent;
  }
}

if (OBR.isAvailable) detail.querySelector('.close').onclick = () => void OBR.popover.close(DETAIL);
if (OBR.isAvailable && tokenId && condition) {
  OBR.onReady(() => {
    fitPopover();
    let updated = false;
    OBR.scene.onReadyChange((ready) => {
      if (!ready) {
        updated = true;
        render();
      }
    });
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

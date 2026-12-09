import OBR from '@owlbear-rodeo/sdk';
import { extensionIconUrl } from './conditions.js';
import { QUICK_BUTTON } from './model.js';
import { followTheme } from './theme.js';
import './style.css';

const tokenId = new URLSearchParams(location.search).get('token');
const button = document.querySelector('.quick-button');
button.querySelector('img').src = extensionIconUrl();
followTheme();

if (OBR.isAvailable && tokenId) {
  OBR.onReady(() => {
    button.addEventListener('click', () => {
      void OBR.broadcast.sendMessage(QUICK_BUTTON, tokenId, { destination: 'LOCAL' })
        .catch((error) => console.error('Condition Rings', error));
    });
  });
}

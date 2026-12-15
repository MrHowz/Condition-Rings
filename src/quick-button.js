import OBR from '@owlbear-rodeo/sdk';
import { QUICK_BUTTON, extensionIconUrl } from './constants.js';
import { followTheme } from './theme.js';

const tokenId = new URLSearchParams(location.search).get('token');
const button = document.querySelector('.quick-button');
button.querySelector('img').src = extensionIconUrl();
followTheme();

if (OBR.isAvailable && tokenId) {
  let ready = false;
  let pendingClick = false;
  const send = () => {
    void OBR.broadcast.sendMessage(QUICK_BUTTON, tokenId, { destination: 'LOCAL' })
      .catch((error) => console.error('Condition Rings', error));
  };

  button.addEventListener('click', () => {
    if (ready) send();
    else pendingClick = true;
  });

  OBR.onReady(() => {
    ready = true;
    if (pendingClick) {
      pendingClick = false;
      send();
    }
  });
}

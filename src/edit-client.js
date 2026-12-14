import OBR from '@owlbear-rodeo/sdk';
import { EDIT, RESULT, projected } from './edits.js';

// Popovers can close while writes are pending. The background owns the queue.
export function editClient(getToken, setToken, redraw) {
  const pending = [];
  let generation = 0;
  const replies = new Map();
  let subscribed = false;
  function reset() {
    generation++;
    pending.length = 0;
  }

  async function submit(change, tokenId = getToken().id) {
    const op = { ...change, tokenId, key: crypto.randomUUID() };
    const version = generation;
    pending.push(op);
    redraw();
    let timer;
    try {
      const reply = await new Promise((resolve, reject) => {
        if (!subscribed) {
          OBR.broadcast.onMessage(RESULT, ({ data }) => replies.get(data?.key)?.(data));
          subscribed = true;
        }
        replies.set(op.key, resolve);
        timer = setTimeout(() => reject(new Error('No edit acknowledgement')), 15000);
        OBR.broadcast.sendMessage(EDIT, op, { destination: 'LOCAL' }).catch(reject);
      });
      if (!reply.ok) throw new Error('Edit rejected');
      return { ...reply, key: op.key };
    } finally {
      clearTimeout(timer);
      replies.delete(op.key);
      const snapshot = getToken(tokenId);
      if (version === generation && snapshot?.id === tokenId && snapshot.metadata[EDIT] !== op.key) {
        try {
          const [fresh] = await OBR.scene.items.getItems([tokenId]);
          if (version === generation && snapshot === getToken(tokenId)) setToken(fresh, tokenId);
        } catch (error) { console.warn('Condition Rings refresh', error); }
      }
      const index = pending.indexOf(op);
      if (index >= 0) pending.splice(index, 1);
      if (version === generation) redraw();
    }
  }
  return { submit, reset, preview: id => projected(getToken(id), pending) };
}

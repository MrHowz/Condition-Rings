// Only opaque queue keys travel between clients. The originating client
// always reads and writes its own token under its own room permissions.
export function createOrder(send, self, leader) {
  const waiting = new Map();
  const lanes = new Map();
  // A grant may arrive before the preceding scene update has replicated.
  const receipts = new Map();

  function next(lane) {
    const queue = lanes.get(lane);
    if (!queue?.length) return lanes.delete(lane);
    const head = queue[0];
    head.timer = setTimeout(() => finish(lane, head), 8000);
    const last = receipts.get(lane);
    const previous = last && Date.now() - last.time < 8000 ? last.key : undefined;
    if (head.owner === self()) waiting.get(head.key)?.(previous);
    else void send({ type: 'grant', key: head.key, to: head.owner, previous }).catch(console.warn);
  }

  function finish(lane, request) {
    const queue = lanes.get(lane);
    if (!queue) return;
    const index = queue.findIndex(q => q.key === request.key && q.owner === request.owner);
    if (index < 0) return;
    if (index === 0 && request.committed) {
      receipts.set(lane, { key: request.key, time: Date.now() });
      if (receipts.size > 256) receipts.delete(receipts.keys().next().value);
    }
    clearTimeout(queue[index].timer);
    queue.splice(index, 1);
    if (index === 0) next(lane);
  }

  function receive({ data, connectionId }) {
    if (!data || data.to !== self() || typeof data.key !== 'string') return;
    const { type, key, lane } = data;
    if (type === 'grant') {
      if (connectionId === leader()) waiting.get(key)?.(data.previous);
      return;
    }
    if (leader() !== self() || typeof lane !== 'string') return;
    const entry = { key, owner: connectionId };
    if (type === 'done') return finish(lane, { ...entry, committed: data.committed });
    if (type !== 'request') return;
    const queue = lanes.get(lane) ?? [];
    if (queue.some(q => q.key === key)) return;
    lanes.set(lane, queue);
    queue.push(entry);
    if (queue.length === 1) next(lane);
  }

  async function run(lane, key, work) {
    const to = leader();
    if (!to) return work();
    let committed = false;
    const signal = type => {
      const data = { type, to, key, lane, committed };
      return to === self() ? receive({ data, connectionId: self() }) : send(data);
    };
    let timer;
    try {
      const previous = await new Promise((resolve, reject) => {
        waiting.set(key, resolve);
        timer = setTimeout(() => reject(new Error('Edit queue timed out')), 6000);
        Promise.resolve(signal('request')).catch(reject);
      });
      if (leader() !== to) throw new Error('Coordinator changed');
      const result = await work(previous);
      committed = result?.committed === true;
      return result;
    } finally {
      clearTimeout(timer);
      waiting.delete(key);
      await signal('done')?.catch(console.warn);
    }
  }

  return { receive, run };
}

// Only opaque queue keys travel between clients. The originating client
// always reads and writes its own token under its own room permissions.
export class EditQueueTimeout extends Error {}

export function createOrder(send, self, leader, retryAt = [450, 1300, 3000]) {
  const waiting = new Map();
  const lanes = new Map();
  // A grant may arrive before the preceding scene update has replicated.
  const receipts = new Map();
  const closed = new Map();

  function grant(head) {
    if (head.owner === self()) waiting.get(head.key)?.(head.previous);
    else void send({ type: 'grant', key: head.key, to: head.owner, previous: head.previous }).catch(console.warn);
  }

  function next(lane) {
    const queue = lanes.get(lane);
    if (!queue?.length) return lanes.delete(lane);
    const head = queue[0];
    head.timer = setTimeout(() => finish(lane, head), 8000);
    const last = receipts.get(lane);
    head.previous = last && Date.now() - last.time < 8000 ? last.key : undefined;
    grant(head);
  }

  function finish(lane, request) {
    // A delayed retry must not reserve the lane again after completion.
    closed.set(request.key, request.owner);
    if (closed.size > 1024) closed.delete(closed.keys().next().value);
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
    if (type !== 'request' || closed.get(key) === connectionId) return;
    const queue = lanes.get(lane) ?? [];
    if (queue[0]?.key === key && queue[0].owner === connectionId) {
      // Recover a lost grant without extending the lease or jumping the queue.
      grant(queue[0]);
      return;
    }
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
    const retries = [];
    try {
      const previous = await new Promise((resolve, reject) => {
        waiting.set(key, value => {
          waiting.delete(key);
          resolve(value);
        });
        timer = setTimeout(() => reject(new EditQueueTimeout('Edit queue timed out')), 6000);
        const request = () => {
          if (!waiting.has(key)) return;
          if (leader() !== to) return reject(new Error('Coordinator changed'));
          Promise.resolve(signal('request')).catch(console.warn);
        };
        if (to !== self()) {
          for (const delay of retryAt) retries.push(setTimeout(request, delay));
        }
        request();
      });
      if (leader() !== to) throw new Error('Coordinator changed');
      const result = await work(previous);
      committed = result?.committed === true;
      return result;
    } finally {
      clearTimeout(timer);
      for (const retry of retries) clearTimeout(retry);
      waiting.delete(key);
      await signal('done')?.catch(console.warn);
    }
  }

  return { receive, run };
}

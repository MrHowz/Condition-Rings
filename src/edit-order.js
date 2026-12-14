// Only opaque queue keys travel between clients. The originating client
// always reads and writes its own token directly in Owlbear Rodeo.
export class EditQueueTimeout extends Error {}

export function createOrder(send, self, leader, options) {
  const opts = Array.isArray(options) ? { retryAt: options } : (options ?? {});
  const retryAt = opts.retryAt ?? [250, 700, 1300];
  const ackTimeoutMs = opts.ackTimeoutMs ?? 1800;
  const queueTimeoutMs = opts.queueTimeoutMs ?? 7500;
  const leaseMs = opts.leaseMs ?? 4500;
  const onUnresponsive = opts.onUnresponsive;

  const waiting = new Map();
  const lanes = new Map();
  // A grant may arrive before the preceding scene update has replicated.
  const receipts = new Map();
  const closed = new Map();

  function grant(head) {
    if (head.owner === self()) waiting.get(head.key)?.grant(head.previous);
    else void send({ type: 'grant', key: head.key, to: head.owner, previous: head.previous }).catch(console.warn);
  }

  function next(lane) {
    const queue = lanes.get(lane);
    if (!queue?.length) return lanes.delete(lane);
    const head = queue[0];
    head.timer = setTimeout(() => finish(lane, head), leaseMs);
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
    const waiter = waiting.get(key);
    if (type === 'grant') {
      if (waiter && (connectionId === waiter.to || connectionId === leader())) waiter.grant(data.previous);
      return;
    }
    if (type === 'queued') {
      if (waiter && connectionId === waiter.to) waiter.ack();
      return;
    }
    if (type === 'redirect') {
      if (waiter && connectionId === waiter.to) waiter.redirect(data.leader);
      return;
    }
    if (leader() !== self() || typeof lane !== 'string') {
      // Tell a split-brain peer immediately instead of letting it wait for a timeout.
      if (type === 'request' && connectionId && connectionId !== self()) {
        void send({ type: 'redirect', key, to: connectionId, leader: leader() }).catch(console.warn);
      }
      return;
    }
    const entry = { key, owner: connectionId };
    if (type === 'done') return finish(lane, { ...entry, committed: data.committed });
    if (type !== 'request' || closed.get(key) === connectionId) return;
    const queue = lanes.get(lane) ?? [];
    if (queue[0]?.key === key && queue[0].owner === connectionId) {
      // Recover a lost grant without extending the lease or jumping the queue.
      grant(queue[0]);
      return;
    }
    if (queue.some(q => q.key === key)) {
      if (connectionId !== self()) void send({ type: 'queued', key, to: connectionId }).catch(console.warn);
      return;
    }
    lanes.set(lane, queue);
    queue.push(entry);
    if (queue.length === 1) next(lane);
    else if (connectionId !== self()) void send({ type: 'queued', key, to: connectionId }).catch(console.warn);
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
    const remote = to !== self();
    try {
      const outcome = await new Promise((resolve) => {
        let settled = false;
        let acknowledged = !remote;
        const finishWait = (result) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          for (const retry of retries) clearTimeout(retry);
          retries.length = 0;
          waiting.delete(key);
          resolve(result);
        };
        const armTimeout = (ms) => {
          clearTimeout(timer);
          timer = setTimeout(() => finishWait({ granted: false, unresponsive: !acknowledged || remote }), ms);
        };
        waiting.set(key, {
          to,
          grant(previous) {
            finishWait({ granted: true, previous });
          },
          ack() {
            if (settled || acknowledged) return;
            acknowledged = true;
            for (const retry of retries) clearTimeout(retry);
            retries.length = 0;
            armTimeout(queueTimeoutMs);
          },
          redirect() {
            finishWait({ granted: false, unresponsive: true });
          },
        });
        armTimeout(remote ? ackTimeoutMs : queueTimeoutMs);
        const request = () => {
          if (settled || acknowledged) return;
          if (leader() !== to) return finishWait({ granted: false, unresponsive: false });
          Promise.resolve(signal('request')).catch(console.warn);
        };
        if (remote) {
          for (const delay of retryAt) retries.push(setTimeout(request, delay));
          Promise.resolve(signal('request')).catch(console.warn);
        } else {
          signal('request');
        }
      });

      if (!outcome.granted) {
        if (outcome.unresponsive && remote) onUnresponsive?.(to);
        const result = await work(undefined);
        committed = result?.committed === true;
        return result;
      }

      const result = await work(outcome.previous);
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

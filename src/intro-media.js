import { effectiveMode, effectArt } from './status-effects.js';

const COMMON = ['stunned', 'hexblades-curse', 'paralyzed', 'poisoned'];
const MAX_CACHED_CHARS = 16 * 1024 * 1024;
const LOAD_TIMEOUT = 5000;

export function warmupList(prefs, connection) {
  if (prefs.effectMode !== 'animated' || connection?.saveData
      || ['slow-2g', '2g'].includes(connection?.effectiveType)) return [];
  const ids = new Set([...prefs.pinned, ...COMMON]);
  return [...ids].filter(id => effectiveMode(id, prefs.effectMode, prefs.effectOverrides) === 'animated')
    .map(id => effectArt(id, prefs.effectQuality)).filter(art => art?.intro).slice(0, 4);
}

// The extension iframe and the host renderer may have separate HTTP caches.
// Carry only the short intro in the local image. Loops keep their normal URLs.
async function readIntro(url, signal, priority) {
  const response = await window.fetch(url, { signal, priority, cache: 'force-cache' });
  if (!response.ok || !/^video\/webm\b/i.test(response.headers.get('content-type'))) {
    throw new Error('Intro unavailable');
  }
  const blob = await response.blob();
  if (!blob.size || blob.size > 4 * 1024 * 1024 || signal.aborted) throw new Error('Invalid intro');
  return new Promise((resolve, reject) => {
    const reader = new window.FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function createIntroMedia(read = readIntro) {
  const cache = new Map();
  const pending = new Map();
  let cachedChars = 0;

  function remember(key, sources) {
    const size = sources.reduce((sum, src) => sum + src.length, 0);
    cache.set(key, { size, sources });
    cachedChars += size;
    while (cachedChars > MAX_CACHED_CHARS) {
      const oldest = cache.keys().next().value;
      cachedChars -= cache.get(oldest).size;
      cache.delete(oldest);
    }
  }

  // A batch of tokens and an idle preload can all share the same request.
  function acquire(art, idle = false) {
    const key = art.intro;
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return { sources: hit.sources, done: Promise.resolve(hit.sources), release() {} };
    }
    let job = pending.get(key);
    if (!job) {
      const controller = new AbortController();
      job = { controller, users: 0 };
      pending.set(key, job);
      job.timeout = setTimeout(() => controller.abort(), LOAD_TIMEOUT);
      const urls = [key, art.underlay?.intro].filter(Boolean);
      job.done = Promise.all(urls.map(async url => read(url, controller.signal, idle ? 'low' : 'high')))
        .then(sources => {
          if (controller.signal.aborted) return null;
          remember(key, sources);
          return sources;
        }).catch(() => {
          controller.abort();
          return null; // Fall back to direct playback, without caching failed requests.
        }).finally(() => {
          clearTimeout(job.timeout);
          if (pending.get(key) === job) pending.delete(key);
        });
    }
    job.users++;
    let released = false;
    return {
      done: job.done,
      release() {
        if (released) return;
        released = true;
        if (--job.users === 0 && pending.get(key) === job) {
          pending.delete(key);
          clearTimeout(job.timeout);
          job.controller.abort();
        }
      },
    };
  }

  let cancelIdle;
  function warm(prefs) {
    cancelIdle?.();
    cancelIdle = undefined;
    if (!prefs || document.hidden || !window.fetch || !window.FileReader) return;
    const queue = warmupList(prefs, window.navigator?.connection);
    let timer, idleId, request, stopped = false;
    function schedule(delay) {
      if (stopped || !queue.length) return;
      timer = setTimeout(() => {
        if (window.requestIdleCallback) idleId = window.requestIdleCallback(next, { timeout: 350 });
        else next();
      }, delay);
    }
    function next() {
      if (stopped || document.hidden) return;
      if (pending.size) return schedule(500);
      const art = queue.shift();
      if (cache.has(art.intro)) return schedule(0);
      request = acquire(art, true);
      request.done.then(() => {
        request = undefined;
        schedule(300);
      });
    }
    cancelIdle = () => {
      stopped = true;
      clearTimeout(timer);
      if (idleId !== undefined) window.cancelIdleCallback?.(idleId);
      request?.release();
    };
    schedule(1000);
  }

  return { acquire, warm };
}

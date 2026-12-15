import { effectId } from './constants.js';
import { tokenCircle } from './model.js';

export const TINT_ID = effectId('poisoned/tint');
export const TINT_COLOR = '#901ce3';
export const TINT_OPACITY = .1166; // 22% tint at 53% strength
const RESOLUTION = 256;

// Trace only transitions across the alpha threshold. Paired edge midpoints
// keep diagonal islands separate. Even-odd fill preserves transparent holes.
export function traceAlpha(data, n) {
  const stride = 2*n+3;
  const edges = new Map();
  const on = (x,y) => x>=0 && y>=0 && x<n && y<n && data[4*(y*n+x)+3]>=128;
  function join(a,b) {
    if (!edges.has(a)) edges.set(a,[]);
    if (!edges.has(b)) edges.set(b,[]);
    edges.get(a).push(b);
    edges.get(b).push(a);
  }
  for(let y=-1;y<n;y++) for(let x=-1;x<n;x++){
    const a=on(x,y), b=on(x+1,y), d=on(x,y+1), e=on(x+1,y+1);
    if(a===b && a===d && a===e) continue;
    const center=(2*y+3)*stride+2*x+3;
    const top=center-stride, right=center+1, bottom=center+stride, left=center-1;
    if(a===e && b===d){
      join(top,a?left:right);
      join(bottom,a?right:left);
    }else{
      const pair=[];
      if(a!==b) pair.push(top);
      if(b!==e) pair.push(right);
      if(e!==d) pair.push(bottom);
      if(d!==a) pair.push(left);
      join(...pair);
    }
    if(edges.size>16000) return null;
  }
  const commands=[];
  for(const start of edges.keys()){
    let prev=-1, cur=start, last;
    do {
      const [one,two]=edges.get(cur);
      const next=one===prev?two:one;
      edges.delete(cur);
      if(cur===start || next-cur!==last){
        commands.push([cur===start?0:1, (cur%stride-1-n)/2, (Math.floor(cur/stride)-1-n)/2]);
      }
      last=next-cur;
      prev=cur;
      cur=next;
    } while(cur!==start);
    commands.push([5]);
  }
  return commands.length ? commands : null;
}

export class PermanentMediaError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PermanentMediaError';
    this.permanent = true;
  }
}

function isPermanentError(error) {
  if (!error) return false;
  if (error.permanent === true) return true;
  return error.name === 'SecurityError';
}

export async function loadImage(url, signal) {
  if (signal?.aborted) return null;
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.referrerPolicy = 'no-referrer';
  const onAbort = () => {
    image.src = '';
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    image.src = url;
    await image.decode();
    if (signal?.aborted) return null;
    return image;
  } catch (error) {
    if (signal?.aborted) return null;
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function readOutline(url, signal) {
  const image = await loadImage(url, signal);
  if (!image) return null;
  if (!image.naturalWidth || !image.naturalHeight) {
    throw new PermanentMediaError('Empty image dimensions');
  }
  const canvas = document.createElement('canvas');
  try {
    canvas.width = canvas.height = RESOLUTION;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    if (!c || signal?.aborted) return null;
    c.drawImage(image, 0, 0, RESOLUTION, RESOLUTION);
    if (signal?.aborted) return null;
    const commands = traceAlpha(c.getImageData(0, 0, RESOLUTION, RESOLUTION).data, RESOLUTION);
    if (!commands) throw new PermanentMediaError('Untraceable image');
    return commands;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

// Decoding is asynchronous and never blocks the status animation. Optional
// concurrency throttling keeps large scene loads responsive, while optional
// LRU retention avoids re-tracing portraits across scene switches.
export function tintCache(refresh, read=readOutline, options){
  const cache=new Map();
  const retry = options?.delays ? options : null;
  const maxRetries = options?.maxRetries ?? (retry ? 4 : 0);
  const notifyOnFailure = Boolean(options?.notifyOnFailure);
  const maxCompleted = options?.maxCompleted ?? 0;
  const concurrency = options?.concurrency ?? Infinity;
  const timeoutMs = options?.timeoutMs ?? (Number.isFinite(concurrency) || retry ? 10000 : 0);
  const queue = [];
  let activeLoads = 0;

  function drain() {
    while (activeLoads < concurrency && queue.length) {
      const next = queue.shift();
      if (cache.get(next.url) !== next.entry) continue;
      void load(next.url, next.entry);
    }
  }

  function schedule(url, entry) {
    if (cache.get(url) !== entry) return;
    if (activeLoads < concurrency) void load(url, entry);
    else queue.push({ url, entry });
  }

  async function load(url,entry){
    activeLoads++;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let commands;
    let permanent = false;
    try {
      const reading=read(url, controller?.signal);
      if (timeoutMs) {
        Promise.resolve(reading).catch(() => {});
        commands = await Promise.race([
          reading, new Promise(resolve=>{
            entry.cancel = () => {
              controller?.abort();
              resolve(null);
            };
            entry.timer = setTimeout(entry.cancel, timeoutMs);
          }),
        ]);
      } else {
        entry.cancel = () => {
          controller?.abort();
        };
        commands = await reading;
      }
    } catch (error) {
      // Image may be temporarily unavailable or permanently blocked (CORS/untraceable).
      if (!controller?.signal.aborted && isPermanentError(error)) {
        permanent = true;
      }
    } finally {
      clearTimeout(entry.timer);
      entry.timer = undefined;
      entry.cancel = undefined;
      activeLoads--;
    }
    if(cache.get(url)!==entry) {
      drain();
      return;
    }
    if(commands){
      entry.commands=commands;
      entry.failed=false;
      refresh(url);
    } else if(permanent || !retry || entry.failures >= maxRetries){
      entry.failed = true;
      if (notifyOnFailure) refresh(url);
    } else {
      const delay=retry.delays[Math.min(entry.failures++,retry.delays.length-1)];
      entry.timer=setTimeout(()=>schedule(url,entry),delay);
    }
    if (queue.length && Number.isFinite(concurrency)) setTimeout(drain, 0);
    else drain();
  }

  return {
    retain(urls){
      const inactiveCompleted = [];
      for(const [url,entry] of cache) {
        if(urls.has(url)) continue;
        if(!entry.commands || maxCompleted <= 0) {
          clearTimeout(entry.timer);
          cache.delete(url);
          // Stop waiting even when the underlying image never finishes.
          entry.cancel?.();
        } else {
          inactiveCompleted.push(url);
        }
      }
      if (maxCompleted > 0 && inactiveCompleted.length > maxCompleted) {
        const overflow = inactiveCompleted.length - maxCompleted;
        for (let i = 0; i < overflow; i++) cache.delete(inactiveCompleted[i]);
      }
    },
    get(url){
      const existing = cache.get(url);
      if(existing){
        if (maxCompleted > 0) {
          cache.delete(url);
          cache.set(url, existing);
        }
        return existing.commands;
      }
      const entry={commands:null,failures:0,failed:false};
      cache.set(url,entry);
      schedule(url,entry);
      return null;
    },
    isFailed(url){
      return Boolean(cache.get(url)?.failed);
    },
  };
}

export function tintMarker(token,dpi,commands){
  const circle=tokenCircle(token,dpi);
  const rotation = Number.isFinite(token.rotation) ? token.rotation : 0;
  const zIndex = Number.isFinite(token.zIndex) ? token.zIndex : 0;
  const sx = Number.isFinite(token.scale?.x) ? token.scale.x : 1;
  const sy = Number.isFinite(token.scale?.y) ? token.scale.y : 1;
  return {
    status:{id:TINT_ID}, token:token.id, commands,
    position:{x:circle.x,y:circle.y}, rotation,
    scale:{x:circle.width*Math.sign(sx)/RESOLUTION,
           y:circle.height*Math.sign(sy)/RESOLUTION},
    zIndex:zIndex+9, visible:token.visible,
  };
}

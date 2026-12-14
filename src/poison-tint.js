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

export async function readOutline(url) {
  const image=new Image();
  image.crossOrigin='anonymous';
  image.referrerPolicy='no-referrer';
  image.src=url;
  await image.decode();
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=RESOLUTION;
  const c=canvas.getContext('2d');
  c.drawImage(image,0,0,RESOLUTION,RESOLUTION);
  return traceAlpha(c.getImageData(0,0,RESOLUTION,RESOLUTION).data,RESOLUTION);
}

// Decoding is asynchronous and never blocks the status animation. Optional
// concurrency throttling keeps large scene loads responsive, while optional
// LRU retention avoids re-tracing portraits across scene switches.
export function tintCache(refresh, read=readOutline, options){
  const cache=new Map();
  const retry = options?.delays ? options : null;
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
    let commands;
    try {
      const reading=read(url);
      commands=timeoutMs ? await Promise.race([
        reading, new Promise(resolve=>{
          entry.cancel = () => resolve(null);
          entry.timer = setTimeout(entry.cancel, timeoutMs);
        }),
      ]) : await reading;
    } catch {
      // Image may be temporarily unavailable or blocked by CORS.
    } finally {
      clearTimeout(entry.timer);
      entry.cancel = undefined;
      activeLoads--;
    }
    if(cache.get(url)!==entry) {
      drain();
      return;
    }
    if(commands){
      entry.commands=commands;
      refresh(url);
    } else if(retry){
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
      const entry={commands:null,failures:0};
      cache.set(url,entry);
      schedule(url,entry);
      return null;
    },
  };
}

export function tintMarker(token,dpi,commands){
  const circle=tokenCircle(token,dpi);
  return {
    status:{id:TINT_ID}, token:token.id, commands,
    position:{x:circle.x,y:circle.y}, rotation:token.rotation ?? 0,
    scale:{x:circle.width*Math.sign(token.scale.x)/RESOLUTION,
           y:circle.height*Math.sign(token.scale.y)/RESOLUTION},
    zIndex:token.zIndex+9, visible:token.visible,
  };
}

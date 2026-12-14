import { effectId } from './constants.js';
import { tintCache, tintMarker, traceAlpha } from './poison-tint.js';

const resolution = 768;
const fallback = Array.from({length:96}, (_,i) => {
  const angle = i*Math.PI/48;
  return [i ? 1 : 0, 128*Math.cos(angle), 128*Math.sin(angle)];
});
fallback.push([5]);

// Re-sample the perimeter at even distances before smoothing. Otherwise the
// compressed runs from traceAlpha bias the curve towards stair-step corners.
export function smoothRim(commands, n=resolution) {
  const result=[];
  let loop=[];
  for (const [op,x,y] of commands ?? []) {
    if (op!==5) {
      loop.push([x*256/n,y*256/n]);
      continue;
    }
    const points=[];
    let carry=0, area=0;
    for(let i=0;i<loop.length;i++){
      const [a,b]=loop[i], [u,v]=loop[(i+1)%loop.length];
      area+=a*v-b*u;
      const length=Math.hypot(u-a,v-b);
      for(;carry<length;carry+=.95){
        points.push([a+(u-a)*carry/length,b+(v-b)*carry/length]);
      }
      carry-=length;
    }
    loop=[];
    if(Math.abs(area)<12 || points.length<8)continue;
    const count=points.length;
    const curve=[];
    for(let i=0;i<count;i+=2){
      const coord=k=>[1,4,6,4,1].reduce((s,w,j)=>s+w*points[(i+j-2+count)%count][k],0)/16;
      curve.push([coord(0),coord(1)]);
    }
    const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
    result.push([0,...mid(curve.at(-1),curve[0])]);
    curve.forEach((pt,i)=>result.push([2,...pt,...mid(pt,curve[(i+1)%curve.length])]));
    result.push([5]);
  }
  return result.length ? result : null;
}

export async function readRim(url){
  const image=new Image();
  image.crossOrigin='anonymous';
  image.referrerPolicy='no-referrer';
  image.src=url;
  await image.decode();
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d');
  // Trace at 384px (4x fewer pixels than 768px) before normalizing to 256-unit curves.
  for(const n of [384, 256]){
    canvas.width=canvas.height=n;
    ctx.filter='blur(0.8px)';
    ctx.drawImage(image,0,0,n,n);
    const rim=smoothRim(traceAlpha(ctx.getImageData(0,0,n,n).data,n),n);
    if(rim) return rim;
  }
  return null;
}

export function rimCache(refresh, read=readRim, options){
  return tintCache(refresh, read, {
    timeoutMs:10000, delays:[500,1500,4000,15000,60000], ...options,
  });
}

// Keep the halo lit between strikes. Only the three inner highlights intensify.
const beats=[0,260,970,1690,1910,2530];
export function rimPulse(elapsed,intro){
  const t=intro?elapsed:elapsed%3000;
  const starts=intro?[320,930,1310]:beats;
  const age=t-(starts.findLast(s=>s<=t)??-1000);
  const next=starts.find(s=>s>t)??(intro?Infinity:3000);
  return {bright:age<120,delay:Math.min(age<120?120-age:Infinity,next-t)};
}

const bands = [
  ['halo',9,'#ff9300',.028],
  ['outer',6.3,'#ffa208',.055],
  ['glow',4.45,'#ffaf0e',.098],
  ['inner',3.2,'#ffc21e',.15],
  ['gold',2.35,'#ffcc2e',.19],
  ['light',1.65,'#ffdb4e',.38],
  ['core',.78,'#fff8b0',.68],
].map(([name,width,color,opacity])=>({id:effectId('paralyzed/'+name),width,color,opacity}));
const intensities = new Map(bands.map(band=>[band.id,band.opacity]));
export const RIM_IDS = new Set(intensities.keys());
export const PULSE_IDS = new Set(bands.filter(b => b.opacity >= .19).map(b => b.id));
export function pulseOpacity(id,bright){
  const opacity=intensities.get(id);
  if(opacity===undefined)return undefined;
  return bright && PULSE_IDS.has(id) ? opacity+.24 : opacity;
}

export function rimMarkers(token,dpi,commands,bright=false){
  const base=tintMarker(token,dpi,commands??fallback);
  return bands.map((band,i)=>({
    ...base,status:{id:band.id},tintName:'Paralyzed · Golden Pulse',
    opacity:0,stroke:{...band,opacity:pulseOpacity(band.id,bright)},
    zIndex:token.zIndex+5+i*.5,
  }));
}

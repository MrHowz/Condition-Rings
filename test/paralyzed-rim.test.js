import test from 'node:test';
import assert from 'node:assert/strict';
import { STATUS_KEY } from '../src/model.js';
import { effectMarkers } from '../src/marker-layout.js';
import { rimCache, rimMarkers, RIM_IDS, PULSE_IDS, smoothRim, rimPulse, pulseOpacity } from '../src/paralyzed-rim.js';
import { PermanentMediaError } from '../src/poison-tint.js';
import { statusEffects } from '../src/status-effects.js';

const token = {
  id:'medium', position:{x:30,y:60}, scale:{x:-1,y:1}, rotation:30,
  grid:{dpi:512,offset:{x:256,y:128}}, image:{width:512,height:256},
  visible:true,zIndex:3,metadata:{[STATUS_KEY]:[{id:'paralyzed'}]},
};

const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('a shared portrait recovers from decode failure and empty trace without a scene update',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let calls=0,refreshes=0;
  const path=[[0,1,2],[2,3,4,5,6],[5]];
  const cache=rimCache(()=>refreshes++,async ()=>{
    if(++calls===1)throw Error('offline');
    return calls===2?null:path;
  });
  cache.get('a');
  await flush();
  assert.equal(cache.get('a'),null);
  assert.equal(calls,1);
  t.mock.timers.tick(500);
  await flush();
  assert.equal(refreshes,0);
  t.mock.timers.tick(1500);
  await flush();
  assert.equal(cache.get('a'),path);
  assert.equal(refreshes,1);
  t.mock.timers.tick(60000);
  assert.equal(calls,3);
});

test('a stalled decode cannot overwrite the recovered outline and removal cancels retries',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const pending=[];
  let refreshes=0;
  const cache=rimCache(()=>refreshes++,()=>new Promise(resolve=>pending.push(resolve)));
  cache.get('a');
  t.mock.timers.tick(10000);
  await flush();
  t.mock.timers.tick(500);
  const path=[[0,2,3],[5]];
  pending[1](path);
  await flush();
  pending[0]([[5]]);
  await flush();
  assert.equal(cache.get('a'),path);
  cache.get('b');
  pending[2](null);
  await flush();
  cache.get('c');
  cache.retain(new Set());
  pending[3](path);
  await flush();
  t.mock.timers.tick(60000);
  assert.equal(pending.length,4);
  assert.equal(refreshes,1);
});

test('seven gold bands remain lit between shocks',()=>{
  const commands=[[0,0,0],[1,1,1],[1,1,2],[5]];
  const steady=rimMarkers(token,112,commands,false);
  const flash=rimMarkers(token,112,commands,true);
  assert.equal(steady.length,7);
  assert.equal(PULSE_IDS.size,3);
  assert.deepEqual(steady.filter((m,i)=>m.stroke.opacity!==flash[i].stroke.opacity).map(m=>m.status.id), [...PULSE_IDS]);
  assert.deepEqual(new Set(steady.map(l=>l.status.id)),RIM_IDS);
  steady.forEach((layer,i)=>{
    assert.equal(layer.commands,commands);
    assert.equal(layer.opacity,0);
    assert.equal(layer.stroke.opacity,[.028,.055,.098,.15,.19,.38,.68][i]);
    assert.deepEqual(layer.scale,{x:-112/256,y:56/256});
    assert.equal(layer.rotation,30);
    const opacity=pulseOpacity(layer.status.id,true);
    assert.ok(opacity>0 && opacity<=1);
    assert.deepEqual({...layer,stroke:{...layer.stroke,opacity}},flash[i]);
  });
  assert.deepEqual(flash.map(l=>l.stroke.opacity),[.028,.055,.098,.15,.43,.62,.92]);
  assert.deepEqual(rimMarkers(token,112,null)[0].commands.at(-1),[5]);
});

test('Paralyzed uses the correct footprint per mode and disappears on removal',()=>{
  const art=statusEffects.get('paralyzed');
  assert.equal(art.duration,1400);
  assert.equal(art.pixels,512);
  for(const mode of ['animated','static']){
    const [m]=effectMarkers(token,112,()=>true,mode);
    assert.equal(m.effect.intro,mode==='animated');
    assert.equal(m.size,112*(1024/584));
    assert.equal(m.still,undefined);
    assert.ok(rimMarkers(token,112,null).every(l=>l.zIndex<m.zIndex));
  }
  assert.deepEqual(effectMarkers(token,112,()=>true,'animated',undefined,{paralyzed:'off'}),[]);
  assert.deepEqual(effectMarkers({...token,metadata:{}},112),[]);
});

test('rim smooths a closed high-resolution contour and drops isolated noise',()=>{
  const path=smoothRim([[0,-384,-384],[1,384,-384],[1,384,384],[1,-384,384],[5],
    [0,0,0],[1,1,0],[1,0,1],[5]]);
  assert.equal(path.filter(([op])=>op===0).length,1);
  assert.ok(path.slice(1,-1).every(([op,...coords])=>op===2 && coords.every(x=>Math.abs(x)<=128)));
  assert.deepEqual(path.at(-1),[5]);
  assert.deepEqual(path.at(-2).slice(-2),path[0].slice(1));
  assert.equal(smoothRim(null),null);
});

test('Golden Pulse intensifies briefly at the original intro and loop beats',()=>{
  for(const intro of [true,false]){
    for(const t of intro?[320,930,1310]:[0,260,970,1690,1910,2530]){
      assert.equal(rimPulse(t,intro).bright,true);
      assert.equal(rimPulse(t+120,intro).bright,false);
      if(!intro)assert.deepEqual(rimPulse(t+3000,false),rimPulse(t,false));
    }
  }
  assert.equal(rimPulse(670,false).bright,false);
  assert.equal(rimPulse(2999,false).delay,1);
});

test('smoothRim rounds coordinates to 1 decimal place and caps command count on jagged contours', () => {
  // Build a jagged perimeter with > 4,000 units of length in 256-space.
  const jagged = [];
  const teeth = 240;
  for (let i = 0; i < teeth; i++) {
    const a1 = (i / teeth) * Math.PI * 2;
    const a2 = ((i + 0.5) / teeth) * Math.PI * 2;
    jagged.push([i === 0 ? 0 : 1, Math.cos(a1) * 360, Math.sin(a1) * 360]);
    jagged.push([1, Math.cos(a2) * 260, Math.sin(a2) * 260]);
  }
  jagged.push([5]);

  const path = smoothRim(jagged);
  assert.ok(Array.isArray(path) && path.length > 10);
  assert.ok(path.length <= 320, `Expected <= 320 commands, got ${path.length}`);
  assert.deepEqual(path.at(-1), [5]);
  assert.deepEqual(path.at(-2).slice(-2), path[0].slice(1));
  for (const [, ...coords] of path) {
    for (const v of coords) {
      assert.equal(Math.round(v * 10) / 10, v, `Coordinate not rounded to 1 decimal: ${v}`);
    }
  }
});

test('rimCache marks permanent failures failed immediately and triggers refresh for fallback ellipse', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const refreshed = [];
  let calls = 0;
  const cache = rimCache((url) => refreshed.push(url), async (url) => {
    calls++;
    if (url === 'cors') {
      const err = new Error('Blocked');
      err.name = 'SecurityError';
      throw err;
    }
    throw new PermanentMediaError('too many edges');
  });

  cache.get('cors');
  cache.get('noisy');
  await flush();

  assert.equal(calls, 2);
  assert.equal(cache.isFailed('cors'), true);
  assert.equal(cache.isFailed('noisy'), true);
  assert.deepEqual(refreshed.sort(), ['cors', 'noisy']);

  t.mock.timers.tick(180000);
  await flush();
  assert.equal(calls, 2);
});

test('rimMarkers guards against non-finite rotation and zIndex', () => {
  const broken = { ...token, rotation: Number.NaN, zIndex: undefined };
  const layers = rimMarkers(broken, 112, null, false);
  assert.equal(layers.length, 7);
  layers.forEach((layer, i) => {
    assert.equal(layer.rotation, 0);
    assert.equal(layer.zIndex, 5 + i * 0.5);
  });
});

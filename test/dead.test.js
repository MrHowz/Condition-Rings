import test from 'node:test';
import assert from 'node:assert/strict';
import { deadPortraitMarker } from '../src/dead-portrait.js';
import { STATUS_KEY } from '../src/model.js';
import { effectMarkers, tokenMarkers } from '../src/marker-layout.js';

test('Dead portrait tracks an offset flipped token beneath the red stamp in both modes', () => {
  const token = {
    id:'medium', position:{x:30,y:60}, scale:{x:-1,y:1.5}, rotation:30,
    grid:{dpi:512,offset:{x:100,y:128}}, image:{width:512,height:256},
    visible:true, zIndex:3, metadata:{[STATUS_KEY]:[{id:'dead'}]},
  };
  const portrait = deadPortraitMarker(token,112,{width:1024,height:512});
  assert.equal(portrait.size,112);
  assert.deepEqual(portrait.scale,{x:-1,y:1.5});
  assert.equal(portrait.rotation,30);
  for (const mode of ['animated','static']) {
    const [stamp] = effectMarkers(token,112,()=>true,mode);
    assert.equal(stamp.effect.intro,mode==='animated');
    assert.deepEqual(portrait.position,stamp.position);
    assert.ok(portrait.zIndex < stamp.zIndex && stamp.zIndex < tokenMarkers(token,112)[0].zIndex);
  }
  assert.deepEqual(effectMarkers(token,112,()=>true,'off'),[]);
  assert.deepEqual(effectMarkers(token,112,()=>true,'animated',undefined,{dead:'off'}),[]);
  assert.deepEqual(effectMarkers({...token,metadata:{}},112),[]);
});

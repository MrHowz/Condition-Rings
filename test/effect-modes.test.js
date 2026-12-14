import test from 'node:test';
import assert from 'node:assert/strict';
import { STATUS_KEY } from '../src/model.js';
import { sceneMarkers } from '../src/marker-layout.js';
import { effectiveMode, statusEffects } from '../src/status-effects.js';
import { sanitizePreferences } from '../src/preferences.js';
import { shadowAlpha, fearMarkers } from '../src/fear-tint.js';
import { readFileSync } from 'node:fs';

test('Frightened loads the same packaged shadow before and after decoding an outline', () => {
  const token = {
    id:'medium', position:{x:30,y:60}, scale:{x:-1,y:1}, rotation:30,
    grid:{dpi:512,offset:{x:256,y:128}}, image:{width:512,height:256},
    visible:true,zIndex:3,
  };
  const fallback = fearMarkers(token,112,null);
  assert.equal(fallback.length,1);
  const [shadow] = fallback;
  assert.deepEqual(shadow.scale,{x:-1,y:.5});
  assert.equal(shadow.size,112);
  assert.equal(shadow.rotation,30);
  const [pallor, ready] = fearMarkers(token,112,[[0,0,0],[1,1,1],[5]]);
  assert.deepEqual(ready,shadow);
  assert.ok(pallor.zIndex < shadow.zIndex);
  assert.match(shadow.gradient.url, /^\/effects\/frightened-shadow\.png/);
  const file = readFileSync(new URL('../public'+shadow.gradient.url, import.meta.url));
  assert.equal(file.readUInt32BE(16),shadow.gradient.width);
  assert.equal(file.readUInt32BE(20),shadow.gradient.height);
  assert.equal(file[25],6); // RGBA
});

test('Frightened keeps its original intro, loop and video error fallback', () => {
  const art = statusEffects.get('frightened');
  assert.match(art.intro, /frightened-intro\.webm/);
  assert.match(art.resting, /frightened-active\.webm/);
  assert.match(art.static, /frightened-active\.png/);
  assert.equal(art.duration, 1400);
  assert.equal(art.pixels, 896);
  assert.equal(art.scale, 1024 / 584);
});

test('fear shadow fades continuously above the lower face with a deeper curve at the sides', () => {
  const column = Array.from({length:585}, (_,y) => shadowAlpha(.5,y/584));
  assert.equal(column[0], .82);
  assert.equal(column[250], 0);
  assert.ok(shadowAlpha(.05, .43) > shadowAlpha(.5, .43));
  assert.ok(new Set(column.map(v => Math.round(v*255))).size > 120);
  for (let i=1; i<column.length; i++) {
    assert.ok(column[i] <= column[i-1] && column[i-1]-column[i] < .01);
  }
});

test('Medium occupies one grid cell and keeps the same effect ratios across scene resolutions', () => {
  const token = {
    id: 'medium', position: { x: 125, y: 75 }, scale: { x: 1, y: 1 },
    image: { width: 512, height: 512 }, grid: { dpi: 512, offset: { x: 256, y: 256 } },
    visible: true, zIndex: 1,
    metadata: { [STATUS_KEY]: [...statusEffects.keys()].map(id => ({ id })) },
  };
  for (const dpi of [150, 70, 300]) {
    const markers = sceneMarkers(token, dpi);
    assert.equal(markers.filter(m => m.effect && !m.underlay).length, statusEffects.size-1);
    assert.ok(!markers.some(m=>m.effect?.id==='blinded'));
    for (const marker of markers) {
      const scale = marker.effect ? (statusEffects.get(marker.effect.id).scale ?? 1.8) : .19;
      assert.ok(Math.abs(marker.size / dpi - scale) < 1e-6);
      if (marker.effect) assert.deepEqual(marker.position, token.position);
    }
  }
});

test('global effect modes cap individual choices', () => {
  for (const id of statusEffects.keys()) {
    assert.equal(effectiveMode(id, 'animated'), id==='blinded'?'off':'animated');
    assert.equal(effectiveMode(id, 'off'), 'off');
    assert.equal(effectiveMode(id, 'static'), 'static');
    assert.equal(effectiveMode(id, 'static', { [id]: 'off' }), 'off');
    assert.equal(effectiveMode(id, 'animated', { [id]: 'static' }), 'static');
  }
  assert.equal(effectiveMode('charmed','animated'), 'animated');
  assert.equal(effectiveMode('charmed','animated',{charmed:'off'}), 'off');
  assert.equal(effectiveMode('exhaustion','animated'), 'off');
});

test('only supported overrides persist while global playback is disabled', () => {
  const prefs = sanitizePreferences({ effectMode: 'off', effectOverrides: {
    poisoned:'static', frightened:'off', grappled:'static', stunned:'animated',
    unknown:'off', invisible:'bad',
  } });
  assert.deepEqual(prefs.effectOverrides, { poisoned:'static', frightened:'off', grappled:'static' });
  assert.deepEqual(sanitizePreferences(JSON.parse(JSON.stringify(prefs))), prefs);
});

test('personal settings preserve token data, badges and unrelated intros', () => {
  const token = {
    id:'t', position:{x:0,y:0}, rotation:0, zIndex:1, visible:true, scale:{x:1,y:1},
    image:{width:300,height:300}, grid:{dpi:150,offset:{x:150,y:150}},
    metadata:{[STATUS_KEY]:[{id:'restrained'},{id:'stunned'},{id:'grappled'}]},
  };
  const original = structuredClone(token);
  const badges = sceneMarkers(token,150,()=>true,'off');
  assert.equal(badges.length,3);
  const markers = sceneMarkers(token,150,()=>true,'animated',{restrained:'off',stunned:'static'});
  assert.deepEqual(markers.filter(m=>!m.effect), badges);
  assert.deepEqual(markers.filter(m=>m.effect).map(m=>m.effect), [
    {id:'stunned',intro:false,staticOnly:true},
    {id:'grappled',intro:true,staticOnly:false},
  ]);
  assert.deepEqual(token,original);
});

test('Concentration keeps rings below the token and glow above on one status clock', () => {
  const token = {
    id:'medium', position:{x:0,y:0}, scale:{x:1,y:1}, visible:true, zIndex:1,
    grid:{dpi:512,offset:{x:256,y:256}}, image:{width:512,height:512},
    metadata:{[STATUS_KEY]:[{id:'concentration'}]},
  };
  for(const [mode,intro] of [['animated',true],['animated',false]]){
    const markers=sceneMarkers(token,112,()=>intro,mode);
    assert.equal(markers.length,3);
    const [,rings,glow]=markers;
    assert.equal(rings.layer,'PROP');
    assert.equal(glow.layer,'ATTACHMENT');
    assert.equal(rings.underlay,true);
    assert.notEqual(rings.status.id,glow.status.id);
    assert.equal(rings.size,glow.size);
    assert.deepEqual(rings.position,glow.position);
    assert.deepEqual(rings.effect,glow.effect);
    assert.equal(glow.effect.intro,intro);
    assert.equal(glow.effect.staticOnly,mode==='static');
  }
  assert.equal(sceneMarkers(token,112,()=>true,'animated',{concentration:'off'}).length,1);
  assert.deepEqual(sceneMarkers({...token,metadata:{}},112),[]);
});

test('supplied stills replace exactly eight effects in global and individual static mode',()=>{
  const ids=['concentration','dead','unconscious','poisoned',
    'invisible','frightened','charmed','blinded'];
  for(const id of statusEffects.keys()){
    const token={id:'medium',position:{x:1,y:2},scale:{x:1,y:1},visible:true,zIndex:1,
      grid:{dpi:512,offset:{x:256,y:256}},image:{width:512,height:512},
      metadata:{[STATUS_KEY]:[{id}]}};
    const still=sceneMarkers(token,112,()=>true,'static');
    const {effectOverrides}=sanitizePreferences({effectOverrides:{[id]:'static'}});
    assert.deepEqual(sceneMarkers(token,112,()=>true,'animated',effectOverrides),still);
    assert.equal(still.length,2);
    const m=still[1];
    assert.equal(m.effect.staticOnly,true);
    assert.equal(m.effect.intro,false);
    if(ids.includes(id)){
      assert.equal(m.still.url.split('?')[0],'/effects/'+id+'-still.png');
      assert.ok(Math.abs(m.size*m.still.height/m.still.width-112)<.001);
    }else{
      assert.equal(m.still,undefined);
      assert.equal(m.size,112*statusEffects.get(id).scale);
    }
    assert.ok(sceneMarkers(token,112,()=>true,'animated').every(m=>!m.still));
    assert.equal(sceneMarkers(token,112,()=>true,'off',effectOverrides).length,1);
  }
});

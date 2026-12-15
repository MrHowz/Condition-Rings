import test from 'node:test';
import assert from 'node:assert/strict';
import { deadPortraitMarker, readDeadPortrait } from '../src/dead-portrait.js';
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

test('readDeadPortrait handles zero-size SVG, Safari PNG 256px fallback, pixel grayscale, and AbortSignal', async () => {
  const prevImage = globalThis.Image;
  const prevDocument = globalThis.document;
  let mockDims = { w: 0, h: 0 };
  let hangDecode = false;
  let releaseDecode;
  let lastImageSrcs = [];
  let putPixels = null;
  const canvases = [];

  globalThis.Image = class MockImage {
    constructor() {
      this.naturalWidth = mockDims.w;
      this.naturalHeight = mockDims.h;
      this._src = '';
    }
    set src(v) {
      this._src = v;
      lastImageSrcs.push(v);
    }
    get src() { return this._src; }
    decode() {
      if (hangDecode) return new Promise((resolve) => { releaseDecode = resolve; });
      return Promise.resolve();
    }
  };
  globalThis.document = {
    createElement() {
      const canvas = {
        width: 0,
        height: 0,
        getContext(type, opts) {
          assert.equal(type, '2d');
          assert.deepEqual(opts, { willReadFrequently: true });
          // Simulate Safari <=17 without ctx.filter support.
          return {
            drawImage() {},
            getImageData() {
              return { data: new Uint8ClampedArray([200, 100, 50, 255, 10, 20, 30, 0]) };
            },
            putImageData(imgData) {
              putPixels = Array.from(imgData.data);
            },
          };
        },
        toDataURL(mime) {
          // Simulate Safari returning PNG even when webp is requested.
          return `data:image/png;base64,${mime}:${this.width}x${this.height}`;
        },
      };
      canvases.push(canvas);
      return canvas;
    },
  };

  try {
    // 1. SVG with naturalWidth=0 returns null (never caches 1x1 blank).
    mockDims = { w: 0, h: 0 };
    assert.equal(await readDeadPortrait('https://example.test/zero.svg'), null);

    // 2. Safari PNG fallback downscales 1024x512 -> 256x128 and runs pixel-loop grayscale.
    mockDims = { w: 1024, h: 512 };
    const result = await readDeadPortrait('https://example.test/hero.png');
    assert.equal(result.mime, 'image/png');
    assert.equal(result.width, 256);
    assert.equal(result.height, 128);
    assert.match(result.url, /256x128$/);
    const expectedGray = Math.round((0.2126 * 200 + 0.7152 * 100 + 0.0722 * 50) * 0.78);
    assert.deepEqual(putPixels, [expectedGray, expectedGray, expectedGray, 255, 10, 20, 30, 0]);
    assert.equal(canvases.at(-1).width, 0);
    assert.equal(canvases.at(-1).height, 0);

    // 3. AbortSignal clears image.src and skips canvas work.
    lastImageSrcs = [];
    hangDecode = true;
    const controller = new AbortController();
    const pending = readDeadPortrait('https://example.test/slow.png', controller.signal);
    controller.abort();
    releaseDecode();
    assert.equal(await pending, null);
    assert.equal(lastImageSrcs.at(-1), '');
  } finally {
    if (prevImage === undefined) delete globalThis.Image; else globalThis.Image = prevImage;
    if (prevDocument === undefined) delete globalThis.document; else globalThis.document = prevDocument;
  }
});

test('deadPortraitMarker guards against non-finite rotation and zIndex', () => {
  const token = {
    id: 'broken', position: { x: 0, y: 0 }, scale: { x: 1, y: 1 },
    rotation: Number.NaN, zIndex: undefined,
    grid: { dpi: 100, offset: { x: 50, y: 50 } }, image: { width: 100, height: 100 },
    visible: true,
  };
  const marker = deadPortraitMarker(token, 100, { width: 256, height: 256 });
  assert.equal(marker.rotation, 0);
  assert.equal(marker.zIndex, 0.5);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCropPct,
  createDefaultLiveSceneConfig,
  createDefaultSceneLayer,
  DEFAULT_CHROMA_KEY_CONFIG,
  popChromaHistory,
  pushChromaHistory,
  reorderSceneLayer,
  resetChromaField,
  sanitizeHttpBrowserUrl,
} from './liveSceneHelpers';

test('reorderSceneLayer supports Top, Front, Up, Down, Back, Bottom Z-order operations cleanly', () => {
  const cam = createDefaultSceneLayer('camera', { id: 'cam', zIndex: 0 });
  const bg = createDefaultSceneLayer('video', { id: 'bg', zIndex: 1 });
  const call = createDefaultSceneLayer('call', { id: 'call', zIndex: 2 });

  // Send bg to bottom/back so it acts as background (zIndex 0)
  const bgBottom = reorderSceneLayer([cam, bg, call], 'bg', 'bottom');
  assert.deepEqual(
    bgBottom.map((l) => l.id),
    ['bg', 'cam', 'call']
  );
  assert.deepEqual(
    bgBottom.map((l) => l.zIndex),
    [0, 1, 2]
  );

  // Move cam to top/front
  const camTop = reorderSceneLayer(bgBottom, 'cam', 'top');
  assert.deepEqual(
    camTop.map((l) => l.id),
    ['bg', 'call', 'cam']
  );

  // Move call down 1 step
  const callDown = reorderSceneLayer(camTop, 'call', 'down');
  assert.deepEqual(
    callDown.map((l) => l.id),
    ['call', 'bg', 'cam']
  );

  // Move call up 1 step
  const callUp = reorderSceneLayer(callDown, 'call', 'up');
  assert.deepEqual(
    callUp.map((l) => l.id),
    ['bg', 'call', 'cam']
  );
});

test('clampCropPct bounds top/bottom/left/right crop safely between 0 and 45', () => {
  assert.equal(clampCropPct(-10), 0);
  assert.equal(clampCropPct(18.6), 19);
  assert.equal(clampCropPct(80), 45);
  assert.equal(clampCropPct(Number.NaN), 0);
});

test('sanitizeHttpBrowserUrl allows http/https and rejects javascript/data/file URLs', () => {
  assert.equal(sanitizeHttpBrowserUrl('https://news.example.com/ticker'), 'https://news.example.com/ticker');
  assert.equal(sanitizeHttpBrowserUrl('score.example.com'), 'https://score.example.com/');
  assert.equal(sanitizeHttpBrowserUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeHttpBrowserUrl('data:text/html,<script>alert(1)</script>'), '');
});

test('createDefaultLiveSceneConfig seeds visible camera layer with default chroma settings and stage bg', () => {
  const cfg = createDefaultLiveSceneConfig('usb-hdmi-1');
  assert.equal(cfg.layers.length, 1);
  assert.equal(cfg.layers[0].type, 'camera');
  assert.equal(cfg.layers[0].deviceId, 'usb-hdmi-1');
  assert.equal(cfg.layers[0].chromaKey?.mode, 'color');
  assert.equal(cfg.cgOverlayMode, 'all');
  assert.equal(cfg.backgroundColor, '#04070d');
});

test('resetChromaField resets individual chroma sliders/color without clearing other options or active toggle', () => {
  const dirty = {
    ...DEFAULT_CHROMA_KEY_CONFIG,
    enabled: true,
    mode: 'color' as const,
    color: '#d92626',
    similarity: 77,
    smoothness: 44,
    spill: 90,
  };
  const resetColor = resetChromaField(dirty, 'color');
  assert.equal(resetColor.color, DEFAULT_CHROMA_KEY_CONFIG.color);
  assert.equal(resetColor.similarity, 77);
  assert.equal(resetColor.enabled, true);

  const resetSim = resetChromaField(dirty, 'similarity');
  assert.equal(resetSim.similarity, DEFAULT_CHROMA_KEY_CONFIG.similarity);
  assert.equal(resetSim.color, '#d92626');

  const resetAll = resetChromaField(dirty, 'all');
  assert.equal(resetAll.color, DEFAULT_CHROMA_KEY_CONFIG.color);
  assert.equal(resetAll.similarity, DEFAULT_CHROMA_KEY_CONFIG.similarity);
  assert.equal(resetAll.smoothness, DEFAULT_CHROMA_KEY_CONFIG.smoothness);
  assert.equal(resetAll.spill, DEFAULT_CHROMA_KEY_CONFIG.spill);
  assert.equal(resetAll.enabled, true);
});

test('pushChromaHistory and popChromaHistory restore previous layer chroma settings cleanly', () => {
  let stack = pushChromaHistory([], {
    layerId: 'cam-1',
    chromaKey: { ...DEFAULT_CHROMA_KEY_CONFIG, enabled: true, color: '#00b140' },
    label: 'Initial',
  });
  stack = pushChromaHistory(stack, {
    layerId: 'cam-1',
    chromaKey: { ...DEFAULT_CHROMA_KEY_CONFIG, enabled: true, color: '#d92626' },
    label: 'Wrong Red',
  });
  const pop1 = popChromaHistory(stack, 'cam-1');
  assert.equal(pop1.entry?.chromaKey.color, '#d92626');
  const pop2 = popChromaHistory(pop1.nextStack, 'cam-1');
  assert.equal(pop2.entry?.chromaKey.color, '#00b140');
  assert.equal(pop2.nextStack.length, 0);
});

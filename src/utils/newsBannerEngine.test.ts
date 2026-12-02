import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBottomFlashState,
  computeLogoPanelGeometry,
  computeNewsStoryState,
  createDefaultNewsBannerConfig,
  mergeNewsBannerConfig,
  resolveNewsBannerTokens,
} from './newsBannerEngine';

test('computeLogoPanelGeometry keeps channel logo box strictly above info strip with positive gap', () => {
  for (const fontSize of [12, 21, 30, 36]) {
    const g = computeLogoPanelGeometry({
      y: 880,
      topHeight: 148,
      sx: 1,
      sy: 1,
      hasInfo: true,
      infoStripFontSize: fontSize,
    });
    assert.ok(g.gap >= 4, `expected positive gap, got ${g.gap}`);
    assert.ok(
      g.logoBoxY + g.logoBoxH + g.gap <= g.stripY + 0.001,
      `logo box (${g.logoBoxY + g.logoBoxH}) + gap (${g.gap}) must not overlap stripY (${g.stripY})`
    );
    assert.ok(g.infoH <= Math.round(148 * 0.34), 'info strip must not exceed 34% of topHeight');
  }
});

test('mergeNewsBannerConfig preserves defaults and custom font families across sections', () => {
  const merged = mergeNewsBannerConfig(
    {
      afterLiveTop: true,
      logo: {
        ...createDefaultNewsBannerConfig().logo,
        infoStripFontFamily: 'Noto Sans Tamil',
      },
      dateTime: {
        ...createDefaultNewsBannerConfig().dateTime,
        fontFamily: 'Impact',
      },
      bottomFlash: {
        ...createDefaultNewsBannerConfig().bottomFlash,
        fontFamily: 'Oswald',
      },
    },
    '/uploads/logo.png'
  );
  assert.equal(merged.afterLiveTop, true);
  assert.equal(merged.logo.logoUrl, '/uploads/logo.png');
  assert.equal(merged.logo.infoStripFontFamily, 'Noto Sans Tamil');
  assert.equal(merged.dateTime.fontFamily, 'Impact');
  assert.equal(merged.bottomFlash.fontFamily, 'Oswald');
});

test('computeNewsStoryState rotates breaking intro -> story phase across enabled stories', () => {
  const cfg = createDefaultNewsBannerConfig();
  cfg.perNewsDurationSec = 10;
  cfg.breaking.introDurationSec = 2;

  const atBreaking = computeNewsStoryState(cfg, 0.5);
  assert.equal(atBreaking.phase, 'breaking');
  assert.equal(atBreaking.itemIndex, 0);

  const atStory1 = computeNewsStoryState(cfg, 3.0);
  assert.equal(atStory1.phase, 'story');
  assert.equal(atStory1.itemIndex, 0);

  const atStory2 = computeNewsStoryState(cfg, 13.0);
  assert.equal(atStory2.phase, 'story');
  assert.equal(atStory2.itemIndex, 1);
});

test('computeBottomFlashState cycles title -> scroll phases', () => {
  const cfg = createDefaultNewsBannerConfig();
  cfg.bottomFlash.titleShowSec = 1.5;
  cfg.bottomFlash.scrollDurationSec = 10;

  assert.equal(computeBottomFlashState(cfg, 0.4).phase, 'title');
  assert.equal(computeBottomFlashState(cfg, 3.5).phase, 'scroll');
});

test('resolveNewsBannerTokens expands {time}, {date}, {day} placeholders', () => {
  const sampleDate = new Date(2026, 3, 15, 14, 5, 9);
  const resolved = resolveNewsBannerTokens('{day} | {date} | {time}', sampleDate);
  assert.match(resolved, /^WED \| 15 APR 2026 \| 2:05:09 PM$/);
});

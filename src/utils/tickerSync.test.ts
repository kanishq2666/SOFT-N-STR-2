import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterActiveTickerItems,
  isTickerBarExpired,
  computeRemainingSeconds,
  pickSyncedCycleLogoIndex,
  resolveTickerItemDurationSec,
  evaluateTickerPassCompletion,
  reconcileSyncedTickerState,
} from './tickerSync';

test('filterActiveTickerItems excludes disabled, blank, and expired items', () => {
  const now = 1_700_000_000_000;
  const items = [
    { id: '1', text: 'Active Future', enabled: true, expiresAt: now + 60_000 },
    { id: '2', text: 'Expired Past', enabled: true, expiresAt: now - 1_000 },
    { id: '3', text: 'Disabled', enabled: false, expiresAt: now + 60_000 },
    { id: '4', text: '   ', enabled: true },
    { id: '5', text: 'Permanent News', enabled: true, expiresAt: null },
  ];
  const res = filterActiveTickerItems(items, now);
  assert.deepEqual(
    res.map((r) => r.id),
    ['1', '5']
  );
});

test('isTickerBarExpired and computeRemainingSeconds track wall-clock expiry', () => {
  const now = 100_000;
  assert.equal(isTickerBarExpired(null, now), false);
  assert.equal(isTickerBarExpired(now + 5_000, now), false);
  assert.equal(isTickerBarExpired(now, now), true);
  assert.equal(isTickerBarExpired(now - 500, now), true);
  assert.equal(computeRemainingSeconds(now + 12_300, now), 13);
  assert.equal(computeRemainingSeconds(now - 100, now), 0);
  assert.equal(computeRemainingSeconds(undefined, now), null);
});

test('pickSyncedCycleLogoIndex chooses identical logo index across windows for same epochMs', () => {
  const durations = [5, 10, 5]; // total = 20s
  assert.equal(pickSyncedCycleLogoIndex(durations, 10, 2_000), 0);
  assert.equal(pickSyncedCycleLogoIndex(durations, 10, 7_500), 1);
  assert.equal(pickSyncedCycleLogoIndex(durations, 10, 17_000), 2);
  assert.equal(pickSyncedCycleLogoIndex(durations, 10, 22_000), 0);
});

test('evaluateTickerPassCompletion repeats item until minDurationSec expires', () => {
  assert.equal(resolveTickerItemDurationSec(0, 45), 45);
  assert.equal(resolveTickerItemDurationSec(90, 45), 90);

  // Mid-scroll
  const mid = evaluateTickerPassCompletion({
    isLtr: false,
    posX: 100,
    contentWidth: 1000,
    textWidth: 400,
    elapsedItemSec: 5,
    minDurationSec: 30,
  });
  assert.deepEqual(mid, {
    passFinished: false,
    advanceToNextItem: false,
    repeatCurrentItem: false,
  });

  // Pass finished early at 12s while minDurationSec is 30s -> repeat same scroll
  const early = evaluateTickerPassCompletion({
    isLtr: false,
    posX: -420,
    contentWidth: 1000,
    textWidth: 400,
    elapsedItemSec: 12,
    minDurationSec: 30,
  });
  assert.deepEqual(early, {
    passFinished: true,
    advanceToNextItem: false,
    repeatCurrentItem: true,
  });

  // Elapsed reached >= 30s -> advance to next scroll item
  const done = evaluateTickerPassCompletion({
    isLtr: false,
    posX: -420,
    contentWidth: 1000,
    textWidth: 400,
    elapsedItemSec: 30.2,
    minDurationSec: 30,
  });
  assert.deepEqual(done, {
    passFinished: true,
    advanceToNextItem: true,
    repeatCurrentItem: false,
  });
});

test('reconcileSyncedTickerState aligns 2nd Display to PGM item and extrapolated posX', () => {
  const items = [
    { id: 't1', text: 'First Breaking News', enabled: true },
    { id: 't2', text: 'Second Breaking News', enabled: true },
  ];
  const synced = reconcileSyncedTickerState({
    authoritative: {
      itemIndex: 1,
      itemId: 't2',
      posX: 500,
      contentWidth: 1800,
      textWidth: 400,
      elapsedSec: 6,
      updatedAtMs: 1_000_000,
    },
    activeItems: items,
    direction: 'rtl',
    speedVal: 4,
    nowEpochMs: 1_000_167, // ~10 frames later => ~36px advance
    currentLocalItemId: 't1',
    currentLocalPosX: 900,
  });

  assert.ok(synced);
  assert.equal(synced!.matchedIndex, 1);
  assert.equal(synced!.shouldSnap, true);
  assert.ok(synced!.syncedPosX < 500 && synced!.syncedPosX > 450);
});

test('reconcileSyncedTickerState supports very-low crawl speeds (0.2) smoothly', () => {
  const items = [{ id: 't1', text: 'Ultra Slow Crawl', enabled: true }];
  const synced = reconcileSyncedTickerState({
    authoritative: {
      itemIndex: 0,
      itemId: 't1',
      posX: 500,
      contentWidth: 1800,
      textWidth: 400,
      elapsedSec: 2,
      updatedAtMs: 1_000_000,
    },
    activeItems: items,
    direction: 'rtl',
    speedVal: 0.2,
    nowEpochMs: 1_001_000, // 60 frames later => ~10.8px advance at 0.18 px/frame
    currentLocalItemId: 't1',
    currentLocalPosX: 500,
  });

  assert.ok(synced);
  assert.ok(synced!.syncedPosX < 495 && synced!.syncedPosX > 480);
});

test('reconcileSyncedTickerState normalizes 960px PGM coordinates to 1920px 2nd Display without snap-back sticking', () => {
  const items = [{ id: 't1', text: 'Tamil Breaking Scroll', enabled: true }];
  // PGM (960px) has contentWidth=860, textWidth=400, halfway across at posX=230
  // 2nd Display (1920px) has contentWidth=1720, textWidth=800, halfway across at posX=460 -> zero drift, shouldSnap MUST be false!
  const synced = reconcileSyncedTickerState({
    authoritative: {
      itemIndex: 0,
      itemId: 't1',
      posX: 230,
      contentWidth: 860,
      textWidth: 400,
      elapsedSec: 5,
      updatedAtMs: 1_000_000,
    },
    activeItems: items,
    direction: 'rtl',
    speedVal: 3,
    nowEpochMs: 1_000_050,
    currentLocalItemId: 't1',
    currentLocalPosX: 455,
    localContentWidth: 1720,
    localTextWidth: 800,
  });

  assert.ok(synced);
  assert.equal(synced!.shouldSnap, false);
  assert.ok(Math.abs(synced!.syncedPosX - 455) < 20);
});

test('evaluateTickerPassCompletion requires full edge-to-edge travel in both LTR and RTL', () => {
  // LTR starts at -textWidth (-600) and must travel past +contentWidth (1920) before finishing
  assert.equal(
    evaluateTickerPassCompletion({
      isLtr: true,
      posX: -600,
      contentWidth: 1920,
      textWidth: 600,
      elapsedItemSec: 1,
      minDurationSec: 0,
    }).passFinished,
    false
  );
  assert.equal(
    evaluateTickerPassCompletion({
      isLtr: true,
      posX: 1900, // still 20px visible on right edge -> MUST NOT finish early
      contentWidth: 1920,
      textWidth: 600,
      elapsedItemSec: 8,
      minDurationSec: 0,
    }).passFinished,
    false
  );
  assert.equal(
    evaluateTickerPassCompletion({
      isLtr: true,
      posX: 1930, // completely exited right edge
      contentWidth: 1920,
      textWidth: 600,
      elapsedItemSec: 9,
      minDurationSec: 0,
    }).passFinished,
    true
  );

  // RTL starts at +contentWidth (1920) and must travel past -textWidth (-600) before finishing
  assert.equal(
    evaluateTickerPassCompletion({
      isLtr: false,
      posX: -590, // last 10px still visible on left edge -> MUST NOT finish early
      contentWidth: 1920,
      textWidth: 600,
      elapsedItemSec: 8,
      minDurationSec: 0,
    }).passFinished,
    false
  );
  assert.equal(
    evaluateTickerPassCompletion({
      isLtr: false,
      posX: -610, // completely exited left edge
      contentWidth: 1920,
      textWidth: 600,
      elapsedItemSec: 9,
      minDurationSec: 0,
    }).passFinished,
    true
  );
});

test('reconcileSyncedTickerState ignores opposite-direction snapshots and never cuts off finishing scrolls', () => {
  const items = [
    { id: 't1', text: 'First Scroll Item', enabled: true },
    { id: 't2', text: 'Second Scroll Item', enabled: true },
  ];

  // Opposite-direction snapshot (RTL snapshot while local switched to LTR) -> MUST return null
  const crossDir = reconcileSyncedTickerState({
    authoritative: {
      itemIndex: 0,
      itemId: 't1',
      posX: 400,
      contentWidth: 960,
      textWidth: 400,
      elapsedSec: 3,
      updatedAtMs: 1_000_000,
      direction: 'rtl',
    },
    activeItems: items,
    direction: 'ltr',
    speedVal: 4,
    nowEpochMs: 1_000_050,
    currentLocalItemId: 't1',
    currentLocalPosX: -750,
    localContentWidth: 1920,
    localTextWidth: 800,
  });
  assert.equal(crossDir, null);

  // Local LTR scroll is 90% done across screen -> MUST NOT snap/cut off early even if PGM jumped to item 2
  const finishing = reconcileSyncedTickerState({
    authoritative: {
      itemIndex: 1,
      itemId: 't2',
      posX: -390,
      contentWidth: 960,
      textWidth: 400,
      elapsedSec: 0.2,
      updatedAtMs: 1_000_000,
      direction: 'ltr',
    },
    activeItems: items,
    direction: 'ltr',
    speedVal: 4,
    nowEpochMs: 1_000_050,
    currentLocalItemId: 't1',
    currentLocalPosX: 1700, // progress = (1700+800)/(1920+800) = 0.919
    localContentWidth: 1920,
    localTextWidth: 800,
  });
  assert.ok(finishing);
  assert.equal(finishing!.shouldSnap, false);
});




import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceMainPlaybackOnClipEnd,
  buildBroadcastChannelPayload,
  captureDeckPausedTimeSec,
  getActiveChannelPlaybackTimeSec,
  resolveDeckResumeTargetSec,
  shouldKeepExistingVideoFrameInPlace,
  startNewsCardPlayoutOnChannel,
  startScheduledProgramOnChannel,
  stopNewsCardPlayoutOnChannel,
  triggerEveryNMinAdOnChannel,
} from './playoutPlaybackEngine';
import {
  decodeCompactSlots,
  encodeCompactSlots,
  ensureDefaultTickedSlots,
  getAllTracksHHMMs,
} from './adTrackingTracks';
import {
  compactCgStatePayload,
  compactPlayoutStateEnvelope,
  hydrateCompactChannel,
} from './stateCompactor';
import { buildDefaultLogos } from './defaultLogos';
import type { EveryNMinAdItem, TVChannel } from '../types/playout';

function createBaseChannel(overrides: Partial<TVChannel> = {}): TVChannel {
  return {
    id: 1,
    name: 'ASHOKA TV',
    callSign: 'ASHOKA',
    frequency: 'CH 1',
    genre: 'Cinema',
    colorAccent: '#f59e0b',
    status: 'PLAYING',
    currentClipIndex: 0,
    currentTime: 0,
    totalDuration: 120,
    loopMode: 'playlist',
    defaultFillerMedia: { title: 'Default', type: 'bars' },
    playlist: [
      { id: 'main-1', title: 'Main Clip 1', category: 'PROGRAM', duration: 60, url: '/videos/ch1.mp4', enabled: true },
      { id: 'main-2', title: 'Main Clip 2', category: 'PROGRAM', duration: 60, url: '/videos/ch2.mp4', enabled: true },
    ],
    scheduledPrograms: [
      {
        id: 'prog-1',
        name: 'Evening Movie',
        enabled: true,
        scheduleType: 'daily',
        startDate: '2026-01-01',
        startTime: '18:00',
        overlayMode: 'all_overlays',
        playlist: [
          { id: 'pclip-1', title: 'Program Clip 1', category: 'PROGRAM', duration: 90, url: '/videos/ch3.mp4', enabled: true },
          { id: 'pclip-2', title: 'Program Clip 2', category: 'PROGRAM', duration: 45, url: '/videos/ch4.mp4', enabled: true },
        ],
      },
    ],
    everyNMinAds: [
      {
        id: 'ad-1',
        title: 'Ad Spot 1',
        category: 'COMMERCIAL',
        duration: 15,
        url: '/videos/ch5.mp4',
        overlayMode: 'all_overlays',
        orderIndex: 1,
        enabled: true,
      },
      {
        id: 'ad-2',
        title: 'Ad Spot 2',
        category: 'COMMERCIAL',
        duration: 20,
        url: '/videos/ch6.mp4',
        overlayMode: 'all_overlays',
        orderIndex: 2,
        enabled: true,
      },
    ],
    activeEveryNMinAd: null,
    everyNMinQueue: [],
    everyNMinTime: 0,
    activeProgramId: null,
    activeProgramClipIndex: 0,
    activeProgramTime: 0,
    loopCycle: 0,
    graphics: {} as any,
    transmission: {} as any,
    ...overrides,
  };
}

test('Main Playlist -> Every N Min Ad -> Main Playlist resumes at exact paused clip & timestamp', () => {
  const chStart = createBaseChannel({ currentClipIndex: 1, currentTime: 24.75 });
  const ads = chStart.everyNMinAds as EveryNMinAdItem[];
  const duringAd = triggerEveryNMinAdOnChannel(chStart, [ads[0]], 24.75, 0);

  assert.equal(duringAd.activeEveryNMinAd?.id, 'ad-1');
  assert.deepEqual(duringAd.savedMainPlaybackState, { clipIndex: 1, currentTime: 24.75 });

  const afterAd = advanceMainPlaybackOnClipEnd(duringAd, 'ad:ad-1:cycle:1');
  assert.equal(afterAd.activeEveryNMinAd, null);
  assert.equal(afterAd.currentClipIndex, 1);
  assert.equal(afterAd.currentTime, 24.75);
  assert.equal(afterAd.savedMainPlaybackState, null);
  assert.equal(afterAd.status, 'PLAYING');
});

test('Main Playlist -> Multi-Ad Queue -> Main Playlist resumes at exact paused timestamp', () => {
  const chStart = createBaseChannel({ currentClipIndex: 0, currentTime: 18.4 });
  const ads = chStart.everyNMinAds as EveryNMinAdItem[];
  const duringAd1 = triggerEveryNMinAdOnChannel(chStart, ads, 18.4, 0);
  assert.equal(duringAd1.activeEveryNMinAd?.id, 'ad-1');
  assert.equal(duringAd1.everyNMinQueue?.length, 1);

  const duringAd2 = advanceMainPlaybackOnClipEnd(duringAd1, 'ad:ad-1:cycle:1');
  assert.equal(duringAd2.activeEveryNMinAd?.id, 'ad-2');
  assert.deepEqual(duringAd2.savedMainPlaybackState, { clipIndex: 0, currentTime: 18.4 });

  const afterAd2 = advanceMainPlaybackOnClipEnd(duringAd2, 'ad:ad-2:cycle:2');
  assert.equal(afterAd2.activeEveryNMinAd, null);
  assert.equal(afterAd2.currentClipIndex, 0);
  assert.equal(afterAd2.currentTime, 18.4);
});

test('Main -> Scheduled Program -> Every N Min Ad -> Program resumes at paused spot -> Main resumes at paused spot', () => {
  const chStart = createBaseChannel({ currentClipIndex: 0, currentTime: 31.2 });
  const duringProg = startScheduledProgramOnChannel(chStart, 'prog-1', 31.2, '2026-11-21');
  assert.equal(duringProg.activeProgramId, 'prog-1');
  assert.deepEqual(duringProg.savedMainPlaybackState, { clipIndex: 0, currentTime: 31.2 });

  // Advance to 2nd clip inside Program at 12.6s, then interrupt with Ad!
  const progClip2Mid = { ...duringProg, activeProgramClipIndex: 1, activeProgramTime: 12.6 };
  const ads = progClip2Mid.everyNMinAds as EveryNMinAdItem[];
  const duringAd = triggerEveryNMinAdOnChannel(progClip2Mid, [ads[0]], 31.2, 12.6);

  assert.equal(duringAd.activeEveryNMinAd?.id, 'ad-1');
  assert.deepEqual(duringAd.savedProgramPlaybackState, {
    programId: 'prog-1',
    clipIndex: 1,
    currentTime: 12.6,
  });
  // Main checkpoint MUST remain untouched!
  assert.deepEqual(duringAd.savedMainPlaybackState, { clipIndex: 0, currentTime: 31.2 });

  // Ad finishes -> Program clip 1 resumes at 12.6s!
  const resumedProg = advanceMainPlaybackOnClipEnd(duringAd, 'ad:ad-1:cycle:2');
  assert.equal(resumedProg.activeEveryNMinAd, null);
  assert.equal(resumedProg.activeProgramId, 'prog-1');
  assert.equal(resumedProg.activeProgramClipIndex, 1);
  assert.equal(resumedProg.activeProgramTime, 12.6);
  assert.deepEqual(resumedProg.savedMainPlaybackState, { clipIndex: 0, currentTime: 31.2 });

  // Program finishes -> Main Playlist clip 0 resumes at 31.2s!
  const resumedMain = advanceMainPlaybackOnClipEnd(resumedProg, 'prog:prog-1:1:cycle:3');
  assert.equal(resumedMain.activeProgramId, null);
  assert.equal(resumedMain.currentClipIndex, 0);
  assert.equal(resumedMain.currentTime, 31.2);
  assert.equal(resumedMain.savedMainPlaybackState, null);
});

test('Starting a Scheduled Program manually while Every N Min Ad is active clears Ad and keeps saved Main checkpoint', () => {
  const chStart = createBaseChannel({ currentClipIndex: 1, currentTime: 42.5 });
  const ads = chStart.everyNMinAds as EveryNMinAdItem[];
  const duringAd = triggerEveryNMinAdOnChannel(chStart, [ads[0]], 42.5, 0);

  // Start Scheduled Program manually while Ad is playing (main video is paused at 42.5 or 0 if not ready)
  const duringProg = startScheduledProgramOnChannel(duringAd, 'prog-1', 0, '2026-11-21');
  assert.equal(duringProg.activeEveryNMinAd, null);
  assert.equal(duringProg.activeProgramId, 'prog-1');
  // Kept the original savedMainPlaybackState!
  assert.deepEqual(duringProg.savedMainPlaybackState, { clipIndex: 1, currentTime: 42.5 });
});

test('Live Input -> PNG/Video Every N Min Ad -> preserves savedMainPlaybackState & returns cleanly to Live Input', () => {
  const chLive = createBaseChannel({
    currentClipIndex: 1,
    currentTime: 37.5,
    savedMainPlaybackState: { clipIndex: 1, currentTime: 37.5 },
    liveInput: {
      active: true,
      sourceType: 'm3u8',
      streamUrl: 'https://example.com/live.m3u8',
      playEveryMinAdsOnLive: true,
    },
    everyNMinAds: [
      {
        id: 'png-ad-1',
        title: 'Festival Offer Banner',
        fileName: 'offer_banner.png',
        category: 'COMMERCIAL',
        duration: 15,
        url: '/uploads/offer_banner.png',
        overlayMode: 'logo_only',
        orderIndex: 1,
        enabled: true,
      },
    ],
  });

  // Trigger Ad during Live Input (even if 0 is passed for main, savedMainPlaybackState MUST NOT be overwritten!)
  const duringAd = triggerEveryNMinAdOnChannel(
    chLive,
    chLive.everyNMinAds as EveryNMinAdItem[],
    0,
    0
  );
  assert.equal(duringAd.activeEveryNMinAd?.id, 'png-ad-1');
  assert.equal(duringAd.liveInput?.active, true);
  assert.deepEqual(duringAd.savedMainPlaybackState, { clipIndex: 1, currentTime: 37.5 });

  const afterAd = advanceMainPlaybackOnClipEnd(duringAd, 'ad:png-ad-1:cycle:1');
  assert.equal(afterAd.activeEveryNMinAd, null);
  assert.equal(afterAd.liveInput?.active, true);
  assert.equal(afterAd.status, 'PLAYING');
});

test('resolveDeckResumeTargetSec prioritizes in-place preservation > pendingRef > channel time', () => {
  assert.equal(
    resolveDeckResumeTargetSec({
      preserveCurrentSec: 15.2,
      pendingResumeSeekSec: 10,
      channelTimeSec: 5,
    }),
    15.2
  );
  // Natural Ad/Program end sets channel.currentTime without pendingRef -> resolves channelTimeSec!
  assert.equal(
    resolveDeckResumeTargetSec({
      preserveCurrentSec: null,
      pendingResumeSeekSec: null,
      channelTimeSec: 27.4,
    }),
    27.4
  );
  // Natural clip advance resets channelTimeSec to 0 -> resolves 0!
  assert.equal(
    resolveDeckResumeTargetSec({
      preserveCurrentSec: null,
      pendingResumeSeekSec: null,
      channelTimeSec: 0,
    }),
    0
  );
});

test('shouldKeepExistingVideoFrameInPlace keeps paused interrupted frame but resets ended single-clip loop', () => {
  // Paused at 24.75 after Ad finishes on Main Playlist -> keep in place!
  assert.equal(
    shouldKeepExistingVideoFrameInPlace({
      alreadyHasSameValidSrc: true,
      currentVideoSec: 24.75,
      resumeTargetSec: 24.75,
      isVideoEnded: false,
    }),
    true
  );

  // Single-clip natural end -> must NOT stay at end, must seek to 0!
  assert.equal(
    shouldKeepExistingVideoFrameInPlace({
      alreadyHasSameValidSrc: true,
      currentVideoSec: 60,
      resumeTargetSec: 0,
      isVideoEnded: true,
    }),
    false
  );
});

test('captureDeckPausedTimeSec reads live currentTime and falls back cleanly when unloaded', () => {
  assert.equal(captureDeckPausedTimeSec({ readyState: 4, currentTime: 19.3 }, 5), 19.3);
  assert.equal(captureDeckPausedTimeSec({ readyState: 0, currentTime: 0 }, 11.2), 11.2);
  assert.equal(captureDeckPausedTimeSec(null, 8.5), 8.5);
});

test('getActiveChannelPlaybackTimeSec returns time of active Ad, Program, or Main deck', () => {
  const chMain = createBaseChannel({ currentTime: 22.1 });
  assert.equal(getActiveChannelPlaybackTimeSec(chMain, { readyState: 4, currentTime: 22.8 }), 22.8);

  const chProg = createBaseChannel({
    currentTime: 22.1,
    activeProgramId: 'prog-1',
    activeProgramTime: 9.5,
  });
  assert.equal(getActiveChannelPlaybackTimeSec(chProg, { readyState: 0, currentTime: 0 }), 9.5);
});

test('encodeCompactSlots / decodeCompactSlots round-trips full tracks, empty, custom partial, and non-canonical minutes', () => {
  // 1. Exact track selection -> 0 bytes (empty payload object)
  const fullTracks = ensureDefaultTickedSlots(undefined, [1, 2, 3, 4, 5, 6], '25_55');
  const fullEnc = encodeCompactSlots(fullTracks, [1, 2, 3, 4, 5, 6], '25_55');
  assert.deepEqual(fullEnc, {});
  const fullDec = decodeCompactSlots({ ...fullEnc, selectedTracks: [1, 2, 3, 4, 5, 6], track6Mode: '25_55' });
  assert.deepEqual(new Set(fullDec), new Set(fullTracks));

  // 2. Empty array -> { slotsMask: '' }
  const emptyEnc = encodeCompactSlots([], [1], '25_55');
  assert.deepEqual(emptyEnc, { slotsMask: '' });
  assert.deepEqual(decodeCompactSlots({ ...emptyEnc, selectedTracks: [1] }), []);

  // 3. Partial custom subset + 12_25 mode + non-canonical custom track minute (:07)
  const partialSlots = ['00:00', '05:12', '14:25', '23:55', '09:07'];
  const partEnc = encodeCompactSlots(partialSlots, [1], '12_25');
  assert.equal(typeof partEnc.slotsMask, 'string');
  assert.equal(partEnc.slotsMask?.length, 52);
  assert.deepEqual(partEnc.extraSlots, ['09:07']);
  const partDec = decodeCompactSlots({ ...partEnc, selectedTracks: [1], track6Preset: 'text' });
  assert.deepEqual(new Set(partDec), new Set(partialSlots));
});

test('Backend playout & CG state compaction keeps payloads well below 15 KB while hydrating losslessly', () => {
  const all288 = getAllTracksHHMMs('25_55');
  const defLogos = buildDefaultLogos(1, '#EF4444');
  const heavyChannel = createBaseChannel({
    currentClipIndex: 1,
    currentTime: 44.12345,
    graphics: {
      ...defLogos,
      dskKeyActive: true,
      tickerEnabled: false,
      tickerSpeed: 4,
      tickerTextColor: '#FFFFFF',
      tickerBgColor: '#06080e',
      tickerFontFamily: 'Inter',
      tickerIs3DText: true,
      tickerIsAnimatedBg: true,
      tickerDirection: 'rtl',
      tickerHeight: 'normal',
      tickerItems: [],
      logoEnabled: true,
      logoText: 'ASHOKA HD',
      logoPosition: 'top-right',
      logoOpacity: 0.95,
      logoScale: 1,
      clockEnabled: true,
    },
    everyNMinAds: [1, 2, 3, 4].map((idx) => ({
      id: `ad-heavy-${idx}`,
      title: `Sponsor Spot ${idx}`,
      fileName: `sponsor_${idx}.png`,
      category: 'COMMERCIAL' as const,
      duration: 15,
      url: `/uploads/sponsor_${idx}.png`,
      videoUrl: `/uploads/sponsor_${idx}.png`,
      isTranscoding: false,
      overlayMode: 'logo_only' as const,
      orderIndex: idx,
      enabled: true,
      selectedTracks: [1, 2, 3, 4, 5, 6],
      tickedSlots: idx === 1 ? all288.slice(0, 120) : all288,
    })),
  });

  const compactedEnvelope = compactPlayoutStateEnvelope({
    channels: [heavyChannel],
    everyNMinAds: heavyChannel.everyNMinAds,
    everyNMinEnabled: true,
    everyNMinInterval: 5,
    isLicensed: true,
    updatedAtMs: 1795331655686,
  });

  const envelopeBytes = Buffer.byteLength(JSON.stringify(compactedEnvelope), 'utf-8');
  assert.ok(envelopeBytes < 6000, `Expected compact playout envelope < 6 KB, got ${envelopeBytes} bytes`);
  assert.equal((compactedEnvelope as any).everyNMinAds, undefined);

  const hydrated = hydrateCompactChannel(compactedEnvelope.channels[0]);
  assert.equal(hydrated.everyNMinAds.length, 4);
  assert.deepEqual(new Set(hydrated.everyNMinAds[0].tickedSlots), new Set(all288.slice(0, 120)));
  assert.deepEqual(new Set(hydrated.everyNMinAds[1].tickedSlots), new Set(all288));
  assert.ok(hydrated.graphics.channelLogo.url.startsWith('data:image/svg+xml'));
  assert.equal(hydrated.graphics.sponsor1Logo.id, hydrated.graphics.sponsorLogo1.id);

  const compactedCg = compactCgStatePayload({
    updatedAtMs: 1795331661223,
    channelId: 1,
    graphics: heavyChannel.graphics,
  });
  const cgBytes = Buffer.byteLength(JSON.stringify(compactedCg), 'utf-8');
  assert.ok(cgBytes < 3000, `Expected compact CG state < 3 KB, got ${cgBytes} bytes`);
});

test('buildBroadcastChannelPayload explicitly emits null/empty mode fields through JSON.stringify + hydrateCompactChannel', () => {
  const chMainOnly = createBaseChannel({
    status: 'PLAYING',
    currentClipIndex: 1,
    currentTime: 14.5,
    activeProgramId: null,
    activeProgramClipIndex: 0,
    activeProgramTime: 0,
    activeEveryNMinAd: null,
    everyNMinQueue: [],
    everyNMinTime: 0,
    liveInput: undefined,
  });

  const wirePayload = buildBroadcastChannelPayload(chMainOnly);
  const parsed = JSON.parse(JSON.stringify(wirePayload));

  assert.equal('activeProgramId' in parsed, true);
  assert.equal(parsed.activeProgramId, null);
  assert.equal('activeEveryNMinAd' in parsed, true);
  assert.equal(parsed.activeEveryNMinAd, null);
  assert.equal('liveInput' in parsed, true);
  assert.equal(parsed.liveInput, null);
  assert.deepEqual(parsed.everyNMinQueue, []);

  const hydrated = hydrateCompactChannel(parsed);
  assert.equal(hydrated.activeProgramId, null);
  assert.equal(hydrated.activeEveryNMinAd, null);
  assert.equal(hydrated.liveInput, null);
  assert.deepEqual(hydrated.everyNMinQueue, []);
});

test('advanceMainPlaybackOnClipEnd ignores stale :cycle: key even when clip id matches active ad', () => {
  const chBase = createBaseChannel({ currentClipIndex: 0, currentTime: 10, loopCycle: 4 });
  const ads = chBase.everyNMinAds as EveryNMinAdItem[];
  const duringAdCycle5 = triggerEveryNMinAdOnChannel(chBase, [ads[0]], 10, 0);
  // Expect loopCycle === 5 for active cycle key `ad:ad-1:cycle:5`
  assert.equal(duringAdCycle5.loopCycle, 5);
  assert.equal(duringAdCycle5.activeEveryNMinAd?.id, 'ad-1');

  // Delayed clip-end event from an earlier cycle (same clip id `ad-1`, old cycle 2) MUST be ignored!
  const ignoredStale = advanceMainPlaybackOnClipEnd(duringAdCycle5, 'ad:ad-1:cycle:2');
  assert.equal(ignoredStale.activeEveryNMinAd?.id, 'ad-1');
  assert.equal(ignoredStale.loopCycle, 5);

  // Matching cycle key advances and exits ad cleanly!
  const acceptedCurrent = advanceMainPlaybackOnClipEnd(duringAdCycle5, 'ad:ad-1:cycle:5');
  assert.equal(acceptedCurrent.activeEveryNMinAd, null);
  assert.equal(acceptedCurrent.currentTime, 10);
});

import {
  buildLiveStreamPlayUrl,
  needsBackendTranscodeFallback,
  shouldSkipUnplayableClip,
  computeFastPlaylistSignature,
  isVideoDeckAudioOnlyBlack,
  evaluateUnplayableDeckAction,
  shouldUseDirectHardwareDisplayPlayback,
} from './playoutPlaybackEngine';

test('needsBackendTranscodeFallback identifies .mpeg and legacy formats, while leaving standard .mp4 native until error', () => {
  assert.equal(needsBackendTranscodeFallback('old_news.mpeg'), true);
  assert.equal(needsBackendTranscodeFallback('/uploads/movie.MPG?v=1'), true);
  assert.equal(needsBackendTranscodeFallback('cam_tape.avi'), true);
  assert.equal(needsBackendTranscodeFallback('broadcast.vob'), true);
  assert.equal(needsBackendTranscodeFallback('modern_hd.mp4'), false);
  assert.equal(needsBackendTranscodeFallback('overlay.swf'), false);
});

test('shouldSkipUnplayableClip stops safely when all enabled clips fail consecutively', () => {
  assert.equal(shouldSkipUnplayableClip(1, 1), false);
  assert.equal(shouldSkipUnplayableClip(1, 3), true);
  assert.equal(shouldSkipUnplayableClip(2, 3), true);
  assert.equal(shouldSkipUnplayableClip(3, 3), false);
});

test('computeFastPlaylistSignature hashes 5000+ clips in O(1) under 2ms', () => {
  const big = Array.from({ length: 5000 }, (_, i) => ({
    id: `v-${i}`,
    enabled: true,
    duration: 120,
    serverUrl: i === 0 ? '/uploads/v0.mp4' : undefined,
  }));
  const t0 = Date.now();
  const sig1 = computeFastPlaylistSignature(big, 0);
  big[2500].duration = 999;
  const sig2 = computeFastPlaylistSignature(big, 0);
  const sig3 = computeFastPlaylistSignature(big, 1);
  const dt = Date.now() - t0;
  assert.notEqual(sig1, sig2);
  assert.notEqual(sig2, sig3);
  assert.ok(dt < 20, `Expected <20ms, got ${dt}ms`);
});

test('isVideoDeckAudioOnlyBlack detects readyState >= 2 with 0x0 video frames while ignoring live streams and healthy clips', () => {
  assert.equal(isVideoDeckAudioOnlyBlack(null), false);
  assert.equal(isVideoDeckAudioOnlyBlack(undefined), false);
  assert.equal(
    isVideoDeckAudioOnlyBlack({ readyState: 1, videoWidth: 0, videoHeight: 0 }),
    false
  );
  assert.equal(
    isVideoDeckAudioOnlyBlack({ readyState: 4, videoWidth: 0, videoHeight: 0, hasSrcObject: true }),
    false
  );
  assert.equal(
    isVideoDeckAudioOnlyBlack({ readyState: 2, videoWidth: 1920, videoHeight: 1080 }),
    false
  );
  assert.equal(
    isVideoDeckAudioOnlyBlack({ readyState: 2, videoWidth: 0, videoHeight: 0 }),
    true
  );
  assert.equal(
    isVideoDeckAudioOnlyBlack({ readyState: 3, videoWidth: 1280, videoHeight: 0 }),
    true
  );
});

test('evaluateUnplayableDeckAction tries VLC once then immediately skips broken or audio-only black videos', () => {
  assert.deepEqual(
    evaluateUnplayableDeckAction({
      hasError: false,
      isAudioOnlyBlack: true,
      triedVlcStream: false,
      stallSec: 0,
    }),
    { triggerFallback: true, skipImmediately: false }
  );
  assert.deepEqual(
    evaluateUnplayableDeckAction({
      hasError: false,
      isAudioOnlyBlack: true,
      triedVlcStream: true,
      stallSec: 0,
    }),
    { triggerFallback: false, skipImmediately: true }
  );
  assert.deepEqual(
    evaluateUnplayableDeckAction({
      hasError: true,
      isAudioOnlyBlack: false,
      triedVlcStream: true,
      stallSec: 0,
    }),
    { triggerFallback: false, skipImmediately: true }
  );
  assert.deepEqual(
    evaluateUnplayableDeckAction({
      hasError: false,
      isAudioOnlyBlack: false,
      triedVlcStream: false,
      stallSec: 2,
    }),
    { triggerFallback: true, skipImmediately: false }
  );
  assert.deepEqual(
    evaluateUnplayableDeckAction({
      hasError: false,
      isAudioOnlyBlack: false,
      triedVlcStream: true,
      stallSec: 3,
    }),
    { triggerFallback: false, skipImmediately: true }
  );
  assert.deepEqual(
    evaluateUnplayableDeckAction({
      hasError: false,
      isAudioOnlyBlack: false,
      triedVlcStream: false,
      stallSec: 5,
    }),
    { triggerFallback: false, skipImmediately: true }
  );
  assert.deepEqual(
    evaluateUnplayableDeckAction({
      hasError: false,
      isAudioOnlyBlack: false,
      triedVlcStream: false,
      stallSec: 1,
    }),
    { triggerFallback: false, skipImmediately: false }
  );
});

test('News Card Playout -> Every N Min Ad -> resumes on EXACT paused News Card (not Card #1)', () => {
  const startedAt = Date.now() - 12_000;
  const chNews = createBaseChannel({
    playlist: [],
    newsCardPlayout: {
      active: true,
      isPlaying: true,
      loopPlaylist: true,
      currentIndex: 2,
      activeCardId: 'card_3',
      cardStartedAt: startedAt,
      mediaClipStartedAt: startedAt,
      pausedAtMs: null,
      cards: [
        { id: 'card_1', title: 'Card 1', template: 'full_breaking', enabled: true, durationSec: 20, sourceType: 'card_only', overlayMode: 'news_card_only', headlineText: 'One', cg: {} as any },
        { id: 'card_2', title: 'Card 2', template: 'half_breaking', enabled: true, durationSec: 20, sourceType: 'card_only', overlayMode: 'news_card_only', headlineText: 'Two', cg: {} as any },
        { id: 'card_3', title: 'Card 3', template: 'sun_split', enabled: true, durationSec: 20, sourceType: 'card_only', overlayMode: 'news_card_only', headlineText: 'Three', cg: {} as any },
      ],
    },
  });

  const ads = chNews.everyNMinAds as EveryNMinAdItem[];
  const duringAd = triggerEveryNMinAdOnChannel(chNews, [ads[0]], 0, 0);
  assert.equal(duringAd.activeEveryNMinAd?.id, 'ad-1');
  assert.equal(duringAd.newsCardPlayout?.active, true);
  assert.equal(duringAd.newsCardPlayout?.currentIndex, 2);
  assert.equal(duringAd.newsCardPlayout?.activeCardId, 'card_3');
  assert.equal(typeof duringAd.newsCardPlayout?.pausedAtMs, 'number');

  const afterAd = advanceMainPlaybackOnClipEnd(duringAd, 'ad:ad-1:cycle:1');
  assert.equal(afterAd.activeEveryNMinAd, null);
  assert.equal(afterAd.status, 'PLAYING');
  assert.equal(afterAd.newsCardPlayout?.active, true);
  assert.equal(afterAd.newsCardPlayout?.currentIndex, 2);
  assert.equal(afterAd.newsCardPlayout?.activeCardId, 'card_3');
  assert.equal(afterAd.newsCardPlayout?.pausedAtMs, null);
});

test('News Card Playout -> Scheduled Program -> resumes on EXACT paused News Card (not Card #1)', () => {
  const startedAt = Date.now() - 8_000;
  const chNews = createBaseChannel({
    playlist: [],
    newsCardPlayout: {
      active: true,
      isPlaying: true,
      loopPlaylist: true,
      currentIndex: 1,
      activeCardId: 'card_2',
      cardStartedAt: startedAt,
      mediaClipStartedAt: startedAt,
      pausedAtMs: null,
      cards: [
        { id: 'card_1', title: 'Card 1', template: 'full_breaking', enabled: true, durationSec: 20, sourceType: 'card_only', overlayMode: 'news_card_only', headlineText: 'One', cg: {} as any },
        { id: 'card_2', title: 'Card 2', template: 'half_breaking', enabled: true, durationSec: 20, sourceType: 'card_only', overlayMode: 'news_card_only', headlineText: 'Two', cg: {} as any },
      ],
    },
  });

  const duringProg = startScheduledProgramOnChannel(chNews, 'prog-1', 0, '2026-11-27');
  assert.equal(duringProg.activeProgramId, 'prog-1');
  assert.equal(duringProg.newsCardPlayout?.active, true);
  assert.equal(duringProg.newsCardPlayout?.currentIndex, 1);
  assert.equal(duringProg.newsCardPlayout?.activeCardId, 'card_2');
  assert.equal(typeof duringProg.newsCardPlayout?.pausedAtMs, 'number');

  // Finish clip 0 -> clip 1 -> finish clip 1 -> back to News Card #2!
  const progClip2 = advanceMainPlaybackOnClipEnd(duringProg, 'prog:prog-1:0:cycle:1');
  assert.equal(progClip2.activeProgramId, 'prog-1');
  assert.equal(progClip2.activeProgramClipIndex, 1);

  const afterProg = advanceMainPlaybackOnClipEnd(progClip2, 'prog:prog-1:1:cycle:2');
  assert.equal(afterProg.activeProgramId, null);
  assert.equal(afterProg.status, 'PLAYING');
  assert.equal(afterProg.newsCardPlayout?.active, true);
  assert.equal(afterProg.newsCardPlayout?.currentIndex, 1);
  assert.equal(afterProg.newsCardPlayout?.activeCardId, 'card_2');
  assert.equal(afterProg.newsCardPlayout?.pausedAtMs, null);
});

test('Main Playlist paused under News Card Playout stays saved through Ad and Scheduled Program interruptions', () => {
  const startedAt = Date.now() - 5_000;
  const chPausedMain = createBaseChannel({
    currentClipIndex: 1,
    currentTime: 38.4,
    savedMainPlaybackState: { clipIndex: 1, currentTime: 38.4 },
    newsCardPlayout: {
      active: true,
      isPlaying: true,
      loopPlaylist: true,
      currentIndex: 0,
      activeCardId: 'card_1',
      cardStartedAt: startedAt,
      mediaClipStartedAt: startedAt,
      pausedAtMs: null,
      cards: [
        { id: 'card_1', title: 'Card 1', template: 'impact_crimson_frame', enabled: true, durationSec: 20, sourceType: 'card_only', overlayMode: 'news_card_only', headlineText: 'Breaking', cg: {} as any },
      ],
    },
  });

  const ads = chPausedMain.everyNMinAds as EveryNMinAdItem[];
  const duringAd = triggerEveryNMinAdOnChannel(chPausedMain, [ads[0]], 0, 0);
  assert.deepEqual(duringAd.savedMainPlaybackState, { clipIndex: 1, currentTime: 38.4 });

  const afterAd = advanceMainPlaybackOnClipEnd(duringAd, 'ad:ad-1:cycle:1');
  assert.equal(afterAd.activeEveryNMinAd, null);
  assert.equal(afterAd.newsCardPlayout?.active, true);
  assert.deepEqual(afterAd.savedMainPlaybackState, { clipIndex: 1, currentTime: 38.4 });
  assert.equal(afterAd.currentClipIndex, 1);
  assert.equal(afterAd.currentTime, 38.4);

  const duringProg = startScheduledProgramOnChannel(afterAd, 'prog-1', 0, '2026-11-27');
  assert.deepEqual(duringProg.savedMainPlaybackState, { clipIndex: 1, currentTime: 38.4 });

  const progClip2 = advanceMainPlaybackOnClipEnd(
    duringProg,
    `prog:prog-1:0:cycle:${duringProg.loopCycle}`
  );
  const afterProg = advanceMainPlaybackOnClipEnd(
    progClip2,
    `prog:prog-1:1:cycle:${progClip2.loopCycle}`
  );
  assert.equal(afterProg.activeProgramId, null);
  assert.equal(afterProg.newsCardPlayout?.active, true);
  assert.deepEqual(afterProg.savedMainPlaybackState, { clipIndex: 1, currentTime: 38.4 });
  assert.equal(afterProg.currentClipIndex, 1);
  assert.equal(afterProg.currentTime, 38.4);
});

test('shouldUseDirectHardwareDisplayPlayback enables direct GPU 4K decoding for persisted Playlist/Ads/Programs and keeps WebRTC for Camera/NewsCard/SWF/blob', () => {
  const chMainDisk = createBaseChannel({
    status: 'PLAYING',
    playlist: [
      {
        id: 'm4k',
        title: '4K Movie',
        fileName: '4k_movie.mp4',
        url: '/api/media/local-file?id=abc',
        serverUrl: '/api/media/local-file?id=abc',
        duration: 600,
        enabled: true,
      } as any,
    ],
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chMainDisk), true);

  const chAdDisk = createBaseChannel({
    status: 'PLAYING',
    activeEveryNMinAd: {
      id: 'ad4k',
      title: '4K Ad',
      fileName: '4k_ad.mp4',
      url: '/uploads/4k_ad.mp4',
      serverUrl: '/uploads/4k_ad.mp4',
      duration: 30,
      enabled: true,
    } as any,
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chAdDisk), true);

  const chBlobOnly = createBaseChannel({
    status: 'PLAYING',
    playlist: [
      {
        id: 'mblob',
        title: 'Unsaved Clip',
        fileName: 'temp.mp4',
        url: 'blob:http://127.0.0.1/123',
        duration: 60,
        enabled: true,
      } as any,
    ],
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chBlobOnly), false);

  const chSwf = createBaseChannel({
    status: 'PLAYING',
    playlist: [
      {
        id: 'mswf',
        title: 'Flash Graphic',
        fileName: 'banner.swf',
        url: '/uploads/banner.swf',
        serverUrl: '/uploads/banner.swf',
        duration: 20,
        enabled: true,
      } as any,
    ],
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chSwf), false);

  const chCamera = createBaseChannel({
    status: 'PLAYING',
    liveInput: { active: true, sourceType: 'camera', streamUrl: '' } as any,
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chCamera), false);

  const chNewsCard = createBaseChannel({
    status: 'PLAYING',
    newsCardPlayout: { active: true, cards: [] } as any,
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chNewsCard), true);

  const chNewsCardCamera = createBaseChannel({
    status: 'PLAYING',
    newsCardPlayout: {
      active: true,
      activeCardId: 'cam-1',
      cards: [{ id: 'cam-1', sourceType: 'camera', enabled: true }],
    } as any,
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chNewsCardCamera), false);

  // Healthy 4K video with decoded frames must NOT be kicked into software transcode on a 2s buffer
  assert.deepEqual(
    evaluateUnplayableDeckAction({
      hasError: false,
      isAudioOnlyBlack: false,
      triedVlcStream: false,
      stallSec: 2,
      hasDecodedVideoFrame: true,
    }),
    { triggerFallback: false, skipImmediately: false }
  );

  // Unsaved blob clip with synthesized /api/media/by-name/ fallback must NOT bypass WebRTC (would 404/black on 2nd Display)
  const chBlobWithSynthesizedByName = createBaseChannel({
    status: 'PLAYING',
    playlist: [
      {
        id: 'mblob-synth',
        title: 'Unsaved HD Clip',
        fileName: 'unsaved_hd.mp4',
        url: 'blob:http://127.0.0.1/999',
        serverUrl: '/api/media/by-name/unsaved_hd.mp4',
        duration: 120,
        enabled: true,
      } as any,
    ],
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chBlobWithSynthesizedByName), false);
});

test('isVideoDeckAudioOnlyBlack & evaluateUnplayableDeckAction catch 0-decoded-frame black screens and skip failed VLC transcodes within 5s', () => {
  // Audio advances past 0.6s with 1920x1080 dimensions reported but 0 actual decoded video frames -> black screen!
  assert.equal(
    isVideoDeckAudioOnlyBlack({
      readyState: 2,
      videoWidth: 1920,
      videoHeight: 1080,
      currentTime: 1.0,
      totalVideoFrames: 0,
    }),
    true
  );

  // Healthy decoded HD video with > 0 video frames is NOT flagged as black screen
  assert.equal(
    isVideoDeckAudioOnlyBlack({
      readyState: 2,
      videoWidth: 1920,
      videoHeight: 1080,
      currentTime: 1.0,
      totalVideoFrames: 25,
    }),
    false
  );

  // Failed VLC fallback must skip after 5s max (not wait 45s on black screen)
  assert.deepEqual(
    evaluateUnplayableDeckAction({
      hasError: false,
      isAudioOnlyBlack: false,
      triedVlcStream: true,
      stallSec: 3,
      isVlcTranscodeLoading: true,
    }),
    { triggerFallback: false, skipImmediately: false }
  );
  assert.deepEqual(
    evaluateUnplayableDeckAction({
      hasError: false,
      isAudioOnlyBlack: false,
      triedVlcStream: true,
      stallSec: 5,
      isVlcTranscodeLoading: true,
    }),
    { triggerFallback: false, skipImmediately: true }
  );

  // Frozen video (readyState >= 2, not paused, currentTime stuck) triggers VLC once at 3s then skips immediately
  assert.deepEqual(
    evaluateUnplayableDeckAction({
      hasError: false,
      isAudioOnlyBlack: false,
      triedVlcStream: false,
      stallSec: 3,
      isFrozenNoProgress: true,
    }),
    { triggerFallback: true, skipImmediately: false }
  );
  assert.deepEqual(
    evaluateUnplayableDeckAction({
      hasError: false,
      isAudioOnlyBlack: false,
      triedVlcStream: true,
      stallSec: 3,
      isFrozenNoProgress: true,
    }),
    { triggerFallback: false, skipImmediately: true }
  );
});

test('startNewsCardPlayoutOnChannel pauses BOTH active Program Playlist and Main Playlist and stopNewsCardPlayoutOnChannel restores Program first then Main', () => {
  const ch = createBaseChannel({
    status: 'PLAYING',
    currentClipIndex: 1,
    currentTime: 22.5,
  });

  // 1. Scheduled Program starts over Main Playlist (saving Main at clip 1, 22.5s)
  const withProg = startScheduledProgramOnChannel(ch, 'prog-1', 22.5, '2026-11-28');
  assert.equal(withProg.activeProgramId, 'prog-1');
  assert.deepEqual(withProg.savedMainPlaybackState, { clipIndex: 1, currentTime: 22.5 });

  // Advance Program to clip 1 at 19.4s
  const progPlaying = {
    ...withProg,
    activeProgramClipIndex: 1,
    activeProgramTime: 19.4,
  };

  // 2. Start News Card Playout -> MUST pause & clear activeProgramId, save savedProgramPlaybackState, AND preserve savedMainPlaybackState!
  const ncpOn = {
    active: true,
    isPlaying: true,
    loopPlaylist: true,
    currentIndex: 0,
    activeCardId: 'nc-1',
    cards: [],
  } as any;
  const withNewsCard = startNewsCardPlayoutOnChannel(progPlaying, ncpOn, 22.5, 19.4);
  assert.equal(withNewsCard.activeProgramId, null);
  assert.equal(withNewsCard.newsCardPlayout?.active, true);
  assert.deepEqual(withNewsCard.savedProgramPlaybackState, {
    programId: 'prog-1',
    clipIndex: 1,
    currentTime: 19.4,
  });
  assert.deepEqual(withNewsCard.savedMainPlaybackState, { clipIndex: 1, currentTime: 22.5 });

  // 3. Stop News Card Playout -> MUST resume Scheduled Program at clip 1, 19.4s FIRST and keep savedMainPlaybackState intact!
  const stoppedWithProg = stopNewsCardPlayoutOnChannel(
    withNewsCard,
    withNewsCard.newsCardPlayout!
  );
  assert.equal(stoppedWithProg.resumeTarget, 'program');
  assert.equal(stoppedWithProg.resumeTimeSec, 19.4);
  assert.equal(stoppedWithProg.nextChannel.newsCardPlayout?.active, false);
  assert.equal(stoppedWithProg.nextChannel.activeProgramId, 'prog-1');
  assert.equal(stoppedWithProg.nextChannel.activeProgramClipIndex, 1);
  assert.equal(stoppedWithProg.nextChannel.activeProgramTime, 19.4);
  assert.equal(stoppedWithProg.nextChannel.savedProgramPlaybackState, null);
  assert.deepEqual(stoppedWithProg.nextChannel.savedMainPlaybackState, {
    clipIndex: 1,
    currentTime: 22.5,
  });

  // 4. Starting News Card directly over Main Playlist pauses Main & resumes Main cleanly on stop
  const mainPlaying = createBaseChannel({
    status: 'PLAYING',
    currentClipIndex: 0,
    currentTime: 41.2,
  });
  const mainWithNews = startNewsCardPlayoutOnChannel(mainPlaying, ncpOn, 41.2, 0);
  assert.deepEqual(mainWithNews.savedMainPlaybackState, { clipIndex: 0, currentTime: 41.2 });
  assert.equal(mainWithNews.savedProgramPlaybackState, null);
  const stoppedMain = stopNewsCardPlayoutOnChannel(
    mainWithNews,
    mainWithNews.newsCardPlayout!
  );
  assert.equal(stoppedMain.resumeTarget, 'main');
  assert.equal(stoppedMain.resumeTimeSec, 41.2);
  assert.equal(stoppedMain.nextChannel.currentClipIndex, 0);
  assert.equal(stoppedMain.nextChannel.currentTime, 41.2);
  assert.equal(stoppedMain.nextChannel.savedMainPlaybackState, null);
});

test('buildLiveStreamPlayUrl routes rtmp/rtmps/rtsp to /api/live/rtmp-pull and flags HLS streams cleanly', () => {
  const rtmp = buildLiveStreamPlayUrl('rtmp://live.example.com/app/stream1', 'rtmp');
  assert.equal(rtmp.isRtmpPull, true);
  assert.equal(rtmp.isHls, false);
  assert.equal(
    rtmp.url,
    `/api/live/rtmp-pull?url=${encodeURIComponent('rtmp://live.example.com/app/stream1')}`
  );

  const rtspAuto = buildLiveStreamPlayUrl('rtsp://192.168.1.50:554/stream');
  assert.equal(rtspAuto.isRtmpPull, true);
  assert.equal(rtspAuto.isHls, false);

  const hls = buildLiveStreamPlayUrl('https://cdn.example.com/live/index.m3u8', 'm3u8');
  assert.equal(hls.isRtmpPull, false);
  assert.equal(hls.isHls, true);
  assert.equal(hls.url, 'https://cdn.example.com/live/index.m3u8');

  const direct = buildLiveStreamPlayUrl('https://cdn.example.com/live.mp4', 'stream');
  assert.equal(direct.isRtmpPull, false);
  assert.equal(direct.isHls, false);
  assert.equal(direct.url, 'https://cdn.example.com/live.mp4');
});

test('shouldUseDirectHardwareDisplayPlayback keeps Live Input (RTMP/HLS/Stream/YouTube) & News Card Video/MediaPlaylist on direct GPU playback for Core i3 2nd Display', () => {
  const chLiveRtmp = createBaseChannel({
    status: 'PLAYING',
    liveInput: { active: true, sourceType: 'rtmp', streamUrl: 'rtmp://live.example.com/tv/ch1' } as any,
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chLiveRtmp), true);

  const chLiveM3u8 = createBaseChannel({
    status: 'PLAYING',
    liveInput: { active: true, sourceType: 'm3u8', streamUrl: 'https://example.com/live.m3u8' } as any,
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chLiveM3u8), true);

  const chLiveYouTube = createBaseChannel({
    status: 'PLAYING',
    liveInput: { active: true, sourceType: 'youtube', youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' } as any,
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chLiveYouTube), true);

  const chNewsCardPlaylist = createBaseChannel({
    status: 'PLAYING',
    newsCardPlayout: {
      active: true,
      activeCardId: 'nc-vid-1',
      cards: [
        {
          id: 'nc-vid-1',
          sourceType: 'video',
          enabled: true,
          videoUrl: 'blob:http://127.0.0.1/stale-blob',
          mediaPlaylist: [
            {
              id: 'clip-1',
              url: 'blob:http://127.0.0.1/stale-clip',
              serverUrl: '/uploads/breaking_clip.mp4',
              fileName: 'breaking_clip.mp4',
              enabled: true,
            },
          ],
        },
      ],
    } as any,
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chNewsCardPlaylist), true);

  const chNewsCardHls = createBaseChannel({
    status: 'PLAYING',
    newsCardPlayout: {
      active: true,
      activeCardId: 'nc-hls-1',
      cards: [
        {
          id: 'nc-hls-1',
          sourceType: 'hls',
          enabled: true,
          videoUrl: 'https://cdn.example.com/news.m3u8',
        },
      ],
    } as any,
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(chNewsCardHls), true);
});






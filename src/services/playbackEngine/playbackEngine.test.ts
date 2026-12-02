import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialPlaybackSnapshot,
  transitionPlaybackState,
  resolveDecoderKindFromUrl,
} from './playbackStateManager';
import { resolveNextPreloadClip } from './bufferPreloadManager';
import { findDuplicatePlaylistItems, buildTranscodePlayUrl } from './mediaProbeClient';
import {
  detectHardwarePerformanceProfile,
  resolveEffectivePerformanceMode,
  shouldUseDirectHardwareDisplayPlayback,
} from '../../utils/playoutPlaybackEngine';
import { videoGenerator } from '../videoGenerator';
import type { TVChannel } from '../../types/playout';

function makeTestChannel(overrides: Partial<TVChannel> = {}): TVChannel {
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
    defaultFillerMedia: { title: 'Bars', type: 'bars' },
    playlist: [
      { id: 'c1', title: 'Clip One', category: 'PROGRAM', duration: 60, url: '/uploads/clip1.mp4', enabled: true },
      { id: 'c2', title: 'Clip Two', category: 'PROGRAM', duration: 60, url: '/uploads/clip2.mkv', enabled: true },
    ],
    scheduledPrograms: [],
    everyNMinAds: [],
    graphics: {} as any,
    transmission: {
      outputResolution: '1080p',
      aspectRatioMode: 'FILL',
      videoBitrateKbps: 6000,
      fps: 50,
      rtmp: { enabled: false, serverUrl: '', streamKey: '', showKey: false, profile: 'main' },
      udp: { enabled: false, ipAddress: '239.0.0.1', port: 1234, packetSize: 1316, ttl: 16, protocol: 'udp' },
      audio: {
        masterVolume: 0.9,
        muted: false,
        codec: 'AAC',
        sampleRate: 48000,
        bitrate: 192,
        gainDb: 0,
        channels: 'stereo',
        meterL: 0,
        meterR: 0,
      },
      outgoingBitrateKbps: 6000,
      outgoingFps: 50,
      droppedFrames: 0,
      jitterMs: 0,
      uptimeSeconds: 0,
    },
    ...overrides,
  };
}

test('PlaybackStateManager covers full broadcast lifecycle READY -> LOADING -> BUFFERING -> PLAYING -> COMPLETED -> NEXT_VIDEO -> ERROR', () => {
  let snap = createInitialPlaybackSnapshot();
  assert.equal(snap.state, 'READY');

  snap = transitionPlaybackState(snap, {
    type: 'LOAD_START',
    clipId: 'c1',
    title: '4K Demo',
    url: '/api/media/hls-manifest?url=%2Fuploads%2F4k.mkv',
    decoder: resolveDecoderKindFromUrl('/api/media/hls-manifest?url=%2Fuploads%2F4k.mkv', 'video'),
  });
  assert.equal(snap.state, 'LOADING');
  assert.equal(snap.decoder, 'ffmpeg_hls');

  snap = transitionPlaybackState(snap, { type: 'PLAYING_ACTIVE', bufferAhead: 12.5 });
  assert.equal(snap.state, 'PLAYING');
  assert.equal(snap.bufferSecondsAhead, 12.5);

  snap = transitionPlaybackState(snap, { type: 'WAITING_BUFFER' });
  assert.equal(snap.state, 'BUFFERING');
  assert.equal(snap.stallCount, 1);

  snap = transitionPlaybackState(snap, { type: 'STALL_RECOVERED' });
  assert.equal(snap.state, 'PLAYING');

  snap = transitionPlaybackState(snap, { type: 'COMPLETED' });
  assert.equal(snap.state, 'COMPLETED');

  snap = transitionPlaybackState(snap, { type: 'ADVANCE_NEXT' });
  assert.equal(snap.state, 'NEXT_VIDEO');

  snap = transitionPlaybackState(snap, { type: 'ERROR', error: 'Decoder recovery' });
  assert.equal(snap.state, 'ERROR');
  assert.equal(snap.lastError, 'Decoder recovery');
});

test('BufferPreloadManager resolves next enabled clip across main playlist and scheduled programs', () => {
  const ch = makeTestChannel({ currentClipIndex: 0 });
  const next = resolveNextPreloadClip(ch);
  assert.ok(next);
  assert.equal(next.clipId, 'c2');
  assert.equal(next.url, '/uploads/clip2.mkv');

  const chProg = makeTestChannel({
    activeProgramId: 'prog-1',
    activeProgramClipIndex: 0,
    scheduledPrograms: [
      {
        id: 'prog-1',
        name: 'Special',
        enabled: true,
        scheduleType: 'daily',
        startDate: '2026-01-01',
        startTime: '12:00',
        overlayMode: 'all_overlays',
        playlist: [
          { id: 'p1', title: 'P1', category: 'PROGRAM', duration: 30, url: '/uploads/p1.mp4', enabled: true },
          { id: 'p2', title: 'P2', category: 'PROGRAM', duration: 30, url: '/uploads/p2.mp4', enabled: true },
        ],
      },
    ],
  });
  const nextProg = resolveNextPreloadClip(chProg);
  assert.ok(nextProg);
  assert.equal(nextProg.clipId, 'p2');
});

test('Duplicate import detection skips identical filenames/sizes and server URLs cleanly', () => {
  const existing = [
    { id: '1', title: 'Movie', fileName: '1795000000000_0_Movie.mp4', serverUrl: '/uploads/Movie.mp4', mediaInfo: { fileSize: 102400 } },
  ];
  const candidates = [
    { title: 'Movie', fileName: 'Movie.mp4', mediaInfo: { fileSize: 102400 } },
    { title: 'Fresh Ad', fileName: 'FreshAd.mp4', mediaInfo: { fileSize: 204800 } },
  ];
  const report = findDuplicatePlaylistItems(existing, candidates);
  assert.equal(report.duplicates.length, 1);
  assert.equal(report.uniqueItems.length, 1);
  assert.equal(report.uniqueItems[0].title, 'Fresh Ad');
});

test('buildTranscodePlayUrl preserves scaling preset, custom dimensions, and HLS preference', () => {
  const hlsUrl = buildTranscodePlayUrl('/uploads/sample.mkv', {
    scalingPreset: '4k',
    hardwareAcceleration: true,
    preferHlsTranscoding: true,
  });
  assert.ok(hlsUrl.startsWith('/api/media/hls-manifest?'));
  assert.match(hlsUrl, /scale=4k/);

  const customUrl = buildTranscodePlayUrl(
    '/uploads/sample.avi',
    { scalingPreset: 'custom', customWidth: 1280, customHeight: 720, hardwareAcceleration: false },
    false
  );
  assert.ok(customUrl.startsWith('/api/media/vlc-stream?'));
  assert.match(customUrl, /scale=custom&w=1280&h=720&hw=0/);

  const vlcUrl = buildTranscodePlayUrl(
    '/api/media/local-file?id=vid_123',
    { scalingPreset: '1080p', preferHlsTranscoding: true, preferredDecoderEngine: 'vlc' },
    true
  );
  assert.ok(vlcUrl.startsWith('/api/media/vlc-stream?'));
  assert.match(vlcUrl, /engine=vlc/);
  assert.equal(resolveDecoderKindFromUrl(vlcUrl), 'vlc_stream');
});

test('Core i3 / low-spec performance detection & direct Display 2 playback for News Cards and Live Inputs', () => {
  assert.equal(detectHardwarePerformanceProfile({ hardwareConcurrency: 4, deviceMemory: 4 }).isLowSpec, true);
  assert.equal(detectHardwarePerformanceProfile({ hardwareConcurrency: 8, deviceMemory: 16 }).isLowSpec, false);

  const chLow = makeTestChannel({
    transmission: {
      outputResolution: '1080p',
      aspectRatioMode: 'FILL',
      videoBitrateKbps: 6000,
      fps: 50,
      rtmp: { enabled: false, serverUrl: '', streamKey: '', showKey: false, profile: 'main' },
      udp: { enabled: false, ipAddress: '239.0.0.1', port: 1234, packetSize: 1316, ttl: 16, protocol: 'udp' },
      audio: {
        masterVolume: 0.9,
        muted: false,
        codec: 'AAC',
        sampleRate: 48000,
        bitrate: 192,
        gainDb: 0,
        channels: 'stereo',
        meterL: 0,
        meterR: 0,
      },
      outgoingBitrateKbps: 6000,
      outgoingFps: 50,
      droppedFrames: 0,
      jitterMs: 0,
      uptimeSeconds: 0,
      engineSettings: {
        performanceMode: 'low_resource',
        scalingPreset: '1080p',
        targetBufferSec: 12,
        preloadNextVideo: true,
        hardwareAcceleration: true,
        autoSkipFailedMedia: true,
        preferHlsTranscoding: true,
      },
    },
  });
  assert.equal(resolveEffectivePerformanceMode(chLow), 'low_resource');

  // News Card with HTTP/persisted video must use direct Display 2 hardware playback (no slow WebRTC capture!)
  const newsCardPersisted = makeTestChannel({
    newsCardPlayout: {
      active: true,
      activeCardId: 'nc-1',
      cards: [
        {
          id: 'nc-1',
          enabled: true,
          title: 'Breaking',
          sourceType: 'video',
          videoUrl: '/uploads/news.mp4',
          serverUrl: '/uploads/news.mp4',
        },
      ],
    } as any,
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(newsCardPersisted), true);

  // News Card with live camera still uses WebRTC capture stream safely
  const newsCardCamera = makeTestChannel({
    newsCardPlayout: {
      active: true,
      activeCardId: 'nc-cam',
      cards: [{ id: 'nc-cam', enabled: true, title: 'Studio Cam', sourceType: 'camera' }],
    } as any,
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(newsCardCamera), false);

  // Live M3U8 input uses direct Display 2 rendering
  const liveHls = makeTestChannel({
    liveInput: {
      active: true,
      sourceType: 'm3u8',
      streamUrl: 'https://example.com/live.m3u8',
    } as any,
  });
  assert.equal(shouldUseDirectHardwareDisplayPlayback(liveHls), true);
});

test('Backend Video Place & Size calculates custom PIP/offset viewport cleanly on 1920x1080 grid', () => {
  const chCustom = makeTestChannel({
    transmission: {
      outputResolution: '1080p',
      aspectRatioMode: 'FILL',
      videoBitrateKbps: 6000,
      fps: 50,
      rtmp: { enabled: false, serverUrl: '', streamKey: '', showKey: false, profile: 'main' },
      udp: { enabled: false, ipAddress: '239.0.0.1', port: 1234, packetSize: 1316, ttl: 16, protocol: 'udp' },
      audio: {
        masterVolume: 0.9,
        muted: false,
        codec: 'AAC',
        sampleRate: 48000,
        bitrate: 192,
        gainDb: 0,
        channels: 'stereo',
        meterL: 0,
        meterR: 0,
      },
      outgoingBitrateKbps: 6000,
      outgoingFps: 50,
      droppedFrames: 0,
      jitterMs: 0,
      uptimeSeconds: 0,
      backendVideoPlacement: {
        enabled: true,
        x: 192,
        y: 108,
        width: 960,
        height: 540,
      },
    },
  });
  const rect = videoGenerator.calculateProgramViewportRect(chCustom, false);
  assert.equal(rect.xPct, 10);
  assert.equal(rect.yPct, 10);
  assert.equal(rect.wPct, 50);
  assert.equal(rect.hPct, 50);
});

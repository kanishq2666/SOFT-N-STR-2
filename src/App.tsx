import React, { useState, useEffect, useRef } from 'react';
import Hls from 'hls.js';
import { Maximize2 } from 'lucide-react';
import { INITIAL_CHANNELS } from './constants/initialChannels';
import {
  TVChannel,
  PlaylistItem,
  BottomScrollConfig,
  TransmissionConfig,
  OverlayBannerConfig,
  LShapeConfig,
  ScheduledProgram,
  EveryNMinAdItem,
  EveryNMinIntervalOption,
  LiveInputConfig,
  NewsBannerConfig,
  NewsCardPlayoutConfig
} from './types/playout';
import { mergeNewsBannerConfig } from './utils/newsBannerEngine';
import {
  computeEffectiveNewsCardDurationSec,
  getActiveNewsCard,
  getNextEnabledNewsCardIndex,
  mergeNewsCardPlayoutConfig,
  resolveActiveNewsCardMedia,
} from './utils/newsCardEngine';
import { Header } from './components/Header';
import { LeftPlaylistWorkspace, LeftWorkspaceTab } from './components/LeftPlaylistWorkspace';
import { RightMonitorDeck } from './components/RightMonitorDeck';
import { BottomControlCards } from './components/BottomControlCards';
import { StudioFeatureModals, ActiveModalType } from './components/StudioFeatureModals';
import { ExternalOutputWindow } from './components/ExternalOutputWindow';
import { YouTubeBroadcastLayer } from './components/YouTubeBroadcastLayer';
import { broadcastAudio } from './services/audioEngine';
import { videoGenerator } from './services/videoGenerator';
import { fetchCgBackendState, saveCgBackendState } from './services/cgBackendService';
import {
  filterFolderVideoAndSwfFiles,
  isImageUrl,
  isVideoFile,
  probeMediaFileDuration,
  swfEngine,
  uploadMediaFileToBackend,
} from './services/swfEngine';
import {
  compactChannel,
  compactPlayoutStateEnvelope,
  hydrateCompactChannel,
} from './utils/stateCompactor';
import {
  clearOfflineVaultForReset,
  computeVaultIdForFile,
  extractFolderName,
  hydrateChannelsAndAdsFromVault,
  loadPlayoutStateFromVault,
  registerLiveMediaInVault,
  restoreMediaUrlFromVault,
  saveMediaToOfflineVault,
  savePlayoutStateToVault,
  updateVaultRecordServerUrl,
} from './services/offlineMediaVault';
import {
  createLiveBroadcastCaptureStream,
  stopFallbackCaptureStream
} from './utils/liveCaptureFallbackStream';
import {
  StationLicenseRecord,
  evaluateLicenseStatus,
  verifyLicenseSignature,
} from './utils/licenseCrypto';
import {
  getSavedFixedDisplayIndex,
  saveFixedDisplayIndex,
  requestFullscreenOnDisplay,
  openDisplayOutputWindow,
} from './utils/displayManager';
import {
  buildLiveStreamPlayUrl,
  getActivePlaybackCycleKey as getActivePlaybackCycleKeyEngine,
  advanceMainPlaybackOnClipEnd as advanceMainPlaybackOnClipEndEngine,
  buildBroadcastChannelPayload,
  captureDeckPausedTimeSec,
  computeFastPlaylistSignature,
  evaluateUnplayableDeckAction,
  isVideoDeckAudioOnlyBlack,
  needsBackendTranscodeFallback,
  resolveDeckResumeTargetSec,
  shouldKeepExistingVideoFrameInPlace,
  shouldSkipUnplayableClip,
  shouldUseDirectHardwareDisplayPlayback,
  resolveEffectivePerformanceMode,
  getActiveChannelPlaybackTimeSec,
  pauseNewsCardForInterruption,
  resumeNewsCardAfterInterruption,
  startNewsCardPlayoutOnChannel,
  stopNewsCardPlayoutOnChannel,
  startScheduledProgramOnChannel,
  triggerEveryNMinAdOnChannel,
} from './utils/playoutPlaybackEngine';
import {
  PlaybackEngineSnapshot,
  createInitialPlaybackSnapshot,
  transitionPlaybackState,
  resolveDecoderKindFromUrl,
  getBufferAheadSeconds,
  resolveNextPreloadClip,
  warmPreloadVideoElement,
  disposePreloadVideoElement,
  findDuplicatePlaylistItems,
  probeMediaUrlOnServer,
  buildTranscodePlayUrl,
} from './services/playbackEngine';
import { masterBroadcastBus } from './utils/masterBroadcastBus';
import { ensureCustomFontsStylesheetLoaded } from './utils/systemFonts';
import {
  ensureDefaultTickedSlots,
  getCurrentHHMM,
  secondsUntilNextTickedSlot,
  isAdDateMatch,
} from './utils/adTrackingTracks';
import {
  advanceYouTubeQueueIndex,
  isYouTubeLiveStageActive,
  shouldKeepYouTubeLayerMounted,
} from './utils/youtubeLive';
import { isTickerBarExpired } from './utils/tickerSync';
import {
  buildFastPlaylistItems,
  createMediaBatchQueue,
  shouldEagerUploadOnImport,
  shouldEagerVaultSaveOnImport,
  shouldPersistInBackgroundUpload,
} from './utils/folderImport';
import {
  NativePickedFile,
  buildPlaylistItemsFromNativePickedFiles,
  probePersistedUrlDuration,
} from './utils/nativeWindowsPicker';
import { liveSceneCompositor } from './services/liveSceneCompositor';
import { createDefaultLiveSceneConfig } from './utils/liveSceneHelpers';

const DAY_CODES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function resolvePersistedUrl(url: string | undefined, fallbackName?: string): string {
  const u = (url || '').trim();
  if (!u) {
    return fallbackName ? `/api/media/by-name/${encodeURIComponent(fallbackName)}` : '';
  }
  if (u.startsWith('blob:')) {
    return fallbackName ? `/api/media/by-name/${encodeURIComponent(fallbackName)}` : '';
  }
  return u;
}

const fastObjSigCache = new WeakMap<object, string>();
const fastArrSigCache = new WeakMap<any[], string>();

function memoizedFastJsonSig(obj: any): string {
  if (!obj || typeof obj !== 'object') return String(obj ?? '');
  const cached = fastObjSigCache.get(obj);
  if (cached !== undefined) return cached;
  const serialized = JSON.stringify(obj);
  fastObjSigCache.set(obj, serialized);
  return serialized;
}

function memoizedFastPlaylistSig(items: any[] | undefined, curIdx: number = 0): string {
  if (!Array.isArray(items) || items.length === 0) return `0:${curIdx}`;
  let base = fastArrSigCache.get(items);
  if (base === undefined) {
    base = computeFastPlaylistSignature(items as PlaylistItem[], 0);
    fastArrSigCache.set(items, base);
  }
  return `${curIdx}:${base}`;
}

function memoizedFastOverlaySig(ov: OverlayBannerConfig | undefined): string {
  if (!ov) return '';
  const listSig = memoizedFastPlaylistSig(ov.playlist as any[], ov.currentIndex || 0);
  const { currentTime: _ct, playlist: _pl, ...rest } = ov as any;
  return `${listSig}|${memoizedFastJsonSig(ov.playlist ? rest : ov)}`;
}

function memoizedFastLShapeSig(ls: LShapeConfig | undefined): string {
  if (!ls) return '';
  const listSig = memoizedFastPlaylistSig(ls.playlist as any[], ls.currentIndex || 0);
  const { currentTime: _ct, periodicCounter: _pc, playlist: _pl, ...rest } = ls as any;
  return `${listSig}|${memoizedFastJsonSig(rest)}`;
}

function memoizedFastLogoSig(lg: any): string {
  if (!lg || typeof lg !== 'object') return '';
  const listSig = Array.isArray(lg.playlist)
    ? memoizedFastPlaylistSig(lg.playlist, lg.currentIndex || 0)
    : '';
  const { currentTime: _ct, playlist: _pl, ...rest } = lg;
  return `${listSig}|${JSON.stringify(rest)}`;
}

function memoizedFastGraphicsSig(g: any): string {
  if (!g || typeof g !== 'object') return '';
  const {
    channelLogo,
    sponsorLogo1,
    sponsorLogo2,
    sponsorLogo3,
    sponsorLogo4,
    tickerItems,
    topTickerItems,
    ...rest
  } = g;
  return [
    memoizedFastLogoSig(channelLogo),
    memoizedFastLogoSig(sponsorLogo1),
    memoizedFastLogoSig(sponsorLogo2),
    memoizedFastLogoSig(sponsorLogo3),
    memoizedFastLogoSig(sponsorLogo4),
    Array.isArray(tickerItems) ? memoizedFastJsonSig(tickerItems) : '',
    Array.isArray(topTickerItems) ? memoizedFastJsonSig(topTickerItems) : '',
    JSON.stringify(rest),
  ].join('#');
}

function memoizedFastScheduledProgramsSig(programs: ScheduledProgram[] | undefined): string {
  if (!Array.isArray(programs) || programs.length === 0) return '0';
  return programs
    .map(
      (p) =>
        `${p.id}:${p.enabled}:${p.status}:${p.completed}:${p.startDate}:${p.startTime}:${p.overlayMode}:${memoizedFastPlaylistSig(p.playlist as any[], 0)}`
    )
    .join('|');
}

function sanitizeLoadedLShape(
  raw: LShapeConfig | undefined,
  fallback: LShapeConfig
): LShapeConfig {
  const base = { ...fallback, ...(raw || {}) };
  const cleanList = Array.isArray(base.playlist)
    ? base.playlist
        .filter((it) => it && (it.url || it.title) && !it.id?.startsWith('lshape-gen-'))
        .map((it) => {
          const resolvedUrl = resolvePersistedUrl(it.url, (it as any).fileName || it.title);
          return {
            ...it,
            url: resolvedUrl,
            presetSize: it.presetSize || 'full_image',
            cgOverlayMode:
              !it.cgOverlayMode || it.cgOverlayMode === 'all_overlays'
                ? ('lshape_and_logo' as const)
                : it.cgOverlayMode,
          };
        })
        .filter((it) => Boolean(it.url))
    : [];
  const renderMode =
    base.renderMode || (base.squeezeProgramVideo === false ? 'overlay' : 'squeeze');
  return {
    ...base,
    enabled: cleanList.length > 0 ? Boolean(base.enabled) : false,
    keyEnabled: true,
    isPlaying: true,
    opacity:
      typeof base.opacity === 'number' && base.opacity > 0
        ? Math.min(1, base.opacity)
        : 1,
    presetSize: base.presetSize || 'full_image',
    cgOverlayMode:
      !base.cgOverlayMode || base.cgOverlayMode === 'all_overlays'
        ? ('lshape_and_logo' as const)
        : base.cgOverlayMode,
    sideWidth: base.sideWidth && base.sideWidth >= 50 ? base.sideWidth : 280,
    bottomHeight: base.bottomHeight && base.bottomHeight >= 28 ? base.bottomHeight : 130,
    renderMode,
    squeezeProgramVideo: renderMode === 'squeeze',
    playMode: base.playMode || 'periodic',
    periodicActive: base.periodicActive !== false,
    periodicCounter: 0,
    pendingAfterAd: false,
    currentTime: 0,
    currentIndex: 0,
    playlist: cleanList,
  };
}

function sanitizeOverlayBanner(
  raw: OverlayBannerConfig | undefined,
  fallback: OverlayBannerConfig
): OverlayBannerConfig {
  const targetPos: 'top' | 'bottom' = fallback.position === 'top' ? 'top' : 'bottom';
  const base = { ...fallback, ...(raw || {}), position: targetPos };
  const rawOpacity = Number(base.opacity ?? 1);
  const cleanOpacity = !Number.isFinite(rawOpacity) || rawOpacity >= 0.9 ? 1 : Math.max(0.1, rawOpacity);
  const cleanPlaylist = Array.isArray(base.playlist)
    ? base.playlist
        .filter((it) => {
          if (!it || !(it.url || it.title)) return false;
          const idLower = String(it.id || '').toLowerCase();
          if (targetPos === 'top' && (idLower.startsWith('bot-') || idLower.startsWith('bottom-'))) {
            return false;
          }
          if (targetPos === 'bottom' && idLower.startsWith('top-')) {
            return false;
          }
          return true;
        })
        .map(({ file, ...it }) => ({
          ...it,
          url: resolvePersistedUrl(it.url, it.fileName || it.title),
        }))
        .filter((it) => Boolean(it.url))
    : [];
  return {
    ...base,
    position: targetPos,
    opacity: cleanOpacity,
    enabled: cleanPlaylist.length > 0 ? Boolean(base.enabled) : false,
    keyEnabled: base.keyEnabled !== false,
    isPlaying: true,
    currentIndex: Math.max(0, Math.min(Math.max(0, cleanPlaylist.length - 1), base.currentIndex || 0)),
    currentTime: 0,
    playlist: cleanPlaylist,
  };
}

function isSoftwareAudioMuted(audio?: TVChannel['transmission']['audio']): boolean {
  if (!audio) return true;
  if (audio.muted) return true;
  if (typeof audio.softwareAudioEnabled === 'boolean') {
    return !audio.softwareAudioEnabled;
  }
  return audio.audioOutputTarget === 'display2';
}

function normalizePersistedChannel(rawCh: any, fallbackCh: TVChannel): TVChannel {
  if (!rawCh || typeof rawCh !== 'object') return fallbackCh;
  const ch = hydrateCompactChannel(rawCh);

  const cleanPlaylist: PlaylistItem[] = Array.isArray(ch.playlist)
    ? ch.playlist
        .filter((it: any) => it && (it.url || it.videoUrl || it.fileName || it.title))
        .map(({ file, ...it }: any) => {
          const resolved = resolvePersistedUrl(it.url || it.videoUrl, it.fileName || it.title);
          return {
            ...it,
            url: resolved,
            videoUrl: resolved,
            isTranscoding: false,
            enabled: it.enabled !== false,
          };
        })
        .filter((it: PlaylistItem) => Boolean(it.url))
    : [];

  const cleanPrograms: ScheduledProgram[] = Array.isArray(ch.scheduledPrograms)
    ? ch.scheduledPrograms
        .map((p: any) => {
          const rawClips = Array.isArray(p?.playlist)
            ? p.playlist
            : Array.isArray(p?.clips)
            ? p.clips
            : [];
          const pClips = rawClips
            .filter((it: any) => it && (it.url || it.videoUrl || it.fileName || it.title))
            .map(({ file, ...it }: any) => {
              const resolved = resolvePersistedUrl(it.url || it.videoUrl, it.fileName || it.title);
              return {
                ...it,
                url: resolved,
                videoUrl: resolved,
                isTranscoding: false,
                enabled: it.enabled !== false,
              };
            })
            .filter((it: PlaylistItem) => Boolean(it.url));
          return {
            ...p,
            playlist: pClips,
          };
        })
        .filter((p: ScheduledProgram) => p.playlist.length > 0)
    : [];

  const cleanAds: EveryNMinAdItem[] = Array.isArray(ch.everyNMinAds)
    ? ch.everyNMinAds
        .filter((it: any) => it && (it.url || it.videoUrl || it.fileName || it.title))
        .map(({ file, ...it }: any, idx: number) => {
          const resolved = resolvePersistedUrl(it.url || it.videoUrl, it.fileName || it.title);
          return {
            ...it,
            url: resolved,
            videoUrl: resolved,
            isTranscoding: false,
            orderIndex: it.orderIndex || idx + 1,
            elapsedSec: 0,
          };
        })
        .filter((it: EveryNMinAdItem) => Boolean(it.url))
    : [];

  const botOverlay = sanitizeOverlayBanner(ch.bottomOverlay, fallbackCh.bottomOverlay!);
  const topOverlay = sanitizeOverlayBanner(ch.topOverlay, fallbackCh.topOverlay!);
  const lShape = sanitizeLoadedLShape(ch.lShape, fallbackCh.lShape!);

  const rawGraphics: any = {
    ...fallbackCh.graphics,
    ...(ch.graphics || {}),
  };
  const normalizeLogoObj = (logo: any) => {
    if (!logo) return logo;
    const nextLogo = { ...logo };
    if (nextLogo.url && String(nextLogo.url).startsWith('blob:')) {
      nextLogo.url = resolvePersistedUrl(nextLogo.url, nextLogo.fileName || nextLogo.label);
    }
    if (Array.isArray(nextLogo.playlist)) {
      nextLogo.playlist = nextLogo.playlist
        .map((it: any) => {
          if (!it) return null;
          const resolved = resolvePersistedUrl(it.url, it.fileName || it.title || it.label);
          return {
            ...it,
            url: resolved || it.url,
          };
        })
        .filter((it: any) => Boolean(it && it.url));
    }
    return nextLogo;
  };
  rawGraphics.channelLogo = normalizeLogoObj(rawGraphics.channelLogo);
  rawGraphics.sponsorLogo1 = normalizeLogoObj(rawGraphics.sponsorLogo1);
  rawGraphics.sponsorLogo2 = normalizeLogoObj(rawGraphics.sponsorLogo2);
  rawGraphics.sponsorLogo3 = normalizeLogoObj(rawGraphics.sponsorLogo3);
  rawGraphics.sponsorLogo4 = normalizeLogoObj(rawGraphics.sponsorLogo4);
  if (rawGraphics.sponsorLogo1) rawGraphics.sponsor1Logo = rawGraphics.sponsorLogo1;
  if (rawGraphics.sponsorLogo2) rawGraphics.sponsor2Logo = rawGraphics.sponsorLogo2;
  rawGraphics.backInTimer = {
    ...(fallbackCh.graphics?.backInTimer || {}),
    ...(ch.backInTimer || {}),
    ...(rawGraphics.backInTimer || {}),
  };

  // Recover exact paused Main Playlist clip & time if shutdown occurred during an ad/program interrupt
  const savedMain =
    ch.savedMainPlaybackState &&
    typeof ch.savedMainPlaybackState.clipIndex === 'number' &&
    typeof ch.savedMainPlaybackState.currentTime === 'number'
      ? ch.savedMainPlaybackState
      : null;

  const rawClipIdx = savedMain ? savedMain.clipIndex : ch.currentClipIndex || 0;
  const safeClipIdx = Math.max(
    0,
    Math.min(Math.max(0, cleanPlaylist.length - 1), rawClipIdx)
  );
  const rawTime = savedMain ? savedMain.currentTime : ch.currentTime;
  const safeCurrentTime =
    typeof rawTime === 'number' && Number.isFinite(rawTime) && rawTime >= 0 ? rawTime : 0;

  const hasPlayableContent =
    cleanPlaylist.length > 0 ||
    Boolean(ch.liveInput?.active) ||
    Boolean(ch.newsCardPlayout?.active);

  return {
    ...fallbackCh,
    ...ch,
    id: 1,
    standbyScreenMode: ch.standbyScreenMode || 'black',
    loopMode: ch.loopMode === 'off' ? 'off' : 'playlist',
    loopFolders: [],
    playlist: cleanPlaylist,
    currentClipIndex: safeClipIdx,
    currentTime: safeCurrentTime,
    savedMainPlaybackState: ch.liveInput?.active || ch.newsCardPlayout?.active ? savedMain : null,
    savedProgramPlaybackState: null,
    scheduledPrograms: cleanPrograms,
    everyNMinAds: cleanAds,
    activeEveryNMinAd: null,
    everyNMinQueue: [],
    activeProgramId: null,
    activeProgramClipIndex: 0,
    activeProgramTime: 0,
    backInTimer: rawGraphics.backInTimer,
    graphics: rawGraphics,
    newsBanner: ch.newsBanner
      ? (() => {
          const nb = mergeNewsBannerConfig(ch.newsBanner, rawGraphics.channelLogo?.url || '');
          const rawUrl = nb.logo?.logoUrl || '';
          const cleanUrl = rawUrl.startsWith('blob:')
            ? resolvePersistedUrl(rawUrl, 'news-banner-logo')
            : rawUrl;
          return {
            ...nb,
            logo: {
              ...nb.logo,
              logoUrl: cleanUrl || rawGraphics.channelLogo?.url || '',
            },
          };
        })()
      : undefined,
    newsCardPlayout: (() => {
      const merged = mergeNewsCardPlayoutConfig(
        ch.newsCardPlayout,
        rawGraphics.channelLogo?.url || ''
      );
      return {
        ...merged,
        defaultBgmUrl: merged.defaultBgmUrl?.startsWith('blob:')
          ? resolvePersistedUrl(merged.defaultBgmUrl, merged.defaultBgmFileName)
          : merged.defaultBgmUrl,
        cards: merged.cards.map((card) => ({
          ...card,
          videoUrl: card.videoUrl?.startsWith('blob:')
            ? card.serverUrl || resolvePersistedUrl(card.videoUrl, card.videoFileName || card.title)
            : card.videoUrl,
          imageUrl: card.imageUrl?.startsWith('blob:')
            ? card.imageServerUrl || resolvePersistedUrl(card.imageUrl, card.imageFileName || card.title)
            : card.imageUrl,
          secondaryMediaUrl: card.secondaryMediaUrl?.startsWith('blob:')
            ? card.secondaryMediaServerUrl || resolvePersistedUrl(card.secondaryMediaUrl, card.secondaryMediaFileName || card.title)
            : card.secondaryMediaUrl,
          bgmUrl: card.bgmUrl?.startsWith('blob:')
            ? resolvePersistedUrl(card.bgmUrl, card.bgmFileName)
            : card.bgmUrl,
          cg: {
            ...card.cg,
            reporterPhotoUrl: card.cg?.reporterPhotoUrl?.startsWith('blob:')
              ? resolvePersistedUrl(card.cg.reporterPhotoUrl, card.cg.reporterName || 'reporter')
              : card.cg?.reporterPhotoUrl || '',
            logoUrl: card.cg?.logoUrl?.startsWith('blob:')
              ? resolvePersistedUrl(card.cg.logoUrl, 'news-card-logo')
              : card.cg?.logoUrl || '',
          },
          customCgTemplate: card.customCgTemplate
            ? {
                ...card.customCgTemplate,
                layers: Array.isArray(card.customCgTemplate.layers)
                  ? card.customCgTemplate.layers.map((lyr) => ({
                      ...lyr,
                      mediaUrl: lyr.mediaUrl?.startsWith('blob:')
                        ? lyr.serverUrl || resolvePersistedUrl(lyr.mediaUrl, lyr.name)
                        : lyr.mediaUrl,
                    }))
                  : [],
              }
            : card.customCgTemplate,
          mediaPlaylist: Array.isArray(card.mediaPlaylist)
            ? card.mediaPlaylist.map((clip) => ({
                ...clip,
                url: clip.url?.startsWith('blob:')
                  ? clip.serverUrl || resolvePersistedUrl(clip.url, clip.fileName || clip.title)
                  : clip.url,
              }))
            : [],
        })),
      };
    })(),
    liveInput: (() => {
      const rawLive: any = {
        ...fallbackCh.liveInput!,
        ...(ch.liveInput || {}),
      };
      const st = rawLive.sourceType;
      const safeSourceType =
        st === 'camera' || st === 'stream' || st === 'm3u8' || st === 'youtube' || st === 'scene'
          ? st
          : 'm3u8';
      return {
        active: Boolean(rawLive.active),
        sourceType: safeSourceType,
        streamUrl: rawLive.streamUrl || '',
        cameraDeviceId: rawLive.cameraDeviceId,
        playEveryMinAdsOnLive: rawLive.playEveryMinAdsOnLive !== false,
        playEveryNMinAdsOnLive: rawLive.playEveryNMinAdsOnLive,
        showOverlaysOnLive: rawLive.showOverlaysOnLive,
        liveOverlayMode: rawLive.liveOverlayMode,
        sceneConfig: rawLive.sceneConfig,
        volume: typeof rawLive.volume === 'number' ? rawLive.volume : 100,
        muted: Boolean(rawLive.muted),
        activeStreamId: rawLive.activeStreamId ?? null,
        streams: Array.isArray(rawLive.streams) ? rawLive.streams : undefined,
        youtubeInputText: typeof rawLive.youtubeInputText === 'string' ? rawLive.youtubeInputText : '',
        youtubeQueue: Array.isArray(rawLive.youtubeQueue) ? rawLive.youtubeQueue : [],
        youtubeQueueIndex: typeof rawLive.youtubeQueueIndex === 'number' ? rawLive.youtubeQueueIndex : 0,
        youtubeLoop: rawLive.youtubeLoop !== false,
        youtubeCycle: typeof rawLive.youtubeCycle === 'number' ? rawLive.youtubeCycle : 0,
      };
    })(),
    bottomOverlay: botOverlay,
    topOverlay: topOverlay,
    lShape,
    transmission: (() => {
      const rawAudio: any = {
        ...fallbackCh.transmission.audio,
        ...(ch.transmission?.audio || {}),
      };
      // Exclusive audio routing (no Dual Audio): default to PGM Software Audio on launch unless explicitly set to display2
      const isDisplay2Only =
        rawAudio.audioOutputTarget === 'display2' ||
        (rawAudio.display2AudioEnabled === true && rawAudio.softwareAudioEnabled === false);
      const softOn = !isDisplay2Only;
      const d2On = isDisplay2Only;
      const derivedTarget: 'software' | 'display2' = d2On ? 'display2' : 'software';
      return {
        ...fallbackCh.transmission,
        ...(ch.transmission || {}),
        audio: {
          ...rawAudio,
          softwareAudioEnabled: softOn,
          display2AudioEnabled: d2On,
          audioOutputTarget: derivedTarget,
          studioPreviewMuted: !softOn,
          muted: false,
        },
      };
    })(),
    status: ch.status === 'PAUSED' ? 'PAUSED' : hasPlayableContent ? 'PLAYING' : 'STOPPED',
  };
}

function StandaloneDisplayOutputApp() {
  const [initialChannel] = useState<TVChannel>(() => {
    try {
      const snapRaw = localStorage.getItem('ashoka_live_sync_snapshot_v1');
      if (snapRaw) {
        const snap = JSON.parse(snapRaw);
        if (
          snap?.channel &&
          typeof snap.updatedAtMs === 'number' &&
          Date.now() - snap.updatedAtMs < 30000
        ) {
          const hydrated = hydrateCompactChannel(snap.channel);
          const norm = normalizePersistedChannel(hydrated, INITIAL_CHANNELS[0]);
          return {
            ...norm,
            activeEveryNMinAd: hydrated.activeEveryNMinAd || null,
            everyNMinQueue: Array.isArray(hydrated.everyNMinQueue) ? hydrated.everyNMinQueue : [],
            activeProgramId: hydrated.activeProgramId || null,
            activeProgramClipIndex: hydrated.activeProgramClipIndex || 0,
            activeProgramTime: hydrated.activeProgramTime || 0,
            currentClipIndex:
              typeof hydrated.currentClipIndex === 'number'
                ? hydrated.currentClipIndex
                : norm.currentClipIndex,
            currentTime:
              typeof hydrated.currentTime === 'number' ? hydrated.currentTime : norm.currentTime,
            liveInput: hydrated.liveInput ? { ...norm.liveInput, ...hydrated.liveInput } : norm.liveInput,
            graphics: {
              ...norm.graphics,
              ...(typeof snap.isLicensed === 'boolean'
                ? { demoWatermarkEnabled: !snap.isLicensed }
                : {}),
              ...(snap.licenseRecord ? { licenseRecord: snap.licenseRecord } : {}),
            },
          };
        }
      }
      const saved = localStorage.getItem('ashoka_playlist_playout_v15');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length >= 1) {
          return normalizePersistedChannel(parsed[0], INITIAL_CHANNELS[0]);
        }
      }
    } catch {}
    return INITIAL_CHANNELS[0];
  });

  const targetDisplayIndex = (() => {
    try {
      const d = Number(new URLSearchParams(window.location.search).get('display') || '0');
      if (Number.isFinite(d) && d >= 1) return Math.round(d);
    } catch {}
    return getSavedFixedDisplayIndex();
  })();

  useEffect(() => {
    try {
      document.title = `Ashoka Playout Display ${targetDisplayIndex}`;
    } catch {}
  }, [targetDisplayIndex]);

  return (
    <div className="fixed inset-0 w-screen h-screen bg-black overflow-hidden select-none">
      <ExternalOutputWindow
        channel={initialChannel}
        targetDisplayIndex={targetDisplayIndex}
        onExitOutputMode={() => {
          try {
            window.close();
          } catch {}
        }}
      />
    </div>
  );
}

export default function App() {
  const isStandaloneOutput =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('output') === 'true';

  if (isStandaloneOutput) {
    return <StandaloneDisplayOutputApp />;
  }

  return <StudioPlayoutApp />;
}

function StudioPlayoutApp() {
  const [channels, setChannels] = useState<TVChannel[]>(() => {
    try {
      const saved = localStorage.getItem('ashoka_playlist_playout_v15');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length >= 1) {
          return [normalizePersistedChannel(parsed[0], INITIAL_CHANNELS[0])];
        }
      }
    } catch {
      // Fallback to initial state
    }
    return INITIAL_CHANNELS;
  });

  const [activeLeftTab, setActiveLeftTab] = useState<LeftWorkspaceTab>('main');
  const [activeModal, setActiveModal] = useState<ActiveModalType>(null);
  const [licenseRecord, setLicenseRecord] = useState<StationLicenseRecord | null>(() => {
    try {
      const meta = JSON.parse(localStorage.getItem('ashoka_playlist_meta_v15') || '{}');
      if (meta.licenseRecord && verifyLicenseSignature(meta.licenseRecord)) {
        return meta.licenseRecord as StationLicenseRecord;
      }
    } catch {}
    return null;
  });
  const [isLicensed, setIsLicensed] = useState<boolean>(() => {
    try {
      const meta = JSON.parse(localStorage.getItem('ashoka_playlist_meta_v15') || '{}');
      if (meta.licenseRecord && verifyLicenseSignature(meta.licenseRecord)) {
        return evaluateLicenseStatus(meta.licenseRecord).isValidAndActive;
      }
      return false;
    } catch {
      return false;
    }
  });
  const [liveCameraActive, setLiveCameraActive] = useState<boolean>(false);
  const [everyNMinEnabled, setEveryNMinEnabled] = useState<boolean>(() => {
    try {
      const meta = JSON.parse(localStorage.getItem('ashoka_playlist_meta_v15') || '{}');
      if (typeof meta.everyNMinEnabled === 'boolean') return meta.everyNMinEnabled;
    } catch {}
    return false;
  });
  const [everyNMinInterval, setEveryNMinInterval] = useState<EveryNMinIntervalOption>(() => {
    try {
      const meta = JSON.parse(localStorage.getItem('ashoka_playlist_meta_v15') || '{}');
      if (meta.everyNMinInterval) return meta.everyNMinInterval as EveryNMinIntervalOption;
    } catch {}
    return 15;
  });
  const [everyNMinCountdownSec, setEveryNMinCountdownSec] = useState<number>(0);
  const [isExternalOutputView, setIsExternalOutputView] = useState<boolean>(() => {
    try {
      return new URLSearchParams(window.location.search).get('output') === 'true';
    } catch {
      return false;
    }
  });
  const [isDisplay2OutputLive, setIsDisplay2OutputLive] = useState<boolean>(false);
  const [channelOnAirSeconds, setChannelOnAirSeconds] = useState<number>(() => {
    try {
      return Math.max(0, Number(localStorage.getItem('ashoka_on_air_seconds_v15') || 0));
    } catch {
      return 0;
    }
  });
  const [fixedDisplayIndex, setFixedDisplayIndex] = useState<number>(() =>
    getSavedFixedDisplayIndex()
  );
  const [isAppMinimized, setIsAppMinimized] = useState<boolean>(false);
  const [playbackSnapshot, setPlaybackSnapshot] = useState<PlaybackEngineSnapshot>(() =>
    createInitialPlaybackSnapshot()
  );
  const [duplicateImportNotice, setDuplicateImportNotice] = useState<string | null>(null);

  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  const preloadVideoRef = useRef<HTMLVideoElement | null>(null);
  const programVideoRef = useRef<HTMLVideoElement | null>(null);
  const adVideoRef = useRef<HTMLVideoElement | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const newsCardVideoRef = useRef<HTMLVideoElement | null>(null);
  const newsCardHlsRef = useRef<Hls | null>(null);
  const newsCardBgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const overlayVideoRef = useRef<HTMLVideoElement | null>(null);
  const topOverlayVideoRef = useRef<HTMLVideoElement | null>(null);
  const lShapeVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraStreamDeviceIdRef = useRef<string | undefined>(undefined);
  const cameraStreamIsHardwareRef = useRef<boolean>(false);
  const [activeCameraStream, setActiveCameraStream] = useState<MediaStream | null>(null);
  const [audioAutoplayBlocked, setAudioAutoplayBlocked] = useState<boolean>(false);
  const hlsRef = useRef<Hls | null>(null);
  const mainHlsRef = useRef<Hls | null>(null);
  const progHlsRef = useRef<Hls | null>(null);
  const adHlsRef = useRef<Hls | null>(null);
  const monitorFullscreenRef = useRef<HTMLDivElement | null>(null);
  const fullscreenStageBoxRef = useRef<HTMLDivElement | null>(null);
  const studioVideoStageRef = useRef<HTMLDivElement | null>(null);
  const monitorBoxElementRef = useRef<HTMLDivElement | null>(null);
  const fullscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isMonitorFullscreen, setIsMonitorFullscreen] = useState<boolean>(false);
  const hasUserInteractedRef = useRef<boolean>(false);
  const pendingResumeSeekRef = useRef<number | null>(null);
  const pendingProgResumeSeekRef = useRef<number | null>(null);
  const activeSeekOnMetadataRef = useRef<number | null>(null);
  const activeProgSeekOnMetadataRef = useRef<number | null>(null);
  const hasHydratedFromServerRef = useRef<boolean>(false);
  const lastClipAdvanceAtRef = useRef<number>(0);
  const consecutiveDeckFailRef = useRef<number>(0);
  const swfWaitCountRef = useRef<Record<string, number>>({});
  const deckStallSecRef = useRef<Record<string, number>>({});
  const youtubeCurrentTimeRef = useRef<number>(0);
  const prewarmedClipIdsRef = useRef<Set<string>>(new Set());
  const lastStateSaveAtRef = useRef<number>(0);
  const lastSavedStructSigRef = useRef<string>('');
  const lastCgSavedSigRef = useRef<string>('');
  const lastBroadcastVisualSigRef = useRef<string>('');

  const channel = channels[0];
  const channelRef = useRef<TVChannel>(channel);
  channelRef.current = channel;
  const everyNMinAds = channel.everyNMinAds || [];

  const getActiveDeckVideoElement = (ch: TVChannel = channel): HTMLVideoElement | null => {
    if (ch.activeEveryNMinAd) return adVideoRef.current;
    if (ch.activeProgramId) return programVideoRef.current;
    if (ch.newsCardPlayout?.active) {
      const { card } = getActiveNewsCard(ch.newsCardPlayout);
      if (resolveActiveNewsCardMedia(card).kind === 'camera') return liveVideoRef.current;
      return newsCardVideoRef.current;
    }
    if (ch.liveInput?.active) return liveVideoRef.current;
    return videoElementRef.current;
  };

  const shouldMuteStudioDeckElement = (
    el: HTMLMediaElement | null | undefined,
    audio?: TVChannel['transmission']['audio']
  ): boolean => {
    if (audio?.muted) return true;
    // Once tapped into masterBroadcastBus WebAudio mixer, studioMonitorGain & programMixGain
    // control Software vs 2nd Display independently — NEVER mute the source element when only Software audio is off!
    if (el && masterBroadcastBus.isElementTapped(el)) {
      return false;
    }
    return isSoftwareAudioMuted(audio);
  };

  const unloadMediaDeck = (el: HTMLMediaElement | null | undefined) => {
    if (!el) return;
    try {
      el.pause();
    } catch {}
    el.muted = true;
    if (el.getAttribute('src')) {
      el.removeAttribute('src');
      try {
        el.load();
      } catch {}
    }
    delete el.dataset.clipKey;
    delete el.dataset.clipBaseId;
    delete el.dataset.loadedUrl;
    delete el.dataset.ovKey;
    delete el.dataset.ovItemId;
    delete el.dataset.bgmUrl;
    delete el.dataset.triedVlcStream;
  };

  const restoreDeckAudio = (el: HTMLVideoElement | null, targetCh?: TVChannel) => {
    if (!el) return;
    const ch = targetCh || channelRef.current;
    if (!ch) return;
    el.volume = Math.max(0.1, Math.min(1, ch.transmission.audio.masterVolume ?? 0.9));
    const shouldMute = shouldMuteStudioDeckElement(el, ch.transmission.audio);
    el.muted = shouldMute;
  };

  const triggerLegacyBlobUploadIfNeeded = (
    el: HTMLVideoElement,
    clipBaseId: string,
    clip: any,
    clipUrl: string
  ) => {
    if (
      !clip?.file ||
      !clipUrl.startsWith('blob:') ||
      !needsBackendTranscodeFallback(clip.fileName || clip.title) ||
      el.dataset.uploadingForClip === clipBaseId
    ) {
      return;
    }
    el.dataset.uploadingForClip = clipBaseId;
    uploadMediaFileToBackend(clip.file)
      .then((res) => {
        if (!res?.url) return;
        const srvUrl = res.url;
        setChannels((prev) =>
          prev.map((c) => ({
            ...c,
            playlist: c.playlist.map((it) =>
              it.id === clip.id
                ? {
                    ...it,
                    serverUrl: srvUrl,
                    url: res.transcoded ? srvUrl : it.url,
                    videoUrl: res.transcoded ? srvUrl : it.videoUrl,
                    ...(typeof res.duration === 'number' && res.duration > 0
                      ? { duration: res.duration }
                      : {}),
                  }
                : it
            ),
            everyNMinAds: (c.everyNMinAds || []).map((ad) =>
              ad.id === clip.id
                ? {
                    ...ad,
                    serverUrl: srvUrl,
                    url: res.transcoded ? srvUrl : ad.url,
                    videoUrl: res.transcoded ? srvUrl : ad.videoUrl,
                  }
                : ad
            ),
            activeEveryNMinAd:
              c.activeEveryNMinAd && c.activeEveryNMinAd.id === clip.id
                ? {
                    ...c.activeEveryNMinAd,
                    serverUrl: srvUrl,
                    url: res.transcoded ? srvUrl : c.activeEveryNMinAd.url,
                    videoUrl: res.transcoded ? srvUrl : c.activeEveryNMinAd.videoUrl,
                  }
                : c.activeEveryNMinAd,
          }))
        );
      })
      .catch(() => {});
  };

  const handleOverlayVideoFallback = (
    vid: HTMLVideoElement,
    slot: 'bottomOverlay' | 'topOverlay' | 'lShape'
  ) => {
    vid.muted = true;
    const keyNow = vid.dataset.clipKey || vid.src;
    if (vid.dataset.triedVlcStream !== 'true') {
      try {
        const parsed = new URL(vid.src, window.location.origin);
        if (
          parsed.pathname.startsWith('/uploads/') ||
          parsed.pathname.startsWith('/api/media/by-name/') ||
          parsed.pathname.startsWith('/api/media/local-file')
        ) {
          vid.dataset.triedVlcStream = 'true';
          vid.src = `/api/media/vlc-stream?url=${encodeURIComponent(parsed.pathname + parsed.search)}`;
          vid.load();
          vid.play().catch(() => {});
          return;
        }
      } catch {}
    }
    if (vid.dataset.skippedKey === keyNow) return;
    vid.dataset.skippedKey = keyNow;
    vid.pause();
    setChannels((prev) =>
      prev.map((c) => {
        const ov = c[slot];
        if (!ov || !Array.isArray(ov.playlist) || ov.playlist.length <= 1) return c;
        const tickedIndices = ov.playlist
          .map((it: any, idx: number) => (it && it.enabled !== false ? idx : -1))
          .filter((idx: number) => idx >= 0);
        if (tickedIndices.length <= 1) return c;
        const curIdx = ov.currentIndex || 0;
        const pos = tickedIndices.indexOf(curIdx);
        const nextIdx = tickedIndices[(pos >= 0 ? pos + 1 : 0) % tickedIndices.length];
        return {
          ...c,
          [slot]: { ...ov, currentIndex: nextIdx, currentTime: 0 },
        };
      })
    );
  };

  const handleDeckUnplayableFallback = async (
    vid: HTMLVideoElement,
    deckKind: 'main' | 'prog' | 'ad',
    clip: any
  ) => {
    const clipKeyNow = vid.dataset.clipKey || '';
    if (!clipKeyNow || vid.dataset.recoveringClipKey === clipKeyNow) return;
    vid.dataset.recoveringClipKey = clipKeyNow;
    vid.muted = true;

    const releaseGuard = () => {
      if (vid.dataset.recoveringClipKey === clipKeyNow) {
        delete vid.dataset.recoveringClipKey;
      }
    };

    try {
      const srvUrl = String(clip?.serverUrl || '').trim();
      if (
        srvUrl &&
        !srvUrl.startsWith('blob:') &&
        vid.dataset.triedServerFallback !== 'true' &&
        vid.dataset.triedVlcStream !== 'true'
      ) {
        vid.dataset.triedServerFallback = 'true';
        const needsVlc =
          !srvUrl.includes('/api/media/vlc-stream') &&
          !srvUrl.includes('_vlc.mp4') &&
          !srvUrl.includes('_reencoded_h264.mp4');
        const nextUrl = needsVlc
          ? buildTranscodePlayUrl(
              srvUrl,
              channelRef.current?.transmission?.engineSettings,
              false
            )
          : srvUrl;
        if (needsVlc) {
          vid.dataset.triedVlcStream = 'true';
        }
        setPlaybackSnapshot((prev) =>
          transitionPlaybackState(prev, {
            type: 'ERROR',
            error: `Switching ${clip?.title || 'media'} to FFmpeg stream decoder`,
          })
        );
        vid.dataset.loadedUrl = nextUrl;
        vid.src = nextUrl;
        vid.load();
        vid.play().catch(() => {});
        releaseGuard();
        return;
      }

      if (
        clip?.file &&
        vid.dataset.triedUploadFallback !== 'true' &&
        vid.dataset.triedVlcStream !== 'true'
      ) {
        vid.dataset.triedUploadFallback = 'true';
        const uploaded = await uploadMediaFileToBackend(clip.file);
        if (vid.dataset.clipKey !== clipKeyNow) {
          releaseGuard();
          return;
        }
        if (uploaded?.url) {
          const needsVlc =
            !uploaded.url.includes('/api/media/vlc-stream') &&
            !uploaded.url.includes('_vlc.mp4') &&
            !uploaded.url.includes('_reencoded_h264.mp4');
          const nextUrl = needsVlc
            ? buildTranscodePlayUrl(
                uploaded.url,
                channelRef.current?.transmission?.engineSettings,
                false
              )
            : uploaded.url;
          vid.dataset.triedVlcStream = 'true';
          vid.dataset.loadedUrl = nextUrl;
          vid.src = nextUrl;
          vid.load();
          vid.play().catch(() => {});
          releaseGuard();
          return;
        }
      }

      try {
        const parsed = new URL(vid.src, window.location.origin);
        if (
          (parsed.pathname.startsWith('/uploads/') ||
            parsed.pathname.startsWith('/api/media/by-name/') ||
            parsed.pathname.startsWith('/api/media/local-file')) &&
          vid.dataset.triedVlcStream !== 'true'
        ) {
          vid.dataset.triedVlcStream = 'true';
          const vlcUrl = buildTranscodePlayUrl(
            parsed.pathname + parsed.search,
            channelRef.current?.transmission?.engineSettings,
            false
          );
          vid.dataset.loadedUrl = vlcUrl;
          vid.src = vlcUrl;
          vid.load();
          vid.play().catch(() => {});
          releaseGuard();
          return;
        }
      } catch {}

      if (
        vid.dataset.triedVaultFallback !== 'true' &&
        vid.dataset.triedVlcStream !== 'true' &&
        vid.dataset.audioOnlyBlack !== 'true' &&
        clip
      ) {
        vid.dataset.triedVaultFallback = 'true';
        const blobUrl = await restoreMediaUrlFromVault(
          clip.vaultId,
          clip.fileName || clip.title
        );
        if (vid.dataset.clipKey !== clipKeyNow) {
          releaseGuard();
          return;
        }
        if (blobUrl && blobUrl !== vid.src) {
          vid.dataset.loadedUrl = blobUrl;
          vid.src = blobUrl;
          vid.load();
          vid.play().catch(() => {});
          setChannels((prev) =>
            prev.map((c) => ({
              ...c,
              playlist: c.playlist.map((it) =>
                it.id === clip.id ? { ...it, url: blobUrl, videoUrl: blobUrl } : it
              ),
            }))
          );
          releaseGuard();
          return;
        }
      }

      // All fallbacks exhausted — mute & skip corrupt / unsupported / audio-only file cleanly to the next enabled clip
      vid.pause();
      releaseGuard();
      const chNow = channelRef.current;
      if (!chNow || chNow.status !== 'PLAYING') return;

      const enabledCount =
        deckKind === 'ad'
          ? Math.max(1, (chNow.everyNMinAds || []).filter((a) => a.enabled !== false).length) + 1
          : deckKind === 'prog'
          ? Math.max(
              1,
              (
                (chNow.scheduledPrograms || []).find((p) => p.id === chNow.activeProgramId)
                  ?.playlist || []
              ).filter((cl) => cl.enabled !== false).length
            ) + 1
          : (chNow.playlist || []).filter((cl) => cl.enabled !== false).length;

      consecutiveDeckFailRef.current += 1;
      const allowAutoSkip = chNow.transmission?.engineSettings?.autoSkipFailedMedia !== false;
      setPlaybackSnapshot((prev) =>
        transitionPlaybackState(prev, {
          type: 'ERROR',
          error: `Unplayable media: ${clip?.title || clipKeyNow}`,
        })
      );
      if (allowAutoSkip && shouldSkipUnplayableClip(consecutiveDeckFailRef.current, enabledCount)) {
        const randSeed = Math.random();
        setChannels((prev) =>
          prev.map((c) => advanceMainPlaybackOnClipEndEngine(c, clipKeyNow, randSeed))
        );
      } else if (deckKind === 'main') {
        consecutiveDeckFailRef.current = 0;
        setChannels((prev) =>
          prev.map((c) => (c.id === chNow.id ? { ...c, status: 'STOPPED' } : c))
        );
      }
    } catch {
      releaseGuard();
    }
  };

  const activeStudioAdNow = channel.activeEveryNMinAd;
  const activeStudioProgNow = channel.activeProgramId
    ? (channel.scheduledPrograms || []).find((p) => p.id === channel.activeProgramId)
    : undefined;
  const activeStudioProgClipNow =
    activeStudioProgNow?.playlist[channel.activeProgramClipIndex || 0];
  const activeStudioMainClipNow = channel.playlist[channel.currentClipIndex];
  const activeStudioClipNow = activeStudioAdNow
    ? activeStudioAdNow
    : activeStudioProgNow
    ? activeStudioProgClipNow
    : activeStudioMainClipNow;
  const activeStudioUrl = activeStudioClipNow?.videoUrl || activeStudioClipNow?.url || '';
  const activeStudioName = activeStudioClipNow?.fileName || activeStudioClipNow?.title || '';
  const isStudioSwfOrImgClip =
    Boolean(activeStudioUrl) &&
    (swfEngine.isSwfUrl(activeStudioUrl, activeStudioName) ||
      isImageUrl(activeStudioUrl, activeStudioName) ||
      (activeStudioClipNow as any)?.mediaType === 'image');
  const isStudioChannelActiveNow = channel.status !== 'STOPPED';
  const studioHardwareDeck: 'ad' | 'prog' | 'live' | 'main' | 'none' =
    !isStudioChannelActiveNow || isYouTubeLiveStageActive(channel)
      ? 'none'
      : activeStudioAdNow
      ? isStudioSwfOrImgClip || activeStudioAdNow.isTranscoding
        ? 'none'
        : 'ad'
      : activeStudioProgNow
      ? isStudioSwfOrImgClip || activeStudioProgClipNow?.isTranscoding
        ? 'none'
        : 'prog'
      : channel.newsCardPlayout?.active
      ? 'none'
      : channel.liveInput?.active
      ? channel.liveInput.sourceType === 'scene' || channel.liveInput.sourceType === 'camera'
        ? 'none'
        : 'live'
      : activeStudioMainClipNow && !isStudioSwfOrImgClip && !activeStudioMainClipNow.isTranscoding
      ? 'main'
      : 'none';
  const useStudioHardwareVideoLayer = studioHardwareDeck !== 'none';
  const studioProgViewportRect = useStudioHardwareVideoLayer
    ? videoGenerator.calculateProgramViewportRect(channel, false)
    : { xPct: 0, yPct: 0, wPct: 100, hPct: 100 };

  const isStudioVideoOccluded = activeModal === 'logos_overlays';

  const syncStudioVideoStageRect = React.useCallback(() => {
    const stageEl = studioVideoStageRef.current;
    if (!stageEl) return;
    if (isAppMinimized || isExternalOutputView || isStudioVideoOccluded) {
      stageEl.style.position = 'fixed';
      stageEl.style.left = '';
      stageEl.style.top = '';
      stageEl.style.right = '0px';
      stageEl.style.bottom = '0px';
      stageEl.style.width = '160px';
      stageEl.style.height = '90px';
      stageEl.style.opacity = '1';
      stageEl.style.zIndex = '-1';
      return;
    }
    const targetEl = isMonitorFullscreen
      ? fullscreenStageBoxRef.current
      : monitorBoxElementRef.current;
    if (!targetEl) {
      stageEl.style.position = 'fixed';
      stageEl.style.left = '';
      stageEl.style.top = '';
      stageEl.style.right = '0px';
      stageEl.style.bottom = '0px';
      stageEl.style.width = '160px';
      stageEl.style.height = '90px';
      stageEl.style.opacity = '1';
      stageEl.style.zIndex = '-1';
      return;
    }
    const rect = targetEl.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    stageEl.style.position = 'fixed';
    stageEl.style.right = '';
    stageEl.style.bottom = '';
    stageEl.style.left = `${Math.round(rect.left)}px`;
    stageEl.style.top = `${Math.round(rect.top)}px`;
    stageEl.style.width = `${Math.round(rect.width)}px`;
    stageEl.style.height = `${Math.round(rect.height)}px`;
    stageEl.style.opacity = '1';
    stageEl.style.zIndex = isMonitorFullscreen ? '10' : '15';
  }, [isAppMinimized, isExternalOutputView, isMonitorFullscreen, isStudioVideoOccluded]);

  const handleMonitorBoxElement = React.useCallback(
    (el: HTMLDivElement | null) => {
      if (monitorBoxElementRef.current !== el) {
        monitorBoxElementRef.current = el;
      }
      if (el) {
        requestAnimationFrame(() => syncStudioVideoStageRect());
      }
    },
    [syncStudioVideoStageRect]
  );

  React.useLayoutEffect(() => {
    syncStudioVideoStageRect();
    const onResize = () => syncStudioVideoStageRect();
    window.addEventListener('resize', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => syncStudioVideoStageRect());
      if (monitorBoxElementRef.current) ro.observe(monitorBoxElementRef.current);
      if (fullscreenStageBoxRef.current) ro.observe(fullscreenStageBoxRef.current);
    }
    const rafId = requestAnimationFrame(() => syncStudioVideoStageRect());
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [syncStudioVideoStageRect]);

  const getStudioDeckVideoStyle = (deck: 'ad' | 'prog' | 'live' | 'main'): React.CSSProperties => {
    if (studioHardwareDeck === deck) {
      return {
        position: 'absolute',
        left: `${studioProgViewportRect.xPct}%`,
        top: `${studioProgViewportRect.yPct}%`,
        width: `${studioProgViewportRect.wPct}%`,
        height: `${studioProgViewportRect.hPct}%`,
        objectFit: 'fill',
        opacity: 1,
        zIndex: 2,
        pointerEvents: 'none',
        backgroundColor: '#000000',
      };
    }
    return {
      position: 'absolute',
      bottom: 0,
      right: 0,
      width: 64,
      height: 36,
      opacity: 1,
      overflow: 'hidden',
      pointerEvents: 'none',
      zIndex: -1,
    };
  };

  const fullscreenRenderArgsRef = useRef({
    channel,
    activeVideoElement: getActiveDeckVideoElement(channel),
    activeOverlayVideoElement: overlayVideoRef.current,
    activeTopOverlayVideoElement: topOverlayVideoRef.current,
    activeLShapeVideoElement: lShapeVideoRef.current,
    activeNewsCardVideoElement: newsCardVideoRef.current,
    activeLiveCameraVideoElement: liveVideoRef.current,
    transparentVideoStage: useStudioHardwareVideoLayer,
  });
  fullscreenRenderArgsRef.current = {
    channel,
    activeVideoElement: getActiveDeckVideoElement(channel),
    activeOverlayVideoElement: overlayVideoRef.current,
    activeTopOverlayVideoElement: topOverlayVideoRef.current,
    activeLShapeVideoElement: lShapeVideoRef.current,
    activeNewsCardVideoElement: newsCardVideoRef.current,
    activeLiveCameraVideoElement: liveVideoRef.current,
    transparentVideoStage: useStudioHardwareVideoLayer,
  };

  useEffect(() => {
    const onFsChange = () => {
      const fsEl = document.fullscreenElement;
      const stage = monitorFullscreenRef.current;
      setIsMonitorFullscreen(Boolean(fsEl && stage && (fsEl === stage || stage.contains(fsEl))));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!isMonitorFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        setIsMonitorFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    let running = true;
    let rafId = 0;
    const renderFsLoop = (timestamp: number) => {
      if (!running) return;
      const fsCanvas = fullscreenCanvasRef.current;
      if (fsCanvas) {
        const args = fullscreenRenderArgsRef.current;
        videoGenerator.renderChannelFrame(
          fsCanvas,
          args.channel,
          timestamp,
          args.activeVideoElement,
          args.activeOverlayVideoElement,
          args.activeTopOverlayVideoElement,
          args.activeLShapeVideoElement,
          {
            transparentVideoStage: Boolean(args.transparentVideoStage),
            stateScope: 'fs-',
            newsCardVideoElement: args.activeNewsCardVideoElement || null,
            liveCameraVideoElement: args.activeLiveCameraVideoElement || null,
          }
        );
      }
      rafId = requestAnimationFrame(renderFsLoop);
    };
    rafId = requestAnimationFrame(renderFsLoop);

    return () => {
      running = false;
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMonitorFullscreen]);

  const handleToggleMonitorFullscreen = () => {
    const stage = monitorFullscreenRef.current;
    if (!stage) return;
    if (document.fullscreenElement || isMonitorFullscreen) {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      setIsMonitorFullscreen(false);
    } else {
      setIsMonitorFullscreen(true);
      if (stage.requestFullscreen) {
        stage.requestFullscreen().catch(() => {});
      }
    }
  };

  // Start authoritative 1920x1080 Master Broadcast Bus (Compositor + WebAudio Mixer + WebRTC 2nd Display Host)
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('output=true')) {
      return;
    }
    masterBroadcastBus.startHost();
    return () => {
      masterBroadcastBus.stopHost();
    };
  }, []);

  // Keep Master Broadcast Bus snapshot synced only when routing/media/audio fields change (never every 1s tick)
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('output=true')) {
      return;
    }
    masterBroadcastBus.updateSnapshot({
      channel,
      activeVideoElement: getActiveDeckVideoElement(channel),
      mainVideoElement: videoElementRef.current,
      programVideoElement: programVideoRef.current,
      adVideoElement: adVideoRef.current,
      liveVideoElement: liveVideoRef.current,
      overlayVideoElement: overlayVideoRef.current,
      topOverlayVideoElement: topOverlayVideoRef.current,
      lShapeVideoElement: lShapeVideoRef.current,
      newsCardVideoElement: newsCardVideoRef.current,
      newsCardBgmElement: newsCardBgmAudioRef.current,
      cameraStream:
        channel.liveInput?.sourceType === 'scene'
          ? liveSceneCompositor.getStream()
          : activeCameraStream || cameraStreamRef.current,
    });
  }, [channel, liveCameraActive, activeCameraStream]);

  // Cross-process / Cross-profile Camera & Scene Frame Relay for Display 2:
  // On Windows/WebView2 systems where Display 2 cannot share USB camera hardware or Studio Display-Capture tabs,
  // Studio publishes compact JPEG frames to /api/display/camera-frame so Display 2 ALWAYS shows live camera & news-card cam.
  useEffect(() => {
    if (typeof window === 'undefined' || window.location.search.includes('output=true')) {
      return;
    }
    const relayCanvas = document.createElement('canvas');
    relayCanvas.width = 1280;
    relayCanvas.height = 720;
    const relayCtx = relayCanvas.getContext('2d');
    let inFlight = false;
    let wasRelayActive = false;

    const timer = window.setInterval(() => {
      const ch = channelRef.current;
      if (!ch || ch.status !== 'PLAYING' || ch.activeEveryNMinAd || ch.activeProgramId) {
        if (wasRelayActive && !inFlight) {
          wasRelayActive = false;
          fetch('/api/display/camera-frame', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ active: false }),
          }).catch(() => {});
        }
        return;
      }

      const ncp = ch.newsCardPlayout;
      const activeCard = ncp?.active ? getActiveNewsCard(ncp).card : null;
      const resolvedMedia = resolveActiveNewsCardMedia(activeCard);
      const needsNewsCam =
        Boolean(ncp?.active) &&
        (resolvedMedia.kind === 'camera' ||
          Boolean(activeCard?.cameraEnabled) ||
          activeCard?.template === 'video_camera_split_black' ||
          activeCard?.template === 'camera_video_flash_black' ||
          (activeCard?.template === 'custom_cg' &&
            Boolean(
              activeCard?.customCgTemplate?.layers?.some(
                (l) => l.visible !== false && l.type === 'camera'
              )
            )));
      const needsNewsChroma =
        needsNewsCam &&
        (Boolean(activeCard?.cameraUseChromaScene) ||
          (activeCard?.template === 'custom_cg' &&
            Boolean(
              activeCard?.customCgTemplate?.layers?.some(
                (l) => l.visible !== false && l.type === 'camera' && l.useChromaScene
              )
            )));
      const isLiveScene = Boolean(ch.liveInput?.active && !ncp?.active && ch.liveInput?.sourceType === 'scene');
      const isLiveCam = Boolean(ch.liveInput?.active && !ncp?.active && ch.liveInput?.sourceType === 'camera');

      const shouldPublish = isLiveScene || isLiveCam || needsNewsCam;
      if (!shouldPublish) {
        if (wasRelayActive && !inFlight) {
          wasRelayActive = false;
          fetch('/api/display/camera-frame', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ active: false }),
          }).catch(() => {});
        }
        return;
      }

      if (inFlight || !relayCtx) return;

      let source: HTMLCanvasElement | HTMLVideoElement | null = null;
      let srcW = 0;
      let srcH = 0;
      if (isLiveScene || needsNewsChroma) {
        const sc = liveSceneCompositor.getLiveCanvas();
        if (sc && sc.width > 0 && sc.height > 0) {
          source = sc;
          srcW = sc.width;
          srcH = sc.height;
        }
      }
      if (!source) {
        const camVid = liveVideoRef.current;
        if (camVid && camVid.videoWidth > 0 && camVid.videoHeight > 0 && camVid.srcObject) {
          source = camVid;
          srcW = camVid.videoWidth;
          srcH = camVid.videoHeight;
        }
      }
      if (!source || srcW <= 0 || srcH <= 0) return;

      try {
        relayCtx.drawImage(source, 0, 0, relayCanvas.width, relayCanvas.height);
        const dataUrl = relayCanvas.toDataURL('image/jpeg', 0.84);
        if (!dataUrl || dataUrl.length < 100) return;
        inFlight = true;
        wasRelayActive = true;
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeoutId = controller ? window.setTimeout(() => controller.abort(), 1400) : null;
        fetch('/api/display/camera-frame', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            active: true,
            sourceType: isLiveScene || needsNewsChroma ? 'scene' : 'camera',
            dataUrl,
          }),
          signal: controller?.signal,
        })
          .catch(() => {})
          .finally(() => {
            if (timeoutId) window.clearTimeout(timeoutId);
            inFlight = false;
          });
      } catch {
        inFlight = false;
      }
    }, 55);

    return () => {
      window.clearInterval(timer);
      if (wasRelayActive) {
        fetch('/api/display/camera-frame', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ active: false }),
        }).catch(() => {});
      }
    };
  }, []);

  // Load persisted state from Backend & Offline IndexedDB Vault on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [serverData, vaultData, cgData] = await Promise.all([
          fetch('/api/playout/state')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          loadPlayoutStateFromVault().catch(() => null),
          fetchCgBackendState().catch(() => null),
        ]);

        if (cancelled) return;

        const serverChRaw =
          serverData && Array.isArray(serverData.channels) && serverData.channels.length > 0
            ? serverData.channels[0]
            : null;
        const vaultChRaw =
          vaultData && Array.isArray(vaultData.channels) && vaultData.channels.length > 0
            ? vaultData.channels[0]
            : null;

        const serverCh = serverChRaw
          ? normalizePersistedChannel(serverChRaw, INITIAL_CHANNELS[0])
          : null;
        const vaultCh = vaultChRaw
          ? normalizePersistedChannel(vaultChRaw, INITIAL_CHANNELS[0])
          : null;
        const localCh = channels[0] || INITIAL_CHANNELS[0];

        const serverUpdatedAt = Number(serverData?.updatedAtMs || 0);
        const vaultUpdatedAt = Number(vaultData?.updatedAtMs || 0);
        const hasTimestampedState = serverUpdatedAt > 0 || vaultUpdatedAt > 0;
        const primaryCh =
          serverUpdatedAt >= vaultUpdatedAt ? serverCh || vaultCh : vaultCh || serverCh;

        const pickRichestList = <T,>(a?: T[], b?: T[], c?: T[]): T[] => {
          if (hasTimestampedState && a !== undefined) {
            return a;
          }
          const candidates = [a || [], b || [], c || []];
          candidates.sort((x, y) => y.length - x.length);
          return candidates[0];
        };

        const mergedPlaylist = pickRichestList(
          primaryCh?.playlist,
          vaultCh?.playlist,
          localCh.playlist
        );
        const rawMergedPrograms = pickRichestList(
          primaryCh?.scheduledPrograms,
          vaultCh?.scheduledPrograms,
          localCh.scheduledPrograms
        );
        // Preserve completed / lastTriggeredDate status from any persistence layer so a completed program never re-triggers
        const allKnownProgs = [
          ...(serverCh?.scheduledPrograms || []),
          ...(vaultCh?.scheduledPrograms || []),
          ...(localCh.scheduledPrograms || []),
        ];
        const mergedPrograms = rawMergedPrograms.map((prog) => {
          const matches = allKnownProgs.filter((p) => p.id === prog.id);
          const isCompletedAnywhere = matches.some(
            (p) => p.completed || p.status === 'completed'
          );
          const latestTriggeredDate =
            matches.map((p) => p.lastTriggeredDate).find(Boolean) || prog.lastTriggeredDate;
          return {
            ...prog,
            completed: isCompletedAnywhere ? true : Boolean(prog.completed),
            status: isCompletedAnywhere ? ('completed' as const) : prog.status,
            lastTriggeredDate: latestTriggeredDate,
          };
        });
        const mergedAds = pickRichestList(
          primaryCh?.everyNMinAds,
          Array.isArray(serverData?.everyNMinAds) ? serverData.everyNMinAds : vaultCh?.everyNMinAds,
          localCh.everyNMinAds
        );

        const pickOverlay = (
          a: OverlayBannerConfig | undefined,
          b: OverlayBannerConfig | undefined,
          c: OverlayBannerConfig | undefined,
          fallbackOv?: OverlayBannerConfig
        ) => {
          if (hasTimestampedState && a) return a;
          const countUserItems = (ov?: OverlayBannerConfig) =>
            (ov?.playlist || []).filter((it) => !String(it.url || '').startsWith('data:image/svg+xml'))
              .length;
          const candidates = [a, b, c].filter(Boolean) as OverlayBannerConfig[];
          candidates.sort((x, y) => countUserItems(y) - countUserItems(x));
          return candidates[0] || fallbackOv;
        };

        const cgUpdatedAt = Number(cgData?.updatedAtMs || 0);
        const useCgBackend = Boolean(
          cgData &&
            (cgUpdatedAt >= serverUpdatedAt || !serverCh) &&
            (cgData.bottomOverlay ||
              cgData.topOverlay ||
              cgData.lShape ||
              cgData.graphics ||
              cgData.newsBanner ||
              cgData.newsCardPlayout)
        );
        const cgNormalized = useCgBackend
          ? normalizePersistedChannel(
              {
                bottomOverlay: cgData?.bottomOverlay,
                topOverlay: cgData?.topOverlay,
                lShape: cgData?.lShape,
                graphics: cgData?.graphics,
                newsBanner: cgData?.newsBanner,
                newsCardPlayout: cgData?.newsCardPlayout,
              },
              INITIAL_CHANNELS[0]
            )
          : null;

        const mergedBot =
          (useCgBackend && cgData?.bottomOverlay ? cgNormalized?.bottomOverlay : null) ||
          pickOverlay(
            primaryCh?.bottomOverlay,
            vaultCh?.bottomOverlay,
            localCh.bottomOverlay,
            localCh.bottomOverlay
          );
        const mergedTop =
          (useCgBackend && cgData?.topOverlay ? cgNormalized?.topOverlay : null) ||
          pickOverlay(
            primaryCh?.topOverlay,
            vaultCh?.topOverlay,
            localCh.topOverlay,
            localCh.topOverlay
          );

        const pickLShape = (a?: LShapeConfig, b?: LShapeConfig, c?: LShapeConfig) => {
          if (hasTimestampedState && a) return a;
          const candidates = [a, b, c].filter(Boolean) as LShapeConfig[];
          candidates.sort((x, y) => (y.playlist?.length || 0) - (x.playlist?.length || 0));
          return candidates[0] || localCh.lShape;
        };

        const mergedLShape =
          (useCgBackend && cgData?.lShape ? cgNormalized?.lShape : null) ||
          pickLShape(primaryCh?.lShape, vaultCh?.lShape, localCh.lShape);

        const baseGraphics: any = {
          ...localCh.graphics,
          ...(vaultCh?.graphics || {}),
          ...(serverCh?.graphics || {}),
          ...(useCgBackend && cgNormalized?.graphics ? cgNormalized.graphics : {}),
        };
        const pickLogo = (key: string) => {
          const cgLogo = useCgBackend ? (cgNormalized?.graphics as any)?.[key] : null;
          if (cgLogo) return cgLogo;
          const pLogo = (primaryCh?.graphics as any)?.[key];
          if (hasTimestampedState && pLogo) return pLogo;
          const sLogo = (serverCh?.graphics as any)?.[key];
          const vLogo = (vaultCh?.graphics as any)?.[key];
          const lLogo = (localCh.graphics as any)?.[key];
          const candidates = [sLogo, vLogo, lLogo].filter(Boolean);
          candidates.sort((x, y) => (y.playlist?.length || 0) - (x.playlist?.length || 0));
          return candidates[0] || lLogo;
        };
        baseGraphics.channelLogo = pickLogo('channelLogo');
        baseGraphics.sponsorLogo1 = pickLogo('sponsorLogo1');
        baseGraphics.sponsorLogo2 = pickLogo('sponsorLogo2');
        baseGraphics.sponsorLogo3 = pickLogo('sponsorLogo3');
        baseGraphics.sponsorLogo4 = pickLogo('sponsorLogo4');

        const mergedLogoUrl = baseGraphics?.channelLogo?.url || '';
        const rawNewsBanner =
          (useCgBackend && cgNormalized?.newsBanner ? cgNormalized.newsBanner : null) ||
          (hasTimestampedState ? primaryCh?.newsBanner : null) ||
          serverCh?.newsBanner ||
          vaultCh?.newsBanner ||
          localCh.newsBanner;
        const mergedNewsBanner = mergeNewsBannerConfig(rawNewsBanner, mergedLogoUrl);

        const rawNewsCardPlayout =
          (useCgBackend && cgNormalized?.newsCardPlayout ? cgNormalized.newsCardPlayout : null) ||
          (hasTimestampedState ? primaryCh?.newsCardPlayout : null) ||
          serverCh?.newsCardPlayout ||
          vaultCh?.newsCardPlayout ||
          localCh.newsCardPlayout;
        const mergedNewsCardPlayout = mergeNewsCardPlayoutConfig(rawNewsCardPlayout, mergedLogoUrl);

        const baseCh: TVChannel = {
          ...(vaultCh || localCh),
          ...(serverCh || {}),
          graphics: baseGraphics,
          playlist: mergedPlaylist,
          scheduledPrograms: mergedPrograms,
          everyNMinAds: mergedAds,
          bottomOverlay: mergedBot,
          topOverlay: mergedTop,
          lShape: mergedLShape,
          newsBanner: mergedNewsBanner,
          newsCardPlayout: mergedNewsCardPlayout,
          status:
            mergedPlaylist.length > 0 ||
            Boolean(serverCh?.liveInput?.active || localCh.liveInput?.active) ||
            Boolean(serverCh?.activeProgramId || localCh.activeProgramId) ||
            Boolean(mergedNewsCardPlayout?.active)
              ? 'PLAYING'
              : 'STOPPED',
        };

        // Hydrate all media URLs from Offline Vault & Backend so every file & folder plays after any number of restarts
        const hydrated = await hydrateChannelsAndAdsFromVault([baseCh], mergedAds);
        if (cancelled) return;

        const hydratedCh = hydrated.channels[0] || baseCh;
        const hydratedAds =
          (hydrated.everyNMinAds && hydrated.everyNMinAds.length > 0
            ? hydrated.everyNMinAds
            : hydratedCh.everyNMinAds) || [];

        if (!hasUserInteractedRef.current && typeof hydratedCh.currentTime === 'number' && hydratedCh.currentTime > 0.05) {
          pendingResumeSeekRef.current = hydratedCh.currentTime;
        }

        setChannels((prev) => {
          const currentLive = prev[0] || hydratedCh;
          const useLive = hasUserInteractedRef.current;
          const useLivePlaylist =
            useLive || currentLive.playlist.length > hydratedCh.playlist.length;
          const finalPlaylist = useLivePlaylist
            ? currentLive.playlist
            : hydratedCh.playlist.map((hItem: PlaylistItem) => {
                const liveMatch = currentLive.playlist.find((l) => l.id === hItem.id);
                return liveMatch && liveMatch.url?.startsWith('blob:') ? liveMatch : hItem;
              });
          const targetIdx = useLive
            ? currentLive.currentClipIndex || 0
            : hydratedCh.currentClipIndex || 0;
          const safeIdx = Math.max(
            0,
            Math.min(Math.max(0, finalPlaylist.length - 1), targetIdx)
          );
          const restoredTime = useLive
            ? currentLive.currentTime || 0
            : hydratedCh.currentTime || 0;
          const restoredLiveInput = useLive ? currentLive.liveInput : hydratedCh.liveInput;
          const restoredSavedMain = useLive
            ? currentLive.savedMainPlaybackState
            : hydratedCh.savedMainPlaybackState;
          const restoredNewsCard = useLive
            ? currentLive.newsCardPlayout
            : hydratedCh.newsCardPlayout;
          return [
            {
              ...hydratedCh,
              ...currentLive,
              loopMode: (useLive ? currentLive.loopMode : hydratedCh.loopMode) === 'off' ? 'off' : 'playlist',
              loopFolders: [],
              playlist: finalPlaylist,
              currentClipIndex: safeIdx,
              currentTime: restoredTime,
              savedMainPlaybackState: restoredSavedMain,
              liveInput: restoredLiveInput,
              scheduledPrograms:
                useLive ||
                (currentLive.scheduledPrograms &&
                  currentLive.scheduledPrograms.length >
                    (hydratedCh.scheduledPrograms?.length || 0))
                  ? currentLive.scheduledPrograms
                  : hydratedCh.scheduledPrograms,
              everyNMinAds: useLive ? currentLive.everyNMinAds : hydratedAds,
              bottomOverlay: useLive ? currentLive.bottomOverlay : hydratedCh.bottomOverlay,
              topOverlay: useLive ? currentLive.topOverlay : hydratedCh.topOverlay,
              lShape: useLive ? currentLive.lShape : hydratedCh.lShape,
              graphics: useLive ? currentLive.graphics : hydratedCh.graphics,
              newsBanner: useLive ? currentLive.newsBanner : hydratedCh.newsBanner,
              newsCardPlayout: restoredNewsCard,
              status:
                !useLive && hydratedCh.status === 'PAUSED'
                  ? 'PAUSED'
                  : finalPlaylist.length > 0 ||
                    Boolean(restoredLiveInput?.active) ||
                    Boolean(currentLive.activeProgramId) ||
                    Boolean(restoredNewsCard?.active)
                  ? 'PLAYING'
                  : 'STOPPED',
            },
          ];
        });

        const sourceMeta = serverData || vaultData;
        if (sourceMeta) {
          if (typeof sourceMeta.everyNMinEnabled === 'boolean') {
            setEveryNMinEnabled(sourceMeta.everyNMinEnabled);
          } else if (hydratedAds.length > 0) {
            setEveryNMinEnabled(true);
          }
          if (sourceMeta.everyNMinInterval) {
            setEveryNMinInterval(sourceMeta.everyNMinInterval);
          }
          const loadedLicRecord =
            (serverData?.licenseRecord && verifyLicenseSignature(serverData.licenseRecord)
              ? serverData.licenseRecord
              : null) ||
            (vaultData?.licenseRecord && verifyLicenseSignature(vaultData.licenseRecord)
              ? vaultData.licenseRecord
              : null) ||
            licenseRecord;
          if (loadedLicRecord) {
            setLicenseRecord(loadedLicRecord);
            const liveEval = evaluateLicenseStatus(loadedLicRecord);
            setIsLicensed(liveEval.isValidAndActive);
            setChannels((prev) =>
              prev.map((c) => ({
                ...c,
                graphics: {
                  ...c.graphics,
                  demoWatermarkEnabled: !liveEval.isValidAndActive,
                  licenseRecord: loadedLicRecord,
                } as any,
              }))
            );
          } else {
            setIsLicensed(false);
            setChannels((prev) =>
              prev.map((c) => ({
                ...c,
                graphics: {
                  ...c.graphics,
                  demoWatermarkEnabled: true,
                } as any,
              }))
            );
          }
        }
      } catch {
        // Ignore hydration errors
      } finally {
        hasHydratedFromServerRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Real-time 1-second Expiry Date watchdog: immediately enables DEMO badge the moment Expiry Date is over!
  useEffect(() => {
    const checkExpiry = () => {
      const evaluated = evaluateLicenseStatus(licenseRecord, Date.now());
      const validNow = evaluated.isValidAndActive;
      setIsLicensed((prev) => (prev === validNow ? prev : validNow));
      setChannels((prev) =>
        prev.map((c) => {
          const gAny = c.graphics as any;
          const shouldShowDemo = !validNow;
          if (
            gAny.demoWatermarkEnabled === shouldShowDemo &&
            gAny.licenseRecord === licenseRecord
          ) {
            return c;
          }
          return {
            ...c,
            graphics: {
              ...c.graphics,
              demoWatermarkEnabled: shouldShowDemo,
              licenseRecord,
            } as any,
          };
        })
      );
    };
    checkExpiry();
    const timer = setInterval(checkExpiry, 1000);
    return () => clearInterval(timer);
  }, [licenseRecord]);

  // Keep DEMO watermark on Live Output 100% synced with Active License state
  useEffect(() => {
    setChannels((prev) =>
      prev.map((c) => {
        const shouldShowDemo = !isLicensed;
        if ((c.graphics as any).demoWatermarkEnabled === shouldShowDemo) return c;
        return {
          ...c,
          graphics: {
            ...c.graphics,
            demoWatermarkEnabled: shouldShowDemo,
            licenseRecord,
          } as any,
        };
      })
    );
  }, [isLicensed, licenseRecord]);

  // Helper to build clean serializable channels array for localStorage & Backend
  // Never drops uploaded files or folders even if background transcoding is still in progress!
  const buildSerializableChannels = (chs: TVChannel[]) =>
    chs.slice(0, 1).map((ch) => {
      const prepared = {
        ...ch,
        loopMode: ch.loopMode === 'off' ? 'off' : 'playlist',
        loopFolders: [],
        activeEveryNMinAd: null,
        everyNMinQueue: [],
        activeProgramId: null,
        playlist: (ch.playlist || [])
          .map(({ file, ...rest }) => {
            const resolved = resolvePersistedUrl(
              (rest as any).serverUrl || rest.url || rest.videoUrl,
              rest.fileName || rest.title
            );
            return {
              ...rest,
              url: resolved,
              isTranscoding: false,
            };
          })
          .filter((it) => Boolean(it.url)),
        scheduledPrograms: (ch.scheduledPrograms || []).map((p) => ({
          ...p,
          playlist: (p.playlist || [])
            .map(({ file, ...rest }) => {
              const resolved = resolvePersistedUrl(
                (rest as any).serverUrl || rest.url || rest.videoUrl,
                rest.fileName || rest.title
              );
              return {
                ...rest,
                url: resolved,
                isTranscoding: false,
              };
            })
            .filter((it) => Boolean(it.url)),
        })),
        everyNMinAds: (ch.everyNMinAds || [])
          .map(({ file, ...rest }) => {
            const resolved = resolvePersistedUrl(
              (rest as any).serverUrl || rest.url || rest.videoUrl,
              rest.fileName || rest.title
            );
            return {
              ...rest,
              url: resolved,
              isTranscoding: false,
            };
          })
          .filter((it) => Boolean(it.url)),
        bottomOverlay: ch.bottomOverlay
          ? {
              ...ch.bottomOverlay,
              playlist: (ch.bottomOverlay.playlist || [])
                .map(({ file, ...rest }) => ({
                  ...rest,
                  url: resolvePersistedUrl(rest.url, rest.fileName || rest.title),
                }))
                .filter((it) => Boolean(it.url)),
            }
          : ch.bottomOverlay,
        topOverlay: ch.topOverlay
          ? {
              ...ch.topOverlay,
              playlist: (ch.topOverlay.playlist || [])
                .map(({ file, ...rest }) => ({
                  ...rest,
                  url: resolvePersistedUrl(rest.url, rest.fileName || rest.title),
                }))
                .filter((it) => Boolean(it.url)),
            }
          : ch.topOverlay,
        lShape: ch.lShape
          ? {
              ...ch.lShape,
              playlist: (ch.lShape.playlist || [])
                .map(({ file, ...rest }) => ({
                  ...rest,
                  url: resolvePersistedUrl(rest.url, (rest as any).fileName || rest.title),
                }))
                .filter((it) => Boolean(it.url)),
            }
          : ch.lShape,
        graphics: (() => {
          const g: any = { ...ch.graphics };
          const cleanLogo = (logo: any) => {
            if (!logo) return logo;
            const next = { ...logo };
            if (next.url) {
              next.url = resolvePersistedUrl(next.url, next.fileName || next.label);
            }
            if (Array.isArray(next.playlist)) {
              next.playlist = next.playlist
                .map(({ file, ...rest }: any) => ({
                  ...rest,
                  url: resolvePersistedUrl(rest.url, rest.fileName || rest.title || rest.label),
                }))
                .filter((it: any) => Boolean(it.url));
            }
            return next;
          };
          g.channelLogo = cleanLogo(g.channelLogo);
          g.sponsorLogo1 = cleanLogo(g.sponsorLogo1 || g.sponsor1Logo);
          g.sponsorLogo2 = cleanLogo(g.sponsorLogo2 || g.sponsor2Logo);
          g.sponsorLogo3 = cleanLogo(g.sponsorLogo3);
          g.sponsorLogo4 = cleanLogo(g.sponsorLogo4);
          return g;
        })(),
        newsBanner: ch.newsBanner
          ? {
              ...ch.newsBanner,
              logo: {
                ...ch.newsBanner.logo,
                logoUrl: ch.newsBanner.logo?.logoUrl
                  ? resolvePersistedUrl(ch.newsBanner.logo.logoUrl, 'news-banner-logo')
                  : '',
              },
            }
          : ch.newsBanner,
        newsCardPlayout: ch.newsCardPlayout
          ? {
              ...ch.newsCardPlayout,
              defaultBgmUrl: ch.newsCardPlayout.defaultBgmUrl
                ? resolvePersistedUrl(
                    ch.newsCardPlayout.defaultBgmUrl,
                    ch.newsCardPlayout.defaultBgmFileName || 'news-card-default-bgm'
                  )
                : '',
              cards: (ch.newsCardPlayout.cards || []).map((card) => ({
                ...card,
                videoUrl: card.videoUrl || card.serverUrl
                  ? resolvePersistedUrl(
                      card.serverUrl || card.videoUrl,
                      card.videoFileName || card.title || card.id
                    )
                  : card.videoUrl,
                imageUrl: card.imageUrl
                  ? resolvePersistedUrl(
                      card.imageUrl,
                      card.imageFileName || card.title || card.id
                    )
                  : card.imageUrl,
                secondaryMediaUrl: card.secondaryMediaUrl
                  ? resolvePersistedUrl(
                      card.secondaryMediaUrl,
                      card.secondaryMediaFileName || card.title || card.id
                    )
                  : card.secondaryMediaUrl,
                bgmUrl: card.bgmUrl
                  ? resolvePersistedUrl(
                      card.bgmUrl,
                      card.bgmFileName || card.title || card.id
                    )
                  : card.bgmUrl,
                mediaPlaylist: Array.isArray(card.mediaPlaylist)
                  ? card.mediaPlaylist.map((clip) => ({
                      ...clip,
                      url: resolvePersistedUrl(
                        clip.serverUrl || clip.url,
                        clip.fileName || clip.title || clip.id
                      ),
                    }))
                  : card.mediaPlaylist,
                cg: card.cg
                  ? {
                      ...card.cg,
                      reporterPhotoUrl: card.cg.reporterPhotoUrl
                        ? resolvePersistedUrl(
                            card.cg.reporterPhotoUrl,
                            card.cg.reporterName || 'reporter-photo'
                          )
                        : card.cg.reporterPhotoUrl,
                      logoUrl: card.cg.logoUrl
                        ? resolvePersistedUrl(card.cg.logoUrl, 'news-card-logo')
                        : card.cg.logoUrl,
                    }
                  : card.cg,
              })),
            }
          : ch.newsCardPlayout,
      };
      return compactChannel(prepared, { keepActiveLiveState: false });
    });

  // Explicit Save Channel & CG to Backend, Offline IndexedDB Vault & localStorage
  const handleSaveChannel = () => {
    try {
      const sanitized = buildSerializableChannels(channels);
      const validLic = evaluateLicenseStatus(licenseRecord).isValidAndActive;
      const payload = compactPlayoutStateEnvelope({
        channels: sanitized,
        everyNMinEnabled,
        everyNMinInterval,
        licenseRecord,
        isLicensed: validLic,
        updatedAtMs: Date.now(),
      });
      localStorage.setItem('ashoka_playlist_playout_v15', JSON.stringify(sanitized));
      localStorage.setItem(
        'ashoka_playlist_meta_v15',
        JSON.stringify({
          everyNMinEnabled,
          everyNMinInterval,
          licenseRecord,
          isLicensed: validLic,
        })
      );
      savePlayoutStateToVault(payload).catch(() => {});
      fetch('/api/playout/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => {});
      if (channels[0]) {
        saveCgBackendState(channels[0]).catch(() => {});
      }
    } catch {}
  };

  // Dedicated CG Backend Auto-Sync (O(1) WeakMap memoized, ignores 1Hz logo/banner currentTime ticks)
  useEffect(() => {
    if (!hasHydratedFromServerRef.current) return;
    const ch = channels[0];
    if (!ch) return;
    const cgStructSig = [
      memoizedFastOverlaySig(ch.bottomOverlay),
      memoizedFastOverlaySig(ch.topOverlay),
      memoizedFastLShapeSig(ch.lShape),
      memoizedFastGraphicsSig(ch.graphics),
      memoizedFastJsonSig(ch.newsBanner),
      memoizedFastJsonSig(ch.newsCardPlayout),
    ].join('||');
    if (cgStructSig === lastCgSavedSigRef.current) return;
    lastCgSavedSigRef.current = cgStructSig;

    const t = setTimeout(() => {
      const currentCh = syncStateRef.current.channels[0];
      if (currentCh) {
        saveCgBackendState(currentCh).catch(() => {});
      }
    }, 300);
    return () => clearTimeout(t);
  }, [channel.graphics, channel.bottomOverlay, channel.topOverlay, channel.lShape, channel.newsBanner, channel.newsCardPlayout]);

  // Auto-persist state to localStorage & Backend ONLY on structural changes or every 15s checkpoint (WeakMap O(1) at 1Hz for 5000+ clips/cards)
  useEffect(() => {
    const ch = channels[0];
    const now = Date.now();
    const isCheckpointDue = now - lastStateSaveAtRef.current >= 15000;
    const structSig = ch
      ? [
          ch.status,
          ch.currentClipIndex,
          ch.loopCycle,
          memoizedFastPlaylistSig(ch.playlist as any[], ch.currentClipIndex),
          memoizedFastScheduledProgramsSig(ch.scheduledPrograms),
          ch.activeProgramId || '',
          ch.activeProgramClipIndex || 0,
          memoizedFastPlaylistSig(ch.everyNMinAds as any[], 0),
          ch.activeEveryNMinAd?.id || '',
          memoizedFastOverlaySig(ch.bottomOverlay),
          memoizedFastOverlaySig(ch.topOverlay),
          memoizedFastLShapeSig(ch.lShape),
          memoizedFastGraphicsSig(ch.graphics),
          memoizedFastJsonSig(ch.newsBanner),
          memoizedFastJsonSig(ch.newsCardPlayout),
          memoizedFastJsonSig(ch.transmission),
          memoizedFastJsonSig(ch.liveInput),
          everyNMinEnabled ? '1' : '0',
          everyNMinInterval,
          isLicensed ? '1' : '0',
          memoizedFastJsonSig(licenseRecord),
        ].join('||')
      : '';
    const isStructuralChange = structSig !== lastSavedStructSigRef.current;
    if (!isStructuralChange && !isCheckpointDue) {
      return;
    }
    lastSavedStructSigRef.current = structSig;
    lastStateSaveAtRef.current = now;

    if (!hasHydratedFromServerRef.current) return;
    // Debounce localStorage + Vault + Backend persistence off the click frame so rapid Studio button clicks never freeze or stutter 2nd Display
    const t = setTimeout(() => {
      handleSaveChannel();
    }, 350);
    return () => clearTimeout(t);
  }, [channels, everyNMinEnabled, everyNMinInterval, isLicensed, licenseRecord]);

  // Guaranteed flush of latest playlists, folders, and playback state when closing software or shutting down Windows
  useEffect(() => {
    const flushStateOnUnload = () => {
      if (!hasHydratedFromServerRef.current) return;
      try {
        const latest = syncStateRef.current;
        const sanitized = buildSerializableChannels(latest.channels);
        const validLic = evaluateLicenseStatus(licenseRecord).isValidAndActive;
        const payload = compactPlayoutStateEnvelope({
          channels: sanitized,
          everyNMinEnabled,
          everyNMinInterval,
          licenseRecord,
          isLicensed: validLic,
          updatedAtMs: Date.now(),
        });
        const json = JSON.stringify(payload);
        try {
          localStorage.setItem('ashoka_playlist_playout_v15', JSON.stringify(sanitized));
          localStorage.setItem(
            'ashoka_playlist_meta_v15',
            JSON.stringify({
              everyNMinEnabled,
              everyNMinInterval,
              licenseRecord,
              isLicensed: validLic,
            })
          );
        } catch {}
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          navigator.sendBeacon(
            '/api/playout/save',
            new Blob([json], { type: 'application/json' })
          );
        } else {
          fetch('/api/playout/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: json,
            keepalive: true,
          }).catch(() => {});
        }
      } catch {}
    };
    window.addEventListener('beforeunload', flushStateOnUnload);
    window.addEventListener('pagehide', flushStateOnUnload);
    return () => {
      window.removeEventListener('beforeunload', flushStateOnUnload);
      window.removeEventListener('pagehide', flushStateOnUnload);
    };
  }, [everyNMinEnabled, everyNMinInterval, licenseRecord]);

  // Automatically load custom fonts CSS, unlock and start broadcast audio on software launch & interaction
  useEffect(() => {
    ensureCustomFontsStylesheetLoaded(false);
    let didAutoFs = false;
    // Attempt immediate fullscreen on mount (works in desktop/kiosk/app window contexts)
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }

    const startAudioNow = () => {
      broadcastAudio.init();
      masterBroadcastBus.unlockAudio();
      const chNow = channelRef.current;
      const vid = getActiveDeckVideoElement(chNow);
      if (!vid) return;
      const shouldMuteSoft = shouldMuteStudioDeckElement(vid, chNow.transmission.audio);
      vid.volume = Math.max(0.1, Math.min(1, chNow.transmission.audio.masterVolume ?? 0.9));
      vid.muted = shouldMuteSoft;
      if (chNow.status === 'PLAYING') {
        vid
          .play()
          .then(() => {
            if (!shouldMuteSoft) {
              setAudioAutoplayBlocked(false);
            }
          })
          .catch((err: any) => {
            if (err?.name === 'NotAllowedError' && !shouldMuteSoft) {
              setAudioAutoplayBlocked(true);
              vid.muted = true;
              vid.play().catch(() => {});
            }
          });
      }
    };

    // Immediate unmuted audio startup attempt (works instantly in WebView2 / desktop / permitted browsers)
    startAudioNow();
    const retryTimer = window.setTimeout(startAudioNow, 650);

    const unlock = (e?: Event) => {
      hasUserInteractedRef.current = true;
      setAudioAutoplayBlocked(false);
      broadcastAudio.init();
      masterBroadcastBus.unlockAudio();
      try {
        syncChannelBcRef.current?.postMessage({ type: 'UNLOCK_AUDIO' });
      } catch {}
      const targetEl = e?.target as HTMLElement | null;
      const isFileOrInputTrigger = Boolean(
        targetEl?.closest('input, select, textarea, a, [data-no-autofs]')
      );
      if (!didAutoFs && !document.fullscreenElement && !isFileOrInputTrigger) {
        didAutoFs = true;
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
      const chNow = channelRef.current;
      const vid = getActiveDeckVideoElement(chNow);
      if (vid) {
        const shouldMuteSoft = shouldMuteStudioDeckElement(vid, chNow.transmission.audio);
        vid.muted = shouldMuteSoft;
        vid.volume = Math.max(0.1, Math.min(1, chNow.transmission.audio.masterVolume ?? 0.9));
        if (chNow.status === 'PLAYING' && vid.paused) {
          vid.play().catch(() => {});
        }
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('mousedown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('click', unlock, { passive: true });
    return () => {
      window.clearTimeout(retryTimer);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('mousedown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('click', unlock);
    };
  }, [
    channel.transmission.audio.muted,
    channel.transmission.audio.audioOutputTarget,
    channel.transmission.audio.softwareAudioEnabled,
    channel.transmission.audio.display2AudioEnabled,
    channel.transmission.audio.masterVolume,
    channel.status,
    channel.activeEveryNMinAd,
    channel.activeProgramId,
  ]);

  // Deck 1: Sync MAIN PLAYLIST video element (videoElementRef)
  // NEVER unloads when interrupted by Live Input, a Scheduled Program, or Every N Min Ad — pauses in-place at the exact frame for 0ms instant resume!
  useEffect(() => {
    const el = videoElementRef.current;
    if (!el) return;

    const activeAd = channel.activeEveryNMinAd;
    const activeProg = channel.activeProgramId
      ? (channel.scheduledPrograms || []).find((p) => p.id === channel.activeProgramId)
      : undefined;
    const live = channel.liveInput;

    // If a Scheduled Program, Every N Min Ad, active News Card Playout, or Live Input is active,
    // keep the Main Playlist video element paused in-place at its exact decoded frame (DO NOT unload or reset to Frame 1!)
    if (
      activeAd ||
      activeProg ||
      live?.active ||
      (channel.newsCardPlayout?.active && !channel.newsCardPlayout?.pausedAtMs)
    ) {
      if (!el.paused) {
        el.pause();
      }
      el.muted = true;
      return;
    }

    // Clean up Live HLS/MediaStream or prior Main HLS when playing Main Playlist
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (el.srcObject) {
      el.srcObject = null;
    }

    const clip = channel.playlist[channel.currentClipIndex];
    if (!clip || clip.enabled === false) {
      el.pause();
      el.removeAttribute('src');
      delete el.dataset.clipKey;
      delete el.dataset.clipBaseId;
      delete el.dataset.triedVlcStream;
      return;
    }
    const clipUrl = clip?.url || clip?.videoUrl || '';
    const isSwfOrImage =
      swfEngine.isSwfUrl(clipUrl, clip?.fileName || clip?.title) ||
      isImageUrl(clipUrl, clip?.fileName || clip?.title);

    const clipBaseId = `main:${clip?.id || ''}:${channel.currentClipIndex}`;
    const clipCycleKey = `${clipBaseId}:cycle:${channel.loopCycle || 0}`;

    if (!clipUrl || isSwfOrImage) {
      el.pause();
      el.removeAttribute('src');
      delete el.dataset.clipKey;
      delete el.dataset.clipBaseId;
      delete el.dataset.triedVlcStream;
      return;
    }

    const isSameClipInstance = el.dataset.clipBaseId === clipBaseId;
    const isSameCycleKey = el.dataset.clipKey === clipCycleKey;
    const previousLoadedUrl = el.dataset.loadedUrl || '';

    const isAlreadyPlayingHealthy =
      isSameClipInstance &&
      !el.error &&
      el.readyState >= 2 &&
      el.videoWidth > 0 &&
      !el.paused &&
      !el.ended;

    const isTranscodedServerUpgrade =
      isSameClipInstance &&
      previousLoadedUrl !== clipUrl &&
      previousLoadedUrl.startsWith('blob:') &&
      !clipUrl.startsWith('blob:') &&
      (Boolean((clip as any)?.transcoded) || clipUrl.includes('_vlc.mp4'));

    const isVaultHydratedUpgrade =
      isTranscodedServerUpgrade ||
      (!isAlreadyPlayingHealthy &&
        previousLoadedUrl !== clipUrl &&
        (clipUrl.startsWith('blob:') ||
          previousLoadedUrl.startsWith('/api/media/by-name/') ||
          !previousLoadedUrl));

    const needsDecoderFallbackUpgrade =
      isSameClipInstance &&
      clipUrl.startsWith('/uploads/') &&
      !el.src.includes(clipUrl) &&
      (Boolean(el.error) || (el.readyState >= 2 && el.videoWidth === 0));

    el.loop = false;

    if (!isSameCycleKey || isVaultHydratedUpgrade || needsDecoderFallbackUpgrade) {
      const preserveCurrentSec =
        (needsDecoderFallbackUpgrade || (isVaultHydratedUpgrade && isSameClipInstance)) &&
        el.currentTime > 0
          ? el.currentTime
          : null;

      const resumeTarget = resolveDeckResumeTargetSec({
        preserveCurrentSec,
        pendingResumeSeekSec: pendingResumeSeekRef.current,
        channelTimeSec: channel.currentTime,
      });

      if (preserveCurrentSec === null) {
        pendingResumeSeekRef.current = null;
      }

      el.dataset.clipKey = clipCycleKey;
      el.dataset.clipBaseId = clipBaseId;
      el.dataset.loadedUrl = clipUrl;

      const alreadyHasSameValidSrc =
        isSameClipInstance &&
        !isVaultHydratedUpgrade &&
        !needsDecoderFallbackUpgrade &&
        !el.error &&
        el.readyState >= 1 &&
        Boolean(el.src);

      if (alreadyHasSameValidSrc) {
        // If already paused at the exact resume position after a Program or Every N Min Ad,
        // DO NOT reassign el.currentTime (which causes a keyframe seek / 1s stick) — just play immediately!
        if (
          shouldKeepExistingVideoFrameInPlace({
            alreadyHasSameValidSrc,
            currentVideoSec: el.currentTime,
            resumeTargetSec: resumeTarget,
            isVideoEnded: el.ended,
          })
        ) {
          delete el.dataset.isSeekingResume;
          delete el.dataset.targetResumeSec;
          activeSeekOnMetadataRef.current = null;
        } else {
          if (resumeTarget > 0.05) {
            el.dataset.isSeekingResume = 'true';
            el.dataset.targetResumeSec = String(resumeTarget);
          } else {
            delete el.dataset.isSeekingResume;
            delete el.dataset.targetResumeSec;
          }
          el.currentTime = resumeTarget;
          activeSeekOnMetadataRef.current = null;
        }
      } else {
        delete el.dataset.triedVlcStream;
        delete el.dataset.triedVaultFallback;
        delete el.dataset.triedServerFallback;
        delete el.dataset.triedUploadFallback;
        delete el.dataset.recoveringClipKey;
        delete el.dataset.audioOnlyBlack;
        if (resumeTarget > 0.05) {
          el.dataset.isSeekingResume = 'true';
          el.dataset.targetResumeSec = String(resumeTarget);
          activeSeekOnMetadataRef.current = resumeTarget;
        } else {
          delete el.dataset.isSeekingResume;
          delete el.dataset.targetResumeSec;
          activeSeekOnMetadataRef.current = null;
        }
        if (mainHlsRef.current) {
          mainHlsRef.current.destroy();
          mainHlsRef.current = null;
        }
        const eng = channel.transmission?.engineSettings;
        const isBackendManagedMedia =
          clipUrl.startsWith('/uploads/') ||
          clipUrl.startsWith('/api/media/local-file') ||
          clipUrl.startsWith('/api/media/by-name/');
        const shouldUseTranscodeStream =
          isBackendManagedMedia &&
          !clipUrl.includes('/api/media/vlc-stream') &&
          !clipUrl.includes('/api/media/hls-manifest') &&
          (clip.mediaInfo?.playbackStrategy === 'ffmpeg_hls' ||
            clip.mediaInfo?.playbackStrategy === 'ffmpeg_fmp4' ||
            clip.mediaInfo?.playbackStrategy === 'ffmpeg_remux' ||
            clip.mediaInfo?.playbackStrategy === 'vlc_stream' ||
            clip.mediaInfo?.compatibilityStatus === 'converting' ||
            clip.mediaInfo?.compatibilityStatus === 'unsupported' ||
            needsBackendTranscodeFallback(clip.fileName || clip.title || clipUrl));
        const effectiveSrc = shouldUseTranscodeStream
          ? buildTranscodePlayUrl(clipUrl, eng, Boolean(eng?.preferHlsTranscoding))
          : clipUrl;
        el.dataset.loadedUrl = clipUrl;
        setPlaybackSnapshot((prev) =>
          transitionPlaybackState(prev, {
            type: 'LOAD_START',
            clipId: clip.id,
            title: clip.title || clip.fileName || 'Clip',
            url: effectiveSrc,
            decoder: resolveDecoderKindFromUrl(effectiveSrc),
          })
        );

        if (effectiveSrc.includes('/api/media/hls-manifest') && Hls.isSupported()) {
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            backBufferLength: 20,
            maxBufferLength: Math.max(10, eng?.targetBufferSec || 12),
            maxMaxBufferLength: 60,
          });
          mainHlsRef.current = hls;
          hls.loadSource(effectiveSrc);
          hls.attachMedia(el);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (channelRef.current.status === 'PLAYING') {
              el.play().catch(() => {
                el.muted = true;
                el.play().catch(() => {});
              });
            }
          });
          hls.on(Hls.Events.ERROR, (_ev, data) => {
            if (data.fatal) {
              if (mainHlsRef.current === hls) {
                hls.destroy();
                mainHlsRef.current = null;
              }
              const fmp4Fallback = buildTranscodePlayUrl(clipUrl, eng, false);
              el.src = fmp4Fallback;
              el.load();
              el.play().catch(() => {});
            }
          });
        } else {
          el.src = effectiveSrc;
          el.load();
        }
        triggerLegacyBlobUploadIfNeeded(el, clipBaseId, clip, clipUrl);
      }
    }

    const shouldMuteSoft = shouldMuteStudioDeckElement(el, channel.transmission.audio);
    el.volume = Math.max(0.1, Math.min(1, channel.transmission.audio.masterVolume ?? 0.9));
    el.muted = shouldMuteSoft;

    if (channel.status === 'PLAYING') {
      if (el.paused) {
        el.play()
          .then(() => {
            if (!shouldMuteSoft) setAudioAutoplayBlocked(false);
          })
          .catch((err: any) => {
            if (err?.name === 'NotAllowedError' && !shouldMuteSoft) {
              setAudioAutoplayBlocked(true);
            }
            el.muted = true;
            el.play().catch(() => {});
          });
      }
    } else {
      if (!el.paused) {
        el.pause();
      }
    }
  }, [
    channel.playlist,
    channel.currentClipIndex,
    channel.loopCycle,
    channel.status,
    channel.activeProgramId,
    channel.scheduledPrograms,
    channel.activeEveryNMinAd,
    channel.transmission.audio.muted,
    channel.transmission.audio.audioOutputTarget,
    channel.transmission.audio.softwareAudioEnabled,
    channel.transmission.audio.display2AudioEnabled,
    channel.transmission.audio.masterVolume,
    channel.liveInput,
    channel.newsCardPlayout?.active,
    channel.newsCardPlayout?.pausedAtMs,
    liveCameraActive,
  ]);

  // 24/7 Stability: Prune bounded videoGenerator caches & clean up preload/HLS refs on unmount
  useEffect(() => {
    const pruneTimer = window.setInterval(() => {
      videoGenerator.disposeUnusedCaches();
    }, 60000);
    return () => {
      window.clearInterval(pruneTimer);
      [mainHlsRef, progHlsRef, adHlsRef].forEach((refSlot) => {
        if (refSlot.current) {
          try {
            refSlot.current.destroy();
          } catch {}
          refSlot.current = null;
        }
      });
      disposePreloadVideoElement(preloadVideoRef.current);
    };
  }, []);

  // Deck 2: Sync SCHEDULED PROGRAM PLAYLIST video element (programVideoRef)
  // Pauses in-place when interrupted by an Every N Min Ad so it resumes in 0ms without showing Frame 1!
  useEffect(() => {
    const el = programVideoRef.current;
    if (!el) return;

    const activeAd = channel.activeEveryNMinAd;
    const activeProg = channel.activeProgramId
      ? (channel.scheduledPrograms || []).find((p) => p.id === channel.activeProgramId)
      : undefined;

    if (!activeProg || activeProg.enabled === false) {
      if (progHlsRef.current) {
        try {
          progHlsRef.current.destroy();
        } catch {}
        progHlsRef.current = null;
      }
      el.pause();
      if (el.getAttribute('src')) {
        el.removeAttribute('src');
      }
      delete el.dataset.clipKey;
      delete el.dataset.clipBaseId;
      delete el.dataset.loadedUrl;
      delete el.dataset.isSeekingResume;
      delete el.dataset.targetResumeSec;
      return;
    }

    // If an Every N Min Ad, Live Input, or active News Card Playout interrupts the Program Playlist, pause programVideoRef in-place at its exact frame!
    if (
      activeAd ||
      channel.liveInput?.active ||
      (channel.newsCardPlayout?.active && !channel.newsCardPlayout?.pausedAtMs)
    ) {
      if (!el.paused) {
        el.pause();
      }
      el.muted = true;
      return;
    }

    const pIdx = channel.activeProgramClipIndex || 0;
    const clip = activeProg.playlist[pIdx];
    if (!clip || clip.enabled === false) {
      el.pause();
      el.removeAttribute('src');
      delete el.dataset.clipKey;
      delete el.dataset.clipBaseId;
      return;
    }
    const clipUrl = clip?.url || clip?.videoUrl || '';
    const isSwfOrImage =
      swfEngine.isSwfUrl(clipUrl, clip?.fileName || clip?.title) ||
      isImageUrl(clipUrl, clip?.fileName || clip?.title);

    const clipBaseId = `prog:${activeProg.id}:${pIdx}`;
    const clipCycleKey = `${clipBaseId}:cycle:${channel.loopCycle || 0}`;

    if (!clipUrl || isSwfOrImage) {
      el.pause();
      el.removeAttribute('src');
      delete el.dataset.clipKey;
      delete el.dataset.clipBaseId;
      return;
    }

    const isSameClipInstance = el.dataset.clipBaseId === clipBaseId;
    const isSameCycleKey = el.dataset.clipKey === clipCycleKey;
    const previousLoadedUrl = el.dataset.loadedUrl || '';
    const isAlreadyPlayingHealthy =
      isSameClipInstance &&
      !el.error &&
      el.readyState >= 2 &&
      el.videoWidth > 0 &&
      !el.paused &&
      !el.ended;
    const isTranscodedServerUpgrade =
      isSameClipInstance &&
      previousLoadedUrl !== clipUrl &&
      previousLoadedUrl.startsWith('blob:') &&
      !clipUrl.startsWith('blob:') &&
      (Boolean((clip as any)?.transcoded) || clipUrl.includes('_vlc.mp4'));
    const isVaultHydratedUpgrade =
      isTranscodedServerUpgrade ||
      (!isAlreadyPlayingHealthy &&
        previousLoadedUrl !== clipUrl &&
        (clipUrl.startsWith('blob:') ||
          previousLoadedUrl.startsWith('/api/media/by-name/') ||
          !previousLoadedUrl));

    el.loop = false;

    if (!isSameCycleKey || isVaultHydratedUpgrade) {
      const preserveCurrentSec =
        isVaultHydratedUpgrade && isSameClipInstance && el.currentTime > 0 ? el.currentTime : null;
      const resumeTarget = resolveDeckResumeTargetSec({
        preserveCurrentSec,
        pendingResumeSeekSec: pendingProgResumeSeekRef.current,
        channelTimeSec: channel.activeProgramTime,
      });
      if (preserveCurrentSec === null) {
        pendingProgResumeSeekRef.current = null;
      }

      el.dataset.clipKey = clipCycleKey;
      el.dataset.clipBaseId = clipBaseId;
      el.dataset.loadedUrl = clipUrl;

      const alreadyHasSameValidSrc =
        isSameClipInstance &&
        !isVaultHydratedUpgrade &&
        !el.error &&
        el.readyState >= 1 &&
        Boolean(el.src);

      if (alreadyHasSameValidSrc) {
        if (
          shouldKeepExistingVideoFrameInPlace({
            alreadyHasSameValidSrc,
            currentVideoSec: el.currentTime,
            resumeTargetSec: resumeTarget,
            isVideoEnded: el.ended,
          })
        ) {
          delete el.dataset.isSeekingResume;
          delete el.dataset.targetResumeSec;
          activeProgSeekOnMetadataRef.current = null;
        } else {
          if (resumeTarget > 0.05) {
            el.dataset.isSeekingResume = 'true';
            el.dataset.targetResumeSec = String(resumeTarget);
          } else {
            delete el.dataset.isSeekingResume;
            delete el.dataset.targetResumeSec;
          }
          el.currentTime = resumeTarget;
          activeProgSeekOnMetadataRef.current = null;
        }
      } else {
        delete el.dataset.triedVlcStream;
        delete el.dataset.triedVaultFallback;
        delete el.dataset.triedServerFallback;
        delete el.dataset.triedUploadFallback;
        delete el.dataset.recoveringClipKey;
        delete el.dataset.audioOnlyBlack;
        if (resumeTarget > 0.05) {
          el.dataset.isSeekingResume = 'true';
          el.dataset.targetResumeSec = String(resumeTarget);
          activeProgSeekOnMetadataRef.current = resumeTarget;
        } else {
          delete el.dataset.isSeekingResume;
          delete el.dataset.targetResumeSec;
          activeProgSeekOnMetadataRef.current = null;
        }
        if (progHlsRef.current) {
          try {
            progHlsRef.current.destroy();
          } catch {}
          progHlsRef.current = null;
        }
        const eng = channel.transmission?.engineSettings;
        const isBackendManagedMedia =
          clipUrl.startsWith('/uploads/') ||
          clipUrl.startsWith('/api/media/local-file') ||
          clipUrl.startsWith('/api/media/by-name/');
        const shouldUseTranscodeStream =
          isBackendManagedMedia &&
          !clipUrl.includes('/api/media/vlc-stream') &&
          !clipUrl.includes('/api/media/hls-manifest') &&
          (clip.mediaInfo?.playbackStrategy === 'ffmpeg_hls' ||
            clip.mediaInfo?.playbackStrategy === 'ffmpeg_fmp4' ||
            clip.mediaInfo?.playbackStrategy === 'ffmpeg_remux' ||
            clip.mediaInfo?.playbackStrategy === 'vlc_stream' ||
            clip.mediaInfo?.compatibilityStatus === 'converting' ||
            clip.mediaInfo?.compatibilityStatus === 'unsupported' ||
            needsBackendTranscodeFallback(clip.fileName || clip.title || clipUrl));
        const effectiveSrc = shouldUseTranscodeStream
          ? buildTranscodePlayUrl(clipUrl, eng, Boolean(eng?.preferHlsTranscoding))
          : clipUrl;
        if (effectiveSrc.includes('/api/media/hls-manifest') && Hls.isSupported()) {
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            backBufferLength: 20,
            maxBufferLength: Math.max(10, eng?.targetBufferSec || 12),
            maxMaxBufferLength: 60,
          });
          progHlsRef.current = hls;
          hls.loadSource(effectiveSrc);
          hls.attachMedia(el);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (channelRef.current.status === 'PLAYING') {
              el.play().catch(() => {
                el.muted = true;
                el.play().catch(() => {});
              });
            }
          });
          hls.on(Hls.Events.ERROR, (_ev, data) => {
            if (data.fatal) {
              if (progHlsRef.current === hls) {
                try {
                  hls.destroy();
                } catch {}
                progHlsRef.current = null;
              }
              el.src = buildTranscodePlayUrl(clipUrl, eng, false);
              el.load();
              el.play().catch(() => {});
            }
          });
        } else {
          el.src = effectiveSrc;
          el.load();
        }
        triggerLegacyBlobUploadIfNeeded(el, clipBaseId, clip, clipUrl);
      }
    }

    el.volume = Math.max(0.1, Math.min(1, channel.transmission.audio.masterVolume ?? 0.9));
    el.muted = shouldMuteStudioDeckElement(el, channel.transmission.audio);

    if (channel.status === 'PLAYING') {
      if (el.paused) {
        el.play().catch(() => {
          el.muted = true;
          el.play().catch(() => {});
        });
      }
    } else if (!el.paused) {
      el.pause();
    }
  }, [
    channel.activeProgramId,
    channel.activeProgramClipIndex,
    channel.scheduledPrograms,
    channel.activeEveryNMinAd,
    channel.liveInput?.active,
    channel.newsCardPlayout?.active,
    channel.newsCardPlayout?.pausedAtMs,
    channel.loopCycle,
    channel.status,
    channel.transmission.audio.muted,
    channel.transmission.audio.audioOutputTarget,
    channel.transmission.audio.softwareAudioEnabled,
    channel.transmission.audio.display2AudioEnabled,
    channel.transmission.audio.masterVolume,
  ]);

  // Deck 3: Sync EVERY N MIN COMMERCIAL AD video element (adVideoRef)
  useEffect(() => {
    const el = adVideoRef.current;
    if (!el) return;

    const activeAd = channel.activeEveryNMinAd;
    if (!activeAd || activeAd.enabled === false) {
      if (adHlsRef.current) {
        try {
          adHlsRef.current.destroy();
        } catch {}
        adHlsRef.current = null;
      }
      el.pause();
      if (el.getAttribute('src')) {
        el.removeAttribute('src');
      }
      delete el.dataset.clipKey;
      delete el.dataset.clipBaseId;
      delete el.dataset.loadedUrl;
      return;
    }

    const clipUrl = activeAd.url || activeAd.videoUrl || '';
    const isSwfOrImage =
      swfEngine.isSwfUrl(clipUrl, activeAd.fileName || activeAd.title) ||
      isImageUrl(clipUrl, activeAd.fileName || activeAd.title);
    const clipBaseId = `ad:${activeAd.id}`;
    const clipCycleKey = `${clipBaseId}:cycle:${channel.loopCycle || 0}`;

    if (!clipUrl || isSwfOrImage) {
      el.pause();
      el.removeAttribute('src');
      delete el.dataset.clipKey;
      delete el.dataset.clipBaseId;
      return;
    }

    const isSameClipInstance = el.dataset.clipBaseId === clipBaseId;
    const isSameCycleKey = el.dataset.clipKey === clipCycleKey;
    const previousLoadedUrl = el.dataset.loadedUrl || '';
    const isAlreadyPlayingHealthy =
      isSameClipInstance &&
      !el.error &&
      el.readyState >= 2 &&
      el.videoWidth > 0 &&
      !el.paused &&
      !el.ended;
    const isTranscodedServerUpgrade =
      isSameClipInstance &&
      previousLoadedUrl !== clipUrl &&
      previousLoadedUrl.startsWith('blob:') &&
      !clipUrl.startsWith('blob:') &&
      (Boolean((activeAd as any)?.transcoded) || clipUrl.includes('_vlc.mp4'));
    const isVaultHydratedUpgrade =
      isTranscodedServerUpgrade ||
      (!isAlreadyPlayingHealthy &&
        previousLoadedUrl !== clipUrl &&
        (clipUrl.startsWith('blob:') ||
          previousLoadedUrl.startsWith('/api/media/by-name/') ||
          !previousLoadedUrl));

    el.loop = false;

    if (!isSameCycleKey || isVaultHydratedUpgrade) {
      const preserveSec =
        isVaultHydratedUpgrade && isSameClipInstance && el.currentTime > 0.1 ? el.currentTime : 0;
      el.dataset.clipKey = clipCycleKey;
      el.dataset.clipBaseId = clipBaseId;
      el.dataset.loadedUrl = clipUrl;
      delete el.dataset.triedVlcStream;
      delete el.dataset.triedVaultFallback;
      delete el.dataset.triedServerFallback;
      delete el.dataset.triedUploadFallback;
      delete el.dataset.recoveringClipKey;
      delete el.dataset.audioOnlyBlack;
      if (preserveSec > 0.1) {
        el.dataset.targetResumeSec = String(preserveSec);
      } else {
        delete el.dataset.targetResumeSec;
      }
      if (adHlsRef.current) {
        try {
          adHlsRef.current.destroy();
        } catch {}
        adHlsRef.current = null;
      }
      const eng = channel.transmission?.engineSettings;
      const isBackendManagedMedia =
        clipUrl.startsWith('/uploads/') ||
        clipUrl.startsWith('/api/media/local-file') ||
        clipUrl.startsWith('/api/media/by-name/');
      const shouldUseTranscodeStream =
        isBackendManagedMedia &&
        !clipUrl.includes('/api/media/vlc-stream') &&
        !clipUrl.includes('/api/media/hls-manifest') &&
        (activeAd.mediaInfo?.playbackStrategy === 'ffmpeg_hls' ||
          activeAd.mediaInfo?.playbackStrategy === 'ffmpeg_fmp4' ||
          activeAd.mediaInfo?.playbackStrategy === 'ffmpeg_remux' ||
          activeAd.mediaInfo?.playbackStrategy === 'vlc_stream' ||
          activeAd.mediaInfo?.compatibilityStatus === 'converting' ||
          activeAd.mediaInfo?.compatibilityStatus === 'unsupported' ||
          needsBackendTranscodeFallback(activeAd.fileName || activeAd.title || clipUrl));
      const effectiveSrc = shouldUseTranscodeStream
        ? buildTranscodePlayUrl(clipUrl, eng, Boolean(eng?.preferHlsTranscoding))
        : clipUrl;
      if (effectiveSrc.includes('/api/media/hls-manifest') && Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          backBufferLength: 20,
          maxBufferLength: Math.max(10, eng?.targetBufferSec || 12),
          maxMaxBufferLength: 60,
        });
        adHlsRef.current = hls;
        hls.loadSource(effectiveSrc);
        hls.attachMedia(el);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (channelRef.current.status === 'PLAYING') {
            el.play().catch(() => {
              el.muted = true;
              el.play().catch(() => {});
            });
          }
        });
        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (data.fatal) {
            if (adHlsRef.current === hls) {
              try {
                hls.destroy();
              } catch {}
              adHlsRef.current = null;
            }
            el.src = buildTranscodePlayUrl(clipUrl, eng, false);
            el.load();
            el.play().catch(() => {});
          }
        });
      } else {
        el.src = effectiveSrc;
        el.load();
      }
      triggerLegacyBlobUploadIfNeeded(el, clipBaseId, activeAd, clipUrl);
    }

    el.volume = Math.max(0.1, Math.min(1, channel.transmission.audio.masterVolume ?? 0.9));
    el.muted = shouldMuteStudioDeckElement(el, channel.transmission.audio);

    if (channel.status === 'PLAYING') {
      if (el.paused) {
        el.play().catch(() => {
          el.muted = true;
          el.play().catch(() => {});
        });
      }
    } else if (!el.paused) {
      el.pause();
    }
  }, [
    channel.activeEveryNMinAd,
    channel.loopCycle,
    channel.status,
    channel.transmission.audio.muted,
    channel.transmission.audio.audioOutputTarget,
    channel.transmission.audio.softwareAudioEnabled,
    channel.transmission.audio.display2AudioEnabled,
    channel.transmission.audio.masterVolume,
  ]);

  // Deck 4: Sync LIVE INPUT video element (liveVideoRef)
  // Plays USB Camera/HDMI Capture Card, CG Scene Studio, or M3U8/HLS Stream while Main and Program Playlists stay cleanly paused
  useEffect(() => {
    const el = liveVideoRef.current;
    if (!el) return;

    const live = channel.liveInput;
    const activeNewsCardNow =
      channel.newsCardPlayout?.active && !channel.activeEveryNMinAd && !channel.activeProgramId
        ? getActiveNewsCard(channel.newsCardPlayout).card
        : null;
    const needsNewsCardCamera = Boolean(
      activeNewsCardNow &&
        (resolveActiveNewsCardMedia(activeNewsCardNow).kind === 'camera' ||
          activeNewsCardNow.cameraEnabled ||
          activeNewsCardNow.template === 'video_camera_split_black' ||
          activeNewsCardNow.template === 'camera_video_flash_black' ||
          (activeNewsCardNow.template === 'custom_cg' &&
            activeNewsCardNow.customCgTemplate?.layers?.some(
              (l) => l.visible !== false && l.type === 'camera'
            )))
    );
    const needsNewsCardChroma = Boolean(
      needsNewsCardCamera &&
        (activeNewsCardNow?.cameraUseChromaScene ||
          (activeNewsCardNow?.template === 'custom_cg' &&
            activeNewsCardNow.customCgTemplate?.layers?.some(
              (l) => l.visible !== false && l.type === 'camera' && l.useChromaScene
            )))
    );

    if ((!live?.active || live.sourceType === 'youtube') && !needsNewsCardCamera) {
      if (el.srcObject) {
        el.srcObject = null;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      el.pause();
      el.removeAttribute('src');
      delete el.dataset.clipKey;
      delete el.dataset.triedProxyFallback;
      return;
    }

    // If Every N Min Ad or Scheduled Program is interrupting Live Input, mute & pause liveVideoRef cleanly while keeping stream/HLS alive!
    if (channel.activeEveryNMinAd || channel.activeProgramId) {
      el.muted = true;
      if (!el.paused) {
        el.pause();
      }
      return;
    }

    // Live OBS-style Multi-Layer Chroma Key & CG Scene Studio (either full Live Input OR News Card Chroma option)
    if (needsNewsCardChroma || (!needsNewsCardCamera && live?.sourceType === 'scene')) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      const fallbackDev = activeNewsCardNow?.cameraDeviceId || live?.cameraDeviceId;
      if (
        cameraStreamIsHardwareRef.current &&
        cameraStreamRef.current &&
        cameraStreamRef.current.getVideoTracks().some((t) => t.readyState === 'live')
      ) {
        liveSceneCompositor.provideExternalCameraStream(
          cameraStreamRef.current,
          cameraStreamDeviceIdRef.current
        );
      }
      liveSceneCompositor.setConfig(
        live?.sceneConfig || createDefaultLiveSceneConfig(fallbackDev)
      );
      const sceneStream = liveSceneCompositor.getStream();
      if (sceneStream) {
        cameraStreamRef.current = sceneStream;
        if (el.srcObject !== sceneStream) {
          el.pause();
          el.removeAttribute('src');
          el.srcObject = sceneStream;
        }
        masterBroadcastBus.updateSnapshot({
          channel,
          activeVideoElement: getActiveDeckVideoElement(channel),
          mainVideoElement: videoElementRef.current,
          programVideoElement: programVideoRef.current,
          adVideoElement: adVideoRef.current,
          liveVideoElement: liveVideoRef.current,
          overlayVideoElement: overlayVideoRef.current,
          topOverlayVideoElement: topOverlayVideoRef.current,
          lShapeVideoElement: lShapeVideoRef.current,
          newsCardVideoElement: newsCardVideoRef.current,
          newsCardBgmElement: newsCardBgmAudioRef.current,
          cameraStream: sceneStream,
        });
      }
      el.muted =
        (needsNewsCardCamera ? Boolean(activeNewsCardNow?.videoMuted) : Boolean(live?.muted)) ||
        shouldMuteStudioDeckElement(el, channel.transmission.audio);
      el.volume = Math.max(0, Math.min(1, ((needsNewsCardCamera ? activeNewsCardNow?.videoVolume : live?.volume) ?? 100) / 100));
      el.play().catch(() => {
        el.muted = true;
        el.play().catch(() => {});
      });
      return;
    }

    // Live USB Camera / HDMI Capture Card (either full Live Input OR embedded inside News Card Playout)
    if (needsNewsCardCamera || live?.sourceType === 'camera') {
      let cancelled = false;
      const requestedDeviceId =
        (needsNewsCardCamera ? activeNewsCardNow?.cameraDeviceId : undefined) ||
        live?.cameraDeviceId ||
        undefined;
      const isCamMuted = needsNewsCardCamera
        ? Boolean(activeNewsCardNow?.videoMuted)
        : Boolean(live?.muted);
      const camVol = needsNewsCardCamera
        ? Math.max(0, Math.min(1, channel.transmission.audio.masterVolume ?? 0.9))
        : Math.max(0, Math.min(1, (live?.volume ?? 100) / 100));
      const hasLiveCamTrack = Boolean(
        cameraStreamRef.current &&
          cameraStreamRef.current.getVideoTracks().some((t) => t.readyState === 'live')
      );
      const isMatchingHardware =
        hasLiveCamTrack &&
        cameraStreamIsHardwareRef.current &&
        (cameraStreamDeviceIdRef.current || '') === (requestedDeviceId || '');

      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      delete el.dataset.clipKey;

      if (isMatchingHardware && cameraStreamRef.current) {
        if (el.srcObject !== cameraStreamRef.current) {
          el.pause();
          el.removeAttribute('src');
          el.srcObject = cameraStreamRef.current;
        }
        el.muted = isCamMuted || shouldMuteStudioDeckElement(el, channel.transmission.audio);
        el.volume = camVol;
        el.play().catch(() => {
          el.muted = true;
          el.play().catch(() => {});
        });
        return;
      }

      const acquireHardwareCamera = async () => {
        let hwStream: MediaStream | null = null;
        if (navigator.mediaDevices?.getUserMedia) {
          const broadcastAudioConstraints: MediaTrackConstraints = {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: { ideal: 2 },
            sampleRate: { ideal: 48000 },
          };
          const attempts: MediaStreamConstraints[] = requestedDeviceId
            ? [
                {
                  video: {
                    deviceId: { ideal: requestedDeviceId },
                    width: { ideal: 1280, max: 1920 },
                    height: { ideal: 720, max: 1080 },
                    frameRate: { ideal: 30, max: 30 },
                  },
                  audio: broadcastAudioConstraints,
                },
                {
                  video: { deviceId: { ideal: requestedDeviceId }, frameRate: { ideal: 30 } },
                  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
                },
                {
                  video: { deviceId: { ideal: requestedDeviceId } },
                  audio: true,
                },
                {
                  video: { deviceId: { ideal: requestedDeviceId } },
                  audio: false,
                },
                { video: true, audio: false },
              ]
            : [
                {
                  video: {
                    width: { ideal: 1280, max: 1920 },
                    height: { ideal: 720, max: 1080 },
                    frameRate: { ideal: 30, max: 30 },
                  },
                  audio: broadcastAudioConstraints,
                },
                {
                  video: { frameRate: { ideal: 30 } },
                  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
                },
                { video: true, audio: true },
                { video: true, audio: false },
              ];
          for (const constraints of attempts) {
            if (cancelled) break;
            try {
              hwStream = await navigator.mediaDevices.getUserMedia(constraints);
              if (hwStream && hwStream.getVideoTracks().length > 0) break;
            } catch {}
          }
        }

        if (cancelled) {
          hwStream?.getTracks().forEach((t) => t.stop());
          return;
        }

        const isHw = Boolean(hwStream);
        const finalStream =
          hwStream || createLiveBroadcastCaptureStream('camera', requestedDeviceId);
        if (isHw) {
          stopFallbackCaptureStream();
        }
        if (cameraStreamRef.current && cameraStreamRef.current !== finalStream) {
          cameraStreamRef.current.getTracks().forEach((t) => t.stop());
        }
        cameraStreamRef.current = finalStream;
        cameraStreamDeviceIdRef.current = requestedDeviceId;
        cameraStreamIsHardwareRef.current = isHw;
        setActiveCameraStream(finalStream);
        setLiveCameraActive(true);
        attachLiveStreamToVideoElement(finalStream);
      };

      void acquireHardwareCamera();
      const handleDeviceChange = () => {
        if (cancelled) return;
        if (!cameraStreamIsHardwareRef.current) {
          void acquireHardwareCamera();
        }
      };
      navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);
      return () => {
        cancelled = true;
        navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
      };
    }

    // Live M3U8 / HLS / RTMP / RTSP / Direct HTTP Stream
    if (
      live &&
      (live.sourceType === 'm3u8' || live.sourceType === 'stream' || live.sourceType === 'rtmp')
    ) {
      if (el.srcObject) el.srcObject = null;
      const resolvedLive = buildLiveStreamPlayUrl(live.streamUrl, live.sourceType);
      const rawStreamUrl = resolvedLive.url;
      if (!rawStreamUrl) return;
      const streamKey = `live_stream:${rawStreamUrl}`;
      const isLowRes =
        resolveEffectivePerformanceMode(channel.transmission?.engineSettings?.performanceMode) ===
        'low_resource';

      if (el.dataset.clipKey !== streamKey) {
        el.dataset.clipKey = streamKey;
        delete el.dataset.triedProxyFallback;
        if (hlsRef.current) {
          try {
            hlsRef.current.destroy();
          } catch {}
          hlsRef.current = null;
        }

        if (resolvedLive.isHls && Hls.isSupported()) {
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            backBufferLength: isLowRes ? 8 : 15,
            maxBufferLength: isLowRes ? 12 : 20,
            maxMaxBufferLength: isLowRes ? 22 : 35,
            maxBufferSize: isLowRes ? 25 * 1000 * 1000 : 50 * 1000 * 1000,
            fragLoadingMaxRetry: 6,
            manifestLoadingMaxRetry: 6,
            levelLoadingMaxRetry: 6,
          });
          hlsRef.current = hls;
          let retriedProxy = rawStreamUrl.startsWith('/api/live/m3u8-proxy');
          let mediaRecoveries = 0;
          let networkRecoveries = 0;
          hls.loadSource(rawStreamUrl);
          hls.attachMedia(el);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            mediaRecoveries = 0;
            networkRecoveries = 0;
            el.play().catch(() => {
              el.muted = true;
              el.play().catch(() => {});
            });
          });
          hls.on(Hls.Events.ERROR, (_ev, data) => {
            if (!data?.fatal) return;
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 4) {
              mediaRecoveries += 1;
              try {
                hls.recoverMediaError();
              } catch {}
              return;
            }
            if (
              !retriedProxy &&
              (rawStreamUrl.startsWith('http://') || rawStreamUrl.startsWith('https://'))
            ) {
              retriedProxy = true;
              const proxiedUrl = `/api/live/m3u8-proxy?url=${encodeURIComponent(rawStreamUrl)}`;
              hls.loadSource(proxiedUrl);
              hls.startLoad();
              return;
            }
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRecoveries < 6) {
              networkRecoveries += 1;
              window.setTimeout(() => {
                if (hlsRef.current === hls) {
                  try {
                    hls.startLoad();
                  } catch {}
                }
              }, Math.min(4000, 800 * networkRecoveries));
            }
          });
        } else {
          el.src = rawStreamUrl;
          el.load();
          el.play().catch(() => {
            el.muted = true;
            el.play().catch(() => {});
          });
        }
      }

      if (live.muted) {
        el.muted = true;
      } else {
        restoreDeckAudio(el, channel);
      }
      if (typeof live.volume === 'number') {
        el.volume = Math.max(0, Math.min(1, live.volume / 100));
      }
      if (channel.status === 'PLAYING' && el.paused) {
        el.play().catch(() => {});
      }
      return;
    }
  }, [
    channel.liveInput,
    channel.newsCardPlayout?.active,
    channel.newsCardPlayout?.activeCardId,
    channel.newsCardPlayout?.cards,
    channel.activeEveryNMinAd,
    channel.activeProgramId,
    channel.status,
    channel.transmission.audio.muted,
    channel.transmission.audio.audioOutputTarget,
    channel.transmission.audio.softwareAudioEnabled,
    channel.transmission.audio.display2AudioEnabled,
    channel.transmission.audio.masterVolume,
    liveCameraActive,
  ]);

  // Deck 5A: Sync NEWS CARD PLAYOUT Video Element (newsCardVideoRef) & BGM Audio Deck (newsCardBgmAudioRef)
  useEffect(() => {
    const vid = newsCardVideoRef.current;
    const bgm = newsCardBgmAudioRef.current;
    const ncp = channel.newsCardPlayout;
    const interrupted = Boolean(channel.activeEveryNMinAd || channel.activeProgramId);
    const isNewsOnAir = Boolean(ncp?.active) && channel.status === 'PLAYING' && !interrupted;
    const activeCard = isNewsOnAir ? getActiveNewsCard(ncp).card : null;
    const resolvedMedia = resolveActiveNewsCardMedia(activeCard);

    const isPausedByInterruption = Boolean(ncp?.active) && channel.status === 'PLAYING' && interrupted;

    // 1. Sync News Card embedded/full video deck (supports single video, per-card mediaPlaylist, AND live HLS/M3U8)
    if (vid) {
      const videoUrl =
        resolvedMedia.kind === 'video' || resolvedMedia.kind === 'hls'
          ? String(resolvedMedia.url || resolvedMedia.serverUrl || '').trim()
          : '';
      const isHlsSource = resolvedMedia.kind === 'hls' || videoUrl.toLowerCase().includes('.m3u8');
      if (isPausedByInterruption) {
        // Hold paused frame & timestamp in-place while Scheduled Program or Every N Min Ad plays!
        if (!vid.paused) vid.pause();
        vid.muted = true;
      } else if (!isNewsOnAir || !activeCard || !videoUrl) {
        videoGenerator.pauseIdleCgVideos();
        if (newsCardHlsRef.current) {
          try {
            newsCardHlsRef.current.destroy();
          } catch {}
          newsCardHlsRef.current = null;
        }
        if (!vid.paused) vid.pause();
        if (vid.getAttribute('src')) {
          vid.removeAttribute('src');
          vid.load();
        }
        delete vid.dataset.clipKey;
        delete vid.dataset.logicalClip;
        delete vid.dataset.triedVlcStream;
      } else {
        const isLowResNews =
          resolveEffectivePerformanceMode(channel.transmission?.engineSettings?.performanceMode) ===
          'low_resource';
        const liveResolved = buildLiveStreamPlayUrl(videoUrl, isHlsSource ? 'm3u8' : undefined);
        const eng = channel.transmission?.engineSettings;
        const isBackendManagedNewsMedia =
          videoUrl.startsWith('/uploads/') ||
          videoUrl.startsWith('/api/media/local-file') ||
          videoUrl.startsWith('/api/media/by-name/');
        const shouldUseNewsTranscode =
          isBackendManagedNewsMedia &&
          !videoUrl.includes('/api/media/vlc-stream') &&
          !videoUrl.includes('/api/media/hls-manifest') &&
          needsBackendTranscodeFallback(
            resolvedMedia.fileName || activeCard.videoFileName || activeCard.headlineText || videoUrl
          );
        const playUrl = liveResolved.isRtmpPull
          ? liveResolved.url
          : liveResolved.isHls
            ? liveResolved.url
            : shouldUseNewsTranscode
              ? buildTranscodePlayUrl(videoUrl, eng, Boolean(eng?.preferHlsTranscoding))
              : videoUrl;
        const effectiveIsHls =
          liveResolved.isHls || playUrl.includes('/api/media/hls-manifest');
        const clipKey = `${activeCard.id}:${resolvedMedia.clipIndex}:${resolvedMedia.kind}:${playUrl}`;
        const baseNameKey = String(
          resolvedMedia.fileName || activeCard.videoFileName || videoUrl
        )
          .trim()
          .toLowerCase();
        const logicalClipKey = `${activeCard.id}:${resolvedMedia.clipIndex}:${resolvedMedia.kind}:${baseNameKey}`;
        const alreadyPlayingSameLogicalClip =
          vid.dataset.logicalClip === logicalClipKey &&
          vid.readyState >= 2 &&
          vid.videoWidth > 0 &&
          !vid.error &&
          Boolean(vid.getAttribute('src'));
        if (vid.dataset.clipKey !== clipKey && !alreadyPlayingSameLogicalClip) {
          vid.dataset.clipKey = clipKey;
          vid.dataset.logicalClip = logicalClipKey;
          delete vid.dataset.triedVlcStream;
          if (newsCardHlsRef.current) {
            try {
              newsCardHlsRef.current.destroy();
            } catch {}
            newsCardHlsRef.current = null;
          }
          if (effectiveIsHls && Hls.isSupported()) {
            const attachHls = (targetUrl: string, alreadyProxied: boolean) => {
              const hls = new Hls({
                enableWorker: true,
                lowLatencyMode: false,
                backBufferLength: isLowResNews ? 8 : 15,
                maxBufferLength: isLowResNews ? 12 : 20,
                maxMaxBufferLength: isLowResNews ? 22 : 35,
                maxBufferSize: isLowResNews ? 25 * 1000 * 1000 : 50 * 1000 * 1000,
              });
              newsCardHlsRef.current = hls;
              let mediaRecoveries = 0;
              hls.on(Hls.Events.ERROR, (_ev, data) => {
                if (data?.fatal) {
                  if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 4) {
                    mediaRecoveries += 1;
                    try {
                      hls.recoverMediaError();
                    } catch {}
                  } else if (
                    !alreadyProxied &&
                    (targetUrl.startsWith('http://') || targetUrl.startsWith('https://'))
                  ) {
                    try {
                      hls.destroy();
                    } catch {}
                    if (newsCardHlsRef.current === hls) newsCardHlsRef.current = null;
                    attachHls(`/api/live/m3u8-proxy?url=${encodeURIComponent(targetUrl)}`, true);
                  } else if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                    window.setTimeout(() => {
                      if (newsCardHlsRef.current === hls) {
                        try {
                          hls.startLoad();
                        } catch {}
                      }
                    }, 1200);
                  }
                }
              });
              hls.loadSource(targetUrl);
              hls.attachMedia(vid);
              hls.on(Hls.Events.MANIFEST_PARSED, () => {
                vid.play().catch(() => {
                  vid.muted = true;
                  vid.play().catch(() => {});
                });
              });
            };
            attachHls(playUrl, playUrl.startsWith('/api/live/m3u8-proxy'));
          } else {
            vid.src = playUrl;
            vid.load();
          }
        }
        const shouldMuteVid =
          Boolean(activeCard.videoMuted) ||
          shouldMuteStudioDeckElement(vid, channel.transmission.audio);
        const cardVolRaw = Number(activeCard.videoVolume ?? 100);
        const cardVolNorm = Math.max(0, Math.min(1, cardVolRaw > 1 ? cardVolRaw / 100 : cardVolRaw));
        const masterVol = Math.max(0.1, Math.min(1, channel.transmission.audio.masterVolume ?? 0.9));
        vid.volume = Math.max(0.05, Math.min(1, masterVol * cardVolNorm));
        vid.muted = shouldMuteVid;
        // Loop seamlessly in-place when Fixed Duration mode is active with a single video clip
        vid.loop =
          !effectiveIsHls &&
          !liveResolved.isRtmpPull &&
          activeCard.autoVideoDuration === false &&
          resolvedMedia.clipCount <= 1;
        if (vid.paused && !effectiveIsHls) {
          vid.play().catch(() => {
            vid.muted = true;
            vid.play().catch(() => {});
          });
        }
      }
    }

    // 2. Sync News Card Background Music (BGM) Audio Deck
    if (bgm) {
      const bgmEnabled = Boolean(activeCard?.bgmEnabled);
      const rawBgmUrl = bgmEnabled
        ? String(activeCard?.bgmUrl || ncp?.defaultBgmUrl || '').trim()
        : '';
      if (isPausedByInterruption) {
        // Pause BGM cleanly during Scheduled Program / Every N Min Ad and resume seamlessly afterwards
        if (!bgm.paused) bgm.pause();
        bgm.muted = true;
      } else if (!isNewsOnAir || !activeCard || !rawBgmUrl) {
        if (!bgm.paused) bgm.pause();
        if (bgm.getAttribute('src')) {
          bgm.removeAttribute('src');
          bgm.load();
        }
        delete bgm.dataset.bgmUrl;
      } else {
        if (bgm.dataset.bgmUrl !== rawBgmUrl) {
          bgm.dataset.bgmUrl = rawBgmUrl;
          bgm.src = rawBgmUrl;
          bgm.load();
        }
        const masterVol = Math.max(0, Math.min(1, channel.transmission.audio.masterVolume ?? 0.9));
        const rawCardBgmVol = Number(activeCard.bgmVolume ?? ncp?.defaultBgmVolume ?? 80);
        const cardBgmVol = Math.max(
          0,
          Math.min(1, rawCardBgmVol > 1 ? rawCardBgmVol / 100 : rawCardBgmVol)
        );
        bgm.loop = true;
        bgm.volume = Math.max(0, Math.min(1, masterVol * cardBgmVol));
        bgm.muted = shouldMuteStudioDeckElement(bgm, channel.transmission.audio);
        if (bgm.paused) {
          bgm.play().catch(() => {});
        }
      }
    }
  }, [
    channel.id,
    channel.status,
    channel.activeEveryNMinAd,
    channel.activeProgramId,
    channel.newsCardPlayout,
    channel.transmission.audio.muted,
    channel.transmission.audio.audioOutputTarget,
    channel.transmission.audio.softwareAudioEnabled,
    channel.transmission.audio.display2AudioEnabled,
    channel.transmission.audio.masterVolume,
  ]);

  // Deck 5B: 1s News Card & Live Input 24/7 Watchdog — guarantees PGM OUT & 2nd Display never stay paused, blank, or stuck
  useEffect(() => {
    let lastLiveTime = -1;
    let liveStuckTicks = 0;
    let lastNewsTime = -1;
    let newsStuckTicks = 0;
    let lastDeckEl: HTMLVideoElement | null = null;
    let lastDeckTime = -1;
    let deckStuckTicks = 0;
    let lastDeckRecoverAt = 0;

    const timer = window.setInterval(() => {
      const chNow = channelRef.current;
      if (!chNow || chNow.status !== 'PLAYING') {
        liveStuckTicks = 0;
        newsStuckTicks = 0;
        deckStuckTicks = 0;
        return;
      }

      // 24/7 Main / Program / Every-N-Min Deck Stall Guard (zero freeze during multi-hour playout)
      const activeProgram = chNow.activeProgramId
        ? (chNow.scheduledPrograms || []).find((p) => p.id === chNow.activeProgramId)
        : null;
      const activeDeckClip = chNow.activeEveryNMinAd
        ? chNow.activeEveryNMinAd
        : activeProgram
        ? activeProgram.playlist[chNow.activeProgramClipIndex || 0]
        : !chNow.liveInput?.active && !chNow.newsCardPlayout?.active
        ? chNow.playlist[chNow.currentClipIndex]
        : null;
      const activeDeckVid = chNow.activeEveryNMinAd
        ? adVideoRef.current
        : activeProgram
        ? programVideoRef.current
        : !chNow.liveInput?.active && !chNow.newsCardPlayout?.active
        ? videoElementRef.current
        : null;
      const activeDeckUrl = activeDeckClip?.url || (activeDeckClip as any)?.videoUrl || '';
      const isNonVideoDeckClip =
        Boolean(activeDeckClip) &&
        (swfEngine.isSwfUrl(activeDeckUrl, activeDeckClip?.fileName || activeDeckClip?.title) ||
          isImageUrl(activeDeckUrl, activeDeckClip?.fileName || activeDeckClip?.title) ||
          (activeDeckClip as any)?.mediaType === 'image');

      if (
        activeDeckVid &&
        activeDeckClip &&
        !isNonVideoDeckClip &&
        !activeDeckVid.error &&
        !activeDeckVid.ended &&
        !activeDeckVid.seeking &&
        (activeDeckVid.getAttribute('src') || activeDeckVid.srcObject)
      ) {
        if (activeDeckVid.paused && activeDeckVid.readyState >= 2) {
          activeDeckVid.play().catch(() => {
            activeDeckVid.muted = true;
            activeDeckVid.play().catch(() => {});
          });
        }
        const curDt = Number.isFinite(activeDeckVid.currentTime) ? activeDeckVid.currentTime : 0;
        if (lastDeckEl !== activeDeckVid) {
          lastDeckEl = activeDeckVid;
          lastDeckTime = curDt;
          deckStuckTicks = 0;
        } else if (Math.abs(curDt - lastDeckTime) < 0.01) {
          deckStuckTicks += 1;
        } else {
          lastDeckTime = curDt;
          deckStuckTicks = 0;
        }
        const nowMs = Date.now();
        if (deckStuckTicks >= 10 && nowMs - lastDeckRecoverAt >= 9000) {
          lastDeckRecoverAt = nowMs;
          const strikes = Number(activeDeckVid.dataset.stallStrikes || '0') + 1;
          activeDeckVid.dataset.stallStrikes = String(strikes);
          deckStuckTicks = 0;
          const slotHls =
            activeDeckVid === programVideoRef.current
              ? progHlsRef.current
              : activeDeckVid === adVideoRef.current
              ? adHlsRef.current
              : mainHlsRef.current;
          if (slotHls) {
            try {
              slotHls.recoverMediaError();
              slotHls.startLoad();
            } catch {}
          } else if (strikes >= 2 && activeDeckVid.src && !activeDeckVid.src.startsWith('blob:')) {
            activeDeckVid.dataset.stallStrikes = '0';
            try {
              const base = activeDeckVid.src.replace(/([?&])_r=\d+/g, '').replace(/[?&]$/, '');
              activeDeckVid.src = `${base}${base.includes('?') ? '&' : '?'}_r=${nowMs}`;
              activeDeckVid.load();
              if (curDt > 1) {
                const resumeT = curDt;
                const onLoaded = () => {
                  try {
                    activeDeckVid.currentTime = resumeT;
                  } catch {}
                };
                activeDeckVid.addEventListener('loadedmetadata', onLoaded, { once: true });
              }
            } catch {}
          } else if (activeDeckVid.readyState >= 2) {
            try {
              const dur = Number.isFinite(activeDeckVid.duration) ? activeDeckVid.duration : 0;
              if (dur <= 0 || curDt + 0.2 < dur) {
                activeDeckVid.currentTime = curDt + 0.08;
              }
            } catch {}
          }
          activeDeckVid.play().catch(() => {
            activeDeckVid.muted = true;
            activeDeckVid.play().catch(() => {});
          });
        }
      } else {
        deckStuckTicks = 0;
      }

      if (chNow.activeEveryNMinAd || chNow.activeProgramId) {
        liveStuckTicks = 0;
        newsStuckTicks = 0;
        return;
      }
      const ncp = chNow.newsCardPlayout;
      const activeCard = ncp?.active ? getActiveNewsCard(ncp).card : null;
      const resolvedMedia = resolveActiveNewsCardMedia(activeCard);

      // Keep Live Camera / USB HDMI capture & Live Stream element decoding continuously without sticking
      const liveCamEl = liveVideoRef.current;
      const needsCamNow =
        (Boolean(chNow.liveInput?.active) && chNow.liveInput?.sourceType === 'camera') ||
        (Boolean(ncp?.active) &&
          (resolvedMedia.kind === 'camera' ||
            Boolean(activeCard?.cameraEnabled) ||
            activeCard?.template === 'video_camera_split_black' ||
            activeCard?.template === 'camera_video_flash_black' ||
            (activeCard?.template === 'custom_cg' &&
              Boolean(
                activeCard?.customCgTemplate?.layers?.some(
                  (l) => l.visible !== false && l.type === 'camera'
                )
              ))));
      const needsLiveStreamNow =
        Boolean(chNow.liveInput?.active) &&
        !ncp?.active &&
        (chNow.liveInput?.sourceType === 'm3u8' ||
          chNow.liveInput?.sourceType === 'stream' ||
          chNow.liveInput?.sourceType === 'rtmp');
      if (liveCamEl && needsCamNow && liveCamEl.srcObject && liveCamEl.paused) {
        liveCamEl.play().catch(() => {
          liveCamEl.muted = true;
          liveCamEl.play().catch(() => {});
        });
      } else if (liveCamEl && needsLiveStreamNow && !liveCamEl.srcObject) {
        const curT = Number.isFinite(liveCamEl.currentTime) ? liveCamEl.currentTime : 0;
        if (liveCamEl.paused && liveCamEl.readyState >= 2 && !liveCamEl.error) {
          liveCamEl.play().catch(() => {
            liveCamEl.muted = true;
            liveCamEl.play().catch(() => {});
          });
        }
        if (Math.abs(curT - lastLiveTime) < 0.01) {
          liveStuckTicks += 1;
        } else {
          lastLiveTime = curT;
          liveStuckTicks = 0;
        }
        if (liveStuckTicks >= 9) {
          liveStuckTicks = 0;
          if (hlsRef.current) {
            try {
              hlsRef.current.recoverMediaError();
              hlsRef.current.startLoad();
            } catch {}
          } else if (liveCamEl.src) {
            try {
              const base = liveCamEl.src.replace(/([?&])_r=\d+/g, '').replace(/[?&]$/, '');
              liveCamEl.src = `${base}${base.includes('?') ? '&' : '?'}_r=${Date.now()}`;
              liveCamEl.load();
              liveCamEl.play().catch(() => {});
            } catch {}
          }
        }
      } else {
        liveStuckTicks = 0;
      }

      if (!ncp?.active) {
        newsStuckTicks = 0;
        return;
      }

      const vid = newsCardVideoRef.current;
      if (
        vid &&
        (resolvedMedia.kind === 'video' || resolvedMedia.kind === 'hls') &&
        (vid.getAttribute('src') || newsCardHlsRef.current) &&
        !vid.error
      ) {
        if (vid.ended && vid.loop) {
          try {
            vid.currentTime = 0;
          } catch {}
          vid.play().catch(() => {
            vid.muted = true;
            vid.play().catch(() => {});
          });
        } else if (vid.paused && !vid.ended && vid.readyState >= 2) {
          vid.play().catch(() => {
            vid.muted = true;
            vid.play().catch(() => {});
          });
        } else if (!vid.ended) {
          const curNt = Number.isFinite(vid.currentTime) ? vid.currentTime : 0;
          if (Math.abs(curNt - lastNewsTime) < 0.01) {
            newsStuckTicks += 1;
          } else {
            lastNewsTime = curNt;
            newsStuckTicks = 0;
          }
          if (newsStuckTicks >= 9) {
            newsStuckTicks = 0;
            if (newsCardHlsRef.current) {
              try {
                newsCardHlsRef.current.recoverMediaError();
                newsCardHlsRef.current.startLoad();
              } catch {}
            } else if (vid.readyState >= 2) {
              try {
                vid.currentTime = curNt + 0.06;
              } catch {}
              vid.play().catch(() => {});
            }
          }
        }
      }
      const bgm = newsCardBgmAudioRef.current;
      if (bgm && activeCard?.bgmEnabled && bgm.getAttribute('src') && bgm.paused && bgm.readyState >= 2) {
        bgm.play().catch(() => {});
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Deck 5C: Decoupled News Card Hold Timer & Per-Card Image/Playlist Auto-Advance Timer
  // Kept independent from text/color/style edits so editing a live card NEVER resets its countdown!
  const activeNewsCardForTimer = channel.newsCardPlayout?.active
    ? getActiveNewsCard(channel.newsCardPlayout).card
    : null;
  const activeNewsMediaForTimer = resolveActiveNewsCardMedia(activeNewsCardForTimer);

  useEffect(() => {
    const ncp = channel.newsCardPlayout;
    const interrupted = Boolean(channel.activeEveryNMinAd || channel.activeProgramId);
    const isNewsOnAir = Boolean(ncp?.active) && channel.status === 'PLAYING' && !interrupted;
    if (!isNewsOnAir || !ncp || !activeNewsCardForTimer) return;

    const advanceToNextCard = () => {
      setChannels((prev) =>
        prev.map((c) => {
          if (c.id !== channel.id || !c.newsCardPlayout?.active) return c;
          const curCfg = c.newsCardPlayout;
          const curIdx = curCfg.cards.findIndex((card) => card.id === curCfg.activeCardId);
          const safeCurIdx = curIdx >= 0 ? curIdx : 0;
          const nextIndex = getNextEnabledNewsCardIndex(
            curCfg.cards,
            safeCurIdx,
            curCfg.loopPlaylist !== false,
            1
          );
          if (nextIndex < 0) {
            const stopped = stopNewsCardPlayoutOnChannel(c, curCfg);
            if (stopped.resumeTarget === 'program' && stopped.resumeTimeSec > 0.05) {
              pendingProgResumeSeekRef.current = stopped.resumeTimeSec;
            } else if (stopped.resumeTarget === 'main' && stopped.resumeTimeSec > 0.05) {
              pendingResumeSeekRef.current = stopped.resumeTimeSec;
            }
            return stopped.nextChannel;
          }
          const nextCard = curCfg.cards[nextIndex];
          const now = Date.now();
          // Single-card loop: keep playing smoothly without reloading src
          if (nextIndex === safeCurIdx) {
            const vid = newsCardVideoRef.current;
            if (vid && activeNewsMediaForTimer.kind === 'video' && activeNewsMediaForTimer.clipCount <= 1) {
              try {
                vid.currentTime = 0;
              } catch {}
              vid.play().catch(() => {});
            }
          }
          return {
            ...c,
            newsCardPlayout: {
              ...curCfg,
              currentIndex: nextIndex,
              activeCardId: nextCard?.id || curCfg.activeCardId,
              cardStartedAt: now,
              mediaClipStartedAt: now,
              cards: curCfg.cards.map((card, i) =>
                i === nextIndex ? { ...card, activeMediaIndex: 0 } : card
              ),
            },
          };
        })
      );
    };

    const advanceMediaClipIndex = (loopWithinCard: boolean) => {
      setChannels((prev) =>
        prev.map((c) => {
          if (c.id !== channel.id || !c.newsCardPlayout?.active) return c;
          const curCfg = c.newsCardPlayout;
          const targetId = activeNewsCardForTimer.id;
          const now = Date.now();
          return {
            ...c,
            newsCardPlayout: {
              ...curCfg,
              mediaClipStartedAt: now,
              cards: curCfg.cards.map((card) => {
                if (card.id !== targetId) return card;
                const count = Math.max(1, (card.mediaPlaylist || []).length);
                const curClipIdx = Math.max(0, card.activeMediaIndex || 0);
                const nextClipIdx = loopWithinCard
                  ? (curClipIdx + 1) % count
                  : curClipIdx + 1;
                return { ...card, activeMediaIndex: Math.min(count - 1, nextClipIdx) };
              }),
            },
          };
        })
      );
    };

    const timers: number[] = [];
    const now = Date.now();
    const cardStartedAt = ncp.cardStartedAt || now;
    const clipStartedAt = ncp.mediaClipStartedAt || cardStartedAt;
    const effectiveHoldSec = computeEffectiveNewsCardDurationSec(activeNewsCardForTimer);

    if (activeNewsCardForTimer.autoVideoDuration === false) {
      // Fixed Duration mode: hold at least long enough for Home + ALL extra Breaking Slides to finish playing!
      const holdMs = effectiveHoldSec * 1000;
      const elapsed = Math.max(0, now - cardStartedAt);
      const remaining = Math.max(250, holdMs - elapsed);
      timers.push(window.setTimeout(advanceToNextCard, remaining));

      // If this card also has multiple photos/videos in its mediaPlaylist and current clip is an image, cycle clips smoothly
      if (activeNewsMediaForTimer.kind === 'image' && activeNewsMediaForTimer.clipCount > 1) {
        const clipHoldMs = Math.max(2, Number(activeNewsMediaForTimer.clipDurationSec || 6)) * 1000;
        const clipElapsed = Math.max(0, now - clipStartedAt);
        const clipRemaining = Math.max(250, clipHoldMs - clipElapsed);
        timers.push(window.setTimeout(() => advanceMediaClipIndex(true), clipRemaining));
      }
    } else {
      // Full Video / Media Playlist mode
      if (activeNewsMediaForTimer.kind === 'video' && activeNewsMediaForTimer.url) {
        // Video clip advancement is driven accurately by <video onEnded>
      } else if (activeNewsMediaForTimer.kind === 'image' && activeNewsMediaForTimer.clipCount > 1) {
        // Multi-item playlist currently showing an image clip -> advance to next clip or next card
        const clipHoldMs = Math.max(2, Number(activeNewsMediaForTimer.clipDurationSec || 8)) * 1000;
        const clipElapsed = Math.max(0, now - clipStartedAt);
        const clipRemaining = Math.max(250, clipHoldMs - clipElapsed);
        timers.push(
          window.setTimeout(() => {
            if (activeNewsMediaForTimer.clipIndex + 1 < activeNewsMediaForTimer.clipCount) {
              advanceMediaClipIndex(false);
            } else {
              advanceToNextCard();
            }
          }, clipRemaining)
        );
      } else {
        // Card-Only/BGM, Single Image, Live Camera, HLS, YouTube, or Video Card with no video yet
        // Always hold long enough for Home headline + ALL extra Breaking Slides to finish completely!
        const holdMs = effectiveHoldSec * 1000;
        const elapsed = Math.max(0, now - cardStartedAt);
        const remaining = Math.max(250, holdMs - elapsed);
        timers.push(window.setTimeout(advanceToNextCard, remaining));
      }
    }

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [
    channel.id,
    channel.status,
    channel.activeEveryNMinAd,
    channel.activeProgramId,
    channel.newsCardPlayout?.active,
    channel.newsCardPlayout?.activeCardId,
    channel.newsCardPlayout?.currentIndex,
    channel.newsCardPlayout?.cardStartedAt,
    channel.newsCardPlayout?.mediaClipStartedAt,
    channel.newsCardPlayout?.loopPlaylist,
    activeNewsCardForTimer?.id,
    activeNewsCardForTimer?.autoVideoDuration,
    activeNewsCardForTimer?.durationSec,
    activeNewsCardForTimer?.slideIntervalSec,
    activeNewsCardForTimer?.textSlides?.length,
    activeNewsCardForTimer?.activeMediaIndex,
    activeNewsMediaForTimer.kind,
    activeNewsMediaForTimer.url,
    activeNewsMediaForTimer.clipIndex,
    activeNewsMediaForTimer.clipCount,
    activeNewsMediaForTimer.clipDurationSec,
  ]);

  // Look-ahead prewarmer for massive 5,000+ folder imports: quietly uploads/probes the next 2 upcoming clips
  useEffect(() => {
    const chNow = channelRef.current;
    if (!chNow || chNow.playlist.length <= 2) return;
    const curIdx = Math.max(0, chNow.currentClipIndex || 0);
    const lookAheadIndices = [1, 2]
      .map((offset) => (curIdx + offset) % chNow.playlist.length)
      .filter((idx, pos, arr) => arr.indexOf(idx) === pos);

    for (const idx of lookAheadIndices) {
      const nextClip = chNow.playlist[idx];
      if (
        !nextClip ||
        nextClip.enabled === false ||
        !nextClip.file ||
        nextClip.serverUrl ||
        prewarmedClipIdsRef.current.has(nextClip.id)
      ) {
        continue;
      }
      if (!needsBackendTranscodeFallback(nextClip.fileName || nextClip.title)) {
        continue;
      }
      prewarmedClipIdsRef.current.add(nextClip.id);
      uploadMediaFileToBackend(nextClip.file)
        .then((res) => {
          const uploadedUrl = res?.url;
          if (!uploadedUrl) return;
          setChannels((prev) =>
            prev.map((c) => ({
              ...c,
              playlist: c.playlist.map((it) =>
                it.id === nextClip.id
                  ? {
                      ...it,
                      serverUrl: uploadedUrl,
                      url: res.transcoded ? uploadedUrl : it.url,
                      videoUrl: res.transcoded ? uploadedUrl : it.videoUrl,
                      ...(typeof res.duration === 'number' && res.duration > 0
                        ? { duration: res.duration }
                        : {}),
                    }
                  : it
              ),
            }))
          );
        })
        .catch(() => {});
    }
  }, [channel.currentClipIndex, channel.playlist.length]);

  // Sync Bottom CG Overlay Video Element (overlayVideoRef) + Preload SWFs
  useEffect(() => {
    const el = overlayVideoRef.current;
    if (!el) return;
    const bot = channel.bottomOverlay;
    if (!bot || !bot.enabled || bot.keyEnabled === false) {
      unloadMediaDeck(el);
      return;
    }
    const allItems = bot.playlist || [];
    const ticked = allItems.filter((it) => it && it.enabled !== false);
    if (ticked.length === 0) {
      unloadMediaDeck(el);
      return;
    }
    for (const swfIt of ticked) {
      const u = (swfIt as any).serverUrl || swfIt.url || '';
      const hint = swfIt.fileName || swfIt.title || u;
      if (u && (swfIt.mediaType === 'swf' || swfEngine.isSwfUrl(u, hint))) {
        swfEngine.preloadSwf(u, swfIt.title || swfIt.fileName, undefined, 'banner');
      }
    }
    const idx = Math.max(0, Math.min(allItems.length - 1, bot.currentIndex || 0));
    let item = allItems[idx];
    if (!item || item.enabled === false) {
      item = ticked[0];
    }
    const itemUrl = (item as any)?.serverUrl && !String((item as any).serverUrl).startsWith('blob:')
      ? (item as any).serverUrl
      : item?.url || '';
    const itemHint = item?.fileName || item?.title || itemUrl;
    const isVideoBanner =
      Boolean(item) &&
      (item.mediaType === 'video' || isVideoFile(itemHint)) &&
      !swfEngine.isSwfUrl(itemUrl, itemHint) &&
      !isImageUrl(itemUrl, itemHint);
    if (!item || !isVideoBanner || !itemUrl) {
      unloadMediaDeck(el);
      return;
    }
    const key = `bot:${item.id}:${itemUrl}`;
    const itemIdKey = `bot:${item.id}`;
    if (el.dataset.ovKey !== key) {
      const preserveSec =
        el.dataset.ovItemId === itemIdKey && el.currentTime > 0.1 && !el.error
          ? el.currentTime
          : 0;
      el.dataset.ovKey = key;
      el.dataset.ovItemId = itemIdKey;
      el.dataset.pendingSeek = preserveSec > 0.1 ? String(preserveSec) : '';
      delete el.dataset.triedVlcStream;
      el.src = itemUrl;
      el.muted = true;
      el.load();
    }
    el.loop = ticked.length <= 1;
    if (el.paused) {
      el.play().catch(() => {});
    }
  }, [
    channel.bottomOverlay?.enabled,
    channel.bottomOverlay?.keyEnabled,
    channel.bottomOverlay?.currentIndex,
    channel.bottomOverlay?.playlist,
  ]);

  // Sync Top CG Overlay Video Element (topOverlayVideoRef) + Preload SWFs
  useEffect(() => {
    const el = topOverlayVideoRef.current;
    if (!el) return;
    const top = channel.topOverlay;
    if (!top || !top.enabled || top.keyEnabled === false) {
      unloadMediaDeck(el);
      return;
    }
    const allItems = top.playlist || [];
    const ticked = allItems.filter((it) => it && it.enabled !== false);
    if (ticked.length === 0) {
      unloadMediaDeck(el);
      return;
    }
    for (const swfIt of ticked) {
      const u = (swfIt as any).serverUrl || swfIt.url || '';
      const hint = swfIt.fileName || swfIt.title || u;
      if (u && (swfIt.mediaType === 'swf' || swfEngine.isSwfUrl(u, hint))) {
        swfEngine.preloadSwf(u, swfIt.title || swfIt.fileName, undefined, 'banner');
      }
    }
    const idx = Math.max(0, Math.min(allItems.length - 1, top.currentIndex || 0));
    let item = allItems[idx];
    if (!item || item.enabled === false) {
      item = ticked[0];
    }
    const itemUrl = (item as any)?.serverUrl && !String((item as any).serverUrl).startsWith('blob:')
      ? (item as any).serverUrl
      : item?.url || '';
    const itemHint = item?.fileName || item?.title || itemUrl;
    const isVideoBanner =
      Boolean(item) &&
      (item.mediaType === 'video' || isVideoFile(itemHint)) &&
      !swfEngine.isSwfUrl(itemUrl, itemHint) &&
      !isImageUrl(itemUrl, itemHint);
    if (!item || !isVideoBanner || !itemUrl) {
      unloadMediaDeck(el);
      return;
    }
    const key = `top:${item.id}:${itemUrl}`;
    const itemIdKey = `top:${item.id}`;
    if (el.dataset.ovKey !== key) {
      const preserveSec =
        el.dataset.ovItemId === itemIdKey && el.currentTime > 0.1 && !el.error
          ? el.currentTime
          : 0;
      el.dataset.ovKey = key;
      el.dataset.ovItemId = itemIdKey;
      el.dataset.pendingSeek = preserveSec > 0.1 ? String(preserveSec) : '';
      delete el.dataset.triedVlcStream;
      el.src = itemUrl;
      el.muted = true;
      el.load();
    }
    el.loop = ticked.length <= 1;
    if (el.paused) {
      el.play().catch(() => {});
    }
  }, [
    channel.topOverlay?.enabled,
    channel.topOverlay?.keyEnabled,
    channel.topOverlay?.currentIndex,
    channel.topOverlay?.playlist,
  ]);

  // Sync L-Shape CG Video Element (lShapeVideoRef)
  useEffect(() => {
    const el = lShapeVideoRef.current;
    if (!el) return;
    const lShape = channel.lShape;
    if (!lShape || !lShape.enabled) {
      unloadMediaDeck(el);
      return;
    }
    const allItems = lShape.playlist || [];
    const ticked = allItems.filter((it) => it.enabled !== false);
    if (ticked.length === 0) {
      unloadMediaDeck(el);
      return;
    }
    const idx = Math.max(0, Math.min(allItems.length - 1, lShape.currentIndex || 0));
    let item = allItems[idx];
    if (!item || item.enabled === false) {
      item = ticked[0];
    }
    const effectiveRepeatMin =
      (item?.repeatEveryMin !== undefined ? item.repeatEveryMin : lShape.repeatEveryMin) || 0;
    const isPeriodicWaitMode =
      lShape.playMode === 'periodic' || effectiveRepeatMin > 0;
    if (isPeriodicWaitMode && lShape.periodicActive === false) {
      el.pause();
      el.currentTime = 0;
      return;
    }
    if (
      !item ||
      item.mediaType !== 'video' ||
      swfEngine.isSwfUrl(item.url, item.title) ||
      !item.url
    ) {
      unloadMediaDeck(el);
      return;
    }
    const key = `lshape:${item.id}:${item.url}`;
    if (el.dataset.ovKey !== key) {
      el.dataset.ovKey = key;
      el.src = item.url;
      el.muted = true;
      el.currentTime = 0;
      el.load();
    }
    el.loop = true;
    if (el.paused) {
      el.play().catch(() => {});
    }
  }, [
    channel.lShape?.enabled,
    channel.lShape?.periodicActive,
    channel.lShape?.playMode,
    channel.lShape?.repeatEveryMin,
    channel.lShape?.currentIndex,
    channel.lShape?.playlist,
  ]);

  // Pure helper to compute the exact cycle key for the currently active clip
  const getActivePlaybackCycleKey = (c: TVChannel): string => getActivePlaybackCycleKeyEngine(c);

  // Pure helper to advance main playback state when a clip finishes (100% StrictMode-safe & idempotent!)
  const advanceMainPlaybackOnClipEnd = (
    c: TVChannel,
    expectedCycleKey?: string,
    randSeed: number = 0.5
  ): TVChannel => advanceMainPlaybackOnClipEndEngine(c, expectedCycleKey, randSeed);


  // 1-Second Master Broadcast Scheduler:
  // - Checks Scheduled Programs (One Time & Daily) on exact Date, Day & Time and immediately plays
  // - Checks Every N Min Commercial Ads (5m..60m per ad) and queues due ads one-by-one
  // - Advances Bottom CG, Top CG, L-Shape CG, and SWF/Fallback Videos for their full duration
  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      const yyyy = now.getFullYear();
      const mmMonth = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      const todayStr = `${yyyy}-${mmMonth}-${dd}`;
      const todayDayCode = DAY_CODES[now.getDay()];
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');
      const currentHHMM = `${hh}:${mm}`;
      const currentHHMMSS = `${hh}:${mm}:${ss}`;

      const tickRandSeed = Math.random();
      setChannels((prev) =>
        prev.map((ch) => {
          const activeDeckVid = ch.activeEveryNMinAd
            ? adVideoRef.current
            : ch.activeProgramId
            ? programVideoRef.current
            : ch.liveInput?.active
            ? liveVideoRef.current
            : videoElementRef.current;
          const activeMediaItem = ch.activeEveryNMinAd
            ? ch.activeEveryNMinAd
            : ch.activeProgramId
            ? (ch.scheduledPrograms || []).find((p) => p.id === ch.activeProgramId)?.playlist[
                ch.activeProgramClipIndex || 0
              ]
            : ch.liveInput?.active
            ? null
            : ch.playlist[ch.currentClipIndex];
          const activeMediaUrl = activeMediaItem?.url || (activeMediaItem as any)?.videoUrl || '';
          const isActiveNonVideoDeck =
            Boolean(activeMediaItem) &&
            (swfEngine.isSwfUrl(activeMediaUrl, activeMediaItem?.fileName || activeMediaItem?.title) ||
              isImageUrl(activeMediaUrl, activeMediaItem?.fileName || activeMediaItem?.title));
          const isNativeVideoPlaying =
            !isActiveNonVideoDeck &&
            activeDeckVid &&
            !activeDeckVid.paused &&
            !activeDeckVid.ended &&
            !activeDeckVid.error &&
            !activeDeckVid.seeking &&
            activeDeckVid.dataset.isSeekingResume !== 'true' &&
            activeDeckVid.readyState >= 1;
          const realVideoSec = isNativeVideoPlaying ? Math.floor(activeDeckVid.currentTime) : null;
          const exactVideoSec = isNativeVideoPlaying ? activeDeckVid.currentTime : null;

          // 1. Check Scheduled Programs (One Time = 1 Day Only / Daily = Every Day from Start Date) on exact Fixed Date & Time (NO Day filter)
          const progs = ch.scheduledPrograms || [];
          const currentSecOfDay =
            now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();

          if (!ch.liveInput?.active && !ch.activeEveryNMinAd && progs.length > 0) {
            const matchingProg = progs.find((p) => {
              if (!p.enabled || !p.playlist.some((cl) => cl.enabled !== false)) return false;
              if (ch.activeProgramId === p.id) return false;

              const isOneTime =
                p.scheduleType === 'one_time' || p.scheduleType === 'once' || !p.scheduleType;

              if (isOneTime) {
                // One Time: plays ONLY ONCE on the exact fixed date
                if (p.completed || p.status === 'completed') return false;
                if (p.lastTriggeredDate) return false;
                const fixedDate = (p.startDate || todayStr).trim();
                if (fixedDate !== todayStr) return false;
              } else {
                // Daily: plays EVERY DAY at the fixed time starting from startDate
                const startDate = (p.startDate || '').trim();
                if (startDate && todayStr < startDate) return false;
                if (p.lastTriggeredDate === todayStr) return false;
              }

              const targetTime = (p.startTime || '').trim();
              if (!targetTime) return false;
              const parts = targetTime.split(':').map((n) => parseInt(n, 10) || 0);
              const targetHH = parts[0] || 0;
              const targetMM = parts[1] || 0;
              const targetSS = parts.length >= 3 ? parts[2] || 0 : 0;
              const targetSecOfDay = targetHH * 3600 + targetMM * 60 + targetSS;

              const diffSec = currentSecOfDay - targetSecOfDay;
              if (diffSec < 0 || diffSec > 59) return false;

              return true;
            });

            if (matchingProg) {
              if (videoElementRef.current && !videoElementRef.current.paused) {
                videoElementRef.current.pause();
              }
              if (newsCardVideoRef.current && !newsCardVideoRef.current.paused) {
                newsCardVideoRef.current.pause();
              }
              if (newsCardBgmAudioRef.current && !newsCardBgmAudioRef.current.paused) {
                newsCardBgmAudioRef.current.pause();
              }
              const pausedMainClip = ch.playlist[ch.currentClipIndex];
              if (
                pausedMainClip &&
                swfEngine.isSwfUrl(
                  pausedMainClip.url,
                  pausedMainClip.fileName || pausedMainClip.title
                )
              ) {
                swfEngine.pauseSwf(pausedMainClip.url);
              }
              const pausedMainSec = ch.activeProgramId
                ? ch.currentTime || 0
                : exactVideoSec ?? captureDeckPausedTimeSec(videoElementRef.current, ch.currentTime || 0);
              return startScheduledProgramOnChannel(
                ch,
                matchingProg.id,
                pausedMainSec,
                todayStr,
                false
              );
            }
          }

          // 2. Check Every N Min Ads Timer (Track 1–6 Full-Day Ad Tracking: 48 Slots/Day per Track)
          let updatedAds = ch.everyNMinAds || [];
          let nextActiveAd = ch.activeEveryNMinAd || null;
          let nextAdQueue = ch.everyNMinQueue || [];
          let savedMain = ch.savedMainPlaybackState;
          let savedProg = ch.savedProgramPlaybackState;

          const currentHHMM = getCurrentHHMM(now);
          const currentSlotTriggerKey = `${todayStr}_${currentHHMM}`;

          const allowAdsDuringLive =
            !ch.liveInput?.active || ch.liveInput.playEveryMinAdsOnLive !== false;
          const hasEnabledAds = updatedAds.some((ad) => ad.enabled !== false);

          if ((everyNMinEnabled || hasEnabledAds) && allowAdsDuringLive && updatedAds.length > 0) {
            const dueAds: EveryNMinAdItem[] = [];
            updatedAds = updatedAds.map((ad, adIdx) => {
              if (ad.enabled === false) return ad;
              const isDateMatch = isAdDateMatch(ad, now);
              const effectiveTracks =
                ad.selectedTracks && ad.selectedTracks.length > 0
                  ? ad.selectedTracks
                  : [((adIdx % 6) + 1)];
              const effectiveSlots = ensureDefaultTickedSlots(
                ad.tickedSlots,
                effectiveTracks,
                ad.track6Preset || 'text',
                ad.customTracks
              );
              const isSlotMatchNow =
                isDateMatch &&
                effectiveSlots.includes(currentHHMM) &&
                ad.lastTriggeredSlotKey !== currentSlotTriggerKey;

              if (isSlotMatchNow) {
                const triggeredAd: EveryNMinAdItem = {
                  ...ad,
                  elapsedSec: 0,
                  lastTriggeredSlotKey: currentSlotTriggerKey,
                };
                dueAds.push(triggeredAd);
                return triggeredAd;
              }
              return { ...ad, elapsedSec: (ad.elapsedSec || 0) + 1 };
            });

            const minRemaining = updatedAds.reduce((minVal, ad, adIdx) => {
              if (ad.enabled === false) return minVal;
              const effectiveTracks =
                ad.selectedTracks && ad.selectedTracks.length > 0
                  ? ad.selectedTracks
                  : [((adIdx % 6) + 1)];
              const effectiveSlots = ensureDefaultTickedSlots(
                ad.tickedSlots,
                effectiveTracks,
                ad.track6Preset || 'text',
                ad.customTracks
              );
              const rem = secondsUntilNextTickedSlot(effectiveSlots, now);
              return Math.min(minVal, rem);
            }, 1800);
            setEveryNMinCountdownSec(hasEnabledAds ? minRemaining : 0);

            if (dueAds.length > 0) {
              dueAds.sort((a, b) => (a.orderIndex || 1) - (b.orderIndex || 1));
              const existingQueueIds = new Set(nextAdQueue.map((q) => q.id));
              if (nextActiveAd) existingQueueIds.add(nextActiveAd.id);

              const newDueAds = dueAds.filter((d) => !existingQueueIds.has(d.id));

              if (!nextActiveAd && newDueAds.length > 0) {
                nextActiveAd = newDueAds[0];
                nextAdQueue = [...nextAdQueue, ...newDueAds.slice(1)];
                if (newsCardVideoRef.current && !newsCardVideoRef.current.paused) {
                  newsCardVideoRef.current.pause();
                }
                if (newsCardBgmAudioRef.current && !newsCardBgmAudioRef.current.paused) {
                  newsCardBgmAudioRef.current.pause();
                }
                if (swfEngine.isSwfUrl(nextActiveAd.url, nextActiveAd.fileName || nextActiveAd.title)) {
                  swfEngine.restartSwf(nextActiveAd.url);
                }
                if (ch.activeProgramId) {
                  if (programVideoRef.current && !programVideoRef.current.paused) {
                    programVideoRef.current.pause();
                  }
                  const activeProgObj = progs.find((p) => p.id === ch.activeProgramId);
                  const activeProgClip = activeProgObj?.playlist[ch.activeProgramClipIndex || 0];
                  if (
                    activeProgClip &&
                    swfEngine.isSwfUrl(
                      activeProgClip.url,
                      activeProgClip.fileName || activeProgClip.title
                    )
                  ) {
                    swfEngine.pauseSwf(activeProgClip.url);
                  }
                  const pausedProgSec =
                    exactVideoSec ??
                    captureDeckPausedTimeSec(programVideoRef.current, ch.activeProgramTime || 0);
                  savedProg = {
                    programId: ch.activeProgramId,
                    clipIndex: ch.activeProgramClipIndex || 0,
                    currentTime: pausedProgSec,
                  };
                } else if (!ch.liveInput?.active) {
                  if (videoElementRef.current && !videoElementRef.current.paused) {
                    videoElementRef.current.pause();
                  }
                  const activeMainClip = ch.playlist[ch.currentClipIndex];
                  if (
                    activeMainClip &&
                    swfEngine.isSwfUrl(
                      activeMainClip.url,
                      activeMainClip.fileName || activeMainClip.title
                    )
                  ) {
                    swfEngine.pauseSwf(activeMainClip.url);
                  }
                  const pausedMainSec =
                    exactVideoSec ??
                    captureDeckPausedTimeSec(videoElementRef.current, ch.currentTime || 0);
                  savedMain = {
                    clipIndex: ch.currentClipIndex,
                    currentTime: pausedMainSec,
                  };
                } else {
                  if (liveVideoRef.current && !liveVideoRef.current.paused) {
                    liveVideoRef.current.pause();
                    liveVideoRef.current.muted = true;
                  }
                }
              } else if (nextActiveAd && newDueAds.length > 0) {
                // If an ad is already actively playing, queue all newly-due ads to play 1-by-1 sequentially!
                nextAdQueue = [...nextAdQueue, ...newDueAds];
              }

              // Hold L-Shape during Every N Min Ads and queue all due L-Shape items to play 1-by-1 immediately AFTER the ad finishes
              let heldLShape = ch.lShape;
              if (heldLShape && (heldLShape.playlist?.length || 0) > 0) {
                const dueLShapeIdxs: number[] = [];
                heldLShape.playlist.forEach((lit, lIdx) => {
                  if (lit.enabled === false) return;
                  if (!isAdDateMatch(lit, now)) return;
                  const lTracks =
                    lit.selectedTracks && lit.selectedTracks.length > 0
                      ? lit.selectedTracks
                      : heldLShape?.selectedTracks && heldLShape.selectedTracks.length > 0
                      ? heldLShape.selectedTracks
                      : [((lIdx % 6) + 1)];
                  const lSlots = ensureDefaultTickedSlots(
                    lit.tickedSlots || heldLShape?.tickedSlots,
                    lTracks,
                    lit.track6Preset || heldLShape?.track6Preset || 'text',
                    lit.customTracks || heldLShape?.customTracks
                  );
                  if (lSlots.includes(currentHHMM) && lit.lastTriggeredSlotKey !== currentSlotTriggerKey) {
                    dueLShapeIdxs.push(lIdx);
                  }
                });
                const isLShapeDueOrActive =
                  heldLShape.periodicActive !== false || dueLShapeIdxs.length > 0;
                const startLIdx =
                  dueLShapeIdxs.length > 0 ? dueLShapeIdxs[0] : heldLShape.currentIndex || 0;
                const nextLQueue =
                  dueLShapeIdxs.length > 1
                    ? dueLShapeIdxs.slice(1)
                    : heldLShape.dueQueueIndices || [];

                heldLShape = {
                  ...heldLShape,
                  currentIndex: startLIdx,
                  dueQueueIndices: nextLQueue,
                  periodicActive: false,
                  pendingAfterAd: isLShapeDueOrActive ? true : Boolean(heldLShape.pendingAfterAd),
                  currentTime: 0,
                  periodicCounter: 0,
                  lastTriggeredSlotKey: isLShapeDueOrActive
                    ? currentSlotTriggerKey
                    : heldLShape.lastTriggeredSlotKey,
                  playlist: heldLShape.playlist.map((lit, lIdx) =>
                    dueLShapeIdxs.includes(lIdx)
                      ? { ...lit, lastTriggeredSlotKey: currentSlotTriggerKey }
                      : lit
                  ),
                };
              }

              const nextLiveInputForAd =
                ch.liveInput?.active && ch.liveInput.sourceType === 'youtube' && !ch.activeEveryNMinAd
                  ? {
                      ...ch.liveInput,
                      youtubeSavedTimeSec: Math.max(
                        ch.liveInput.youtubeSavedTimeSec || 0,
                        Math.floor(youtubeCurrentTimeRef.current || 0)
                      ),
                    }
                  : ch.liveInput;

              return {
                ...ch,
                status: 'PLAYING',
                loopCycle: (ch.loopCycle || 0) + 1,
                liveInput: nextLiveInputForAd,
                newsCardPlayout: pauseNewsCardForInterruption(ch.newsCardPlayout),
                everyNMinAds: updatedAds,
                activeEveryNMinAd: nextActiveAd,
                everyNMinQueue: nextAdQueue,
                everyNMinTime: ch.activeEveryNMinAd ? ch.everyNMinTime || 0 : 0,
                savedMainPlaybackState: savedMain,
                savedProgramPlaybackState: savedProg,
                lShape: heldLShape,
              };
            }
          } else if (!everyNMinEnabled && !hasEnabledAds) {
            setEveryNMinCountdownSec(0);
          }

          // 3. Advance Bottom CG, Top CG, and L-Shape CG timers (SWF, Images, and fallback Videos)
          const advanceBanner = (
            banner: OverlayBannerConfig | undefined,
            ovVideoEl: HTMLVideoElement | null
          ): OverlayBannerConfig | undefined => {
            if (!banner || !banner.enabled || banner.keyEnabled === false || !banner.playlist || banner.playlist.length === 0) {
              return banner;
            }
            const allItems = banner.playlist;
            const tickedIndices = allItems
              .map((it, idx) => (it.enabled !== false ? idx : -1))
              .filter((idx) => idx >= 0);
            if (tickedIndices.length === 0) return banner;

            let curIdx = Math.max(0, Math.min(allItems.length - 1, banner.currentIndex || 0));
            if (allItems[curIdx]?.enabled === false) {
              curIdx = tickedIndices[0];
            }
            const curItem = allItems[curIdx];
            if (!curItem) return banner;

            const ovHint = curItem.fileName || curItem.title || curItem.url || '';
            const isSwf =
              curItem.mediaType === 'swf' || swfEngine.isSwfUrl(curItem.url, ovHint);
            const isVideo = curItem.mediaType === 'video' || isVideoFile(ovHint);
            const isNativeOvVideo =
              isVideo &&
              !isSwf &&
              !isImageUrl(curItem.url, ovHint) &&
              ovVideoEl &&
              !ovVideoEl.error;

            if (isNativeOvVideo) {
              if (ovVideoEl.ended) {
                if (tickedIndices.length > 1) {
                  const posInTicked = tickedIndices.indexOf(curIdx);
                  const nextTickedIdx =
                    tickedIndices[(posInTicked >= 0 ? posInTicked + 1 : 0) % tickedIndices.length];
                  return {
                    ...banner,
                    currentIndex: nextTickedIdx,
                    currentTime: 0,
                  };
                }
                try {
                  ovVideoEl.currentTime = 0;
                } catch {}
                ovVideoEl.play().catch(() => {});
              } else if (ovVideoEl.paused && ovVideoEl.readyState >= 2) {
                ovVideoEl.play().catch(() => {});
              }
              return {
                ...banner,
                currentIndex: curIdx,
                currentTime: Math.floor(ovVideoEl.currentTime || 0),
              };
            }

            // Wait up to 3s for SWF Frame 1 to render before counting elapsed seconds on launch/transition
            if (isSwf && (banner.currentTime || 0) === 0 && !swfEngine.hasRenderedFrame(curItem.url)) {
              const waitKey = `banner:${curItem.id || curItem.url}`;
              const waits = (swfWaitCountRef.current[waitKey] || 0) + 1;
              if (waits <= 3) {
                swfWaitCountRef.current[waitKey] = waits;
                return {
                  ...banner,
                  currentIndex: curIdx,
                  currentTime: 0,
                };
              }
              swfWaitCountRef.current[waitKey] = 0;
            }

            const nextT = (banner.currentTime || 0) + 1;
            const rawDur = curItem.duration || banner.imageFixedDurationSec || 10;
            const targetDur = Math.max(
              2,
              isSwf ? swfEngine.getRealSwfDurationSec(curItem.url, rawDur) : rawDur
            );
            if (nextT >= targetDur) {
              const posInTicked = tickedIndices.indexOf(curIdx);
              const nextTickedIdx =
                tickedIndices[(posInTicked >= 0 ? posInTicked + 1 : 0) % tickedIndices.length];
              const nextItem = allItems[nextTickedIdx];
              if (
                nextItem &&
                (nextItem.mediaType === 'swf' ||
                  swfEngine.isSwfUrl(nextItem.url, nextItem.fileName || nextItem.title))
              ) {
                swfEngine.restartSwf(nextItem.url);
              }
              return {
                ...banner,
                currentIndex: nextTickedIdx,
                currentTime: 0,
              };
            }
            return { ...banner, currentIndex: curIdx, currentTime: nextT };
          };

          const advanceLShape = (
            lShape: LShapeConfig | undefined,
            _lVideoEl: HTMLVideoElement | null,
            isAdCurrentlyPlaying: boolean
          ): LShapeConfig | undefined => {
            if (!lShape || !lShape.enabled || !lShape.playlist || lShape.playlist.length === 0) {
              return lShape;
            }
            const allItems = lShape.playlist;
            const tickedIndices = allItems
              .map((it, idx) => (it.enabled !== false ? idx : -1))
              .filter((idx) => idx >= 0);
            if (tickedIndices.length === 0) return lShape;

            let curIdx = Math.max(0, Math.min(allItems.length - 1, lShape.currentIndex || 0));
            if (allItems[curIdx]?.enabled === false) {
              curIdx = tickedIndices[0];
            }
            const curItem = allItems[curIdx];
            if (!curItem) return lShape;

            const curItemTracks =
              curItem.selectedTracks && curItem.selectedTracks.length > 0
                ? curItem.selectedTracks
                : lShape.selectedTracks && lShape.selectedTracks.length > 0
                ? lShape.selectedTracks
                : [((curIdx % 6) + 1)];
            const curItemSlots = ensureDefaultTickedSlots(
              curItem.tickedSlots || lShape.tickedSlots,
              curItemTracks,
              curItem.track6Preset || lShape.track6Preset || 'text'
            );

            // Collect ALL enabled L-Shape items that have a ticked Track 1–6 slot matching currentHHMM right now
            // so 10+ or 100+ L-Shape items play 1-by-1 for their full duration!
            const dueLShapeIndices = tickedIndices.filter((tIdx) => {
              const cand = allItems[tIdx];
              if (!cand || cand.enabled === false) return false;
              if (!isAdDateMatch(cand, now)) return false;
              const candTracks =
                cand.selectedTracks && cand.selectedTracks.length > 0
                  ? cand.selectedTracks
                  : lShape.selectedTracks && lShape.selectedTracks.length > 0
                  ? lShape.selectedTracks
                  : [((tIdx % 6) + 1)];
              const candSlots = ensureDefaultTickedSlots(
                cand.tickedSlots || lShape.tickedSlots,
                candTracks,
                cand.track6Preset || lShape.track6Preset || 'text',
                cand.customTracks || lShape.customTracks
              );
              return (
                candSlots.includes(currentHHMM) &&
                cand.lastTriggeredSlotKey !== currentSlotTriggerKey
              );
            });
            const matchingSlotItemIdx =
              dueLShapeIndices.length > 0 ? dueLShapeIndices[0] : undefined;

            const isPeriodicWaitMode = (lShape.playMode || 'periodic') === 'periodic';
            const waitSec = secondsUntilNextTickedSlot(curItemSlots, now);

            // NEVER play L-Shape during an Every N Min Ad!
            // If L-Shape was active or becomes due during the ad, queue all due items (pendingAfterAd = true)
            // so they play 1-by-1 immediately AFTER the Every N Min Ad finishes!
            if (isAdCurrentlyPlaying) {
              if (lShape.periodicActive !== false || matchingSlotItemIdx !== undefined) {
                const startIdx =
                  matchingSlotItemIdx !== undefined ? matchingSlotItemIdx : curIdx;
                const queuedRest =
                  dueLShapeIndices.length > 1
                    ? dueLShapeIndices.slice(1)
                    : lShape.dueQueueIndices || [];
                return {
                  ...lShape,
                  currentIndex: startIdx,
                  dueQueueIndices: queuedRest,
                  periodicActive: false,
                  pendingAfterAd: true,
                  currentTime: 0,
                  periodicCounter: 0,
                  lastTriggeredSlotKey:
                    matchingSlotItemIdx !== undefined
                      ? currentSlotTriggerKey
                      : lShape.lastTriggeredSlotKey,
                  playlist:
                    dueLShapeIndices.length > 0
                      ? allItems.map((it, idx) =>
                          dueLShapeIndices.includes(idx)
                            ? { ...it, lastTriggeredSlotKey: currentSlotTriggerKey }
                            : it
                        )
                      : allItems,
                };
              }
              return {
                ...lShape,
                periodicCounter: Math.max(0, 1800 - waitSec),
              };
            }

            // 1. If currently in 100% Full Screen Wait between L-Shape Track 1–6 slots:
            if (isPeriodicWaitMode && lShape.periodicActive === false) {
              if (lShape.pendingAfterAd) {
                return {
                  ...lShape,
                  periodicActive: true,
                  pendingAfterAd: false,
                  periodicCounter: 0,
                  currentTime: 0,
                };
              }
              if (matchingSlotItemIdx !== undefined) {
                const queuedRest = dueLShapeIndices.slice(1);
                return {
                  ...lShape,
                  currentIndex: matchingSlotItemIdx,
                  dueQueueIndices: queuedRest,
                  periodicActive: true,
                  periodicCounter: 0,
                  currentTime: 0,
                  lastTriggeredSlotKey: currentSlotTriggerKey,
                  playlist: allItems.map((it, idx) =>
                    dueLShapeIndices.includes(idx)
                      ? { ...it, lastTriggeredSlotKey: currentSlotTriggerKey }
                      : it
                  ),
                };
              }
              return {
                ...lShape,
                periodicCounter: Math.max(0, 1800 - waitSec),
              };
            }

            // 2. Currently showing L-Shape on Output Overlay for exact user-set seconds (targetDur):
            // If additional items become due at this time slot, append them so all items play 1-by-1 sequentially!
            let activeDueQueue = lShape.dueQueueIndices || [];
            let updatedLItems = allItems;
            if (dueLShapeIndices.length > 0) {
              const currentQueueSet = new Set([curIdx, ...activeDueQueue]);
              const newlyDue = dueLShapeIndices.filter((idx) => !currentQueueSet.has(idx));
              if (newlyDue.length > 0) {
                activeDueQueue = [...activeDueQueue, ...newlyDue];
                updatedLItems = allItems.map((it, idx) =>
                  newlyDue.includes(idx)
                    ? { ...it, lastTriggeredSlotKey: currentSlotTriggerKey }
                    : it
                );
              }
            }

            const nextT = (lShape.currentTime || 0) + 1;
            const isLShapeSwf =
              curItem.mediaType === 'swf' ||
              swfEngine.isSwfUrl(curItem.url, curItem.fileName || curItem.title);
            const rawDur = curItem.duration || lShape.intervalSeconds || 15;
            const targetDur = Math.max(
              2,
              isLShapeSwf && curItem.autoVideoDuration
                ? swfEngine.getRealSwfDurationSec(curItem.url, rawDur)
                : rawDur
            );
            if (nextT >= targetDur) {
              // Check if there are remaining L-Shape items in the batch queued for this time slot
              const validRemainingQueue = activeDueQueue.filter(
                (qIdx) => updatedLItems[qIdx] && updatedLItems[qIdx].enabled !== false
              );
              if (validRemainingQueue.length > 0) {
                const [nextQueuedIdx, ...restQueue] = validRemainingQueue;
                const nextQueuedItem = updatedLItems[nextQueuedIdx];
                if (
                  nextQueuedItem &&
                  (nextQueuedItem.mediaType === 'swf' ||
                    swfEngine.isSwfUrl(
                      nextQueuedItem.url,
                      nextQueuedItem.fileName || nextQueuedItem.title
                    ))
                ) {
                  swfEngine.restartSwf(nextQueuedItem.url);
                }
                return {
                  ...lShape,
                  playlist: updatedLItems,
                  currentIndex: nextQueuedIdx,
                  dueQueueIndices: restQueue,
                  currentTime: 0,
                  periodicActive: true,
                  periodicCounter: 0,
                };
              }

              const posInTicked = tickedIndices.indexOf(curIdx);
              const nextTickedIdx =
                tickedIndices[(posInTicked >= 0 ? posInTicked + 1 : 0) % tickedIndices.length];

              if (isPeriodicWaitMode) {
                // Finished showing all due L-Shape items 1-by-1 for this time slot -> Return to 100% Full Screen!
                return {
                  ...lShape,
                  playlist: updatedLItems,
                  currentIndex: nextTickedIdx,
                  dueQueueIndices: [],
                  currentTime: 0,
                  periodicActive: false,
                  periodicCounter: 0,
                };
              }

              return {
                ...lShape,
                playlist: updatedLItems,
                currentIndex: nextTickedIdx,
                dueQueueIndices: [],
                currentTime: 0,
                periodicActive: true,
                periodicCounter: 0,
              };
            }

            return {
              ...lShape,
              playlist: updatedLItems,
              dueQueueIndices: activeDueQueue,
              currentTime: nextT,
            };
          };

          const advanceLogo = (logo: any): any => {
            if (!logo || !logo.enabled) return logo;
            const allItems = Array.isArray(logo.playlist) ? logo.playlist : [];
            if (allItems.length === 0) {
              const isSingleSwf =
                Boolean(logo.isSwf) || swfEngine.isSwfUrl(logo.url, logo.fileName || logo.label);
              if (!isSingleSwf || !logo.url) return logo;
              if ((logo.currentTime || 0) === 0 && !swfEngine.hasRenderedFrame(logo.url)) {
                const waitKey = `slogo:${logo.url}`;
                const waits = (swfWaitCountRef.current[waitKey] || 0) + 1;
                if (waits <= 3) {
                  swfWaitCountRef.current[waitKey] = waits;
                  return { ...logo, currentTime: 0 };
                }
                swfWaitCountRef.current[waitKey] = 0;
              }
              const nextT = (logo.currentTime || 0) + 1;
              const targetDur = Math.max(
                2,
                swfEngine.getRealSwfDurationSec(logo.url, logo.duration || 10)
              );
              if (nextT >= targetDur) {
                swfEngine.restartSwf(logo.url);
                return { ...logo, currentTime: 0 };
              }
              return { ...logo, currentTime: nextT };
            }

            const tickedIndices = allItems
              .map((it: any, idx: number) => (it.enabled !== false ? idx : -1))
              .filter((idx: number) => idx >= 0);
            if (tickedIndices.length === 0) return logo;

            let curIdx = Math.max(0, Math.min(allItems.length - 1, logo.currentIndex || 0));
            if (allItems[curIdx]?.enabled === false) {
              curIdx = tickedIndices[0];
            }
            const curItem = allItems[curIdx];
            if (!curItem) return logo;

            const isSwf =
              Boolean(curItem.isSwf) ||
              swfEngine.isSwfUrl(curItem.url, curItem.fileName || curItem.title);
            if (isSwf && (logo.currentTime || 0) === 0 && !swfEngine.hasRenderedFrame(curItem.url)) {
              const waitKey = `logo:${curItem.id || curItem.url}`;
              const waits = (swfWaitCountRef.current[waitKey] || 0) + 1;
              if (waits <= 3) {
                swfWaitCountRef.current[waitKey] = waits;
                return {
                  ...logo,
                  currentIndex: curIdx,
                  currentTime: 0,
                  url: curItem.url || logo.url,
                  isSwf: true,
                };
              }
              swfWaitCountRef.current[waitKey] = 0;
            }

            const nextT = (logo.currentTime || 0) + 1;
            const rawDur = curItem.duration || logo.duration || 10;
            const targetDur = Math.max(
              2,
              isSwf ? swfEngine.getRealSwfDurationSec(curItem.url, rawDur) : rawDur
            );
            if (nextT >= targetDur) {
              const posInTicked = tickedIndices.indexOf(curIdx);
              const nextTickedIdx =
                tickedIndices[(posInTicked >= 0 ? posInTicked + 1 : 0) % tickedIndices.length];
              const nextItem = allItems[nextTickedIdx];
              const nextIsSwf =
                Boolean(nextItem?.isSwf) ||
                swfEngine.isSwfUrl(nextItem?.url, nextItem?.fileName || nextItem?.title);
              if (nextItem?.url && nextIsSwf) {
                swfEngine.restartSwf(nextItem.url);
              }
              return {
                ...logo,
                currentIndex: nextTickedIdx,
                currentTime: 0,
                url: nextItem?.url || logo.url,
                label: nextItem?.fileName || nextItem?.title || logo.label,
                fileName: nextItem?.fileName || logo.fileName,
                isSwf: nextIsSwf,
              };
            }
            return {
              ...logo,
              currentIndex: curIdx,
              currentTime: nextT,
              url: curItem.url || logo.url,
              isSwf,
            };
          };

          const nextBotOverlay = advanceBanner(ch.bottomOverlay, overlayVideoRef.current);
          const nextTopOverlay = advanceBanner(ch.topOverlay, topOverlayVideoRef.current);
          const nextLShape = advanceLShape(
            ch.lShape,
            lShapeVideoRef.current,
            Boolean(ch.activeEveryNMinAd)
          );
          const isLShapeOnAirNow = Boolean(
            nextLShape &&
              nextLShape.enabled &&
              Array.isArray(nextLShape.playlist) &&
              nextLShape.playlist.some((it) => it && it.enabled !== false) &&
              !ch.activeEveryNMinAd &&
              nextLShape.periodicActive !== false
          );
          const activeLItemNow = isLShapeOnAirNow
            ? nextLShape?.playlist?.[
                Math.max(
                  0,
                  Math.min((nextLShape.playlist?.length || 1) - 1, nextLShape.currentIndex || 0)
                )
              ]
            : undefined;
          const activeLShapeCgMode =
            activeLItemNow?.cgOverlayMode || nextLShape?.cgOverlayMode || 'lshape_and_logo';
          const pauseSponsorLogosDuringLShape =
            isLShapeOnAirNow && activeLShapeCgMode !== 'lshape_all_logos';

          const nowEpochMs = now.getTime();
          const botBarExpired = isTickerBarExpired((ch.graphics as any)?.tickerExpiresAt, nowEpochMs);
          const topBarExpired = isTickerBarExpired((ch.graphics as any)?.topTickerExpiresAt, nowEpochMs);
          const nextTickerItems = Array.isArray((ch.graphics as any)?.tickerItems)
            ? (ch.graphics as any).tickerItems.map((it: any) =>
                it && it.enabled !== false && it.expiresAt && nowEpochMs >= it.expiresAt
                  ? { ...it, enabled: false }
                  : it
              )
            : (ch.graphics as any)?.tickerItems;
          const nextTopTickerItems = Array.isArray((ch.graphics as any)?.topTickerItems)
            ? (ch.graphics as any).topTickerItems.map((it: any) =>
                it && it.enabled !== false && it.expiresAt && nowEpochMs >= it.expiresAt
                  ? { ...it, enabled: false }
                  : it
              )
            : (ch.graphics as any)?.topTickerItems;

          const nextGraphics = {
            ...ch.graphics,
            ...(botBarExpired ? { tickerEnabled: false, tickerExpiresAt: null } : {}),
            ...(topBarExpired ? { topTickerEnabled: false, topTickerExpiresAt: null } : {}),
            ...(nextTickerItems !== (ch.graphics as any)?.tickerItems
              ? { tickerItems: nextTickerItems }
              : {}),
            ...(nextTopTickerItems !== (ch.graphics as any)?.topTickerItems
              ? { topTickerItems: nextTopTickerItems }
              : {}),
            channelLogo:
              isLShapeOnAirNow && activeLShapeCgMode === 'lshape_only'
                ? (ch.graphics as any)?.channelLogo
                : advanceLogo((ch.graphics as any)?.channelLogo),
            sponsorLogo1: pauseSponsorLogosDuringLShape
              ? (ch.graphics as any)?.sponsorLogo1
              : advanceLogo((ch.graphics as any)?.sponsorLogo1),
            sponsorLogo2: pauseSponsorLogosDuringLShape
              ? (ch.graphics as any)?.sponsorLogo2
              : advanceLogo((ch.graphics as any)?.sponsorLogo2),
            sponsorLogo3: pauseSponsorLogosDuringLShape
              ? (ch.graphics as any)?.sponsorLogo3
              : advanceLogo((ch.graphics as any)?.sponsorLogo3),
            sponsorLogo4: pauseSponsorLogosDuringLShape
              ? (ch.graphics as any)?.sponsorLogo4
              : advanceLogo((ch.graphics as any)?.sponsorLogo4),
          };

          // Continuous playback watchdog: ensure active deck never stays paused or stuck muted when channel status is PLAYING
          if (
            ch.status === 'PLAYING' &&
            activeDeckVid &&
            !activeDeckVid.error &&
            activeDeckVid.readyState >= 2 &&
            (!ch.liveInput?.active || Boolean(ch.activeEveryNMinAd) || Boolean(ch.activeProgramId))
          ) {
            restoreDeckAudio(activeDeckVid, ch);
            if (activeDeckVid.paused && !activeDeckVid.ended) {
              activeDeckVid.play().catch(() => {
                activeDeckVid.muted = true;
                activeDeckVid.play().catch(() => {});
              });
            }
          }

          const withUpdatedOverlays: TVChannel = {
            ...ch,
            everyNMinAds: updatedAds,
            bottomOverlay: nextBotOverlay,
            topOverlay: nextTopOverlay,
            lShape: nextLShape,
            graphics: nextGraphics as any,
          };

          // 4. Update active playback timecodes & auto-advance SWF / Image / fallback videos when full duration is reached
          if (ch.status !== 'PLAYING') {
            return withUpdatedOverlays;
          }

          const expectedKey = getActivePlaybackCycleKey(withUpdatedOverlays);

          if (ch.activeEveryNMinAd) {
            const adClip = ch.activeEveryNMinAd;
            const adUrl = adClip.url || adClip.videoUrl || '';
            const isSwfOrImageAd =
              swfEngine.isSwfUrl(adUrl, adClip.fileName || adClip.title) ||
              isImageUrl(adUrl, adClip.fileName || adClip.title);
            const adQualityFrames =
              activeDeckVid && typeof (activeDeckVid as any).getVideoPlaybackQuality === 'function'
                ? (activeDeckVid as any).getVideoPlaybackQuality()?.totalVideoFrames
                : undefined;
            const isAdAudioOnlyBlack =
              !isSwfOrImageAd &&
              isVideoDeckAudioOnlyBlack(
                activeDeckVid
                  ? {
                      readyState: activeDeckVid.readyState,
                      videoWidth: activeDeckVid.videoWidth,
                      videoHeight: activeDeckVid.videoHeight,
                      hasSrcObject: Boolean((activeDeckVid as any).srcObject),
                      currentTime: activeDeckVid.currentTime,
                      totalVideoFrames: adQualityFrames,
                    }
                  : null
              );
            if (isAdAudioOnlyBlack && activeDeckVid) {
              activeDeckVid.muted = true;
              activeDeckVid.dataset.audioOnlyBlack = 'true';
            }
            const adHasDecodedFrames = Boolean(
              activeDeckVid &&
                !isAdAudioOnlyBlack &&
                activeDeckVid.videoWidth > 0 &&
                activeDeckVid.videoHeight > 0 &&
                activeDeckVid.readyState >= 2 &&
                (typeof adQualityFrames === 'number' ? adQualityFrames > 0 : activeDeckVid.currentTime > 0.25)
            );
            const adPrevTime = Number(activeDeckVid?.dataset.lastWatchTime || '-1');
            const isAdFrozenNoProgress = Boolean(
              !isSwfOrImageAd &&
                activeDeckVid &&
                !activeDeckVid.error &&
                !activeDeckVid.paused &&
                !activeDeckVid.seeking &&
                activeDeckVid.readyState >= 2 &&
                !adHasDecodedFrames &&
                Math.abs((activeDeckVid.currentTime || 0) - adPrevTime) < 0.04
            );
            if (activeDeckVid) {
              activeDeckVid.dataset.lastWatchTime = String(activeDeckVid.currentTime || 0);
            }
            const isWaitingForDecoder =
              !isSwfOrImageAd &&
              (Boolean(adClip.isTranscoding) ||
                isAdAudioOnlyBlack ||
                isAdFrozenNoProgress ||
                Boolean(activeDeckVid && !activeDeckVid.error && activeDeckVid.readyState < 2));
            const isAdDecoderBlocked =
              !isSwfOrImageAd &&
              Boolean(activeDeckVid) &&
              (isWaitingForDecoder || Boolean(activeDeckVid?.error));
            if (isAdDecoderBlocked && activeDeckVid) {
              const secStalled = (deckStallSecRef.current[expectedKey] || 0) + 1;
              deckStallSecRef.current[expectedKey] = secStalled;
              const isAdUploading =
                activeDeckVid.dataset.recoveringClipKey === expectedKey ||
                Boolean(activeDeckVid.dataset.uploadingForClip);
              const isAdVlcLoading =
                activeDeckVid.dataset.triedVlcStream === 'true' && !activeDeckVid.error && !isAdAudioOnlyBlack;
              const action = evaluateUnplayableDeckAction({
                hasError: Boolean(activeDeckVid.error),
                isAudioOnlyBlack: isAdAudioOnlyBlack,
                triedVlcStream: activeDeckVid.dataset.triedVlcStream === 'true',
                stallSec: secStalled,
                isRecovering: isAdUploading,
                isVlcTranscodeLoading: isAdVlcLoading,
                hasDecodedVideoFrame: adHasDecodedFrames,
                isFrozenNoProgress: isAdFrozenNoProgress,
              });
              if (action.triggerFallback) {
                setTimeout(() => handleDeckUnplayableFallback(activeDeckVid, 'ad', adClip), 0);
              } else if (action.skipImmediately) {
                delete deckStallSecRef.current[expectedKey];
                activeDeckVid.pause();
                activeDeckVid.muted = true;
                return advanceMainPlaybackOnClipEnd(withUpdatedOverlays, expectedKey, tickRandSeed);
              }
            } else {
              delete deckStallSecRef.current[expectedKey];
            }
            const nextAdTime =
              isSwfOrImageAd
                ? (ch.everyNMinTime || 0) + 1
                : isAdAudioOnlyBlack
                ? ch.everyNMinTime || 0
                : realVideoSec !== null
                ? realVideoSec
                : isWaitingForDecoder
                ? ch.everyNMinTime || 0
                : (ch.everyNMinTime || 0) + 1;
            const adDur = Math.max(1, adClip.duration || (isImageUrl(adUrl, adClip.fileName || adClip.title) ? 15 : 30));
            const isDeckMatchAndNearEof =
              activeDeckVid !== null &&
              activeDeckVid.dataset.clipKey === expectedKey &&
              Number.isFinite(activeDeckVid.duration) &&
              activeDeckVid.duration > 1 &&
              !activeDeckVid.seeking &&
              activeDeckVid.currentTime >= activeDeckVid.duration - 0.12;
            const shouldAdvanceAd = isSwfOrImageAd
              ? nextAdTime >= adDur
              : Boolean(activeDeckVid?.ended) ||
                isDeckMatchAndNearEof ||
                (Boolean(activeDeckVid?.error) && !isWaitingForDecoder && nextAdTime >= adDur);
            if (shouldAdvanceAd) {
              delete deckStallSecRef.current[expectedKey];
              return advanceMainPlaybackOnClipEnd(withUpdatedOverlays, expectedKey, tickRandSeed);
            }
            return {
              ...withUpdatedOverlays,
              everyNMinTime: nextAdTime,
            };
          }

          // While News Card Playout is actively ON AIR (and not interrupted by Ad/Program),
          // keep BOTH Main Playlist AND Scheduled Program Playlist strictly PAUSED in backend!
          if (ch.newsCardPlayout?.active && !ch.newsCardPlayout?.pausedAtMs) {
            if (videoElementRef.current && !videoElementRef.current.paused) {
              videoElementRef.current.pause();
              videoElementRef.current.muted = true;
            }
            if (programVideoRef.current && !programVideoRef.current.paused) {
              programVideoRef.current.pause();
              programVideoRef.current.muted = true;
            }
            return withUpdatedOverlays;
          }

          if (ch.activeProgramId) {
            const activeProg = (ch.scheduledPrograms || []).find(
              (p) => p.id === ch.activeProgramId
            );
            const progClip = activeProg?.playlist[ch.activeProgramClipIndex || 0];
            if (!activeProg || activeProg.enabled === false || !progClip || progClip.enabled === false) {
              return advanceMainPlaybackOnClipEnd(withUpdatedOverlays, expectedKey, tickRandSeed);
            }
            const progUrl = progClip?.url || progClip?.videoUrl || '';
            const isSwfOrImageProg =
              swfEngine.isSwfUrl(progUrl, progClip?.fileName || progClip?.title) ||
              isImageUrl(progUrl, progClip?.fileName || progClip?.title);
            const progQualityFrames =
              activeDeckVid && typeof (activeDeckVid as any).getVideoPlaybackQuality === 'function'
                ? (activeDeckVid as any).getVideoPlaybackQuality()?.totalVideoFrames
                : undefined;
            const isProgAudioOnlyBlack =
              !isSwfOrImageProg &&
              isVideoDeckAudioOnlyBlack(
                activeDeckVid
                  ? {
                      readyState: activeDeckVid.readyState,
                      videoWidth: activeDeckVid.videoWidth,
                      videoHeight: activeDeckVid.videoHeight,
                      hasSrcObject: Boolean((activeDeckVid as any).srcObject),
                      currentTime: activeDeckVid.currentTime,
                      totalVideoFrames: progQualityFrames,
                    }
                  : null
              );
            if (isProgAudioOnlyBlack && activeDeckVid) {
              activeDeckVid.muted = true;
              activeDeckVid.dataset.audioOnlyBlack = 'true';
            }
            const progHasDecodedFrames = Boolean(
              activeDeckVid &&
                !isProgAudioOnlyBlack &&
                activeDeckVid.videoWidth > 0 &&
                activeDeckVid.videoHeight > 0 &&
                activeDeckVid.readyState >= 2 &&
                (typeof progQualityFrames === 'number' ? progQualityFrames > 0 : activeDeckVid.currentTime > 0.25)
            );
            const progPrevTime = Number(activeDeckVid?.dataset.lastWatchTime || '-1');
            const isProgFrozenNoProgress = Boolean(
              !isSwfOrImageProg &&
                activeDeckVid &&
                !activeDeckVid.error &&
                !activeDeckVid.paused &&
                !activeDeckVid.seeking &&
                activeDeckVid.readyState >= 2 &&
                !progHasDecodedFrames &&
                Math.abs((activeDeckVid.currentTime || 0) - progPrevTime) < 0.04
            );
            if (activeDeckVid) {
              activeDeckVid.dataset.lastWatchTime = String(activeDeckVid.currentTime || 0);
            }
            const isWaitingForDecoder =
              !isSwfOrImageProg &&
              (Boolean(progClip?.isTranscoding) ||
                isProgAudioOnlyBlack ||
                isProgFrozenNoProgress ||
                Boolean(activeDeckVid && !activeDeckVid.error && activeDeckVid.readyState < 2));
            const isProgDecoderBlocked =
              !isSwfOrImageProg &&
              Boolean(activeDeckVid) &&
              (isWaitingForDecoder || Boolean(activeDeckVid?.error));
            if (isProgDecoderBlocked && activeDeckVid) {
              const secStalled = (deckStallSecRef.current[expectedKey] || 0) + 1;
              deckStallSecRef.current[expectedKey] = secStalled;
              const isProgUploading =
                activeDeckVid.dataset.recoveringClipKey === expectedKey ||
                Boolean(activeDeckVid.dataset.uploadingForClip);
              const isProgVlcLoading =
                activeDeckVid.dataset.triedVlcStream === 'true' && !activeDeckVid.error && !isProgAudioOnlyBlack;
              const action = evaluateUnplayableDeckAction({
                hasError: Boolean(activeDeckVid.error),
                isAudioOnlyBlack: isProgAudioOnlyBlack,
                triedVlcStream: activeDeckVid.dataset.triedVlcStream === 'true',
                stallSec: secStalled,
                isRecovering: isProgUploading,
                isVlcTranscodeLoading: isProgVlcLoading,
                hasDecodedVideoFrame: progHasDecodedFrames,
                isFrozenNoProgress: isProgFrozenNoProgress,
              });
              if (action.triggerFallback) {
                setTimeout(() => handleDeckUnplayableFallback(activeDeckVid, 'prog', progClip), 0);
              } else if (action.skipImmediately) {
                delete deckStallSecRef.current[expectedKey];
                activeDeckVid.pause();
                activeDeckVid.muted = true;
                return advanceMainPlaybackOnClipEnd(withUpdatedOverlays, expectedKey, tickRandSeed);
              }
            } else {
              delete deckStallSecRef.current[expectedKey];
            }
            const nextProgTime =
              isSwfOrImageProg
                ? (ch.activeProgramTime || 0) + 1
                : isProgAudioOnlyBlack
                ? ch.activeProgramTime || 0
                : realVideoSec !== null
                ? realVideoSec
                : isWaitingForDecoder
                ? ch.activeProgramTime || 0
                : (ch.activeProgramTime || 0) + 1;
            const progClipDur = Math.max(1, progClip?.duration || 180);
            const isProgDeckNearEof =
              activeDeckVid !== null &&
              activeDeckVid.dataset.clipKey === expectedKey &&
              Number.isFinite(activeDeckVid.duration) &&
              activeDeckVid.duration > 1 &&
              !activeDeckVid.seeking &&
              activeDeckVid.currentTime >= activeDeckVid.duration - 0.12;
            const shouldAdvanceProg = isSwfOrImageProg
              ? nextProgTime >= progClipDur
              : Boolean(activeDeckVid?.ended) ||
                isProgDeckNearEof ||
                (Boolean(activeDeckVid?.error) && !isWaitingForDecoder && nextProgTime >= progClipDur);
            if (shouldAdvanceProg) {
              delete deckStallSecRef.current[expectedKey];
              return advanceMainPlaybackOnClipEnd(withUpdatedOverlays, expectedKey, tickRandSeed);
            }
            return {
              ...withUpdatedOverlays,
              activeProgramTime: nextProgTime,
            };
          }

          if (ch.liveInput?.active) {
            if (videoElementRef.current && !videoElementRef.current.paused) {
              videoElementRef.current.pause();
              videoElementRef.current.muted = true;
            }
            if (programVideoRef.current && !programVideoRef.current.paused) {
              programVideoRef.current.pause();
              programVideoRef.current.muted = true;
            }
            return withUpdatedOverlays;
          }

          // While News Card Playout is ON AIR (and not interrupted by Ad/Program), keep Main Playlist strictly PAUSED in backend!
          if (ch.newsCardPlayout?.active) {
            if (videoElementRef.current && !videoElementRef.current.paused) {
              videoElementRef.current.pause();
              videoElementRef.current.muted = true;
            }
            if (programVideoRef.current && !programVideoRef.current.paused) {
              programVideoRef.current.pause();
              programVideoRef.current.muted = true;
            }
            return withUpdatedOverlays;
          }

          if (ch.playlist.length === 0) {
            return withUpdatedOverlays;
          }

          const activeMainClip = ch.playlist[ch.currentClipIndex];
          if (!activeMainClip || activeMainClip.enabled === false) {
            return advanceMainPlaybackOnClipEnd(withUpdatedOverlays, expectedKey, tickRandSeed);
          }
          const mainUrl = activeMainClip?.url || activeMainClip?.videoUrl || '';
          const isSwfOrImageMain =
            swfEngine.isSwfUrl(mainUrl, activeMainClip?.fileName || activeMainClip?.title) ||
            isImageUrl(mainUrl, activeMainClip?.fileName || activeMainClip?.title);
          const mainQualityFrames =
            activeDeckVid && typeof (activeDeckVid as any).getVideoPlaybackQuality === 'function'
              ? (activeDeckVid as any).getVideoPlaybackQuality()?.totalVideoFrames
              : undefined;
          const isMainAudioOnlyBlack =
            !isSwfOrImageMain &&
            isVideoDeckAudioOnlyBlack(
              activeDeckVid
                ? {
                    readyState: activeDeckVid.readyState,
                    videoWidth: activeDeckVid.videoWidth,
                    videoHeight: activeDeckVid.videoHeight,
                    hasSrcObject: Boolean((activeDeckVid as any).srcObject),
                    currentTime: activeDeckVid.currentTime,
                    totalVideoFrames: mainQualityFrames,
                  }
                : null
            );
          if (isMainAudioOnlyBlack && activeDeckVid) {
            activeDeckVid.muted = true;
            activeDeckVid.dataset.audioOnlyBlack = 'true';
          }
          const mainHasDecodedFrames = Boolean(
            activeDeckVid &&
              !isMainAudioOnlyBlack &&
              activeDeckVid.videoWidth > 0 &&
              activeDeckVid.videoHeight > 0 &&
              activeDeckVid.readyState >= 2 &&
              (typeof mainQualityFrames === 'number' ? mainQualityFrames > 0 : activeDeckVid.currentTime > 0.25)
          );
          const mainPrevTime = Number(activeDeckVid?.dataset.lastWatchTime || '-1');
          const isMainFrozenNoProgress = Boolean(
            !isSwfOrImageMain &&
              activeDeckVid &&
              !activeDeckVid.error &&
              !activeDeckVid.paused &&
              !activeDeckVid.seeking &&
              activeDeckVid.readyState >= 2 &&
              !mainHasDecodedFrames &&
              Math.abs((activeDeckVid.currentTime || 0) - mainPrevTime) < 0.04
          );
          if (activeDeckVid) {
            activeDeckVid.dataset.lastWatchTime = String(activeDeckVid.currentTime || 0);
          }
          const isWaitingForDecoder =
            !isSwfOrImageMain &&
            (Boolean(activeMainClip?.isTranscoding) ||
              isMainAudioOnlyBlack ||
              isMainFrozenNoProgress ||
              Boolean(activeDeckVid && !activeDeckVid.error && activeDeckVid.readyState < 2));
          const isMainDecoderBlocked =
            !isSwfOrImageMain &&
            Boolean(activeDeckVid) &&
            (isWaitingForDecoder || Boolean(activeDeckVid?.error));
          if (isMainDecoderBlocked && activeDeckVid) {
            const secStalled = (deckStallSecRef.current[expectedKey] || 0) + 1;
            deckStallSecRef.current[expectedKey] = secStalled;
            const isMainUploading =
              activeDeckVid.dataset.recoveringClipKey === expectedKey ||
              Boolean(activeDeckVid.dataset.uploadingForClip);
            const isMainVlcLoading =
              activeDeckVid.dataset.triedVlcStream === 'true' && !activeDeckVid.error && !isMainAudioOnlyBlack;
            const action = evaluateUnplayableDeckAction({
              hasError: Boolean(activeDeckVid.error),
              isAudioOnlyBlack: isMainAudioOnlyBlack,
              triedVlcStream: activeDeckVid.dataset.triedVlcStream === 'true',
              stallSec: secStalled,
              isRecovering: isMainUploading,
              isVlcTranscodeLoading: isMainVlcLoading,
              hasDecodedVideoFrame: mainHasDecodedFrames,
              isFrozenNoProgress: isMainFrozenNoProgress,
            });
            if (action.triggerFallback) {
              setTimeout(() => handleDeckUnplayableFallback(activeDeckVid, 'main', activeMainClip), 0);
            } else if (action.skipImmediately) {
              delete deckStallSecRef.current[expectedKey];
              activeDeckVid.pause();
              activeDeckVid.muted = true;
              return advanceMainPlaybackOnClipEnd(withUpdatedOverlays, expectedKey, tickRandSeed);
            }
          } else {
            delete deckStallSecRef.current[expectedKey];
          }
          const nextMainTime =
            isSwfOrImageMain
              ? (ch.currentTime || 0) + 1
              : isMainAudioOnlyBlack
              ? ch.currentTime || 0
              : realVideoSec !== null
              ? realVideoSec
              : isWaitingForDecoder
              ? ch.currentTime || 0
              : ch.currentTime + 1;
          const mainClipDur = Math.max(1, activeMainClip?.duration || 180);
          const isMainDeckNearEof =
            activeDeckVid !== null &&
            activeDeckVid.dataset.clipKey === expectedKey &&
            Number.isFinite(activeDeckVid.duration) &&
            activeDeckVid.duration > 1 &&
            !activeDeckVid.seeking &&
            activeDeckVid.currentTime >= activeDeckVid.duration - 0.12;
          const shouldAdvanceMain = isSwfOrImageMain
            ? nextMainTime >= mainClipDur
            : Boolean(activeDeckVid?.ended) ||
              isMainDeckNearEof ||
              (Boolean(activeDeckVid?.error) && !isWaitingForDecoder && nextMainTime >= mainClipDur);
          if (shouldAdvanceMain) {
            delete deckStallSecRef.current[expectedKey];
            return advanceMainPlaybackOnClipEnd(withUpdatedOverlays, expectedKey, tickRandSeed);
          }

          return {
            ...withUpdatedOverlays,
            currentTime: nextMainTime,
          };
        })
      );
    }, 1000);
    return () => clearInterval(timer);
  }, [everyNMinEnabled, everyNMinInterval]);

  // Update Live Input Config (M3U8/HLS Stream, USB Camera + Chroma Scene Studio, YouTube Video/Live/Playlist, Every N Min Ads toggle)
  const handleUpdateLiveInput = (partial: Partial<LiveInputConfig>) => {
    if (partial.active) {
      hasUserInteractedRef.current = true;
    }
    const pausedMainFromDeck = captureDeckPausedTimeSec(videoElementRef.current, 0);
    setChannels((prev) =>
      prev.map((c) => {
        const currentLive: LiveInputConfig = c.liveInput || {
          active: false,
          sourceType: 'm3u8',
          streamUrl: '',
          playEveryMinAdsOnLive: true,
          volume: 100,
          muted: false,
          youtubeQueue: [],
          youtubeQueueIndex: 0,
          youtubeLoop: true,
        };
        const nextLive = { ...currentLive, ...partial };
        const turningLiveOn = Boolean(partial.active) && !currentLive.active;
        const safeMainTime = pausedMainFromDeck > 0 ? pausedMainFromDeck : c.currentTime || 0;
        const nextSavedMain = turningLiveOn
          ? c.savedMainPlaybackState || {
              clipIndex: c.currentClipIndex,
              currentTime: safeMainTime,
            }
          : c.savedMainPlaybackState;
        return {
          ...c,
          status: nextLive.active ? 'PLAYING' : c.status,
          savedMainPlaybackState: nextSavedMain,
          ...(turningLiveOn ? { activeEveryNMinAd: null, everyNMinQueue: [], activeProgramId: null } : {}),
          ...(nextLive.active && c.newsCardPlayout?.active
            ? {
                newsCardPlayout: {
                  ...c.newsCardPlayout,
                  active: false,
                  isPlaying: false,
                },
              }
            : {}),
          liveInput: nextLive,
        };
      })
    );
  };

  // Auto-advance sequential YouTube Video / Playlist Queue when active item finishes
  const handleAdvanceYouTubeQueue = (expectedVideoId?: string, expectedCycle?: number) => {
    setChannels((prev) =>
      prev.map((c) => {
        const live = c.liveInput;
        if (!live?.active || live.sourceType !== 'youtube') return c;
        const queue = Array.isArray(live.youtubeQueue) ? live.youtubeQueue : [];
        const curIdx = live.youtubeQueueIndex || 0;
        const curItem = queue[curIdx];
        if (expectedVideoId && curItem?.videoId && curItem.videoId !== expectedVideoId) {
          return c;
        }
        if (
          typeof expectedCycle === 'number' &&
          typeof live.youtubeCycle === 'number' &&
          live.youtubeCycle !== expectedCycle
        ) {
          return c;
        }
        const loopPlaylist = live.youtubeLoop !== false;
        const step = advanceYouTubeQueueIndex(queue, curIdx, loopPlaylist);
        if (step.shouldStop) {
          return {
            ...c,
            liveInput: {
              ...live,
              active: false,
              youtubeQueueIndex: 0,
            },
            status: c.playlist.length > 0 || Boolean(c.activeProgramId) ? 'PLAYING' : 'STOPPED',
          };
        }
        return {
          ...c,
          status: 'PLAYING',
          liveInput: {
            ...live,
            youtubeQueueIndex: step.nextIndex,
            youtubeCycle: Date.now(),
          },
        };
      })
    );
  };

  // Helper to immediately bind a live MediaStream to the live broadcast video element
  const attachLiveStreamToVideoElement = (stream: MediaStream) => {
    const el = liveVideoRef.current || videoElementRef.current;
    if (!el) return;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    delete el.dataset.clipKey;
    delete el.dataset.targetResumeSec;
    delete el.dataset.isSeekingResume;
    el.pause();
    el.removeAttribute('src');
    el.srcObject = stream;
    el.muted = Boolean(
      channel.liveInput?.muted || shouldMuteStudioDeckElement(el, channel.transmission.audio)
    );
    const tryPlay = () => {
      el.play().catch(() => {
        el.muted = true;
        el.play().catch(() => {});
      });
    };
    el.onloadedmetadata = tryPlay;
    tryPlay();
  };

  // Start Live Camera / USB HDMI Capture Card (progressive constraints -> instant GPU display & audio)
  const handleStartCameraCapture = async (
    deviceId?: string,
    keepNewsCardActive: boolean = false
  ) => {
    hasUserInteractedRef.current = true;
    broadcastAudio.init();
    masterBroadcastBus.unlockAudio();
    stopFallbackCaptureStream();
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    cameraStreamIsHardwareRef.current = false;

    const requestedDeviceId = deviceId || undefined;
    let stream: MediaStream | null = null;
    let isHw = false;
    if (navigator.mediaDevices?.getUserMedia) {
      const broadcastAudioConstraints: MediaTrackConstraints = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 2 },
        sampleRate: { ideal: 48000 },
      };
      const attempts: MediaStreamConstraints[] = requestedDeviceId
        ? [
            {
              video: {
                deviceId: { ideal: requestedDeviceId },
                width: { ideal: 1280, max: 1920 },
                height: { ideal: 720, max: 1080 },
                frameRate: { ideal: 30, max: 30 },
              },
              audio: broadcastAudioConstraints,
            },
            {
              video: { deviceId: { ideal: requestedDeviceId }, frameRate: { ideal: 30 } },
              audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
            },
            { video: { deviceId: { ideal: requestedDeviceId } }, audio: true },
            { video: { deviceId: { ideal: requestedDeviceId } }, audio: false },
            { video: true, audio: true },
            { video: true, audio: false },
          ]
        : [
            {
              video: {
                width: { ideal: 1280, max: 1920 },
                height: { ideal: 720, max: 1080 },
                frameRate: { ideal: 30, max: 30 },
              },
              audio: broadcastAudioConstraints,
            },
            {
              video: { frameRate: { ideal: 30 } },
              audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
            },
            { video: true, audio: true },
            { video: true, audio: false },
          ];
      for (const constraints of attempts) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
          if (stream && stream.getVideoTracks().length > 0) {
            isHw = true;
            break;
          }
        } catch {}
      }
    }

    if (!stream) {
      stream = createLiveBroadcastCaptureStream('camera', requestedDeviceId);
      isHw = false;
    }

    cameraStreamRef.current = stream;
    cameraStreamDeviceIdRef.current = requestedDeviceId;
    cameraStreamIsHardwareRef.current = isHw;
    setActiveCameraStream(stream);
    setLiveCameraActive(true);
    attachLiveStreamToVideoElement(stream);

    masterBroadcastBus.updateSnapshot({
      channel: channelRef.current,
      activeVideoElement: getActiveDeckVideoElement(channelRef.current),
      mainVideoElement: videoElementRef.current,
      programVideoElement: programVideoRef.current,
      adVideoElement: adVideoRef.current,
      liveVideoElement: liveVideoRef.current,
      overlayVideoElement: overlayVideoRef.current,
      topOverlayVideoElement: topOverlayVideoRef.current,
      lShapeVideoElement: lShapeVideoRef.current,
      newsCardVideoElement: newsCardVideoRef.current,
      newsCardBgmElement: newsCardBgmAudioRef.current,
      cameraStream: stream,
    });

    if (!keepNewsCardActive) {
      handleUpdateLiveInput({
        active: true,
        sourceType: 'camera',
        cameraDeviceId: requestedDeviceId,
      });
    }
  };

  // Stop any active Live Input
  const handleStopLiveInput = () => {
    stopFallbackCaptureStream();
    liveSceneCompositor.stopAll();
    youtubeCurrentTimeRef.current = 0;
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    cameraStreamDeviceIdRef.current = undefined;
    cameraStreamIsHardwareRef.current = false;
    setActiveCameraStream(null);
    if (liveVideoRef.current && liveVideoRef.current.srcObject) {
      liveVideoRef.current.srcObject = null;
    }
    if (videoElementRef.current && videoElementRef.current.srcObject) {
      videoElementRef.current.srcObject = null;
    }
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setLiveCameraActive(false);
    setChannels((prev) =>
      prev.map((c) => {
        const savedMain = c.savedMainPlaybackState;
        const restoredIdx =
          savedMain && c.playlist.length > 0
            ? Math.max(0, Math.min(c.playlist.length - 1, savedMain.clipIndex))
            : c.currentClipIndex;
        const restoredTime = savedMain ? savedMain.currentTime : c.currentTime;
        if (savedMain && restoredTime > 0.05) {
          pendingResumeSeekRef.current = restoredTime;
        }
        return {
          ...c,
          liveCameraActive: false,
          liveInput: c.liveInput ? { ...c.liveInput, active: false } : undefined,
          currentClipIndex: restoredIdx,
          currentTime: restoredTime,
          savedMainPlaybackState: null,
          status: c.playlist.length > 0 || Boolean(c.activeProgramId) ? 'PLAYING' : 'STOPPED',
        } as any;
      })
    );
  };

  // Toggle Live Camera Input
  const handleToggleLiveCamera = async () => {
    if (liveCameraActive || channel.liveInput?.active) {
      handleStopLiveInput();
    } else {
      await handleStartCameraCapture();
    }
  };

  // Import local videos, SWF files, or folders into Main Playlist (O(1) instant + coalesced background probes for 5,000+ videos)
  const handleImportVideos = (
    channelId: number,
    files: FileList | File[],
    folderName?: string
  ) => {
    hasUserInteractedRef.current = true;
    const fileArr = folderName
      ? filterFolderVideoAndSwfFiles(files)
      : Array.from(files || []);
    if (fileArr.length === 0) return;

    const batchTs = Date.now();
    const candidateItems = buildFastPlaylistItems(fileArr, {
      batchTimestamp: batchTs,
      folderName,
      extractFolder: extractFolderName,
      computeVaultId: computeVaultIdForFile,
      registerBlobUrl: registerLiveMediaInVault,
    });

    // Duplicate detection on single/small imports (preserves intentional 5,000-file folder workflows cleanly)
    const currentChannel = channels.find((c) => c.id === channelId);
    const dupReport =
      currentChannel && candidateItems.length <= 200
        ? findDuplicatePlaylistItems(currentChannel.playlist, candidateItems)
        : { uniqueItems: candidateItems, duplicates: [] };

    if (dupReport.duplicates.length > 0) {
      const sampleNames = dupReport.duplicates
        .slice(0, 3)
        .map((d) => d.candidate.title || d.candidate.fileName || 'file')
        .join(', ');
      setDuplicateImportNotice(
        `Skipped ${dupReport.duplicates.length} duplicate item(s) already in playlist (${sampleNames}${
          dupReport.duplicates.length > 3 ? '…' : ''
        }).`
      );
      window.setTimeout(() => setDuplicateImportNotice(null), 5000);
    }

    const newItems = dupReport.uniqueItems;
    if (newItems.length === 0) return;

    const totalCount = newItems.length;
    newItems.forEach((it, idx) => {
      if (it.file && shouldEagerVaultSaveOnImport(idx, totalCount, it.file.size)) {
        saveMediaToOfflineVault(it.file, it.vaultId).catch(() => {});
      }
    });

    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        const wasEmpty = c.playlist.length === 0;
        return {
          ...c,
          status: 'PLAYING',
          currentClipIndex: wasEmpty ? 0 : c.currentClipIndex,
          currentTime: wasEmpty ? 0 : c.currentTime,
          playlist: [...c.playlist, ...newItems],
        };
      })
    );

    const deferredPersistenceItems: PlaylistItem[] = [];

    const queue = createMediaBatchQueue<PlaylistItem>({
      concurrency: 2,
      flushIntervalMs: 350,
      getId: (it) => it.id,
      worker: async (item, idx) => {
        if (!item.file || !item.url) return null;
        const eagerUpload = shouldEagerUploadOnImport(
          item.fileName || item.title,
          idx,
          totalCount,
          item.file.size
        );
        const res = await probeMediaFileDuration(
          item.file,
          item.url,
          idx < 3
            ? (localDuration) => {
                setChannels((prev) =>
                  prev.map((c) =>
                    c.id === channelId
                      ? {
                          ...c,
                          playlist: c.playlist.map((it) =>
                            it.id === item.id
                              ? { ...it, duration: localDuration, isTranscoding: false }
                              : it
                          ),
                        }
                      : c
                  )
                );
              }
            : undefined,
          {
            skipBackendUpload: !eagerUpload,
            skipOfflineVault: true,
          }
        );
        if (
          !res.serverUrl &&
          shouldPersistInBackgroundUpload(item.file.size, Boolean((item as any).serverUrl))
        ) {
          deferredPersistenceItems.push(item);
        }
        return {
          duration: res.duration,
          ...(res.transcoded && res.serverUrl
            ? { url: res.serverUrl, videoUrl: res.serverUrl }
            : {}),
          ...(res.serverUrl ? { serverUrl: res.serverUrl } : {}),
          ...(res.vaultId ? { vaultId: res.vaultId } : {}),
          ...(res.folderName ? { folderName: res.folderName } : {}),
          ...(res.mediaInfo ? { mediaInfo: res.mediaInfo } : {}),
          isTranscoding: false,
        };
      },
      onFlush: (patches) => {
        if (patches.size === 0) return;
        setChannels((prev) =>
          prev.map((c) =>
            c.id === channelId
              ? {
                  ...c,
                  playlist: c.playlist.map((it) => {
                    const p = patches.get(it.id);
                    if (!p) return it;
                    return {
                      ...it,
                      duration: p.duration ?? it.duration,
                      url: p.url || (it.url?.startsWith('blob:') ? it.url : p.serverUrl || it.url),
                      videoUrl:
                        p.videoUrl ||
                        (it.videoUrl?.startsWith('blob:') ? it.videoUrl : p.serverUrl || it.videoUrl),
                      serverUrl: p.serverUrl || (it as any).serverUrl,
                      vaultId: p.vaultId || it.vaultId,
                      folderName: it.folderName || p.folderName,
                      mediaInfo: (p as any).mediaInfo || it.mediaInfo,
                      isTranscoding: false,
                    } as PlaylistItem;
                  }),
                }
              : c
          )
        );
      },
      onComplete: () => {
        if (deferredPersistenceItems.length === 0) return;
        // Gentle concurrency-1 background disk persistence so >50MB movies and all folder clips #3..#N
        // survive Windows system off/on and software restarts without ever blocking playback!
        const persistQueue = createMediaBatchQueue<PlaylistItem>({
          concurrency: 1,
          flushIntervalMs: 600,
          getId: (it) => it.id,
          worker: async (item) => {
            if (!item.file) return null;
            const up = await uploadMediaFileToBackend(item.file);
            if (!up.url) return null;
            if (item.vaultId) {
              updateVaultRecordServerUrl(item.vaultId, up.url).catch(() => {});
            }
            const mediaInfo = up.mediaInfo || (await probeMediaUrlOnServer(up.url).catch(() => null));
            return {
              serverUrl: up.url,
              ...(up.duration && up.duration > 0 ? { duration: up.duration } : {}),
              ...(up.transcoded ? { url: up.url, videoUrl: up.url } : {}),
              ...(mediaInfo ? { mediaInfo } : {}),
              isTranscoding: false,
            };
          },
          onFlush: (patches) => {
            if (patches.size === 0) return;
            setChannels((prev) =>
              prev.map((c) =>
                c.id === channelId
                  ? {
                      ...c,
                      playlist: c.playlist.map((it) => {
                        const p = patches.get(it.id);
                        if (!p) return it;
                        return {
                          ...it,
                          duration: p.duration ?? it.duration,
                          url: p.url || (it.url?.startsWith('blob:') ? it.url : p.serverUrl || it.url),
                          videoUrl:
                            p.videoUrl ||
                            (it.videoUrl?.startsWith('blob:') ? it.videoUrl : p.serverUrl || it.videoUrl),
                          serverUrl: p.serverUrl || (it as any).serverUrl,
                          mediaInfo: (p as any).mediaInfo || it.mediaInfo,
                          isTranscoding: false,
                        } as PlaylistItem;
                      }),
                    }
                  : c
              )
            );
          },
        });
        persistQueue.enqueue(deferredPersistenceItems);
      },
    });
    queue.enqueue(newItems);
  };

  // Native Windows Zero-Copy File & Folder Import: streams directly from local disk via /api/media/local-file?id=...
  // Persists permanently in data/media_registry.json across Windows power-off / reboot / software restart!
  const handleImportNativeVideos = (
    channelId: number,
    nativeFiles: NativePickedFile[],
    folderName?: string
  ) => {
    hasUserInteractedRef.current = true;
    if (!nativeFiles || nativeFiles.length === 0) return;

    const newItems = buildPlaylistItemsFromNativePickedFiles(nativeFiles, {
      idPrefix: 'vid',
      category: 'PROGRAM',
      fallbackFolderName: folderName,
      batchTimestamp: Date.now(),
    });

    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        const wasEmpty = c.playlist.length === 0;
        return {
          ...c,
          status: 'PLAYING',
          currentClipIndex: wasEmpty ? 0 : c.currentClipIndex,
          currentTime: wasEmpty ? 0 : c.currentTime,
          playlist: [...c.playlist, ...newItems],
        };
      })
    );

    const probeQueue = createMediaBatchQueue<PlaylistItem>({
      concurrency: 2,
      flushIntervalMs: 400,
      getId: (it) => it.id,
      worker: async (item) => {
        if (!item.url || isImageUrl(item.url) || item.fileName?.toLowerCase().endsWith('.swf')) {
          return null;
        }
        const realDur = await probePersistedUrlDuration(item.url, item.duration || 30);
        return realDur && realDur !== item.duration ? { duration: realDur } : null;
      },
      onFlush: (patches) => {
        if (patches.size === 0) return;
        setChannels((prev) =>
          prev.map((c) =>
            c.id === channelId
              ? {
                  ...c,
                  playlist: c.playlist.map((it) => {
                    const p = patches.get(it.id);
                    return p ? { ...it, duration: p.duration ?? it.duration } : it;
                  }),
                }
              : c
          )
        );
      },
    });
    probeQueue.enqueue(newItems);
  };

  // Track live On-Air Played Hours counter while channel is PLAYING
  useEffect(() => {
    if (channel.status !== 'PLAYING') return;
    const timer = window.setInterval(() => {
      setChannelOnAirSeconds((prev) => {
        const next = prev + 1;
        try {
          localStorage.setItem('ashoka_on_air_seconds_v15', String(next));
        } catch {}
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [channel.status]);

  // Immediately START channel playout
  const handleStartChannel = (channelId: number) => {
    hasUserInteractedRef.current = true;
    setChannels((prev) =>
      prev.map((c) => (c.id === channelId ? { ...c, status: 'PLAYING' } : c))
    );
    const vid = getActiveDeckVideoElement(channel);
    if (vid && (vid.src || (vid as any).srcObject) && vid.paused) {
      vid.play().catch(() => {
        vid.muted = true;
        vid.play().catch(() => {});
      });
    }
  };

  // Immediately STOP / TURN OFF channel playout
  const handleStopChannel = (channelId: number) => {
    setChannels((prev) =>
      prev.map((c) =>
        c.id === channelId
          ? {
              ...c,
              status: 'STOPPED',
              activeEveryNMinAd: null,
              everyNMinQueue: [],
            }
          : c
      )
    );
    videoElementRef.current?.pause();
    programVideoRef.current?.pause();
    adVideoRef.current?.pause();
    newsCardVideoRef.current?.pause();
    newsCardBgmAudioRef.current?.pause();
  };

  // Reset Software (only called after user clicks Confirm in top bar confirmation overlay)
  // Preserves active License while resetting channels, playlists, programs, ads, and overlays
  const handleResetSoftware = async () => {
    [
      videoElementRef.current,
      programVideoRef.current,
      adVideoRef.current,
      newsCardVideoRef.current,
    ].forEach((el) => {
      if (el) {
        el.pause();
        el.removeAttribute('src');
        delete el.dataset.clipKey;
        delete el.dataset.clipBaseId;
        delete el.dataset.loadedUrl;
        delete el.dataset.isSeekingResume;
        delete el.dataset.targetResumeSec;
        delete el.dataset.cardKey;
      }
    });
    if (newsCardBgmAudioRef.current) {
      newsCardBgmAudioRef.current.pause();
      newsCardBgmAudioRef.current.removeAttribute('src');
      delete newsCardBgmAudioRef.current.dataset.bgmUrl;
    }
    if (overlayVideoRef.current) {
      overlayVideoRef.current.pause();
      overlayVideoRef.current.removeAttribute('src');
      delete overlayVideoRef.current.dataset.ovKey;
    }
    if (topOverlayVideoRef.current) {
      topOverlayVideoRef.current.pause();
      topOverlayVideoRef.current.removeAttribute('src');
      delete topOverlayVideoRef.current.dataset.ovKey;
    }
    if (lShapeVideoRef.current) {
      lShapeVideoRef.current.pause();
      lShapeVideoRef.current.removeAttribute('src');
      delete lShapeVideoRef.current.dataset.ovKey;
    }

    stopFallbackCaptureStream();
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setLiveCameraActive(false);

    const freshChannel: TVChannel = {
      ...INITIAL_CHANNELS[0],
      status: 'STOPPED',
      playlist: [],
      scheduledPrograms: [],
      everyNMinAds: [],
      activeEveryNMinAd: null,
      everyNMinQueue: [],
      activeProgramId: null,
      currentClipIndex: 0,
      currentTime: 0,
      graphics: {
        ...INITIAL_CHANNELS[0].graphics,
        demoWatermarkEnabled: !isLicensed,
        licenseRecord,
      } as any,
    };

    setChannels([freshChannel]);
    setEveryNMinEnabled(false);
    setEveryNMinCountdownSec(0);
    setChannelOnAirSeconds(0);

    try {
      localStorage.setItem('ashoka_on_air_seconds_v15', '0');
      localStorage.setItem('ashoka_playlist_playout_v15', JSON.stringify([freshChannel]));
      localStorage.setItem(
        'ashoka_playlist_meta_v15',
        JSON.stringify({
          everyNMinEnabled: false,
          everyNMinInterval: 15,
          licenseRecord,
          isLicensed,
        })
      );
    } catch {}

    await clearOfflineVaultForReset().catch(() => {});
    await saveCgBackendState(freshChannel).catch(() => {});
    await fetch('/api/playout/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    }).catch(() => {});
  };

  const handleTogglePlay = (channelId: number) => {
    broadcastAudio.init();
    masterBroadcastBus.unlockAudio();
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        if (c.playlist.length === 0 && !c.activeProgramId && !c.activeEveryNMinAd && !c.liveInput?.active) return c;
        if (c.status === 'PLAYING') {
          const deckVid = getActiveDeckVideoElement(c);
          if (c.activeEveryNMinAd) {
            return {
              ...c,
              status: 'PAUSED',
              everyNMinTime: captureDeckPausedTimeSec(deckVid, c.everyNMinTime || 0),
            };
          }
          if (c.activeProgramId) {
            return {
              ...c,
              status: 'PAUSED',
              activeProgramTime: captureDeckPausedTimeSec(deckVid, c.activeProgramTime || 0),
            };
          }
          if (!c.liveInput?.active) {
            return {
              ...c,
              status: 'PAUSED',
              currentTime: captureDeckPausedTimeSec(deckVid, c.currentTime || 0),
            };
          }
          return { ...c, status: 'PAUSED' };
        }
        return {
          ...c,
          status: 'PLAYING',
        };
      })
    );
  };

  const handleToggleMute = (channelId: number) => {
    broadcastAudio.init();
    masterBroadcastBus.unlockAudio();
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        const nextMuted = !c.transmission.audio.muted;
        try {
          syncChannelBcRef.current?.postMessage({ type: 'TOGGLE_MUTE', muted: nextMuted });
        } catch {}
        return {
          ...c,
          transmission: {
            ...c.transmission,
            audio: {
              ...c.transmission.audio,
              muted: nextMuted,
            },
          },
        };
      })
    );
  };

  const handleToggleSoftwareAudio = (channelId: number) => {
    hasUserInteractedRef.current = true;
    setAudioAutoplayBlocked(false);
    broadcastAudio.init();
    const curAudio = channelRef.current.transmission.audio;
    const isCurrentlyPgmOn =
      !curAudio.muted &&
      (typeof curAudio.softwareAudioEnabled === 'boolean'
        ? curAudio.softwareAudioEnabled
        : curAudio.audioOutputTarget !== 'display2');

    if (isCurrentlyPgmOn) {
      // Mute all audio cleanly
      try {
        syncChannelBcRef.current?.postMessage({ type: 'TOGGLE_MUTE', muted: true });
      } catch {}
      setChannels((prev) =>
        prev.map((c) => {
          if (c.id !== channelId) return c;
          return {
            ...c,
            transmission: {
              ...c.transmission,
              audio: {
                ...c.transmission.audio,
                muted: true,
                softwareAudioEnabled: false,
                display2AudioEnabled: false,
                studioPreviewMuted: true,
                audioOutputTarget: 'software',
              },
            },
          };
        })
      );
      return;
    }

    handleSetAudioOutputTarget(channelId, 'software');
  };

  const handleToggleDisplay2Audio = (channelId: number) => {
    hasUserInteractedRef.current = true;
    setAudioAutoplayBlocked(false);
    broadcastAudio.init();
    const curAudio = channelRef.current.transmission.audio;
    const isCurrentlyD2On =
      !curAudio.muted &&
      (typeof curAudio.display2AudioEnabled === 'boolean'
        ? curAudio.display2AudioEnabled
        : curAudio.audioOutputTarget === 'display2');

    if (isCurrentlyD2On) {
      // Mute 2nd Display cleanly
      try {
        syncChannelBcRef.current?.postMessage({ type: 'TOGGLE_MUTE', muted: true });
      } catch {}
      setChannels((prev) =>
        prev.map((c) => {
          if (c.id !== channelId) return c;
          return {
            ...c,
            transmission: {
              ...c.transmission,
              audio: {
                ...c.transmission.audio,
                muted: true,
                softwareAudioEnabled: false,
                display2AudioEnabled: false,
                studioPreviewMuted: true,
                audioOutputTarget: 'display2',
              },
            },
          };
        })
      );
      return;
    }

    handleSetAudioOutputTarget(channelId, 'display2');
  };

  const handleSetAudioOutputTarget = (
    channelId: number,
    target: 'both' | 'software' | 'display2'
  ) => {
    hasUserInteractedRef.current = true;
    setAudioAutoplayBlocked(false);
    broadcastAudio.init();
    // Strict exclusive audio routing (no Dual Audio): either 2nd Display OR PGM Software
    const resolvedTarget: 'software' | 'display2' =
      target === 'display2' ? 'display2' : 'software';
    const softOn = resolvedTarget === 'software';
    const d2On = resolvedTarget === 'display2';

    const nextAudioCfg = {
      ...channelRef.current.transmission.audio,
      muted: false,
      softwareAudioEnabled: softOn,
      display2AudioEnabled: d2On,
      studioPreviewMuted: !softOn,
      audioOutputTarget: resolvedTarget,
    };
    const nextChannelPreview: TVChannel = {
      ...channelRef.current,
      transmission: {
        ...channelRef.current.transmission,
        audio: nextAudioCfg,
      },
    };

    // CRITICAL: When routing to 2nd Display, tap ALL decks into WebAudio FIRST so el.muted stays false and full PCM audio flows into WebRTC!
    if (d2On) {
      masterBroadcastBus.prepareForDisplay2Audio(nextChannelPreview);
    } else {
      masterBroadcastBus.unlockAudio();
    }

    try {
      syncChannelBcRef.current?.postMessage({ type: 'TOGGLE_MUTE', muted: !d2On });
      if (d2On) {
        syncChannelBcRef.current?.postMessage({ type: 'UNLOCK_AUDIO' });
      }
    } catch {}

    const activeVid = getActiveDeckVideoElement(channelRef.current);
    if (activeVid) {
      activeVid.muted = shouldMuteStudioDeckElement(activeVid, nextAudioCfg);
      activeVid.volume = Math.max(
        0.1,
        Math.min(1, channelRef.current.transmission.audio.masterVolume ?? 0.9)
      );
      if (activeVid.paused && channelRef.current.status === 'PLAYING') {
        activeVid.play().catch(() => {});
      }
    }
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        return {
          ...c,
          transmission: {
            ...c.transmission,
            audio: {
              ...c.transmission.audio,
              muted: false,
              softwareAudioEnabled: softOn,
              display2AudioEnabled: d2On,
              studioPreviewMuted: !softOn,
              audioOutputTarget: resolvedTarget,
            },
          },
        };
      })
    );
  };

  // Immediate 1-click Start PGM Audio
  const handleStartAudioNow = (channelId: number) => {
    handleSetAudioOutputTarget(channelId, 'software');
  };

  const handleSeekVideo = (seconds: number) => {
    const vid = getActiveDeckVideoElement(channel);
    if (vid && vid.readyState >= 1 && !vid.error) {
      vid.currentTime = seconds;
    }
    setChannels((prev) =>
      prev.map((c) => {
        if (c.activeEveryNMinAd) {
          return { ...c, everyNMinTime: seconds };
        }
        if (c.activeProgramId) {
          return { ...c, activeProgramTime: seconds };
        }
        return { ...c, currentTime: seconds };
      })
    );
  };

  const handleTakeClip = (channelId: number, clipIndex: number) => {
    hasUserInteractedRef.current = true;
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        const nextPlaylist = c.playlist.map((it, idx) =>
          idx === clipIndex && it.enabled === false ? { ...it, enabled: true } : it
        );
        return {
          ...c,
          playlist: nextPlaylist,
          status: 'PLAYING',
          loopCycle: (c.loopCycle || 0) + 1,
          activeProgramId: null,
          activeEveryNMinAd: null,
          everyNMinQueue: [],
          currentClipIndex: clipIndex,
          currentTime: 0,
        };
      })
    );
  };

  // Toggle Enable / Disable for an individual file in Main Playlist (with instant backend sync)
  const handleToggleClipEnabled = (channelId: number, clipId: string, nextEnabled?: boolean) => {
    hasUserInteractedRef.current = true;
    let resolvedState = true;
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        const targetIdx = c.playlist.findIndex((it) => it.id === clipId);
        if (targetIdx === -1) return c;
        const targetClip = c.playlist[targetIdx];
        const newEnabled =
          typeof nextEnabled === 'boolean' ? nextEnabled : targetClip.enabled === false;
        resolvedState = newEnabled;

        const nextPlaylist = c.playlist.map((it, idx) =>
          idx === targetIdx ? { ...it, enabled: newEnabled } : it
        );
        const enabledIndices = nextPlaylist
          .map((it, idx) => (it && it.enabled !== false ? idx : -1))
          .filter((idx) => idx >= 0);

        const wasPlayingTarget =
          targetIdx === c.currentClipIndex && !c.activeProgramId && !c.activeEveryNMinAd;

        let nextClipIndex = c.currentClipIndex;
        let nextTime = c.currentTime;
        let nextCycle = c.loopCycle || 0;

        if (!newEnabled && wasPlayingTarget) {
          nextCycle += 1;
          nextTime = 0;
          if (enabledIndices.length > 0) {
            nextClipIndex =
              enabledIndices.find((idx) => idx > targetIdx) ?? enabledIndices[0];
          }
        } else if (newEnabled && enabledIndices.length === 1) {
          nextClipIndex = targetIdx;
          nextTime = 0;
          nextCycle += 1;
        }

        const hasAnyPlayable =
          enabledIndices.length > 0 ||
          Boolean(c.activeProgramId) ||
          Boolean(c.activeEveryNMinAd) ||
          Boolean(c.liveInput?.active);

        return {
          ...c,
          playlist: nextPlaylist,
          currentClipIndex: nextClipIndex,
          currentTime: nextTime,
          loopCycle: nextCycle,
          status: hasAnyPlayable ? 'PLAYING' : 'STOPPED',
        };
      })
    );
    fetch('/api/playout/toggle-enable', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channelId,
        scope: 'main',
        targetType: 'file',
        itemId: clipId,
        enabled: resolvedState,
      }),
    }).catch(() => {});
  };

  // Toggle Enable / Disable for an entire Folder in Main Playlist (with instant backend sync)
  const handleToggleFolderEnabled = (
    channelId: number,
    folderName: string,
    nextEnabled?: boolean
  ) => {
    hasUserInteractedRef.current = true;
    let resolvedState = true;
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        const folderClips = c.playlist.filter((it) => it.folderName === folderName);
        if (folderClips.length === 0) return c;
        const anyEnabled = folderClips.some((it) => it.enabled !== false);
        const newEnabled =
          typeof nextEnabled === 'boolean' ? nextEnabled : !anyEnabled;
        resolvedState = newEnabled;

        const nextPlaylist = c.playlist.map((it) =>
          it.folderName === folderName ? { ...it, enabled: newEnabled } : it
        );
        const enabledIndices = nextPlaylist
          .map((it, idx) => (it && it.enabled !== false ? idx : -1))
          .filter((idx) => idx >= 0);

        const currentClip = c.playlist[c.currentClipIndex];
        const wasPlayingInFolder =
          currentClip?.folderName === folderName &&
          !c.activeProgramId &&
          !c.activeEveryNMinAd;

        let nextClipIndex = c.currentClipIndex;
        let nextTime = c.currentTime;
        let nextCycle = c.loopCycle || 0;

        if (!newEnabled && wasPlayingInFolder) {
          nextCycle += 1;
          nextTime = 0;
          if (enabledIndices.length > 0) {
            nextClipIndex =
              enabledIndices.find((idx) => idx > c.currentClipIndex) ?? enabledIndices[0];
          }
        } else if (
          newEnabled &&
          (c.playlist[c.currentClipIndex]?.enabled === false || c.status === 'STOPPED')
        ) {
          const firstInFolder = nextPlaylist.findIndex(
            (it) => it.folderName === folderName && it.enabled !== false
          );
          if (firstInFolder >= 0) {
            nextClipIndex = firstInFolder;
            nextTime = 0;
            nextCycle += 1;
          }
        }

        const hasAnyPlayable =
          enabledIndices.length > 0 ||
          Boolean(c.activeProgramId) ||
          Boolean(c.activeEveryNMinAd) ||
          Boolean(c.liveInput?.active);

        return {
          ...c,
          playlist: nextPlaylist,
          currentClipIndex: nextClipIndex,
          currentTime: nextTime,
          loopCycle: nextCycle,
          status: hasAnyPlayable ? 'PLAYING' : 'STOPPED',
        };
      })
    );
    fetch('/api/playout/toggle-enable', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channelId,
        scope: 'main',
        targetType: 'folder',
        folderName,
        enabled: resolvedState,
      }),
    }).catch(() => {});
  };

  const handleSkipNext = (channelId: number) => {
    const randSeed = Math.random();
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId || c.playlist.length === 0) return c;
        return advanceMainPlaybackOnClipEnd(
          {
            ...c,
            activeEveryNMinAd: null,
            activeProgramId: null,
            loopMode: 'playlist',
          },
          undefined,
          randSeed
        );
      })
    );
  };

  const handleRemoveClip = (channelId: number, clipId: string) => {
    hasUserInteractedRef.current = true;
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        const removedIndex = c.playlist.findIndex((it) => it.id === clipId);
        if (removedIndex === -1) return c;
        const removedClip = c.playlist[removedIndex];
        const filtered = c.playlist.filter((it) => it.id !== clipId);
        const wasPlayingRemoved =
          removedIndex === c.currentClipIndex && !c.activeProgramId && !c.activeEveryNMinAd;

        if (wasPlayingRemoved || filtered.length === 0) {
          unloadMediaDeck(videoElementRef.current);
        }
        if (removedClip) {
          if (swfEngine.isSwfUrl(removedClip.url, removedClip.fileName || removedClip.title)) {
            swfEngine.destroySwf(removedClip.url);
          }
          [removedClip.url, removedClip.videoUrl].forEach((u) => {
            if (u && u.startsWith('blob:')) {
              try {
                URL.revokeObjectURL(u);
              } catch {}
            }
          });
        }

        let nextClipIndex = c.currentClipIndex;
        if (filtered.length === 0) {
          nextClipIndex = 0;
        } else if (removedIndex < c.currentClipIndex) {
          nextClipIndex = Math.max(0, c.currentClipIndex - 1);
        } else if (removedIndex === c.currentClipIndex) {
          nextClipIndex = c.currentClipIndex % filtered.length;
        } else {
          nextClipIndex = Math.min(c.currentClipIndex, filtered.length - 1);
        }

        const nextSavedMain = c.savedMainPlaybackState
          ? filtered.length === 0
            ? null
            : removedIndex < c.savedMainPlaybackState.clipIndex
            ? {
                ...c.savedMainPlaybackState,
                clipIndex: Math.max(0, c.savedMainPlaybackState.clipIndex - 1),
              }
            : removedIndex === c.savedMainPlaybackState.clipIndex
            ? {
                clipIndex: c.savedMainPlaybackState.clipIndex % filtered.length,
                currentTime: 0,
              }
            : c.savedMainPlaybackState
          : null;

        return {
          ...c,
          playlist: filtered,
          playedClipIds: (c.playedClipIds || []).filter((id) => id !== clipId),
          savedMainPlaybackState: nextSavedMain,
          loopCycle: wasPlayingRemoved ? (c.loopCycle || 0) + 1 : c.loopCycle,
          status:
            filtered.length === 0 &&
            !c.activeProgramId &&
            !c.activeEveryNMinAd &&
            !c.liveInput?.active &&
            !c.newsCardPlayout?.active
              ? 'STOPPED'
              : c.status,
          currentClipIndex: nextClipIndex,
          currentTime: filtered.length === 0 || wasPlayingRemoved ? 0 : c.currentTime,
        };
      })
    );
  };

  const handleRemoveFolder = (channelId: number, folderName: string) => {
    hasUserInteractedRef.current = true;
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        const currentClip = c.playlist[c.currentClipIndex];
        const wasInDeletedFolder = currentClip?.folderName === folderName;
        const removedBeforeCurrent = c.playlist
          .slice(0, c.currentClipIndex)
          .filter((it) => it.folderName === folderName).length;
        const removedIds = new Set(
          c.playlist.filter((it) => it.folderName === folderName).map((it) => it.id)
        );
        const filtered = c.playlist.filter((it) => it.folderName !== folderName);
        if (wasInDeletedFolder || filtered.length === 0) {
          unloadMediaDeck(videoElementRef.current);
          c.playlist
            .filter((it) => it.folderName === folderName)
            .forEach((it) => {
              if (swfEngine.isSwfUrl(it.url, it.fileName || it.title)) {
                swfEngine.destroySwf(it.url);
              }
            });
        }

        let nextClipIndex = 0;
        if (filtered.length > 0) {
          if (wasInDeletedFolder) {
            nextClipIndex = (c.currentClipIndex - removedBeforeCurrent) % filtered.length;
          } else {
            nextClipIndex = Math.max(
              0,
              Math.min(filtered.length - 1, c.currentClipIndex - removedBeforeCurrent)
            );
          }
        }

        return {
          ...c,
          playlist: filtered,
          playedClipIds: (c.playedClipIds || []).filter((id) => !removedIds.has(id)),
          savedMainPlaybackState: null,
          loopCycle: wasInDeletedFolder ? (c.loopCycle || 0) + 1 : c.loopCycle,
          status:
            filtered.length === 0 &&
            !c.activeProgramId &&
            !c.activeEveryNMinAd &&
            !c.liveInput?.active &&
            !c.newsCardPlayout?.active
              ? 'STOPPED'
              : c.status,
          currentClipIndex: nextClipIndex,
          currentTime: filtered.length === 0 || wasInDeletedFolder ? 0 : c.currentTime,
        };
      })
    );
  };

  const handleMoveClip = (channelId: number, index: number, direction: 'up' | 'down') => {
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        const target = direction === 'up' ? index - 1 : index + 1;
        if (target < 0 || target >= c.playlist.length) return c;
        const list = [...c.playlist];
        const [moved] = list.splice(index, 1);
        list.splice(target, 0, moved);
        return { ...c, playlist: list };
      })
    );
  };

  const handleSetLoopMode = (channelId: number, mode: 'off' | 'single' | 'playlist') => {
    const safeMode = mode === 'off' ? 'off' : 'playlist';
    setChannels((prev) =>
      prev.map((c) => (c.id === channelId ? { ...c, loopMode: safeMode, status: 'PLAYING' } : c))
    );
  };

  const handleToggleShuffle = (channelId: number) => {
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        const nextShuffle = !c.shuffle;
        const currentId = c.playlist[c.currentClipIndex]?.id;
        return {
          ...c,
          shuffle: nextShuffle,
          playedClipIds: nextShuffle && currentId ? [currentId] : [],
          status: c.playlist.length > 0 ? 'PLAYING' : c.status,
        };
      })
    );
  };

  const handleClearPlaylist = (channelId: number) => {
    unloadMediaDeck(videoElementRef.current);
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== channelId) return c;
        c.playlist.forEach((it) => {
          if (swfEngine.isSwfUrl(it.url, it.fileName || it.title)) {
            swfEngine.destroySwf(it.url);
          }
          [it.url, it.videoUrl].forEach((u) => {
            if (u && u.startsWith('blob:')) {
              try {
                URL.revokeObjectURL(u);
              } catch {}
            }
          });
        });
        return {
          ...c,
          playlist: [],
          playedClipIds: [],
          savedMainPlaybackState: null,
          loopCycle: (c.loopCycle || 0) + 1,
          status:
            !c.activeProgramId &&
            !c.activeEveryNMinAd &&
            !c.liveInput?.active &&
            !c.newsCardPlayout?.active
              ? 'STOPPED'
              : c.status,
          currentClipIndex: 0,
          currentTime: 0,
        };
      })
    );
  };

  const handleUpdateGraphics = (
    id: number,
    graphicsOrUpdater:
      | BottomScrollConfig
      | ((prev: BottomScrollConfig) => BottomScrollConfig)
  ) => {
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const nextGraphics =
          typeof graphicsOrUpdater === 'function'
            ? graphicsOrUpdater(c.graphics)
            : graphicsOrUpdater;
        const sanitizeLogoSlot = (logo: any) => {
          if (!logo) return logo;
          const list = Array.isArray(logo.playlist) ? logo.playlist : [];
          if (list.length === 0 && !String(logo.url || '').trim()) {
            return { ...logo, enabled: false, currentIndex: 0, url: '' };
          }
          if (list.length > 0) {
            const safeIdx = Math.max(0, Math.min(list.length - 1, logo.currentIndex || 0));
            return {
              ...logo,
              currentIndex: safeIdx,
              url: list[safeIdx]?.url || logo.url || '',
            };
          }
          return logo;
        };
        return {
          ...c,
          graphics: {
            ...nextGraphics,
            channelLogo: sanitizeLogoSlot((nextGraphics as any).channelLogo),
            sponsorLogo1: sanitizeLogoSlot((nextGraphics as any).sponsorLogo1),
            sponsorLogo2: sanitizeLogoSlot((nextGraphics as any).sponsorLogo2),
            sponsorLogo3: sanitizeLogoSlot((nextGraphics as any).sponsorLogo3),
            sponsorLogo4: sanitizeLogoSlot((nextGraphics as any).sponsorLogo4),
          },
        };
      })
    );
  };

  const handleUpdateBottomOverlay = (
    id: number,
    overlayOrUpdater:
      | OverlayBannerConfig
      | ((prev: OverlayBannerConfig) => OverlayBannerConfig)
  ) => {
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const current = c.bottomOverlay || INITIAL_CHANNELS[0].bottomOverlay!;
        const rawNext =
          typeof overlayOrUpdater === 'function'
            ? overlayOrUpdater(current)
            : overlayOrUpdater;
        const nextList = Array.isArray(rawNext.playlist) ? rawNext.playlist : [];
        const removedItems = (current.playlist || []).filter(
          (oldIt) => !nextList.some((nIt) => nIt.id === oldIt.id)
        );
        if (removedItems.length > 0 || nextList.length === 0) {
          removedItems.forEach((it) => {
            if (swfEngine.isSwfUrl(it.url, it.fileName || it.title)) {
              swfEngine.destroySwf(it.url);
            }
          });
          if (nextList.length === 0) {
            unloadMediaDeck(overlayVideoRef.current);
          }
        }
        const safeIdx =
          nextList.length > 0
            ? Math.max(0, Math.min(nextList.length - 1, rawNext.currentIndex || 0))
            : 0;
        const nextOverlay: OverlayBannerConfig = {
          ...rawNext,
          playlist: nextList,
          currentIndex: safeIdx,
          enabled: nextList.length === 0 ? false : rawNext.enabled,
          currentTime: nextList.length === 0 ? 0 : rawNext.currentTime,
        };
        return { ...c, bottomOverlay: nextOverlay };
      })
    );
  };

  const handleUpdateTopOverlay = (
    id: number,
    overlayOrUpdater:
      | OverlayBannerConfig
      | ((prev: OverlayBannerConfig) => OverlayBannerConfig)
  ) => {
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const current = c.topOverlay || INITIAL_CHANNELS[0].topOverlay!;
        const rawNext =
          typeof overlayOrUpdater === 'function'
            ? overlayOrUpdater(current)
            : overlayOrUpdater;
        const nextList = Array.isArray(rawNext.playlist) ? rawNext.playlist : [];
        const removedItems = (current.playlist || []).filter(
          (oldIt) => !nextList.some((nIt) => nIt.id === oldIt.id)
        );
        if (removedItems.length > 0 || nextList.length === 0) {
          removedItems.forEach((it) => {
            if (swfEngine.isSwfUrl(it.url, it.fileName || it.title)) {
              swfEngine.destroySwf(it.url);
            }
          });
          if (nextList.length === 0) {
            unloadMediaDeck(topOverlayVideoRef.current);
          }
        }
        const safeIdx =
          nextList.length > 0
            ? Math.max(0, Math.min(nextList.length - 1, rawNext.currentIndex || 0))
            : 0;
        const nextOverlay: OverlayBannerConfig = {
          ...rawNext,
          playlist: nextList,
          currentIndex: safeIdx,
          enabled: nextList.length === 0 ? false : rawNext.enabled,
          currentTime: nextList.length === 0 ? 0 : rawNext.currentTime,
        };
        return { ...c, topOverlay: nextOverlay };
      })
    );
  };

  const handleUpdateLShape = (
    id: number,
    lShapeOrUpdater: LShapeConfig | ((prev: LShapeConfig) => LShapeConfig)
  ) => {
    hasUserInteractedRef.current = true;
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const current = c.lShape || INITIAL_CHANNELS[0].lShape!;
        const rawNext =
          typeof lShapeOrUpdater === 'function'
            ? lShapeOrUpdater(current)
            : lShapeOrUpdater;
        const nextList = Array.isArray(rawNext.playlist) ? rawNext.playlist : [];
        const removedItems = (current.playlist || []).filter(
          (oldIt) => !nextList.some((nIt) => nIt.id === oldIt.id)
        );
        if (removedItems.length > 0 || nextList.length === 0) {
          removedItems.forEach((it) => {
            if (swfEngine.isSwfUrl(it.url, it.fileName || it.title)) {
              swfEngine.destroySwf(it.url);
            }
          });
          if (nextList.length === 0) {
            unloadMediaDeck(lShapeVideoRef.current);
          }
        }
        const safeIdx =
          nextList.length > 0
            ? Math.max(0, Math.min(nextList.length - 1, rawNext.currentIndex || 0))
            : 0;
        const nextLShape: LShapeConfig = {
          ...rawNext,
          playlist: nextList,
          currentIndex: safeIdx,
          enabled: nextList.length === 0 ? false : rawNext.enabled,
          currentTime: nextList.length === 0 ? 0 : rawNext.currentTime,
        };
        const shouldAutoPlayBackend =
          nextLShape.enabled &&
          (c.playlist.length > 0 || c.liveInput?.active || Boolean(c.newsCardPlayout?.active));
        return {
          ...c,
          lShape: nextLShape,
          status: shouldAutoPlayBackend ? 'PLAYING' : c.status,
        };
      })
    );
  };

  const handleUpdateNewsBanner = (
    id: number,
    bannerOrUpdater: NewsBannerConfig | ((prev: NewsBannerConfig) => NewsBannerConfig)
  ) => {
    hasUserInteractedRef.current = true;
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const current = mergeNewsBannerConfig(
          c.newsBanner,
          c.graphics?.channelLogo?.url || ''
        );
        const nextBanner =
          typeof bannerOrUpdater === 'function'
            ? bannerOrUpdater(current)
            : bannerOrUpdater;
        return { ...c, newsBanner: nextBanner };
      })
    );
  };

  const handleUpdateNewsCardPlayout = (
    updater:
      | NewsCardPlayoutConfig
      | ((prev: NewsCardPlayoutConfig) => NewsCardPlayoutConfig)
  ) => {
    hasUserInteractedRef.current = true;
    const pausedMainFromDeck = captureDeckPausedTimeSec(videoElementRef.current, 0);
    const pausedProgFromDeck = captureDeckPausedTimeSec(programVideoRef.current, 0);
    setChannels((prev) =>
      prev.map((c) => {
        const current = mergeNewsCardPlayoutConfig(
          c.newsCardPlayout,
          c.graphics?.channelLogo?.url || ''
        );
        const rawNext =
          typeof updater === 'function' ? updater(current) : updater;
        const nextCards = Array.isArray(rawNext.cards) ? rawNext.cards : [];
        const activeStillExists = nextCards.some((card) => card.id === rawNext.activeCardId);
        const safeIdx =
          nextCards.length > 0
            ? Math.max(0, Math.min(nextCards.length - 1, rawNext.currentIndex || 0))
            : 0;
        const nextActiveCardId =
          nextCards.length === 0
            ? null
            : activeStillExists
            ? rawNext.activeCardId
            : nextCards[safeIdx]?.id || nextCards[0]?.id || null;
        const nextActiveFlag = nextCards.length === 0 ? false : Boolean(rawNext.active);
        const nextConfig: NewsCardPlayoutConfig = {
          ...rawNext,
          cards: nextCards,
          currentIndex: safeIdx,
          activeCardId: nextActiveCardId,
          active: nextActiveFlag,
          isPlaying: nextActiveFlag ? Boolean(rawNext.isPlaying ?? true) : false,
        };

        // If the active News Card or its video/BGM was deleted, immediately unload News Card decks
        const prevActiveCard = current.cards.find((card) => card.id === current.activeCardId);
        const nextActiveCard = nextCards.find((card) => card.id === nextActiveCardId);
        const prevMediaUrl = resolveActiveNewsCardMedia(prevActiveCard).url;
        const nextMediaUrl = resolveActiveNewsCardMedia(nextActiveCard).url;
        if (!nextActiveFlag || (prevMediaUrl && prevMediaUrl !== nextMediaUrl)) {
          unloadMediaDeck(newsCardVideoRef.current);
        }
        if (!nextActiveFlag || !nextActiveCard?.bgmEnabled) {
          unloadMediaDeck(newsCardBgmAudioRef.current);
        }

        // Transition OFF -> ON: immediately pause BOTH Main Playlist AND Program Playlist in backend & save exact positions
        if (!current.active && nextActiveFlag) {
          if (videoElementRef.current && !videoElementRef.current.paused) {
            videoElementRef.current.pause();
            videoElementRef.current.muted = true;
          }
          if (programVideoRef.current && !programVideoRef.current.paused) {
            programVideoRef.current.pause();
            programVideoRef.current.muted = true;
          }
          if (adVideoRef.current && !adVideoRef.current.paused) {
            adVideoRef.current.pause();
            adVideoRef.current.muted = true;
          }
          return startNewsCardPlayoutOnChannel(
            c,
            nextConfig,
            pausedMainFromDeck,
            pausedProgFromDeck
          );
        }

        // Transition ON -> OFF: immediately resume Program Playlist (if paused) or Main Playlist from exact paused position
        if (current.active && !nextActiveFlag) {
          const stopped = stopNewsCardPlayoutOnChannel(c, nextConfig);
          if (stopped.resumeTarget === 'program' && stopped.resumeTimeSec > 0.05) {
            pendingProgResumeSeekRef.current = stopped.resumeTimeSec;
          } else if (stopped.resumeTarget === 'main' && stopped.resumeTimeSec > 0.05) {
            pendingResumeSeekRef.current = stopped.resumeTimeSec;
          }
          return stopped.nextChannel;
        }

        return { ...c, newsCardPlayout: nextConfig };
      })
    );
  };

  const handlePlayNewsCardNow = (
    cardIndex?: number,
    overrideCardPatch?: Partial<any>,
    fallbackNewCard?: any
  ) => {
    hasUserInteractedRef.current = true;
    broadcastAudio.init();
    masterBroadcastBus.unlockAudio();
    // Immediately pause BOTH Main Playlist & Program Playlist hardware decks so neither plays behind News Card Playout!
    const pausedMainSecFromDeck = captureDeckPausedTimeSec(videoElementRef.current, 0);
    const pausedProgSecFromDeck = captureDeckPausedTimeSec(programVideoRef.current, 0);
    if (videoElementRef.current && !videoElementRef.current.paused) {
      videoElementRef.current.pause();
      videoElementRef.current.muted = true;
    }
    if (programVideoRef.current && !programVideoRef.current.paused) {
      programVideoRef.current.pause();
      programVideoRef.current.muted = true;
    }
    if (adVideoRef.current && !adVideoRef.current.paused) {
      adVideoRef.current.pause();
      adVideoRef.current.muted = true;
    }
    const now = Date.now();
    setChannels((prev) =>
      prev.map((c) => {
        const current = mergeNewsCardPlayoutConfig(
          c.newsCardPlayout,
          c.graphics?.channelLogo?.url || ''
        );
        const existingTarget =
          typeof cardIndex === 'number' && current.cards[cardIndex]
            ? current.cards[cardIndex]
            : getActiveNewsCard(current).card || current.cards[0];
        let nextCards = current.cards;
        let targetCard = existingTarget;
        if (!targetCard && fallbackNewCard) {
          targetCard = {
            ...fallbackNewCard,
            ...(overrideCardPatch || {}),
            activeMediaIndex: 0,
          };
          nextCards = [...current.cards, targetCard];
        }
        if (!targetCard) return c;
        const targetIdx = Math.max(
          0,
          nextCards.findIndex((card) => card.id === targetCard.id)
        );

        const nextNcp: NewsCardPlayoutConfig = {
          ...current,
          active: true,
          isPlaying: true,
          pausedAtMs: null,
          currentIndex: targetIdx,
          activeCardId: targetCard.id,
          cardStartedAt: now,
          mediaClipStartedAt: now,
          cards: nextCards.map((card, i) =>
            i === targetIdx
              ? { ...card, ...(overrideCardPatch || {}), activeMediaIndex: 0 }
              : card
          ),
        };

        return startNewsCardPlayoutOnChannel(
          c,
          nextNcp,
          pausedMainSecFromDeck,
          pausedProgSecFromDeck
        );
      })
    );
  };

  const handleStopNewsCardPlayout = () => {
    unloadMediaDeck(newsCardVideoRef.current);
    unloadMediaDeck(newsCardBgmAudioRef.current);
    setChannels((prev) =>
      prev.map((c) => {
        const current = mergeNewsCardPlayoutConfig(
          c.newsCardPlayout,
          c.graphics?.channelLogo?.url || ''
        );
        const stopped = stopNewsCardPlayoutOnChannel(c, current);
        if (stopped.resumeTarget === 'program' && stopped.resumeTimeSec > 0.05) {
          pendingProgResumeSeekRef.current = stopped.resumeTimeSec;
        } else if (stopped.resumeTarget === 'main' && stopped.resumeTimeSec > 0.05) {
          pendingResumeSeekRef.current = stopped.resumeTimeSec;
        }
        return stopped.nextChannel;
      })
    );
  };

  const handleNextNewsCard = () => {
    hasUserInteractedRef.current = true;
    const now = Date.now();
    setChannels((prev) =>
      prev.map((c) => {
        const current = mergeNewsCardPlayoutConfig(
          c.newsCardPlayout,
          c.graphics?.channelLogo?.url || ''
        );
        const curIdx = current.cards.findIndex((card) => card.id === current.activeCardId);
        const nextIndex = getNextEnabledNewsCardIndex(
          current.cards,
          curIdx >= 0 ? curIdx : 0,
          true,
          1
        );
        const nextCard = nextIndex >= 0 ? current.cards[nextIndex] : current.cards[0];
        if (!nextCard) return c;
        const resolvedIdx = nextIndex >= 0 ? nextIndex : 0;
        return {
          ...c,
          newsCardPlayout: {
            ...current,
            currentIndex: resolvedIdx,
            activeCardId: nextCard.id,
            cardStartedAt: now,
            mediaClipStartedAt: now,
            cards: current.cards.map((card, i) =>
              i === resolvedIdx ? { ...card, activeMediaIndex: 0 } : card
            ),
          },
        };
      })
    );
  };

  const handlePrevNewsCard = () => {
    hasUserInteractedRef.current = true;
    const now = Date.now();
    setChannels((prev) =>
      prev.map((c) => {
        const current = mergeNewsCardPlayoutConfig(
          c.newsCardPlayout,
          c.graphics?.channelLogo?.url || ''
        );
        const enabledIndices = current.cards
          .map((card, i) => (card.enabled !== false ? i : -1))
          .filter((i) => i >= 0);
        if (enabledIndices.length === 0) return c;
        const curIdx = current.cards.findIndex((card) => card.id === current.activeCardId);
        const pos = enabledIndices.indexOf(curIdx);
        const prevIdx =
          enabledIndices[
            pos > 0 ? pos - 1 : enabledIndices.length - 1
          ];
        const prevCard = current.cards[prevIdx];
        if (!prevCard) return c;
        return {
          ...c,
          newsCardPlayout: {
            ...current,
            currentIndex: prevIdx,
            activeCardId: prevCard.id,
            cardStartedAt: now,
            mediaClipStartedAt: now,
            cards: current.cards.map((card, i) =>
              i === prevIdx ? { ...card, activeMediaIndex: 0 } : card
            ),
          },
        };
      })
    );
  };

  const handleUpdateTransmission = (id: number, transmission: TransmissionConfig) => {
    setChannels((prev) => prev.map((c) => (c.id === id ? { ...c, transmission } : c)));
  };

  const handleUpdateScheduledPrograms = (
    id: number,
    programsOrUpdater:
      | ScheduledProgram[]
      | ((prev: ScheduledProgram[]) => ScheduledProgram[])
  ) => {
    hasUserInteractedRef.current = true;
    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const current = c.scheduledPrograms || [];
        const nextPrograms =
          typeof programsOrUpdater === 'function'
            ? programsOrUpdater(current)
            : programsOrUpdater;

        // If the currently playing program or its active clip was deleted or disabled, advance to next enabled clip or resume Main Playlist immediately
        if (c.activeProgramId) {
          const oldProg = current.find((p) => p.id === c.activeProgramId);
          const nextProg = nextPrograms.find((p) => p.id === c.activeProgramId);
          const enabledProgClips = nextProg
            ? nextProg.playlist
                .map((cl, idx) => (cl.enabled !== false ? idx : -1))
                .filter((idx) => idx >= 0)
            : [];
          if (!nextProg || nextProg.enabled === false || enabledProgClips.length === 0) {
            unloadMediaDeck(programVideoRef.current);
            const saved = c.savedMainPlaybackState;
            const enabledMainIndices = c.playlist
              .map((cl, idx) => (cl.enabled !== false ? idx : -1))
              .filter((idx) => idx >= 0);
            let safeMainIdx =
              saved && c.playlist.length > 0
                ? Math.max(0, Math.min(c.playlist.length - 1, saved.clipIndex))
                : Math.max(0, Math.min(Math.max(0, c.playlist.length - 1), c.currentClipIndex));
            let resumeMainTime = saved ? saved.currentTime : c.currentTime;
            if (enabledMainIndices.length > 0 && c.playlist[safeMainIdx]?.enabled === false) {
              safeMainIdx =
                enabledMainIndices.find((idx) => idx > safeMainIdx) ?? enabledMainIndices[0];
              resumeMainTime = 0;
            }
            if (!c.newsCardPlayout?.active && saved && resumeMainTime > 0) {
              pendingResumeSeekRef.current = resumeMainTime;
            }
            return {
              ...c,
              scheduledPrograms: nextPrograms,
              loopCycle: (c.loopCycle || 0) + 1,
              activeProgramId: null,
              activeProgramClipIndex: 0,
              activeProgramTime: 0,
              savedProgramPlaybackState: null,
              currentClipIndex: c.newsCardPlayout?.active ? c.currentClipIndex : safeMainIdx,
              currentTime: c.newsCardPlayout?.active ? c.currentTime : resumeMainTime,
              savedMainPlaybackState: c.newsCardPlayout?.active ? c.savedMainPlaybackState : null,
              newsCardPlayout: resumeNewsCardAfterInterruption(c.newsCardPlayout),
              status:
                enabledMainIndices.length > 0 ||
                c.liveInput?.active ||
                Boolean(c.newsCardPlayout?.active)
                  ? 'PLAYING'
                  : 'STOPPED',
            };
          }

          const oldClipIdx = c.activeProgramClipIndex || 0;
          const oldClipId = oldProg?.playlist[oldClipIdx]?.id;
          const newClipIdx = oldClipId
            ? nextProg.playlist.findIndex((it) => it.id === oldClipId && it.enabled !== false)
            : -1;
          if (newClipIdx === -1) {
            const nextEnabledIdx =
              enabledProgClips.find((idx) => idx >= oldClipIdx) ?? enabledProgClips[0];
            if (nextEnabledIdx !== undefined) {
              return {
                ...c,
                scheduledPrograms: nextPrograms,
                loopCycle: (c.loopCycle || 0) + 1,
                activeProgramClipIndex: nextEnabledIdx,
                activeProgramTime: 0,
              };
            }
          } else if (newClipIdx !== oldClipIdx) {
            return {
              ...c,
              scheduledPrograms: nextPrograms,
              activeProgramClipIndex: newClipIdx,
            };
          }
        }

        return { ...c, scheduledPrograms: nextPrograms };
      })
    );
  };

  const handleStartScheduledProgramNow = (id: number, programId: string) => {
    const vid = videoElementRef.current;
    const adVid = adVideoRef.current;
    const pausedMainSec = captureDeckPausedTimeSec(vid, 0);
    if (vid && !vid.paused) {
      vid.pause();
    }
    if (adVid && !adVid.paused) {
      adVid.pause();
    }
    if (newsCardVideoRef.current && !newsCardVideoRef.current.paused) {
      newsCardVideoRef.current.pause();
    }
    if (newsCardBgmAudioRef.current && !newsCardBgmAudioRef.current.paused) {
      newsCardBgmAudioRef.current.pause();
    }
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;

    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const mainClip = c.playlist[c.currentClipIndex];
        if (
          !c.activeProgramId &&
          !c.activeEveryNMinAd &&
          mainClip &&
          swfEngine.isSwfUrl(mainClip.url, mainClip.fileName || mainClip.title)
        ) {
          swfEngine.pauseSwf(mainClip.url);
        }
        return startScheduledProgramOnChannel(
          c,
          programId,
          pausedMainSec || c.currentTime || 0,
          todayStr,
          true
        );
      })
    );
  };

  const handleStopScheduledProgramNow = (id: number) => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;

    setChannels((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const stoppedProgId = c.activeProgramId;
        const saved = c.savedMainPlaybackState;
        const safeMainIdx =
          saved && c.playlist.length > 0
            ? Math.max(0, Math.min(c.playlist.length - 1, saved.clipIndex))
            : Math.max(0, Math.min(Math.max(0, c.playlist.length - 1), c.currentClipIndex));
        if (saved) {
          pendingResumeSeekRef.current = saved.currentTime;
        }
        return {
          ...c,
          loopCycle: (c.loopCycle || 0) + 1,
          activeProgramId: null,
          activeProgramClipIndex: 0,
          activeProgramTime: 0,
          savedProgramPlaybackState: null,
          currentClipIndex: safeMainIdx,
          currentTime: saved ? saved.currentTime : c.currentTime,
          savedMainPlaybackState: null,
          newsCardPlayout: resumeNewsCardAfterInterruption(c.newsCardPlayout),
          status:
            c.playlist.length > 0 || c.liveInput?.active || Boolean(c.newsCardPlayout?.active)
              ? 'PLAYING'
              : 'STOPPED',
          scheduledPrograms: (c.scheduledPrograms || []).map((p) => {
            if (p.id !== stoppedProgId) return p;
            const isOneTimeProg =
              p.scheduleType === 'one_time' || p.scheduleType === 'once' || !p.scheduleType;
            return {
              ...p,
              status: isOneTimeProg ? ('completed' as const) : ('scheduled' as const),
              completed: isOneTimeProg,
              lastTriggeredDate: todayStr,
            };
          }),
        };
      })
    );
  };

  // Update Every N Min Ads list (supports direct array OR functional updater), enabled state, and default interval
  const handleUpdateEveryNMinAds = (
    adsOrUpdater:
      | EveryNMinAdItem[]
      | ((prev: EveryNMinAdItem[]) => EveryNMinAdItem[]),
    enabled?: boolean,
    defaultInterval?: EveryNMinIntervalOption
  ) => {
    if (typeof enabled === 'boolean') {
      setEveryNMinEnabled(enabled);
    }
    if (defaultInterval) {
      setEveryNMinInterval(defaultInterval);
    }
    setChannels((prev) =>
      prev.map((c) => {
        const currentAds = c.everyNMinAds || [];
        const nextAds =
          typeof adsOrUpdater === 'function'
            ? adsOrUpdater(currentAds)
            : adsOrUpdater;
        const effEnabled = typeof enabled === 'boolean' ? enabled : everyNMinEnabled;
        const effInt = defaultInterval || everyNMinInterval;
        const enabledAds = nextAds.filter((a) => a && a.enabled !== false);
        if (effEnabled && enabledAds.length > 0) {
          const firstTarget = (enabledAds[0].intervalMin || effInt) * 60;
          setEveryNMinCountdownSec(firstTarget);
        } else if (!effEnabled || enabledAds.length === 0) {
          setEveryNMinCountdownSec(0);
        }
        const syncedQueue = (c.everyNMinQueue || [])
          .map((q) => nextAds.find((a) => a.id === q.id && a.enabled !== false))
          .filter((q): q is EveryNMinAdItem => Boolean(q));

        // If the currently playing Every N Min Ad was deleted or disabled, immediately advance to the next queued ad or resume Program / Main Playlist
        if (c.activeEveryNMinAd) {
          const stillExists = nextAds.find(
            (a) => a.id === c.activeEveryNMinAd?.id && a.enabled !== false
          );
          if (!stillExists) {
            unloadMediaDeck(adVideoRef.current);
            if (
              c.activeEveryNMinAd &&
              swfEngine.isSwfUrl(
                c.activeEveryNMinAd.url,
                c.activeEveryNMinAd.fileName || c.activeEveryNMinAd.title
              )
            ) {
              swfEngine.destroySwf(c.activeEveryNMinAd.url);
            }
            if (syncedQueue.length > 0) {
              return {
                ...c,
                everyNMinAds: nextAds,
                loopCycle: (c.loopCycle || 0) + 1,
                activeEveryNMinAd: syncedQueue[0],
                everyNMinQueue: syncedQueue.slice(1),
                everyNMinTime: 0,
              };
            }
            const savedProg = c.savedProgramPlaybackState;
            const savedMain = c.savedMainPlaybackState;
            if (savedProg) {
              pendingProgResumeSeekRef.current = savedProg.currentTime;
              return {
                ...c,
                everyNMinAds: nextAds,
                loopCycle: (c.loopCycle || 0) + 1,
                activeEveryNMinAd: null,
                everyNMinQueue: [],
                everyNMinTime: 0,
                activeProgramId: savedProg.programId,
                activeProgramClipIndex: savedProg.clipIndex,
                activeProgramTime: savedProg.currentTime,
                savedProgramPlaybackState: null,
              };
            }
            const safeMainIdx =
              savedMain && c.playlist.length > 0
                ? Math.max(0, Math.min(c.playlist.length - 1, savedMain.clipIndex))
                : Math.max(0, Math.min(Math.max(0, c.playlist.length - 1), c.currentClipIndex));
            if (!c.newsCardPlayout?.active && savedMain) {
              pendingResumeSeekRef.current = savedMain.currentTime;
            }
            return {
              ...c,
              everyNMinAds: nextAds,
              loopCycle: (c.loopCycle || 0) + 1,
              activeEveryNMinAd: null,
              everyNMinQueue: [],
              everyNMinTime: 0,
              currentClipIndex: c.newsCardPlayout?.active ? c.currentClipIndex : safeMainIdx,
              currentTime: c.newsCardPlayout?.active ? c.currentTime : savedMain ? savedMain.currentTime : c.currentTime,
              savedMainPlaybackState: c.newsCardPlayout?.active ? c.savedMainPlaybackState : null,
              newsCardPlayout: resumeNewsCardAfterInterruption(c.newsCardPlayout),
              status:
                c.playlist.length > 0 ||
                Boolean(c.liveInput?.active) ||
                Boolean(c.newsCardPlayout?.active)
                  ? 'PLAYING'
                  : c.status,
            };
          }
          return {
            ...c,
            everyNMinAds: nextAds,
            activeEveryNMinAd: stillExists,
            everyNMinQueue: syncedQueue,
          };
        }

        return {
          ...c,
          everyNMinAds: nextAds,
          activeEveryNMinAd: null,
          everyNMinQueue: syncedQueue,
        };
      })
    );
  };

  // Trigger a single Every N Min Ad OR play all ads one-by-one in sequence (1st Ad -> 2nd Ad -> ...)
  const handleTriggerEveryNMinNow = (adId?: string, playAllOneByOne: boolean = false) => {
    const mainVid = videoElementRef.current;
    const progVid = programVideoRef.current;
    const pausedMainFromDeck = captureDeckPausedTimeSec(mainVid, 0);
    const pausedProgFromDeck = captureDeckPausedTimeSec(progVid, 0);
    if (mainVid && !mainVid.paused) mainVid.pause();
    if (progVid && !progVid.paused) progVid.pause();
    if (newsCardVideoRef.current && !newsCardVideoRef.current.paused) newsCardVideoRef.current.pause();
    if (newsCardBgmAudioRef.current && !newsCardBgmAudioRef.current.paused) newsCardBgmAudioRef.current.pause();

    setChannels((prev) =>
      prev.map((c) => {
        const ads = [...(c.everyNMinAds || [])].sort(
          (a, b) => (a.orderIndex || 1) - (b.orderIndex || 1)
        );
        if (ads.length === 0) return c;

        let queueToPlay: EveryNMinAdItem[] = [];
        if (playAllOneByOne || !adId) {
          queueToPlay = ads.filter((a) => a && a.enabled !== false);
        } else {
          const target = ads.find((a) => a.id === adId);
          if (target && target.enabled !== false) queueToPlay = [target];
        }

        if (queueToPlay.length === 0) return c;

        if (!c.activeEveryNMinAd) {
          if (c.activeProgramId) {
            const prog = (c.scheduledPrograms || []).find((p) => p.id === c.activeProgramId);
            const progClip = prog?.playlist[c.activeProgramClipIndex || 0];
            if (progClip && swfEngine.isSwfUrl(progClip.url, progClip.fileName || progClip.title)) {
              swfEngine.pauseSwf(progClip.url);
            }
          } else {
            const mainClip = c.playlist[c.currentClipIndex];
            if (mainClip && swfEngine.isSwfUrl(mainClip.url, mainClip.fileName || mainClip.title)) {
              swfEngine.pauseSwf(mainClip.url);
            }
          }
        }

        const safeMainSec = pausedMainFromDeck > 0 ? pausedMainFromDeck : c.currentTime || 0;
        const safeProgSec = pausedProgFromDeck > 0 ? pausedProgFromDeck : c.activeProgramTime || 0;
        const chWithSavedYt =
          c.liveInput?.active && c.liveInput.sourceType === 'youtube' && !c.activeEveryNMinAd
            ? {
                ...c,
                liveInput: {
                  ...c.liveInput,
                  youtubeSavedTimeSec: Math.max(
                    c.liveInput.youtubeSavedTimeSec || 0,
                    Math.floor(youtubeCurrentTimeRef.current || 0)
                  ),
                },
              }
            : c;
        return triggerEveryNMinAdOnChannel(chWithSavedYt, queueToPlay, safeMainSec, safeProgSec);
      })
    );
  };

  const handleStopEveryNMinNow = () => {
    setChannels((prev) =>
      prev.map((c) => {
        const shouldActivateLShapeAfterAd = Boolean(
          c.lShape?.enabled &&
            (c.lShape.playlist?.length || 0) > 0 &&
            c.lShape.pendingAfterAd
        );
        const resumedLShape = c.lShape
          ? {
              ...c.lShape,
              periodicActive: shouldActivateLShapeAfterAd ? true : c.lShape.periodicActive,
              pendingAfterAd: false,
              currentTime: shouldActivateLShapeAfterAd ? 0 : c.lShape.currentTime || 0,
              periodicCounter: shouldActivateLShapeAfterAd ? 0 : c.lShape.periodicCounter || 0,
            }
          : c.lShape;

        const savedProg = c.savedProgramPlaybackState;
        if (savedProg && (c.scheduledPrograms || []).some((p) => p.id === savedProg.programId)) {
          pendingProgResumeSeekRef.current = savedProg.currentTime;
          return {
            ...c,
            status: 'PLAYING',
            loopCycle: (c.loopCycle || 0) + 1,
            activeEveryNMinAd: null,
            everyNMinQueue: [],
            everyNMinTime: 0,
            activeProgramId: savedProg.programId,
            activeProgramClipIndex: savedProg.clipIndex,
            activeProgramTime: savedProg.currentTime,
            savedProgramPlaybackState: null,
            lShape: resumedLShape,
          };
        }

        const saved = c.savedMainPlaybackState;
        if (saved) {
          pendingResumeSeekRef.current = saved.currentTime;
        }
        return {
          ...c,
          loopCycle: (c.loopCycle || 0) + 1,
          activeEveryNMinAd: null,
          everyNMinQueue: [],
          everyNMinTime: 0,
          currentClipIndex: saved ? saved.clipIndex : c.currentClipIndex,
          currentTime: saved ? saved.currentTime : c.currentTime,
          savedMainPlaybackState: null,
          lShape: resumedLShape,
          newsCardPlayout: resumeNewsCardAfterInterruption(c.newsCardPlayout),
          status:
            c.playlist.length > 0 ||
            Boolean(c.activeProgramId) ||
            Boolean(c.liveInput?.active) ||
            Boolean(c.newsCardPlayout?.active)
              ? 'PLAYING'
              : 'STOPPED',
        };
      })
    );
  };

  const handleChangeFixedDisplay = (displayIdx: number) => {
    const saved = saveFixedDisplayIndex(displayIdx);
    setFixedDisplayIndex(saved);
  };

  const handleLaunchDisplayOutput = async (
    overrideDisplayIdx?: number,
    cleanMode: boolean = false,
    fitMode: 'contain' | 'fill' = 'fill'
  ) => {
    hasUserInteractedRef.current = true;
    setAudioAutoplayBlocked(false);
    broadcastAudio.init();

    const targetIdx =
      typeof overrideDisplayIdx === 'number' && overrideDisplayIdx >= 1
        ? saveFixedDisplayIndex(overrideDisplayIdx)
        : fixedDisplayIndex;
    if (targetIdx !== fixedDisplayIndex) {
      setFixedDisplayIndex(targetIdx);
    }

    // Immediately switch audio output to 2nd Display when Display Output is clicked,
    // tap all active decks into WebAudio inside the click gesture, and push updated state before opening window!
    const currentChRaw = channelRef.current || channels[0];
    const currentChWithD2Audio: TVChannel | undefined = currentChRaw
      ? {
          ...currentChRaw,
          transmission: {
            ...currentChRaw.transmission,
            audio: {
              ...currentChRaw.transmission.audio,
              muted: false,
              softwareAudioEnabled: false,
              display2AudioEnabled: true,
              studioPreviewMuted: true,
              audioOutputTarget: 'display2',
            },
          },
        }
      : undefined;

    if (currentChWithD2Audio) {
      // Only tap Studio decks into WebAudio when WebRTC loopback is needed (Camera / News Card / SWF / blob);
      // Direct Hardware Display 2 playback decodes audio natively on Display 2 with zero Studio AudioContext overhead!
      if (!shouldUseDirectHardwareDisplayPlayback(currentChWithD2Audio)) {
        masterBroadcastBus.prepareForDisplay2Audio(currentChWithD2Audio);
      }
      setChannels((prev) =>
        prev.map((c) =>
          c.id === currentChWithD2Audio.id
            ? {
                ...c,
                transmission: {
                  ...c.transmission,
                  audio: {
                    ...c.transmission.audio,
                    muted: false,
                    softwareAudioEnabled: false,
                    display2AudioEnabled: true,
                    studioPreviewMuted: true,
                    audioOutputTarget: 'display2',
                  },
                },
              }
            : c
        )
      );
    }

    // Push live state synchronously to BroadcastChannel & HTTP live-sync (deferring localStorage off the click frame)
    // WITHOUT blocking window.open so Chrome/Edge/WebView2 stay 100% responsive.
    try {
      const currentCh = currentChWithD2Audio || channels[0];
      if (currentCh) {
        const vid = getActiveDeckVideoElement(currentCh);
        const clipTime =
          vid && vid.readyState >= 1 && !currentCh.liveInput?.active
            ? vid.currentTime
            : currentCh.activeEveryNMinAd
            ? currentCh.everyNMinTime || 0
            : currentCh.activeProgramId
            ? currentCh.activeProgramTime || 0
            : currentCh.currentTime || 0;
        const seq = ++syncSeqRef.current;
        const payload = buildBroadcastChannelPayload(currentCh);
        cachedSyncPayloadRef.current = payload;
        const cgSync = videoGenerator.getAuthoritativeCgSyncSnapshot(currentCh);
        const snapshotBody = {
          syncSeq: seq,
          updatedAtMs: Date.now(),
          time: clipTime,
          isLicensed,
          licenseRecord,
          cgSync,
          channel: payload,
        };
        try {
          syncChannelBcRef.current?.postMessage({ type: 'TOGGLE_MUTE', muted: false });
          syncChannelBcRef.current?.postMessage({ type: 'UNLOCK_AUDIO' });
          syncChannelBcRef.current?.postMessage({
            type: 'SYNC_CHANNEL',
            syncSeq: seq,
            updatedAtMs: snapshotBody.updatedAtMs,
            channel: payload,
            time: clipTime,
            isLicensed,
            licenseRecord,
            cgSync,
          });
        } catch {}
        enqueueHttpLiveSyncRef.current?.(snapshotBody, false, true);
      }
    } catch {}

    // Launch dedicated 2nd Display Window synchronously inside the click gesture
    setIsDisplay2OutputLive(true);
    let openedWin: Window | null = null;
    try {
      openedWin = await openDisplayOutputWindow(targetIdx, fitMode, cleanMode);
    } catch {}

    // If popup was blocked or window could not open, fallback to in-window fullscreen output
    if (!openedWin) {
      setIsExternalOutputView(true);
      requestFullscreenOnDisplay(document.documentElement, targetIdx).catch(() => {});
    }
  };

  const syncStateRef = useRef({ channels, isLicensed, licenseRecord });
  syncStateRef.current = { channels, isLicensed, licenseRecord };

  const syncChannelBcRef = useRef<BroadcastChannel | null>(null);
  const syncSeqRef = useRef<number>(0);
  const cachedSyncPayloadRef = useRef<any>(null);
  const display2LiveRef = useRef<boolean>(false);
  display2LiveRef.current = isDisplay2OutputLive;
  const enqueueHttpLiveSyncRef = useRef<
    ((snapshotBody: any, coalesceBurst?: boolean, persistLocalSnap?: boolean) => void) | null
  >(null);

  // Persistent BroadcastChannel connection + Adaptive Cross-Profile HTTP Live-Sync push
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.search.includes('output=true')) return;

    const bc =
      'BroadcastChannel' in window
        ? new BroadcastChannel('ashoka_playout_broadcast_sync')
        : null;
    syncChannelBcRef.current = bc;
    let httpSyncInFlight = false;
    let queuedHttpBody: { body: any; persistLocalSnap: boolean } | null = null;
    let coalesceTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingCoalesced: { body: any; persistLocalSnap: boolean } | null = null;
    let lastImmediateSyncAt = 0;

    const sendHttpBodyNow = (snapshotBody: any, persistLocalSnap: boolean = false) => {
      if (httpSyncInFlight) {
        queuedHttpBody = {
          body: snapshotBody,
          persistLocalSnap: persistLocalSnap || Boolean(queuedHttpBody?.persistLocalSnap),
        };
        return;
      }
      let serialized = '';
      try {
        serialized = JSON.stringify(snapshotBody);
      } catch {
        return;
      }
      if (persistLocalSnap) {
        // Write localStorage snapshot asynchronously off the click/render frame so UI clicks never stall on LevelDB locks
        const snapCopy = serialized;
        setTimeout(() => {
          try {
            localStorage.setItem('ashoka_live_sync_snapshot_v1', snapCopy);
          } catch {}
        }, 0);
      }
      httpSyncInFlight = true;
      fetch('/api/playout/live-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: serialized,
      })
        .catch(() => {})
        .finally(() => {
          httpSyncInFlight = false;
          if (queuedHttpBody) {
            const next = queuedHttpBody;
            queuedHttpBody = null;
            sendHttpBodyNow(next.body, next.persistLocalSnap);
          }
        });
    };

    const flushHttpLiveSync = (
      snapshotBody: any,
      coalesceBurst: boolean = false,
      persistLocalSnap: boolean = false
    ) => {
      const now = Date.now();
      if (!coalesceBurst || now - lastImmediateSyncAt >= 90) {
        if (coalesceTimer) {
          clearTimeout(coalesceTimer);
          coalesceTimer = null;
          pendingCoalesced = null;
        }
        lastImmediateSyncAt = now;
        sendHttpBodyNow(snapshotBody, persistLocalSnap);
        return;
      }
      pendingCoalesced = {
        body: snapshotBody,
        persistLocalSnap: persistLocalSnap || Boolean(pendingCoalesced?.persistLocalSnap),
      };
      if (!coalesceTimer) {
        coalesceTimer = setTimeout(() => {
          coalesceTimer = null;
          const next = pendingCoalesced;
          pendingCoalesced = null;
          if (next) {
            lastImmediateSyncAt = Date.now();
            sendHttpBodyNow(next.body, next.persistLocalSnap);
          }
        }, 75);
      }
    };
    enqueueHttpLiveSyncRef.current = flushHttpLiveSync;

    const getDeckClipTime = (ch: TVChannel, forcedTime?: number) => {
      if (typeof forcedTime === 'number') return forcedTime;
      const vid = getActiveDeckVideoElement(ch);
      if (vid && vid.readyState >= 1 && !ch.liveInput?.active) {
        return vid.currentTime;
      }
      if (ch.activeEveryNMinAd) return ch.everyNMinTime || 0;
      if (ch.activeProgramId) return ch.activeProgramTime || 0;
      return ch.currentTime || 0;
    };

    const broadcastState = (forcedTime?: number) => {
      try {
        const { channels: chs, isLicensed: lic, licenseRecord: licRec } = syncStateRef.current;
        const ch = chs[0];
        if (!ch) return;
        const clipTime = getDeckClipTime(ch, forcedTime);
        const seq = ++syncSeqRef.current;
        const payload = buildBroadcastChannelPayload(ch);
        const cgSync = videoGenerator.getAuthoritativeCgSyncSnapshot(ch);
        const snapshotBody = {
          syncSeq: seq,
          updatedAtMs: Date.now(),
          time: clipTime,
          isLicensed: lic,
          licenseRecord: licRec,
          cgSync,
          channel: payload,
        };

        if (bc) {
          bc.postMessage({
            type: 'SYNC_CHANNEL',
            syncSeq: seq,
            updatedAtMs: snapshotBody.updatedAtMs,
            channel: payload,
            time: clipTime,
            isLicensed: lic,
            licenseRecord: licRec,
            cgSync,
          });
        }
        flushHttpLiveSync(snapshotBody, false);
      } catch (err) {
        console.warn('Broadcast sync error:', err);
      }
    };

    broadcastState();

    if (bc) {
      bc.onmessage = (event) => {
        const data = event.data;
        if (data?.type === 'REQUEST_INITIAL_STATE') {
          setIsDisplay2OutputLive(true);
          broadcastState();
        } else if (data?.type === 'DISPLAY_OUTPUT_OPENED') {
          setIsDisplay2OutputLive(true);
        } else if (data?.type === 'DISPLAY_OUTPUT_CLOSED') {
          setIsDisplay2OutputLive(false);
          // Restore PGM Studio Audio automatically when 2nd Display Output closes
          setChannels((prev) =>
            prev.map((c) => {
              if (c.transmission.audio.muted || c.transmission.audio.audioOutputTarget !== 'display2') {
                return c;
              }
              return {
                ...c,
                transmission: {
                  ...c.transmission,
                  audio: {
                    ...c.transmission.audio,
                    muted: false,
                    softwareAudioEnabled: true,
                    display2AudioEnabled: false,
                    studioPreviewMuted: false,
                    audioOutputTarget: 'software',
                  },
                },
              };
            })
          );
        } else if (data?.type === 'CLIP_ENDED') {
          const randSeed = Math.random();
          const { isLicensed: lic, licenseRecord: licRec } = syncStateRef.current;
          setChannels((prev) => {
            const updated = prev.map((c) => advanceMainPlaybackOnClipEnd(c, data.clipKey, randSeed));
            try {
              const payload = buildBroadcastChannelPayload(updated[0]);
              const resumedTime = updated[0] ? getActiveChannelPlaybackTimeSec(updated[0]) : 0;
              const cgSync = updated[0] ? videoGenerator.getAuthoritativeCgSyncSnapshot(updated[0]) : undefined;
              const seq = ++syncSeqRef.current;
              const snapshotBody = {
                syncSeq: seq,
                updatedAtMs: Date.now(),
                time: resumedTime,
                isLicensed: lic,
                licenseRecord: licRec,
                cgSync,
                channel: payload,
              };
              bc.postMessage({
                type: 'SYNC_CHANNEL',
                syncSeq: seq,
                updatedAtMs: snapshotBody.updatedAtMs,
                channel: payload,
                time: resumedTime,
                isLicensed: lic,
                licenseRecord: licRec,
                cgSync,
              });
              flushHttpLiveSync(snapshotBody, false);
            } catch {}
            return updated;
          });
        }
      };
    }

    let syncTick = 0;
    let sawBackendDisplayOpen = false;
    const restoreStudioAudioOnDisplayClose = () => {
      setIsDisplay2OutputLive(false);
      setChannels((prev) =>
        prev.map((c) => {
          if (c.transmission.audio.muted || c.transmission.audio.audioOutputTarget !== 'display2') {
            return c;
          }
          return {
            ...c,
            transmission: {
              ...c.transmission,
              audio: {
                ...c.transmission.audio,
                muted: false,
                softwareAudioEnabled: true,
                display2AudioEnabled: false,
                studioPreviewMuted: false,
                audioOutputTarget: 'software',
              },
            },
          };
        })
      );
    };

    let statusPollInFlight = false;
    const timeSyncInterval = setInterval(() => {
      syncTick += 1;
      const { channels: chs, isLicensed: lic, licenseRecord: licRec } = syncStateRef.current;
      const ch = chs[0];
      if (!ch) return;
      const vid = getActiveDeckVideoElement(ch);
      const clipTime = getDeckClipTime(ch);
      const cgSync = videoGenerator.getAuthoritativeCgSyncSnapshot(ch);
      if (ch.status === 'PLAYING' && bc) {
        bc.postMessage({
          type: 'SYNC_TIME',
          time: vid && !vid.paused ? vid.currentTime : clipTime,
          cgSync,
          updatedAtMs: Date.now(),
        });
      }
      // Reuse cached structural channel payload on 1Hz heartbeat (zero deep-clone/localStorage stall!)
      if (ch.status === 'PLAYING' || syncTick % 3 === 0) {
        const seq = ++syncSeqRef.current;
        const cachedPayload = cachedSyncPayloadRef.current || buildBroadcastChannelPayload(ch);
        cachedSyncPayloadRef.current = cachedPayload;
        const snapshotBody = {
          syncSeq: seq,
          updatedAtMs: Date.now(),
          time: clipTime,
          isLicensed: lic,
          licenseRecord: licRec,
          cgSync,
          channel: cachedPayload,
        };
        flushHttpLiveSync(snapshotBody, false, false);
      }
      // Lightweight cross-process Display 2 open/closed status check every 2s for isolated WebView2 profiles
      if (!statusPollInFlight && syncTick % 2 === 0 && (display2LiveRef.current || sawBackendDisplayOpen)) {
        statusPollInFlight = true;
        fetch('/api/display/status', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((st) => {
            if (!st || typeof st.open !== 'boolean') return;
            if (st.open) {
              sawBackendDisplayOpen = true;
              if (!display2LiveRef.current) setIsDisplay2OutputLive(true);
            } else if (sawBackendDisplayOpen) {
              sawBackendDisplayOpen = false;
              restoreStudioAudioOnDisplayClose();
            }
          })
          .catch(() => {})
          .finally(() => {
            statusPollInFlight = false;
          });
      }
    }, 1000);

    return () => {
      clearInterval(timeSyncInterval);
      if (coalesceTimer) clearTimeout(coalesceTimer);
      syncChannelBcRef.current = null;
      enqueueHttpLiveSyncRef.current = null;
      if (bc) bc.close();
    };
  }, []);

  // Broadcast SYNC_CHANNEL + HTTP Live-Sync ONLY on genuine visual/structural changes (WeakMap O(1) at 1Hz for massive loads)
  useEffect(() => {
    if (typeof window === 'undefined' || window.location.search.includes('output=true')) return;
    const bc = syncChannelBcRef.current;
    try {
      const ch = channels[0];
      if (!ch) return;
      const visualSig = [
        ch.status,
        ch.currentClipIndex,
        ch.loopCycle,
        ch.loopMode,
        ch.shuffle ? '1' : '0',
        memoizedFastPlaylistSig(ch.playlist as any[], ch.currentClipIndex),
        memoizedFastScheduledProgramsSig(ch.scheduledPrograms),
        ch.activeProgramId || '',
        ch.activeProgramClipIndex || 0,
        ch.activeEveryNMinAd?.id || '',
        (ch.everyNMinQueue || []).map((a) => a.id).join(','),
        memoizedFastJsonSig(ch.liveInput),
        memoizedFastOverlaySig(ch.bottomOverlay),
        memoizedFastOverlaySig(ch.topOverlay),
        memoizedFastLShapeSig(ch.lShape),
        memoizedFastGraphicsSig(ch.graphics),
        memoizedFastJsonSig(ch.newsBanner),
        memoizedFastJsonSig(ch.newsCardPlayout),
        memoizedFastJsonSig(ch.transmission),
        isLicensed ? '1' : '0',
        memoizedFastJsonSig(licenseRecord),
      ].join('||');
      if (visualSig === lastBroadcastVisualSigRef.current) return;
      lastBroadcastVisualSigRef.current = visualSig;

      const vid = getActiveDeckVideoElement(ch);
      const clipTime =
        vid && vid.readyState >= 1 && !ch.liveInput?.active
          ? vid.currentTime
          : ch.activeEveryNMinAd
          ? ch.everyNMinTime || 0
          : ch.activeProgramId
          ? ch.activeProgramTime || 0
          : ch.currentTime || 0;
      const seq = ++syncSeqRef.current;
      const payload = buildBroadcastChannelPayload(ch);
      cachedSyncPayloadRef.current = payload;
      const cgSync = videoGenerator.getAuthoritativeCgSyncSnapshot(ch);
      const snapshotBody = {
        syncSeq: seq,
        updatedAtMs: Date.now(),
        time: clipTime,
        isLicensed,
        licenseRecord,
        cgSync,
        channel: payload,
      };
      if (bc) {
        bc.postMessage({
          type: 'SYNC_CHANNEL',
          syncSeq: seq,
          updatedAtMs: snapshotBody.updatedAtMs,
          channel: payload,
          time: clipTime,
          isLicensed,
          licenseRecord,
          cgSync,
        });
      }
      enqueueHttpLiveSyncRef.current?.(snapshotBody, !ch.newsCardPlayout?.active, true);
    } catch {}
  }, [
    channel.status,
    channel.currentClipIndex,
    channel.loopCycle,
    channel.loopMode,
    channel.shuffle,
    channel.playlist,
    channel.scheduledPrograms,
    channel.activeProgramId,
    channel.activeProgramClipIndex,
    channel.activeEveryNMinAd,
    channel.everyNMinQueue,
    channel.liveInput,
    channel.bottomOverlay,
    channel.topOverlay,
    channel.lShape,
    channel.graphics,
    channel.newsBanner,
    channel.newsCardPlayout,
    channel.transmission.audio.muted,
    channel.transmission.audio.audioOutputTarget,
    channel.transmission.audio.softwareAudioEnabled,
    channel.transmission.audio.display2AudioEnabled,
    channel.transmission.audio.masterVolume,
    isLicensed,
    licenseRecord,
  ]);

  const handleCloseSoftware = () => {
    handleSaveChannel();
    try {
      fetch('/api/app/exit', { method: 'POST', keepalive: true }).catch(() => {});
    } catch {}
    try {
      window.close();
    } catch {}
    setIsAppMinimized(true);
  };

  // Clean Standalone 2nd Display Output Window (opened via window.open / ?output=true)
  if (isExternalOutputView && typeof window !== 'undefined' && window.location.search.includes('output=true')) {
    return (
      <div className="w-screen h-screen bg-black overflow-hidden select-none">
        <ExternalOutputWindow
          channel={channel}
          targetDisplayIndex={fixedDisplayIndex}
          onExitOutputMode={() => {
            window.close();
          }}
        />
      </div>
    );
  }

  return (
    <div className="h-screen max-h-screen overflow-hidden bg-black text-slate-100 flex flex-col font-sans select-none">
      {/* Fullscreen Stage + GPU Direct-Video Decoders (aligned over PGM OUT / Fullscreen so Chromium decodes at full 60FPS without 2D copy) */}
      <div
        ref={monitorFullscreenRef}
        className={
          isMonitorFullscreen
            ? 'fixed inset-0 z-[200] bg-black flex items-center justify-center w-screen h-screen overflow-hidden select-none'
            : 'w-0 h-0 overflow-visible pointer-events-none'
        }
      >
        {isMonitorFullscreen && (
          <div
            ref={fullscreenStageBoxRef}
            onDoubleClick={handleToggleMonitorFullscreen}
            style={{ width: 'min(100vw, 177.7778vh)', height: 'min(100vh, 56.25vw)' }}
            className="relative flex items-center justify-center bg-black overflow-hidden pointer-events-auto"
          >
            {shouldKeepYouTubeLayerMounted(channel) && (
              <YouTubeBroadcastLayer
                channel={channel}
                muted={isSoftwareAudioMuted(channel.transmission.audio) || Boolean(channel.liveInput?.muted)}
                volume={channel.liveInput?.volume ?? 100}
                paused={
                  channel.status !== 'PLAYING' ||
                  !isYouTubeLiveStageActive(channel) ||
                  Boolean(channel.liveInput?.youtubePaused)
                }
                startSeconds={channel.liveInput?.youtubeSavedTimeSec}
                onTimeUpdateSec={(sec) => {
                  youtubeCurrentTimeRef.current = sec;
                }}
                visible={isYouTubeLiveStageActive(channel)}
                isAuthoritative={true}
                onEnded={handleAdvanceYouTubeQueue}
              />
            )}
            <canvas
              ref={fullscreenCanvasRef}
              width={1920}
              height={1080}
              className="relative z-20 w-full h-full object-contain cursor-pointer pointer-events-none bg-transparent"
              title="Double-click or press ESC to exit Fullscreen"
            />
          </div>
        )}
        <div
          ref={studioVideoStageRef}
          style={{
            position: 'fixed',
            bottom: 0,
            right: 0,
            width: 160,
            height: 90,
            opacity: 1,
            overflow: 'hidden',
            pointerEvents: 'none',
            zIndex: -1,
          }}
        >
        <video
          ref={videoElementRef}
          style={getStudioDeckVideoStyle('main')}
          playsInline
          autoPlay
          preload="auto"
          crossOrigin="anonymous"
          onCanPlay={(e) => {
            const vid = e.currentTarget;
            if (isVideoDeckAudioOnlyBlack({ readyState: vid.readyState, videoWidth: vid.videoWidth, videoHeight: vid.videoHeight })) {
              vid.muted = true;
              vid.dataset.audioOnlyBlack = 'true';
              const clip = channelRef.current.playlist[channelRef.current.currentClipIndex];
              handleDeckUnplayableFallback(vid, 'main', clip);
              return;
            }
            restoreDeckAudio(vid);
            const chNowMain = channelRef.current;
            if (
              chNowMain.status === 'PLAYING' &&
              !chNowMain.activeEveryNMinAd &&
              !chNowMain.activeProgramId &&
              !chNowMain.liveInput?.active &&
              !(chNowMain.newsCardPlayout?.active && !chNowMain.newsCardPlayout?.pausedAtMs) &&
              vid.paused
            ) {
              vid.play().catch(() => {
                vid.muted = true;
                vid.play().catch(() => {});
              });
            }
          }}
          onWaiting={() => {
            setPlaybackSnapshot((prev) =>
              transitionPlaybackState(prev, { type: 'WAITING_BUFFER' })
            );
          }}
          onPlaying={(e) => {
            const vid = e.currentTarget;
            if (isVideoDeckAudioOnlyBlack({ readyState: vid.readyState, videoWidth: vid.videoWidth, videoHeight: vid.videoHeight })) {
              vid.muted = true;
              vid.dataset.audioOnlyBlack = 'true';
              const clip = channelRef.current.playlist[channelRef.current.currentClipIndex];
              handleDeckUnplayableFallback(vid, 'main', clip);
              return;
            }
            consecutiveDeckFailRef.current = 0;
            restoreDeckAudio(vid);
            setPlaybackSnapshot((prev) =>
              transitionPlaybackState(prev, {
                type: 'PLAYING_ACTIVE',
                bufferAhead: getBufferAheadSeconds(vid),
              })
            );
          }}
          onSeeked={(e) => {
            const vid = e.currentTarget;
            delete vid.dataset.isSeekingResume;
            delete vid.dataset.targetResumeSec;
          }}
          onTimeUpdate={(e) => {
            const vid = e.currentTarget;
            const targetSec = Number(vid.dataset.targetResumeSec || 0);
            if (targetSec > 0 && vid.currentTime >= targetSec - 0.4 && !vid.seeking) {
              delete vid.dataset.isSeekingResume;
              delete vid.dataset.targetResumeSec;
            }
            const bufAhead = getBufferAheadSeconds(vid);
            setPlaybackSnapshot((prev) =>
              Math.abs(prev.bufferSecondsAhead - bufAhead) >= 0.8
                ? transitionPlaybackState(prev, { type: 'BUFFER_UPDATE', bufferAhead: bufAhead })
                : prev
            );
            const chNow = channelRef.current;
            const dur = Number.isFinite(vid.duration) ? vid.duration : 0;
            const remaining = dur > 0 ? dur - vid.currentTime : Infinity;
            const preloadWindow = Math.max(4, chNow?.transmission?.engineSettings?.targetBufferSec ?? 12);
            if (
              chNow?.transmission?.engineSettings?.preloadNextVideo !== false &&
              remaining <= preloadWindow &&
              remaining > 0.2
            ) {
              const target = resolveNextPreloadClip(chNow);
              warmPreloadVideoElement(preloadVideoRef.current, target);
            }
          }}
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            if (activeSeekOnMetadataRef.current !== null && activeSeekOnMetadataRef.current > 0.05) {
              const targetSeek = Number.isFinite(vid.duration)
                ? Math.min(Math.max(0, vid.duration - 0.25), activeSeekOnMetadataRef.current)
                : activeSeekOnMetadataRef.current;
              try {
                vid.currentTime = targetSeek;
              } catch {}
              activeSeekOnMetadataRef.current = null;
            }
            if (isVideoDeckAudioOnlyBlack({ readyState: vid.readyState, videoWidth: vid.videoWidth, videoHeight: vid.videoHeight })) {
              vid.muted = true;
              vid.dataset.audioOnlyBlack = 'true';
            }
            const chNowMeta = channelRef.current;
            if (
              chNowMeta.status === 'PLAYING' &&
              !chNowMeta.activeEveryNMinAd &&
              !chNowMeta.activeProgramId &&
              !chNowMeta.liveInput?.active &&
              !(chNowMeta.newsCardPlayout?.active && !chNowMeta.newsCardPlayout?.pausedAtMs) &&
              vid.paused
            ) {
              vid.play().catch(() => {
                vid.muted = true;
                vid.play().catch(() => {});
              });
            }
            if (Number.isFinite(vid.duration) && vid.duration > 0.5 && vid.duration < 86400) {
              const realDur = Math.max(1, Math.ceil(vid.duration));
              setChannels((prev) =>
                prev.map((c) => {
                  const mIdx = c.currentClipIndex;
                  return {
                    ...c,
                    playlist: c.playlist.map((cl, idx) =>
                      idx === mIdx ? { ...cl, duration: realDur, isTranscoding: false } : cl
                    ),
                  };
                })
              );
            }
          }}
          onLoadedData={(e) => {
            const vid = e.currentTarget;
            if (vid.videoWidth === 0 || vid.videoHeight === 0) {
              vid.muted = true;
              vid.dataset.audioOnlyBlack = 'true';
              const clip = channelRef.current.playlist[channelRef.current.currentClipIndex];
              handleDeckUnplayableFallback(vid, 'main', clip);
            }
          }}
          onError={(e) => {
            const vid = e.currentTarget;
            const clip = channelRef.current.playlist[channelRef.current.currentClipIndex];
            handleDeckUnplayableFallback(vid, 'main', clip);
          }}
          onEnded={(e) => {
            setPlaybackSnapshot((prev) =>
              transitionPlaybackState(
                transitionPlaybackState(prev, { type: 'COMPLETED' }),
                { type: 'ADVANCE_NEXT' }
              )
            );
            const endedKey = e.currentTarget.dataset.clipKey || undefined;
            const randSeed = Math.random();
            setChannels((prev) =>
              prev.map((c) => advanceMainPlaybackOnClipEnd(c, endedKey, randSeed))
            );
          }}
        />
        <video
          ref={preloadVideoRef}
          muted
          playsInline
          preload="auto"
          style={{ display: 'none' }}
        />
        {/* Dedicated Scheduled Program Playlist Video Deck (never unloads Main Playlist deck) */}
        <video
          ref={programVideoRef}
          style={getStudioDeckVideoStyle('prog')}
          playsInline
          autoPlay
          preload="auto"
          crossOrigin="anonymous"
          onCanPlay={(e) => {
            const vid = e.currentTarget;
            if (isVideoDeckAudioOnlyBlack({ readyState: vid.readyState, videoWidth: vid.videoWidth, videoHeight: vid.videoHeight })) {
              vid.muted = true;
              vid.dataset.audioOnlyBlack = 'true';
              const chNow = channelRef.current;
              const activeProg = chNow.activeProgramId
                ? (chNow.scheduledPrograms || []).find((p) => p.id === chNow.activeProgramId)
                : undefined;
              const clip = activeProg?.playlist[chNow.activeProgramClipIndex || 0];
              handleDeckUnplayableFallback(vid, 'prog', clip);
              return;
            }
            restoreDeckAudio(vid);
            const chNowProg = channelRef.current;
            if (
              chNowProg.status === 'PLAYING' &&
              Boolean(chNowProg.activeProgramId) &&
              !chNowProg.activeEveryNMinAd &&
              !chNowProg.liveInput?.active &&
              !(chNowProg.newsCardPlayout?.active && !chNowProg.newsCardPlayout?.pausedAtMs) &&
              vid.paused
            ) {
              vid.play().catch(() => {
                vid.muted = true;
                vid.play().catch(() => {});
              });
            }
          }}
          onPlaying={(e) => {
            const vid = e.currentTarget;
            if (isVideoDeckAudioOnlyBlack({ readyState: vid.readyState, videoWidth: vid.videoWidth, videoHeight: vid.videoHeight })) {
              vid.muted = true;
              vid.dataset.audioOnlyBlack = 'true';
              const chNow = channelRef.current;
              const activeProg = chNow.activeProgramId
                ? (chNow.scheduledPrograms || []).find((p) => p.id === chNow.activeProgramId)
                : undefined;
              const clip = activeProg?.playlist[chNow.activeProgramClipIndex || 0];
              handleDeckUnplayableFallback(vid, 'prog', clip);
              return;
            }
            consecutiveDeckFailRef.current = 0;
            restoreDeckAudio(vid);
          }}
          onSeeked={(e) => {
            const vid = e.currentTarget;
            delete vid.dataset.isSeekingResume;
            delete vid.dataset.targetResumeSec;
          }}
          onTimeUpdate={(e) => {
            const vid = e.currentTarget;
            const targetSec = Number(vid.dataset.targetResumeSec || 0);
            if (targetSec > 0 && vid.currentTime >= targetSec - 0.4 && !vid.seeking) {
              delete vid.dataset.isSeekingResume;
              delete vid.dataset.targetResumeSec;
            }
            const chNow = channelRef.current;
            const dur = Number.isFinite(vid.duration) ? vid.duration : 0;
            const remaining = dur > 0 ? dur - vid.currentTime : Infinity;
            const preloadWindow = Math.max(4, chNow?.transmission?.engineSettings?.targetBufferSec ?? 12);
            if (
              chNow?.transmission?.engineSettings?.preloadNextVideo !== false &&
              remaining <= preloadWindow &&
              remaining > 0.2
            ) {
              warmPreloadVideoElement(preloadVideoRef.current, resolveNextPreloadClip(chNow));
            }
          }}
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            if (
              activeProgSeekOnMetadataRef.current !== null &&
              activeProgSeekOnMetadataRef.current > 0.05
            ) {
              const targetSeek = Number.isFinite(vid.duration)
                ? Math.min(Math.max(0, vid.duration - 0.25), activeProgSeekOnMetadataRef.current)
                : activeProgSeekOnMetadataRef.current;
              try {
                vid.currentTime = targetSeek;
              } catch {}
              activeProgSeekOnMetadataRef.current = null;
            }
            if (isVideoDeckAudioOnlyBlack({ readyState: vid.readyState, videoWidth: vid.videoWidth, videoHeight: vid.videoHeight })) {
              vid.muted = true;
              vid.dataset.audioOnlyBlack = 'true';
            }
            const chNowProgMeta = channelRef.current;
            if (
              chNowProgMeta.status === 'PLAYING' &&
              Boolean(chNowProgMeta.activeProgramId) &&
              !chNowProgMeta.activeEveryNMinAd &&
              !chNowProgMeta.liveInput?.active &&
              !(chNowProgMeta.newsCardPlayout?.active && !chNowProgMeta.newsCardPlayout?.pausedAtMs) &&
              vid.paused
            ) {
              vid.play().catch(() => {
                vid.muted = true;
                vid.play().catch(() => {});
              });
            }
            if (Number.isFinite(vid.duration) && vid.duration > 0.5 && vid.duration < 86400) {
              const realDur = Math.max(1, Math.ceil(vid.duration));
              setChannels((prev) =>
                prev.map((c) => {
                  if (!c.activeProgramId) return c;
                  const pIdx = c.activeProgramClipIndex || 0;
                  return {
                    ...c,
                    scheduledPrograms: (c.scheduledPrograms || []).map((p) =>
                      p.id === c.activeProgramId
                        ? {
                            ...p,
                            playlist: p.playlist.map((cl, idx) =>
                              idx === pIdx ? { ...cl, duration: realDur, isTranscoding: false } : cl
                            ),
                          }
                        : p
                    ),
                  };
                })
              );
            }
          }}
          onLoadedData={(e) => {
            const vid = e.currentTarget;
            if (vid.videoWidth === 0 || vid.videoHeight === 0) {
              vid.muted = true;
              vid.dataset.audioOnlyBlack = 'true';
              const chNow = channelRef.current;
              const activeProg = chNow.activeProgramId
                ? (chNow.scheduledPrograms || []).find((p) => p.id === chNow.activeProgramId)
                : undefined;
              const clip = activeProg?.playlist[chNow.activeProgramClipIndex || 0];
              handleDeckUnplayableFallback(vid, 'prog', clip);
            }
          }}
          onError={(e) => {
            const vid = e.currentTarget;
            const chNow = channelRef.current;
            const activeProg = chNow.activeProgramId
              ? (chNow.scheduledPrograms || []).find((p) => p.id === chNow.activeProgramId)
              : undefined;
            const clip = activeProg?.playlist[chNow.activeProgramClipIndex || 0];
            handleDeckUnplayableFallback(vid, 'prog', clip);
          }}
          onEnded={(e) => {
            const endedKey = e.currentTarget.dataset.clipKey || undefined;
            const randSeed = Math.random();
            setChannels((prev) =>
              prev.map((c) => advanceMainPlaybackOnClipEnd(c, endedKey, randSeed))
            );
          }}
        />
        {/* Dedicated Every N Min Commercial Ad Video Deck (never unloads Main or Program decks) */}
        <video
          ref={adVideoRef}
          style={getStudioDeckVideoStyle('ad')}
          playsInline
          autoPlay
          preload="auto"
          crossOrigin="anonymous"
          onCanPlay={(e) => {
            const vid = e.currentTarget;
            if (isVideoDeckAudioOnlyBlack({ readyState: vid.readyState, videoWidth: vid.videoWidth, videoHeight: vid.videoHeight })) {
              vid.muted = true;
              vid.dataset.audioOnlyBlack = 'true';
              handleDeckUnplayableFallback(vid, 'ad', channelRef.current.activeEveryNMinAd);
              return;
            }
            restoreDeckAudio(vid);
            if (
              channel.status === 'PLAYING' &&
              Boolean(channel.activeEveryNMinAd) &&
              vid.paused
            ) {
              vid.play().catch(() => {
                vid.muted = true;
                vid.play().catch(() => {});
              });
            }
          }}
          onPlaying={(e) => {
            const vid = e.currentTarget;
            if (isVideoDeckAudioOnlyBlack({ readyState: vid.readyState, videoWidth: vid.videoWidth, videoHeight: vid.videoHeight })) {
              vid.muted = true;
              vid.dataset.audioOnlyBlack = 'true';
              handleDeckUnplayableFallback(vid, 'ad', channelRef.current.activeEveryNMinAd);
              return;
            }
            consecutiveDeckFailRef.current = 0;
            restoreDeckAudio(vid);
          }}
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            const targetResume = Number(vid.dataset.targetResumeSec || 0);
            if (targetResume > 0.1) {
              delete vid.dataset.targetResumeSec;
              const clamped = Number.isFinite(vid.duration)
                ? Math.min(Math.max(0, vid.duration - 0.25), targetResume)
                : targetResume;
              try {
                vid.currentTime = clamped;
              } catch {}
            }
            if (isVideoDeckAudioOnlyBlack({ readyState: vid.readyState, videoWidth: vid.videoWidth, videoHeight: vid.videoHeight })) {
              vid.muted = true;
              vid.dataset.audioOnlyBlack = 'true';
            } else {
              restoreDeckAudio(vid);
            }
            if (
              channel.status === 'PLAYING' &&
              Boolean(channel.activeEveryNMinAd) &&
              vid.paused
            ) {
              vid.play().catch(() => {
                vid.muted = true;
                vid.play().catch(() => {});
              });
            }
            if (Number.isFinite(vid.duration) && vid.duration > 0.5 && vid.duration < 86400) {
              const realDur = Math.max(1, Math.ceil(vid.duration));
              setChannels((prev) =>
                prev.map((c) => {
                  if (!c.activeEveryNMinAd) return c;
                  const adId = c.activeEveryNMinAd.id;
                  return {
                    ...c,
                    activeEveryNMinAd: {
                      ...c.activeEveryNMinAd,
                      duration: realDur,
                      isTranscoding: false,
                    },
                    everyNMinAds: (c.everyNMinAds || []).map((a) =>
                      a.id === adId ? { ...a, duration: realDur, isTranscoding: false } : a
                    ),
                  };
                })
              );
            }
          }}
          onLoadedData={(e) => {
            const vid = e.currentTarget;
            if (vid.videoWidth === 0 || vid.videoHeight === 0) {
              vid.muted = true;
              vid.dataset.audioOnlyBlack = 'true';
              handleDeckUnplayableFallback(vid, 'ad', channelRef.current.activeEveryNMinAd);
            }
          }}
          onError={(e) => {
            const vid = e.currentTarget;
            handleDeckUnplayableFallback(vid, 'ad', channelRef.current.activeEveryNMinAd);
          }}
          onEnded={(e) => {
            const endedKey = e.currentTarget.dataset.clipKey || undefined;
            const randSeed = Math.random();
            setChannels((prev) =>
              prev.map((c) => advanceMainPlaybackOnClipEnd(c, endedKey, randSeed))
            );
          }}
        />
        {/* Dedicated Live Input Video Deck (USB Camera/HDMI Card, CG Scene Studio, M3U8/HLS) */}
        <video
          ref={liveVideoRef}
          style={getStudioDeckVideoStyle('live')}
          playsInline
          autoPlay
          preload="auto"
          crossOrigin="anonymous"
          onCanPlay={(e) => {
            const vid = e.currentTarget;
            const chNow = channelRef.current;
            const isNewsCam = Boolean(
              chNow?.newsCardPlayout?.active &&
                resolveActiveNewsCardMedia(getActiveNewsCard(chNow.newsCardPlayout).card).kind ===
                  'camera'
            );
            if (
              chNow?.status === 'PLAYING' &&
              (Boolean(chNow.liveInput?.active) || isNewsCam) &&
              !chNow.activeEveryNMinAd &&
              !chNow.activeProgramId &&
              vid.paused
            ) {
              vid.play().catch(() => {
                vid.muted = true;
                vid.play().catch(() => {});
              });
            }
          }}
          onPlaying={(e) => {
            const vid = e.currentTarget;
            const chNow = channelRef.current;
            if (chNow?.liveInput?.muted) {
              vid.muted = true;
            } else {
              restoreDeckAudio(vid);
            }
          }}
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            const chNow = channelRef.current;
            const isNewsCam = Boolean(
              chNow?.newsCardPlayout?.active &&
                resolveActiveNewsCardMedia(getActiveNewsCard(chNow.newsCardPlayout).card).kind ===
                  'camera'
            );
            if (chNow?.liveInput?.muted) {
              vid.muted = true;
            } else {
              restoreDeckAudio(vid);
            }
            if (
              chNow?.status === 'PLAYING' &&
              (Boolean(chNow.liveInput?.active) || isNewsCam) &&
              !chNow.activeEveryNMinAd &&
              !chNow.activeProgramId &&
              vid.paused
            ) {
              vid.play().catch(() => {
                vid.muted = true;
                vid.play().catch(() => {});
              });
            }
          }}
          onError={(e) => {
            const vid = e.currentTarget;
            const rawUrl = (channel.liveInput?.streamUrl || '')
              .trim()
              .replace(/^["']+|["']+$/g, '')
              .trim();
            if (!rawUrl || !channel.liveInput?.active) return;
            const lower = rawUrl.toLowerCase();
            if (
              (lower.startsWith('http://') || lower.startsWith('https://')) &&
              vid.dataset.triedProxyFallback !== 'true'
            ) {
              vid.dataset.triedProxyFallback = 'true';
              vid.src = `/api/live/m3u8-proxy?url=${encodeURIComponent(rawUrl)}`;
              vid.load();
              vid.play().catch(() => {});
            }
          }}
        />
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: 16,
            height: 16,
            opacity: 1,
            overflow: 'hidden',
            pointerEvents: 'none',
            zIndex: -1,
          }}
        >
        <video
          ref={overlayVideoRef}
          style={{ width: 16, height: 16, objectFit: 'fill' }}
          playsInline
          autoPlay
          preload="auto"
          muted
          crossOrigin="anonymous"
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            const pending = Number(vid.dataset.pendingSeek || 0);
            if (pending > 0.1) {
              delete vid.dataset.pendingSeek;
              try {
                vid.currentTime = Number.isFinite(vid.duration)
                  ? Math.min(Math.max(0, vid.duration - 0.2), pending)
                  : pending;
              } catch {}
            }
            if (channel.bottomOverlay?.enabled && channel.bottomOverlay?.keyEnabled !== false && vid.paused) {
              vid.play().catch(() => {});
            }
          }}
          onCanPlay={(e) => {
            const vid = e.currentTarget;
            if (channel.bottomOverlay?.enabled && channel.bottomOverlay?.keyEnabled !== false && vid.paused) {
              vid.play().catch(() => {});
            }
          }}
          onLoadedData={(e) => {
            const vid = e.currentTarget;
            if (vid.readyState >= 2 && (vid.videoWidth === 0 || vid.videoHeight === 0)) {
              handleOverlayVideoFallback(vid, 'bottomOverlay');
            }
          }}
          onError={(e) => {
            handleOverlayVideoFallback(e.currentTarget, 'bottomOverlay');
          }}
          onEnded={(e) => {
            const vid = e.currentTarget;
            const tickedCount = (channel.bottomOverlay?.playlist || []).filter((it) => it && it.enabled !== false).length;
            if (tickedCount <= 1) {
              try {
                vid.currentTime = 0;
              } catch {}
              vid.play().catch(() => {});
              return;
            }
            setChannels((prev) =>
              prev.map((c) => {
                const bot = c.bottomOverlay;
                if (!bot || !bot.playlist || bot.playlist.length <= 1) return c;
                const tickedIndices = bot.playlist
                  .map((it, idx) => (it && it.enabled !== false ? idx : -1))
                  .filter((idx) => idx >= 0);
                if (tickedIndices.length <= 1) return c;
                const curIdx = bot.currentIndex || 0;
                const pos = tickedIndices.indexOf(curIdx);
                const nextIdx =
                  tickedIndices[(pos >= 0 ? pos + 1 : 0) % tickedIndices.length];
                return {
                  ...c,
                  bottomOverlay: { ...bot, currentIndex: nextIdx, currentTime: 0 },
                };
              })
            );
          }}
        />
        <video
          ref={topOverlayVideoRef}
          style={{ width: 16, height: 16, objectFit: 'fill' }}
          playsInline
          autoPlay
          preload="auto"
          muted
          crossOrigin="anonymous"
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            const pending = Number(vid.dataset.pendingSeek || 0);
            if (pending > 0.1) {
              delete vid.dataset.pendingSeek;
              try {
                vid.currentTime = Number.isFinite(vid.duration)
                  ? Math.min(Math.max(0, vid.duration - 0.2), pending)
                  : pending;
              } catch {}
            }
            if (channel.topOverlay?.enabled && channel.topOverlay?.keyEnabled !== false && vid.paused) {
              vid.play().catch(() => {});
            }
          }}
          onCanPlay={(e) => {
            const vid = e.currentTarget;
            if (channel.topOverlay?.enabled && channel.topOverlay?.keyEnabled !== false && vid.paused) {
              vid.play().catch(() => {});
            }
          }}
          onLoadedData={(e) => {
            const vid = e.currentTarget;
            if (vid.readyState >= 2 && (vid.videoWidth === 0 || vid.videoHeight === 0)) {
              handleOverlayVideoFallback(vid, 'topOverlay');
            }
          }}
          onError={(e) => {
            handleOverlayVideoFallback(e.currentTarget, 'topOverlay');
          }}
          onEnded={(e) => {
            const vid = e.currentTarget;
            const tickedCount = (channel.topOverlay?.playlist || []).filter((it) => it && it.enabled !== false).length;
            if (tickedCount <= 1) {
              try {
                vid.currentTime = 0;
              } catch {}
              vid.play().catch(() => {});
              return;
            }
            setChannels((prev) =>
              prev.map((c) => {
                const top = c.topOverlay;
                if (!top || !top.playlist || top.playlist.length <= 1) return c;
                const tickedIndices = top.playlist
                  .map((it, idx) => (it && it.enabled !== false ? idx : -1))
                  .filter((idx) => idx >= 0);
                if (tickedIndices.length <= 1) return c;
                const curIdx = top.currentIndex || 0;
                const pos = tickedIndices.indexOf(curIdx);
                const nextIdx =
                  tickedIndices[(pos >= 0 ? pos + 1 : 0) % tickedIndices.length];
                return {
                  ...c,
                  topOverlay: { ...top, currentIndex: nextIdx, currentTime: 0 },
                };
              })
            );
          }}
        />
        <video
          ref={lShapeVideoRef}
          style={{ width: 16, height: 16, objectFit: 'fill' }}
          playsInline
          autoPlay
          preload="auto"
          muted
          crossOrigin="anonymous"
          onCanPlay={(e) => {
            const vid = e.currentTarget;
            if (channel.lShape?.enabled && vid.paused) {
              vid.play().catch(() => {});
            }
          }}
          onLoadedData={(e) => {
            const vid = e.currentTarget;
            if (vid.readyState >= 2 && (vid.videoWidth === 0 || vid.videoHeight === 0)) {
              handleOverlayVideoFallback(vid, 'lShape');
            }
          }}
          onError={(e) => {
            handleOverlayVideoFallback(e.currentTarget, 'lShape');
          }}
          onEnded={() => {
            setChannels((prev) =>
              prev.map((c) => {
                const lShape = c.lShape;
                if (!lShape || !lShape.playlist || lShape.playlist.length <= 1) return c;
                const tickedIndices = lShape.playlist
                  .map((it, idx) => (it && it.enabled !== false ? idx : -1))
                  .filter((idx) => idx >= 0);
                if (tickedIndices.length === 0) return c;
                const curIdx = lShape.currentIndex || 0;
                const pos = tickedIndices.indexOf(curIdx);
                const nextIdx =
                  tickedIndices[(pos >= 0 ? pos + 1 : 0) % tickedIndices.length];
                return {
                  ...c,
                  lShape: { ...lShape, currentIndex: nextIdx, currentTime: 0 },
                };
              })
            );
          }}
        />
        <video
          ref={newsCardVideoRef}
          playsInline
          autoPlay
          preload="auto"
          crossOrigin="anonymous"
          style={{ width: 64, height: 36, objectFit: 'fill' }}
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            const chNow = channelRef.current;
            if (
              chNow?.newsCardPlayout?.active &&
              chNow.status === 'PLAYING' &&
              !chNow.activeEveryNMinAd &&
              !chNow.activeProgramId &&
              vid.paused
            ) {
              vid.play().catch(() => {
                vid.muted = true;
                vid.play().catch(() => {});
              });
            }
          }}
          onCanPlay={(e) => {
            const vid = e.currentTarget;
            const chNow = channelRef.current;
            if (
              chNow?.newsCardPlayout?.active &&
              chNow.status === 'PLAYING' &&
              !chNow.activeEveryNMinAd &&
              !chNow.activeProgramId &&
              vid.paused
            ) {
              vid.play().catch(() => {
                vid.muted = true;
                vid.play().catch(() => {});
              });
            }
          }}
          onLoadedData={(e) => {
            const vid = e.currentTarget;
            const chNow = channelRef.current;
            if (
              vid.readyState >= 2 &&
              (vid.videoWidth === 0 || vid.videoHeight === 0) &&
              vid.dataset.triedVlcStream !== 'true'
            ) {
              try {
                const parsed = new URL(vid.src, window.location.origin);
                if (
                  parsed.pathname.startsWith('/uploads/') ||
                  parsed.pathname.startsWith('/api/media/by-name/') ||
                  parsed.pathname.startsWith('/api/media/local-file')
                ) {
                  vid.dataset.triedVlcStream = 'true';
                  vid.src = buildTranscodePlayUrl(
                    parsed.pathname + parsed.search,
                    channelRef.current?.transmission?.engineSettings,
                    false
                  );
                  vid.load();
                  vid.play().catch(() => {
                    vid.muted = true;
                    vid.play().catch(() => {});
                  });
                  return;
                }
              } catch {}
            }
            if (
              chNow?.newsCardPlayout?.active &&
              chNow.status === 'PLAYING' &&
              !chNow.activeEveryNMinAd &&
              !chNow.activeProgramId &&
              vid.paused
            ) {
              vid.play().catch(() => {
                vid.muted = true;
                vid.play().catch(() => {});
              });
            }
          }}
          onError={(e) => {
            const vid = e.currentTarget;
            if (vid.dataset.triedVlcStream !== 'true') {
              try {
                const parsed = new URL(vid.src, window.location.origin);
                if (
                  parsed.pathname.startsWith('/uploads/') ||
                  parsed.pathname.startsWith('/api/media/by-name/') ||
                  parsed.pathname.startsWith('/api/media/local-file')
                ) {
                  const expectedKey = vid.dataset.clipKey;
                  fetch(parsed.pathname + parsed.search, { method: 'HEAD' })
                    .then((headRes) => {
                      if (expectedKey && vid.dataset.clipKey !== expectedKey) return;
                      if (headRes.status === 404) {
                        const chNow = channelRef.current;
                        const activeCardNow = chNow?.newsCardPlayout?.active
                          ? getActiveNewsCard(chNow.newsCardPlayout).card
                          : null;
                        const nm = activeCardNow?.videoFileName || '';
                        const retrySrc =
                          activeCardNow?.serverUrl && !String(activeCardNow.serverUrl).startsWith('blob:')
                            ? String(activeCardNow.serverUrl)
                            : nm
                              ? `/api/media/by-name/${encodeURIComponent(nm)}`
                              : parsed.pathname + parsed.search;
                        window.setTimeout(() => {
                          if (expectedKey && vid.dataset.clipKey !== expectedKey) return;
                          vid.src = `${retrySrc}${retrySrc.includes('?') ? '&' : '?'}_t=${Date.now()}`;
                          vid.load();
                          vid.play().catch(() => {
                            vid.muted = true;
                            vid.play().catch(() => {});
                          });
                        }, 400);
                        return;
                      }
                      vid.dataset.triedVlcStream = 'true';
                      vid.src = buildTranscodePlayUrl(
                        parsed.pathname + parsed.search,
                        channelRef.current?.transmission?.engineSettings,
                        false
                      );
                      vid.load();
                      vid.play().catch(() => {
                        vid.muted = true;
                        vid.play().catch(() => {});
                      });
                    })
                    .catch(() => {});
                  return;
                }
              } catch {}
            }
          }}
          onEnded={(e) => {
            const vid = e.currentTarget;
            const chNow = channelRef.current;
            const ncp = chNow?.newsCardPlayout;
            if (!ncp?.active || ncp?.pausedAtMs) return;
            const activeCard = getActiveNewsCard(ncp).card;
            if (!activeCard) return;
            const resolvedMedia = resolveActiveNewsCardMedia(activeCard);
            if (resolvedMedia.kind !== 'video') return;

            // Fixed Duration mode: loop single video seamlessly OR cycle mediaPlaylist clips until card timer ends
            if (activeCard.autoVideoDuration === false) {
              if (resolvedMedia.clipCount > 1) {
                const now = Date.now();
                setChannels((prev) =>
                  prev.map((c) => {
                    if (c.id !== chNow.id || !c.newsCardPlayout?.active) return c;
                    const curCfg = c.newsCardPlayout;
                    return {
                      ...c,
                      newsCardPlayout: {
                        ...curCfg,
                        mediaClipStartedAt: now,
                        cards: curCfg.cards.map((card) =>
                          card.id === activeCard.id
                            ? {
                                ...card,
                                activeMediaIndex:
                                  (resolvedMedia.clipIndex + 1) % resolvedMedia.clipCount,
                              }
                            : card
                        ),
                      },
                    };
                  })
                );
              } else {
                try {
                  vid.currentTime = 0;
                } catch {}
                vid.play().catch(() => {
                  vid.muted = true;
                  vid.play().catch(() => {});
                });
              }
              return;
            }

            // Full Video / Media Playlist mode: advance to next clip inside this card first
            if (resolvedMedia.clipCount > 1 && resolvedMedia.clipIndex + 1 < resolvedMedia.clipCount) {
              const now = Date.now();
              setChannels((prev) =>
                prev.map((c) => {
                  if (c.id !== chNow.id || !c.newsCardPlayout?.active) return c;
                  const curCfg = c.newsCardPlayout;
                  return {
                    ...c,
                    newsCardPlayout: {
                      ...curCfg,
                      mediaClipStartedAt: now,
                      cards: curCfg.cards.map((card) =>
                        card.id === activeCard.id
                          ? { ...card, activeMediaIndex: resolvedMedia.clipIndex + 1 }
                          : card
                      ),
                    },
                  };
                })
              );
              return;
            }

            // Otherwise advance to the next enabled news card (or loop seamlessly back to Card 1)
            const now = Date.now();
            setChannels((prev) =>
              prev.map((c) => {
                if (c.id !== chNow.id || !c.newsCardPlayout?.active) return c;
                const curCfg = c.newsCardPlayout;
                const curIdx = curCfg.cards.findIndex((card) => card.id === curCfg.activeCardId);
                const safeCurIdx = curIdx >= 0 ? curIdx : 0;
                const nextIndex = getNextEnabledNewsCardIndex(
                  curCfg.cards,
                  safeCurIdx,
                  curCfg.loopPlaylist !== false,
                  1
                );
                if (nextIndex < 0) {
                  const stopped = stopNewsCardPlayoutOnChannel(c, curCfg);
                  if (stopped.resumeTarget === 'program' && stopped.resumeTimeSec > 0.05) {
                    pendingProgResumeSeekRef.current = stopped.resumeTimeSec;
                  } else if (stopped.resumeTarget === 'main' && stopped.resumeTimeSec > 0.05) {
                    pendingResumeSeekRef.current = stopped.resumeTimeSec;
                  }
                  return stopped.nextChannel;
                }
                const nextCard = curCfg.cards[nextIndex];
                if (nextIndex === safeCurIdx && resolvedMedia.clipCount <= 1) {
                  try {
                    vid.currentTime = 0;
                  } catch {}
                  vid.play().catch(() => {
                    vid.muted = true;
                    vid.play().catch(() => {});
                  });
                }
                return {
                  ...c,
                  newsCardPlayout: {
                    ...curCfg,
                    currentIndex: nextIndex,
                    activeCardId: nextCard?.id || curCfg.activeCardId,
                    cardStartedAt: now,
                    mediaClipStartedAt: now,
                    cards: curCfg.cards.map((card, i) =>
                      i === nextIndex ? { ...card, activeMediaIndex: 0 } : card
                    ),
                  },
                };
              })
            );
          }}
        />
        <audio
          ref={newsCardBgmAudioRef}
          loop
          preload="auto"
          crossOrigin="anonymous"
        />
        </div>
        </div>
      </div>

      {duplicateImportNotice && (
        <div className="fixed top-12 right-4 z-[60] max-w-md px-3.5 py-2 rounded-lg bg-amber-950/95 border border-amber-500/70 text-amber-200 text-xs font-mono shadow-2xl flex items-center justify-between gap-3">
          <span>{duplicateImportNotice}</span>
          <button
            type="button"
            onClick={() => setDuplicateImportNotice(null)}
            className="text-amber-300 hover:text-white font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* 1. Top Broadcast Header */}
      <Header
        channel={channel}
        isLicensed={isLicensed}
        licenseRecord={licenseRecord}
        onOpenLicenseModal={() => setActiveModal('license')}
        onResetSoftware={handleResetSoftware}
        fixedDisplayIndex={fixedDisplayIndex}
        onChangeFixedDisplay={handleChangeFixedDisplay}
        onLaunchDisplayOutput={handleLaunchDisplayOutput}
        onMinimizeSoftware={() => setIsAppMinimized((prev) => !prev)}
        onCloseSoftware={handleCloseSoftware}
        isAppMinimized={isAppMinimized}
        onOpenCGStudio={() => setActiveModal('logos_overlays')}
      />

      {/* 2. Main Studio Workspace or Minimized Compact Broadcast Bar */}
      {isAppMinimized ? (
        (() => {
          const isDockLive =
            channel.status === 'PLAYING' &&
            (channel.playlist.length > 0 ||
              Boolean(channel.activeProgramId) ||
              Boolean(channel.activeEveryNMinAd) ||
              Boolean(channel.liveInput?.active));
          return (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-6 bg-gradient-to-b from-[#060a14] via-black to-[#050810] select-none">
          <div className="w-full max-w-2xl rounded-2xl bg-[#090f1d] border border-[#1e2a44] shadow-2xl p-6 font-mono space-y-4">
            <div className="flex items-center justify-between border-b border-[#1c273e] pb-3">
              <div className="flex items-center gap-3">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    isDockLive ? 'bg-emerald-400 animate-ping' : 'bg-amber-400'
                  }`}
                />
                <span className="text-xs font-black text-amber-400 tracking-wider uppercase">
                  ASHOKA PLAYOUT — MINIMIZED BROADCAST DOCK
                </span>
              </div>
              <button
                onClick={() => setIsAppMinimized(false)}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 font-mono text-xs font-black flex items-center gap-1.5 shadow-lg shadow-amber-500/25 transition cursor-pointer"
                title="Restore Full Studio Workspace"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Restore Full Studio</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-xl bg-[#060a14] border border-[#1b253b]">
                <div className="text-[10px] text-slate-400 uppercase font-bold">Playout Status</div>
                <div
                  className={`text-xs font-black mt-1 flex items-center gap-1.5 ${
                    isDockLive ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isDockLive ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  <span>
                    {isDockLive
                      ? 'ON AIR (Broadcasting)'
                      : 'STANDBY (Stopped / Ready)'}
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#060a14] border border-[#1b253b]">
                <div className="text-[10px] text-slate-400 uppercase font-bold">Now Playing</div>
                <div className="text-xs font-bold text-white truncate mt-1">
                  {channel.playlist[channel.currentClipIndex]?.title || 'Auto Playout Stream'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#060a14] border border-[#1b253b]">
                <div className="text-[10px] text-slate-400 uppercase font-bold">Quick Playout</div>
                <div className="flex items-center gap-2 mt-1">
                  <button
                    onClick={() => handleTogglePlay(channel.id)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                  >
                    <span>{channel.status === 'PLAYING' ? 'Pause' : 'Play'}</span>
                  </button>
                  <button
                    onClick={() => handleSkipNext(channel.id)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
                  >
                    Next &gt;
                  </button>
                </div>
              </div>
            </div>

            <div className="text-center pt-2 border-t border-[#1c273e]/50">
              <span className="text-[11px] text-slate-400">
                Playout audio, video, graphics, and 2nd display outputs continue broadcasting. Click{' '}
                <button
                  onClick={() => setIsAppMinimized(false)}
                  className="text-amber-400 underline font-bold hover:text-amber-300 cursor-pointer"
                >
                  Restore Full Studio
                </button>{' '}
                to open the full workspace.
              </span>
            </div>
          </div>
        </div>
          );
        })()
      ) : (
        <main className="flex-1 min-h-0 grid grid-cols-12 gap-2.5 px-3 py-2 bg-black overflow-hidden">
          {/* Left Column: 4-Tab Playlist & Live Input Workspace (Only Playlist/Ads Scroll Internally) */}
          <div className="col-span-12 lg:col-span-7 flex flex-col min-h-0 h-full overflow-hidden">
            <LeftPlaylistWorkspace
              channel={channel}
              activeLeftTab={activeLeftTab}
              onChangeLeftTab={setActiveLeftTab}
              onImportVideos={handleImportVideos}
              onImportNativeVideos={handleImportNativeVideos}
              onTakeClip={handleTakeClip}
              onRemoveClip={handleRemoveClip}
              onRemoveFolder={handleRemoveFolder}
              onToggleClipEnabled={handleToggleClipEnabled}
              onToggleFolderEnabled={handleToggleFolderEnabled}
              onMoveClip={handleMoveClip}
              onSetLoopMode={handleSetLoopMode}
              onToggleShuffle={handleToggleShuffle}
              onSkipNext={handleSkipNext}
              onClearPlaylist={handleClearPlaylist}
              onUpdateScheduledPrograms={handleUpdateScheduledPrograms}
              onStartScheduledProgramNow={handleStartScheduledProgramNow}
              onStopScheduledProgramNow={handleStopScheduledProgramNow}
              everyNMinAds={everyNMinAds}
              everyNMinEnabled={everyNMinEnabled}
              everyNMinInterval={everyNMinInterval}
              everyNMinCountdownSec={everyNMinCountdownSec}
              onUpdateEveryNMinAds={handleUpdateEveryNMinAds}
              onTriggerEveryNMinNow={handleTriggerEveryNMinNow}
              onStopEveryNMinNow={handleStopEveryNMinNow}
              onUpdateLiveInput={handleUpdateLiveInput}
              onStartCameraCapture={handleStartCameraCapture}
              onStopLiveInput={handleStopLiveInput}
              onUpdateNewsBanner={handleUpdateNewsBanner}
              onUpdateNewsCardPlayout={handleUpdateNewsCardPlayout}
              onPlayNewsCardNow={handlePlayNewsCardNow}
              onStopNewsCardPlayout={handleStopNewsCardPlayout}
              onNextNewsCard={handleNextNewsCard}
              onPrevNewsCard={handlePrevNewsCard}
              onSaveChannel={handleSaveChannel}
              activeLiveStream={activeCameraStream}
              onOpenModal={setActiveModal}
            />
          </div>

          {/* Right Column: Live Monitor + Transport Bar + 8 Quick Action Buttons */}
          <div className="col-span-12 lg:col-span-5 flex flex-col min-h-0 h-full overflow-hidden">
            <RightMonitorDeck
              channel={channel}
              activeVideoElement={getActiveDeckVideoElement(channel)}
              activeOverlayVideoElement={overlayVideoRef.current}
              activeTopOverlayVideoElement={topOverlayVideoRef.current}
              activeLShapeVideoElement={lShapeVideoRef.current}
              activeNewsCardVideoElement={newsCardVideoRef.current}
              activeLiveCameraVideoElement={liveVideoRef.current}
              onTogglePlay={handleTogglePlay}
              onStartChannel={handleStartChannel}
              onStopChannel={handleStopChannel}
              onOpenExternalDisplay={() => handleLaunchDisplayOutput()}
              channelOnAirSeconds={channelOnAirSeconds}
              onToggleMute={handleToggleMute}
              onToggleSoftwareAudio={handleToggleSoftwareAudio}
              onToggleDisplay2Audio={handleToggleDisplay2Audio}
              onSetAudioOutputTarget={handleSetAudioOutputTarget}
              onStartAudioNow={handleStartAudioNow}
              audioAutoplayBlocked={audioAutoplayBlocked}
              onSeekVideo={handleSeekVideo}
              onImportVideos={handleImportVideos}
              onSelectLeftTab={setActiveLeftTab}
              onOpenModal={setActiveModal}
              fullscreenContainerRef={monitorFullscreenRef}
              onToggleMonitorFullscreen={handleToggleMonitorFullscreen}
              isExternalFullscreenActive={isMonitorFullscreen}
              everyNMinEnabled={everyNMinEnabled}
              everyNMinCountdownSec={everyNMinCountdownSec}
              onAdvanceYouTubeQueue={handleAdvanceYouTubeQueue}
              onYouTubeTimeUpdate={(sec) => {
                youtubeCurrentTimeRef.current = sec;
              }}
              onMonitorBoxElement={handleMonitorBoxElement}
              transparentVideoStage={useStudioHardwareVideoLayer}
              isOccludedByModal={isStudioVideoOccluded}
              reduceGpuLoad={
                isDisplay2OutputLive ||
                Boolean(channel.transmission?.audio?.display2AudioEnabled)
              }
              playbackSnapshot={playbackSnapshot}
              effectivePerformanceLabel={
                resolveEffectivePerformanceMode(channel) === 'low_resource'
                  ? 'i3 SAFE'
                  : channel.transmission?.engineSettings?.performanceMode === 'quality'
                  ? '4K HIGH'
                  : 'AUTO'
              }
              onTogglePerformanceMode={() => {
                const cur = channel.transmission?.engineSettings?.performanceMode || 'auto';
                const nextMode =
                  cur === 'auto'
                    ? 'quality'
                    : cur === 'quality'
                    ? 'low_resource'
                    : 'auto';
                handleUpdateTransmission(channel.id, {
                  ...channel.transmission,
                  engineSettings: {
                    ...(channel.transmission.engineSettings || {
                      performanceMode: 'auto',
                      scalingPreset: '1080p',
                      targetBufferSec: 12,
                      preloadNextVideo: true,
                      hardwareAcceleration: true,
                      autoSkipFailedMedia: true,
                      preferHlsTranscoding: true,
                    }),
                    performanceMode: nextMode,
                  },
                });
              }}
            />
          </div>
        </main>
      )}

      {/* Clean 2nd / 3rd / 4th Fixed Display Output Fullscreen Broadcast Deck */}
      {isExternalOutputView && (
        <ExternalOutputWindow
          channel={channel}
          activeVideoElement={getActiveDeckVideoElement(channel)}
          activeOverlayVideoElement={overlayVideoRef.current}
          activeTopOverlayVideoElement={topOverlayVideoRef.current}
          activeLShapeVideoElement={lShapeVideoRef.current}
          activeNewsCardVideoElement={newsCardVideoRef.current}
          activeLiveCameraVideoElement={liveVideoRef.current}
          targetDisplayIndex={fixedDisplayIndex}
          onExitOutputMode={() => {
            setIsExternalOutputView(false);
            try {
              if (new URLSearchParams(window.location.search).get('output') === 'true') {
                window.history.replaceState({}, '', window.location.pathname);
              }
            } catch {}
          }}
        />
      )}

      {/* 3. Unified Professional Broadcast Playout Bottom Console + Footer */}
      <BottomControlCards
        channel={channel}
        onOpenModal={setActiveModal}
        onLaunchDisplayOutput={() => handleLaunchDisplayOutput()}
        onImportVideos={handleImportVideos}
        onSelectLeftTab={setActiveLeftTab}
        everyNMinEnabled={everyNMinEnabled}
        everyNMinCountdownSec={everyNMinCountdownSec}
      />

      {/* 4. Interactive Feature & Studio Modals */}
      <StudioFeatureModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        channel={channel}
        onUpdateGraphics={handleUpdateGraphics}
        onUpdateBottomOverlay={handleUpdateBottomOverlay}
        onUpdateTopOverlay={handleUpdateTopOverlay}
        onUpdateLShape={handleUpdateLShape}
        onUpdateNewsBanner={handleUpdateNewsBanner}
        onUpdateTransmission={handleUpdateTransmission}
        isLicensed={isLicensed}
        licenseRecord={licenseRecord}
        onActivateLicense={(active, updatedRecord) => {
          if (updatedRecord && verifyLicenseSignature(updatedRecord)) {
            setLicenseRecord(updatedRecord);
            const liveEval = evaluateLicenseStatus(updatedRecord);
            setIsLicensed(liveEval.isValidAndActive);
          } else if (licenseRecord) {
            const liveEval = evaluateLicenseStatus(licenseRecord);
            setIsLicensed(liveEval.isValidAndActive);
          } else {
            setIsLicensed(active);
          }
        }}
        liveCameraActive={liveCameraActive}
        onToggleLiveCamera={handleToggleLiveCamera}
        everyNMinEnabled={everyNMinEnabled}
        everyNMinInterval={everyNMinInterval}
        onChangeEveryNMin={(enabled, interval) => {
          handleUpdateEveryNMinAds(
            (prevAds) => prevAds,
            enabled,
            interval as EveryNMinIntervalOption
          );
        }}
        activeVideoElement={getActiveDeckVideoElement(channel)}
        activeOverlayVideoElement={overlayVideoRef.current}
        activeTopOverlayVideoElement={topOverlayVideoRef.current}
        activeLShapeVideoElement={lShapeVideoRef.current}
        onTogglePlay={handleTogglePlay}
        onSkipNext={handleSkipNext}
        onImportVideos={handleImportVideos}
        onUpdateLiveInput={handleUpdateLiveInput}
        onStartCameraCapture={handleStartCameraCapture}
        onStopLiveInput={handleStopLiveInput}
        onSaveChannel={handleSaveChannel}
        activeLiveStream={activeCameraStream}
      />
    </div>
  );
}

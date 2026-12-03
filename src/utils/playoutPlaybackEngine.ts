import { TVChannel, LShapeConfig, EveryNMinAdItem, NewsCardPlayoutConfig } from '../types/playout';
import { swfEngine } from '../services/swfEngine';
import { compactChannel } from './stateCompactor';

/**
 * Stamps pausedAtMs on an active News Card Playout config when interrupted by a Scheduled Program
 * or Every N Min Ad, preserving exact activeCardId, currentIndex, and activeMediaIndex.
 */
export function pauseNewsCardForInterruption(
  ncp: NewsCardPlayoutConfig | undefined,
  nowMs: number = Date.now()
): NewsCardPlayoutConfig | undefined {
  if (!ncp || !ncp.active) return ncp;
  if (ncp.pausedAtMs && ncp.pausedAtMs > 0) return ncp;
  return {
    ...ncp,
    pausedAtMs: nowMs,
  };
}

/**
 * Resumes an active News Card Playout from the EXACT paused card & elapsed hold time after
 * a Scheduled Program or Every N Min Ad finishes (never resetting back to Card #1).
 */
export function resumeNewsCardAfterInterruption(
  ncp: NewsCardPlayoutConfig | undefined,
  nowMs: number = Date.now()
): NewsCardPlayoutConfig | undefined {
  if (!ncp || !ncp.active) return ncp;
  const pausedAt = Number(ncp.pausedAtMs) || 0;
  const pauseDeltaMs = pausedAt > 0 ? Math.max(0, nowMs - pausedAt) : 0;
  return {
    ...ncp,
    pausedAtMs: null,
    cardStartedAt:
      ncp.cardStartedAt && ncp.cardStartedAt > 0
        ? ncp.cardStartedAt + pauseDeltaMs
        : nowMs,
    mediaClipStartedAt:
      ncp.mediaClipStartedAt && ncp.mediaClipStartedAt > 0
        ? ncp.mediaClipStartedAt + pauseDeltaMs
        : nowMs,
  };
}

/**
 * Transitions a channel into News Card Playout while cleanly pausing and saving BOTH
 * any active Main Playlist position AND any active Scheduled Program Playlist position.
 */
export function startNewsCardPlayoutOnChannel(
  ch: TVChannel,
  nextNewsCardConfig: NewsCardPlayoutConfig,
  pausedMainSec: number = 0,
  pausedProgSec: number = 0
): TVChannel {
  const safeMainTime = pausedMainSec > 0.05 ? pausedMainSec : ch.currentTime || 0;
  const safeProgTime = pausedProgSec > 0.05 ? pausedProgSec : ch.activeProgramTime || 0;

  const savedMain =
    ch.savedMainPlaybackState ||
    (!ch.newsCardPlayout?.active &&
    !ch.liveInput?.active &&
    !ch.activeProgramId &&
    !ch.activeEveryNMinAd &&
    ch.playlist.length > 0
      ? {
          clipIndex: ch.currentClipIndex,
          currentTime: safeMainTime,
        }
      : null);

  const savedProg = ch.activeProgramId
    ? {
        programId: ch.activeProgramId,
        clipIndex: ch.activeProgramClipIndex || 0,
        currentTime: safeProgTime,
      }
    : ch.savedProgramPlaybackState || null;

  return {
    ...ch,
    status: 'PLAYING',
    savedMainPlaybackState: savedMain,
    savedProgramPlaybackState: savedProg,
    activeEveryNMinAd: null,
    activeProgramId: null,
    newsCardPlayout: {
      ...nextNewsCardConfig,
      active: true,
      isPlaying: nextNewsCardConfig.isPlaying ?? true,
      pausedAtMs: null,
    },
  };
}

/**
 * Stops News Card Playout and resumes either the interrupted Scheduled Program Playlist
 * (keeping savedMainPlaybackState intact for after the Program ends) OR the Main Playlist.
 */
export function stopNewsCardPlayoutOnChannel(
  ch: TVChannel,
  nextNewsCardConfig: NewsCardPlayoutConfig
): {
  nextChannel: TVChannel;
  resumeTarget: 'program' | 'main' | 'none';
  resumeTimeSec: number;
} {
  const closedNewsCard: NewsCardPlayoutConfig = {
    ...nextNewsCardConfig,
    active: false,
    isPlaying: false,
    pausedAtMs: null,
  };

  const savedProg = ch.savedProgramPlaybackState;
  const matchingProg = savedProg
    ? (ch.scheduledPrograms || []).find((p) => p.id === savedProg.programId && p.enabled !== false)
    : undefined;
  const enabledProgClips = matchingProg
    ? matchingProg.playlist
        .map((cl, idx) => (cl.enabled !== false ? idx : -1))
        .filter((idx) => idx >= 0)
    : [];

  if (savedProg && matchingProg && enabledProgClips.length > 0) {
    let safeProgClipIdx = Math.max(
      0,
      Math.min(matchingProg.playlist.length - 1, savedProg.clipIndex || 0)
    );
    let restoredProgTime = savedProg.currentTime || 0;
    if (matchingProg.playlist[safeProgClipIdx]?.enabled === false) {
      safeProgClipIdx =
        enabledProgClips.find((idx) => idx > safeProgClipIdx) ?? enabledProgClips[0];
      restoredProgTime = 0;
    }
    return {
      resumeTarget: 'program',
      resumeTimeSec: restoredProgTime,
      nextChannel: {
        ...ch,
        loopCycle: (ch.loopCycle || 0) + 1,
        activeProgramId: matchingProg.id,
        activeProgramClipIndex: safeProgClipIdx,
        activeProgramTime: restoredProgTime,
        savedProgramPlaybackState: null,
        newsCardPlayout: closedNewsCard,
        status: 'PLAYING',
      },
    };
  }

  const savedMain = ch.savedMainPlaybackState;
  const enabledMainIndices = ch.playlist
    .map((cl, idx) => (cl.enabled !== false ? idx : -1))
    .filter((idx) => idx >= 0);
  let restoredIdx =
    savedMain && ch.playlist.length > 0
      ? Math.max(0, Math.min(ch.playlist.length - 1, savedMain.clipIndex))
      : ch.currentClipIndex;
  let restoredTime = savedMain ? savedMain.currentTime : ch.currentTime;
  if (enabledMainIndices.length > 0 && ch.playlist[restoredIdx]?.enabled === false) {
    restoredIdx =
      enabledMainIndices.find((idx) => idx > restoredIdx) ?? enabledMainIndices[0];
    restoredTime = 0;
  }

  return {
    resumeTarget: savedMain ? 'main' : 'none',
    resumeTimeSec: restoredTime || 0,
    nextChannel: {
      ...ch,
      loopCycle: (ch.loopCycle || 0) + 1,
      currentClipIndex: restoredIdx,
      currentTime: restoredTime,
      savedMainPlaybackState: null,
      savedProgramPlaybackState: null,
      newsCardPlayout: closedNewsCard,
      status:
        ch.playlist.length > 0 || ch.liveInput?.active ? ch.status : 'STOPPED',
    },
  };
}

export interface VideoDeckSnapshot {
  readyState: number;
  currentTime: number;
}

/**
 * Reads an accurate paused timestamp from a HTMLVideoElement when loaded, falling back cleanly
 * to the tracked channel state timestamp when metadata is not yet ready or video is SWF/stream.
 */
export function captureDeckPausedTimeSec(
  videoEl: VideoDeckSnapshot | null | undefined,
  fallbackSec: number = 0
): number {
  const safeFallback =
    typeof fallbackSec === 'number' && Number.isFinite(fallbackSec) && fallbackSec > 0
      ? fallbackSec
      : 0;
  if (
    videoEl &&
    videoEl.readyState >= 1 &&
    typeof videoEl.currentTime === 'number' &&
    Number.isFinite(videoEl.currentTime) &&
    videoEl.currentTime >= 0
  ) {
    return videoEl.currentTime > 0 ? videoEl.currentTime : safeFallback;
  }
  return safeFallback;
}

/**
 * Resolves the target playback seek offset when loading or resuming a deck:
 * 1. Explicit in-place preservation (URL hydration / decoder upgrade)
 * 2. Pending one-shot resume seek ref
 * 3. Persisted channel timestamp (e.g. currentTime or activeProgramTime set on Ad/Program exit)
 */
export function resolveDeckResumeTargetSec(opts: {
  preserveCurrentSec?: number | null;
  pendingResumeSeekSec?: number | null;
  channelTimeSec?: number | null;
}): number {
  const { preserveCurrentSec, pendingResumeSeekSec, channelTimeSec } = opts;
  if (
    typeof preserveCurrentSec === 'number' &&
    Number.isFinite(preserveCurrentSec) &&
    preserveCurrentSec > 0
  ) {
    return preserveCurrentSec;
  }
  if (
    typeof pendingResumeSeekSec === 'number' &&
    Number.isFinite(pendingResumeSeekSec) &&
    pendingResumeSeekSec > 0
  ) {
    return pendingResumeSeekSec;
  }
  if (
    typeof channelTimeSec === 'number' &&
    Number.isFinite(channelTimeSec) &&
    channelTimeSec > 0
  ) {
    return channelTimeSec;
  }
  return 0;
}

/**
 * Determines whether an already-loaded HTMLVideoElement sitting paused at the interrupted frame
 * should stay in-place instead of seeking or reloading (preventing 00:00 restarts or keyframe stalls).
 */
export function shouldKeepExistingVideoFrameInPlace(opts: {
  alreadyHasSameValidSrc: boolean;
  currentVideoSec: number;
  resumeTargetSec: number;
  isVideoEnded?: boolean;
}): boolean {
  const { alreadyHasSameValidSrc, currentVideoSec, resumeTargetSec, isVideoEnded } = opts;
  if (!alreadyHasSameValidSrc || isVideoEnded) return false;
  if (!(typeof resumeTargetSec === 'number' && Number.isFinite(resumeTargetSec) && resumeTargetSec > 0.05)) {
    return false;
  }
  if (!(typeof currentVideoSec === 'number' && Number.isFinite(currentVideoSec) && currentVideoSec > 0.05)) {
    return false;
  }
  return Math.abs(currentVideoSec - resumeTargetSec) < 2.5;
}

/**
 * Returns the real-time active deck playback time in seconds across Ad, Program, and Main Playlist.
 */
export function getActiveChannelPlaybackTimeSec(
  ch: TVChannel,
  activeVideoEl?: VideoDeckSnapshot | null
): number {
  if (ch.activeEveryNMinAd) {
    return captureDeckPausedTimeSec(activeVideoEl, ch.everyNMinTime || 0);
  }
  if (ch.activeProgramId) {
    return captureDeckPausedTimeSec(activeVideoEl, ch.activeProgramTime || 0);
  }
  return captureDeckPausedTimeSec(activeVideoEl, ch.currentTime || 0);
}

/**
 * Transitions a channel into a Scheduled Program while preserving the paused Main Playlist position.
 * Clears any active Every N Min Ad overlay without losing an already-saved Main Playlist checkpoint.
 */
export function startScheduledProgramOnChannel(
  ch: TVChannel,
  programId: string,
  pausedMainSec: number,
  todayStr: string,
  forceEnableFirstClip: boolean = false
): TVChannel {
  const targetProg = (ch.scheduledPrograms || []).find((p) => p.id === programId);
  if (!targetProg) return ch;

  let firstEnabledClipIdx = targetProg.playlist.findIndex((cl) => cl.enabled !== false);
  const needForceEnableFirst =
    forceEnableFirstClip && firstEnabledClipIdx === -1 && targetProg.playlist.length > 0;
  if (needForceEnableFirst) {
    firstEnabledClipIdx = 0;
  }
  if (firstEnabledClipIdx === -1) return ch;

  const firstClip = targetProg.playlist[firstEnabledClipIdx];
  if (
    firstClip &&
    swfEngine.isSwfUrl(firstClip.url, firstClip.fileName || firstClip.title)
  ) {
    swfEngine.restartSwf(firstClip.url);
  }

  // If Main Playlist was active (neither Program, Ad, Live Input, nor News Card already active), pause-save its exact timestamp
  const preservedMainState =
    ch.activeProgramId || ch.activeEveryNMinAd || ch.liveInput?.active || ch.newsCardPlayout?.active
      ? ch.savedMainPlaybackState ||
        (ch.liveInput?.active || ch.newsCardPlayout?.active
          ? undefined
          : {
              clipIndex: ch.currentClipIndex,
              currentTime: pausedMainSec > 0 ? pausedMainSec : ch.currentTime || 0,
            })
      : {
          clipIndex: ch.currentClipIndex,
          currentTime: pausedMainSec,
        };

  return {
    ...ch,
    status: 'PLAYING',
    loopCycle: (ch.loopCycle || 0) + 1,
    activeEveryNMinAd: null,
    everyNMinQueue: [],
    everyNMinTime: 0,
    activeProgramId: programId,
    activeProgramClipIndex: firstEnabledClipIdx,
    activeProgramTime: 0,
    savedProgramPlaybackState: null,
    savedMainPlaybackState: preservedMainState,
    newsCardPlayout: pauseNewsCardForInterruption(ch.newsCardPlayout),
    scheduledPrograms: (ch.scheduledPrograms || []).map((p) =>
      p.id === programId
        ? {
            ...p,
            enabled: true,
            playlist: needForceEnableFirst
              ? p.playlist.map((cl, idx) => (idx === 0 ? { ...cl, enabled: true } : cl))
              : p.playlist,
            status: 'playing',
            lastTriggeredDate: todayStr,
          }
        : p
    ),
  };
}

/**
 * Transitions a channel into an Every N Min Commercial Ad break while preserving the exact paused
 * clip & timestamp of either an active Scheduled Program OR the Main Playlist.
 */
export function triggerEveryNMinAdOnChannel(
  ch: TVChannel,
  queueToPlay: EveryNMinAdItem[],
  pausedMainSec: number,
  pausedProgSec: number
): TVChannel {
  if (!queueToPlay || queueToPlay.length === 0) return ch;
  const [firstAd, ...restQueue] = queueToPlay;
  if (swfEngine.isSwfUrl(firstAd.url, firstAd.fileName || firstAd.title)) {
    swfEngine.restartSwf(firstAd.url);
  }

  const heldLShape =
    ch.lShape && ch.lShape.enabled
      ? {
          ...ch.lShape,
          periodicActive: false,
          pendingAfterAd:
            ch.lShape.periodicActive !== false ? true : Boolean(ch.lShape.pendingAfterAd),
          currentTime: 0,
        }
      : ch.lShape;

  return {
    ...ch,
    status: 'PLAYING',
    loopCycle: (ch.loopCycle || 0) + 1,
    activeEveryNMinAd: firstAd,
    everyNMinQueue: restQueue,
    everyNMinTime: 0,
    lShape: heldLShape,
    newsCardPlayout: pauseNewsCardForInterruption(ch.newsCardPlayout),
    savedProgramPlaybackState:
      !ch.activeEveryNMinAd && ch.activeProgramId
        ? {
            programId: ch.activeProgramId,
            clipIndex: ch.activeProgramClipIndex || 0,
            currentTime: pausedProgSec,
          }
        : ch.savedProgramPlaybackState,
    savedMainPlaybackState:
      ch.activeEveryNMinAd || ch.activeProgramId || ch.liveInput?.active || ch.newsCardPlayout?.active
        ? ch.savedMainPlaybackState
        : {
            clipIndex: ch.currentClipIndex,
            currentTime: pausedMainSec,
          },
  };
}

// Computes unique cycle key for active playing clip across Main Playlist, Scheduled Program, or Every N Min Ad
export function getActivePlaybackCycleKey(c: TVChannel): string {
  const activeAd = c.activeEveryNMinAd;
  const activeProg = c.activeProgramId
    ? (c.scheduledPrograms || []).find((p) => p.id === c.activeProgramId)
    : undefined;
  const clip = c.playlist[c.currentClipIndex];
  const clipBaseId = activeAd
    ? `ad:${activeAd.id}`
    : activeProg
    ? `prog:${activeProg.id}:${c.activeProgramClipIndex || 0}`
    : `main:${clip?.id || ''}:${c.currentClipIndex}`;
  return `${clipBaseId}:cycle:${c.loopCycle || 0}`;
}

// Pure, idempotent state updater to transition to the next video when a clip finishes
export function advanceMainPlaybackOnClipEnd(
  c: TVChannel,
  expectedCycleKey?: string,
  randSeed: number = 0.5
): TVChannel {
  const currentCycleKey = getActivePlaybackCycleKey(c);
  const activeAd = c.activeEveryNMinAd;
  const activeProg = c.activeProgramId
    ? (c.scheduledPrograms || []).find((p) => p.id === c.activeProgramId)
    : undefined;
  const activeClip = activeAd
    ? activeAd
    : activeProg
    ? activeProg.playlist[c.activeProgramClipIndex || 0]
    : c.playlist[c.currentClipIndex];

  // Flexible cycle key matching: when both expected & current carry explicit ':cycle:N' suffixes, require exact cycle match
  if (expectedCycleKey) {
    const hasExpectedCycle = expectedCycleKey.includes(':cycle:');
    const basePrefix = currentCycleKey.split(':cycle:')[0];
    const isMatch =
      expectedCycleKey === currentCycleKey ||
      (!hasExpectedCycle && expectedCycleKey.startsWith(basePrefix)) ||
      (activeClip?.id && expectedCycleKey === activeClip.id) ||
      (activeClip?.title && expectedCycleKey === activeClip.title);
    if (!isMatch) {
      return c;
    }
  }

  const nextCycle = (c.loopCycle || 0) + 1;
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;

  // 1. If an Every N Min Commercial Ad just finished playing:
  if (c.activeEveryNMinAd) {
    const queue = (c.everyNMinQueue || []).filter((q) => q && q.enabled !== false);
    if (queue.length > 0) {
      const [nextAd, ...remainingQueue] = queue;
      if (swfEngine.isSwfUrl(nextAd.url, nextAd.fileName || nextAd.title)) {
        swfEngine.restartSwf(nextAd.url);
      }
      return {
        ...c,
        status: 'PLAYING',
        loopCycle: nextCycle,
        activeEveryNMinAd: nextAd,
        everyNMinQueue: remainingQueue,
        everyNMinTime: 0,
      };
    }

    // Ad break finished! Resume L-Shape if queued
    const shouldActivateLShapeAfterAd = Boolean(
      c.lShape?.enabled &&
        (c.lShape.playlist?.length || 0) > 0 &&
        c.lShape.pendingAfterAd
    );
    const resumedLShape: LShapeConfig | undefined = c.lShape
      ? {
          ...c.lShape,
          periodicActive: shouldActivateLShapeAfterAd ? true : c.lShape.periodicActive,
          pendingAfterAd: false,
          currentTime: shouldActivateLShapeAfterAd ? 0 : c.lShape.currentTime || 0,
          periodicCounter: shouldActivateLShapeAfterAd ? 0 : c.lShape.periodicCounter || 0,
        }
      : c.lShape;

    // If Every N Min Ad interrupted an active Program Playlist, resume the Program Playlist from its paused timestamp:
    const savedProg = c.savedProgramPlaybackState;
    const targetSavedProg = savedProg
      ? (c.scheduledPrograms || []).find(
          (p) => p.id === savedProg.programId && p.enabled !== false
        )
      : undefined;
    if (savedProg && targetSavedProg) {
      const enabledProgIndices = targetSavedProg.playlist
        .map((cl, idx) => (cl.enabled !== false ? idx : -1))
        .filter((idx) => idx >= 0);
      if (enabledProgIndices.length > 0) {
        const safeProgClipIdx =
          targetSavedProg.playlist[savedProg.clipIndex]?.enabled !== false
            ? savedProg.clipIndex
            : enabledProgIndices.find((idx) => idx >= savedProg.clipIndex) ??
              enabledProgIndices[0];
        const resumeProgTime =
          safeProgClipIdx === savedProg.clipIndex ? savedProg.currentTime : 0;
        const resumedProgClip = targetSavedProg.playlist[safeProgClipIdx];
        if (
          resumedProgClip &&
          swfEngine.isSwfUrl(
            resumedProgClip.url,
            resumedProgClip.fileName || resumedProgClip.title
          )
        ) {
          swfEngine.resumeSwfAt(resumedProgClip.url, resumeProgTime);
        }
        return {
          ...c,
          status: 'PLAYING',
          loopCycle: nextCycle,
          activeEveryNMinAd: null,
          everyNMinQueue: [],
          everyNMinTime: 0,
          activeProgramId: savedProg.programId,
          activeProgramClipIndex: safeProgClipIdx,
          activeProgramTime: resumeProgTime,
          savedProgramPlaybackState: null,
          lShape: resumedLShape,
        };
      }
    }

    // Resume Main Playlist from saved paused position:
    const saved = c.savedMainPlaybackState;
    const enabledMainIndices = c.playlist
      .map((cl, idx) => (cl.enabled !== false ? idx : -1))
      .filter((idx) => idx >= 0);
    let safeSavedIdx =
      saved && c.playlist.length > 0
        ? Math.max(0, Math.min(c.playlist.length - 1, saved.clipIndex))
        : c.currentClipIndex;
    let resumeMainTime = saved ? saved.currentTime : c.currentTime;
    if (enabledMainIndices.length > 0 && c.playlist[safeSavedIdx]?.enabled === false) {
      safeSavedIdx =
        enabledMainIndices.find((idx) => idx > safeSavedIdx) ?? enabledMainIndices[0];
      resumeMainTime = 0;
    }
    const resumedMainClip = c.playlist[safeSavedIdx];
    if (
      resumedMainClip &&
      swfEngine.isSwfUrl(
        resumedMainClip.url,
        resumedMainClip.fileName || resumedMainClip.title
      )
    ) {
      swfEngine.resumeSwfAt(resumedMainClip.url, resumeMainTime);
    }
    const hasAnyPlayable =
      enabledMainIndices.length > 0 ||
      Boolean(c.activeProgramId) ||
      Boolean(c.liveInput?.active) ||
      Boolean(c.newsCardPlayout?.active) ||
      (c.scheduledPrograms || []).some(
        (p) => p.enabled !== false && p.playlist.some((cl) => cl.enabled !== false)
      );

    return {
      ...c,
      loopCycle: nextCycle,
      activeEveryNMinAd: null,
      everyNMinQueue: [],
      everyNMinTime: 0,
      currentClipIndex: c.newsCardPlayout?.active ? c.currentClipIndex : safeSavedIdx,
      currentTime: c.newsCardPlayout?.active ? c.currentTime : resumeMainTime,
      savedMainPlaybackState: c.newsCardPlayout?.active ? c.savedMainPlaybackState : null,
      lShape: resumedLShape,
      newsCardPlayout: resumeNewsCardAfterInterruption(c.newsCardPlayout),
      status: hasAnyPlayable ? 'PLAYING' : 'STOPPED',
    };
  }

  // 2. If a Scheduled Program clip just finished playing its FULL duration:
  if (c.activeProgramId) {
    const progs = c.scheduledPrograms || [];
    const activeProgIdx = progs.findIndex((p) => p.id === c.activeProgramId);
    const activeProg = activeProgIdx >= 0 ? progs[activeProgIdx] : undefined;
    const curProgClipIdx = c.activeProgramClipIndex || 0;

    let nextEnabledProgClipIdx = -1;
    if (activeProg && activeProg.enabled !== false && activeProg.playlist.length > 0) {
      for (let i = curProgClipIdx + 1; i < activeProg.playlist.length; i++) {
        if (activeProg.playlist[i]?.enabled !== false) {
          nextEnabledProgClipIdx = i;
          break;
        }
      }
    }

    if (activeProg && nextEnabledProgClipIdx >= 0) {
      const nextProgClip = activeProg.playlist[nextEnabledProgClipIdx];
      if (nextProgClip && swfEngine.isSwfUrl(nextProgClip.url, nextProgClip.fileName || nextProgClip.title)) {
        swfEngine.restartSwf(nextProgClip.url);
      }
      return {
        ...c,
        status: 'PLAYING',
        loopCycle: nextCycle,
        activeProgramClipIndex: nextEnabledProgClipIdx,
        activeProgramTime: 0,
      };
    }

    // Program finished all its enabled clips! Mark completed/triggered today & resume Main Playlist at exact paused position:
    const updatedProgs = progs.map((p) => {
      if (p.id !== c.activeProgramId) return p;
      const isOneTimeProg =
        p.scheduleType === 'one_time' || p.scheduleType === 'once' || !p.scheduleType;
      return {
        ...p,
        status: isOneTimeProg ? ('completed' as const) : ('scheduled' as const),
        completed: isOneTimeProg,
        lastTriggeredDate: todayStr,
      };
    });

    const saved = c.savedMainPlaybackState;
    const enabledMainIndices = c.playlist
      .map((cl, idx) => (cl.enabled !== false ? idx : -1))
      .filter((idx) => idx >= 0);
    let safeMainIdx =
      saved && c.playlist.length > 0
        ? Math.max(0, Math.min(c.playlist.length - 1, saved.clipIndex))
        : Math.max(0, Math.min(Math.max(0, c.playlist.length - 1), c.currentClipIndex));
    let resumeMainTime = saved ? saved.currentTime : 0;
    if (enabledMainIndices.length > 0 && c.playlist[safeMainIdx]?.enabled === false) {
      safeMainIdx =
        enabledMainIndices.find((idx) => idx > safeMainIdx) ?? enabledMainIndices[0];
      resumeMainTime = 0;
    }
    const resumedMainClip = c.playlist[safeMainIdx];
    if (resumedMainClip && swfEngine.isSwfUrl(resumedMainClip.url, resumedMainClip.fileName || resumedMainClip.title)) {
      swfEngine.resumeSwfAt(resumedMainClip.url, resumeMainTime);
    }

    return {
      ...c,
      loopCycle: nextCycle,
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
        Boolean(c.liveInput?.active) ||
        Boolean(c.newsCardPlayout?.active)
          ? 'PLAYING'
          : 'STOPPED',
      scheduledPrograms: updatedProgs,
    };
  }

  // 3. Standard Main Channel Playlist clip ended:
  const candidateIndices = c.playlist
    .map((it, idx) => (it && it.enabled !== false ? idx : -1))
    .filter((idx) => idx >= 0);

  if (candidateIndices.length === 0) {
    return { ...c, status: 'STOPPED', currentTime: 0 };
  }

  const currentItem = c.playlist[c.currentClipIndex];
  let nextIdx = candidateIndices[0];
  let nextPlayedIds = [...(c.playedClipIds || [])];
  if (currentItem?.id && currentItem.enabled !== false && !nextPlayedIds.includes(currentItem.id)) {
    nextPlayedIds.push(currentItem.id);
  }

  if (c.shuffle && candidateIndices.length > 1) {
    let unplayedIndices = candidateIndices.filter((idx) => {
      const id = c.playlist[idx]?.id;
      return id && !nextPlayedIds.includes(id) && idx !== c.currentClipIndex;
    });
    if (unplayedIndices.length === 0) {
      if (c.loopMode === 'off') {
        return {
          ...c,
          status: 'STOPPED',
          loopCycle: nextCycle,
          currentClipIndex: candidateIndices[0],
          currentTime: 0,
          playedClipIds: [],
        };
      }
      nextPlayedIds = [];
      unplayedIndices = candidateIndices.filter((idx) => idx !== c.currentClipIndex);
    }
    const pickPos = Math.min(
      unplayedIndices.length - 1,
      Math.floor(Math.max(0, Math.min(0.999999, randSeed)) * unplayedIndices.length)
    );
    const pickedIdx = unplayedIndices[pickPos] ?? candidateIndices[0];
    nextIdx = pickedIdx;
    const pickedId = c.playlist[nextIdx]?.id;
    if (pickedId && !nextPlayedIds.includes(pickedId)) {
      nextPlayedIds.push(pickedId);
    }
  } else {
    // Sequential playback across enabled items: 1st Enabled Video -> 2nd Enabled Video -> ...
    const nextAfterCurrent = candidateIndices.find((idx) => idx > c.currentClipIndex);
    if (nextAfterCurrent !== undefined) {
      nextIdx = nextAfterCurrent;
    } else {
      // Reached end of Main Playlist enabled items
      if (c.loopMode === 'off') {
        return {
          ...c,
          status: 'STOPPED',
          loopCycle: nextCycle,
          currentClipIndex: candidateIndices[0],
          currentTime: 0,
          playedClipIds: [],
        };
      }
      nextIdx = candidateIndices[0];
      nextPlayedIds = [];
    }
  }

  const nextMainClip = c.playlist[nextIdx];
  if (nextMainClip && swfEngine.isSwfUrl(nextMainClip.url, nextMainClip.fileName || nextMainClip.title)) {
    swfEngine.restartSwf(nextMainClip.url);
  }

  return {
    ...c,
    status: 'PLAYING',
    loopCycle: nextCycle,
    currentClipIndex: nextIdx,
    currentTime: 0,
    playedClipIds: nextPlayedIds,
  };
}

// Builds a safe cloneable payload for BroadcastChannel & /api/playout/live-sync synchronization across windows
export function buildBroadcastChannelPayload(ch: TVChannel): any {
  if (!ch) return ch;
  const sanitizeClip = (cl: any) => {
    if (!cl) return cl;
    const { file, ...rest } = cl;
    const rawUrl = String(rest.serverUrl || rest.videoUrl || rest.url || '');
    const nameHint = String(rest.fileName || rest.title || rest.label || '').trim();
    const fallbackByName = nameHint ? `/api/media/by-name/${encodeURIComponent(nameHint)}` : '';
    const safeServerUrl =
      rest.serverUrl ||
      (!rawUrl.startsWith('blob:') && !rawUrl.startsWith('data:') && rawUrl
        ? rawUrl
        : fallbackByName);
    return {
      ...rest,
      serverUrl: safeServerUrl || rest.serverUrl,
    };
  };

  const prepared = {
    ...ch,
    status: ch.status || 'STOPPED',
    currentClipIndex: ch.currentClipIndex || 0,
    currentTime: ch.currentTime || 0,
    loopCycle: ch.loopCycle || 0,
    activeProgramId: ch.activeProgramId ?? null,
    activeProgramClipIndex: ch.activeProgramClipIndex ?? 0,
    activeProgramTime: ch.activeProgramTime ?? 0,
    everyNMinTime: ch.everyNMinTime ?? 0,
    everyNMinQueue: Array.isArray(ch.everyNMinQueue) ? ch.everyNMinQueue.map(sanitizeClip) : [],
    liveInput: ch.liveInput ? { ...ch.liveInput } : null,
    playbackContext:
      ch.playbackContext ??
      (ch.activeEveryNMinAd
        ? 'everyNMinAd'
        : ch.activeProgramId
        ? 'program'
        : ch.liveInput?.active
        ? 'live'
        : 'main'),
    playlist: (ch.playlist || []).map(sanitizeClip),
    scheduledPrograms: (ch.scheduledPrograms || []).map((p) => ({
      ...p,
      playlist: (p.playlist || []).map(sanitizeClip),
    })),
    everyNMinAds: (ch.everyNMinAds || []).map(sanitizeClip),
    activeEveryNMinAd: ch.activeEveryNMinAd ? sanitizeClip(ch.activeEveryNMinAd) : null,
    savedMainPlaybackState: ch.savedMainPlaybackState
      ? {
          clipIndex: ch.savedMainPlaybackState.clipIndex,
          currentTime: ch.savedMainPlaybackState.currentTime,
        }
      : null,
    savedProgramPlaybackState: ch.savedProgramPlaybackState
      ? {
          programId: ch.savedProgramPlaybackState.programId,
          clipIndex: ch.savedProgramPlaybackState.clipIndex,
          currentTime: ch.savedProgramPlaybackState.currentTime,
        }
      : null,
    bottomOverlay: ch.bottomOverlay
      ? {
          ...ch.bottomOverlay,
          playlist: (ch.bottomOverlay.playlist || []).map(sanitizeClip),
        }
      : ch.bottomOverlay,
    topOverlay: ch.topOverlay
      ? {
          ...ch.topOverlay,
          playlist: (ch.topOverlay.playlist || []).map(sanitizeClip),
        }
      : ch.topOverlay,
    lShape: ch.lShape
      ? {
          ...ch.lShape,
          playlist: (ch.lShape.playlist || []).map(sanitizeClip),
        }
      : ch.lShape,
    ...(ch.newsCardPlayout
      ? {
          newsCardPlayout: {
            ...ch.newsCardPlayout,
            cards: (ch.newsCardPlayout.cards || []).map((card: any) => {
              if (!card) return card;
              const sanitizeMediaUrl = (rawVal: any, srvVal: any, nameVal: any) => {
                const raw = String(rawVal || '').trim();
                const srv = String(srvVal || '').trim();
                if (srv && !srv.startsWith('blob:') && !srv.startsWith('data:')) return srv;
                if (raw && !raw.startsWith('blob:') && !raw.startsWith('data:')) return raw;
                const hint = String(nameVal || '').trim();
                return hint ? `/api/media/by-name/${encodeURIComponent(hint)}` : srv || '';
              };
              const safeServerUrl = sanitizeMediaUrl(
                card.videoUrl,
                card.serverUrl,
                card.videoFileName
              );
              const safeImageServerUrl = sanitizeMediaUrl(
                card.imageUrl,
                card.imageServerUrl,
                card.imageFileName
              );
              const safeSecondaryServerUrl = sanitizeMediaUrl(
                card.secondaryMediaUrl,
                card.secondaryMediaServerUrl,
                card.secondaryMediaFileName
              );
              return {
                ...card,
                ...(safeServerUrl ? { serverUrl: safeServerUrl } : {}),
                ...(safeImageServerUrl ? { imageServerUrl: safeImageServerUrl } : {}),
                ...(safeSecondaryServerUrl ? { secondaryMediaServerUrl: safeSecondaryServerUrl } : {}),
                ...(Array.isArray(card.mediaPlaylist)
                  ? { mediaPlaylist: card.mediaPlaylist.map(sanitizeClip) }
                  : {}),
                ...(card.customCgTemplate?.layers
                  ? {
                      customCgTemplate: {
                        ...card.customCgTemplate,
                        layers: card.customCgTemplate.layers.map((layer: any) => {
                          if (!layer) return layer;
                          const layerSrv = sanitizeMediaUrl(
                            layer.mediaUrl,
                            layer.serverUrl,
                            layer.fileName || layer.name
                          );
                          return layerSrv ? { ...layer, serverUrl: layerSrv } : layer;
                        }),
                      },
                    }
                  : {}),
              };
            }),
          },
        }
      : {}),
    graphics: (() => {
      const g: any = { ...ch.graphics };
      const cleanLogo = (logo: any) => {
        if (!logo) return logo;
        const { file, ...rest } = logo;
        const rawUrl = String(rest.serverUrl || rest.url || '');
        const nameHint = String(rest.fileName || rest.label || '').trim();
        if (rawUrl.startsWith('blob:') && !rest.serverUrl && nameHint) {
          rest.serverUrl = `/api/media/by-name/${encodeURIComponent(nameHint)}`;
        }
        if (Array.isArray(rest.playlist)) {
          rest.playlist = rest.playlist.map(sanitizeClip);
        }
        return rest;
      };
      g.channelLogo = cleanLogo(g.channelLogo);
      g.sponsorLogo1 = cleanLogo(g.sponsorLogo1);
      g.sponsorLogo2 = cleanLogo(g.sponsorLogo2);
      g.sponsorLogo3 = cleanLogo(g.sponsorLogo3);
      g.sponsorLogo4 = cleanLogo(g.sponsorLogo4);
      return g;
    })(),
  };

  return compactChannel(prepared, { keepActiveLiveState: true });
}

const LEGACY_TRANSCODE_EXTS = new Set([
  'mpeg',
  'mpg',
  'mp2',
  'm2v',
  'mpv',
  'vob',
  'ts',
  'm2ts',
  'mts',
  'avi',
  'mkv',
  'wmv',
  'flv',
  'f4v',
  'asf',
  'divx',
  'xvid',
  'rm',
  'rmvb',
  'mxf',
  '3gp',
  '3g2',
  'dat',
  'dv',
  'ogv',
  'ogg',
  'hdv',
  'tod',
  'mod',
  'trp',
  'tp',
  'evo',
  'wtv',
  'dvr-ms',
  'amv',
  '264',
  '265',
  '266',
  'h264',
  'h265',
  'h266',
  'hevc',
  'vvc',
  'avchd',
  'prores',
  'dnxhd',
  'dnxhr',
  'nut',
  'y4m',
]);

/**
 * Returns true for legacy/container video extensions (.mpeg, .mpg, .vob, .avi, .mkv, .hevc, .mxf, etc.)
 * that browsers rarely decode natively and should be routed through server VLC/FFmpeg H.264/AAC transcoding.
 */
export function needsBackendTranscodeFallback(fileNameOrUrl?: string): boolean {
  const clean = String(fileNameOrUrl || '').trim().toLowerCase().split('?')[0].split('#')[0];
  const dot = clean.lastIndexOf('.');
  if (dot < 0) return false;
  const ext = clean.slice(dot + 1);
  return LEGACY_TRANSCODE_EXTS.has(ext);
}

/**
 * Guards against infinite ping-pong auto-skip loops when all enabled clips in a playlist are corrupt.
 */
export function shouldSkipUnplayableClip(
  failedCountInSequence: number,
  enabledClipCount: number
): boolean {
  if (enabledClipCount <= 1) return false;
  return failedCountInSequence < enabledClipCount;
}

/**
 * Computes an O(1) structural fingerprint for huge playlists (5,000+ items) so 1Hz effects
 * never freeze the UI thread calling JSON.stringify(playlist).
 */
export function computeFastPlaylistSignature(
  playlist: Array<{ id?: string; url?: string; enabled?: boolean; duration?: number; serverUrl?: string }> | undefined | null,
  activeIndex: number = 0
): string {
  const list = Array.isArray(playlist) ? playlist : [];
  const len = list.length;
  if (len === 0) return '0';
  let persistedCount = 0;
  let enabledCount = 0;
  for (let i = 0; i < len; i++) {
    const it = list[i];
    if (!it) continue;
    if (it.enabled !== false) enabledCount++;
    if (it.serverUrl || (it.url && !it.url.startsWith('blob:'))) persistedCount++;
  }
  const first = list[0];
  const mid = list[Math.floor(len / 2)];
  const last = list[len - 1];
  const active = list[Math.max(0, Math.min(len - 1, activeIndex || 0))];
  const itemSig = (it: any) =>
    `${it?.id || ''}:${it?.enabled !== false ? 1 : 0}:${Math.round(it?.duration || 0)}:${Boolean(it?.serverUrl)}:${it?.folderName || ''}`;
  return `${len}|${enabledCount}|${persistedCount}|${activeIndex}|${itemSig(first)}|${itemSig(active)}|${itemSig(mid)}|${itemSig(last)}`;
}

export interface DeckMediaHealthSnapshot {
  readyState: number;
  videoWidth: number;
  videoHeight: number;
  hasSrcObject?: boolean;
  currentTime?: number;
  totalVideoFrames?: number;
}

/**
 * Detects decoded clips that output audio-only black frames:
 * - videoWidth === 0 or videoHeight === 0 once metadata/current-data is parsed (readyState >= 1)
 * - OR readyState >= 2 with playback advancing (currentTime >= 0.6s) while decoded totalVideoFrames === 0
 * Excludes live MediaStream captures.
 */
export function isVideoDeckAudioOnlyBlack(
  vid: DeckMediaHealthSnapshot | null | undefined
): boolean {
  if (!vid || vid.hasSrcObject) return false;
  if (vid.readyState >= 2 && (vid.videoWidth === 0 || vid.videoHeight === 0)) {
    return true;
  }
  if (
    vid.readyState >= 2 &&
    typeof vid.currentTime === 'number' &&
    vid.currentTime >= 0.6 &&
    typeof vid.totalVideoFrames === 'number' &&
    vid.totalVideoFrames === 0
  ) {
    return true;
  }
  return false;
}

/**
 * Watchdog decision helper for broken, unsupported, black-screen, or stalled video clips:
 * - Audio-only black frame, zero decoded frames, or decoder error: tries VLC/FFmpeg stream once, then immediately skips.
 * - Active VLC/FFmpeg stream init: waits at most 5s for first frame before skipping immediately (never 45s black screen).
 * - Active background file upload: waits up to 25s before skipping.
 * - Healthy video with decoded frames: never kicked into software transcode on brief buffer (< 12s).
 */
export function evaluateUnplayableDeckAction(opts: {
  hasError: boolean;
  isAudioOnlyBlack: boolean;
  triedVlcStream: boolean;
  stallSec: number;
  isRecovering?: boolean;
  isVlcTranscodeLoading?: boolean;
  hasDecodedVideoFrame?: boolean;
  isFrozenNoProgress?: boolean;
}): { triggerFallback: boolean; skipImmediately: boolean } {
  const {
    hasError,
    isAudioOnlyBlack,
    triedVlcStream,
    stallSec,
    isRecovering,
    isVlcTranscodeLoading,
    hasDecodedVideoFrame,
    isFrozenNoProgress,
  } = opts;
  if (hasError || isAudioOnlyBlack) {
    if (!triedVlcStream) {
      return { triggerFallback: true, skipImmediately: false };
    }
    return { triggerFallback: false, skipImmediately: true };
  }
  // If /api/media/vlc-stream was triggered and still produces zero frames after 5s, skip immediately!
  if (isVlcTranscodeLoading) {
    if (stallSec >= 5) {
      return { triggerFallback: false, skipImmediately: true };
    }
    return { triggerFallback: false, skipImmediately: false };
  }
  // While a clip upload is actively completing, wait patiently (up to 25s) before skipping.
  if (isRecovering) {
    if (stallSec >= 25) {
      return { triggerFallback: false, skipImmediately: true };
    }
    return { triggerFallback: false, skipImmediately: false };
  }
  // Frozen decoder (currentTime not advancing while PLAYING): try VLC once at 3s, skip immediately if already tried
  if (isFrozenNoProgress) {
    if (!triedVlcStream && stallSec >= 3) {
      return { triggerFallback: true, skipImmediately: false };
    }
    if (triedVlcStream && stallSec >= 3) {
      return { triggerFallback: false, skipImmediately: true };
    }
    return { triggerFallback: false, skipImmediately: false };
  }
  // Never kick a healthy HD/4K video that has already decoded frames into software transcoding on a brief seek/buffer
  if (hasDecodedVideoFrame) {
    if (stallSec >= 12) {
      return { triggerFallback: !triedVlcStream, skipImmediately: triedVlcStream };
    }
    return { triggerFallback: false, skipImmediately: false };
  }
  if (stallSec === 2 && !triedVlcStream) {
    return { triggerFallback: true, skipImmediately: false };
  }
  if ((triedVlcStream && stallSec >= 3) || stallSec >= 5) {
    return { triggerFallback: false, skipImmediately: true };
  }
  return { triggerFallback: false, skipImmediately: false };
}

const IMAGE_MEDIA_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg|avif|ico)(\?|#|$)/i;
const SWF_MEDIA_EXT_RE = /\.swf(\?|#|$)/i;

export interface HardwarePerformanceProfile {
  cpuCores: number;
  deviceMemoryGb: number;
  isLowSpec: boolean;
}

export function detectHardwarePerformanceProfile(envOverride?: {
  hardwareConcurrency?: number;
  deviceMemory?: number;
}): HardwarePerformanceProfile {
  if (typeof navigator === 'undefined' && !envOverride) {
    return { cpuCores: 8, deviceMemoryGb: 8, isLowSpec: false };
  }
  const cpuCores = Number(
    envOverride?.hardwareConcurrency ??
      (typeof navigator !== 'undefined' ? (navigator as any).hardwareConcurrency : 4) ??
      4
  );
  const deviceMemoryGb = Number(
    envOverride?.deviceMemory ??
      (typeof navigator !== 'undefined' ? (navigator as any).deviceMemory : 8) ??
      8
  );
  const isLowSpec = cpuCores <= 4 || deviceMemoryGb <= 4;
  return { cpuCores, deviceMemoryGb, isLowSpec };
}

export function resolveEffectivePerformanceMode(
  input?: TVChannel | string | null
): 'performance' | 'quality' | 'low_resource' {
  const pref =
    typeof input === 'string'
      ? input
      : input && typeof input === 'object'
      ? input.transmission?.engineSettings?.performanceMode
      : undefined;
  if (pref === 'performance' || pref === 'quality' || pref === 'low_resource') {
    return pref;
  }
  const profile = detectHardwarePerformanceProfile();
  return profile.isLowSpec ? 'low_resource' : 'performance';
}

/**
 * Resolves a Live Input or News Card live stream URL into the exact playback URL + mode.
 * Routes RTMP/RTMPS/RTSP streams through the backend FFmpeg/VLC fMP4 pull hub (/api/live/rtmp-pull)
 * so both Studio and 2nd Display play live streams directly on hardware video decks without WebRTC CPU load.
 */
export function buildLiveStreamPlayUrl(
  rawUrl: string | null | undefined,
  sourceType?: string | null
): { url: string; isHls: boolean; isRtmpPull: boolean } {
  const clean = String(rawUrl || '')
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .trim();
  if (!clean) {
    return { url: '', isHls: false, isRtmpPull: false };
  }
  const lower = clean.toLowerCase();
  const isRtmpProto =
    lower.startsWith('rtmp://') ||
    lower.startsWith('rtmps://') ||
    lower.startsWith('rtsp://') ||
    (sourceType === 'rtmp' && !lower.startsWith('/api/live/rtmp-pull'));
  if (isRtmpProto) {
    return {
      url: `/api/live/rtmp-pull?url=${encodeURIComponent(clean)}`,
      isHls: false,
      isRtmpPull: true,
    };
  }
  const isHls =
    lower.includes('.m3u8') ||
    lower.includes('/hls/') ||
    (sourceType === 'm3u8' && !lower.includes('/api/live/rtmp-pull'));
  return { url: clean, isHls, isRtmpPull: false };
}

/**
 * Determines whether 2nd Display should decode & render natively on GPU in Window 2
 * instead of relying on Window 1's WebRTC canvas mirror.
 * Enables direct Display 2 rendering for:
 *  - Persisted Playlist, Scheduled Program, Every N Min Ad videos
 *  - Live Input HTTP/HLS/M3U8/RTMP/RTSP streams & YouTube channels
 *  - News Card Playout (card_only, image, persisted/offline-vault video, hls, youtube)
 * Uses Window 1 WebRTC mirror ONLY for live Studio USB Camera, Screen Capture, Scene Studio, SWF, or unsaved blob-only clips.
 */
export function shouldUseDirectHardwareDisplayPlayback(ch: TVChannel | null | undefined): boolean {
  if (!ch || ch.status === 'STOPPED') return false;

  const isResolvableVideoUrl = (candidate: string): boolean => {
    if (!candidate) return false;
    if (candidate.startsWith('blob:') || candidate.startsWith('data:')) return false;
    const lower = candidate.toLowerCase();
    return (
      candidate.startsWith('/api/media/') ||
      candidate.startsWith('/api/live/') ||
      candidate.startsWith('/uploads/') ||
      candidate.startsWith('/videos/') ||
      lower.startsWith('http://') ||
      lower.startsWith('https://') ||
      lower.startsWith('rtmp://') ||
      lower.startsWith('rtmps://') ||
      lower.startsWith('rtsp://')
    );
  };

  if (ch.newsCardPlayout?.active && !ch.activeEveryNMinAd && !ch.activeProgramId) {
    const cards = Array.isArray(ch.newsCardPlayout.cards) ? ch.newsCardPlayout.cards : [];
    const activeCard =
      cards.find((c) => c.id === ch.newsCardPlayout?.activeCardId) ||
      cards[ch.newsCardPlayout.currentIndex || 0] ||
      cards[0];
    if (!activeCard || activeCard.enabled === false) return true;

    const usesLiveCamera = Boolean(
      activeCard.sourceType === 'camera' ||
        activeCard.cameraEnabled ||
        activeCard.cameraUseChromaScene ||
        activeCard.template === 'video_camera_split_black' ||
        activeCard.template === 'camera_video_flash_black' ||
        (activeCard.template === 'custom_cg' &&
          activeCard.customCgTemplate?.layers?.some(
            (l) => l.visible !== false && l.type === 'camera'
          ))
    );
    if (usesLiveCamera) {
      return false;
    }

    if (activeCard.template === 'custom_cg' && activeCard.customCgTemplate?.layers) {
      const hasUnpersistedCustomLayer = activeCard.customCgTemplate.layers.some((l) => {
        if (!l || l.visible === false) return false;
        if (l.type !== 'video' && l.type !== 'image' && l.type !== 'swf_flash') return false;
        const mUrl = String(l.mediaUrl || '').trim();
        const sUrl = String(l.serverUrl || '').trim();
        return (
          mUrl.startsWith('blob:') &&
          (!sUrl || sUrl.startsWith('blob:') || sUrl.startsWith('/api/media/by-name/'))
        );
      });
      if (hasUnpersistedCustomLayer) {
        return false;
      }
    }

    if (
      activeCard.sourceType === 'youtube' ||
      activeCard.sourceType === 'hls' ||
      activeCard.sourceType === 'card_only'
    ) {
      return true;
    }

    if (activeCard.sourceType === 'image') {
      const imgSrv = String(activeCard.imageServerUrl || '').trim();
      const imgRaw = String(activeCard.imageUrl || '').trim();
      if (
        imgRaw.startsWith('blob:') &&
        (!imgSrv || imgSrv.startsWith('blob:') || imgSrv.startsWith('/api/media/by-name/'))
      ) {
        return false;
      }
      return true;
    }

    const playlist = Array.isArray(activeCard.mediaPlaylist)
      ? activeCard.mediaPlaylist.filter((it) => it && (it as any).enabled !== false)
      : [];
    const activeItem =
      playlist[Math.max(0, Math.min(Math.max(0, playlist.length - 1), activeCard.activeMediaIndex || 0))] ||
      playlist[0];
    const primaryUrl = String(activeItem?.url || activeCard.videoUrl || '').trim();
    const serverUrl = String(activeItem?.serverUrl || activeCard.serverUrl || '').trim();
    const candidate =
      serverUrl && !serverUrl.startsWith('blob:') && !serverUrl.startsWith('/api/media/by-name/')
        ? serverUrl
        : primaryUrl;

    if (!candidate && !serverUrl) {
      return true;
    }
    if (
      primaryUrl.startsWith('blob:') &&
      (!serverUrl || serverUrl.startsWith('blob:') || serverUrl.startsWith('/api/media/by-name/'))
    ) {
      return false;
    }
    return isResolvableVideoUrl(candidate);
  }

  const isPersistedDirectVideoClip = (clip: any): boolean => {
    if (!clip || clip.enabled === false || clip.isTranscoding) return false;
    const rawPrimary = String(clip.videoUrl || clip.url || '').trim();
    const srvUrl = String(clip.serverUrl || '').trim();
    if (
      rawPrimary.startsWith('blob:') &&
      (!srvUrl || srvUrl.startsWith('blob:') || srvUrl.startsWith('/api/media/by-name/'))
    ) {
      return false;
    }
    const candidate = srvUrl && !srvUrl.startsWith('blob:') ? srvUrl : rawPrimary;
    const hint = String(clip.fileName || clip.title || candidate).trim();
    if (!candidate) return false;
    if (candidate.startsWith('blob:') || candidate.startsWith('data:')) return false;
    if (clip.mediaType === 'image' || clip.mediaType === 'swf') return false;
    if (SWF_MEDIA_EXT_RE.test(hint) || SWF_MEDIA_EXT_RE.test(candidate)) return false;
    if (IMAGE_MEDIA_EXT_RE.test(hint) || IMAGE_MEDIA_EXT_RE.test(candidate)) return false;
    return isResolvableVideoUrl(candidate);
  };

  if (ch.activeEveryNMinAd) {
    return isPersistedDirectVideoClip(ch.activeEveryNMinAd);
  }
  if (ch.activeProgramId) {
    const prog = (ch.scheduledPrograms || []).find((p) => p.id === ch.activeProgramId);
    const progClip = prog?.playlist?.[ch.activeProgramClipIndex || 0];
    return isPersistedDirectVideoClip(progClip);
  }
  if (ch.liveInput?.active) {
    if (ch.liveInput.sourceType === 'youtube') {
      return true;
    }
    if (
      ch.liveInput.sourceType === 'm3u8' ||
      ch.liveInput.sourceType === 'stream' ||
      ch.liveInput.sourceType === 'rtmp'
    ) {
      const sUrl = String(ch.liveInput.streamUrl || '').trim();
      const sLower = sUrl.toLowerCase();
      return (
        sLower.startsWith('http://') ||
        sLower.startsWith('https://') ||
        sLower.startsWith('rtmp://') ||
        sLower.startsWith('rtmps://') ||
        sLower.startsWith('rtsp://') ||
        sUrl.startsWith('/')
      );
    }
    return false;
  }
  const activeMain = ch.playlist?.[ch.currentClipIndex];
  return isPersistedDirectVideoClip(activeMain);
}



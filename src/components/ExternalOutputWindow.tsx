import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { TVChannel } from '../types/playout';
import { videoGenerator } from '../services/videoGenerator';
import { isImageUrl, isSwfFile, isVideoFile, swfEngine } from '../services/swfEngine';
import { hydrateCompactChannel } from '../utils/stateCompactor';
import { getMediaFromOfflineVault } from '../services/offlineMediaVault';
import {
  buildLiveStreamPlayUrl,
  getActivePlaybackCycleKey,
  advanceMainPlaybackOnClipEnd,
  computeFastPlaylistSignature,
  isVideoDeckAudioOnlyBlack,
  needsBackendTranscodeFallback,
  resolveDeckResumeTargetSec,
  resolveEffectivePerformanceMode,
  shouldKeepExistingVideoFrameInPlace,
  shouldUseDirectHardwareDisplayPlayback,
} from '../utils/playoutPlaybackEngine';
import { liveSceneCompositor } from '../services/liveSceneCompositor';
import { createDefaultLiveSceneConfig } from '../utils/liveSceneHelpers';
import { connectDisplayStreamReceiver } from '../utils/masterBroadcastBus';
import {
  createLiveBroadcastCaptureStream,
  stopFallbackCaptureStream,
} from '../utils/liveCaptureFallbackStream';
import { YouTubeBroadcastLayer } from './YouTubeBroadcastLayer';
import {
  isYouTubeLiveStageActive,
  shouldKeepYouTubeLayerMounted,
} from '../utils/youtubeLive';
import { requestFullscreenOnDisplay } from '../utils/displayManager';
import { ensureCustomFontsStylesheetLoaded } from '../utils/systemFonts';
import { setHiddenVideoHostContainer } from '../utils/hiddenVideoHost';
import { getActiveNewsCard, resolveActiveNewsCardMedia } from '../utils/newsCardEngine';
import {
  buildTranscodePlayUrl,
  disposePreloadVideoElement,
  resolveNextPreloadClip,
  warmPreloadVideoElement,
} from '../services/playbackEngine';

interface ExternalOutputWindowProps {
  channel: TVChannel;
  activeVideoElement?: HTMLVideoElement | null;
  activeOverlayVideoElement?: HTMLVideoElement | null;
  activeTopOverlayVideoElement?: HTMLVideoElement | null;
  activeLShapeVideoElement?: HTMLVideoElement | null;
  activeNewsCardVideoElement?: HTMLVideoElement | null;
  activeLiveCameraVideoElement?: HTMLVideoElement | null;
  targetDisplayIndex?: number;
  onExitOutputMode?: () => void;
}

export const ExternalOutputWindow: React.FC<ExternalOutputWindowProps> = ({
  channel: initialChannel,
  activeVideoElement,
  activeOverlayVideoElement,
  activeTopOverlayVideoElement,
  activeLShapeVideoElement,
  activeNewsCardVideoElement,
  activeLiveCameraVideoElement,
  targetDisplayIndex = 2,
  onExitOutputMode,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cgBgVideoHostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rtcVideoRef = useRef<HTMLVideoElement | null>(null);
  const rtcStreamTrackSigRef = useRef<string>('');

  const isStandaloneWindow =
    typeof window !== 'undefined' &&
    (window.location.search.includes('output=true') || Boolean(window.opener));

  const hasDirectStudioVideo = Boolean(activeVideoElement) && !isStandaloneWindow;

  const [liveChannel, setLiveChannel] = useState<TVChannel>(initialChannel);
  const [rtcActive, setRtcActive] = useState<boolean>(false);
  const [rtcHasVideoFrame, setRtcHasVideoFrame] = useState<boolean>(false);
  const [rtcReconnectSeq, setRtcReconnectSeq] = useState<number>(0);
  const rtcFallbackLockedRef = useRef<boolean>(false);
  const rtcFailCountRef = useRef<number>(0);
  const rtcFrameProgressRef = useRef<{ lastTime: number; lastWidth: number; stuckTicks: number }>({
    lastTime: -1,
    lastWidth: 0,
    stuckTicks: 0,
  });
  const deckStallStateRef = useRef<{
    el: HTMLVideoElement | null;
    lastTime: number;
    stuckTicks: number;
    lastRecoverAt: number;
  }>({
    el: null,
    lastTime: -1,
    stuckTicks: 0,
    lastRecoverAt: 0,
  });
  const [rtcAudioBlocked, setRtcAudioBlocked] = useState<boolean>(false);
  const [rtcWarmWaitDone, setRtcWarmWaitDone] = useState<boolean>(false);
  const rtcStreamRef = useRef<MediaStream | null>(null);

  // Refs used by the continuous 60fps canvas loop so state sync NEVER restarts rAF
  const liveChannelRef = useRef<TVChannel>(initialChannel);
  const isCleanPlayoutRef = useRef<boolean>(false);
  const directRefs = useRef({
    activeVideoElement,
    activeOverlayVideoElement,
    activeTopOverlayVideoElement,
    activeLShapeVideoElement,
    activeNewsCardVideoElement,
    activeLiveCameraVideoElement,
  });

  useEffect(() => {
    setHiddenVideoHostContainer(cgBgVideoHostRef.current);
    return () => {
      setHiddenVideoHostContainer(null);
    };
  }, []);

  useEffect(() => {
    directRefs.current = {
      activeVideoElement,
      activeOverlayVideoElement,
      activeTopOverlayVideoElement,
      activeLShapeVideoElement,
      activeNewsCardVideoElement,
      activeLiveCameraVideoElement,
    };
  }, [
    activeVideoElement,
    activeOverlayVideoElement,
    activeTopOverlayVideoElement,
    activeLShapeVideoElement,
    activeNewsCardVideoElement,
    activeLiveCameraVideoElement,
  ]);

  // Fallback internal video decoders (used only when WebRTC host bridge is unavailable)
  const internalMainVideoRef = useRef<HTMLVideoElement | null>(null);
  const internalProgVideoRef = useRef<HTMLVideoElement | null>(null);
  const internalAdVideoRef = useRef<HTMLVideoElement | null>(null);
  const preloadVideoRef = useRef<HTMLVideoElement | null>(null);
  const internalLiveVideoRef = useRef<HTMLVideoElement | null>(null);
  const internalNewsCardVideoRef = useRef<HTMLVideoElement | null>(null);
  const internalNewsCardHlsRef = useRef<Hls | null>(null);
  const internalNewsCardBgmRef = useRef<HTMLAudioElement | null>(null);
  const internalBottomOverlayVideoRef = useRef<HTMLVideoElement | null>(null);
  const internalTopOverlayVideoRef = useRef<HTMLVideoElement | null>(null);
  const internalLShapeVideoRef = useRef<HTMLVideoElement | null>(null);

  const liveStreamRef = useRef<MediaStream | null>(null);
  const hasLocalHardwareCamRef = useRef<boolean>(false);
  const relayedCamCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const relayedCamUpdatedAtRef = useRef<number>(0);
  const relayedCamSourceTypeRef = useRef<string>('');
  const hlsRef = useRef<Hls | null>(null);
  const mainHlsRef = useRef<Hls | null>(null);
  const progHlsRef = useRef<Hls | null>(null);
  const adHlsRef = useRef<Hls | null>(null);
  const hadEnteredFullscreenRef = useRef<boolean>(false);
  const pendingMainSyncTimeRef = useRef<number | null>(null);
  const pendingProgSyncTimeRef = useRef<number | null>(null);
  const pendingAdSyncTimeRef = useRef<number | null>(null);
  const [hydratedMainUrl, setHydratedMainUrl] = useState<string>('');
  const [hydratedProgUrl, setHydratedProgUrl] = useState<string>('');
  const [hydratedAdUrl, setHydratedAdUrl] = useState<string>('');
  const [isAudioMuted, setIsAudioMuted] = useState<boolean>(false);
  const isAudioMutedRef = useRef<boolean>(false);
  const hasAudioGestureRef = useRef<boolean>(false);
  const [audioUnlockTick, setAudioUnlockTick] = useState<number>(0);

  useEffect(() => {
    isAudioMutedRef.current = isAudioMuted;
  }, [isAudioMuted]);

  const [isCleanPlayout, setIsCleanPlayout] = useState<boolean>(() => {
    try {
      const q = new URLSearchParams(window.location.search).get('clean');
      if (q === 'true' || q === '1') return true;
      const noOv = new URLSearchParams(window.location.search).get('overlays');
      if (noOv === 'false' || noOv === '0') return true;
      return false;
    } catch {
      return false;
    }
  });

  const [fitMode, setFitMode] = useState<'contain' | 'fill'>(() => {
    try {
      const q = new URLSearchParams(window.location.search).get('fit');
      if (q === 'contain') return 'contain';
      return 'fill';
    } catch {
      return 'fill';
    }
  });

  useEffect(() => {
    if (isStandaloneWindow) return;
    setLiveChannel(initialChannel);
    liveChannelRef.current = initialChannel;
  }, [initialChannel, isStandaloneWindow]);

  useEffect(() => {
    liveChannelRef.current = liveChannel;
  }, [liveChannel]);

  useEffect(() => {
    isCleanPlayoutRef.current = isCleanPlayout;
  }, [isCleanPlayout]);

  const isDisplay2AudioDisabled = (ch?: TVChannel) => {
    const a = ch?.transmission?.audio;
    if (!a) return false;
    if (a.muted) return true;
    if (typeof a.display2AudioEnabled === 'boolean') return !a.display2AudioEnabled;
    return a.audioOutputTarget === 'software';
  };

  const applySafeVideoCors = (v: HTMLVideoElement | HTMLMediaElement | null, targetUrl?: string) => {
    if (!v) return;
    const raw = String(targetUrl || '').trim();
    if (!raw) {
      v.removeAttribute('crossorigin');
      return;
    }
    const isSameOriginOrLocal =
      raw.startsWith('/') ||
      raw.startsWith('blob:') ||
      raw.startsWith('data:') ||
      (typeof window !== 'undefined' && raw.startsWith(window.location.origin));
    if (isSameOriginOrLocal) {
      v.crossOrigin = 'anonymous';
    } else {
      v.removeAttribute('crossorigin');
    }
  };

  const restoreDisplayDeckAudio = (v: HTMLVideoElement | null) => {
    if (!v) return;
    const ch = liveChannelRef.current;
    const d2Disabled = isDisplay2AudioDisabled(ch);
    const liveMuted =
      ch.liveInput?.active && !ch.activeEveryNMinAd && !ch.activeProgramId
        ? Boolean(ch.liveInput?.muted)
        : false;
    const shouldMute = isAudioMutedRef.current || d2Disabled || liveMuted;
    v.volume = Math.max(0.05, Math.min(1, ch.transmission?.audio?.masterVolume ?? 0.9));
    if (shouldMute) {
      v.muted = true;
      setRtcAudioBlocked(false);
    } else {
      v.muted = false;
      if (v.paused && ch.status === 'PLAYING') {
        v.play()
          .then(() => {
            setRtcAudioBlocked(false);
          })
          .catch((err: any) => {
            if (err?.name === 'NotAllowedError') {
              setRtcAudioBlocked(true);
              v.muted = true;
              v.play().catch(() => {});
            }
          });
      }
    }
  };

  const playWithAudioSync = (v: HTMLVideoElement | null) => {
    if (!v) return;
    const ch = liveChannelRef.current;
    const d2Disabled = isDisplay2AudioDisabled(ch);
    const liveMuted =
      ch.liveInput?.active && !ch.activeEveryNMinAd && !ch.activeProgramId
        ? Boolean(ch.liveInput?.muted)
        : false;
    const shouldMute = isAudioMutedRef.current || d2Disabled || liveMuted;
    const vol = Math.max(0.05, Math.min(1, ch.transmission?.audio?.masterVolume ?? 0.9));

    v.volume = vol;
    v.muted = shouldMute;

    const p = v.paused ? v.play() : Promise.resolve();
    p.then(() => {
      if (!shouldMute) setRtcAudioBlocked(false);
    }).catch((err: any) => {
      if (err?.name === 'NotAllowedError') {
        if (!shouldMute) setRtcAudioBlocked(true);
        v.muted = true;
        v.play().catch(() => {});
      }
    });
  };

  // Synchronize WebRTC 2nd Display combined video+audio stream directly on the visible <video> element
  // CRITICAL: Bind the EXACT RTCPeerConnection MediaStream object directly to v.srcObject (never re-wrap
  // into a new MediaStream) so Chromium preserves RTCP SR audio/video lip-sync with zero drift!
  const syncRtcMediaPlayback = (overrideMuted?: boolean) => {
    const stream = rtcStreamRef.current;
    const v = rtcVideoRef.current;
    if (!stream || !v) return;

    const ch = liveChannelRef.current;
    const d2Disabled = isDisplay2AudioDisabled(ch);
    const liveMuted =
      ch.liveInput?.active && !ch.activeEveryNMinAd && !ch.activeProgramId
        ? Boolean(ch.liveInput?.muted)
        : false;
    const muteFlag = typeof overrideMuted === 'boolean' ? overrideMuted : isAudioMutedRef.current;
    const shouldMuteAudio = muteFlag || d2Disabled || liveMuted;
    const vol = Math.max(0.05, Math.min(1, ch.transmission?.audio?.masterVolume ?? 0.9));

    const liveTracks = stream.getTracks().filter((t) => t.readyState !== 'ended');
    for (const t of liveTracks) {
      if (t.kind === 'audio' && !t.enabled) {
        t.enabled = true;
      }
    }
    const trackSig = `${stream.id}|${liveTracks
      .map((t) => `${t.kind}:${t.id}`)
      .sort()
      .join(',')}`;

    if (v.srcObject !== stream) {
      rtcStreamTrackSigRef.current = trackSig;
      v.srcObject = stream;
    } else if (trackSig && rtcStreamTrackSigRef.current !== trackSig) {
      rtcStreamTrackSigRef.current = trackSig;
    }

    const hasVisibleRtcFrame = v.videoWidth > 0 && v.videoHeight > 0;
    v.volume = vol;
    v.muted = shouldMuteAudio || !hasVisibleRtcFrame;

    if (shouldMuteAudio || !hasVisibleRtcFrame) {
      if (shouldMuteAudio) setRtcAudioBlocked(false);
      if (v.paused) {
        v.play().catch(() => {});
      }
      return;
    }

    const p = v.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        setRtcAudioBlocked(false);
      }).catch((err: any) => {
        if (err?.name === 'NotAllowedError') {
          setRtcAudioBlocked(true);
          v.muted = true;
          v.play().catch(() => {});
        }
      });
    }
  };

  // Direct GPU Hardware Playback on 2nd Display for persisted HD/4K Playlist, Program, Every N Min Ads,
  // and HLS streams: eliminates 1080p 2D canvas readback & WebRTC re-encoding while keeping CG overlays 1:1.
  // Live Camera, Scene Studio, live-camera News Cards, SWF, and unsaved blob: clips use WebRTC loopback.
  const preferDirectGpuPlayback =
    isStandaloneWindow &&
    !isCleanPlayout &&
    shouldUseDirectHardwareDisplayPlayback(liveChannel);

  const activeNewsCardNativeReady = (() => {
    const ncp = liveChannel.newsCardPlayout;
    if (!ncp?.active || liveChannel.activeEveryNMinAd || liveChannel.activeProgramId) return false;
    const cards = Array.isArray(ncp.cards) ? ncp.cards : [];
    const activeCard =
      cards.find((c) => c.id === ncp.activeCardId) || cards[ncp.currentIndex || 0] || cards[0];
    if (!activeCard) return true;
    const isUnrecoverableBlob = (u?: string, srv?: string, name?: string) => {
      const raw = String(u || '').trim();
      const s = String(srv || '').trim();
      const nm = String(name || '').trim();
      return raw.startsWith('blob:') && (!s || s.startsWith('blob:')) && !nm;
    };
    if (activeCard.template === 'custom_cg' && Array.isArray(activeCard.customCgTemplate?.layers)) {
      const hasBareBlobLayer = activeCard.customCgTemplate!.layers.some(
        (l) =>
          l &&
          l.visible !== false &&
          (l.type === 'video' || l.type === 'image' || l.type === 'swf_flash') &&
          isUnrecoverableBlob(l.mediaUrl, l.serverUrl, l.fileName || l.name)
      );
      if (hasBareBlobLayer) return false;
    }
    const resolved = resolveActiveNewsCardMedia(activeCard);
    if (
      (resolved.kind === 'video' || resolved.kind === 'image') &&
      isUnrecoverableBlob(resolved.url, resolved.serverUrl, resolved.fileName)
    ) {
      return false;
    }
    return true;
  })();

  const needsMasterRtcBridge =
    isStandaloneWindow &&
    !isCleanPlayout &&
    !isYouTubeLiveStageActive(liveChannel) &&
    !preferDirectGpuPlayback &&
    !activeNewsCardNativeReady;

  const showRtcStage = rtcActive && rtcHasVideoFrame;

  useEffect(() => {
    if (!needsMasterRtcBridge) {
      setRtcActive(false);
      setRtcHasVideoFrame(false);
      setRtcAudioBlocked(false);
      rtcStreamTrackSigRef.current = '';
      rtcFailCountRef.current = 0;
      rtcFallbackLockedRef.current = false;
      setRtcWarmWaitDone(true);
      return;
    }

    if (rtcFallbackLockedRef.current) {
      setRtcActive(false);
      setRtcHasVideoFrame(false);
      setRtcWarmWaitDone(true);
      const retryTimer = window.setTimeout(() => {
        rtcFallbackLockedRef.current = false;
        rtcFailCountRef.current = 1;
        setRtcReconnectSeq((prev) => prev + 1);
      }, 20_000);
      return () => window.clearTimeout(retryTimer);
    }

    if (rtcFailCountRef.current === 0) {
      setRtcWarmWaitDone(false);
    } else {
      setRtcWarmWaitDone(true);
    }
    const graceTimer = window.setTimeout(() => {
      rtcFailCountRef.current += 1;
      if (rtcFailCountRef.current >= 2) {
        rtcFallbackLockedRef.current = true;
        setRtcReconnectSeq((prev) => prev + 1);
      }
      setRtcWarmWaitDone(true);
    }, 2200);

    const disconnect = connectDisplayStreamReceiver(
      (stream) => {
        window.clearTimeout(graceTimer);
        rtcFallbackLockedRef.current = false;
        rtcFailCountRef.current = 0;
        rtcStreamRef.current = stream;
        setRtcActive(true);
        const alreadyHasFrame = Boolean(
          rtcVideoRef.current &&
            rtcVideoRef.current.srcObject === stream &&
            rtcVideoRef.current.videoWidth > 0 &&
            rtcVideoRef.current.videoHeight > 0
        );
        setRtcHasVideoFrame(alreadyHasFrame);
        syncRtcMediaPlayback();
      },
      () => {
        rtcStreamRef.current = null;
        rtcStreamTrackSigRef.current = '';
        setRtcActive(false);
        setRtcHasVideoFrame(false);
        setRtcAudioBlocked(false);
        setRtcWarmWaitDone(true);
      }
    );

    return () => {
      window.clearTimeout(graceTimer);
      disconnect();
      rtcStreamRef.current = null;
      rtcStreamTrackSigRef.current = '';
      setRtcActive(false);
      setRtcHasVideoFrame(false);
      setRtcAudioBlocked(false);
    };
  }, [needsMasterRtcBridge, rtcReconnectSeq]);

  useEffect(() => {
    if (!showRtcStage) return;
    // Once WebRTC video has a real decoded frame, silence & pause local fallback decoders so zero audio overlaps
    for (const fb of [
      internalMainVideoRef.current,
      internalProgVideoRef.current,
      internalAdVideoRef.current,
      internalLiveVideoRef.current,
      internalNewsCardVideoRef.current,
      internalNewsCardBgmRef.current,
    ]) {
      if (fb) {
        fb.muted = true;
        if (!fb.paused) fb.pause();
      }
    }
    syncRtcMediaPlayback();
  }, [showRtcStage]);

  // Notify Studio automatically when standalone 2nd Display window opens/closes (both BroadcastChannel & HTTP /api/display/status)
  useEffect(() => {
    if (!isStandaloneWindow || typeof window === 'undefined') {
      return;
    }
    try {
      if ('BroadcastChannel' in window) {
        const bcOpen = new BroadcastChannel('ashoka_playout_broadcast_sync');
        bcOpen.postMessage({ type: 'DISPLAY_OUTPUT_OPENED' });
        bcOpen.close();
      }
    } catch {}
    try {
      fetch('/api/display/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ open: true }),
      }).catch(() => {});
    } catch {}

    let closedNotified = false;
    const notifyClosed = () => {
      if (closedNotified) return;
      closedNotified = true;
      try {
        if ('BroadcastChannel' in window) {
          const bc = new BroadcastChannel('ashoka_playout_broadcast_sync');
          bc.postMessage({ type: 'DISPLAY_OUTPUT_CLOSED' });
          bc.close();
        }
      } catch {}
      try {
        const payload = JSON.stringify({ open: false });
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          navigator.sendBeacon('/api/display/status', new Blob([payload], { type: 'application/json' }));
        } else {
          fetch('/api/display/status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
            keepalive: true,
          }).catch(() => {});
        }
      } catch {}
    };
    window.addEventListener('beforeunload', notifyClosed);
    window.addEventListener('pagehide', notifyClosed);
    return () => {
      window.removeEventListener('beforeunload', notifyClosed);
      window.removeEventListener('pagehide', notifyClosed);
      notifyClosed();
    };
  }, [isStandaloneWindow]);

  // Keep RTC video+audio element attached & mute/volume-synced whenever channel state or mute changes
  useEffect(() => {
    if (!rtcActive || !rtcStreamRef.current) return;
    syncRtcMediaPlayback();
  }, [
    rtcActive,
    isAudioMuted,
    audioUnlockTick,
    liveChannel.status,
    liveChannel.transmission?.audio?.muted,
    liveChannel.transmission?.audio?.display2AudioEnabled,
    liveChannel.transmission?.audio?.audioOutputTarget,
    liveChannel.transmission?.audio?.masterVolume,
    liveChannel.liveInput?.muted,
  ]);

  // 1s Audio & WebRTC Frame-Liveness Watchdog: recovers muted/paused decks AND auto-recovers stalled WebRTC on Core i3
  useEffect(() => {
    const t = window.setInterval(() => {
      const ch = liveChannelRef.current;
      const shouldMute = isAudioMutedRef.current || isDisplay2AudioDisabled(ch);
      if (rtcActive && rtcStreamRef.current) {
        const v = rtcVideoRef.current;
        const hasFrame = Boolean(v && v.videoWidth > 0 && v.videoHeight > 0);
        if (hasFrame && !rtcHasVideoFrame) {
          setRtcHasVideoFrame(true);
        }
        if (hasFrame && !shouldMute && v && (v.paused || v.muted || !v.srcObject)) {
          syncRtcMediaPlayback();
        }
        // Core i3 WebRTC freeze guard: if PLAYING and WebRTC video stays blank or frozen for >6s, fall back cleanly without loop
        if (ch.status === 'PLAYING' && v) {
          const tracker = rtcFrameProgressRef.current;
          const nowT = Number.isFinite(v.currentTime) ? v.currentTime : 0;
          const nowW = v.videoWidth || 0;
          const tracksDead = !rtcStreamRef.current
            .getVideoTracks()
            .some((tr) => tr.readyState === 'live');
          if (tracksDead || nowW === 0 || (Math.abs(nowT - tracker.lastTime) < 0.005 && nowW === tracker.lastWidth)) {
            tracker.stuckTicks += 1;
          } else {
            tracker.lastTime = nowT;
            tracker.lastWidth = nowW;
            tracker.stuckTicks = 0;
            rtcFailCountRef.current = 0;
          }
          if (tracker.stuckTicks >= 6) {
            tracker.stuckTicks = 0;
            tracker.lastTime = -1;
            tracker.lastWidth = 0;
            rtcFailCountRef.current += 1;
            rtcStreamRef.current = null;
            rtcStreamTrackSigRef.current = '';
            setRtcActive(false);
            setRtcHasVideoFrame(false);
            setRtcWarmWaitDone(true);
            if (rtcFailCountRef.current >= 2) {
              rtcFallbackLockedRef.current = true;
            } else {
              setRtcReconnectSeq((prev) => prev + 1);
            }
          }
        }
        return;
      }
      rtcFrameProgressRef.current.stuckTicks = 0;
      if (!shouldMute && ch.status === 'PLAYING') {
        const v = getActiveOutputVideoElement();
        if (v && v.readyState >= 1 && (v.paused || v.muted)) {
          playWithAudioSync(v);
        }
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [rtcActive, rtcHasVideoFrame]);

  const getActiveOutputVideoElement = (): HTMLVideoElement | null => {
    if (hasDirectStudioVideo && directRefs.current.activeVideoElement) {
      return directRefs.current.activeVideoElement;
    }
    const ch = liveChannelRef.current;
    if (ch.activeEveryNMinAd) return internalAdVideoRef.current;
    if (ch.activeProgramId) return internalProgVideoRef.current;
    if (ch.newsCardPlayout?.active) {
      const activeCard = getActiveNewsCard(ch.newsCardPlayout).card;
      const media = resolveActiveNewsCardMedia(activeCard);
      if (media.kind === 'camera') return internalLiveVideoRef.current;
      if (media.kind === 'video' || media.kind === 'hls') return internalNewsCardVideoRef.current;
      return null;
    }
    if (ch.liveInput?.active) return internalLiveVideoRef.current;
    return internalMainVideoRef.current;
  };

  // Load custom installed fonts CSS on 2nd Display & refresh live whenever Studio installs a new font
  useEffect(() => {
    ensureCustomFontsStylesheetLoaded(false);
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel('ashoka_custom_fonts_sync_v1');
      bc.onmessage = () => {
        ensureCustomFontsStylesheetLoaded(true);
      };
    } catch {}
    return () => {
      try {
        bc?.close();
      } catch {}
    };
  }, []);

  // Silent user interaction listener to satisfy browser autoplay policy & target-display fullscreen without any on-screen prompt
  useEffect(() => {
    const handleGesture = () => {
      hasAudioGestureRef.current = true;
      const containerEl = containerRef.current;
      if (containerEl && !document.fullscreenElement) {
        requestFullscreenOnDisplay(containerEl, targetDisplayIndex).catch(() => {});
      }
      setAudioUnlockTick((prev) => prev + 1);
      if (rtcActive && rtcStreamRef.current) {
        syncRtcMediaPlayback();
        return;
      }
      const v = getActiveOutputVideoElement();
      if (v) {
        const shouldMute =
          isAudioMutedRef.current || isDisplay2AudioDisabled(liveChannelRef.current);
        v.muted = shouldMute;
        v.volume = Math.max(
          0.05,
          Math.min(1, liveChannelRef.current.transmission?.audio?.masterVolume ?? 0.9)
        );
        if (v.paused && liveChannelRef.current.status === 'PLAYING') {
          v.play().catch(() => {});
        }
      }
    };
    window.addEventListener('click', handleGesture, { passive: true });
    window.addEventListener('keydown', handleGesture, { passive: true });
    window.addEventListener('pointerdown', handleGesture, { passive: true });
    window.addEventListener('touchstart', handleGesture, { passive: true });
    return () => {
      window.removeEventListener('click', handleGesture);
      window.removeEventListener('keydown', handleGesture);
      window.removeEventListener('pointerdown', handleGesture);
      window.removeEventListener('touchstart', handleGesture);
    };
  }, [rtcActive, targetDisplayIndex]);

  const lastBcSyncAtRef = useRef<number>(0);

  // Resolve any cross-profile blob: URLs & compact masks/logos when running standalone
  const normalizeStandaloneChannelMedia = (rawCh: TVChannel): TVChannel => {
    if (!rawCh) return rawCh;
    const ch: TVChannel = hydrateCompactChannel(rawCh);
    const fixClipUrl = (cl: any) => {
      if (!cl) return cl;
      const rawUrl = String(cl.url || cl.videoUrl || '');
      const nameHint = String(cl.fileName || cl.title || cl.label || '').trim();
      if (cl.serverUrl && !String(cl.serverUrl).startsWith('blob:')) {
        if (rawUrl.startsWith('blob:') || !rawUrl || rawUrl.startsWith('/api/media/by-name/')) {
          return { ...cl, url: cl.serverUrl, videoUrl: cl.serverUrl };
        }
      }
      if (rawUrl.startsWith('blob:') && nameHint) {
        const byName = `/api/media/by-name/${encodeURIComponent(nameHint)}`;
        return { ...cl, url: byName, videoUrl: byName, serverUrl: cl.serverUrl || byName };
      }
      return cl;
    };
    const fixLogo = (lg: any) => {
      if (!lg) return lg;
      const next = { ...lg };
      const nameHint = String(next.fileName || next.label || '').trim();
      if (next.serverUrl && !String(next.serverUrl).startsWith('blob:')) {
        if (!next.url || String(next.url).startsWith('blob:')) {
          next.url = next.serverUrl;
        }
      } else if (String(next.url || '').startsWith('blob:') && nameHint) {
        next.url = `/api/media/by-name/${encodeURIComponent(nameHint)}`;
        next.serverUrl = next.url;
      }
      if (Array.isArray(next.playlist)) {
        next.playlist = next.playlist.map(fixClipUrl);
      }
      return next;
    };
    const fixNewsCardPlayout = (ncp: any) => {
      if (!ncp || typeof ncp !== 'object') return ncp;
      const fixMaybeBlob = (u?: string, srv?: string, hint?: string): string => {
        const s = String(srv || '').trim();
        const raw = String(u || '').trim();
        if (s && !s.startsWith('blob:')) return s;
        if (raw && !raw.startsWith('blob:')) return raw;
        if (raw.startsWith('blob:') && hint) {
          return `/api/media/by-name/${encodeURIComponent(String(hint).trim())}`;
        }
        return raw;
      };
      return {
        ...ncp,
        defaultBgmUrl: fixMaybeBlob(ncp.defaultBgmUrl, undefined, ncp.defaultBgmFileName || ncp.defaultBgmTitle),
        mediaPlaylist: Array.isArray(ncp.mediaPlaylist)
          ? ncp.mediaPlaylist.map(fixClipUrl)
          : ncp.mediaPlaylist,
        cards: Array.isArray(ncp.cards)
          ? ncp.cards.map((c: any) => ({
              ...c,
              serverUrl: fixMaybeBlob(c.serverUrl, c.videoServerUrl, c.videoFileName),
              videoUrl: fixMaybeBlob(c.videoUrl, c.serverUrl || c.videoServerUrl, c.videoFileName),
              imageUrl: fixMaybeBlob(c.imageUrl, c.imageServerUrl, c.imageFileName),
              secondaryMediaUrl: fixMaybeBlob(
                c.secondaryMediaUrl,
                c.secondaryMediaServerUrl || c.secondaryImageServerUrl,
                c.secondaryMediaFileName || c.secondaryImageFileName
              ),
              secondaryMediaServerUrl: fixMaybeBlob(
                c.secondaryMediaServerUrl,
                c.secondaryImageServerUrl,
                c.secondaryMediaFileName
              ),
              bgmUrl: fixMaybeBlob(c.bgmUrl, undefined, c.bgmFileName || c.bgmTitle),
              cg: c.cg
                ? {
                    ...c.cg,
                    reporterPhotoUrl: fixMaybeBlob(
                      c.cg.reporterPhotoUrl,
                      undefined,
                      c.cg.reporterName || 'reporter'
                    ),
                    logoUrl: fixMaybeBlob(c.cg.logoUrl, undefined, 'news-card-logo'),
                  }
                : c.cg,
              customCgTemplate: c.customCgTemplate
                ? {
                    ...c.customCgTemplate,
                    layers: Array.isArray(c.customCgTemplate.layers)
                      ? c.customCgTemplate.layers.map((lyr: any) => ({
                          ...lyr,
                          mediaUrl: fixMaybeBlob(lyr.mediaUrl, lyr.serverUrl, lyr.fileName || lyr.name),
                          serverUrl: fixMaybeBlob(lyr.serverUrl, lyr.mediaUrl, lyr.fileName || lyr.name),
                          sequenceUrls: Array.isArray(lyr.sequenceUrls)
                            ? lyr.sequenceUrls.map((su: string) =>
                                fixMaybeBlob(su, undefined, lyr.fileName || lyr.name)
                              )
                            : lyr.sequenceUrls,
                        }))
                      : c.customCgTemplate.layers,
                  }
                : c.customCgTemplate,
              mediaPlaylist: Array.isArray(c.mediaPlaylist)
                ? c.mediaPlaylist.map(fixClipUrl)
                : c.mediaPlaylist,
            }))
          : ncp.cards,
      };
    };

    const g: any = ch.graphics ? { ...ch.graphics } : {};
    g.channelLogo = fixLogo(g.channelLogo);
    g.sponsorLogo1 = fixLogo(g.sponsorLogo1);
    g.sponsorLogo2 = fixLogo(g.sponsorLogo2);
    g.sponsorLogo3 = fixLogo(g.sponsorLogo3);
    g.sponsorLogo4 = fixLogo(g.sponsorLogo4);

    return {
      ...ch,
      playlist: (ch.playlist || []).map(fixClipUrl),
      scheduledPrograms: (ch.scheduledPrograms || []).map((p) => ({
        ...p,
        playlist: (p.playlist || []).map(fixClipUrl),
      })),
      everyNMinAds: (ch.everyNMinAds || []).map(fixClipUrl),
      activeEveryNMinAd: ch.activeEveryNMinAd ? fixClipUrl(ch.activeEveryNMinAd) : null,
      bottomOverlay: ch.bottomOverlay
        ? { ...ch.bottomOverlay, playlist: (ch.bottomOverlay.playlist || []).map(fixClipUrl) }
        : ch.bottomOverlay,
      topOverlay: ch.topOverlay
        ? { ...ch.topOverlay, playlist: (ch.topOverlay.playlist || []).map(fixClipUrl) }
        : ch.topOverlay,
      lShape: ch.lShape
        ? { ...ch.lShape, playlist: (ch.lShape.playlist || []).map(fixClipUrl) }
        : ch.lShape,
      newsCardPlayout: fixNewsCardPlayout(ch.newsCardPlayout),
      graphics: g,
    };
  };

  const lastSyncSeqRef = useRef<number>(0);
  const lastSyncUpdatedAtMsRef = useRef<number>(0);
  const lastSyncReceivedAtRef = useRef<number>(0);
  const lastSyncSeekAtRef = useRef<number>(0);
  const lastDisplayVisualSigRef = useRef<string>('');

  const buildDisplayVisualSignature = (ch: TVChannel, licensedNow: boolean): string => {
    const stripLogo = (lg: any) => (lg && typeof lg === 'object' ? { ...lg, currentTime: 0 } : lg);
    const g: any = ch.graphics || {};
    return JSON.stringify({
      st: ch.status,
      ci: ch.currentClipIndex,
      lc: ch.loopCycle,
      lm: ch.loopMode,
      pl: computeFastPlaylistSignature(ch.playlist, ch.currentClipIndex),
      sp: (ch.scheduledPrograms || []).map(
        (p) =>
          `${p.id}:${p.enabled}:${p.status}:${p.completed}:${p.startDate}:${p.startTime}:${p.overlayMode}:${computeFastPlaylistSignature(p.playlist, 0)}`
      ),
      api: ch.activeProgramId,
      apci: ch.activeProgramClipIndex,
      aa: ch.activeEveryNMinAd?.id || null,
      li: ch.liveInput,
      bo: ch.bottomOverlay ? { ...ch.bottomOverlay, currentTime: 0 } : null,
      to: ch.topOverlay ? { ...ch.topOverlay, currentTime: 0 } : null,
      ls: ch.lShape ? { ...ch.lShape, currentTime: 0, periodicCounter: 0 } : null,
      gr: {
        ...g,
        channelLogo: stripLogo(g.channelLogo),
        sponsorLogo1: stripLogo(g.sponsorLogo1),
        sponsorLogo2: stripLogo(g.sponsorLogo2),
        sponsorLogo3: stripLogo(g.sponsorLogo3),
        sponsorLogo4: stripLogo(g.sponsorLogo4),
        demoWatermarkEnabled: !licensedNow,
      },
      tr: ch.transmission,
      ncp: ch.newsCardPlayout || null,
      nb: ch.newsBanner || null,
    });
  };

  const applyAuthoritativeSync = (
    incomingRaw: TVChannel,
    data: {
      time?: number;
      updatedAtMs?: number;
      isLicensed?: boolean;
      licenseRecord?: any;
      syncSeq?: number;
      cgSync?: any;
    }
  ) => {
    if (data.cgSync) {
      videoGenerator.setAuthoritativeCgSync(data.cgSync);
    }
    const nowMs = Date.now();
    if (
      typeof data.syncSeq === 'number' &&
      data.syncSeq > 0 &&
      data.syncSeq === lastSyncSeqRef.current &&
      typeof data.updatedAtMs === 'number' &&
      data.updatedAtMs === lastSyncUpdatedAtMsRef.current
    ) {
      return;
    }
    if (
      typeof data.syncSeq === 'number' &&
      data.syncSeq > 2 &&
      lastSyncSeqRef.current > 0 &&
      data.syncSeq < lastSyncSeqRef.current &&
      nowMs - lastSyncReceivedAtRef.current < 4000 &&
      lastSyncSeqRef.current - data.syncSeq < 50
    ) {
      return;
    }
    lastSyncReceivedAtRef.current = nowMs;
    if (typeof data.syncSeq === 'number' && data.syncSeq > 0) {
      lastSyncSeqRef.current = data.syncSeq;
    }
    if (typeof data.updatedAtMs === 'number') {
      lastSyncUpdatedAtMsRef.current = data.updatedAtMs;
    }

    const incoming = isStandaloneWindow
      ? normalizeStandaloneChannelMedia(incomingRaw)
      : hydrateCompactChannel(incomingRaw);

    const nextActiveAd = incoming.activeEveryNMinAd ?? null;
    const nextActiveProgId = incoming.activeProgramId ?? null;
    const nextLiveInput = incoming.liveInput ?? null;
    const isMainActive = !nextActiveAd && !nextActiveProgId && !nextLiveInput?.active;
    const isProgActive = !nextActiveAd && Boolean(nextActiveProgId) && !nextLiveInput?.active;
    const isAdActive = Boolean(nextActiveAd);

    const licensedNow =
      typeof data.isLicensed === 'boolean'
        ? data.isLicensed
        : Boolean(incoming.graphics && (incoming.graphics as any).demoWatermarkEnabled === false);

    const nextVisualSig = buildDisplayVisualSignature(incoming, licensedNow);
    if (nextVisualSig === lastDisplayVisualSigRef.current) {
      // Pure time heartbeat: mutate time fields on ref in-place for the canvas loop without triggering React re-renders
      const cur = liveChannelRef.current;
      cur.currentTime =
        isMainActive && typeof data.time === 'number'
          ? data.time
          : incoming.currentTime ?? cur.currentTime ?? 0;
      cur.activeProgramTime =
        isProgActive && typeof data.time === 'number'
          ? data.time
          : incoming.activeProgramTime ?? 0;
      cur.everyNMinTime =
        isAdActive && typeof data.time === 'number'
          ? data.time
          : incoming.everyNMinTime ?? 0;
      if (cur.bottomOverlay && incoming.bottomOverlay) {
        cur.bottomOverlay.currentTime = incoming.bottomOverlay.currentTime;
      }
      if (cur.topOverlay && incoming.topOverlay) {
        cur.topOverlay.currentTime = incoming.topOverlay.currentTime;
      }
      if (cur.lShape && incoming.lShape) {
        cur.lShape.currentTime = incoming.lShape.currentTime;
        cur.lShape.periodicCounter = incoming.lShape.periodicCounter;
      }
    } else {
      lastDisplayVisualSigRef.current = nextVisualSig;
      // Keep Display 2 local mute state synchronized with Studio's authoritative audio routing (works across HTTP sync too)
      const incomingAudioMuted = isDisplay2AudioDisabled(incoming);
      if (isAudioMutedRef.current !== incomingAudioMuted) {
        isAudioMutedRef.current = incomingAudioMuted;
        setIsAudioMuted(incomingAudioMuted);
      }
      setLiveChannel((prev) => {
        const updated: TVChannel = {
          ...prev,
          ...incoming,
          status: incoming.status || prev.status || 'STOPPED',
          currentClipIndex: incoming.currentClipIndex ?? 0,
          loopCycle: incoming.loopCycle ?? prev.loopCycle ?? 0,
          activeProgramId: nextActiveProgId,
          activeProgramClipIndex: incoming.activeProgramClipIndex ?? 0,
          activeEveryNMinAd: nextActiveAd,
          everyNMinQueue: Array.isArray(incoming.everyNMinQueue) ? incoming.everyNMinQueue : [],
          liveInput: nextLiveInput,
          savedMainPlaybackState: incoming.savedMainPlaybackState ?? null,
          savedProgramPlaybackState: incoming.savedProgramPlaybackState ?? null,
          playbackContext:
            incoming.playbackContext ??
            (nextActiveAd
              ? 'everyNMinAd'
              : nextActiveProgId
              ? 'program'
              : nextLiveInput?.active
              ? 'live'
              : 'main'),
          currentTime:
            isMainActive && typeof data.time === 'number'
              ? data.time
              : incoming.currentTime ?? prev.currentTime ?? 0,
          activeProgramTime:
            isProgActive && typeof data.time === 'number'
              ? data.time
              : incoming.activeProgramTime ?? 0,
          everyNMinTime:
            isAdActive && typeof data.time === 'number'
              ? data.time
              : incoming.everyNMinTime ?? 0,
          graphics: {
            ...(incoming.graphics || prev.graphics),
            demoWatermarkEnabled: !licensedNow,
            ...(data.licenseRecord ? { licenseRecord: data.licenseRecord } : {}),
          } as any,
        };
        liveChannelRef.current = updated;
        return updated;
      });
    }

    if (typeof data.time === 'number' && data.time > 0.05 && !rtcStreamRef.current) {
      const chNow = liveChannelRef.current;
      const v = getActiveOutputVideoElement();
      const targetRef = chNow.activeEveryNMinAd
        ? pendingAdSyncTimeRef
        : chNow.activeProgramId
        ? pendingProgSyncTimeRef
        : pendingMainSyncTimeRef;
      const ageSec =
        data.updatedAtMs && chNow.status === 'PLAYING'
          ? Math.max(0, Math.min(2.5, (Date.now() - data.updatedAtMs) / 1000))
          : 0;
      const targetPlayhead = data.time + ageSec;
      const nearEnd = v && Number.isFinite(v.duration) && v.duration > 3 && v.currentTime >= v.duration - 2.0;

      const isLivePipeStream = Boolean(v?.src && v.src.includes('/api/media/vlc-stream'));
      if (v && !v.seeking && v.readyState >= 2 && !isLivePipeStream) {
        const drift = targetPlayhead - v.currentTime;
        const absDrift = Math.abs(drift);
        // Keep playbackRate locked at 1.0x so Windows D3D11/MediaFoundation HD/4K decoders never stutter or stick.
        // Only perform a hard seek if drift exceeds 5.0s (e.g. manual scrub or resume from pause) with a 6s cooldown.
        if (v.playbackRate !== 1.0) {
          try {
            v.playbackRate = 1.0;
          } catch {}
        }
        if (
          !nearEnd &&
          (v.readyState >= 3 || v.paused) &&
          Date.now() - lastSyncSeekAtRef.current >= 6000 &&
          absDrift > 5.0
        ) {
          lastSyncSeekAtRef.current = Date.now();
          try {
            v.currentTime = targetPlayhead;
          } catch {}
        }
      } else if (!isLivePipeStream && targetPlayhead > 2.0) {
        targetRef.current = targetPlayhead;
      }
    }
  };

  // Seed immediately from localStorage snapshot when running in standalone window
  useEffect(() => {
    if (!isStandaloneWindow) return;
    try {
      const rawSnap = localStorage.getItem('ashoka_live_sync_snapshot_v1');
      if (rawSnap) {
        const parsed = JSON.parse(rawSnap);
        if (parsed && parsed.channel) {
          applyAuthoritativeSync(parsed.channel, {
            time: parsed.time,
            updatedAtMs: parsed.updatedAtMs,
            isLicensed: parsed.isLicensed,
            licenseRecord: parsed.licenseRecord,
            syncSeq: parsed.syncSeq,
            cgSync: parsed.cgSync,
          });
        }
      }
    } catch {}
  }, [isStandaloneWindow]);

  // BroadcastChannel Listener for instant multi-window synchronization (fallback & mute/license sync)
  useEffect(() => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
    const bc = new BroadcastChannel('ashoka_playout_broadcast_sync');

    try {
      bc.postMessage({ type: 'REQUEST_INITIAL_STATE' });
    } catch {}

    bc.onmessage = (event) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      lastBcSyncAtRef.current = Date.now();

      if (data.type === 'SYNC_CHANNEL' && data.channel) {
        applyAuthoritativeSync(data.channel, {
          time: data.time,
          updatedAtMs: data.updatedAtMs,
          isLicensed: data.isLicensed,
          licenseRecord: data.licenseRecord,
          syncSeq: data.syncSeq,
          cgSync: data.cgSync,
        });
      } else if (data.type === 'SYNC_TIME' && typeof data.time === 'number') {
        if (data.cgSync) {
          videoGenerator.setAuthoritativeCgSync(data.cgSync);
        }
        if (!rtcStreamRef.current) {
          const v = getActiveOutputVideoElement();
          const chNow = liveChannelRef.current;
          const targetRef = chNow.activeEveryNMinAd
            ? pendingAdSyncTimeRef
            : chNow.activeProgramId
            ? pendingProgSyncTimeRef
            : pendingMainSyncTimeRef;
          const ageSec =
            data.updatedAtMs && chNow.status === 'PLAYING'
              ? Math.max(0, Math.min(2.5, (Date.now() - data.updatedAtMs) / 1000))
              : 0;
          const targetPlayhead = data.time + ageSec;
          const nearEnd = v && Number.isFinite(v.duration) && v.duration > 3 && v.currentTime >= v.duration - 2.0;

          const isLivePipeStream = Boolean(v?.src && v.src.includes('/api/media/vlc-stream'));
          if (v && !v.seeking && v.readyState >= 2 && data.time > 0.05 && !isLivePipeStream) {
            const drift = targetPlayhead - v.currentTime;
            const absDrift = Math.abs(drift);
            if (v.playbackRate !== 1.0) {
              try {
                v.playbackRate = 1.0;
              } catch {}
            }
            if (
              !nearEnd &&
              (v.readyState >= 3 || v.paused) &&
              Date.now() - lastSyncSeekAtRef.current >= 6000 &&
              absDrift > 5.0
            ) {
              lastSyncSeekAtRef.current = Date.now();
              try {
                v.currentTime = targetPlayhead;
              } catch {}
            }
          } else if (data.time > 2.0 && !isLivePipeStream) {
            targetRef.current = targetPlayhead;
          }
        }
      } else if (data.type === 'TOGGLE_MUTE' && typeof data.muted === 'boolean') {
        isAudioMutedRef.current = data.muted;
        setIsAudioMuted(data.muted);
        const effectiveMute = data.muted || isDisplay2AudioDisabled(liveChannelRef.current);
        if (rtcStreamRef.current) {
          syncRtcMediaPlayback(data.muted);
        }
        const v = getActiveOutputVideoElement();
        if (v) {
          v.muted = effectiveMute;
          if (!effectiveMute && v.paused && liveChannelRef.current.status === 'PLAYING') {
            v.play().catch(() => {});
          }
        }
      } else if (data.type === 'UNLOCK_AUDIO') {
        hasAudioGestureRef.current = true;
        setAudioUnlockTick((prev) => prev + 1);
        if (rtcStreamRef.current) {
          syncRtcMediaPlayback();
        } else {
          const v = getActiveOutputVideoElement();
          if (v) playWithAudioSync(v);
        }
      } else if (data.type === 'TOGGLE_CLEAN_FEED' && typeof data.isClean === 'boolean') {
        setIsCleanPlayout(data.isClean);
      } else if (data.type === 'CLIP_ENDED' && !isStandaloneWindow) {
        const randSeed = Math.random();
        setLiveChannel((prev) => {
          const next = advanceMainPlaybackOnClipEnd(prev, data.clipKey, randSeed);
          liveChannelRef.current = next;
          return next;
        });
      } else if (data.type === 'LICENSE_UPDATED') {
        setLiveChannel((prev) => ({
          ...prev,
          graphics: {
            ...prev.graphics,
            demoWatermarkEnabled: false,
            licenseRecord: data.licenseRecord,
          } as any,
        }));
      }
    };

    return () => {
      bc.close();
    };
  }, [isStandaloneWindow]);

  // HTTP /api/playout/live-sync Polling Bridge with ?sinceSeq fast-path (120ms responsiveness across isolated WebView2 processes with near-zero idle CPU)
  useEffect(() => {
    if (!isStandaloneWindow) return;
    let cancelled = false;
    let inFlight = false;

    const pullLiveSync = async () => {
      if (cancelled || inFlight) return;
      // If BroadcastChannel delivered a frame < 1.0s ago on the same profile, skip redundant poll
      if (Date.now() - lastBcSyncAtRef.current < 1000) return;
      inFlight = true;
      try {
        const sinceSeq = lastSyncSeqRef.current > 0 ? `?sinceSeq=${lastSyncSeqRef.current}` : '';
        const res = await fetch(`/api/playout/live-sync${sinceSeq}`, { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!data || cancelled || data.unchanged === true) return;

        const incomingCh = data.channel || (Array.isArray(data.channels) ? data.channels[0] : null);
        if (incomingCh) {
          applyAuthoritativeSync(incomingCh, {
            time: data.time,
            updatedAtMs: data.updatedAtMs,
            isLicensed: data.isLicensed,
            licenseRecord: data.licenseRecord,
            syncSeq: data.syncSeq,
            cgSync: data.cgSync,
          });
        }
      } catch {
        // Ignore transient network hiccup
      } finally {
        inFlight = false;
      }
    };

    pullLiveSync();
    const pollMs =
      resolveEffectivePerformanceMode(liveChannelRef.current?.transmission?.engineSettings?.performanceMode) ===
      'low_resource'
        ? 95
        : 65;
    const pollTimer = setInterval(pullLiveSync, pollMs);
    return () => {
      cancelled = true;
      clearInterval(pollTimer);
    };
  }, [isStandaloneWindow]);

  const activeAd = liveChannel.activeEveryNMinAd;
  const activeProg = liveChannel.activeProgramId
    ? (liveChannel.scheduledPrograms || []).find((p) => p.id === liveChannel.activeProgramId)
    : undefined;
  const activeMainClip = liveChannel.playlist[liveChannel.currentClipIndex];
  const activeProgClip = activeProg?.playlist[liveChannel.activeProgramClipIndex || 0];
  const activeClip = activeAd ? activeAd : activeProg ? activeProgClip : activeMainClip;

  const handleNotifyClipEnded = (endedKey?: string) => {
    // In standalone Display 2 window, PGM OUT (Window 1) is the sole playback authority.
    // We only notify Window 1 via BroadcastChannel when not running in-window, without locally diverging.
    if (isStandaloneWindow) return;
    const cycleKey = endedKey || getActivePlaybackCycleKey(liveChannelRef.current);
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        const bc = new BroadcastChannel('ashoka_playout_broadcast_sync');
        bc.postMessage({
          type: 'CLIP_ENDED',
          clipKey: cycleKey,
        });
        bc.close();
      }
    } catch {}
    setLiveChannel((prev) => advanceMainPlaybackOnClipEnd(prev, cycleKey, Math.random()));
  };

  // Keyboard Shortcuts: ESC = exit; F = Fullscreen; M = Mute; C = Clean Feed; S = Scale 16:9 / Fill
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27) {
        e.preventDefault();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        if (onExitOutputMode) {
          onExitOutputMode();
        }
      } else if (e.key === 'f' || e.key === 'F') {
        const el = containerRef.current;
        if (!document.fullscreenElement && el) {
          requestFullscreenOnDisplay(el, targetDisplayIndex).catch(() => {});
        } else if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      } else if (e.key === 'm' || e.key === 'M') {
        setIsAudioMuted((prev) => {
          const next = !prev;
          if (rtcVideoRef.current) rtcVideoRef.current.muted = next;
          const v = getActiveOutputVideoElement();
          if (v) v.muted = next;
          return next;
        });
      } else if (e.key === 'c' || e.key === 'C') {
        setIsCleanPlayout((prev) => !prev);
      } else if (e.key === 's' || e.key === 'S') {
        setFitMode((prev) => (prev === 'fill' ? 'contain' : 'fill'));
      }
    };

    const handleFullscreenChange = () => {
      const isFs = Boolean(document.fullscreenElement);
      if (isFs) {
        hadEnteredFullscreenRef.current = true;
      } else if (hadEnteredFullscreenRef.current) {
        hadEnteredFullscreenRef.current = false;
        if (onExitOutputMode && window.location.search.indexOf('output=true') === -1) {
          onExitOutputMode();
        }
      }
    };

    const handleParentFullscreenMsg = (event: MessageEvent) => {
      if (
        event.origin === window.location.origin &&
        event.data?.type === 'ASHOKA_TRY_FULLSCREEN' &&
        containerRef.current &&
        !document.fullscreenElement
      ) {
        requestFullscreenOnDisplay(containerRef.current, targetDisplayIndex).catch(() => {});
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('message', handleParentFullscreenMsg);
    document.addEventListener('fullscreenchange', handleFullscreenChange);

    const el = containerRef.current;
    if (el && !document.fullscreenElement) {
      requestFullscreenOnDisplay(el, targetDisplayIndex)
        .then((entered) => {
          if (entered) hadEnteredFullscreenRef.current = true;
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('message', handleParentFullscreenMsg);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [onExitOutputMode, targetDisplayIndex]);

  const useStandaloneFallbackDecoders =
    !hasDirectStudioVideo && !showRtcStage && (Boolean(rtcWarmWaitDone) || !needsMasterRtcBridge || true);

  const overlayPlaylistSig = [
    ...(liveChannel.bottomOverlay?.playlist || []).map((i) => `${i.id}:${(i as any).serverUrl || i.url || ''}:${i.enabled !== false}`),
    '|',
    ...(liveChannel.topOverlay?.playlist || []).map((i) => `${i.id}:${(i as any).serverUrl || i.url || ''}:${i.enabled !== false}`),
    '|',
    ...(liveChannel.lShape?.playlist || []).map((i) => `${i.id}:${(i as any).serverUrl || i.url || ''}:${i.enabled !== false}`),
  ].join(',');

  // Preload SWF headers & warm ONLY the active on-air SWF players (prevents spawning redundant idle WebGL Ruffle instances on 2nd Display)
  useEffect(() => {
    if (!useStandaloneFallbackDecoders) return;
    const rawUrl = activeClip?.videoUrl || activeClip?.url || '';
    if (activeClip && isSwfFile(activeClip.fileName || activeClip.title || rawUrl) && rawUrl) {
      swfEngine.warmSwfPlayer(rawUrl, activeClip.title || activeClip.fileName, 1920, 1080, 'fullscreen');
    }

    const warmActiveAndPreloadNextBanner = (
      banner: { enabled?: boolean; currentIndex?: number; playlist?: any[] } | undefined,
      w: number,
      h: number,
      role: 'banner' | 'lshape'
    ) => {
      if (!banner?.enabled || !Array.isArray(banner.playlist)) return;
      const enabled = banner.playlist.filter((it) => it && it.enabled !== false);
      if (enabled.length === 0) return;
      const curRaw = banner.playlist[Math.max(0, Math.min(banner.playlist.length - 1, banner.currentIndex || 0))];
      const activeItem = curRaw && curRaw.enabled !== false ? curRaw : enabled[0];
      if (activeItem) {
        const u = activeItem.serverUrl || activeItem.url || '';
        if (u && (activeItem.mediaType === 'swf' || isSwfFile(activeItem.fileName || activeItem.title || u))) {
          swfEngine.warmSwfPlayer(u, activeItem.title || activeItem.fileName, w, h, role);
        }
      }
      if (enabled.length > 1) {
        const activePos = enabled.findIndex((it) => it.id === activeItem?.id);
        const nextItem = enabled[(activePos >= 0 ? activePos + 1 : 0) % enabled.length];
        const nu = nextItem?.serverUrl || nextItem?.url || '';
        if (nu && (nextItem.mediaType === 'swf' || isSwfFile(nextItem.fileName || nextItem.title || nu))) {
          swfEngine.preloadSwf(nu);
        }
      }
    };

    const botW = Math.max(64, Math.min(1920, liveChannel.bottomOverlay?.width || 1920));
    const botH = Math.max(30, Math.min(1080, liveChannel.bottomOverlay?.height || 200));
    const topW = Math.max(64, Math.min(1920, liveChannel.topOverlay?.width || 1920));
    const topH = Math.max(30, Math.min(1080, liveChannel.topOverlay?.height || 90));
    warmActiveAndPreloadNextBanner(liveChannel.bottomOverlay, botW, botH, 'banner');
    warmActiveAndPreloadNextBanner(liveChannel.topOverlay, topW, topH, 'banner');
    warmActiveAndPreloadNextBanner(liveChannel.lShape, 1920, 1080, 'lshape');

    const gAny: any = liveChannel.graphics || {};
    for (const lg of [gAny.channelLogo, gAny.sponsorLogo1, gAny.sponsorLogo2, gAny.sponsorLogo3, gAny.sponsorLogo4]) {
      if (!lg || !lg.enabled) continue;
      const lw = Math.max(60, Math.min(800, lg.customWidth || lg.size || 140));
      const lh = Math.max(60, Math.min(800, lg.customHeight || lg.size || 140));
      const items = Array.isArray(lg.playlist) ? lg.playlist.filter((li: any) => li && li.enabled !== false) : [];
      if (items.length > 0) {
        const curLogoIdx = Math.max(0, Math.min(items.length - 1, lg.currentIndex || 0));
        const activeLogoItem = items[curLogoIdx];
        const lu = activeLogoItem?.serverUrl || activeLogoItem?.url || '';
        if (lu && isSwfFile(activeLogoItem.fileName || activeLogoItem.title || lu)) {
          swfEngine.warmSwfPlayer(lu, activeLogoItem.title || activeLogoItem.fileName, lw, lh, 'logo');
        }
      } else if (lg.url && isSwfFile(lg.fileName || lg.label || lg.url)) {
        swfEngine.warmSwfPlayer(lg.url, lg.label || lg.fileName, lw, lh, 'logo');
      }
    }
  }, [
    useStandaloneFallbackDecoders,
    activeClip?.id,
    activeClip?.fileName,
    activeClip?.title,
    liveChannel.bottomOverlay?.enabled,
    liveChannel.bottomOverlay?.currentIndex,
    liveChannel.topOverlay?.enabled,
    liveChannel.topOverlay?.currentIndex,
    liveChannel.lShape?.enabled,
    liveChannel.lShape?.currentIndex,
    overlayPlaylistSig,
    liveChannel.graphics,
  ]);

  const resolveStandaloneMediaUrl = async (clip: any): Promise<string> => {
    if (!clip) return '';
    const srvUrl = String(clip.serverUrl || '').trim();
    const rawUrl = String(clip.videoUrl || clip.url || '').trim();
    const nameHint = String(clip.fileName || clip.title || '').trim();
    const maybeVlc = (candidate: string): string => {
      if (
        candidate &&
        !candidate.startsWith('blob:') &&
        !candidate.includes('/api/media/vlc-stream') &&
        !candidate.includes('/api/media/hls-manifest') &&
        !candidate.includes('_vlc.mp4') &&
        needsBackendTranscodeFallback(nameHint || candidate)
      ) {
        return buildTranscodePlayUrl(
          candidate,
          liveChannelRef.current.transmission?.engineSettings,
          false
        );
      }
      return candidate;
    };
    if (srvUrl && !srvUrl.startsWith('blob:')) {
      return maybeVlc(srvUrl);
    }
    if (rawUrl && !rawUrl.startsWith('blob:')) {
      return maybeVlc(rawUrl);
    }
    if (clip.vaultId || clip.fileName) {
      const rec = await getMediaFromOfflineVault(clip.vaultId, clip.fileName);
      if (rec?.serverUrl && !rec.serverUrl.startsWith('blob:') && needsBackendTranscodeFallback(nameHint || rec.serverUrl)) {
        return maybeVlc(rec.serverUrl);
      }
      if (rec?.blobUrl) return rec.blobUrl;
      if (rec?.serverUrl) return maybeVlc(rec.serverUrl);
    }
    if (nameHint) {
      return maybeVlc(`/api/media/by-name/${encodeURIComponent(nameHint)}`);
    }
    return rawUrl;
  };

  // Hydrate Main Playlist Media from Offline Vault or Backend Server (cross-profile safe)
  useEffect(() => {
    if (!useStandaloneFallbackDecoders) return;
    let cancelled = false;
    if (!activeMainClip) {
      setHydratedMainUrl('');
      return;
    }
    const rawUrl = activeMainClip.videoUrl || activeMainClip.url || '';
    if (isSwfFile(activeMainClip.fileName || activeMainClip.title || rawUrl)) {
      const swfSrv = (activeMainClip as any).serverUrl;
      setHydratedMainUrl(swfSrv && !swfSrv.startsWith('blob:') ? swfSrv : rawUrl);
      return;
    }

    resolveStandaloneMediaUrl(activeMainClip).then((resolved) => {
      if (!cancelled) setHydratedMainUrl(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [
    useStandaloneFallbackDecoders,
    activeMainClip?.id,
    activeMainClip?.vaultId,
    activeMainClip?.fileName,
    activeMainClip?.url,
    (activeMainClip as any)?.serverUrl,
  ]);

  // Hydrate Scheduled Program Media from Offline Vault or Backend Server (cross-profile safe)
  useEffect(() => {
    if (!useStandaloneFallbackDecoders) return;
    let cancelled = false;
    if (!activeProgClip) {
      setHydratedProgUrl('');
      return;
    }
    resolveStandaloneMediaUrl(activeProgClip).then((resolved) => {
      if (!cancelled) setHydratedProgUrl(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [
    useStandaloneFallbackDecoders,
    activeProgClip?.id,
    activeProgClip?.vaultId,
    activeProgClip?.fileName,
    activeProgClip?.url,
    (activeProgClip as any)?.serverUrl,
  ]);

  // Hydrate Commercial Ad Media from Offline Vault or Backend Server (cross-profile safe)
  useEffect(() => {
    if (!useStandaloneFallbackDecoders) return;
    let cancelled = false;
    if (!activeAd) {
      setHydratedAdUrl('');
      return;
    }
    resolveStandaloneMediaUrl(activeAd).then((resolved) => {
      if (!cancelled) setHydratedAdUrl(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [
    useStandaloneFallbackDecoders,
    activeAd?.id,
    activeAd?.vaultId,
    activeAd?.fileName,
    activeAd?.url,
    (activeAd as any)?.serverUrl,
  ]);

  const resolveDisplayDeckEffectiveUrl = (clip: any, rawClipUrl: string): string => {
    const clean = String(rawClipUrl || '').trim();
    if (!clean) return '';
    if (clean.includes('/api/media/vlc-stream') || clean.includes('/api/media/hls-manifest')) {
      return clean;
    }
    const eng = liveChannelRef.current.transmission?.engineSettings;
    const isBackendManagedMedia =
      clean.startsWith('/uploads/') ||
      clean.startsWith('/api/media/local-file') ||
      clean.startsWith('/api/media/by-name/');
    const shouldTranscode =
      isBackendManagedMedia &&
      (clip?.mediaInfo?.playbackStrategy === 'ffmpeg_hls' ||
        clip?.mediaInfo?.playbackStrategy === 'ffmpeg_fmp4' ||
        clip?.mediaInfo?.playbackStrategy === 'ffmpeg_remux' ||
        clip?.mediaInfo?.playbackStrategy === 'vlc_stream' ||
        clip?.mediaInfo?.compatibilityStatus === 'converting' ||
        clip?.mediaInfo?.compatibilityStatus === 'unsupported' ||
        needsBackendTranscodeFallback(clip?.fileName || clip?.title || clean));
    return shouldTranscode
      ? buildTranscodePlayUrl(clean, eng, Boolean(eng?.preferHlsTranscoding))
      : clean;
  };

  const attachSrcOrHlsToDeck = (
    v: HTMLVideoElement,
    effectiveSrc: string,
    rawClipUrl: string,
    hlsSlotRef: React.MutableRefObject<Hls | null>,
    shouldAutoPlayCheck: () => boolean
  ) => {
    if (hlsSlotRef.current) {
      try {
        hlsSlotRef.current.destroy();
      } catch {}
      hlsSlotRef.current = null;
    }
    const eng = liveChannelRef.current.transmission?.engineSettings;
    const isLowRes = resolveEffectivePerformanceMode(eng?.performanceMode) === 'low_resource';
    applySafeVideoCors(v, effectiveSrc);
    if (effectiveSrc.includes('/api/media/hls-manifest') && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: isLowRes ? 8 : 15,
        maxBufferLength: isLowRes ? 12 : Math.max(10, Math.min(24, eng?.targetBufferSec || 14)),
        maxMaxBufferLength: isLowRes ? 20 : 36,
        maxBufferSize: isLowRes ? 25 * 1000 * 1000 : 50 * 1000 * 1000,
      });
      hlsSlotRef.current = hls;
      hls.loadSource(effectiveSrc);
      hls.attachMedia(v);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (shouldAutoPlayCheck()) {
          playWithAudioSync(v);
        }
      });
      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (data?.fatal) {
          if (hlsSlotRef.current === hls) {
            try {
              hls.destroy();
            } catch {}
            hlsSlotRef.current = null;
          }
          const fmp4Fallback = buildTranscodePlayUrl(rawClipUrl, eng, false);
          applySafeVideoCors(v, fmp4Fallback);
          v.src = fmp4Fallback;
          v.load();
          if (shouldAutoPlayCheck()) {
            playWithAudioSync(v);
          }
        }
      });
    } else {
      v.src = effectiveSrc;
      v.load();
    }
  };

  // DECK 1 (Fallback): Main Playlist Decoder (pre-loads paused clips so PLAY starts instantaneously)
  useEffect(() => {
    if (!useStandaloneFallbackDecoders) return;
    const v = internalMainVideoRef.current;
    if (!v) return;

    if (activeAd || activeProg || liveChannel.liveInput?.active || liveChannel.newsCardPlayout?.active) {
      if (!v.paused) v.pause();
      v.muted = true;
      return;
    }

    if (!activeMainClip || activeMainClip.enabled === false) {
      if (mainHlsRef.current) {
        try {
          mainHlsRef.current.destroy();
        } catch {}
        mainHlsRef.current = null;
      }
      v.pause();
      v.muted = true;
      if (v.getAttribute('src')) {
        v.removeAttribute('src');
        v.load();
      }
      delete v.dataset.clipKey;
      delete v.dataset.clipBaseId;
      delete v.dataset.loadedUrl;
      return;
    }

    const clipUrl = hydratedMainUrl || activeMainClip.videoUrl || activeMainClip.url || '';
    const mainHint = activeMainClip.fileName || activeMainClip.title || clipUrl;
    if (!clipUrl || isSwfFile(mainHint) || isImageUrl(clipUrl, mainHint)) {
      v.pause();
      v.muted = true;
      if (v.getAttribute('src')) {
        v.removeAttribute('src');
        v.load();
      }
      delete v.dataset.clipKey;
      delete v.dataset.clipBaseId;
      delete v.dataset.loadedUrl;
      return;
    }

    const clipBaseId = `main:${activeMainClip.id}:${liveChannel.currentClipIndex}`;
    const clipKey = `${clipBaseId}:cycle:${liveChannel.loopCycle || 0}`;
    const prevLoaded = v.dataset.loadedUrl || '';
    const isSameClipInstance = v.dataset.clipBaseId === clipBaseId;
    const isAlreadyPlayingHealthy =
      isSameClipInstance &&
      !v.error &&
      v.readyState >= 2 &&
      v.videoWidth > 0 &&
      !v.paused &&
      !v.ended;
    const isUrlUpgrade =
      !isAlreadyPlayingHealthy &&
      prevLoaded !== clipUrl &&
      (!clipUrl.startsWith('blob:') || Boolean(v.error) || v.readyState === 0);

    if (v.dataset.clipKey !== clipKey || isUrlUpgrade) {
      const preserveSec =
        isSameClipInstance && isUrlUpgrade && v.currentTime > 0 ? v.currentTime : null;
      const resumeTarget = resolveDeckResumeTargetSec({
        preserveCurrentSec: preserveSec,
        pendingResumeSeekSec: pendingMainSyncTimeRef.current,
        channelTimeSec: liveChannel.currentTime,
      });
      pendingMainSyncTimeRef.current = null;

      v.dataset.clipKey = clipKey;
      v.dataset.clipBaseId = clipBaseId;
      v.dataset.loadedUrl = clipUrl;

      const alreadyHasSameValidSrc =
        isSameClipInstance && !isUrlUpgrade && !v.error && v.readyState >= 1 && Boolean(v.src);

      if (alreadyHasSameValidSrc) {
        if (
          !shouldKeepExistingVideoFrameInPlace({
            alreadyHasSameValidSrc,
            currentVideoSec: v.currentTime,
            resumeTargetSec: resumeTarget,
            isVideoEnded: v.ended,
          })
        ) {
          try {
            v.currentTime = resumeTarget;
          } catch {}
        }
      } else {
        delete v.dataset.triedServerFallback;
        delete v.dataset.triedVlcStream;
        delete v.dataset.triedVault;
        delete v.dataset.retryCount;
        delete v.dataset.audioOnlyBlack;
        if (resumeTarget > 0.05) {
          pendingMainSyncTimeRef.current = resumeTarget;
        }
        const effectiveSrc = resolveDisplayDeckEffectiveUrl(activeMainClip, clipUrl);
        attachSrcOrHlsToDeck(
          v,
          effectiveSrc,
          clipUrl,
          mainHlsRef,
          () => liveChannelRef.current.status === 'PLAYING'
        );
      }
    }

    if (liveChannel.status === 'PLAYING') {
      playWithAudioSync(v);
    } else if (!v.paused) {
      v.pause();
    }
  }, [
    useStandaloneFallbackDecoders,
    hydratedMainUrl,
    activeMainClip?.id,
    activeMainClip?.url,
    activeMainClip?.enabled,
    liveChannel.playlist.length,
    liveChannel.currentClipIndex,
    liveChannel.loopCycle,
    liveChannel.status,
    activeAd?.id,
    liveChannel.activeProgramId,
    activeProg?.id,
    liveChannel.liveInput?.active,
    liveChannel.newsCardPlayout?.active,
    isAudioMuted,
    liveChannel.transmission?.audio?.muted,
    liveChannel.transmission?.audio?.display2AudioEnabled,
    liveChannel.transmission?.audio?.audioOutputTarget,
    liveChannel.transmission?.audio?.masterVolume,
  ]);

  // DECK 2 (Fallback): Scheduled Program Playlist Decoder
  useEffect(() => {
    if (!useStandaloneFallbackDecoders) return;
    const v = internalProgVideoRef.current;
    if (!v) return;

    if (!activeProg || activeProg.enabled === false || !activeProgClip || activeProgClip.enabled === false) {
      if (progHlsRef.current) {
        try {
          progHlsRef.current.destroy();
        } catch {}
        progHlsRef.current = null;
      }
      v.pause();
      v.muted = true;
      if (v.getAttribute('src')) {
        v.removeAttribute('src');
        v.load();
      }
      delete v.dataset.clipKey;
      delete v.dataset.clipBaseId;
      delete v.dataset.loadedUrl;
      return;
    }

    if (
      activeAd ||
      liveChannel.liveInput?.active ||
      (liveChannel.newsCardPlayout?.active && !liveChannel.newsCardPlayout?.pausedAtMs)
    ) {
      if (!v.paused) v.pause();
      v.muted = true;
      return;
    }

    const clipUrl = hydratedProgUrl || activeProgClip.videoUrl || activeProgClip.url || '';
    const progHint = activeProgClip.fileName || activeProgClip.title || clipUrl;
    if (!clipUrl || isSwfFile(progHint) || isImageUrl(clipUrl, progHint)) {
      v.pause();
      v.muted = true;
      if (v.getAttribute('src')) {
        v.removeAttribute('src');
        v.load();
      }
      delete v.dataset.clipKey;
      delete v.dataset.clipBaseId;
      delete v.dataset.loadedUrl;
      return;
    }

    const clipBaseId = `prog:${activeProg.id}:${liveChannel.activeProgramClipIndex || 0}`;
    const clipKey = `${clipBaseId}:cycle:${liveChannel.loopCycle || 0}`;
    const prevLoaded = v.dataset.loadedUrl || '';
    const isSameClipInstance = v.dataset.clipBaseId === clipBaseId;
    const isAlreadyPlayingHealthy =
      isSameClipInstance &&
      !v.error &&
      v.readyState >= 2 &&
      v.videoWidth > 0 &&
      !v.paused &&
      !v.ended;
    const isUrlUpgrade =
      !isAlreadyPlayingHealthy &&
      prevLoaded !== clipUrl &&
      (!clipUrl.startsWith('blob:') || Boolean(v.error) || v.readyState === 0);

    if (v.dataset.clipKey !== clipKey || isUrlUpgrade) {
      const preserveSec =
        isSameClipInstance && isUrlUpgrade && v.currentTime > 0 ? v.currentTime : null;
      const resumeTarget = resolveDeckResumeTargetSec({
        preserveCurrentSec: preserveSec,
        pendingResumeSeekSec: pendingProgSyncTimeRef.current,
        channelTimeSec: liveChannel.activeProgramTime,
      });
      pendingProgSyncTimeRef.current = null;

      v.dataset.clipKey = clipKey;
      v.dataset.clipBaseId = clipBaseId;
      v.dataset.loadedUrl = clipUrl;

      const alreadyHasSameValidSrc =
        isSameClipInstance && !isUrlUpgrade && !v.error && v.readyState >= 1 && Boolean(v.src);

      if (alreadyHasSameValidSrc) {
        if (
          !shouldKeepExistingVideoFrameInPlace({
            alreadyHasSameValidSrc,
            currentVideoSec: v.currentTime,
            resumeTargetSec: resumeTarget,
            isVideoEnded: v.ended,
          })
        ) {
          try {
            v.currentTime = resumeTarget;
          } catch {}
        }
      } else {
        delete v.dataset.triedServerFallback;
        delete v.dataset.triedVlcStream;
        delete v.dataset.triedVault;
        delete v.dataset.retryCount;
        delete v.dataset.audioOnlyBlack;
        if (resumeTarget > 0.05) {
          pendingProgSyncTimeRef.current = resumeTarget;
        }
        const effectiveSrc = resolveDisplayDeckEffectiveUrl(activeProgClip, clipUrl);
        attachSrcOrHlsToDeck(
          v,
          effectiveSrc,
          clipUrl,
          progHlsRef,
          () => liveChannelRef.current.status === 'PLAYING'
        );
      }
    }

    if (liveChannel.status === 'PLAYING') {
      playWithAudioSync(v);
    } else if (!v.paused) {
      v.pause();
    }
  }, [
    useStandaloneFallbackDecoders,
    hydratedProgUrl,
    liveChannel.activeProgramId,
    liveChannel.scheduledPrograms?.length,
    activeProg?.id,
    activeProg?.enabled,
    activeProgClip?.id,
    activeProgClip?.url,
    activeProgClip?.enabled,
    liveChannel.activeProgramClipIndex,
    liveChannel.loopCycle,
    liveChannel.status,
    activeAd?.id,
    liveChannel.liveInput?.active,
    liveChannel.newsCardPlayout?.active,
    liveChannel.newsCardPlayout?.pausedAtMs,
    isAudioMuted,
    liveChannel.transmission?.audio?.muted,
    liveChannel.transmission?.audio?.display2AudioEnabled,
    liveChannel.transmission?.audio?.audioOutputTarget,
    liveChannel.transmission?.audio?.masterVolume,
  ]);

  // DECK 3 (Fallback): Commercial Ad Decoder
  useEffect(() => {
    if (!useStandaloneFallbackDecoders) return;
    const v = internalAdVideoRef.current;
    if (!v) return;

    if (!activeAd || activeAd.enabled === false) {
      if (adHlsRef.current) {
        try {
          adHlsRef.current.destroy();
        } catch {}
        adHlsRef.current = null;
      }
      v.pause();
      v.muted = true;
      if (v.getAttribute('src')) {
        v.removeAttribute('src');
        v.load();
      }
      delete v.dataset.clipKey;
      delete v.dataset.clipBaseId;
      delete v.dataset.loadedUrl;
      return;
    }

    const clipUrl = hydratedAdUrl || activeAd.videoUrl || activeAd.url || '';
    const adHint = activeAd.fileName || activeAd.title || clipUrl;
    if (!clipUrl || isSwfFile(adHint) || isImageUrl(clipUrl, adHint)) {
      v.pause();
      v.muted = true;
      if (v.getAttribute('src')) {
        v.removeAttribute('src');
        v.load();
      }
      delete v.dataset.clipKey;
      delete v.dataset.clipBaseId;
      delete v.dataset.loadedUrl;
      return;
    }

    const clipKey = `ad:${activeAd.id}:cycle:${liveChannel.loopCycle || 0}`;
    const prevLoaded = v.dataset.loadedUrl || '';
    const isSameAd = v.dataset.clipBaseId === `ad:${activeAd.id}`;
    const isAlreadyPlayingHealthy =
      isSameAd &&
      !v.error &&
      v.readyState >= 2 &&
      v.videoWidth > 0 &&
      !v.paused &&
      !v.ended;
    const isUrlUpgrade =
      !isAlreadyPlayingHealthy &&
      prevLoaded !== clipUrl &&
      (!clipUrl.startsWith('blob:') || Boolean(v.error) || v.readyState === 0);
    if (v.dataset.clipKey !== clipKey || isUrlUpgrade) {
      const preserveSec = isSameAd && isUrlUpgrade && v.currentTime > 0 ? v.currentTime : null;
      const resumeTarget = resolveDeckResumeTargetSec({
        preserveCurrentSec: preserveSec,
        pendingResumeSeekSec: pendingAdSyncTimeRef.current,
        channelTimeSec: liveChannel.everyNMinTime,
      });
      pendingAdSyncTimeRef.current = null;

      v.dataset.clipKey = clipKey;
      v.dataset.clipBaseId = `ad:${activeAd.id}`;
      v.dataset.loadedUrl = clipUrl;
      delete v.dataset.triedServerFallback;
      delete v.dataset.triedVlcStream;
      delete v.dataset.triedVault;
      delete v.dataset.retryCount;
      delete v.dataset.audioOnlyBlack;
      if (resumeTarget > 0.05) {
        pendingAdSyncTimeRef.current = resumeTarget;
      }
      const effectiveSrc = resolveDisplayDeckEffectiveUrl(activeAd, clipUrl);
      attachSrcOrHlsToDeck(
        v,
        effectiveSrc,
        clipUrl,
        adHlsRef,
        () => liveChannelRef.current.status === 'PLAYING'
      );
    }

    if (liveChannel.status === 'PLAYING') {
      playWithAudioSync(v);
    } else if (!v.paused) {
      v.pause();
    }
  }, [
    useStandaloneFallbackDecoders,
    hydratedAdUrl,
    activeAd?.id,
    activeAd?.url,
    activeAd?.enabled,
    liveChannel.loopCycle,
    liveChannel.status,
    isAudioMuted,
    liveChannel.transmission?.audio?.muted,
    liveChannel.transmission?.audio?.display2AudioEnabled,
    liveChannel.transmission?.audio?.audioOutputTarget,
    liveChannel.transmission?.audio?.masterVolume,
  ]);

  // DECK 4 (Fallback): Live Input Decoder (USB Camera / HDMI Card, CG Scene Studio, M3U8/HLS)
  useEffect(() => {
    if (!useStandaloneFallbackDecoders) {
      if (isStandaloneWindow) {
        liveSceneCompositor.stopAll();
      }
      return;
    }
    const v = internalLiveVideoRef.current;
    if (!v) return;

    const live = liveChannel.liveInput;
    const activeNewsCardNow =
      liveChannel.newsCardPlayout?.active && !activeAd && !activeProg
        ? getActiveNewsCard(liveChannel.newsCardPlayout).card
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
    const isLiveActive = Boolean(live?.active) && live?.sourceType !== 'youtube';

    if ((!isLiveActive && !needsNewsCardCamera) || liveChannel.status !== 'PLAYING') {
      if (v.srcObject) v.srcObject = null;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (isStandaloneWindow) {
        liveSceneCompositor.stopAll();
      }
      hasLocalHardwareCamRef.current = false;
      stopFallbackCaptureStream();
      liveStreamRef.current?.getTracks().forEach((t) => t.stop());
      liveStreamRef.current = null;
      delete v.dataset.streamUrl;
      v.pause();
      return;
    }

    // Mute & pause Live Input while an Every N Min Ad or Scheduled Program is interrupting, keeping HLS/camera alive!
    if (activeAd || activeProg) {
      v.muted = true;
      if (!v.paused) v.pause();
      return;
    }

    if (!needsNewsCardChroma && (needsNewsCardCamera || live?.sourceType !== 'scene') && isStandaloneWindow) {
      liveSceneCompositor.stopAll();
    }

    // Live Chroma Key + Multi-Layer CG Scene Studio (full Live Input OR News Card Camera Chroma option)
    if (needsNewsCardChroma || (!needsNewsCardCamera && live?.sourceType === 'scene')) {
      hasLocalHardwareCamRef.current = false;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      delete v.dataset.streamUrl;
      const fallbackDev = activeNewsCardNow?.cameraDeviceId || live?.cameraDeviceId;
      liveSceneCompositor.setConfig(
        live?.sceneConfig || createDefaultLiveSceneConfig(fallbackDev)
      );
      const sceneStream = liveSceneCompositor.getStream();
      if (sceneStream && v.srcObject !== sceneStream) {
        v.pause();
        v.removeAttribute('src');
        v.srcObject = sceneStream;
      }
      v.volume = Math.max(0.05, Math.min(1, liveChannel.transmission?.audio?.masterVolume ?? 0.9));
      v.muted =
        isAudioMuted ||
        (needsNewsCardCamera ? Boolean(activeNewsCardNow?.videoMuted) : Boolean(live?.muted)) ||
        isDisplay2AudioDisabled(liveChannel);
      v.play().catch(() => {
        v.muted = true;
        v.play().catch(() => {});
      });
      return;
    }

    // Live USB Camera / HDMI Capture Card (either full Live Input OR embedded inside News Card Playout)
    if (needsNewsCardCamera || live?.sourceType === 'camera') {
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {}
        hlsRef.current = null;
      }
      delete v.dataset.streamUrl;
      let cancelled = false;
      const requestedDeviceId =
        (needsNewsCardCamera ? activeNewsCardNow?.cameraDeviceId : undefined) ||
        live?.cameraDeviceId ||
        undefined;
      const attachCamera = async () => {
        const hasLiveTrack = Boolean(
          hasLocalHardwareCamRef.current &&
            liveStreamRef.current &&
            liveStreamRef.current.getVideoTracks().some((t) => t.readyState === 'live')
        );
        let acquiredHardwareCam = hasLiveTrack;
        if (!hasLiveTrack && navigator.mediaDevices?.getUserMedia) {
          liveStreamRef.current?.getTracks().forEach((t) => t.stop());
          liveStreamRef.current = null;
          const isLowResCam =
            resolveEffectivePerformanceMode(liveChannel.transmission?.engineSettings?.performanceMode) ===
            'low_resource';
          const camW = isLowResCam ? 960 : 1920;
          const camH = isLowResCam ? 540 : 1080;
          const camFps = isLowResCam ? 24 : 30;
          try {
            liveStreamRef.current = await navigator.mediaDevices.getUserMedia({
              video: requestedDeviceId
                ? { deviceId: { ideal: requestedDeviceId }, width: { ideal: camW }, height: { ideal: camH }, frameRate: { ideal: camFps } }
                : { width: { ideal: camW }, height: { ideal: camH }, frameRate: { ideal: camFps } },
              audio: true,
            });
            acquiredHardwareCam = Boolean(
              liveStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live')
            );
          } catch {
            try {
              liveStreamRef.current = await navigator.mediaDevices.getUserMedia({
                video: requestedDeviceId ? { deviceId: { ideal: requestedDeviceId } } : true,
                audio: false,
              });
              acquiredHardwareCam = Boolean(
                liveStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live')
              );
            } catch {}
          }
        }
        if (cancelled) return;
        hasLocalHardwareCamRef.current = acquiredHardwareCam;
        if (!liveStreamRef.current) {
          liveStreamRef.current = createLiveBroadcastCaptureStream('camera', requestedDeviceId);
        }
        if (v.srcObject !== liveStreamRef.current) {
          v.pause();
          v.removeAttribute('src');
          v.srcObject = liveStreamRef.current;
        }
        const camMuted = needsNewsCardCamera
          ? Boolean(activeNewsCardNow?.videoMuted)
          : Boolean(live?.muted);
        v.muted = isAudioMuted || camMuted || isDisplay2AudioDisabled(liveChannel);
        v.play().catch(() => {
          v.muted = true;
          v.play().catch(() => {});
        });
      };
      attachCamera();
      return () => {
        cancelled = true;
      };
    }

    // Live M3U8 / HLS / RTMP / RTSP / Direct HTTP Stream
    if (
      live &&
      (live.sourceType === 'm3u8' || live.sourceType === 'stream' || live.sourceType === 'rtmp')
    ) {
      if (v.srcObject) v.srcObject = null;
      const resolvedLive = buildLiveStreamPlayUrl(live.streamUrl, live.sourceType);
      const streamUrl = resolvedLive.url;
      if (!streamUrl) return;
      const isLowRes =
        resolveEffectivePerformanceMode(liveChannel.transmission?.engineSettings?.performanceMode) ===
        'low_resource';

      if (v.dataset.streamUrl !== streamUrl) {
        v.dataset.streamUrl = streamUrl;
        delete v.dataset.triedProxyFallback;
        delete v.dataset.liveRetryCount;
        if (hlsRef.current) {
          try {
            hlsRef.current.destroy();
          } catch {}
          hlsRef.current = null;
        }

        if (resolvedLive.isHls && Hls.isSupported()) {
          applySafeVideoCors(v, streamUrl);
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
          let retriedProxy = streamUrl.startsWith('/api/live/m3u8-proxy');
          let mediaRecoveryAttempts = 0;
          let networkRecoveryAttempts = 0;
          hls.loadSource(streamUrl);
          hls.attachMedia(v);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            mediaRecoveryAttempts = 0;
            networkRecoveryAttempts = 0;
            playWithAudioSync(v);
          });
          hls.on(Hls.Events.ERROR, (_ev, data) => {
            if (!data?.fatal) return;
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveryAttempts < 4) {
              mediaRecoveryAttempts += 1;
              try {
                hls.recoverMediaError();
              } catch {}
              return;
            }
            if (
              !retriedProxy &&
              (streamUrl.startsWith('http://') || streamUrl.startsWith('https://'))
            ) {
              retriedProxy = true;
              const proxiedUrl = `/api/live/m3u8-proxy?url=${encodeURIComponent(streamUrl)}`;
              applySafeVideoCors(v, proxiedUrl);
              hls.loadSource(proxiedUrl);
              hls.startLoad();
              return;
            }
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRecoveryAttempts < 6) {
              networkRecoveryAttempts += 1;
              window.setTimeout(() => {
                if (hlsRef.current === hls) {
                  try {
                    hls.startLoad();
                  } catch {}
                }
              }, Math.min(4000, 800 * networkRecoveryAttempts));
            }
          });
        } else {
          applySafeVideoCors(v, streamUrl);
          v.src = streamUrl;
          v.load();
          playWithAudioSync(v);
        }
      }

      restoreDisplayDeckAudio(v);
      if (v.paused && !v.error) playWithAudioSync(v);
    }
  }, [
    useStandaloneFallbackDecoders,
    liveChannel.liveInput,
    liveChannel.newsCardPlayout,
    activeAd,
    activeProg,
    liveChannel.status,
    isAudioMuted,
    liveChannel.transmission?.audio?.muted,
    liveChannel.transmission?.audio?.display2AudioEnabled,
    liveChannel.transmission?.audio?.audioOutputTarget,
    liveChannel.transmission?.audio?.masterVolume,
  ]);

  // Receive relayed Live Camera / Scene Studio frames from Studio when standalone Display 2
  // runs in fallback decoder mode on systems where hardware camera/screen capture is locked to Studio
  const relayActiveNewsCard =
    liveChannel.newsCardPlayout?.active && !activeAd && !activeProg
      ? getActiveNewsCard(liveChannel.newsCardPlayout).card
      : null;
  const needsNewsCardCameraRelayNow = Boolean(
    relayActiveNewsCard &&
      (resolveActiveNewsCardMedia(relayActiveNewsCard).kind === 'camera' ||
        relayActiveNewsCard.cameraEnabled ||
        relayActiveNewsCard.template === 'video_camera_split_black' ||
        relayActiveNewsCard.template === 'camera_video_flash_black' ||
        (relayActiveNewsCard.template === 'custom_cg' &&
          relayActiveNewsCard.customCgTemplate?.layers?.some(
            (l) => l.visible !== false && l.type === 'camera'
          )))
  );
  const needsCameraOrSceneRelayNow =
    useStandaloneFallbackDecoders &&
    liveChannel.status === 'PLAYING' &&
    !activeAd &&
    !activeProg &&
    (needsNewsCardCameraRelayNow ||
      (Boolean(liveChannel.liveInput?.active) &&
        (liveChannel.liveInput?.sourceType === 'camera' ||
          liveChannel.liveInput?.sourceType === 'scene')));

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (!needsCameraOrSceneRelayNow) {
      relayedCamUpdatedAtRef.current = 0;
      relayedCamSourceTypeRef.current = '';
      return;
    }

    if (!relayedCamCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = 1280;
      c.height = 720;
      relayedCamCanvasRef.current = c;
    }
    const decodeImg = new Image();
    let lastSeq = 0;
    let inFlight = false;
    let disposed = false;

    const timer = window.setInterval(() => {
      if (disposed || inFlight) return;
      inFlight = true;
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? window.setTimeout(() => controller.abort(), 1400) : null;
      fetch(`/api/display/camera-frame?sinceSeq=${lastSeq}`, {
        cache: 'no-store',
        signal: controller?.signal,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          if (disposed || !res) return;
          if (!res.active) {
            relayedCamUpdatedAtRef.current = 0;
            return;
          }
          if (typeof res.seq === 'number') {
            lastSeq = res.seq;
          }
          if (typeof res.dataUrl === 'string' && res.dataUrl.length > 80) {
            const srcType = String(res.sourceType || 'camera');
            decodeImg.onload = () => {
              if (disposed) return;
              const targetCanvas = relayedCamCanvasRef.current;
              if (!targetCanvas) return;
              const tCtx = targetCanvas.getContext('2d');
              if (!tCtx) return;
              if (decodeImg.naturalWidth > 0 && decodeImg.naturalHeight > 0) {
                tCtx.drawImage(decodeImg, 0, 0, targetCanvas.width, targetCanvas.height);
                relayedCamUpdatedAtRef.current = Date.now();
                relayedCamSourceTypeRef.current = srcType;
              }
            };
            decodeImg.src = res.dataUrl;
          }
        })
        .catch(() => {})
        .finally(() => {
          if (timeoutId) window.clearTimeout(timeoutId);
          inFlight = false;
        });
    }, 65);

    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [needsCameraOrSceneRelayNow]);

  // Overlays decoders for fallback mode (matches App.tsx & videoGenerator enabled-item selection)
  const resolveEnabledOverlayItem = <T extends { enabled?: boolean }>(
    banner?: { enabled?: boolean; keyEnabled?: boolean; playlist?: T[]; currentIndex?: number }
  ): T | undefined => {
    if (!banner?.enabled || banner.keyEnabled === false || !banner.playlist || banner.playlist.length === 0) return undefined;
    const ticked = banner.playlist.filter((it) => it && it.enabled !== false);
    if (ticked.length === 0) return undefined;
    const idx = Math.max(0, Math.min(banner.playlist.length - 1, banner.currentIndex || 0));
    const chosen = banner.playlist[idx];
    return chosen && chosen.enabled !== false ? chosen : ticked[0];
  };

  const activeBottomBannerItem = resolveEnabledOverlayItem(liveChannel.bottomOverlay);
  const activeBottomTickedCount = (liveChannel.bottomOverlay?.playlist || []).filter((it) => it && it.enabled !== false).length;

  const activeTopBannerItem = resolveEnabledOverlayItem(liveChannel.topOverlay);
  const activeTopTickedCount = (liveChannel.topOverlay?.playlist || []).filter((it) => it && it.enabled !== false).length;

  const activeLShapeItem = resolveEnabledOverlayItem(liveChannel.lShape);

  const syncBannerVideoElement = (
    v: HTMLVideoElement | null,
    slot: 'bot' | 'top' | 'lshape',
    item: any,
    tickedCount: number,
    bannerCurrentTimeSec: number | undefined,
    forceLoop: boolean
  ) => {
    if (!v) return;
    if (!item) {
      v.pause();
      v.muted = true;
      if (v.getAttribute('src')) {
        v.removeAttribute('src');
        v.load();
      }
      delete v.dataset.ovKey;
      delete v.dataset.ovItemId;
      delete v.dataset.pendingSeek;
      return;
    }
    const bestUrl =
      item.serverUrl && !String(item.serverUrl).startsWith('blob:')
        ? String(item.serverUrl)
        : String(item.url || '');
    const hint = String(item.fileName || item.title || bestUrl);
    const isVideoBanner =
      Boolean(bestUrl) &&
      (item.mediaType === 'video' || isVideoFile(hint)) &&
      !isSwfFile(hint) &&
      !isImageUrl(bestUrl, hint);

    if (!isVideoBanner) {
      v.pause();
      v.muted = true;
      if (v.getAttribute('src')) {
        v.removeAttribute('src');
        v.load();
      }
      delete v.dataset.ovKey;
      delete v.dataset.ovItemId;
      delete v.dataset.pendingSeek;
      return;
    }

    const nextKey = `${slot}:${item.id || ''}:${bestUrl}`;
    const nextItemId = `${slot}:${item.id || ''}`;
    if (v.dataset.ovKey !== nextKey) {
      const preserveSec =
        v.dataset.ovItemId === nextItemId && v.currentTime > 0.1 && !v.error
          ? v.currentTime
          : bannerCurrentTimeSec && bannerCurrentTimeSec > 2.5
          ? bannerCurrentTimeSec
          : 0;
      v.dataset.ovKey = nextKey;
      v.dataset.ovItemId = nextItemId;
      v.dataset.pendingSeek = preserveSec > 0.1 ? String(preserveSec) : '';
      delete v.dataset.triedServerFb;
      delete v.dataset.triedVlcStream;
      delete v.dataset.retryCount;
      v.src = bestUrl;
      v.muted = true;
      v.load();
    } else if (
      bannerCurrentTimeSec &&
      bannerCurrentTimeSec > 1.0 &&
      v.readyState >= 2 &&
      !v.seeking &&
      Number.isFinite(v.duration) &&
      v.duration > 2 &&
      Math.abs(v.currentTime - bannerCurrentTimeSec) > 1.2
    ) {
      try {
        v.currentTime = Math.min(bannerCurrentTimeSec, Math.max(0, v.duration - 0.5));
      } catch {}
    }

    v.muted = true;
    v.loop = forceLoop || tickedCount <= 1;
    if (v.paused) v.play().catch(() => {});
  };

  useEffect(() => {
    if (!useStandaloneFallbackDecoders) return;
    syncBannerVideoElement(
      internalBottomOverlayVideoRef.current,
      'bot',
      activeBottomBannerItem,
      activeBottomTickedCount,
      liveChannel.bottomOverlay?.currentTime,
      false
    );
  }, [
    useStandaloneFallbackDecoders,
    activeBottomBannerItem?.id,
    activeBottomBannerItem?.url,
    (activeBottomBannerItem as any)?.serverUrl,
    activeBottomBannerItem?.mediaType,
    activeBottomTickedCount,
    liveChannel.bottomOverlay?.enabled,
    liveChannel.bottomOverlay?.keyEnabled,
  ]);

  useEffect(() => {
    if (!useStandaloneFallbackDecoders) return;
    syncBannerVideoElement(
      internalTopOverlayVideoRef.current,
      'top',
      activeTopBannerItem,
      activeTopTickedCount,
      liveChannel.topOverlay?.currentTime,
      false
    );
  }, [
    useStandaloneFallbackDecoders,
    activeTopBannerItem?.id,
    activeTopBannerItem?.url,
    (activeTopBannerItem as any)?.serverUrl,
    activeTopBannerItem?.mediaType,
    activeTopTickedCount,
    liveChannel.topOverlay?.enabled,
    liveChannel.topOverlay?.keyEnabled,
  ]);

  useEffect(() => {
    if (!useStandaloneFallbackDecoders) return;
    syncBannerVideoElement(
      internalLShapeVideoRef.current,
      'lshape',
      activeLShapeItem,
      1,
      liveChannel.lShape?.currentTime,
      true
    );
  }, [
    useStandaloneFallbackDecoders,
    activeLShapeItem?.id,
    activeLShapeItem?.url,
    (activeLShapeItem as any)?.serverUrl,
    activeLShapeItem?.mediaType,
    liveChannel.lShape?.enabled,
  ]);

  // Standalone fallback sync for News Card Playout Video & BGM Audio (with IndexedDB/Server fallback recovery)
  useEffect(() => {
    if (!useStandaloneFallbackDecoders) return;
    let cancelled = false;
    const vid = internalNewsCardVideoRef.current;
    const bgm = internalNewsCardBgmRef.current;
    const ncp = liveChannel.newsCardPlayout;
    const interrupted = Boolean(liveChannel.activeEveryNMinAd || liveChannel.activeProgramId);
    const isNewsOnAir = Boolean(ncp?.active) && liveChannel.status === 'PLAYING' && !interrupted;
    const activeCard = isNewsOnAir ? getActiveNewsCard(ncp).card : null;
    const d2AudioDisabled = isAudioMuted || isDisplay2AudioDisabled(liveChannel);
    const masterVol = Math.max(0.1, Math.min(1, liveChannel.transmission?.audio?.masterVolume ?? 0.9));

    const isPausedByInterruption = Boolean(ncp?.active) && liveChannel.status === 'PLAYING' && interrupted;

    if (vid) {
      const resolvedMedia = resolveActiveNewsCardMedia(activeCard);
      const isVideoOrHls = resolvedMedia.kind === 'video' || resolvedMedia.kind === 'hls';
      const isHlsSource =
        resolvedMedia.kind === 'hls' ||
        String(resolvedMedia.url || '').toLowerCase().includes('.m3u8');

      if (isPausedByInterruption) {
        if (!vid.paused) vid.pause();
        vid.muted = true;
      } else if (!isNewsOnAir || !activeCard || !isVideoOrHls) {
        videoGenerator.pauseIdleCgVideos();
        if (internalNewsCardHlsRef.current) {
          try {
            internalNewsCardHlsRef.current.destroy();
          } catch {}
          internalNewsCardHlsRef.current = null;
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
        const rawVideoUrl = String(resolvedMedia.serverUrl || resolvedMedia.url || '').trim();
        const isLowResNews =
          resolveEffectivePerformanceMode(liveChannel.transmission?.engineSettings?.performanceMode) ===
          'low_resource';
        const baseNameKey = String(
          resolvedMedia.fileName || activeCard.videoFileName || rawVideoUrl
        )
          .trim()
          .toLowerCase();
        const logicalClipKey = `${activeCard.id}:${resolvedMedia.clipIndex}:${resolvedMedia.kind}:${baseNameKey}`;

        const applyVideoUrl = (resolvedPlayUrl: string) => {
          if (cancelled || !resolvedPlayUrl) return;
          const liveResolved = buildLiveStreamPlayUrl(
            resolvedPlayUrl,
            isHlsSource ? 'm3u8' : undefined
          );
          const effectivePlayUrl = liveResolved.isRtmpPull
            ? liveResolved.url
            : liveResolved.isHls
              ? liveResolved.url
              : resolveDisplayDeckEffectiveUrl(
                  { fileName: resolvedMedia.fileName || activeCard.videoFileName, title: activeCard.headlineText },
                  resolvedPlayUrl
                );
          const effectiveIsHls =
            liveResolved.isHls || effectivePlayUrl.includes('/api/media/hls-manifest');
          const clipKey = `${activeCard.id}:${resolvedMedia.clipIndex}:${resolvedMedia.kind}:${effectivePlayUrl}`;

          // Avoid jarring mid-playback reset if /api/media/by-name/ already loaded healthy frames
          // and serverUrl later resolves to /uploads/... for the exact same logical clip.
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
            delete vid.dataset.triedServerFallback;
            delete vid.dataset.triedVault;
            delete vid.dataset.retryCount;
            if (internalNewsCardHlsRef.current) {
              try {
                internalNewsCardHlsRef.current.destroy();
              } catch {}
              internalNewsCardHlsRef.current = null;
            }
            if (effectiveIsHls && Hls.isSupported()) {
              const attachHls = (targetUrl: string, alreadyProxied: boolean) => {
                applySafeVideoCors(vid, targetUrl);
                const hls = new Hls({
                  enableWorker: true,
                  lowLatencyMode: false,
                  backBufferLength: isLowResNews ? 8 : 15,
                  maxBufferLength: isLowResNews ? 12 : 20,
                  maxMaxBufferLength: isLowResNews ? 22 : 35,
                  maxBufferSize: isLowResNews ? 25 * 1000 * 1000 : 50 * 1000 * 1000,
                });
                internalNewsCardHlsRef.current = hls;
                let mediaRecoveries = 0;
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
                    !alreadyProxied &&
                    (targetUrl.startsWith('http://') || targetUrl.startsWith('https://'))
                  ) {
                    try {
                      hls.destroy();
                    } catch {}
                    if (internalNewsCardHlsRef.current === hls) internalNewsCardHlsRef.current = null;
                    attachHls(`/api/live/m3u8-proxy?url=${encodeURIComponent(targetUrl)}`, true);
                    return;
                  }
                  if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                    window.setTimeout(() => {
                      if (internalNewsCardHlsRef.current === hls) {
                        try {
                          hls.startLoad();
                        } catch {}
                      }
                    }, 1200);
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
              attachHls(effectivePlayUrl, effectivePlayUrl.startsWith('/api/live/m3u8-proxy'));
            } else {
              applySafeVideoCors(vid, effectivePlayUrl);
              vid.src = effectivePlayUrl;
              vid.load();
            }
          }
          const cardVolRaw = Number(activeCard.videoVolume ?? 100);
          const cardVolNorm = Math.max(0, Math.min(1, cardVolRaw > 1 ? cardVolRaw / 100 : cardVolRaw));
          vid.volume = Math.max(0.05, Math.min(1, masterVol * cardVolNorm));
          vid.muted = Boolean(activeCard.videoMuted) || d2AudioDisabled;
          vid.loop = !effectiveIsHls && !liveResolved.isRtmpPull;
          if (vid.paused && !effectiveIsHls) {
            vid.play().catch(() => {
              vid.muted = true;
              vid.play().catch(() => {});
            });
          }
        };

        if (rawVideoUrl && !rawVideoUrl.startsWith('blob:')) {
          applyVideoUrl(rawVideoUrl);
        } else {
          resolveStandaloneMediaUrl({
            url: resolvedMedia.url,
            serverUrl: resolvedMedia.serverUrl,
            fileName: resolvedMedia.fileName || activeCard.videoFileName,
            vaultId: resolvedMedia.vaultId,
            title: activeCard.headlineText,
          }).then((recoveredUrl) => {
            if (!cancelled && recoveredUrl) {
              applyVideoUrl(recoveredUrl);
            }
          });
        }
      }
    }

    if (bgm) {
      const rawBgmUrl = activeCard?.bgmEnabled
        ? String(activeCard.bgmUrl || ncp?.defaultBgmUrl || '').trim()
        : '';
      if (isPausedByInterruption) {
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
        const applyBgmUrl = (finalBgmUrl: string) => {
          if (cancelled || !finalBgmUrl) return;
          if (bgm.dataset.bgmUrl !== finalBgmUrl) {
            bgm.dataset.bgmUrl = finalBgmUrl;
            applySafeVideoCors(bgm, finalBgmUrl);
            bgm.src = finalBgmUrl;
            bgm.load();
          }
          const rawCardBgmVol = Number(activeCard.bgmVolume ?? ncp?.defaultBgmVolume ?? 80);
          const cardBgmVol = Math.max(
            0,
            Math.min(1, rawCardBgmVol > 1 ? rawCardBgmVol / 100 : rawCardBgmVol)
          );
          bgm.loop = true;
          bgm.volume = Math.max(0, Math.min(1, masterVol * cardBgmVol));
          bgm.muted = d2AudioDisabled;
          if (bgm.paused) {
            bgm.play().catch(() => {});
          }
        };

        if (!rawBgmUrl.startsWith('blob:')) {
          applyBgmUrl(rawBgmUrl);
        } else {
          resolveStandaloneMediaUrl({
            url: rawBgmUrl,
            fileName: activeCard.bgmFileName || ncp?.defaultBgmFileName,
            title: activeCard.bgmFileName || ncp?.defaultBgmFileName,
          }).then((recoveredBgm) => {
            if (!cancelled && recoveredBgm) applyBgmUrl(recoveredBgm);
          });
        }
      }
    }

    return () => {
      cancelled = true;
    };
  }, [
    useStandaloneFallbackDecoders,
    liveChannel.status,
    liveChannel.activeEveryNMinAd,
    liveChannel.activeProgramId,
    liveChannel.newsCardPlayout,
    liveChannel.transmission?.audio?.muted,
    liveChannel.transmission?.audio?.audioOutputTarget,
    liveChannel.transmission?.audio?.display2AudioEnabled,
    liveChannel.transmission?.audio?.masterVolume,
    isAudioMuted,
    audioUnlockTick,
  ]);

  // 1s Display 2 24/7 Stall & Continuity Watchdog: keeps active main/prog/ad/live/newsCard decks & overlays playing smoothly without sticking
  useEffect(() => {
    if (!useStandaloneFallbackDecoders) return;
    const t = setInterval(() => {
      const ch = liveChannelRef.current;
      const activeV = getActiveOutputVideoElement();
      if (ch.status === 'PLAYING' && activeV && !activeV.error) {
        if (activeV.readyState >= 2) {
          if (
            isVideoDeckAudioOnlyBlack({
              readyState: activeV.readyState,
              videoWidth: activeV.videoWidth,
              videoHeight: activeV.videoHeight,
              hasSrcObject: Boolean(activeV.srcObject),
            })
          ) {
            activeV.muted = true;
            activeV.dataset.audioOnlyBlack = 'true';
          } else {
            restoreDisplayDeckAudio(activeV);
            if (activeV.paused && !activeV.ended) {
              playWithAudioSync(activeV);
            }
          }
        }
        // Zero-stick stall recovery: if an active deck stops advancing for >8s while PLAYING, recover cleanly
        const hasSource = Boolean(activeV.getAttribute('src') || activeV.srcObject);
        const stall = deckStallStateRef.current;
        if (hasSource && !activeV.ended && !activeV.srcObject) {
          const curT = Number.isFinite(activeV.currentTime) ? activeV.currentTime : 0;
          if (stall.el !== activeV) {
            stall.el = activeV;
            stall.lastTime = curT;
            stall.stuckTicks = 0;
          } else if (Math.abs(curT - stall.lastTime) < 0.01) {
            stall.stuckTicks += 1;
          } else {
            stall.lastTime = curT;
            stall.stuckTicks = 0;
          }
          const nowMs = Date.now();
          if (stall.stuckTicks >= 8 && nowMs - stall.lastRecoverAt >= 7000) {
            stall.lastRecoverAt = nowMs;
            stall.stuckTicks = 0;
            const strikes = Number(activeV.dataset.stallStrikes || '0') + 1;
            activeV.dataset.stallStrikes = String(strikes);
            const activeHls =
              activeV === internalLiveVideoRef.current
                ? hlsRef.current
                : activeV === internalNewsCardVideoRef.current
                  ? internalNewsCardHlsRef.current
                  : activeV === internalProgVideoRef.current
                    ? progHlsRef.current
                    : activeV === internalAdVideoRef.current
                      ? adHlsRef.current
                      : mainHlsRef.current;
            if (activeHls) {
              try {
                activeHls.recoverMediaError();
                activeHls.startLoad();
              } catch {}
            } else if (
              activeV.src &&
              (activeV.src.includes('/api/live/rtmp-pull') ||
                activeV === internalLiveVideoRef.current)
            ) {
              try {
                const base = activeV.src.replace(/([?&])_r=\d+/g, '').replace(/[?&]$/, '');
                activeV.src = `${base}${base.includes('?') ? '&' : '?'}_r=${nowMs}`;
                activeV.load();
              } catch {}
            } else if (strikes >= 2 && activeV.src && !activeV.src.startsWith('blob:')) {
              activeV.dataset.stallStrikes = '0';
              try {
                const base = activeV.src.replace(/([?&])_r=\d+/g, '').replace(/[?&]$/, '');
                activeV.src = `${base}${base.includes('?') ? '&' : '?'}_r=${nowMs}`;
                activeV.load();
                if (curT > 1) {
                  const resumeT = curT;
                  const onLoaded = () => {
                    try {
                      activeV.currentTime = resumeT;
                    } catch {}
                  };
                  activeV.addEventListener('loadedmetadata', onLoaded, { once: true });
                }
              } catch {}
            } else if (activeV.readyState >= 2) {
              try {
                const dur = Number.isFinite(activeV.duration) ? activeV.duration : 0;
                if (dur <= 0 || curT + 0.15 < dur) {
                  activeV.currentTime = curT + 0.06;
                }
              } catch {}
            }
            playWithAudioSync(activeV);
          }
        }
      }
      // Keep News Card BGM alive if active & paused
      const bgm = internalNewsCardBgmRef.current;
      if (
        ch.status === 'PLAYING' &&
        ch.newsCardPlayout?.active &&
        !ch.activeEveryNMinAd &&
        !ch.activeProgramId &&
        bgm &&
        bgm.getAttribute('src') &&
        bgm.paused &&
        bgm.readyState >= 2
      ) {
        bgm.play().catch(() => {});
      }
      const ensureOvPlay = (v: HTMLVideoElement | null, banner: any) => {
        if (!v || !banner?.enabled || banner?.keyEnabled === false) return;
        if (!v.getAttribute('src') || v.error) return;
        if (v.ended) {
          try {
            v.currentTime = 0;
          } catch {}
          v.play().catch(() => {});
        } else if (v.paused && v.readyState >= 2) {
          v.play().catch(() => {});
        }
      };
      ensureOvPlay(internalBottomOverlayVideoRef.current, ch.bottomOverlay);
      ensureOvPlay(internalTopOverlayVideoRef.current, ch.topOverlay);
      ensureOvPlay(internalLShapeVideoRef.current, ch.lShape);
    }, 1000);
    return () => clearInterval(t);
  }, [useStandaloneFallbackDecoders]);

  const handleOverlayVideoFallback = (v: HTMLVideoElement, item: any) => {
    if (!item) return;
    if (v.dataset.triedServerFb !== 'true') {
      v.dataset.triedServerFb = 'true';
      const nm = String(item.fileName || item.title || '').trim();
      const fb = item.serverUrl || (nm ? `/api/media/by-name/${encodeURIComponent(nm)}` : '');
      if (fb && !fb.startsWith('blob:') && !v.src.includes(fb)) {
        v.src = fb;
        v.load();
        v.play().catch(() => {});
        return;
      }
    }
    if (v.dataset.triedVlcStream !== 'true') {
      try {
        const parsed = new URL(v.src, window.location.origin);
        if (
          parsed.pathname.startsWith('/uploads/') ||
          parsed.pathname.startsWith('/api/media/by-name/') ||
          parsed.pathname.startsWith('/api/media/local-file')
        ) {
          v.dataset.triedVlcStream = 'true';
          v.src = buildTranscodePlayUrl(
            parsed.pathname + parsed.search,
            liveChannelRef.current.transmission?.engineSettings,
            false
          );
          v.load();
          v.play().catch(() => {});
          return;
        }
      } catch {}
    }
    const retries = Number(v.dataset.retryCount || '0');
    if (retries < 4) {
      v.dataset.retryCount = String(retries + 1);
      const retryUrl =
        item.serverUrl && !String(item.serverUrl).startsWith('blob:')
          ? String(item.serverUrl)
          : String(item.url || '');
      if (retryUrl && !retryUrl.startsWith('blob:')) {
        const delayMs = retries === 0 ? 900 : retries === 1 ? 1400 : 2000;
        const expectedKey = v.dataset.ovKey;
        setTimeout(() => {
          if (v.dataset.ovKey === expectedKey && (v.error || v.readyState === 0)) {
            v.src = `${retryUrl}${retryUrl.includes('?') ? '&' : '?'}_t=${Date.now()}`;
            v.load();
            v.play().catch(() => {});
          }
        }, delayMs);
      }
    }
  };

  const activeClipRawUrl = activeClip?.videoUrl || activeClip?.url || '';
  const activeClipNameOrTitle = activeClip?.fileName || activeClip?.title || '';
  const isSwfOrImgClip =
    Boolean(activeClipRawUrl) &&
    (isSwfFile(activeClipNameOrTitle || activeClipRawUrl) ||
      isImageUrl(activeClipRawUrl, activeClipNameOrTitle) ||
      (activeClip as any)?.mediaType === 'image');
  const isChannelActiveNow = liveChannel.status !== 'STOPPED';
  const activeHardwareDeck: 'ad' | 'prog' | 'live' | 'main' | 'none' =
    !useStandaloneFallbackDecoders || !isChannelActiveNow || isYouTubeLiveStageActive(liveChannel)
      ? 'none'
      : activeAd
      ? isSwfOrImgClip || activeAd.isTranscoding
        ? 'none'
        : 'ad'
      : activeProg
      ? isSwfOrImgClip || activeProgClip?.isTranscoding
        ? 'none'
        : 'prog'
      : liveChannel.newsCardPlayout?.active
      ? 'none'
      : liveChannel.liveInput?.active
      ? liveChannel.liveInput.sourceType === 'scene' || liveChannel.liveInput.sourceType === 'camera'
        ? 'none'
        : 'live'
      : activeMainClip && !isSwfOrImgClip && !activeMainClip.isTranscoding
      ? 'main'
      : 'none';

  const useHardwareVideoLayer = activeHardwareDeck !== 'none';
  const useHardwareVideoLayerRef = useRef<boolean>(useHardwareVideoLayer);
  useHardwareVideoLayerRef.current = useHardwareVideoLayer;

  const progViewportRect = useHardwareVideoLayer
    ? videoGenerator.calculateProgramViewportRect(liveChannel, isCleanPlayout)
    : { xPct: 0, yPct: 0, wPct: 100, hPct: 100 };

  const getDeckVideoStyle = (deck: 'ad' | 'prog' | 'live' | 'main'): React.CSSProperties => {
    if (activeHardwareDeck === deck) {
      return {
        position: 'absolute',
        left: `${progViewportRect.xPct}%`,
        top: `${progViewportRect.yPct}%`,
        width: `${progViewportRect.wPct}%`,
        height: `${progViewportRect.hPct}%`,
        objectFit: fitMode === 'fill' ? 'fill' : 'contain',
        opacity: 1,
        zIndex: 4,
        pointerEvents: 'none',
        backgroundColor: '#000000',
        transform: 'translateZ(0)',
        willChange: 'transform',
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
      zIndex: 0,
    };
  };

  // Adaptive GPU-Friendly Broadcast Canvas Render Loop:
  // When direct GPU hardware <video> is active, throttle transparent 1920x1080 CG overlay repaints
  // (30fps when tickers/banners animate, 4fps when only static logo/clock is on-air) so D3D11 hardware video never sticks!
  useEffect(() => {
    if (showRtcStage) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let running = true;
    let rafId = 0;
    let lastDrawTs = 0;

    const hasHighMotionCgOverlay = (ch: TVChannel, clean: boolean): boolean => {
      if (clean) return false;
      const g = ch.graphics;
      if (ch.newsCardPlayout?.active) return true;
      if (g?.tickerEnabled || g?.topTickerEnabled) return true;
      if (
        ch.newsBanner?.enabled ||
        ch.newsBanner?.outputEnabled ||
        ch.newsBanner?.channelBottomEnabled
      ) {
        return true;
      }
      if (ch.bottomOverlay?.enabled && (ch.bottomOverlay.playlist?.length || 0) > 0) return true;
      if (ch.topOverlay?.enabled && (ch.topOverlay.playlist?.length || 0) > 0) return true;
      if (ch.lShape?.enabled && (ch.lShape.playlist?.length || 0) > 0) return true;
      return false;
    };

    const renderLoop = (timestamp: number) => {
      if (!running) return;
      const ch = liveChannelRef.current;
      const clean = isCleanPlayoutRef.current;
      const hwActive = useHardwareVideoLayerRef.current;
      const isLowRes =
        resolveEffectivePerformanceMode(ch.transmission?.engineSettings?.performanceMode) ===
        'low_resource';
      // Locked 60 FPS VSync whenever scrolling tickers/banners are active on standard GPUs;
      // ~30 FPS (33ms) on Core i3/low_resource when high-motion overlays run;
      // 4 FPS (250ms) when only static logo/clock is on-air so GPU stays completely idle for 4K video decode.
      const minIntervalMs = hwActive
        ? hasHighMotionCgOverlay(ch, clean)
          ? isLowRes
            ? 33
            : 0
          : 250
        : isLowRes
          ? 33
          : 0;

      if (minIntervalMs === 0 || timestamp - lastDrawTs >= minIntervalMs) {
        lastDrawTs = timestamp;
        const activeVideo = getActiveOutputVideoElement();
        const refs = directRefs.current;
        const hasFreshRelayCam =
          relayedCamUpdatedAtRef.current > 0 &&
          Date.now() - relayedCamUpdatedAtRef.current < 4200 &&
          Boolean(relayedCamCanvasRef.current);
        const localCamEl = internalLiveVideoRef.current;
        const localCamHasRealFrames =
          hasLocalHardwareCamRef.current &&
          Boolean(localCamEl && localCamEl.readyState >= 2 && localCamEl.videoWidth > 0);
        const liveCamElToUse =
          refs.activeLiveCameraVideoElement ||
          (hasFreshRelayCam &&
          (!localCamHasRealFrames || relayedCamSourceTypeRef.current === 'scene')
            ? null
            : internalLiveVideoRef.current);
        videoGenerator.renderChannelFrame(
          canvas,
          ch,
          timestamp,
          activeVideo,
          refs.activeOverlayVideoElement || internalBottomOverlayVideoRef.current,
          refs.activeTopOverlayVideoElement || internalTopOverlayVideoRef.current,
          refs.activeLShapeVideoElement || internalLShapeVideoRef.current,
          {
            disableAllOverlays: clean,
            forceCleanFeed: clean,
            transparentVideoStage: hwActive,
            stateScope: 'ext-',
            isBroadcastOutput: true,
            newsCardVideoElement:
              refs.activeNewsCardVideoElement || internalNewsCardVideoRef.current,
            liveCameraVideoElement: liveCamElToUse,
            liveCameraCanvas: hasFreshRelayCam ? relayedCamCanvasRef.current : null,
          }
        );
      }
      rafId = requestAnimationFrame(renderLoop);
    };

    const cachePruneTimer = window.setInterval(() => {
      videoGenerator.disposeUnusedCaches();
    }, 60_000);

    rafId = requestAnimationFrame(renderLoop);
    return () => {
      running = false;
      window.clearInterval(cachePruneTimer);
      cancelAnimationFrame(rafId);
      [mainHlsRef, progHlsRef, adHlsRef, hlsRef, internalNewsCardHlsRef].forEach((refSlot) => {
        if (refSlot.current) {
          try {
            refSlot.current.destroy();
          } catch {}
          refSlot.current = null;
        }
      });
      disposePreloadVideoElement(preloadVideoRef.current);
    };
  }, [showRtcStage, hasDirectStudioVideo]);

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      onDoubleClick={() => {
        const el = containerRef.current;
        if (!document.fullscreenElement && el) {
          requestFullscreenOnDisplay(el, targetDisplayIndex).catch(() => {});
        } else if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      }}
      className="fixed inset-0 z-[200] w-screen h-screen bg-black flex items-center justify-center overflow-hidden select-none outline-none cursor-none"
    >
      {/* Compositor-visible host for background CG / custom_cg videos inside the opaque Display 2 stacking context */}
      <div
        ref={cgBgVideoHostRef}
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          width: 64,
          height: 36,
          opacity: 1,
          overflow: 'hidden',
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />
      {/* Compositor-Visible Background Video Decoders (behind opaque stage/canvas so Core i3 Intel HD GPU NEVER throttles frames) */}
      {useStandaloneFallbackDecoders && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: 320,
            height: 180,
            opacity: 1,
            overflow: 'hidden',
            pointerEvents: 'none',
            zIndex: 0,
          }}
        >
          <video
            ref={internalBottomOverlayVideoRef}
            style={{ position: 'absolute', top: 0, left: 0, width: 160, height: 90, objectFit: 'fill' }}
            playsInline
            autoPlay
            muted
            preload="auto"
            crossOrigin="anonymous"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              const pending = Number(v.dataset.pendingSeek || 0);
              if (pending > 0.1) {
                delete v.dataset.pendingSeek;
                try {
                  v.currentTime = Number.isFinite(v.duration)
                    ? Math.min(Math.max(0, v.duration - 0.2), pending)
                    : pending;
                } catch {}
              }
              if (liveChannelRef.current.bottomOverlay?.enabled && v.paused) {
                v.play().catch(() => {});
              }
            }}
            onCanPlay={(e) => {
              const v = e.currentTarget;
              if (liveChannelRef.current.bottomOverlay?.enabled && v.paused) {
                v.play().catch(() => {});
              }
            }}
            onEnded={(e) => {
              const v = e.currentTarget;
              if (liveChannelRef.current.bottomOverlay?.enabled) {
                try {
                  v.currentTime = 0;
                } catch {}
                v.play().catch(() => {});
              }
            }}
            onLoadedData={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth === 0 && v.dataset.triedVlcStream !== 'true') {
                handleOverlayVideoFallback(v, activeBottomBannerItem);
              }
            }}
            onError={(e) => handleOverlayVideoFallback(e.currentTarget, activeBottomBannerItem)}
          />
          <video
            ref={internalTopOverlayVideoRef}
            style={{ position: 'absolute', top: 0, left: 160, width: 160, height: 90, objectFit: 'fill' }}
            playsInline
            autoPlay
            muted
            preload="auto"
            crossOrigin="anonymous"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              const pending = Number(v.dataset.pendingSeek || 0);
              if (pending > 0.1) {
                delete v.dataset.pendingSeek;
                try {
                  v.currentTime = Number.isFinite(v.duration)
                    ? Math.min(Math.max(0, v.duration - 0.2), pending)
                    : pending;
                } catch {}
              }
              if (liveChannelRef.current.topOverlay?.enabled && v.paused) {
                v.play().catch(() => {});
              }
            }}
            onCanPlay={(e) => {
              const v = e.currentTarget;
              if (liveChannelRef.current.topOverlay?.enabled && v.paused) {
                v.play().catch(() => {});
              }
            }}
            onEnded={(e) => {
              const v = e.currentTarget;
              if (liveChannelRef.current.topOverlay?.enabled) {
                try {
                  v.currentTime = 0;
                } catch {}
                v.play().catch(() => {});
              }
            }}
            onLoadedData={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth === 0 && v.dataset.triedVlcStream !== 'true') {
                handleOverlayVideoFallback(v, activeTopBannerItem);
              }
            }}
            onError={(e) => handleOverlayVideoFallback(e.currentTarget, activeTopBannerItem)}
          />
          <video
            ref={internalLShapeVideoRef}
            style={{ position: 'absolute', top: 90, left: 0, width: 160, height: 90, objectFit: 'fill' }}
            playsInline
            autoPlay
            muted
            loop
            preload="auto"
            crossOrigin="anonymous"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              const pending = Number(v.dataset.pendingSeek || 0);
              if (pending > 0.1) {
                delete v.dataset.pendingSeek;
                try {
                  v.currentTime = Number.isFinite(v.duration)
                    ? Math.min(Math.max(0, v.duration - 0.2), pending)
                    : pending;
                } catch {}
              }
              if (liveChannelRef.current.lShape?.enabled && v.paused) {
                v.play().catch(() => {});
              }
            }}
            onCanPlay={(e) => {
              const v = e.currentTarget;
              if (liveChannelRef.current.lShape?.enabled && v.paused) {
                v.play().catch(() => {});
              }
            }}
            onEnded={(e) => {
              const v = e.currentTarget;
              if (liveChannelRef.current.lShape?.enabled) {
                try {
                  v.currentTime = 0;
                } catch {}
                v.play().catch(() => {});
              }
            }}
            onLoadedData={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth === 0 && v.dataset.triedVlcStream !== 'true') {
                handleOverlayVideoFallback(v, activeLShapeItem);
              }
            }}
            onError={(e) => handleOverlayVideoFallback(e.currentTarget, activeLShapeItem)}
          />
          <video
            ref={internalNewsCardVideoRef}
            style={{ position: 'absolute', top: 0, left: 0, width: 320, height: 180, objectFit: 'fill' }}
            playsInline
            autoPlay
            preload="auto"
            crossOrigin="anonymous"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (liveChannelRef.current.newsCardPlayout?.active && liveChannelRef.current.status === 'PLAYING' && v.paused) {
                v.play().catch(() => {
                  v.muted = true;
                  v.play().catch(() => {});
                });
              }
            }}
            onCanPlay={(e) => {
              const v = e.currentTarget;
              if (liveChannelRef.current.newsCardPlayout?.active && liveChannelRef.current.status === 'PLAYING' && v.paused) {
                v.play().catch(() => {
                  v.muted = true;
                  v.play().catch(() => {});
                });
              }
            }}
            onLoadedData={(e) => {
              const v = e.currentTarget;
              if (v.readyState >= 2 && (v.videoWidth === 0 || v.videoHeight === 0) && v.dataset.triedVlcStream !== 'true') {
                try {
                  const parsed = new URL(v.src, window.location.origin);
                  if (
                    parsed.pathname.startsWith('/uploads/') ||
                    parsed.pathname.startsWith('/api/media/by-name/') ||
                    parsed.pathname.startsWith('/api/media/local-file')
                  ) {
                    v.dataset.triedVlcStream = 'true';
                    v.src = buildTranscodePlayUrl(
                      parsed.pathname + parsed.search,
                      liveChannelRef.current.transmission?.engineSettings,
                      false
                    );
                    v.load();
                    v.play().catch(() => {
                      v.muted = true;
                      v.play().catch(() => {});
                    });
                    return;
                  }
                } catch {}
              }
              if (liveChannelRef.current.newsCardPlayout?.active && liveChannelRef.current.status === 'PLAYING' && v.paused) {
                v.play().catch(() => {
                  v.muted = true;
                  v.play().catch(() => {});
                });
              }
            }}
            onStalled={(e) => {
              const v = e.currentTarget;
              const chNow = liveChannelRef.current;
              if (!chNow.newsCardPlayout?.active || chNow.status !== 'PLAYING') return;
              if (v.readyState >= 2 && v.paused) {
                v.play().catch(() => {
                  v.muted = true;
                  v.play().catch(() => {});
                });
              }
            }}
            onError={(e) => {
              const v = e.currentTarget;
              const chNow = liveChannelRef.current;
              const activeCardNow = chNow.newsCardPlayout?.active
                ? getActiveNewsCard(chNow.newsCardPlayout).card
                : null;
              const activeMediaNow = resolveActiveNewsCardMedia(activeCardNow);

              const scheduleNewsVideoRetry = () => {
                const retryN = Number(v.dataset.retryCount || '0');
                const nmRetry = (activeMediaNow.fileName || activeCardNow?.videoFileName || '').trim();
                const retryBaseUrl =
                  (activeMediaNow.serverUrl && !String(activeMediaNow.serverUrl).startsWith('blob:')
                    ? String(activeMediaNow.serverUrl)
                    : '') ||
                  (nmRetry ? `/api/media/by-name/${encodeURIComponent(nmRetry)}` : '');
                if (retryN < 40 && retryBaseUrl) {
                  v.dataset.retryCount = String(retryN + 1);
                  const expectedKey = v.dataset.clipKey;
                  const delayMs = retryN < 12 ? 350 : Math.min(2000, 550 + (retryN - 12) * 150);
                  window.setTimeout(() => {
                    if (
                      expectedKey &&
                      v.dataset.clipKey === expectedKey &&
                      (v.error || v.readyState === 0 || v.videoWidth === 0)
                    ) {
                      delete v.dataset.triedServerFallback;
                      delete v.dataset.triedVlcStream;
                      v.src = `${retryBaseUrl}${retryBaseUrl.includes('?') ? '&' : '?'}_t=${Date.now()}`;
                      v.load();
                      v.play().catch(() => {
                        v.muted = true;
                        v.play().catch(() => {});
                      });
                    }
                  }, delayMs);
                }
              };

              if (v.dataset.triedServerFallback !== 'true' && activeCardNow) {
                v.dataset.triedServerFallback = 'true';
                const nm = activeMediaNow.fileName || activeCardNow.videoFileName || '';
                const fb =
                  (activeMediaNow.serverUrl && !String(activeMediaNow.serverUrl).startsWith('blob:')
                    ? String(activeMediaNow.serverUrl)
                    : '') ||
                  (nm ? `/api/media/by-name/${encodeURIComponent(nm)}` : '');
                if (fb && !fb.startsWith('blob:') && !v.src.includes(fb)) {
                  v.src = fb;
                  v.load();
                  v.play().catch(() => {
                    v.muted = true;
                    v.play().catch(() => {});
                  });
                  return;
                }
              }

              // Check whether the file is simply still uploading (HTTP 404) before spawning VLC/FFmpeg
              if (v.dataset.triedVlcStream !== 'true') {
                try {
                  const parsed = new URL(v.src, window.location.origin);
                  if (
                    parsed.pathname.startsWith('/uploads/') ||
                    parsed.pathname.startsWith('/api/media/by-name/') ||
                    parsed.pathname.startsWith('/api/media/local-file')
                  ) {
                    const expectedKey = v.dataset.clipKey;
                    fetch(parsed.pathname + parsed.search, { method: 'HEAD' })
                      .then((headRes) => {
                        if (expectedKey && v.dataset.clipKey !== expectedKey) return;
                        if (headRes.status === 404) {
                          scheduleNewsVideoRetry();
                          return;
                        }
                        v.dataset.triedVlcStream = 'true';
                        v.src = buildTranscodePlayUrl(
                          parsed.pathname + parsed.search,
                          liveChannelRef.current.transmission?.engineSettings,
                          false
                        );
                        v.load();
                        v.play().catch(() => {
                          v.muted = true;
                          v.play().catch(() => {});
                        });
                      })
                      .catch(() => {
                        scheduleNewsVideoRetry();
                      });
                    return;
                  }
                } catch {}
              }

              if (v.dataset.triedVault !== 'true' && (activeMediaNow.vaultId || activeMediaNow.fileName)) {
                v.dataset.triedVault = 'true';
                getMediaFromOfflineVault(activeMediaNow.vaultId, activeMediaNow.fileName).then((rec) => {
                  if (rec?.blobUrl) {
                    v.src = rec.blobUrl;
                    v.load();
                    v.play().catch(() => {
                      v.muted = true;
                      v.play().catch(() => {});
                    });
                  }
                });
              }
              scheduleNewsVideoRetry();
            }}
          />
          <audio
            ref={internalNewsCardBgmRef}
            loop
            preload="auto"
          />
        </div>
      )}

      {/* Primary Zero-Buffer Output Stage (WebRTC video warms up safely off-stage until real frames decode) */}
      {rtcActive && (
        <>
          <video
            ref={rtcVideoRef}
            playsInline
            autoPlay
            onLoadedData={(e) => {
              if (e.currentTarget.videoWidth > 0 && e.currentTarget.videoHeight > 0) {
                setRtcHasVideoFrame(true);
                syncRtcMediaPlayback();
              }
            }}
            onPlaying={(e) => {
              if (e.currentTarget.videoWidth > 0 && e.currentTarget.videoHeight > 0) {
                setRtcHasVideoFrame(true);
                syncRtcMediaPlayback();
              }
            }}
            onResize={(e) => {
              if (e.currentTarget.videoWidth > 0 && e.currentTarget.videoHeight > 0) {
                setRtcHasVideoFrame(true);
                syncRtcMediaPlayback();
              }
            }}
            style={
              showRtcStage
                ? {
                    width: fitMode === 'fill' ? '100vw' : '100%',
                    height: fitMode === 'fill' ? '100vh' : '100%',
                    maxWidth: '100vw',
                    maxHeight: '100vh',
                    objectFit: fitMode === 'fill' ? 'fill' : 'contain',
                  }
                : {
                    position: 'fixed',
                    left: 0,
                    top: 0,
                    width: 160,
                    height: 90,
                    opacity: 1,
                    pointerEvents: 'none',
                    zIndex: 0,
                  }
            }
            className={showRtcStage ? 'relative z-30 bg-black block' : 'pointer-events-none'}
          />
          {showRtcStage && rtcAudioBlocked && !isAudioMuted && !isDisplay2AudioDisabled(liveChannel) && (
            <button
              type="button"
              onClick={() => {
                hasAudioGestureRef.current = true;
                setRtcAudioBlocked(false);
                syncRtcMediaPlayback(false);
              }}
              className="fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-2xl border border-emerald-300/60 cursor-pointer"
            >
              🔊 Enable 2nd Display Audio
            </button>
          )}
        </>
      )}
      {!showRtcStage && (
        <div
          style={
            fitMode === 'fill'
              ? { width: '100vw', height: '100vh' }
              : { width: '100vw', height: '56.25vw', maxWidth: '177.7778vh', maxHeight: '100vh' }
          }
          className={`relative flex items-center justify-center overflow-hidden ${
            useHardwareVideoLayer ? 'bg-black' : 'bg-transparent'
          }`}
        >
          {rtcAudioBlocked && !isAudioMuted && !isDisplay2AudioDisabled(liveChannel) && (
            <button
              type="button"
              onClick={() => {
                hasAudioGestureRef.current = true;
                setRtcAudioBlocked(false);
                const v = getActiveOutputVideoElement();
                if (v) playWithAudioSync(v);
              }}
              className="fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-2xl border border-emerald-300/60 cursor-pointer"
            >
              🔊 Enable 2nd Display Audio
            </button>
          )}
          {/* GPU Hardware Direct-Video Decks (active deck fills stage; inactive decks stay ready offscreen) */}
          {useStandaloneFallbackDecoders && (
            <>
              <video
                ref={internalMainVideoRef}
                playsInline
                autoPlay
                preload="auto"
                disablePictureInPicture
                crossOrigin="anonymous"
                style={getDeckVideoStyle('main')}
                onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (pendingMainSyncTimeRef.current !== null && pendingMainSyncTimeRef.current > 2.0) {
                const t = Number.isFinite(v.duration)
                  ? Math.min(Math.max(0, v.duration - 0.25), pendingMainSyncTimeRef.current)
                  : pendingMainSyncTimeRef.current;
                try {
                  v.currentTime = t;
                } catch {}
                pendingMainSyncTimeRef.current = null;
              }
            }}
            onCanPlay={(e) => {
              const v = e.currentTarget;
              if (
                isVideoDeckAudioOnlyBlack({
                  readyState: v.readyState,
                  videoWidth: v.videoWidth,
                  videoHeight: v.videoHeight,
                  hasSrcObject: Boolean(v.srcObject),
                })
              ) {
                v.muted = true;
                v.dataset.audioOnlyBlack = 'true';
                return;
              }
              delete v.dataset.audioOnlyBlack;
              restoreDisplayDeckAudio(v);
              if (pendingMainSyncTimeRef.current !== null) {
                if (pendingMainSyncTimeRef.current > 2.0) {
                  const t = Number.isFinite(v.duration)
                    ? Math.min(Math.max(0, v.duration - 0.25), pendingMainSyncTimeRef.current)
                    : pendingMainSyncTimeRef.current;
                  try {
                    v.currentTime = t;
                  } catch {}
                }
                pendingMainSyncTimeRef.current = null;
              }
              if (
                v.paused &&
                liveChannel.status === 'PLAYING' &&
                !activeAd &&
                !activeProg &&
                !liveChannel.liveInput?.active &&
                !(liveChannel.newsCardPlayout?.active && !liveChannel.newsCardPlayout?.pausedAtMs)
              ) {
                playWithAudioSync(v);
              }
            }}
            onPlaying={(e) => {
              const v = e.currentTarget;
              if (
                isVideoDeckAudioOnlyBlack({
                  readyState: v.readyState,
                  videoWidth: v.videoWidth,
                  videoHeight: v.videoHeight,
                  hasSrcObject: Boolean(v.srcObject),
                })
              ) {
                v.muted = true;
                v.dataset.audioOnlyBlack = 'true';
                return;
              }
              delete v.dataset.audioOnlyBlack;
              restoreDisplayDeckAudio(v);
            }}
            onLoadedData={(e) => {
              const v = e.currentTarget;
              if (
                isVideoDeckAudioOnlyBlack({
                  readyState: v.readyState,
                  videoWidth: v.videoWidth,
                  videoHeight: v.videoHeight,
                  hasSrcObject: Boolean(v.srcObject),
                })
              ) {
                v.muted = true;
                v.dataset.audioOnlyBlack = 'true';
                try {
                  const parsed = new URL(v.src, window.location.origin);
                  if ((parsed.pathname.startsWith('/uploads/') || parsed.pathname.startsWith('/api/media/by-name/') || parsed.pathname.startsWith('/api/media/local-file')) && v.dataset.triedVlcStream !== 'true') {
                    v.dataset.triedVlcStream = 'true';
                    v.src = buildTranscodePlayUrl(
                      parsed.pathname + parsed.search,
                      liveChannelRef.current.transmission?.engineSettings,
                      false
                    );
                    v.load();
                    v.play().catch(() => {});
                    return;
                  }
                } catch {}
                v.pause();
              }
            }}
            onError={(e) => {
              const v = e.currentTarget;
              v.muted = true;
              if (v.dataset.triedVlcStream !== 'true' && v.dataset.triedServerFallback !== 'true' && activeMainClip) {
                v.dataset.triedServerFallback = 'true';
                const fb =
                  (activeMainClip as any).serverUrl ||
                  (activeMainClip.fileName || activeMainClip.title
                    ? `/api/media/by-name/${encodeURIComponent(activeMainClip.fileName || activeMainClip.title)}`
                    : '');
                if (fb && !fb.startsWith('blob:') && !v.src.includes(fb)) {
                  v.src = fb;
                  v.load();
                  v.play().catch(() => {});
                  return;
                }
              }
              try {
                const parsed = new URL(v.src, window.location.origin);
                if ((parsed.pathname.startsWith('/uploads/') || parsed.pathname.startsWith('/api/media/by-name/') || parsed.pathname.startsWith('/api/media/local-file')) && v.dataset.triedVlcStream !== 'true') {
                  v.dataset.triedVlcStream = 'true';
                  v.src = buildTranscodePlayUrl(
                    parsed.pathname + parsed.search,
                    liveChannelRef.current.transmission?.engineSettings,
                    false
                  );
                  v.load();
                  v.play().catch(() => {});
                  return;
                }
              } catch {}
              if (v.dataset.triedVlcStream !== 'true' && v.dataset.audioOnlyBlack !== 'true' && v.dataset.triedVault !== 'true' && activeMainClip) {
                v.dataset.triedVault = 'true';
                getMediaFromOfflineVault(activeMainClip.vaultId, activeMainClip.fileName).then((rec) => {
                  if (rec?.blobUrl) {
                    v.src = rec.blobUrl;
                    v.load();
                    v.play().catch(() => {});
                  }
                });
                return;
              }
              v.pause();
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              const chNow = liveChannelRef.current;
              const dur = Number.isFinite(v.duration) ? v.duration : 0;
              const remaining = dur > 0 ? dur - v.currentTime : Infinity;
              const preloadWindow = Math.max(4, chNow?.transmission?.engineSettings?.targetBufferSec ?? 12);
              if (
                chNow?.transmission?.engineSettings?.preloadNextVideo !== false &&
                remaining <= preloadWindow &&
                remaining > 0.2
              ) {
                warmPreloadVideoElement(preloadVideoRef.current, resolveNextPreloadClip(chNow));
              }
            }}
            onEnded={(e) => {
              handleNotifyClipEnded(e.currentTarget.dataset.clipKey);
            }}
          />
          <video
            ref={preloadVideoRef}
            muted
            playsInline
            preload="auto"
            style={{ display: 'none' }}
          />

          <video
            ref={internalProgVideoRef}
            playsInline
            autoPlay
            preload="auto"
            disablePictureInPicture
            crossOrigin="anonymous"
            style={getDeckVideoStyle('prog')}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (pendingProgSyncTimeRef.current !== null && pendingProgSyncTimeRef.current > 2.0) {
                const t = Number.isFinite(v.duration)
                  ? Math.min(Math.max(0, v.duration - 0.25), pendingProgSyncTimeRef.current)
                  : pendingProgSyncTimeRef.current;
                try {
                  v.currentTime = t;
                } catch {}
                pendingProgSyncTimeRef.current = null;
              }
            }}
            onCanPlay={(e) => {
              const v = e.currentTarget;
              if (
                isVideoDeckAudioOnlyBlack({
                  readyState: v.readyState,
                  videoWidth: v.videoWidth,
                  videoHeight: v.videoHeight,
                  hasSrcObject: Boolean(v.srcObject),
                })
              ) {
                v.muted = true;
                v.dataset.audioOnlyBlack = 'true';
                return;
              }
              delete v.dataset.audioOnlyBlack;
              restoreDisplayDeckAudio(v);
              if (pendingProgSyncTimeRef.current !== null) {
                if (pendingProgSyncTimeRef.current > 2.0) {
                  const t = Number.isFinite(v.duration)
                    ? Math.min(Math.max(0, v.duration - 0.25), pendingProgSyncTimeRef.current)
                    : pendingProgSyncTimeRef.current;
                  try {
                    v.currentTime = t;
                  } catch {}
                }
                pendingProgSyncTimeRef.current = null;
              }
              if (
                v.paused &&
                liveChannel.status === 'PLAYING' &&
                Boolean(liveChannel.activeProgramId) &&
                !activeAd &&
                !liveChannel.liveInput?.active &&
                !(liveChannel.newsCardPlayout?.active && !liveChannel.newsCardPlayout?.pausedAtMs)
              ) {
                playWithAudioSync(v);
              }
            }}
            onPlaying={(e) => {
              const v = e.currentTarget;
              if (
                isVideoDeckAudioOnlyBlack({
                  readyState: v.readyState,
                  videoWidth: v.videoWidth,
                  videoHeight: v.videoHeight,
                  hasSrcObject: Boolean(v.srcObject),
                })
              ) {
                v.muted = true;
                v.dataset.audioOnlyBlack = 'true';
                return;
              }
              delete v.dataset.audioOnlyBlack;
              restoreDisplayDeckAudio(v);
            }}
            onLoadedData={(e) => {
              const v = e.currentTarget;
              if (
                isVideoDeckAudioOnlyBlack({
                  readyState: v.readyState,
                  videoWidth: v.videoWidth,
                  videoHeight: v.videoHeight,
                  hasSrcObject: Boolean(v.srcObject),
                })
              ) {
                v.muted = true;
                v.dataset.audioOnlyBlack = 'true';
                try {
                  const parsed = new URL(v.src, window.location.origin);
                  if ((parsed.pathname.startsWith('/uploads/') || parsed.pathname.startsWith('/api/media/by-name/') || parsed.pathname.startsWith('/api/media/local-file')) && v.dataset.triedVlcStream !== 'true') {
                    v.dataset.triedVlcStream = 'true';
                    v.src = buildTranscodePlayUrl(
                      parsed.pathname + parsed.search,
                      liveChannelRef.current.transmission?.engineSettings,
                      false
                    );
                    v.load();
                    v.play().catch(() => {});
                    return;
                  }
                } catch {}
                v.pause();
              }
            }}
            onError={(e) => {
              const v = e.currentTarget;
              v.muted = true;
              if (v.dataset.triedVlcStream !== 'true' && v.dataset.triedServerFallback !== 'true' && activeProgClip) {
                v.dataset.triedServerFallback = 'true';
                const fb =
                  (activeProgClip as any).serverUrl ||
                  (activeProgClip.fileName || activeProgClip.title
                    ? `/api/media/by-name/${encodeURIComponent(activeProgClip.fileName || activeProgClip.title)}`
                    : '');
                if (fb && !fb.startsWith('blob:') && !v.src.includes(fb)) {
                  v.src = fb;
                  v.load();
                  v.play().catch(() => {});
                  return;
                }
              }
              try {
                const parsed = new URL(v.src, window.location.origin);
                if ((parsed.pathname.startsWith('/uploads/') || parsed.pathname.startsWith('/api/media/by-name/') || parsed.pathname.startsWith('/api/media/local-file')) && v.dataset.triedVlcStream !== 'true') {
                  v.dataset.triedVlcStream = 'true';
                  v.src = buildTranscodePlayUrl(
                    parsed.pathname + parsed.search,
                    liveChannelRef.current.transmission?.engineSettings,
                    false
                  );
                  v.load();
                  v.play().catch(() => {});
                  return;
                }
              } catch {}
              if (v.dataset.triedVlcStream !== 'true' && v.dataset.audioOnlyBlack !== 'true' && v.dataset.triedVault !== 'true' && activeProgClip) {
                v.dataset.triedVault = 'true';
                getMediaFromOfflineVault(activeProgClip.vaultId, activeProgClip.fileName).then((rec) => {
                  if (rec?.blobUrl) {
                    v.src = rec.blobUrl;
                    v.load();
                    v.play().catch(() => {});
                  }
                });
                return;
              }
              v.pause();
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              const chNow = liveChannelRef.current;
              const dur = Number.isFinite(v.duration) ? v.duration : 0;
              const remaining = dur > 0 ? dur - v.currentTime : Infinity;
              const preloadWindow = Math.max(4, chNow?.transmission?.engineSettings?.targetBufferSec ?? 12);
              if (
                chNow?.transmission?.engineSettings?.preloadNextVideo !== false &&
                remaining <= preloadWindow &&
                remaining > 0.2
              ) {
                warmPreloadVideoElement(preloadVideoRef.current, resolveNextPreloadClip(chNow));
              }
            }}
            onEnded={(e) => {
              handleNotifyClipEnded(e.currentTarget.dataset.clipKey);
            }}
          />

          <video
            ref={internalAdVideoRef}
            playsInline
            autoPlay
            preload="auto"
            disablePictureInPicture
            crossOrigin="anonymous"
            style={getDeckVideoStyle('ad')}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (pendingAdSyncTimeRef.current !== null && pendingAdSyncTimeRef.current > 2.0) {
                const t = Number.isFinite(v.duration)
                  ? Math.min(Math.max(0, v.duration - 0.25), pendingAdSyncTimeRef.current)
                  : pendingAdSyncTimeRef.current;
                try {
                  v.currentTime = t;
                } catch {}
                pendingAdSyncTimeRef.current = null;
              }
            }}
            onCanPlay={(e) => {
              const v = e.currentTarget;
              if (
                isVideoDeckAudioOnlyBlack({
                  readyState: v.readyState,
                  videoWidth: v.videoWidth,
                  videoHeight: v.videoHeight,
                  hasSrcObject: Boolean(v.srcObject),
                })
              ) {
                v.muted = true;
                v.dataset.audioOnlyBlack = 'true';
                return;
              }
              delete v.dataset.audioOnlyBlack;
              restoreDisplayDeckAudio(v);
              if (pendingAdSyncTimeRef.current !== null) {
                if (pendingAdSyncTimeRef.current > 2.0) {
                  const t = Number.isFinite(v.duration)
                    ? Math.min(Math.max(0, v.duration - 0.25), pendingAdSyncTimeRef.current)
                    : pendingAdSyncTimeRef.current;
                  try {
                    v.currentTime = t;
                  } catch {}
                }
                pendingAdSyncTimeRef.current = null;
              }
              if (
                v.paused &&
                liveChannel.status === 'PLAYING' &&
                Boolean(liveChannel.activeEveryNMinAd)
              ) {
                playWithAudioSync(v);
              }
            }}
            onPlaying={(e) => {
              const v = e.currentTarget;
              if (
                isVideoDeckAudioOnlyBlack({
                  readyState: v.readyState,
                  videoWidth: v.videoWidth,
                  videoHeight: v.videoHeight,
                  hasSrcObject: Boolean(v.srcObject),
                })
              ) {
                v.muted = true;
                v.dataset.audioOnlyBlack = 'true';
                return;
              }
              delete v.dataset.audioOnlyBlack;
              restoreDisplayDeckAudio(v);
            }}
            onLoadedData={(e) => {
              const v = e.currentTarget;
              if (
                isVideoDeckAudioOnlyBlack({
                  readyState: v.readyState,
                  videoWidth: v.videoWidth,
                  videoHeight: v.videoHeight,
                  hasSrcObject: Boolean(v.srcObject),
                })
              ) {
                v.muted = true;
                v.dataset.audioOnlyBlack = 'true';
                try {
                  const parsed = new URL(v.src, window.location.origin);
                  if ((parsed.pathname.startsWith('/uploads/') || parsed.pathname.startsWith('/api/media/by-name/') || parsed.pathname.startsWith('/api/media/local-file')) && v.dataset.triedVlcStream !== 'true') {
                    v.dataset.triedVlcStream = 'true';
                    v.src = buildTranscodePlayUrl(
                      parsed.pathname + parsed.search,
                      liveChannelRef.current.transmission?.engineSettings,
                      false
                    );
                    v.load();
                    v.play().catch(() => {});
                    return;
                  }
                } catch {}
                v.pause();
              }
            }}
            onError={(e) => {
              const v = e.currentTarget;
              v.muted = true;
              if (v.dataset.triedVlcStream !== 'true' && v.dataset.triedServerFallback !== 'true' && activeAd) {
                v.dataset.triedServerFallback = 'true';
                const fb =
                  (activeAd as any).serverUrl ||
                  (activeAd.fileName || activeAd.title
                    ? `/api/media/by-name/${encodeURIComponent(activeAd.fileName || activeAd.title)}`
                    : '');
                if (fb && !fb.startsWith('blob:') && !v.src.includes(fb)) {
                  v.src = fb;
                  v.load();
                  v.play().catch(() => {});
                  return;
                }
              }
              try {
                const parsed = new URL(v.src, window.location.origin);
                if ((parsed.pathname.startsWith('/uploads/') || parsed.pathname.startsWith('/api/media/by-name/') || parsed.pathname.startsWith('/api/media/local-file')) && v.dataset.triedVlcStream !== 'true') {
                  v.dataset.triedVlcStream = 'true';
                  v.src = buildTranscodePlayUrl(
                    parsed.pathname + parsed.search,
                    liveChannelRef.current.transmission?.engineSettings,
                    false
                  );
                  v.load();
                  v.play().catch(() => {});
                  return;
                }
              } catch {}
              if (v.dataset.triedVlcStream !== 'true' && v.dataset.audioOnlyBlack !== 'true' && v.dataset.triedVault !== 'true' && activeAd) {
                v.dataset.triedVault = 'true';
                getMediaFromOfflineVault(activeAd.vaultId, activeAd.fileName).then((rec) => {
                  if (rec?.blobUrl) {
                    v.src = rec.blobUrl;
                    v.load();
                    v.play().catch(() => {});
                  }
                });
                return;
              }
              v.pause();
            }}
            onEnded={(e) => {
              handleNotifyClipEnded(e.currentTarget.dataset.clipKey);
            }}
          />

          <video
            ref={internalLiveVideoRef}
            playsInline
            autoPlay
            preload="auto"
            disablePictureInPicture
            style={getDeckVideoStyle('live')}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              const ch = liveChannelRef.current;
              const activeCardNow = ch.newsCardPlayout?.active
                ? getActiveNewsCard(ch.newsCardPlayout).card
                : null;
              const isNewsCam = Boolean(
                activeCardNow &&
                  (resolveActiveNewsCardMedia(activeCardNow).kind === 'camera' ||
                    activeCardNow.cameraEnabled ||
                    activeCardNow.template === 'video_camera_split_black' ||
                    activeCardNow.template === 'camera_video_flash_black' ||
                    (activeCardNow.template === 'custom_cg' &&
                      activeCardNow.customCgTemplate?.layers?.some(
                        (l) => l.visible !== false && l.type === 'camera'
                      )))
              );
              restoreDisplayDeckAudio(v);
              if (
                v.paused &&
                ch.status === 'PLAYING' &&
                (Boolean(ch.liveInput?.active) || isNewsCam) &&
                !ch.activeEveryNMinAd &&
                !ch.activeProgramId
              ) {
                playWithAudioSync(v);
              }
            }}
            onCanPlay={(e) => {
              const v = e.currentTarget;
              const ch = liveChannelRef.current;
              const activeCardNow = ch.newsCardPlayout?.active
                ? getActiveNewsCard(ch.newsCardPlayout).card
                : null;
              const isNewsCam = Boolean(
                activeCardNow &&
                  (resolveActiveNewsCardMedia(activeCardNow).kind === 'camera' ||
                    activeCardNow.cameraEnabled ||
                    activeCardNow.template === 'video_camera_split_black' ||
                    activeCardNow.template === 'camera_video_flash_black' ||
                    (activeCardNow.template === 'custom_cg' &&
                      activeCardNow.customCgTemplate?.layers?.some(
                        (l) => l.visible !== false && l.type === 'camera'
                      )))
              );
              restoreDisplayDeckAudio(v);
              if (
                v.paused &&
                ch.status === 'PLAYING' &&
                (Boolean(ch.liveInput?.active) || isNewsCam) &&
                !ch.activeEveryNMinAd &&
                !ch.activeProgramId
              ) {
                playWithAudioSync(v);
              }
            }}
            onPlaying={(e) => {
              restoreDisplayDeckAudio(e.currentTarget);
            }}
            onError={(e) => {
              const v = e.currentTarget;
              const ch = liveChannelRef.current;
              const rawUrl = (ch.liveInput?.streamUrl || '').trim().replace(/^["']+|["']+$/g, '').trim();
              if (!rawUrl || !ch.liveInput?.active || ch.status !== 'PLAYING') return;
              const resolved = buildLiveStreamPlayUrl(rawUrl, ch.liveInput?.sourceType);
              if (resolved.isRtmpPull) {
                const retryN = Number(v.dataset.liveRetryCount || '0');
                if (retryN < 12) {
                  v.dataset.liveRetryCount = String(retryN + 1);
                  const expectedUrl = v.dataset.streamUrl;
                  window.setTimeout(() => {
                    if (v.dataset.streamUrl === expectedUrl && liveChannelRef.current.liveInput?.active) {
                      v.src = `${resolved.url}&_r=${Date.now()}`;
                      v.load();
                      playWithAudioSync(v);
                    }
                  }, Math.min(5000, 1200 + retryN * 600));
                }
                return;
              }
              const lower = rawUrl.toLowerCase();
              if (
                (lower.startsWith('http://') || lower.startsWith('https://')) &&
                v.dataset.triedProxyFallback !== 'true'
              ) {
                v.dataset.triedProxyFallback = 'true';
                v.src = `/api/live/m3u8-proxy?url=${encodeURIComponent(rawUrl)}`;
                v.load();
                playWithAudioSync(v);
              }
            }}
          />
            </>
          )}

          {shouldKeepYouTubeLayerMounted(liveChannel) && (
            <YouTubeBroadcastLayer
              channel={liveChannel}
              muted={
                isAudioMuted ||
                isDisplay2AudioDisabled(liveChannel) ||
                Boolean(liveChannel.liveInput?.muted)
              }
              volume={liveChannel.liveInput?.volume ?? 100}
              paused={
                liveChannel.status !== 'PLAYING' ||
                !isYouTubeLiveStageActive(liveChannel) ||
                Boolean(liveChannel.liveInput?.youtubePaused)
              }
              startSeconds={liveChannel.liveInput?.youtubeSavedTimeSec}
              visible={isYouTubeLiveStageActive(liveChannel)}
              isAuthoritative={false}
              fitMode={fitMode}
              audioUnlockTick={audioUnlockTick}
            />
          )}
          <canvas
            ref={canvasRef}
            width={1920}
            height={1080}
            style={{ transform: 'translateZ(0)', willChange: 'transform' }}
            className="relative z-10 w-full h-full block pointer-events-none bg-transparent"
          />
        </div>
      )}
    </div>
  );
};

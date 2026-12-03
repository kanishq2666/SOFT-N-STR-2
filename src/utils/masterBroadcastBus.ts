import { TVChannel } from '../types/playout';
import { videoGenerator } from '../services/videoGenerator';
import { resolveEffectivePerformanceMode } from './playoutPlaybackEngine';

export interface PlayoutDeckSnapshot {
  channel: TVChannel;
  activeVideoElement: HTMLVideoElement | null;
  mainVideoElement: HTMLVideoElement | null;
  programVideoElement: HTMLVideoElement | null;
  adVideoElement: HTMLVideoElement | null;
  liveVideoElement: HTMLVideoElement | null;
  overlayVideoElement: HTMLVideoElement | null;
  topOverlayVideoElement: HTMLVideoElement | null;
  lShapeVideoElement: HTMLVideoElement | null;
  newsCardVideoElement?: HTMLVideoElement | null;
  newsCardBgmElement?: HTMLAudioElement | null;
  cameraStream: MediaStream | null;
}

export interface BroadcastAudioMeterLevels {
  peakDb: number;
  rmsDb: number;
  levelPct: number;
  hasSignal: boolean;
  videoTrackLive: boolean;
  audioTrackLive: boolean;
}

const DISPLAY_RTC_CHANNEL = 'ashoka_playout_display_rtc';

class MasterBroadcastBus {
  private masterCanvas: HTMLCanvasElement | null = null;
  private snapshot: PlayoutDeckSnapshot | null = null;
  private lastAudioRoutingSig = '';
  private isHostRunning = false;
  private compositorTimerId: ReturnType<typeof setTimeout> | null = null;
  private lastRenderMs = 0;

  // Master Audio Mixer (WebAudio)
  private audioCtx: AudioContext | null = null;
  private audioDest: MediaStreamAudioDestinationNode | null = null;
  private programMixGain: GainNode | null = null;
  private deckMixGain: GainNode | null = null;
  private cameraGain: GainNode | null = null;
  private studioMonitorGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserBuf: Float32Array<ArrayBuffer> | null = null;

  private connectedTrackIds = new Set<string>();
  private elementSources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();

  // Combined Canvas + Audio stream cache
  private canvasStream: MediaStream | null = null;
  private combinedStream: MediaStream | null = null;

  // WebRTC Host peers keyed by viewerId (supports BOTH BroadcastChannel and cross-process /api/rtc/signal)
  private rtcChannel: BroadcastChannel | null = null;
  private hostHttpPollTimer: ReturnType<typeof setInterval> | null = null;
  private hostLastSignalId = 0;
  private hostHttpPollInFlight = false;
  private handledHostMsgIds = new Set<string>();
  private peers = new Map<string, RTCPeerConnection>();
  private pendingHostCandidates = new Map<string, RTCIceCandidateInit[]>();

  public updateSnapshot(next: PlayoutDeckSnapshot) {
    this.snapshot = next;
    if (!this.isHostRunning) return;
    const ch = next.channel;
    const camId = next.cameraStream ? next.cameraStream.id : '';
    const camAudioCount = next.cameraStream ? next.cameraStream.getAudioTracks().length : 0;
    const activeNewsCard =
      ch.newsCardPlayout?.active && Array.isArray(ch.newsCardPlayout.cards)
        ? ch.newsCardPlayout.cards.find((c) => c.id === ch.newsCardPlayout?.activeCardId) ||
          ch.newsCardPlayout.cards[ch.newsCardPlayout.currentIndex || 0]
        : null;
    const sig = [
      ch.status,
      ch.activeEveryNMinAd?.id || '',
      ch.activeProgramId || '',
      ch.liveInput?.active ? 1 : 0,
      ch.liveInput?.muted ? 1 : 0,
      ch.liveInput?.volume ?? 100,
      ch.newsCardPlayout?.active ? 1 : 0,
      activeNewsCard?.id || '',
      activeNewsCard?.template || '',
      activeNewsCard?.sourceType || '',
      activeNewsCard?.cameraEnabled ? 1 : 0,
      activeNewsCard?.cameraUseChromaScene ? 1 : 0,
      activeNewsCard?.videoMuted ? 1 : 0,
      activeNewsCard?.videoVolume ?? 100,
      ch.transmission?.audio?.muted ? 1 : 0,
      ch.transmission?.audio?.softwareAudioEnabled ? 1 : 0,
      ch.transmission?.audio?.display2AudioEnabled ? 1 : 0,
      ch.transmission?.audio?.audioOutputTarget || '',
      ch.transmission?.audio?.masterVolume ?? 0.9,
      camId,
      camAudioCount,
      this.peers.size,
      Boolean(next.activeVideoElement),
      Boolean(next.liveVideoElement),
      Boolean(next.newsCardVideoElement),
      Boolean(next.newsCardBgmElement),
    ].join('|');
    if (sig === this.lastAudioRoutingSig) return;
    this.lastAudioRoutingSig = sig;
    this.ensureAudioInputsTapped(next);
    this.syncMasterAudioGain(ch);
  }

  public isElementTapped(el: HTMLMediaElement | null | undefined): boolean {
    if (!el) return false;
    return this.elementSources.has(el);
  }

  private isLowResourceActive(): boolean {
    return (
      resolveEffectivePerformanceMode(
        this.snapshot?.channel?.transmission?.engineSettings?.performanceMode
      ) === 'low_resource'
    );
  }

  public getMasterCanvas(): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const lowRes = this.isLowResourceActive();
    const targetW = lowRes ? 854 : 1280;
    const targetH = lowRes ? 480 : 720;
    if (!this.masterCanvas) {
      const c = document.createElement('canvas');
      c.width = targetW;
      c.height = targetH;
      this.masterCanvas = c;
    } else if (this.masterCanvas.width !== targetW || this.masterCanvas.height !== targetH) {
      this.masterCanvas.width = targetW;
      this.masterCanvas.height = targetH;
    }
    return this.masterCanvas;
  }

  public ensureAudioBus(): MediaStreamAudioDestinationNode | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        const ctx = new AudioCtx({ sampleRate: 48000 });
        const dest = ctx.createMediaStreamDestination();
        const programMix = ctx.createGain();
        const deckMix = ctx.createGain();
        const camGain = ctx.createGain();
        const monitorGain = ctx.createGain();
        const analyser = ctx.createAnalyser();

        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.65;

        programMix.gain.value = 1;
        deckMix.gain.value = 1;
        camGain.gain.value = 1;
        monitorGain.gain.value = 1;

        // Route file/URL video decks -> program output AND control room speakers
        deckMix.connect(programMix);
        deckMix.connect(monitorGain);
        monitorGain.connect(ctx.destination);

        // Route live USB camera / HDMI capture audio -> BOTH programMix (2nd Display) AND studioMonitorGain (PGM speakers)
        // so Live Camera follows the exact same exclusive PGM AUD <-> 2ND AUD switch as Playlist!
        camGain.connect(programMix);
        camGain.connect(monitorGain);

        // Program master -> live VU analyser -> MediaStreamDestination (2nd Display)
        programMix.connect(analyser);
        analyser.connect(dest);

        // Inaudible -82dB carrier keeps MediaRecorder & WebRTC Opus clock locked across silent breaks
        const osc = ctx.createOscillator();
        const carrierGain = ctx.createGain();
        carrierGain.gain.value = 0.00008;
        osc.connect(carrierGain);
        carrierGain.connect(dest);
        osc.start();

        this.audioCtx = ctx;
        this.audioDest = dest;
        this.programMixGain = programMix;
        this.deckMixGain = deckMix;
        this.cameraGain = camGain;
        this.studioMonitorGain = monitorGain;
        this.analyser = analyser;
        this.analyserBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));

        ctx.onstatechange = () => {
          if (ctx.state === 'running' && this.snapshot) {
            if (Boolean(this.combinedStream) || this.peers.size > 0) {
              this.ensureAudioInputsTapped(this.snapshot, true);
            }
            this.syncMasterAudioGain(this.snapshot.channel);
          }
        };
      } catch {
        return null;
      }
    }

    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioDest;
  }

  /**
   * Returns ONLY the exact media element(s) currently ON AIR so background/paused decks
   * can NEVER bleed mismatched audio into the 2nd Display or Studio monitor mix.
   */
  private getSoleActiveAudioElements(snap: PlayoutDeckSnapshot): Set<HTMLMediaElement> {
    const allowed = new Set<HTMLMediaElement>();
    const ch = snap.channel;
    if (!ch || ch.status === 'STOPPED') return allowed;

    if (ch.activeEveryNMinAd) {
      if (snap.adVideoElement) allowed.add(snap.adVideoElement);
      return allowed;
    }
    if (ch.activeProgramId) {
      if (snap.programVideoElement) allowed.add(snap.programVideoElement);
      return allowed;
    }
    if (ch.newsCardPlayout?.active) {
      const activeCard = Array.isArray(ch.newsCardPlayout.cards)
        ? ch.newsCardPlayout.cards.find((c) => c.id === ch.newsCardPlayout?.activeCardId) ||
          ch.newsCardPlayout.cards[ch.newsCardPlayout.currentIndex || 0]
        : null;
      if (snap.newsCardVideoElement && !activeCard?.videoMuted) {
        allowed.add(snap.newsCardVideoElement);
      }
      if (snap.newsCardBgmElement) {
        allowed.add(snap.newsCardBgmElement);
      }
      const usesCardCam =
        activeCard?.sourceType === 'camera' ||
        Boolean(activeCard?.cameraEnabled) ||
        activeCard?.template === 'video_camera_split_black' ||
        activeCard?.template === 'camera_video_flash_black' ||
        (activeCard?.template === 'custom_cg' &&
          Boolean(activeCard?.customCgTemplate?.layers?.some((l) => l.visible !== false && l.type === 'camera')));
      if (
        snap.liveVideoElement &&
        ((ch.liveInput?.active && !ch.liveInput?.muted) || (usesCardCam && !activeCard?.videoMuted))
      ) {
        allowed.add(snap.liveVideoElement);
      }
      return allowed;
    }
    if (ch.liveInput?.active) {
      if (snap.liveVideoElement && !ch.liveInput?.muted) {
        allowed.add(snap.liveVideoElement);
      }
      return allowed;
    }
    if (snap.activeVideoElement) {
      allowed.add(snap.activeVideoElement);
    } else if (snap.mainVideoElement) {
      allowed.add(snap.mainVideoElement);
    }
    return allowed;
  }

  private enforceExclusiveDeckMuteState(snap: PlayoutDeckSnapshot, ch: TVChannel) {
    const isStopped = ch.status === 'STOPPED';
    const isChannelMuted = Boolean(ch.transmission?.audio?.muted);
    const softEnabled =
      typeof ch.transmission?.audio?.softwareAudioEnabled === 'boolean'
        ? ch.transmission.audio.softwareAudioEnabled
        : ch.transmission?.audio?.audioOutputTarget !== 'display2';
    const display2Enabled =
      typeof ch.transmission?.audio?.display2AudioEnabled === 'boolean'
        ? ch.transmission.audio.display2AudioEnabled
        : ch.transmission?.audio?.audioOutputTarget === 'display2';
    const masterVol = Math.max(0.1, Math.min(1, ch.transmission?.audio?.masterVolume ?? 0.9));
    const allowed = this.getSoleActiveAudioElements(snap);

    const allDecks: Array<HTMLMediaElement | null | undefined> = [
      snap.mainVideoElement,
      snap.programVideoElement,
      snap.adVideoElement,
      snap.liveVideoElement,
      snap.newsCardVideoElement,
      snap.newsCardBgmElement,
    ];

    for (const el of allDecks) {
      if (!el) continue;
      const isAllowed = !isStopped && !isChannelMuted && allowed.has(el);
      if (el.srcObject instanceof MediaStream) {
        // When WebAudio has tapped the MediaStream's audio tracks into cameraGain, mute the raw <video>
        // element so audio routes cleanly through cameraGain -> programMix / studioMonitorGain with zero echo!
        const hasTappedAudio = this.connectedTrackIds.size > 0;
        const shouldMuteStreamEl = hasTappedAudio ? true : !(isAllowed && softEnabled);
        if (el.muted !== shouldMuteStreamEl) {
          el.muted = shouldMuteStreamEl;
        }
        continue;
      }
      const isCaptured = this.elementSources.has(el);
      if (!isAllowed) {
        if (!el.muted) el.muted = true;
        continue;
      }
      const shouldBeMuted = isCaptured
        ? !(softEnabled || display2Enabled)
        : !softEnabled;
      if (el.muted !== shouldBeMuted) {
        el.muted = shouldBeMuted;
      }
      if (el !== snap.newsCardBgmElement && el.volume <= 0.01) {
        el.volume = masterVol;
      } else if (el !== snap.newsCardBgmElement) {
        el.volume = masterVol;
      }
    }
  }

  public unlockAudio() {
    this.ensureAudioBus();
    const applyUnlock = () => {
      if (!this.snapshot) return;
      const ch = this.snapshot.channel;
      if (Boolean(this.combinedStream) || this.peers.size > 0) {
        this.ensureAudioInputsTapped(this.snapshot, true);
      }
      this.enforceExclusiveDeckMuteState(this.snapshot, ch);
      this.syncMasterAudioGain(ch);
    };

    applyUnlock();

    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx
        .resume()
        .then(() => {
          applyUnlock();
        })
        .catch(() => {});
    }
  }

  /**
   * Synchronously prepares the WebAudio master bus for 2nd Display audio output inside a user click
   * (Display Output click or 2ND AUD toggle): taps all decks BEFORE Studio mute evaluates so full
   * PCM audio flows into WebRTC programMixGain while studioMonitorGain mutes local PGM speakers cleanly.
   */
  public prepareForDisplay2Audio(nextChannel?: TVChannel) {
    if (nextChannel && this.snapshot) {
      this.snapshot = { ...this.snapshot, channel: nextChannel };
    }
    this.ensureAudioBus();
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    if (this.snapshot) {
      this.ensureAudioInputsTapped(this.snapshot, true);
      const ch = nextChannel || this.snapshot.channel;
      this.enforceExclusiveDeckMuteState(this.snapshot, ch);
      this.syncMasterAudioGain(ch);
    }
  }

  private syncMasterAudioGain(ch: TVChannel) {
    if (!this.audioCtx || !this.programMixGain || !this.deckMixGain || !this.cameraGain || !this.studioMonitorGain) {
      return;
    }
    const isStopped = ch.status === 'STOPPED';
    const isChannelMuted = Boolean(ch.transmission?.audio?.muted);
    const softEnabled =
      typeof ch.transmission?.audio?.softwareAudioEnabled === 'boolean'
        ? ch.transmission.audio.softwareAudioEnabled
        : ch.transmission?.audio?.audioOutputTarget !== 'display2';
    const display2Enabled =
      typeof ch.transmission?.audio?.display2AudioEnabled === 'boolean'
        ? ch.transmission.audio.display2AudioEnabled
        : ch.transmission?.audio?.audioOutputTarget === 'display2';
    const isLiveActive = Boolean(ch.liveInput?.active) && !ch.activeEveryNMinAd && !ch.activeProgramId;
    const activeNewsCard =
      ch.newsCardPlayout?.active && Array.isArray(ch.newsCardPlayout.cards)
        ? ch.newsCardPlayout.cards.find((c) => c.id === ch.newsCardPlayout?.activeCardId) ||
          ch.newsCardPlayout.cards[ch.newsCardPlayout.currentIndex || 0]
        : null;
    const isNewsCardCameraActive =
      Boolean(ch.newsCardPlayout?.active) &&
      !ch.activeEveryNMinAd &&
      !ch.activeProgramId &&
      activeNewsCard?.sourceType === 'camera';
    const isCameraOnAir = isLiveActive || isNewsCardCameraActive;
    const isLiveMuted = isLiveActive && Boolean(ch.liveInput?.muted);
    const isNewsCamMuted = isNewsCardCameraActive && Boolean(activeNewsCard?.videoMuted);
    const masterVol = Math.max(0, Math.min(1, ch.transmission?.audio?.masterVolume ?? 0.9));
    const liveVol = isLiveActive
      ? Math.max(0, Math.min(1, (ch.liveInput?.volume ?? 100) / 100))
      : isNewsCardCameraActive
        ? Math.max(0, Math.min(1, (activeNewsCard?.videoVolume ?? 100) / 100))
        : 1;

    if ((display2Enabled || (isCameraOnAir && softEnabled)) && !isStopped && !isChannelMuted && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    // Enforce single-active-deck audio isolation so ONLY the on-air video's audio feeds 2nd Display
    if (this.snapshot) {
      this.enforceExclusiveDeckMuteState(this.snapshot, ch);
    }

    const now = this.audioCtx.currentTime;

    if (isStopped || isChannelMuted) {
      this.programMixGain.gain.setTargetAtTime(0, now, 0.015);
      this.studioMonitorGain.gain.setTargetAtTime(0, now, 0.015);
      this.cameraGain.gain.setTargetAtTime(0, now, 0.015);
      return;
    }

    // Exclusive audio routing: programMixGain feeds 2nd Display WebRTC; studioMonitorGain feeds local PGM speakers
    this.programMixGain.gain.setTargetAtTime(!isLiveMuted && display2Enabled ? 1 : 0, now, 0.015);
    this.deckMixGain.gain.setTargetAtTime(1, now, 0.015);
    this.studioMonitorGain.gain.setTargetAtTime(!isLiveMuted && softEnabled ? 1 : 0, now, 0.015);

    const targetCamGain = isCameraOnAir && !isLiveMuted && !isNewsCamMuted ? masterVol * liveVol : 0;
    this.cameraGain.gain.setTargetAtTime(targetCamGain, now, 0.015);
  }

  private tapMediaStreamAudio(stream: MediaStream | null | undefined) {
    if (!stream || !this.audioCtx || !this.cameraGain) return;
    const audioTracks = stream.getAudioTracks();
    for (const track of audioTracks) {
      if (track.readyState === 'ended') continue;
      if (this.connectedTrackIds.has(track.id)) continue;
      try {
        const singleAudioStream = new MediaStream([track]);
        const src = this.audioCtx.createMediaStreamSource(singleAudioStream);
        src.connect(this.cameraGain);
        this.connectedTrackIds.add(track.id);
        track.addEventListener(
          'ended',
          () => {
            this.connectedTrackIds.delete(track.id);
            try {
              src.disconnect();
            } catch {}
          },
          { once: true }
        );
      } catch {}
    }
  }

  private tapVideoElementAudio(el: HTMLMediaElement | null | undefined) {
    if (!el || !this.audioCtx || !this.deckMixGain) return;

    // Live camera / HDMI streams attached via srcObject are tapped directly via tapMediaStreamAudio
    if (el.srcObject instanceof MediaStream) {
      this.tapMediaStreamAudio(el.srcObject);
      return;
    }

    if (this.elementSources.has(el)) return;

    try {
      const src = this.audioCtx.createMediaElementSource(el);
      src.connect(this.deckMixGain);
      this.elementSources.set(el, src);
      // Immediately enforce strict single-active-deck mute isolation
      if (this.snapshot) {
        this.enforceExclusiveDeckMuteState(this.snapshot, this.snapshot.channel);
      }
    } catch {
      // Element may not yet support attachment or already bound elsewhere
    }
  }

  private ensureAudioInputsTapped(snap: PlayoutDeckSnapshot, forceTap = false) {
    const wantsDisplay2Audio =
      Boolean(snap.channel?.transmission?.audio?.display2AudioEnabled) ||
      snap.channel?.transmission?.audio?.audioOutputTarget === 'display2';
    const hasStreamConsumer =
      forceTap || wantsDisplay2Audio || Boolean(this.combinedStream) || this.peers.size > 0;
    if (!hasStreamConsumer) {
      return;
    }
    this.ensureAudioBus();
    if (!this.audioCtx) return;

    // Always tap decks immediately (createMediaElementSource works even while AudioContext is resuming)
    this.tapVideoElementAudio(snap.mainVideoElement);
    this.tapVideoElementAudio(snap.programVideoElement);
    this.tapVideoElementAudio(snap.adVideoElement);
    this.tapVideoElementAudio(snap.liveVideoElement);
    this.tapVideoElementAudio(snap.newsCardVideoElement);
    this.tapVideoElementAudio(snap.newsCardBgmElement);
    if (snap.cameraStream) {
      this.tapMediaStreamAudio(snap.cameraStream);
    }

    if (this.audioCtx.state !== 'running') {
      this.audioCtx
        .resume()
        .then(() => {
          if (this.snapshot) {
            this.syncMasterAudioGain(this.snapshot.channel);
          }
        })
        .catch(() => {});
    }
  }

  public getAudioMeterLevels(): BroadcastAudioMeterLevels {
    const videoTrackLive = Boolean(
      this.combinedStream?.getVideoTracks().some((t) => t.readyState === 'live')
    );
    const audioTrackLive = Boolean(
      this.combinedStream?.getAudioTracks().some((t) => t.readyState === 'live')
    );

    if (!this.analyser || !this.analyserBuf || !this.audioCtx || this.audioCtx.state !== 'running') {
      return {
        peakDb: -60,
        rmsDb: -60,
        levelPct: 0,
        hasSignal: false,
        videoTrackLive,
        audioTrackLive,
      };
    }

    this.analyser.getFloatTimeDomainData(this.analyserBuf);
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < this.analyserBuf.length; i++) {
      const v = Math.abs(this.analyserBuf[i]);
      if (v > peak) peak = v;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.analyserBuf.length);
    const peakDb = peak > 0.0001 ? Math.max(-60, Math.min(0, 20 * Math.log10(peak))) : -60;
    const rmsDb = rms > 0.0001 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
    const levelPct = Math.max(0, Math.min(100, Math.round(((rmsDb + 60) / 60) * 100)));

    return {
      peakDb: Math.round(peakDb),
      rmsDb: Math.round(rmsDb),
      levelPct,
      hasSignal: peak > 0.001,
      videoTrackLive,
      audioTrackLive,
    };
  }

  public getMasterBroadcastStream(fps = 30): MediaStream | null {
    const canvas = this.getMasterCanvas();
    if (!canvas || typeof canvas.captureStream !== 'function') return null;

    this.ensureAudioBus();
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    const hasLiveCanvasVideo =
      this.canvasStream &&
      this.canvasStream.getVideoTracks().some((t) => t.readyState === 'live');
    if (!hasLiveCanvasVideo) {
      this.canvasStream = canvas.captureStream(fps);
    }

    if (this.snapshot) {
      this.ensureAudioInputsTapped(this.snapshot, true);
      this.syncMasterAudioGain(this.snapshot.channel);
      // Paint a fresh composite frame immediately so MediaRecorder/WebRTC receives a keyframe right at t = 0
      this.renderCompositeTick(performance.now());
    }

    const videoTracks = this.canvasStream!.getVideoTracks();
    const audioTracks = this.audioDest?.stream.getAudioTracks() || [];
    for (const vt of videoTracks) {
      try {
        if ('contentHint' in vt) (vt as any).contentHint = 'motion';
      } catch {}
    }
    for (const at of audioTracks) {
      try {
        at.enabled = true;
        if ('contentHint' in at) (at as any).contentHint = 'music';
      } catch {}
    }
    const tracks = [...videoTracks, ...audioTracks];

    if (!this.combinedStream) {
      this.combinedStream = new MediaStream(tracks);
    } else {
      for (const existing of this.combinedStream.getTracks()) {
        if (existing.readyState === 'ended') {
          this.combinedStream.removeTrack(existing);
        }
      }
      const existingIds = new Set(this.combinedStream.getTracks().map((t) => t.id));
      for (const t of tracks) {
        if (!existingIds.has(t.id) && t.readyState === 'live') {
          this.combinedStream.addTrack(t);
        }
      }
    }

    this.ensureCompositorLoopRunning();
    return this.combinedStream;
  }

  private renderCompositeTick(timestamp: number) {
    const canvas = this.getMasterCanvas();
    const snap = this.snapshot;
    if (!canvas || !snap) return;

    const hasActiveVideoTrack = Boolean(
      this.canvasStream && this.canvasStream.getVideoTracks().some((t) => t.readyState === 'live')
    );
    if (!hasActiveVideoTrack && this.peers.size === 0) {
      return;
    }

    this.lastRenderMs = Date.now();
    try {
      videoGenerator.renderChannelFrame(
        canvas,
        snap.channel,
        timestamp,
        snap.activeVideoElement,
        snap.overlayVideoElement,
        snap.topOverlayVideoElement,
        snap.lShapeVideoElement,
        {
          isBroadcastOutput: true,
          newsCardVideoElement: snap.newsCardVideoElement || null,
          liveCameraVideoElement: snap.liveVideoElement || null,
        }
      );
    } catch {
      // Never allow a single transient canvas draw error to halt 24/7 WebRTC broadcast compositing
    }
  }

  private hasActiveCompositeConsumer(): boolean {
    return this.peers.size > 0;
  }

  private stopCompositorLoopAndCapture() {
    if (this.compositorTimerId) {
      clearTimeout(this.compositorTimerId);
      this.compositorTimerId = null;
    }
    if (this.canvasStream) {
      try {
        for (const t of this.canvasStream.getTracks()) {
          t.stop();
        }
      } catch {}
      this.canvasStream = null;
    }
    this.combinedStream = null;
  }

  private ensureCompositorLoopRunning() {
    if (!this.isHostRunning || !this.hasActiveCompositeConsumer()) return;
    if (this.compositorTimerId) return;

    // Self-paced compositor scheduler: 20fps on Core i3 / low_resource, 30fps on high-spec hosts
    const scheduleNext = () => {
      if (!this.isHostRunning || !this.hasActiveCompositeConsumer()) {
        this.compositorTimerId = null;
        return;
      }
      const startMs = performance.now();
      this.renderCompositeTick(startMs);
      const elapsed = performance.now() - startMs;
      const targetPeriod = this.isLowResourceActive() ? 50 : 33;
      const minYield = this.isLowResourceActive() ? 22 : 12;
      const delayMs = Math.max(minYield, Math.round(targetPeriod - elapsed));
      this.compositorTimerId = setTimeout(scheduleNext, delayMs);
    };
    this.compositorTimerId = setTimeout(scheduleNext, 16);
  }

  public startHost() {
    if (this.isHostRunning) return;
    this.isHostRunning = true;
    this.getMasterCanvas();
    this.ensureAudioBus();
    this.setupRtcHostSignaling();
  }

  public stopHost() {
    this.isHostRunning = false;
    if (this.compositorTimerId) {
      clearTimeout(this.compositorTimerId);
      this.compositorTimerId = null;
    }
    if (this.hostHttpPollTimer) {
      clearInterval(this.hostHttpPollTimer);
      this.hostHttpPollTimer = null;
    }
    this.closeAllPeers();
    if (this.rtcChannel) {
      try {
        this.rtcChannel.close();
      } catch {}
      this.rtcChannel = null;
    }
  }

  private closePeer(viewerId: string) {
    const pc = this.peers.get(viewerId);
    if (pc) {
      try {
        pc.close();
      } catch {}
      this.peers.delete(viewerId);
    }
    this.pendingHostCandidates.delete(viewerId);
    if (this.peers.size === 0) {
      this.stopCompositorLoopAndCapture();
    }
  }

  private closeAllPeers() {
    for (const viewerId of Array.from(this.peers.keys())) {
      this.closePeer(viewerId);
    }
  }

  private postHostSignal(viewerId: string, payload: Record<string, any>) {
    const envelope = {
      ...payload,
      viewerId,
      msgId: `h_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    };
    if (this.rtcChannel) {
      try {
        this.rtcChannel.postMessage(envelope);
      } catch {}
    }
    try {
      fetch('/api/rtc/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'viewer', viewerId, payload: envelope }),
      }).catch(() => {});
    } catch {}
  }

  private async handleIncomingHostSignal(msg: any) {
    if (!msg || typeof msg !== 'object') return;
    const msgId = typeof msg.msgId === 'string' ? msg.msgId : '';
    if (msgId) {
      if (this.handledHostMsgIds.has(msgId)) return;
      this.handledHostMsgIds.add(msgId);
      if (this.handledHostMsgIds.size > 250) {
        const first = this.handledHostMsgIds.values().next().value;
        if (first) this.handledHostMsgIds.delete(first);
      }
    }
    const viewerId = String(msg.viewerId || '');
    if (!viewerId) return;

    if (msg.type === 'RTC_REQUEST_OFFER') {
      await this.createOfferForViewer(viewerId);
    } else if (msg.type === 'RTC_ANSWER' && msg.sdp) {
      const pc = this.peers.get(viewerId);
      if (pc && pc.signalingState === 'have-local-offer') {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          const queued = this.pendingHostCandidates.get(viewerId) || [];
          this.pendingHostCandidates.delete(viewerId);
          for (const c of queued) {
            await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
        } catch {}
      }
    } else if (msg.type === 'RTC_VIEWER_ICE' && msg.candidate) {
      const pc = this.peers.get(viewerId);
      if (pc) {
        if (pc.remoteDescription) {
          pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
        } else {
          const arr = this.pendingHostCandidates.get(viewerId) || [];
          arr.push(msg.candidate);
          this.pendingHostCandidates.set(viewerId, arr);
        }
      }
    } else if (msg.type === 'RTC_VIEWER_CLOSE') {
      this.closePeer(viewerId);
    }
  }

  private setupRtcHostSignaling() {
    if (typeof window === 'undefined') return;
    if (this.rtcChannel) {
      try {
        this.rtcChannel.close();
      } catch {}
      this.rtcChannel = null;
    }
    if (this.hostHttpPollTimer) {
      clearInterval(this.hostHttpPollTimer);
      this.hostHttpPollTimer = null;
    }

    if ('BroadcastChannel' in window) {
      const bc = new BroadcastChannel(DISPLAY_RTC_CHANNEL);
      this.rtcChannel = bc;
      bc.onmessage = (event) => {
        this.handleIncomingHostSignal(event.data);
      };
      try {
        bc.postMessage({ type: 'RTC_HOST_READY' });
      } catch {}
    }

    // Cross-process HTTP signaling poll so isolated WebView2 Display 2 profiles connect via WebRTC cleanly without 24/7 idle spam
    let pollTick = 0;
    const pollHostSignals = async () => {
      if (!this.isHostRunning || this.hostHttpPollInFlight) return;
      pollTick++;
      // Sweep any stale disconnected/failed peers so compositor never burns CPU for a closed window
      for (const [vid, peer] of Array.from(this.peers.entries())) {
        if (
          peer.connectionState === 'failed' ||
          peer.connectionState === 'closed' ||
          peer.iceConnectionState === 'failed' ||
          peer.iceConnectionState === 'closed'
        ) {
          this.closePeer(vid);
        }
      }
      // When idle with no active peers, poll every 2nd tick (~500ms) to cut localhost churn over 24/7 operation
      if (this.peers.size === 0 && pollTick % 2 !== 0) return;
      this.hostHttpPollInFlight = true;
      try {
        const res = await fetch(`/api/rtc/signal?role=host&after=${this.hostLastSignalId}`, {
          cache: 'no-store',
        });
        if (res.ok) {
          const data = await res.json();
          if (typeof data?.lastId === 'number' && data.lastId > this.hostLastSignalId) {
            this.hostLastSignalId = data.lastId;
          }
          if (Array.isArray(data?.messages)) {
            for (const env of data.messages) {
              if (env && env.payload) {
                await this.handleIncomingHostSignal(env.payload);
              }
            }
          }
        }
      } catch {} finally {
        this.hostHttpPollInFlight = false;
      }
    };

    this.hostHttpPollTimer = setInterval(pollHostSignals, 250);
  }

  private async createOfferForViewer(viewerId: string) {
    if (typeof RTCPeerConnection === 'undefined') return;
    this.closePeer(viewerId);

    const lowRes = this.isLowResourceActive();
    const targetFps = lowRes ? 20 : 30;
    const stream = this.getMasterBroadcastStream(targetFps);
    if (!stream) return;
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
    if (this.snapshot) {
      this.ensureAudioInputsTapped(this.snapshot, true);
      this.syncMasterAudioGain(this.snapshot.channel);
    }

    try {
      const pc = new RTCPeerConnection({ iceServers: [] });
      this.peers.set(viewerId, pc);
      this.ensureCompositorLoopRunning();

      for (const track of stream.getTracks()) {
        if (track.kind === 'audio') {
          track.enabled = true;
        }
        const sender = pc.addTrack(track, stream);
        if (track.kind === 'video' && sender && typeof sender.getParameters === 'function') {
          try {
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) {
              params.encodings = [{}];
            }
            // Adaptive WebRTC encoding: 1.2 Mbps @ 480p20 for Core i3, 4.5 Mbps @ 720p30 for high-spec systems
            params.encodings[0].maxBitrate = lowRes ? 1_200_000 : 4_500_000;
            params.encodings[0].maxFramerate = targetFps;
            (params as any).degradationPreference = 'maintain-framerate';
            sender.setParameters(params).catch(() => {});
          } catch {}
        }
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          this.postHostSignal(viewerId, {
            type: 'RTC_HOST_ICE',
            candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate,
          });
        }
      };

      let disconnectGraceTimer: ReturnType<typeof setTimeout> | null = null;
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          if (disconnectGraceTimer) {
            clearTimeout(disconnectGraceTimer);
            disconnectGraceTimer = null;
          }
        } else if (pc.connectionState === 'disconnected') {
          if (!disconnectGraceTimer) {
            disconnectGraceTimer = setTimeout(() => {
              disconnectGraceTimer = null;
              if (this.peers.get(viewerId) === pc && pc.connectionState !== 'connected') {
                this.closePeer(viewerId);
              }
            }, 8000);
          }
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          if (disconnectGraceTimer) {
            clearTimeout(disconnectGraceTimer);
            disconnectGraceTimer = null;
          }
          this.closePeer(viewerId);
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.postHostSignal(viewerId, {
        type: 'RTC_OFFER',
        sdp: pc.localDescription?.toJSON ? pc.localDescription.toJSON() : pc.localDescription,
      });
    } catch {
      this.closePeer(viewerId);
    }
  }
}

export const masterBroadcastBus = new MasterBroadcastBus();

/**
 * Connects a 2nd Display window to Window 1's Master Broadcast Bus over zero-buffer local WebRTC.
 * Supports BOTH same-profile BroadcastChannel AND isolated-process HTTP loopback signaling (/api/rtc/signal).
 */
export function connectDisplayStreamReceiver(
  onStream: (stream: MediaStream) => void,
  onDisconnected?: () => void
): () => void {
  if (typeof window === 'undefined' || typeof RTCPeerConnection === 'undefined') {
    return () => {};
  }

  const viewerId = `disp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel(DISPLAY_RTC_CHANNEL) : null;
  let pc: RTCPeerConnection | null = null;
  let pendingCandidates: RTCIceCandidateInit[] = [];
  let closed = false;
  let handshakeTimer: ReturnType<typeof setInterval> | null = null;
  let signalPollTimer: ReturnType<typeof setInterval> | null = null;
  let signalPollInFlight = false;
  let lastSignalId = 0;
  let connected = false;
  const handledViewerMsgIds = new Set<string>();

  const postViewerSignal = (payload: Record<string, any>) => {
    const envelope = {
      ...payload,
      viewerId,
      msgId: `v_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    };
    if (bc) {
      try {
        bc.postMessage(envelope);
      } catch {}
    }
    try {
      fetch('/api/rtc/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'host', viewerId, payload: envelope }),
      }).catch(() => {});
    } catch {}
  };

  const cleanupPc = () => {
    if (pc) {
      try {
        pc.close();
      } catch {}
      pc = null;
    }
    pendingCandidates = [];
  };

  const requestOffer = () => {
    if (closed) return;
    postViewerSignal({ type: 'RTC_REQUEST_OFFER' });
  };

  const handleViewerMessage = async (msg: any) => {
    if (closed || !msg || typeof msg !== 'object') return;
    const msgId = typeof msg.msgId === 'string' ? msg.msgId : '';
    if (msgId) {
      if (handledViewerMsgIds.has(msgId)) return;
      handledViewerMsgIds.add(msgId);
      if (handledViewerMsgIds.size > 250) {
        const first = handledViewerMsgIds.values().next().value;
        if (first) handledViewerMsgIds.delete(first);
      }
    }

    if (msg.type === 'RTC_HOST_READY') {
      if (!connected) requestOffer();
      return;
    }

    if (msg.viewerId !== viewerId) return;

    if (msg.type === 'RTC_OFFER' && msg.sdp) {
      cleanupPc();
      try {
        const nextPc = new RTCPeerConnection({ iceServers: [] });
        pc = nextPc;
        let nativeSyncedStream: MediaStream | null = null;
        const fallbackTracks: MediaStreamTrack[] = [];
        let emitTimer: ReturnType<typeof setTimeout> | null = null;
        let emittedStream: MediaStream | null = null;

        const emitMergedStream = () => {
          if (closed) return;
          if (emitTimer) {
            clearTimeout(emitTimer);
            emitTimer = null;
          }
          const targetStream =
            nativeSyncedStream ||
            new MediaStream(fallbackTracks.filter((t) => t.readyState !== 'ended'));
          connected = true;
          if (emittedStream !== targetStream) {
            emittedStream = targetStream;
            onStream(targetStream);
          } else {
            onStream(targetStream);
          }
        };

        nextPc.ontrack = (e) => {
          try {
            if (e.receiver && 'playoutDelayHint' in e.receiver) {
              (e.receiver as any).playoutDelayHint = 0.08;
            }
          } catch {}

          const incomingStream = e.streams && e.streams[0];
          if (incomingStream) {
            nativeSyncedStream = incomingStream;
          }
          if (e.track && !fallbackTracks.some((x) => x.id === e.track.id)) {
            fallbackTracks.push(e.track);
          }

          const tracksNow = nativeSyncedStream
            ? nativeSyncedStream.getTracks()
            : fallbackTracks;
          const hasVideo = tracksNow.some((t) => t.kind === 'video' && t.readyState !== 'ended');
          const hasAudio = tracksNow.some((t) => t.kind === 'audio' && t.readyState !== 'ended');

          if (hasVideo && hasAudio) {
            emitMergedStream();
          } else if (!emitTimer) {
            emitTimer = setTimeout(emitMergedStream, 220);
          }
        };

        nextPc.onicecandidate = (e) => {
          if (e.candidate && !closed) {
            postViewerSignal({
              type: 'RTC_VIEWER_ICE',
              candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate,
            });
          }
        };

        nextPc.onconnectionstatechange = () => {
          if (
            nextPc.connectionState === 'disconnected' ||
            nextPc.connectionState === 'failed' ||
            nextPc.connectionState === 'closed'
          ) {
            connected = false;
            if (onDisconnected) onDisconnected();
          }
        };

        await nextPc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        for (const c of pendingCandidates) {
          await nextPc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        pendingCandidates = [];

        const answer = await nextPc.createAnswer();
        await nextPc.setLocalDescription(answer);
        postViewerSignal({
          type: 'RTC_ANSWER',
          sdp: nextPc.localDescription?.toJSON
            ? nextPc.localDescription.toJSON()
            : nextPc.localDescription,
        });
      } catch {
        cleanupPc();
      }
    } else if (msg.type === 'RTC_HOST_ICE' && msg.candidate) {
      if (pc && pc.remoteDescription) {
        pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
      } else {
        pendingCandidates.push(msg.candidate);
      }
    }
  };

  if (bc) {
    bc.onmessage = (event) => {
      handleViewerMessage(event.data);
    };
  }

  const pollViewerSignals = async () => {
    if (closed || signalPollInFlight) return;
    if (connected && pc && pc.iceConnectionState === 'connected') return;
    signalPollInFlight = true;
    try {
      const res = await fetch(
        `/api/rtc/signal?role=viewer&viewerId=${encodeURIComponent(viewerId)}&after=${lastSignalId}`,
        { cache: 'no-store' }
      );
      if (res.ok && !closed) {
        const data = await res.json();
        if (typeof data?.lastId === 'number' && data.lastId > lastSignalId) {
          lastSignalId = data.lastId;
        }
        if (Array.isArray(data?.messages)) {
          for (const env of data.messages) {
            if (env && env.payload) {
              await handleViewerMessage(env.payload);
            }
          }
        }
      }
    } catch {} finally {
      signalPollInFlight = false;
    }
  };

  requestOffer();
  pollViewerSignals();
  signalPollTimer = setInterval(pollViewerSignals, 140);
  handshakeTimer = setInterval(() => {
    if (!connected && !closed) {
      requestOffer();
    }
  }, 1500);

  return () => {
    closed = true;
    if (handshakeTimer) clearInterval(handshakeTimer);
    if (signalPollTimer) clearInterval(signalPollTimer);
    postViewerSignal({ type: 'RTC_VIEWER_CLOSE' });
    cleanupPc();
    if (bc) {
      try {
        bc.close();
      } catch {}
    }
  };
}

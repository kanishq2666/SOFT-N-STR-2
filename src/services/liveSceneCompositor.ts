import type { LiveSceneConfig, LiveSceneLayer } from '../types/playout';
import { aiChromaEngine, rgbToHex } from './aiChromaEngine';
import { createLiveBroadcastCaptureStream } from '../utils/liveCaptureFallbackStream';
import { attachBackgroundVideoElement, detachBackgroundVideoElement } from '../utils/hiddenVideoHost';

interface LayerRuntime {
  layerId: string;
  type: LiveSceneLayer['type'];
  videoEl?: HTMLVideoElement;
  imgEl?: HTMLImageElement;
  slideImgs?: HTMLImageElement[];
  mediaStream?: MediaStream | null;
  activeDeviceId?: string;
  activeMediaUrl?: string;
  playlistSig?: string;
  playlistIndex: number;
  failedVideoUrls?: Set<string>;
  slideshowStartMs: number;
  browserCaptureStream?: MediaStream | null;
}

/**
 * Runtime OBS-Style Multi-Layer Scene Compositor for Live Input.
 * Maintains completely isolated LIVE runtimes (updated ONLY on Save & Telecast Live)
 * vs PREVIEW runtimes (for draft editing inside LiveCgSceneStudioModal without leaking onto air).
 */
class LiveSceneCompositor {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private outputStream: MediaStream | null = null;
  private runtimes = new Map<string, LayerRuntime>();
  private previewRuntimes = new Map<string, LayerRuntime>();
  private activeConfig: LiveSceneConfig | null = null;
  private previewConfig: LiveSceneConfig | null = null;
  private rafId: number | null = null;
  private bgTimerId: number | null = null;
  private lastDrawMs = 0;

  private audioCtx: AudioContext | null = null;
  private audioDest: MediaStreamAudioDestinationNode | null = null;
  private connectedAudioTrackIds = new Set<string>();
  private connectedElementAudio = new WeakSet<HTMLMediaElement>();
  private externalCameraStream: MediaStream | null = null;
  private externalCameraDeviceId: string = '';

  public provideExternalCameraStream(stream: MediaStream | null, deviceId?: string) {
    this.externalCameraStream = stream;
    this.externalCameraDeviceId = deviceId || '';
  }

  private ensureCanvas(): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null;
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = 1920;
      this.canvas.height = 1080;
      this.ctx = this.canvas.getContext('2d', { alpha: false });
    }
    return this.ctx;
  }

  public hasActiveLiveConfig(): boolean {
    return Boolean(this.activeConfig && Array.isArray(this.activeConfig.layers));
  }

  public getLiveCanvas(): HTMLCanvasElement | null {
    this.ensureCanvas();
    return this.canvas;
  }

  private ensureAudioMix() {
    if (typeof window === 'undefined') return;
    if (!this.audioCtx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      this.audioCtx = new AudioCtor();
      this.audioDest = this.audioCtx.createMediaStreamDestination();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
  }

  private tapStreamAudio(stream: MediaStream | null | undefined) {
    if (!stream) return;
    this.ensureAudioMix();
    if (!this.audioCtx || !this.audioDest) return;
    for (const t of stream.getAudioTracks()) {
      if (t.readyState === 'ended' || this.connectedAudioTrackIds.has(t.id)) continue;
      try {
        const src = this.audioCtx.createMediaStreamSource(new MediaStream([t]));
        src.connect(this.audioDest);
        this.connectedAudioTrackIds.add(t.id);
        t.addEventListener(
          'ended',
          () => {
            this.connectedAudioTrackIds.delete(t.id);
            try {
              src.disconnect();
            } catch {}
          },
          { once: true }
        );
      } catch {}
    }
  }

  private tapVideoAudio(el: HTMLVideoElement | undefined) {
    if (!el || this.connectedElementAudio.has(el)) return;
    this.ensureAudioMix();
    if (!this.audioCtx || !this.audioDest) return;
    try {
      const src = this.audioCtx.createMediaElementSource(el);
      src.connect(this.audioDest);
      this.connectedElementAudio.add(el);
    } catch {}
  }

  public getStream(): MediaStream | null {
    const ctx = this.ensureCanvas();
    if (!ctx || !this.canvas || typeof this.canvas.captureStream !== 'function') return null;

    if (!this.outputStream) {
      this.ensureAudioMix();
      const canvasStream = this.canvas.captureStream(30);
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
      if (this.audioDest) {
        tracks.push(...this.audioDest.stream.getAudioTracks());
      }
      this.outputStream = new MediaStream(tracks);
    }
    return this.outputStream;
  }

  /**
   * Updates the LIVE ON-AIR composited scene (called ONLY when Save & Telecast Live is clicked or persisted state loads).
   */
  public setConfig(config: LiveSceneConfig | null) {
    this.activeConfig = config;
    if (!config || !Array.isArray(config.layers)) {
      this.stopLoops();
      return;
    }

    const activeIds = new Set(config.layers.map((l) => l.id));
    for (const [id, rt] of Array.from(this.runtimes.entries())) {
      if (!activeIds.has(id)) {
        this.disposeRuntime(rt);
        this.runtimes.delete(id);
      }
    }

    for (const layer of config.layers) {
      // Transfer any user-captured screen/browser/call/camera stream from draft preview onto live runtime
      const prevRt = this.previewRuntimes.get(layer.id);
      const prevStream = prevRt?.browserCaptureStream || prevRt?.mediaStream || null;
      const canTransferCamera =
        prevRt?.type === 'camera' &&
        layer.type === 'camera' &&
        (prevRt.activeDeviceId || '') === (layer.deviceId || '');
      if (
        prevRt &&
        prevStream &&
        prevStream.getTracks().some((t) => t.readyState === 'live') &&
        (prevRt.browserCaptureStream || prevRt.type === 'call' || canTransferCamera)
      ) {
        let liveRt = this.runtimes.get(layer.id);
        if (!liveRt || liveRt.type !== layer.type) {
          if (liveRt) this.disposeRuntime(liveRt, true);
          liveRt = {
            layerId: layer.id,
            type: layer.type,
            playlistIndex: 0,
            slideshowStartMs: Date.now(),
          };
          this.runtimes.set(layer.id, liveRt);
        }
        if (layer.type === 'camera') {
          liveRt.activeDeviceId = layer.deviceId || '';
        }
        if (layer.type === 'browser') {
          liveRt.browserCaptureStream = prevStream;
        } else {
          liveRt.mediaStream = prevStream;
        }
        if (!liveRt.videoEl) {
          liveRt.videoEl = document.createElement('video');
          liveRt.videoEl.playsInline = true;
          liveRt.videoEl.muted = true;
          liveRt.videoEl.autoplay = true;
          attachBackgroundVideoElement(liveRt.videoEl);
        }
        if (liveRt.videoEl.srcObject !== prevStream) {
          liveRt.videoEl.srcObject = prevStream;
          liveRt.videoEl.play().catch(() => {});
        }
        this.tapStreamAudio(prevStream);
      }
      aiChromaEngine.copyPlate(`preview:${layer.id}`, layer.id);

      this.syncLayerRuntime(layer, false);
    }

    this.startLoops();
    // Paint immediately so 2nd Display & PGM OUT reflect the saved scene on the very first frame
    this.renderComposite();
  }

  /**
   * Updates ONLY the modal draft preview runtimes. Never touches live on-air `activeConfig` or `runtimes`.
   */
  public setPreviewConfig(config: LiveSceneConfig | null) {
    this.previewConfig = config;
    if (!config || !Array.isArray(config.layers)) {
      this.clearPreviewRuntimes();
      return;
    }

    const activeIds = new Set(config.layers.map((l) => l.id));
    for (const [id, rt] of Array.from(this.previewRuntimes.entries())) {
      if (!activeIds.has(id)) {
        this.disposeRuntime(rt, true);
        this.previewRuntimes.delete(id);
      }
    }

    for (const layer of config.layers) {
      this.syncLayerRuntime(layer, true);
    }
  }

  public clearPreviewRuntimes() {
    this.previewConfig = null;
    for (const rt of this.previewRuntimes.values()) {
      this.disposeRuntime(rt, true);
    }
    this.previewRuntimes.clear();
  }

  public startLoops() {
    this.ensureCanvas();
    if (this.rafId === null && typeof requestAnimationFrame !== 'undefined') {
      const step = () => {
        this.renderComposite();
        this.rafId = requestAnimationFrame(step);
      };
      this.rafId = requestAnimationFrame(step);
    }
    if (this.bgTimerId === null && typeof window !== 'undefined') {
      this.bgTimerId = window.setInterval(() => {
        if (Date.now() - this.lastDrawMs > 45) {
          this.renderComposite();
        }
      }, 33);
    }
  }

  public stopAll() {
    this.activeConfig = null;
    this.stopLoops();
    for (const rt of this.runtimes.values()) {
      this.disposeRuntime(rt);
    }
    this.runtimes.clear();
  }

  private stopLoops() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.bgTimerId !== null) {
      clearInterval(this.bgTimerId);
      this.bgTimerId = null;
    }
  }

  private isStreamReferencedElsewhere(stream: MediaStream, exceptRt: LayerRuntime): boolean {
    if (this.externalCameraStream === stream) {
      return true;
    }
    for (const rt of this.runtimes.values()) {
      if (rt !== exceptRt && (rt.mediaStream === stream || rt.browserCaptureStream === stream)) {
        return true;
      }
    }
    for (const rt of this.previewRuntimes.values()) {
      if (rt !== exceptRt && (rt.mediaStream === stream || rt.browserCaptureStream === stream)) {
        return true;
      }
    }
    return false;
  }

  private disposeRuntime(rt: LayerRuntime, preserveSharedStreams = false) {
    if (rt.videoEl) {
      try {
        rt.videoEl.pause();
        rt.videoEl.srcObject = null;
        rt.videoEl.removeAttribute('src');
        rt.videoEl.load();
      } catch {}
      detachBackgroundVideoElement(rt.videoEl);
    }
    if (
      rt.mediaStream &&
      (!preserveSharedStreams || !this.isStreamReferencedElsewhere(rt.mediaStream, rt))
    ) {
      rt.mediaStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
    }
    if (
      rt.browserCaptureStream &&
      (!preserveSharedStreams || !this.isStreamReferencedElsewhere(rt.browserCaptureStream, rt))
    ) {
      rt.browserCaptureStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
    }
  }

  public async triggerLayerScreenOrCallCapture(
    layerId: string,
    mode: 'call' | 'browser',
    isPreview: boolean = false
  ): Promise<boolean> {
    if (!navigator.mediaDevices?.getDisplayMedia) return false;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: true,
      });
      const map = isPreview ? this.previewRuntimes : this.runtimes;
      let rt = map.get(layerId);
      if (!rt) {
        rt = {
          layerId,
          type: mode,
          playlistIndex: 0,
          slideshowStartMs: Date.now(),
        };
        map.set(layerId, rt);
      }
      if (mode === 'browser') {
        rt.browserCaptureStream?.getTracks().forEach((t) => t.stop());
        rt.browserCaptureStream = stream;
      } else {
        rt.mediaStream?.getTracks().forEach((t) => t.stop());
        rt.mediaStream = stream;
      }
      if (!rt.videoEl) {
        rt.videoEl = document.createElement('video');
        rt.videoEl.playsInline = true;
        rt.videoEl.muted = true;
        rt.videoEl.autoplay = true;
        attachBackgroundVideoElement(rt.videoEl);
      }
      rt.videoEl.srcObject = stream;
      rt.videoEl.play().catch(() => {});
      if (!isPreview) {
        this.tapStreamAudio(stream);
      }
      return true;
    } catch {
      return false;
    }
  }

  private async attachCameraToRuntime(
    rt: LayerRuntime,
    deviceId: string | undefined,
    isPreview: boolean
  ) {
    rt.activeDeviceId = deviceId || '';

    // Reuse an already-live camera stream for the same device from the other runtime map (avoids hardware lock)
    const otherMap = isPreview ? this.runtimes : this.previewRuntimes;
    const counterpart = otherMap.get(rt.layerId);
    if (
      counterpart &&
      counterpart.type === 'camera' &&
      (counterpart.activeDeviceId || '') === (deviceId || '') &&
      counterpart.mediaStream &&
      counterpart.mediaStream.getTracks().some((t) => t.readyState === 'live')
    ) {
      rt.mediaStream = counterpart.mediaStream;
      if (!rt.videoEl) {
        rt.videoEl = document.createElement('video');
        rt.videoEl.playsInline = true;
        rt.videoEl.muted = true;
        rt.videoEl.autoplay = true;
        attachBackgroundVideoElement(rt.videoEl);
      }
      if (rt.videoEl.srcObject !== counterpart.mediaStream) {
        rt.videoEl.srcObject = counterpart.mediaStream;
      }
      rt.videoEl.play().catch(() => {});
      if (!isPreview) {
        this.tapStreamAudio(counterpart.mediaStream);
      }
      return;
    }

    if (
      this.externalCameraStream &&
      this.externalCameraStream.getVideoTracks().some((t) => t.readyState === 'live') &&
      (!deviceId || !this.externalCameraDeviceId || this.externalCameraDeviceId === deviceId)
    ) {
      rt.mediaStream = this.externalCameraStream;
      if (!rt.videoEl) {
        rt.videoEl = document.createElement('video');
        rt.videoEl.playsInline = true;
        rt.videoEl.muted = true;
        rt.videoEl.autoplay = true;
        attachBackgroundVideoElement(rt.videoEl);
      }
      if (rt.videoEl.srcObject !== this.externalCameraStream) {
        rt.videoEl.srcObject = this.externalCameraStream;
      }
      rt.videoEl.play().catch(() => {});
      if (!isPreview) {
        this.tapStreamAudio(this.externalCameraStream);
        this.renderComposite();
      }
      return;
    }

    let stream: MediaStream | null = null;
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: deviceId
            ? { deviceId: { ideal: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
            : { width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: !isPreview,
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: deviceId ? { deviceId: { ideal: deviceId } } : true,
            audio: false,
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } catch {}
        }
      }
    }

    if (!stream) {
      stream = createLiveBroadcastCaptureStream('camera', deviceId);
    }

    if (rt.mediaStream && !this.isStreamReferencedElsewhere(rt.mediaStream, rt)) {
      rt.mediaStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
    }
    rt.mediaStream = stream;
    if (!rt.videoEl) {
      rt.videoEl = document.createElement('video');
      rt.videoEl.playsInline = true;
      rt.videoEl.muted = true;
      rt.videoEl.autoplay = true;
      attachBackgroundVideoElement(rt.videoEl);
    }
    rt.videoEl.srcObject = stream;
    rt.videoEl.onloadedmetadata = () => {
      rt.videoEl?.play().catch(() => {});
      if (!isPreview) this.renderComposite();
    };
    rt.videoEl.play().catch(() => {});
    if (!isPreview) {
      this.tapStreamAudio(stream);
      this.renderComposite();
    }
  }

  private advanceSceneLayerVideo(
    rt: LayerRuntime,
    layerId: string,
    isPreview: boolean,
    markCurrentFailed: boolean
  ) {
    const cfg = isPreview ? this.previewConfig : this.activeConfig;
    const latestLayer = cfg?.layers.find((l) => l.id === layerId);
    const list = latestLayer?.playlistItems || [];
    if (list.length === 0 || !rt.videoEl) return;

    if (markCurrentFailed && rt.activeMediaUrl) {
      if (!rt.failedVideoUrls) rt.failedVideoUrls = new Set();
      rt.failedVideoUrls.add(rt.activeMediaUrl);
    }

    // Try finding next playable item not marked as failed
    let nextIdx = -1;
    for (let offset = 1; offset <= list.length; offset++) {
      const cand = (rt.playlistIndex + offset) % list.length;
      if (cand === 0 && offset > 0 && latestLayer?.loop === false && rt.playlistIndex + offset >= list.length) {
        break;
      }
      const url = list[cand]?.url;
      if (url && !rt.failedVideoUrls?.has(url)) {
        nextIdx = cand;
        break;
      }
    }

    if (nextIdx === -1) {
      // Every item in this layer's video playlist failed / audio-only — stop cycling cleanly
      rt.videoEl.muted = true;
      rt.videoEl.pause();
      return;
    }

    rt.playlistIndex = nextIdx;
    const nextItem = list[nextIdx];
    if (nextItem?.url) {
      rt.activeMediaUrl = nextItem.url;
      delete rt.videoEl.dataset.triedVlcStream;
      rt.videoEl.muted = isPreview ? true : latestLayer?.muted !== false;
      rt.videoEl.src = nextItem.url;
      rt.videoEl.load();
      rt.videoEl.play().catch(() => {});
    }
  }

  private syncLayerRuntime(layer: LiveSceneLayer, isPreview: boolean) {
    const map = isPreview ? this.previewRuntimes : this.runtimes;
    let rt = map.get(layer.id);
    if (!rt || rt.type !== layer.type) {
      if (rt) this.disposeRuntime(rt, isPreview);
      rt = {
        layerId: layer.id,
        type: layer.type,
        playlistIndex: 0,
        slideshowStartMs: Date.now(),
      };
      map.set(layer.id, rt);
    }

    if (layer.type === 'camera') {
      const targetDev = layer.deviceId || '';
      const hasLiveTrack =
        Boolean(rt.mediaStream) &&
        rt.mediaStream!.getTracks().some((t) => t.readyState === 'live');
      if (!hasLiveTrack || rt.activeDeviceId !== targetDev) {
        void this.attachCameraToRuntime(rt, targetDev || undefined, isPreview);
      } else if (rt.videoEl) {
        if (rt.videoEl.srcObject !== rt.mediaStream) {
          rt.videoEl.srcObject = rt.mediaStream || null;
        }
        if (rt.videoEl.paused) {
          rt.videoEl.play().catch(() => {});
        }
      }
      return;
    }

    if (layer.type === 'image') {
      const url = layer.mediaUrl || layer.playlistItems?.[0]?.url || '';
      if (url && rt.activeMediaUrl !== url) {
        rt.activeMediaUrl = url;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = url;
        rt.imgEl = img;
      }
      return;
    }

    if (layer.type === 'slideshow') {
      const items = layer.playlistItems || [];
      const sig = items.map((i) => i.url).join('|');
      if (rt.playlistSig !== sig) {
        rt.playlistSig = sig;
        rt.slideshowStartMs = Date.now();
        rt.slideImgs = items.map((it) => {
          const im = new Image();
          im.crossOrigin = 'anonymous';
          im.src = it.url;
          return im;
        });
      }
      return;
    }

    if (layer.type === 'video') {
      const items = layer.playlistItems || [];
      const sig = items.map((i) => i.url).join('|');
      if (!rt.videoEl) {
        rt.videoEl = document.createElement('video');
        rt.videoEl.playsInline = true;
        rt.videoEl.muted = true;
        rt.videoEl.autoplay = true;
        rt.videoEl.crossOrigin = 'anonymous';
        rt.videoEl.muted = isPreview ? true : layer.muted !== false;
        attachBackgroundVideoElement(rt.videoEl);

        const handleSceneVideoBadOrBlack = (el: HTMLVideoElement) => {
          el.muted = true;
          // Try VLC stream fallback once for server-hosted uploads
          if (el.dataset.triedVlcStream !== 'true') {
            try {
              const parsed = new URL(el.src, window.location.origin);
              if (
                parsed.pathname.startsWith('/uploads/') ||
                parsed.pathname.startsWith('/api/media/by-name/') ||
                parsed.pathname.startsWith('/api/media/local-file')
              ) {
                el.dataset.triedVlcStream = 'true';
                el.src = `/api/media/vlc-stream?url=${encodeURIComponent(parsed.pathname + parsed.search)}`;
                el.load();
                el.play().catch(() => {});
                return;
              }
            } catch {}
          }
          // Unsupported or audio-only black video — immediately skip to next playable clip in layer
          this.advanceSceneLayerVideo(rt!, layer.id, isPreview, true);
        };

        rt.videoEl.onloadeddata = () => {
          const el = rt?.videoEl;
          if (!el) return;
          if (el.readyState >= 2 && (el.videoWidth === 0 || el.videoHeight === 0)) {
            handleSceneVideoBadOrBlack(el);
          }
        };
        rt.videoEl.onplaying = () => {
          const el = rt?.videoEl;
          if (!el) return;
          if (el.readyState >= 2 && (el.videoWidth === 0 || el.videoHeight === 0)) {
            handleSceneVideoBadOrBlack(el);
          }
        };
        rt.videoEl.onerror = () => {
          if (rt?.videoEl) handleSceneVideoBadOrBlack(rt.videoEl);
        };
        rt.videoEl.onended = () => {
          this.advanceSceneLayerVideo(rt!, layer.id, isPreview, false);
        };
      }

      if (rt.playlistSig !== sig) {
        rt.playlistSig = sig;
        rt.playlistIndex = 0;
        rt.failedVideoUrls?.clear();
        const firstUrl = items[0]?.url || layer.mediaUrl || '';
        if (firstUrl) {
          rt.activeMediaUrl = firstUrl;
          delete rt.videoEl.dataset.triedVlcStream;
          rt.videoEl.src = firstUrl;
          rt.videoEl.loop = items.length <= 1 && layer.loop !== false;
          rt.videoEl.load();
          rt.videoEl.play().catch(() => {
            if (rt?.videoEl) {
              rt.videoEl.muted = true;
              rt.videoEl.play().catch(() => {});
            }
          });
        }
      }

      if (rt.videoEl) {
        rt.videoEl.loop = items.length <= 1 && layer.loop !== false;
        const hasAudioBlack =
          rt.videoEl.readyState >= 2 && (rt.videoEl.videoWidth === 0 || rt.videoEl.videoHeight === 0);
        rt.videoEl.muted = isPreview || hasAudioBlack ? true : layer.muted !== false;
        rt.videoEl.volume = Math.max(0, Math.min(1, (layer.volume ?? 100) / 100));
        if (!isPreview && !layer.muted && !hasAudioBlack) {
          this.tapVideoAudio(rt.videoEl);
        }
        if (layer.enabled && rt.videoEl.src && rt.videoEl.paused && !rt.videoEl.ended) {
          rt.videoEl.play().catch(() => {});
        } else if (!layer.enabled && !rt.videoEl.paused) {
          rt.videoEl.pause();
        }
      }
      return;
    }
  }

  public sampleLayerColorAtCanvasPoint(
    layer: LiveSceneLayer,
    canvasX: number,
    canvasY: number,
    isPreview: boolean = true
  ): string | null {
    const map = isPreview ? this.previewRuntimes : this.runtimes;
    const rt = map.get(layer.id) || this.runtimes.get(layer.id);
    if (!rt) return null;
    const srcInfo = this.resolveDrawableSource(layer, rt);
    if (!srcInfo) return null;
    const { source, natW, natH } = srcInfo;
    if (natW <= 0 || natH <= 0) return null;

    if (
      canvasX < layer.x ||
      canvasX > layer.x + layer.width ||
      canvasY < layer.y ||
      canvasY > layer.y + layer.height
    ) {
      return null;
    }

    const cropL = Math.max(0, Math.min(0.45, (layer.cropLeft || 0) / 100));
    const cropR = Math.max(0, Math.min(0.45, (layer.cropRight || 0) / 100));
    const cropT = Math.max(0, Math.min(0.45, (layer.cropTop || 0) / 100));
    const cropB = Math.max(0, Math.min(0.45, (layer.cropBottom || 0) / 100));
    const sx = cropL * natW;
    const sy = cropT * natH;
    const sw = Math.max(1, natW * (1 - cropL - cropR));
    const sh = Math.max(1, natH * (1 - cropT - cropB));

    const rx = (canvasX - layer.x) / Math.max(1, layer.width);
    const ry = (canvasY - layer.y) / Math.max(1, layer.height);
    const px = Math.floor(sx + rx * sw);
    const py = Math.floor(sy + ry * sh);

    try {
      const sampleCanvas = document.createElement('canvas');
      sampleCanvas.width = 1;
      sampleCanvas.height = 1;
      const sctx = sampleCanvas.getContext('2d');
      if (!sctx) return null;
      sctx.drawImage(source, px, py, 1, 1, 0, 0, 1, 1);
      const [r, g, b] = sctx.getImageData(0, 0, 1, 1).data;
      return rgbToHex(r, g, b);
    } catch {
      return null;
    }
  }

  private resolveDrawableSource(
    layer: LiveSceneLayer,
    rt: LayerRuntime
  ): { source: CanvasImageSource; natW: number; natH: number } | null {
    if (
      layer.type === 'camera' ||
      layer.type === 'video' ||
      layer.type === 'call' ||
      layer.type === 'browser'
    ) {
      const v = rt.videoEl;
      if (v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
        return { source: v, natW: v.videoWidth, natH: v.videoHeight };
      }
      return null;
    }
    if (layer.type === 'image') {
      const im = rt.imgEl;
      if (im && im.complete && im.naturalWidth > 0) {
        return { source: im, natW: im.naturalWidth, natH: im.naturalHeight };
      }
      return null;
    }
    if (layer.type === 'slideshow') {
      const imgs = rt.slideImgs || [];
      if (imgs.length === 0) return null;
      const intervalMs = Math.max(1000, (layer.intervalSec || 5) * 1000);
      const idx = Math.floor((Date.now() - rt.slideshowStartMs) / intervalMs) % imgs.length;
      const im = imgs[idx];
      if (im && im.complete && im.naturalWidth > 0) {
        return { source: im, natW: im.naturalWidth, natH: im.naturalHeight };
      }
      return null;
    }
    return null;
  }

  public renderPreviewToTargetCanvas(
    targetCtx: CanvasRenderingContext2D,
    width = 1280,
    height = 720,
    draftConfig?: LiveSceneConfig | null
  ) {
    this.renderInternalToCanvas(
      targetCtx,
      width,
      height,
      draftConfig || this.previewConfig,
      this.previewRuntimes,
      'preview:'
    );
  }

  public renderToTargetCanvas(
    targetCtx: CanvasRenderingContext2D,
    width = 1920,
    height = 1080,
    config?: LiveSceneConfig | null
  ) {
    this.renderInternalToCanvas(
      targetCtx,
      width,
      height,
      config || this.activeConfig,
      this.runtimes,
      ''
    );
  }

  private renderInternalToCanvas(
    targetCtx: CanvasRenderingContext2D,
    width: number,
    height: number,
    cfg: LiveSceneConfig | null | undefined,
    runtimeMap: Map<string, LayerRuntime>,
    platePrefix: string
  ) {
    targetCtx.save();
    targetCtx.fillStyle = cfg?.backgroundColor || '#04070d';
    targetCtx.fillRect(0, 0, width, height);

    if (!cfg || !Array.isArray(cfg.layers)) {
      targetCtx.restore();
      return;
    }

    const scaleX = width / 1920;
    const scaleY = height / 1080;

    // Sort strictly by zIndex ascending (lowest zIndex = back/bottom, highest = front/top)
    const orderedLayers = [...cfg.layers]
      .filter((l) => l.enabled !== false)
      .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

    for (const layer of orderedLayers) {
      const rt = runtimeMap.get(layer.id);
      if (!rt) continue;

      const dx = (layer.x || 0) * scaleX;
      const dy = (layer.y || 0) * scaleY;
      const dw = Math.max(16, (layer.width || 1920) * scaleX);
      const dh = Math.max(16, (layer.height || 1080) * scaleY);

      targetCtx.save();
      targetCtx.globalAlpha = Math.max(0, Math.min(1, layer.opacity ?? 1));

      const srcInfo = this.resolveDrawableSource(layer, rt);
      if (srcInfo) {
        const { source, natW, natH } = srcInfo;
        const cropL = Math.max(0, Math.min(0.45, (layer.cropLeft || 0) / 100));
        const cropR = Math.max(0, Math.min(0.45, (layer.cropRight || 0) / 100));
        const cropT = Math.max(0, Math.min(0.45, (layer.cropTop || 0) / 100));
        const cropB = Math.max(0, Math.min(0.45, (layer.cropBottom || 0) / 100));

        const sx = cropL * natW;
        const sy = cropT * natH;
        const sw = Math.max(2, natW * (1 - cropL - cropR));
        const sh = Math.max(2, natH * (1 - cropT - cropB));

        // Aspect preservation if fitMode === 'contain'
        let finalX = dx;
        let finalY = dy;
        let finalW = dw;
        let finalH = dh;
        if (layer.fitMode === 'contain') {
          const srcAspect = sw / sh;
          const dstAspect = dw / dh;
          if (srcAspect > dstAspect) {
            finalH = dw / srcAspect;
            finalY = dy + (dh - finalH) * 0.5;
          } else {
            finalW = dh * srcAspect;
            finalX = dx + (dw - finalW) * 0.5;
          }
        }

        const ck = layer.chromaKey;
        const hasToneAdjust =
          !!ck &&
          (Math.abs(ck.contrast ?? 0) > 0.0005 ||
            Math.abs(ck.brightness ?? 0) > 0.0005 ||
            Math.abs(ck.gamma ?? 0) > 0.0005 ||
            (ck.opacity ?? 1) < 0.9995);
        if (ck?.enabled || hasToneAdjust) {
          const keyedCanvas = aiChromaEngine.processKeyedLayer(
            `${platePrefix}${layer.id}`,
            source,
            sx,
            sy,
            sw,
            sh,
            finalW,
            finalH,
            ck
          );
          if (keyedCanvas) {
            targetCtx.drawImage(keyedCanvas, finalX, finalY, finalW, finalH);
          } else {
            targetCtx.drawImage(source, sx, sy, sw, sh, finalX, finalY, finalW, finalH);
          }
        } else {
          targetCtx.drawImage(source, sx, sy, sw, sh, finalX, finalY, finalW, finalH);
        }
      } else if (layer.type === 'browser') {
        targetCtx.fillStyle = '#0b1220';
        targetCtx.fillRect(dx, dy, dw, dh);
        targetCtx.strokeStyle = '#38bdf8';
        targetCtx.lineWidth = Math.max(2, 3 * scaleX);
        targetCtx.strokeRect(dx, dy, dw, dh);
        targetCtx.fillStyle = '#e0f2fe';
        targetCtx.font = `700 ${Math.max(14, Math.round(28 * scaleY))}px sans-serif`;
        targetCtx.textAlign = 'center';
        targetCtx.textBaseline = 'middle';
        targetCtx.fillText(
          `Browser Input: ${layer.browserUrl || 'https://...'} (Click Capture Tab to Composite Live)`,
          dx + dw / 2,
          dy + dh / 2
        );
      } else if (layer.type === 'call') {
        targetCtx.fillStyle = '#090f1d';
        targetCtx.fillRect(dx, dy, dw, dh);
        targetCtx.strokeStyle = '#10b981';
        targetCtx.lineWidth = Math.max(2, 3 * scaleX);
        targetCtx.strokeRect(dx, dy, dw, dh);
        targetCtx.fillStyle = '#a7f3d0';
        targetCtx.font = `700 ${Math.max(14, Math.round(26 * scaleY))}px sans-serif`;
        targetCtx.textAlign = 'center';
        targetCtx.textBaseline = 'middle';
        targetCtx.fillText(
          `${layer.name || 'Call / Window Input'} — Click Share Call / Window`,
          dx + dw / 2,
          dy + dh / 2
        );
      }

      targetCtx.restore();
    }

    targetCtx.restore();
  }

  private renderComposite() {
    const ctx = this.ensureCanvas();
    if (!ctx) return;
    this.lastDrawMs = Date.now();
    try {
      this.renderToTargetCanvas(ctx, 1920, 1080, this.activeConfig);
    } catch {}
  }
}

export const liveSceneCompositor = new LiveSceneCompositor();

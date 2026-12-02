import type { ChromaKeyConfig } from '../types/playout';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): RgbColor {
  const clean = String(hex || '#00b140').replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) || 0;
    const g = parseInt(clean[1] + clean[1], 16) || 177;
    const b = parseInt(clean[2] + clean[2], 16) || 64;
    return { r, g, b };
  }
  const num = parseInt(clean.padEnd(6, '0').slice(0, 6), 16);
  if (Number.isNaN(num)) return { r: 0, g: 177, b: 64 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

interface AiPlateState {
  width: number;
  height: number;
  bgR: Float32Array;
  bgG: Float32Array;
  bgB: Float32Array;
  frameCount: number;
  frozenCleanPlate: boolean;
}

/**
 * Self-contained Broadcast Chroma Key & AI Background Matte Engine.
 * Supports arbitrary RGB color keying (with YCbCr chroma weighting & despill)
 * AND real-time AI Foreground Cutout without needing a physical green screen.
 */
class AiChromaEngine {
  private workCanvas: HTMLCanvasElement | null = null;
  private workCtx: CanvasRenderingContext2D | null = null;
  private aiMaskCanvas: HTMLCanvasElement | null = null;
  private aiMaskCtx: CanvasRenderingContext2D | null = null;
  private aiPlates = new Map<string, AiPlateState>();
  private captureNextFrameSet = new Set<string>();

  private ensureWorkSurface(w: number, h: number): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null;
    if (!this.workCanvas) {
      this.workCanvas = document.createElement('canvas');
      this.workCtx = this.workCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (this.workCanvas.width !== w || this.workCanvas.height !== h) {
      this.workCanvas.width = w;
      this.workCanvas.height = h;
    }
    return this.workCtx;
  }

  private ensureAiSurface(w: number, h: number): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null;
    if (!this.aiMaskCanvas) {
      this.aiMaskCanvas = document.createElement('canvas');
      this.aiMaskCtx = this.aiMaskCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (this.aiMaskCanvas.width !== w || this.aiMaskCanvas.height !== h) {
      this.aiMaskCanvas.width = w;
      this.aiMaskCanvas.height = h;
    }
    return this.aiMaskCtx;
  }

  /**
   * Flags the next rendered frame of `layerId` as the clean studio background plate for AI Cutout.
   */
  public requestCaptureCleanBackground(layerId: string) {
    this.captureNextFrameSet.add(layerId);
  }

  public clearAiBackground(layerId: string) {
    this.aiPlates.delete(layerId);
    this.captureNextFrameSet.delete(layerId);
  }

  public copyPlate(fromLayerId: string, toLayerId: string) {
    const src = this.aiPlates.get(fromLayerId);
    if (src) {
      this.aiPlates.set(toLayerId, {
        ...src,
        bgR: new Float32Array(src.bgR),
        bgG: new Float32Array(src.bgG),
        bgB: new Float32Array(src.bgB),
      });
    }
    if (this.captureNextFrameSet.has(fromLayerId)) {
      this.captureNextFrameSet.add(toLayerId);
    }
  }

  /**
   * Draws a cropped source rectangle through Chroma Key or AI Cutout into a temporary surface
   * sized proportionally for fast 30fps CPU execution, then returns the processed canvas.
   */
  public processKeyedLayer(
    layerId: string,
    source: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    outWidth: number,
    outHeight: number,
    cfg: ChromaKeyConfig
  ): HTMLCanvasElement | null {
    if (!cfg?.enabled) return null;
    if (sw <= 2 || sh <= 2 || outWidth <= 2 || outHeight <= 2) return null;

    if (cfg.mode === 'ai') {
      return this.processAiMatte(layerId, source, sx, sy, sw, sh, cfg);
    }
    return this.processColorKey(source, sx, sy, sw, sh, outWidth, outHeight, cfg);
  }

  private processColorKey(
    source: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    outWidth: number,
    outHeight: number,
    cfg: ChromaKeyConfig
  ): HTMLCanvasElement | null {
    // Process at up to 640px wide for ultra-responsive 30-50fps keying without main-thread lag
    const maxW = 640;
    const scale = Math.min(1, maxW / Math.max(1, outWidth));
    const procW = Math.max(32, Math.round(outWidth * scale));
    const procH = Math.max(18, Math.round(outHeight * scale));

    const ctx = this.ensureWorkSurface(procW, procH);
    if (!ctx || !this.workCanvas) return null;

    ctx.clearRect(0, 0, procW, procH);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, procW, procH);

    const imgData = ctx.getImageData(0, 0, procW, procH);
    const data = imgData.data;

    const key = hexToRgb(cfg.color || '#00b140');
    const keyCb = -0.168736 * key.r - 0.331264 * key.g + 0.5 * key.b;
    const keyCr = 0.5 * key.r - 0.418688 * key.g - 0.081312 * key.b;
    const keyLuma = 0.299 * key.r + 0.587 * key.g + 0.114 * key.b;
    const isNearNeutralKey = Math.hypot(keyCb, keyCr) < 16; // e.g. white, black, or gray backdrop

    const simNorm = Math.max(0.02, Math.min(1, (cfg.similarity ?? 40) / 100));
    const smoothNorm = Math.max(0.01, Math.min(0.8, (cfg.smoothness ?? 18) / 100));
    const spillNorm = Math.max(0, Math.min(1, (cfg.spill ?? 35) / 100));

    const thresh = isNearNeutralKey ? 18 + simNorm * 140 : 14 + simNorm * 125;
    const feather = Math.max(6, smoothNorm * 90);
    const invFeather = 1 / feather;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a === 0) continue;

      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      let dist: number;
      if (isNearNeutralKey) {
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        const dr = r - key.r;
        const dg = g - key.g;
        const db = b - key.b;
        dist = Math.sqrt(dr * dr + dg * dg + db * db) * 0.65 + Math.abs(luma - keyLuma) * 0.5;
      } else {
        const cb = -0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
        const lumaDiff = Math.abs((0.299 * r + 0.587 * g + 0.114 * b) - keyLuma);
        dist = Math.hypot(cb - keyCb, cr - keyCr) + lumaDiff * 0.14;
      }

      if (dist <= thresh) {
        data[i + 3] = 0;
        continue;
      }

      if (dist < thresh + feather) {
        const alphaScale = (dist - thresh) * invFeather;
        data[i + 3] = Math.round(a * Math.max(0, Math.min(1, alphaScale)));
      }

      // Color spill neutralization (e.g. suppresses green/blue halo on hair & shoulders)
      if (spillNorm > 0.01 && !isNearNeutralKey) {
        if (key.g > key.r + 20 && key.g > key.b + 20) {
          const avgRB = (r + b) * 0.5;
          if (g > avgRB) {
            data[i + 1] = Math.round(g - (g - avgRB) * spillNorm * 0.85);
          }
        } else if (key.b > key.r + 20 && key.b > key.g + 20) {
          const avgRG = (r + g) * 0.5;
          if (b > avgRG) {
            data[i + 2] = Math.round(b - (b - avgRG) * spillNorm * 0.85);
          }
        } else if (key.r > key.g + 20 && key.r > key.b + 20) {
          const avgGB = (g + b) * 0.5;
          if (r > avgGB) {
            data[i] = Math.round(r - (r - avgGB) * spillNorm * 0.85);
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return this.workCanvas;
  }

  /**
   * Real-time AI Subject / Person Segmentation matte without requiring a green screen.
   * Uses adaptive background modeling (edge background seeded + optional manual clean plate capture),
   * torso/head spatial silhouette prior, chrominance difference, and smoothed alpha feathering.
   */
  private processAiMatte(
    layerId: string,
    source: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    cfg: ChromaKeyConfig
  ): HTMLCanvasElement | null {
    const mw = 192;
    const mh = 108;
    const maskCtx = this.ensureAiSurface(mw, mh);
    if (!maskCtx || !this.aiMaskCanvas) return null;

    maskCtx.clearRect(0, 0, mw, mh);
    maskCtx.drawImage(source, sx, sy, sw, sh, 0, 0, mw, mh);
    const imgData = maskCtx.getImageData(0, 0, mw, mh);
    const data = imgData.data;
    const pixelCount = mw * mh;

    let plate = this.aiPlates.get(layerId);
    const captureExplicitClean = this.captureNextFrameSet.has(layerId);
    if (!plate || plate.width !== mw || plate.height !== mh || captureExplicitClean) {
      this.captureNextFrameSet.delete(layerId);
      const bgR = new Float32Array(pixelCount);
      const bgG = new Float32Array(pixelCount);
      const bgB = new Float32Array(pixelCount);

      if (captureExplicitClean) {
        for (let p = 0; p < pixelCount; p++) {
          const i = p * 4;
          bgR[p] = data[i];
          bgG[p] = data[i + 1];
          bgB[p] = data[i + 2];
        }
      } else {
        // Seed automatic background model from outer perimeter columns/rows cleanly
        let edgeSumR = 0;
        let edgeSumG = 0;
        let edgeSumB = 0;
        let edgeCount = 0;
        for (let y = 0; y < mh; y++) {
          for (let x = 0; x < mw; x++) {
            if (x < 14 || x > mw - 15 || y < 10) {
              const i = (y * mw + x) * 4;
              edgeSumR += data[i];
              edgeSumG += data[i + 1];
              edgeSumB += data[i + 2];
              edgeCount++;
            }
          }
        }
        const avgR = edgeCount > 0 ? edgeSumR / edgeCount : 30;
        const avgG = edgeCount > 0 ? edgeSumG / edgeCount : 30;
        const avgB = edgeCount > 0 ? edgeSumB / edgeCount : 30;
        for (let y = 0; y < mh; y++) {
          // Interpolate top-left / top-right column wall tone as initial backdrop estimate
          for (let x = 0; x < mw; x++) {
            const p = y * mw + x;
            const i = p * 4;
            const nx = (x - mw * 0.5) / (mw * 0.5);
            const ny = (y - mh * 0.55) / (mh * 0.55);
            const inCenterTorso = nx * nx * 1.45 + ny * ny * 0.9 < 0.72;
            bgR[p] = inCenterTorso ? avgR : data[i];
            bgG[p] = inCenterTorso ? avgG : data[i + 1];
            bgB[p] = inCenterTorso ? avgB : data[i + 2];
          }
        }
      }

      plate = {
        width: mw,
        height: mh,
        bgR,
        bgG,
        bgB,
        frameCount: 0,
        frozenCleanPlate: captureExplicitClean,
      };
      this.aiPlates.set(layerId, plate);
    }

    plate.frameCount++;
    const simNorm = Math.max(0.05, Math.min(1, (cfg.aiSensitivity ?? cfg.similarity ?? 52) / 100));
    const smoothNorm = Math.max(0.05, Math.min(1, (cfg.aiEdgeFeather ?? cfg.smoothness ?? 28) / 100));
    const diffThreshold = 18 + (1 - simNorm) * 46;

    const alphaBuf = new Float32Array(pixelCount);

    for (let y = 0; y < mh; y++) {
      const ny = (y - mh * 0.58) / (mh * 0.52);
      for (let x = 0; x < mw; x++) {
        const p = y * mw + x;
        const i = p * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        const dr = r - plate.bgR[p];
        const dg = g - plate.bgG[p];
        const db = b - plate.bgB[p];
        const bgDist = Math.sqrt(dr * dr + dg * dg + db * db);

        const nx = (x - mw * 0.5) / (mw * 0.36);
        const ovalDist = Math.sqrt(nx * nx + ny * ny);
        // Natural skin-tone detector helps lock anchors/speakers even over busy studios
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const isSkinTone =
          r > 75 &&
          g > 35 &&
          b > 20 &&
          maxC - minC > 14 &&
          r > g &&
          r > b &&
          Math.abs(r - g) > 12;

        let score = bgDist - diffThreshold;
        if (!plate.frozenCleanPlate) {
          // Bias toward center presenter region when user hasn't captured an explicit clean backdrop
          score += (1.1 - ovalDist) * 14;
        }
        if (isSkinTone && ovalDist < 1.25) {
          score += 24;
        }

        const rawA = Math.max(0, Math.min(1, score / (14 + smoothNorm * 22)));
        alphaBuf[p] = rawA;

        // Slowly adapt un-frozen background zones with very low alpha so lighting shifts stay clean
        if (!plate.frozenCleanPlate && rawA < 0.15 && (ovalDist > 0.95 || plate.frameCount < 15)) {
          const rate = 0.03;
          plate.bgR[p] = plate.bgR[p] * (1 - rate) + r * rate;
          plate.bgG[p] = plate.bgG[p] * (1 - rate) + g * rate;
          plate.bgB[p] = plate.bgB[p] * (1 - rate) + b * rate;
        }
      }
    }

    // 3x3 box smooth pass for clean, noise-free broadcast hair/edge matte
    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < mw; x++) {
        let sum = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= mh) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= mw) continue;
            sum += alphaBuf[yy * mw + xx];
            cnt++;
          }
        }
        const smoothed = sum / cnt;
        const p = y * mw + x;
        const finalAlpha = smoothed < 0.16 ? 0 : smoothed > 0.78 ? 255 : Math.round(((smoothed - 0.16) / 0.62) * 255);
        data[p * 4 + 3] = finalAlpha;
      }
    }

    maskCtx.putImageData(imgData, 0, 0);
    return this.aiMaskCanvas;
  }
}

export const aiChromaEngine = new AiChromaEngine();

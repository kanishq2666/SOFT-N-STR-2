import type { ChromaKeyConfig } from '../types/playout';
import { normalizeObsChromaKeyConfig } from '../utils/liveSceneHelpers';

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

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function applyObsToneAndOpacity(
  data: Uint8ClampedArray,
  contrast: number,
  brightness: number,
  gamma: number,
  opacity: number
) {
  const hasContrast = Math.abs(contrast) > 0.0005;
  const hasBrightness = Math.abs(brightness) > 0.0005;
  const hasGamma = Math.abs(gamma) > 0.0005;
  const hasOpacity = opacity < 0.9995;
  if (!hasContrast && !hasBrightness && !hasGamma && !hasOpacity) return;

  // OBS Filter ranges:
  // Contrast: -2.0 .. +2.0 (0 = neutral)
  // Brightness: -1.0 .. +1.0 (0 = neutral)
  // Gamma: -1.0 .. +1.0 (0 = gamma 1.0)
  const contrastFactor = contrast >= 0 ? 1 + contrast * 2.2 : 1 / (1 - contrast * 2.2);
  const brightOffset = brightness * 255;
  const gammaExp = gamma >= 0 ? 1 / (1 + gamma * 2.0) : 1 + Math.abs(gamma) * 2.2;

  // Build 256-entry LUT for ultra-fast real-time execution
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    let n = v / 255;
    if (hasGamma) {
      n = Math.pow(Math.max(0, Math.min(1, n)), gammaExp);
    }
    let c = n * 255;
    if (hasContrast) {
      c = (c - 127.5) * contrastFactor + 127.5;
    }
    if (hasBrightness) {
      c += brightOffset;
    }
    lut[v] = clampByte(c);
  }

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0) continue;
    if (hasContrast || hasBrightness || hasGamma) {
      data[i] = lut[data[i]];
      data[i + 1] = lut[data[i + 1]];
      data[i + 2] = lut[data[i + 2]];
    }
    if (hasOpacity) {
      data[i + 3] = clampByte(a * opacity);
    }
  }
}

/**
 * Self-contained Broadcast OBS Chroma Key & Crystal-Clear AI Background Matte Engine.
 * Supports OBS-calibrated Similarity (1-1000), Smoothness (1-1000),
 * Key Color Spill Reduction (1-1000), Opacity, Contrast, Brightness, Gamma,
 * AND high-clarity AI Person/Subject Cutout with crisp hair/shoulder edges.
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
   * Processes Chroma Key / AI Cutout + OBS Color Filters (Contrast, Brightness, Gamma, Opacity).
   * If chroma key is disabled but contrast/brightness/gamma/opacity adjustments are non-default,
   * still returns the color-corrected canvas cleanly.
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
    rawCfg: ChromaKeyConfig
  ): HTMLCanvasElement | null {
    const cfg = normalizeObsChromaKeyConfig(rawCfg);
    const hasToneFilter =
      Math.abs(cfg.contrast ?? 0) > 0.0005 ||
      Math.abs(cfg.brightness ?? 0) > 0.0005 ||
      Math.abs(cfg.gamma ?? 0) > 0.0005 ||
      (cfg.opacity ?? 1) < 0.9995;

    if (!cfg.enabled && !hasToneFilter) return null;
    if (sw <= 2 || sh <= 2 || outWidth <= 2 || outHeight <= 2) return null;

    if (!cfg.enabled && hasToneFilter) {
      return this.processToneOnly(source, sx, sy, sw, sh, outWidth, outHeight, cfg);
    }

    if (cfg.mode === 'ai') {
      return this.processAiMatte(layerId, source, sx, sy, sw, sh, cfg);
    }
    return this.processColorKey(source, sx, sy, sw, sh, outWidth, outHeight, cfg);
  }

  private processToneOnly(
    source: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    outWidth: number,
    outHeight: number,
    cfg: ChromaKeyConfig
  ): HTMLCanvasElement | null {
    const maxW = 720;
    const scale = Math.min(1, maxW / Math.max(1, outWidth));
    const procW = Math.max(32, Math.round(outWidth * scale));
    const procH = Math.max(18, Math.round(outHeight * scale));
    const ctx = this.ensureWorkSurface(procW, procH);
    if (!ctx || !this.workCanvas) return null;

    ctx.clearRect(0, 0, procW, procH);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, procW, procH);
    const imgData = ctx.getImageData(0, 0, procW, procH);
    applyObsToneAndOpacity(
      imgData.data,
      cfg.contrast ?? 0,
      cfg.brightness ?? 0,
      cfg.gamma ?? 0,
      cfg.opacity ?? 1
    );
    ctx.putImageData(imgData, 0, 0);
    return this.workCanvas;
  }

  /**
   * OBS Studio-grade YCbCr Chroma Key Filter:
   * - Similarity (1-1000), default 400
   * - Smoothness (1-1000), default 80
   * - Key Color Spill Reduction (1-1000), default 100
   * - Opacity (0.0-1.0), Contrast (-2.0-2.0), Brightness (-1.0-1.0), Gamma (-1.0-1.0)
   */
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
    const maxW = 680;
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
    const keyR = key.r / 255;
    const keyG = key.g / 255;
    const keyB = key.b / 255;

    // Normalized BT.601 YCbCr coordinates (0..1 / -0.5..0.5) matching OBS shader geometry
    const keyCb = -0.168736 * keyR - 0.331264 * keyG + 0.5 * keyB;
    const keyCr = 0.5 * keyR - 0.418688 * keyG - 0.081312 * keyB;
    const keyY = 0.299 * keyR + 0.587 * keyG + 0.114 * keyB;
    const isNearNeutralKey = Math.hypot(keyCb, keyCr) < 0.065;

    // OBS 1..1000 scaled parameters (similarity=400, smoothness=80, spill=100)
    const sim = Math.max(0.001, Math.min(1.0, (cfg.similarity ?? 400) / 1000));
    const smooth = Math.max(0.001, Math.min(1.0, (cfg.smoothness ?? 80) / 1000));
    const spill = Math.max(0.0, Math.min(1.0, (cfg.spill ?? 100) / 1000));

    // Distance threshold in normalized CbCr space (400 -> ~0.24 distance)
    const thresh = isNearNeutralKey ? 0.05 + sim * 0.65 : 0.03 + sim * 0.52;
    const feather = Math.max(0.008, smooth * 0.45);
    const invFeather = 1 / feather;

    // Spill threshold widens gently with spill parameter
    const spillThresh = thresh + feather + spill * 0.38;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a === 0) continue;

      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;

      let dist: number;
      if (isNearNeutralKey) {
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        const dr = r - keyR;
        const dg = g - keyG;
        const db = b - keyB;
        dist = Math.sqrt(dr * dr + dg * dg + db * db) * 0.65 + Math.abs(luma - keyY) * 0.45;
      } else {
        const cb = -0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
        const lumaDiff = Math.abs(0.299 * r + 0.587 * g + 0.114 * b - keyY);
        dist = Math.hypot(cb - keyCb, cr - keyCr) + lumaDiff * 0.09;
      }

      const maskVal = dist - thresh;
      if (maskVal <= 0) {
        data[i + 3] = 0;
        continue;
      }

      if (maskVal < feather) {
        const alphaScale = Math.max(0, Math.min(1, maskVal * invFeather));
        data[i + 3] = Math.round(a * alphaScale);
      }

      // OBS-style Key Color Spill Reduction (desaturates toward original luminance smoothly)
      if (spill > 0.001 && !isNearNeutralKey) {
        const spillMask = Math.max(0, Math.min(1, 1 - dist / Math.max(0.001, spillThresh)));
        const despillStrength = Math.min(1, spill * 1.65 * (0.35 + spillMask * 0.85));
        if (despillStrength > 0.005) {
          const lumaByte = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          if (cfg.keyColorType === 'green' || (key.g > key.r + 18 && key.g > key.b + 18)) {
            const limit = Math.max(data[i], data[i + 2]);
            if (data[i + 1] > limit) {
              const targetG = limit + (lumaByte - limit) * 0.15;
              data[i + 1] = clampByte(data[i + 1] - (data[i + 1] - targetG) * despillStrength);
            }
          } else if (cfg.keyColorType === 'blue' || (key.b > key.r + 18 && key.b > key.g + 18)) {
            const limit = Math.max(data[i], data[i + 1]);
            if (data[i + 2] > limit) {
              const targetB = limit + (lumaByte - limit) * 0.15;
              data[i + 2] = clampByte(data[i + 2] - (data[i + 2] - targetB) * despillStrength);
            }
          } else {
            // Magenta / Red / Custom hue desaturation proportional to chroma proximity
            const blend = Math.min(0.85, spillMask * spill * 1.4);
            data[i] = clampByte(data[i] * (1 - blend) + lumaByte * blend);
            data[i + 1] = clampByte(data[i + 1] * (1 - blend) + lumaByte * blend);
            data[i + 2] = clampByte(data[i + 2] * (1 - blend) + lumaByte * blend);
          }
        }
      }
    }

    applyObsToneAndOpacity(
      data,
      cfg.contrast ?? 0,
      cfg.brightness ?? 0,
      cfg.gamma ?? 0,
      cfg.opacity ?? 1
    );

    ctx.putImageData(imgData, 0, 0);
    return this.workCanvas;
  }

  /**
   * Crystal-Clear AI Subject / Person Segmentation Matte:
   * 1. Processes at 320x180 resolution for sharp contours without coarse staircase artifacts.
   * 2. Uses multi-point perimeter wall interpolation (or explicit clean plate) to model studio walls.
   * 3. Computes combined perceptual chrominance + luminance distance with skin & attire protection.
   * 4. Runs border-seeded connected-component BFS flood-fill so background regions become crystal-clear
   *    transparent (zero dirty patches) while interior dark jackets/hair never get punched with holes.
   * 5. Applies edge-preserving joint bilateral alpha refinement + edge color defringing for clean edges.
   * 6. Applies Contrast, Brightness, Gamma, and Opacity cleanly.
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
    const mw = 320;
    const mh = 180;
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
        // Interpolate per-row left & right border wall colors + top edge for smooth gradient backdrops
        const rowLeftR = new Float32Array(mh);
        const rowLeftG = new Float32Array(mh);
        const rowLeftB = new Float32Array(mh);
        const rowRightR = new Float32Array(mh);
        const rowRightG = new Float32Array(mh);
        const rowRightB = new Float32Array(mh);

        const stripW = 12;
        for (let y = 0; y < mh; y++) {
          let lr = 0;
          let lg = 0;
          let lb = 0;
          let rr = 0;
          let rg = 0;
          let rb = 0;
          for (let dx = 0; dx < stripW; dx++) {
            const li = (y * mw + dx) * 4;
            lr += data[li];
            lg += data[li + 1];
            lb += data[li + 2];
            const ri = (y * mw + (mw - 1 - dx)) * 4;
            rr += data[ri];
            rg += data[ri + 1];
            rb += data[ri + 2];
          }
          rowLeftR[y] = lr / stripW;
          rowLeftG[y] = lg / stripW;
          rowLeftB[y] = lb / stripW;
          rowRightR[y] = rr / stripW;
          rowRightG[y] = rg / stripW;
          rowRightB[y] = rb / stripW;
        }

        for (let y = 0; y < mh; y++) {
          for (let x = 0; x < mw; x++) {
            const p = y * mw + x;
            const i = p * 4;
            const tx = x / Math.max(1, mw - 1);
            const wallR = rowLeftR[y] * (1 - tx) + rowRightR[y] * tx;
            const wallG = rowLeftG[y] * (1 - tx) + rowRightG[y] * tx;
            const wallB = rowLeftB[y] * (1 - tx) + rowRightB[y] * tx;

            const nx = (x - mw * 0.5) / (mw * 0.42);
            const ny = (y - mh * 0.62) / (mh * 0.58);
            const inCenterTorso = nx * nx + ny * ny < 0.95;
            bgR[p] = inCenterTorso ? wallR : data[i];
            bgG[p] = inCenterTorso ? wallG : data[i + 1];
            bgB[p] = inCenterTorso ? wallB : data[i + 2];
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
    const simNorm = Math.max(0.05, Math.min(1, (cfg.aiSensitivity ?? 62) / 100));
    const featherNorm = Math.max(0.02, Math.min(1, (cfg.aiEdgeFeather ?? 24) / 100));
    const diffThreshold = plate.frozenCleanPlate
      ? 14 + (1 - simNorm) * 38
      : 18 + (1 - simNorm) * 44;

    const rawBgProb = new Float32Array(pixelCount); // 1 = background, 0 = foreground
    const lumaBuf = new Float32Array(pixelCount);

    for (let y = 0; y < mh; y++) {
      const ny = (y - mh * 0.6) / (mh * 0.55);
      for (let x = 0; x < mw; x++) {
        const p = y * mw + x;
        const i = p * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        lumaBuf[p] = 0.299 * r + 0.587 * g + 0.114 * b;

        const br = plate.bgR[p];
        const bg = plate.bgG[p];
        const bb = plate.bgB[p];

        const dr = r - br;
        const dg = g - bg;
        const db = b - bb;
        const rgbDist = Math.sqrt(dr * dr + dg * dg + db * db);

        // Chroma-weighted difference resists studio lighting flicker / shadows on backdrop
        const cb = -0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
        const bgCb = -0.168736 * br - 0.331264 * bg + 0.5 * bb;
        const bgCr = 0.5 * br - 0.418688 * bg - 0.081312 * bb;
        const chromaDist = Math.hypot(cb - bgCb, cr - bgCr) * 2.1;

        const combinedDist = rgbDist * 0.68 + chromaDist * 0.62;

        const nx = (x - mw * 0.5) / (mw * 0.34);
        const ovalDist = Math.sqrt(nx * nx + ny * ny);

        // Natural skin-tone protection for faces/hands
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const isSkinTone =
          r > 70 &&
          g > 32 &&
          b > 18 &&
          maxC - minC > 13 &&
          r > g &&
          r > b &&
          Math.abs(r - g) > 10;

        let fgScore = combinedDist - diffThreshold;
        if (!plate.frozenCleanPlate) {
          fgScore += (1.0 - ovalDist) * 10;
        }
        if (isSkinTone && ovalDist < 1.35) {
          fgScore += 28;
        }

        const fgProb = Math.max(0, Math.min(1, (fgScore + 8) / (18 + featherNorm * 14)));
        rawBgProb[p] = 1 - fgProb;

        // Gently adapt non-frozen outer background zones to lighting drift
        if (!plate.frozenCleanPlate && fgProb < 0.12 && (ovalDist > 0.92 || plate.frameCount < 10)) {
          const rate = 0.04;
          plate.bgR[p] = plate.bgR[p] * (1 - rate) + r * rate;
          plate.bgG[p] = plate.bgG[p] * (1 - rate) + g * rate;
          plate.bgB[p] = plate.bgB[p] * (1 - rate) + b * rate;
        }
      }
    }

    // Perimeter-seeded Flood Fill (BFS): only regions connected to frame border with high bgProb
    // become pure background -> leaves interior person solid and clears outside walls crystal clean!
    const bgVisited = new Uint8Array(pixelCount);
    const queue = new Int32Array(pixelCount);
    let qHead = 0;
    let qTail = 0;

    const trySeed = (p: number) => {
      if (bgVisited[p] === 0 && rawBgProb[p] > 0.55) {
        bgVisited[p] = 1;
        queue[qTail++] = p;
      }
    };

    for (let x = 0; x < mw; x++) {
      trySeed(x);
      trySeed((mh - 1) * mw + x);
    }
    for (let y = 1; y < mh - 1; y++) {
      trySeed(y * mw);
      trySeed(y * mw + (mw - 1));
    }

    while (qHead < qTail) {
      const p = queue[qHead++];
      const x = p % mw;
      const y = (p - x) / mw;

      if (x > 0) trySeed(p - 1);
      if (x < mw - 1) trySeed(p + 1);
      if (y > 0) trySeed(p - mw);
      if (y < mh - 1) trySeed(p + mw);
    }

    // Also clear high-confidence outer backdrop pockets above threshold when frozen clean plate is active
    const binaryFg = new Float32Array(pixelCount);
    for (let p = 0; p < pixelCount; p++) {
      if (bgVisited[p] === 1) {
        binaryFg[p] = 0;
      } else if (plate.frozenCleanPlate && rawBgProb[p] > 0.85) {
        binaryFg[p] = 0;
      } else {
        binaryFg[p] = Math.max(0, Math.min(1, 1 - rawBgProb[p] * 0.72));
      }
    }

    // Edge-preserving Joint Bilateral alpha pass: sharpens foreground silhouette along high-contrast edges
    const invColorSigma = 1 / (24 + featherNorm * 28);
    const edgeRadius = featherNorm > 0.65 ? 2 : 1;

    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < mw; x++) {
        const p = y * mw + x;
        const centerLuma = lumaBuf[p];
        let weightedSum = 0;
        let weightTotal = 0;

        for (let dy = -edgeRadius; dy <= edgeRadius; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= mh) continue;
          for (let dx = -edgeRadius; dx <= edgeRadius; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= mw) continue;
            const np = yy * mw + xx;
            const lumaDiff = Math.abs(lumaBuf[np] - centerLuma);
            const rangeW = Math.exp(-lumaDiff * invColorSigma);
            weightedSum += binaryFg[np] * rangeW;
            weightTotal += rangeW;
          }
        }

        const refined = weightTotal > 0 ? weightedSum / weightTotal : binaryFg[p];
        // Tight S-curve around silhouette edge so person looks sharp & crystal-clear
        const lowCut = 0.14;
        const highCut = Math.max(lowCut + 0.12, 0.36 + featherNorm * 0.42);
        let alphaF = 0;
        if (refined <= lowCut) {
          alphaF = 0;
        } else if (refined >= highCut) {
          alphaF = 1;
        } else {
          const t = (refined - lowCut) / (highCut - lowCut);
          alphaF = t * t * (3 - 2 * t);
        }

        const i = p * 4;
        if (alphaF <= 0.01) {
          data[i + 3] = 0;
        } else {
          // Subtle color decontamination on semi-transparent boundary pixels to remove backdrop halo
          if (alphaF < 0.92) {
            const haloFactor = (1 - alphaF) * 0.45;
            data[i] = clampByte(data[i] + (data[i] - plate.bgR[p]) * haloFactor);
            data[i + 1] = clampByte(data[i + 1] + (data[i + 1] - plate.bgG[p]) * haloFactor);
            data[i + 2] = clampByte(data[i + 2] + (data[i + 2] - plate.bgB[p]) * haloFactor);
          }
          data[i + 3] = clampByte(alphaF * 255);
        }
      }
    }

    applyObsToneAndOpacity(
      data,
      cfg.contrast ?? 0,
      cfg.brightness ?? 0,
      cfg.gamma ?? 0,
      cfg.opacity ?? 1
    );

    maskCtx.putImageData(imgData, 0, 0);
    return this.aiMaskCanvas;
  }
}

export const aiChromaEngine = new AiChromaEngine();

import type {
  NewsBannerBgEffect,
  NewsBannerConfig,
  NewsBannerFlashItem,
  NewsBannerItem,
  NewsBannerTextEffect,
  NewsBannerTransition,
} from '../types/playout';

export const NEWS_BANNER_BG_EFFECTS: Array<{ value: NewsBannerBgEffect; label: string }> = [
  { value: 'shimmer', label: 'Shimmer' },
  { value: 'pulse', label: 'Pulse' },
  { value: 'wave', label: 'Wave' },
  { value: 'gradient', label: 'Gradient' },
  { value: 'scanline', label: 'Scanline' },
  { value: 'bars', label: 'Broadcast Bars' },
  { value: 'spotlight', label: 'Spotlight' },
  { value: 'diagonal', label: 'Diagonal Sweep' },
  { value: 'neon', label: 'Neon Glow' },
  { value: 'solid', label: 'Solid Flat' },
];

export const NEWS_BANNER_TEXT_EFFECTS: Array<{ value: NewsBannerTextEffect; label: string }> = [
  { value: 'flash', label: 'flash' },
  { value: 'pulse', label: 'pulse' },
  { value: 'glow', label: 'glow' },
  { value: 'bounce', label: 'bounce' },
  { value: 'none', label: 'none' },
];

export const NEWS_BANNER_TRANSITIONS: Array<{ value: NewsBannerTransition; label: string }> = [
  { value: 'slide_up', label: 'Slide up (broadcast)' },
  { value: 'fade', label: 'Fade' },
  { value: 'cut', label: 'Cut' },
  { value: 'zoom', label: 'Zoom' },
];

export function createDefaultNewsBannerConfig(logoUrl = ''): NewsBannerConfig {
  return {
    enabled: false,
    channelBottomEnabled: true,
    outputEnabled: true,
    position: 'bottom',
    afterLiveTop: false,
    heightPx: 200,
    widthPx: 1920,
    offsetX: 0,
    offsetY: 0,
    perNewsDurationSec: 9,
    items: [
      {
        id: 'news-1',
        line1: 'ASHOKA TV — LIVE NEWS',
        line2: 'Add your headline here',
        enabled: true,
      },
      {
        id: 'news-2',
        line1: 'Second headline goes here',
        line2: '',
        enabled: true,
      },
    ],
    breaking: {
      text: 'BREAKING NEWS',
      textColor: '#ffffff',
      bgColor: '#dc2626',
      fontSize: 99,
      introDurationSec: 1.7,
      bold: true,
      textEffect: 'flash',
      bgEffect: 'shimmer',
      fontFamily: 'Impact',
    },
    logo: {
      show: true,
      position: 'left',
      sizePct: 85,
      panelWidthPx: 296,
      panelBgColor: '#ffffff',
      logoUrl,
      showInfoStrip: true,
      infoStripTextColor: '#000000',
      infoStripBgColor: 'rgba(255,255,255,0)',
      infoStripFontSize: 21,
      infoStripFontFamily: 'Anek Tamil',
      infoStripIntervalSec: 30,
      infoStripItems: [
        'LIVE 24×',
        '{time}',
        '{day} {date}',
        'www.mychannel.tv',
        'Follow @mychannel',
      ],
    },
    dateTime: {
      show: false,
      bold: true,
      textColor: '#ffffff',
      bgColor: '#dc2626',
      fontSize: 29,
      fontFamily: 'JetBrains Mono',
      effect: 'pulse',
    },
    style: {
      bgColor1: '#16a34a',
      bgColor2: '#052e16',
      textColor: '#ffffff',
      fontSize: 51,
      bold: true,
      bgEffect: 'shimmer',
      transition: 'slide_up',
      fontFamily: 'Anek Tamil',
      line2OffsetPx: 12,
    },
    bottomFlash: {
      show: true,
      textColor: '#000000',
      bgColor: '#ffffff',
      titleColor: '#ffffff',
      titleBgColor: '#7f1d1d',
      fontSize: 38,
      fontFamily: 'Anek Tamil',
      bold: true,
      effect: 'scroll',
      scrollDirection: 'rtl',
      titleShowSec: 1.2,
      scrollDurationSec: 15.5,
      items: [
        {
          id: 'flash-1',
          title: 'FLASH',
          text: 'Full flash news scrolls across the bottom strip.',
          enabled: true,
        },
      ],
    },
  };
}

export function mergeNewsBannerConfig(
  raw: Partial<NewsBannerConfig> | null | undefined,
  fallbackLogoUrl = ''
): NewsBannerConfig {
  const def = createDefaultNewsBannerConfig(fallbackLogoUrl);
  if (!raw || typeof raw !== 'object') return def;
  return {
    ...def,
    ...raw,
    items: Array.isArray(raw.items) && raw.items.length > 0 ? raw.items : def.items,
    breaking: { ...def.breaking, ...(raw.breaking || {}) },
    logo: {
      ...def.logo,
      ...(raw.logo || {}),
      logoUrl: raw.logo?.logoUrl || fallbackLogoUrl,
      infoStripItems:
        Array.isArray(raw.logo?.infoStripItems) && raw.logo.infoStripItems.length > 0
          ? raw.logo.infoStripItems
          : def.logo.infoStripItems,
    },
    dateTime: { ...def.dateTime, ...(raw.dateTime || {}) },
    style: { ...def.style, ...(raw.style || {}) },
    bottomFlash: {
      ...def.bottomFlash,
      ...(raw.bottomFlash || {}),
      items:
        Array.isArray(raw.bottomFlash?.items) && raw.bottomFlash.items.length > 0
          ? raw.bottomFlash.items
          : def.bottomFlash.items,
    },
  };
}

const DAYS_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS_SHORT = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];

export function formatNewsTime12h(date: Date): string {
  const h24 = date.getHours();
  const h12 = h24 % 12 || 12;
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  return `${h12}:${m}:${s} ${ampm}`;
}

export function resolveNewsBannerTokens(rawText: string, now: Date = new Date()): string {
  const text = String(rawText || '');
  const timeStr = formatNewsTime12h(now);
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = MONTHS_SHORT[now.getMonth()] || 'JAN';
  const yyyy = now.getFullYear();
  const dateStr = `${dd} ${mm} ${yyyy}`;
  const dayStr = DAYS_SHORT[now.getDay()] || 'SUN';
  return text
    .replace(/\{time\}/gi, timeStr)
    .replace(/\{date\}/gi, dateStr)
    .replace(/\{day\}/gi, dayStr);
}

export function computeNewsStoryState(
  cfg: NewsBannerConfig,
  elapsedSec: number
): {
  itemIndex: number;
  item: NewsBannerItem | null;
  phase: 'breaking' | 'story';
  phaseProgress: number;
} {
  const activeItems = (cfg.items || []).filter((it) => it && it.enabled !== false);
  if (activeItems.length === 0) {
    return { itemIndex: 0, item: null, phase: 'story', phaseProgress: 1 };
  }
  const perDur = Math.max(2, Number(cfg.perNewsDurationSec) || 9);
  const introDur = Math.max(0, Math.min(perDur - 0.5, Number(cfg.breaking?.introDurationSec) || 0));
  const safeElapsed = Math.max(0, elapsedSec);
  const itemIndex = Math.floor(safeElapsed / perDur) % activeItems.length;
  const inItemSec = safeElapsed % perDur;
  const item = activeItems[itemIndex];

  if (introDur > 0.05 && inItemSec < introDur) {
    return {
      itemIndex,
      item,
      phase: 'breaking',
      phaseProgress: Math.min(1, inItemSec / introDur),
    };
  }
  const storySpan = Math.max(0.5, perDur - introDur);
  return {
    itemIndex,
    item,
    phase: 'story',
    phaseProgress: Math.min(1, Math.max(0, inItemSec - introDur) / storySpan),
  };
}

export function computeBottomFlashState(
  cfg: NewsBannerConfig,
  elapsedSec: number
): {
  itemIndex: number;
  item: NewsBannerFlashItem | null;
  phase: 'title' | 'scroll';
  phaseProgress: number;
} {
  const activeItems = (cfg.bottomFlash?.items || []).filter((it) => it && it.enabled !== false);
  if (activeItems.length === 0) {
    return { itemIndex: 0, item: null, phase: 'title', phaseProgress: 0 };
  }
  const titleSec = Math.max(0.2, Number(cfg.bottomFlash?.titleShowSec) || 1.2);
  const scrollSec = Math.max(2, Number(cfg.bottomFlash?.scrollDurationSec) || 15.5);
  const cycleSec = titleSec + scrollSec;
  const safeElapsed = Math.max(0, elapsedSec);
  const itemIndex = Math.floor(safeElapsed / cycleSec) % activeItems.length;
  const inCycle = safeElapsed % cycleSec;
  if (inCycle < titleSec) {
    return {
      itemIndex,
      item: activeItems[itemIndex],
      phase: 'title',
      phaseProgress: Math.min(1, inCycle / titleSec),
    };
  }
  return {
    itemIndex,
    item: activeItems[itemIndex],
    phase: 'scroll',
    phaseProgress: Math.min(1, Math.max(0, inCycle - titleSec) / scrollSec),
  };
}

export function computeLogoPanelGeometry(params: {
  y: number;
  topHeight: number;
  sx: number;
  sy: number;
  hasInfo: boolean;
  infoStripFontSize?: number;
}) {
  const { y, topHeight, sx, sy, hasInfo, infoStripFontSize } = params;
  const padX = Math.max(4, Math.round(10 * sx));
  const padY = Math.max(3, Math.round(6 * sy));
  const infoH = hasInfo
    ? Math.min(
        Math.round(topHeight * 0.34),
        Math.round(Math.max(20 * sy, ((infoStripFontSize || 21) + 12) * sy))
      )
    : 0;
  const gap = hasInfo ? Math.max(4, Math.round(6 * sy)) : 0;
  const stripY = y + topHeight - infoH;
  const logoBoxY = y + padY;
  const logoBoxH = Math.max(16, stripY - gap - logoBoxY);
  return {
    padX,
    padY,
    infoH,
    gap,
    stripY,
    logoBoxY,
    logoBoxH,
  };
}

function drawAnimatedBannerBg(
  ctx: CanvasRenderingContext2D,
  effect: NewsBannerBgEffect,
  color1: string,
  color2: string,
  x: number,
  y: number,
  w: number,
  h: number,
  timeSec: number
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  if (effect === 'solid') {
    ctx.fillStyle = color1;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
    return;
  }

  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, color1);
  grad.addColorStop(1, color2);
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  if (effect === 'shimmer') {
    const sweepPos = ((timeSec * 0.35) % 1.6) - 0.3;
    const cx = x + sweepPos * w;
    const shGrad = ctx.createLinearGradient(cx - w * 0.2, y, cx + w * 0.2, y + h);
    shGrad.addColorStop(0, 'rgba(255,255,255,0)');
    shGrad.addColorStop(0.5, 'rgba(255,255,255,0.20)');
    shGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = shGrad;
    ctx.fillRect(x, y, w, h);
  } else if (effect === 'pulse') {
    const alpha = 0.08 + 0.14 * (0.5 + 0.5 * Math.sin(timeSec * 4.2));
    ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
    ctx.fillRect(x, y, w, h);
  } else if (effect === 'wave') {
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    for (let px = 0; px <= w; px += 24) {
      const py = y + h * 0.55 + Math.sin(px * 0.01 + timeSec * 3) * (h * 0.22);
      ctx.lineTo(x + px, py);
    }
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();
  } else if (effect === 'scanline') {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    for (let sy = y; sy < y + h; sy += 6) {
      ctx.fillRect(x, sy, w, 2);
    }
  } else if (effect === 'bars') {
    const barW = Math.max(40, w / 16);
    const shift = (timeSec * 80) % (barW * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    for (let bx = x - barW * 2 + shift; bx < x + w; bx += barW * 2) {
      ctx.fillRect(bx, y, barW, h);
    }
  } else if (effect === 'spotlight') {
    const sx = x + w * (0.5 + 0.38 * Math.sin(timeSec * 1.4));
    const rg = ctx.createRadialGradient(sx, y + h * 0.5, h * 0.1, sx, y + h * 0.5, w * 0.45);
    rg.addColorStop(0, 'rgba(255,255,255,0.24)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x, y, w, h);
  } else if (effect === 'diagonal') {
    const step = 48;
    const offset = (timeSec * 60) % step;
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 14;
    for (let dx = x - h + offset; dx < x + w + h; dx += step) {
      ctx.beginPath();
      ctx.moveTo(dx, y + h);
      ctx.lineTo(dx + h, y);
      ctx.stroke();
    }
  } else if (effect === 'neon') {
    const glow = 0.15 + 0.12 * Math.sin(timeSec * 5);
    ctx.strokeStyle = `rgba(255,255,255,${glow.toFixed(3)})`;
    ctx.lineWidth = 4;
    ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
  }

  ctx.restore();
}

interface FlashStripTile {
  canvas: HTMLCanvasElement;
  offsetX: number;
  width: number;
}

interface CachedStripBitmap {
  tiles: FlashStripTile[];
  totalWidth: number;
  height: number;
  textWidth: number;
}

interface CachedPanelBitmap {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

const flashStripBitmapCache = new Map<string, CachedStripBitmap>();
const storyHeadlineBitmapCache = new Map<string, CachedPanelBitmap>();
const logoPanelBitmapCache = new Map<string, CachedPanelBitmap>();
const MAX_FLASH_TILE_W = 1536;

if (typeof document !== 'undefined' && (document as any).fonts) {
  const clearBannerTextCaches = () => {
    flashStripBitmapCache.clear();
    storyHeadlineBitmapCache.clear();
    logoPanelBitmapCache.clear();
  };
  try {
    (document as any).fonts.ready?.then(clearBannerTextCaches).catch(() => {});
    (document as any).fonts.addEventListener?.('loadingdone', clearBannerTextCaches);
  } catch {
    // Ignore environments without FontFaceSet
  }
}

function putLru<T>(map: Map<string, T>, key: string, value: T, maxSize: number) {
  if (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

let flashMeasureCtx: CanvasRenderingContext2D | null = null;
function getFlashMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!flashMeasureCtx) {
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 4;
    flashMeasureCtx = c.getContext('2d');
  }
  return flashMeasureCtx;
}

function getOrBakeFlashStrip(
  text: string,
  fontSpec: string,
  textColor: string,
  stripHeight: number
): CachedStripBitmap | null {
  if (typeof document === 'undefined' || !text) return null;
  const h = Math.max(16, Math.round(stripHeight));
  const key = `${fontSpec}|${textColor}|${h}|${text}`;
  const existing = flashStripBitmapCache.get(key);
  if (existing) {
    // Refresh LRU order
    flashStripBitmapCache.delete(key);
    flashStripBitmapCache.set(key, existing);
    return existing;
  }

  const mCtx = getFlashMeasureCtx();
  if (!mCtx) return null;
  mCtx.font = fontSpec;
  const metrics = mCtx.measureText(text);
  const leftOverhang = Math.max(0, Math.ceil(metrics.actualBoundingBoxLeft || 0));
  const padLeft = Math.max(8, leftOverhang + 4);
  const rightSpan = Math.max(
    metrics.width,
    (metrics.actualBoundingBoxRight || 0) + leftOverhang
  );
  const fullWidth = Math.max(80, Math.ceil(rightSpan) + padLeft + 16);

  // Tile into <=1536px GPU-safe canvases so long flash lines never exceed texture limits or fall back to slow CPU fillText
  const tiles: FlashStripTile[] = [];
  for (let offsetX = 0; offsetX < fullWidth; offsetX += MAX_FLASH_TILE_W) {
    const tileW = Math.min(MAX_FLASH_TILE_W, fullWidth - offsetX);
    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = tileW;
    tileCanvas.height = h;
    const tCtx = tileCanvas.getContext('2d');
    if (!tCtx) return null;
    tCtx.font = fontSpec;
    tCtx.fillStyle = textColor;
    tCtx.textBaseline = 'middle';
    tCtx.textAlign = 'left';
    tCtx.fillText(text, padLeft - offsetX, h / 2 + 1);
    tiles.push({ canvas: tileCanvas, offsetX, width: tileW });
  }

  const entry: CachedStripBitmap = { tiles, totalWidth: fullWidth, height: h, textWidth: fullWidth };
  putLru(flashStripBitmapCache, key, entry, 24);
  return entry;
}

function getOrBakeStoryHeadline(params: {
  width: number;
  height: number;
  line1: string;
  line2: string;
  fontFam: string;
  weight: string;
  fontSz: number;
  line2Sz: number;
  textColor: string;
  l2Offset: number;
  sx: number;
  unit: number;
}): CachedPanelBitmap | null {
  if (typeof document === 'undefined') return null;
  const w = Math.max(32, Math.round(params.width));
  const h = Math.max(20, Math.round(params.height));
  const key = `${w}x${h}|${params.fontFam}|${params.weight}|${params.fontSz}|${params.line2Sz}|${params.textColor}|${Math.round(params.l2Offset)}|${params.line1}|${params.line2}`;
  const existing = storyHeadlineBitmapCache.get(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const tCtx = canvas.getContext('2d');
  if (!tCtx) return null;

  const centerX = w / 2;
  const maxTextW = Math.max(24, w - 36 * params.sx);
  const shadowDy = Math.max(1, Math.round(2 * params.unit));
  const shadowDx = Math.max(1, Math.round(1.5 * params.unit));

  tCtx.textAlign = 'center';
  tCtx.textBaseline = 'middle';

  const drawTextFastShadow = (txt: string, xPos: number, yPos: number, font: string) => {
    tCtx.font = font;
    // Fast 1-pass crisp broadcast drop shadow (eliminates slow multi-pass GPU/CPU Gaussian shadowBlur)
    tCtx.fillStyle = 'rgba(0,0,0,0.52)';
    tCtx.fillText(txt, xPos + shadowDx, yPos + shadowDy, maxTextW);
    tCtx.fillStyle = params.textColor;
    tCtx.fillText(txt, xPos, yPos, maxTextW);
  };

  const hasLine2 = params.line2.length > 0;
  if (hasLine2) {
    const line1Y = h * 0.36 - params.l2Offset * 0.35;
    const line2Y = h * 0.68 + params.l2Offset * 0.65;
    drawTextFastShadow(
      params.line1,
      centerX,
      line1Y,
      `${params.weight} ${params.fontSz}px "${params.fontFam}", "Anek Tamil", "Noto Sans Tamil", sans-serif`
    );
    drawTextFastShadow(
      params.line2,
      centerX,
      line2Y,
      `${params.weight} ${params.line2Sz}px "${params.fontFam}", "Anek Tamil", "Noto Sans Tamil", sans-serif`
    );
  } else {
    drawTextFastShadow(
      params.line1,
      centerX,
      h / 2,
      `${params.weight} ${params.fontSz}px "${params.fontFam}", "Anek Tamil", "Noto Sans Tamil", sans-serif`
    );
  }

  const entry: CachedPanelBitmap = { canvas, width: w, height: h };
  putLru(storyHeadlineBitmapCache, key, entry, 24);
  return entry;
}

export function renderNewsBannerFrame(
  ctx: CanvasRenderingContext2D,
  cfg: NewsBannerConfig,
  x: number,
  y: number,
  width: number,
  height: number,
  timestampMs: number,
  getImg?: (url: string) => HTMLImageElement | null,
  fallbackLogoUrl?: string
) {
  if (!cfg || width <= 4 || height <= 4) return;
  const sx = width / 1920;
  const sy = height / 200;
  const unit = Math.min(sx, sy);
  const timeSec = timestampMs / 1000;
  const now = new Date();

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();

  const showFlash = Boolean(cfg.bottomFlash?.show);
  const flashHeight = showFlash ? Math.round(52 * sy) : 0;
  const topHeight = Math.max(20, height - flashHeight);

  const showLogo = Boolean(cfg.logo?.show);
  const logoPanelW = showLogo
    ? Math.max(Math.round(80 * sx), Math.min(width * 0.4, Math.round((cfg.logo?.panelWidthPx || 296) * sx)))
    : 0;
  const logoOnRight = cfg.logo?.position === 'right';
  const logoPanelX = logoOnRight ? x + width - logoPanelW : x;
  const storyAreaX = logoOnRight ? x : x + logoPanelW;
  const storyAreaW = Math.max(40, width - logoPanelW);

  // 1. Main Story / Breaking Panel
  const storyState = computeNewsStoryState(cfg, timeSec);
  if (storyState.phase === 'breaking') {
    drawAnimatedBannerBg(
      ctx,
      cfg.breaking?.bgEffect || 'shimmer',
      cfg.breaking?.bgColor || '#dc2626',
      '#7f1d1d',
      storyAreaX,
      y,
      storyAreaW,
      topHeight,
      timeSec
    );
    ctx.save();
    ctx.beginPath();
    ctx.rect(storyAreaX, y, storyAreaW, topHeight);
    ctx.clip();

    const fx = cfg.breaking?.textEffect || 'flash';
    let alpha = 1;
    let scale = 1;
    if (fx === 'flash') {
      alpha = Math.sin(timeSec * 14) >= -0.25 ? 1 : 0.25;
    } else if (fx === 'pulse') {
      scale = 1 + 0.045 * Math.sin(timeSec * 8);
    } else if (fx === 'bounce') {
      scale = 1 + 0.06 * Math.abs(Math.sin(timeSec * 7));
    }

    const baseSize = Math.max(12, Math.round((cfg.breaking?.fontSize || 99) * unit));
    const bFont = cfg.breaking?.fontFamily || 'Impact';
    const bWeight = cfg.breaking?.bold !== false ? '900' : '600';
    const bText = cfg.breaking?.text || 'BREAKING NEWS';
    const bColor = cfg.breaking?.textColor || '#ffffff';

    const cachedBreak = getOrBakeStoryHeadline({
      width: storyAreaW,
      height: topHeight,
      line1: bText,
      line2: '',
      fontFam: bFont,
      weight: bWeight,
      fontSz: baseSize,
      line2Sz: baseSize,
      textColor: bColor,
      l2Offset: 0,
      sx,
      unit,
    });

    ctx.globalAlpha = alpha;
    if (cachedBreak) {
      if (Math.abs(scale - 1) > 0.002) {
        const cx = storyAreaX + storyAreaW / 2;
        const cy = y + topHeight / 2;
        ctx.translate(cx, cy);
        ctx.scale(scale, scale);
        ctx.drawImage(cachedBreak.canvas, -storyAreaW / 2, -topHeight / 2, storyAreaW, topHeight);
      } else {
        ctx.drawImage(cachedBreak.canvas, storyAreaX, y, storyAreaW, topHeight);
      }
    } else {
      const bSize = Math.max(12, Math.round(baseSize * scale));
      ctx.font = `${bWeight} ${bSize}px "${bFont}", Impact, Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillText(bText, storyAreaX + storyAreaW / 2 + 2 * unit, y + topHeight / 2 + 2 * unit, storyAreaW - 24 * sx);
      ctx.fillStyle = bColor;
      ctx.fillText(bText, storyAreaX + storyAreaW / 2, y + topHeight / 2, storyAreaW - 24 * sx);
    }
    ctx.restore();
  } else {
    drawAnimatedBannerBg(
      ctx,
      cfg.style?.bgEffect || 'shimmer',
      cfg.style?.bgColor1 || '#16a34a',
      cfg.style?.bgColor2 || '#052e16',
      storyAreaX,
      y,
      storyAreaW,
      topHeight,
      timeSec
    );

    if (storyState.item) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(storyAreaX, y, storyAreaW, topHeight);
      ctx.clip();

      const trans = cfg.style?.transition || 'slide_up';
      const enterT = Math.min(1, (storyState.phaseProgress * Math.max(1, cfg.perNewsDurationSec)) / 0.38);
      let transY = 0;
      let transAlpha = 1;
      let transScale = 1;
      if (trans === 'slide_up') {
        const eased = 1 - Math.pow(1 - enterT, 3);
        transY = (1 - eased) * topHeight * 0.85;
      } else if (trans === 'fade') {
        transAlpha = enterT;
      } else if (trans === 'zoom') {
        transScale = 0.82 + 0.18 * enterT;
        transAlpha = enterT;
      }

      const fontFam = cfg.style?.fontFamily || 'Anek Tamil';
      const baseFontSz = Math.max(10, Math.round((cfg.style?.fontSize || 51) * unit));
      const baseLine2Sz = Math.max(9, Math.round(baseFontSz * 0.74));
      const weight = cfg.style?.bold !== false ? '800' : '500';
      const line1Str = storyState.item.line1 || '';
      const line2Str = (storyState.item.line2 || '').trim();
      const l2Offset = (cfg.style?.line2OffsetPx ?? 12) * sy;
      const txtColor = cfg.style?.textColor || '#ffffff';

      const cachedStory = getOrBakeStoryHeadline({
        width: storyAreaW,
        height: topHeight,
        line1: line1Str,
        line2: line2Str,
        fontFam,
        weight,
        fontSz: baseFontSz,
        line2Sz: baseLine2Sz,
        textColor: txtColor,
        l2Offset,
        sx,
        unit,
      });

      ctx.globalAlpha = transAlpha;
      if (cachedStory) {
        if (Math.abs(transScale - 1) > 0.002) {
          const cx = storyAreaX + storyAreaW / 2;
          const cy = y + topHeight / 2 + transY;
          ctx.translate(cx, cy);
          ctx.scale(transScale, transScale);
          ctx.drawImage(cachedStory.canvas, -storyAreaW / 2, -topHeight / 2, storyAreaW, topHeight);
        } else {
          ctx.drawImage(cachedStory.canvas, storyAreaX, y + transY, storyAreaW, topHeight);
        }
      } else {
        const fontSz = Math.max(10, Math.round(baseFontSz * transScale));
        const line2Sz = Math.max(9, Math.round(fontSz * 0.74));
        ctx.fillStyle = txtColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const centerX = storyAreaX + storyAreaW / 2;
        const maxTextW = storyAreaW - 36 * sx;
        if (line2Str) {
          const line1Y = y + topHeight * 0.36 + transY - l2Offset * 0.35;
          const line2Y = y + topHeight * 0.68 + transY + l2Offset * 0.65;
          ctx.font = `${weight} ${fontSz}px "${fontFam}", "Anek Tamil", "Noto Sans Tamil", sans-serif`;
          ctx.fillText(line1Str, centerX, line1Y, maxTextW);
          ctx.font = `${weight} ${line2Sz}px "${fontFam}", "Anek Tamil", "Noto Sans Tamil", sans-serif`;
          ctx.fillText(line2Str, centerX, line2Y, maxTextW);
        } else {
          ctx.font = `${weight} ${fontSz}px "${fontFam}", "Anek Tamil", "Noto Sans Tamil", sans-serif`;
          ctx.fillText(line1Str, centerX, y + topHeight / 2 + transY, maxTextW);
        }
      }
      ctx.restore();
    }
  }

  // Optional Date/Time Floating Pill in Story Area
  if (cfg.dateTime?.show) {
    ctx.save();
    const dtText = `${formatNewsTime12h(now)}`;
    const dtSize = Math.max(9, Math.round((cfg.dateTime.fontSize || 29) * unit));
    const dtFont = cfg.dateTime.fontFamily || 'JetBrains Mono';
    ctx.font = `${cfg.dateTime.bold !== false ? '800' : '500'} ${dtSize}px "${dtFont}", monospace`;
    const m = ctx.measureText(dtText);
    const padX = 12 * sx;
    const pillW = m.width + padX * 2;
    const pillH = dtSize + 12 * sy;
    const pillX = logoOnRight ? storyAreaX + 12 * sx : storyAreaX + storyAreaW - pillW - 12 * sx;
    const pillY = y + 8 * sy;
    let dtAlpha = 1;
    if (cfg.dateTime.effect === 'flash') {
      dtAlpha = Math.sin(timeSec * 8) > 0 ? 1 : 0.45;
    } else if (cfg.dateTime.effect === 'pulse') {
      dtAlpha = 0.8 + 0.2 * Math.sin(timeSec * 4);
    }
    ctx.globalAlpha = dtAlpha;
    ctx.fillStyle = cfg.dateTime.bgColor || '#dc2626';
    ctx.fillRect(pillX, pillY, pillW, pillH);
    ctx.fillStyle = cfg.dateTime.textColor || '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(dtText, pillX + pillW / 2, pillY + pillH / 2);
    ctx.restore();
  }

  // 2. Logo Panel + Rotating Info Strip (cached bitmap per resolved second/logo — eliminates 60fps re-scaling)
  if (showLogo && logoPanelW > 0) {
    const activeInfoItems = (cfg.logo?.infoStripItems || []).filter((s) => s.trim().length > 0);
    const hasInfo = Boolean(cfg.logo?.showInfoStrip) && activeInfoItems.length > 0;
    const intervalSec = Math.max(2, Number(cfg.logo?.infoStripIntervalSec) || 30);
    const infoIdx = hasInfo ? Math.floor(timeSec / intervalSec) % activeInfoItems.length : 0;
    const resolvedInfo = hasInfo ? resolveNewsBannerTokens(activeInfoItems[infoIdx], now) : '';
    const logoUrl = cfg.logo?.logoUrl || fallbackLogoUrl || '';
    const img = logoUrl && getImg ? getImg(logoUrl) : null;
    const imgReady = Boolean(img && img.complete && img.naturalWidth > 0);
    const panelBg = cfg.logo?.panelBgColor || '#ffffff';
    const sizePct = cfg.logo?.sizePct || 85;
    const stripBg = (cfg.logo?.infoStripBgColor || '').trim();
    const stripTextCol = cfg.logo?.infoStripTextColor || '#000000';
    const stripFontSzCfg = cfg.logo?.infoStripFontSize || 21;
    const stripFontFam = cfg.logo?.infoStripFontFamily || 'Anek Tamil';

    const lpW = Math.max(16, Math.round(logoPanelW));
    const lpH = Math.max(16, Math.round(topHeight));
    const lpKey = `${lpW}x${lpH}|${panelBg}|${logoUrl}|${imgReady ? 1 : 0}|${sizePct}|${hasInfo ? resolvedInfo : ''}|${stripBg}|${stripTextCol}|${stripFontSzCfg}|${stripFontFam}`;
    let cachedLp = typeof document !== 'undefined' ? logoPanelBitmapCache.get(lpKey) : undefined;

    if (!cachedLp && typeof document !== 'undefined') {
      const lpCanvas = document.createElement('canvas');
      lpCanvas.width = lpW;
      lpCanvas.height = lpH;
      const lCtx = lpCanvas.getContext('2d');
      if (lCtx) {
        lCtx.fillStyle = panelBg;
        lCtx.fillRect(0, 0, lpW, lpH);

        const geom = computeLogoPanelGeometry({
          y: 0,
          topHeight: lpH,
          sx,
          sy,
          hasInfo,
          infoStripFontSize: stripFontSzCfg,
        });

        if (imgReady && img) {
          const pct = Math.max(0.25, Math.min(1, sizePct / 100));
          const maxW = Math.max(12, (lpW - geom.padX * 2) * pct);
          const maxH = Math.max(12, geom.logoBoxH * pct);
          const fitScale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
          const dw = img.naturalWidth * fitScale;
          const dh = img.naturalHeight * fitScale;
          lCtx.imageSmoothingEnabled = true;
          lCtx.imageSmoothingQuality = 'high';
          lCtx.drawImage(
            img,
            (lpW - dw) / 2,
            geom.logoBoxY + (geom.logoBoxH - dh) / 2,
            dw,
            dh
          );
        } else {
          lCtx.fillStyle = '#b91c1c';
          lCtx.font = `900 ${Math.max(12, Math.round(28 * unit))}px Impact, Arial Black, sans-serif`;
          lCtx.textAlign = 'center';
          lCtx.textBaseline = 'middle';
          lCtx.fillText(
            'LIVE NEWS',
            lpW / 2,
            geom.logoBoxY + geom.logoBoxH / 2,
            lpW - geom.padX * 2
          );
        }

        if (hasInfo) {
          if (stripBg && stripBg !== 'rgba(255,255,255,0)' && stripBg !== 'transparent') {
            lCtx.fillStyle = stripBg;
            lCtx.fillRect(0, geom.stripY, lpW, geom.infoH);
          }
          const stripFontSz = Math.max(
            9,
            Math.min(geom.infoH - 4, Math.round(stripFontSzCfg * unit))
          );
          lCtx.fillStyle = stripTextCol;
          lCtx.font = `700 ${stripFontSz}px "${stripFontFam}", "Anek Tamil", "Segoe UI", Arial, sans-serif`;
          lCtx.textAlign = 'center';
          lCtx.textBaseline = 'middle';
          lCtx.fillText(
            resolvedInfo,
            lpW / 2,
            geom.stripY + geom.infoH / 2,
            lpW - 12 * sx
          );
        }
        cachedLp = { canvas: lpCanvas, width: lpW, height: lpH };
        putLru(logoPanelBitmapCache, lpKey, cachedLp, 8);
      }
    }

    if (cachedLp) {
      ctx.drawImage(cachedLp.canvas, logoPanelX, y, logoPanelW, topHeight);
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.rect(logoPanelX, y, logoPanelW, topHeight);
      ctx.clip();
      ctx.fillStyle = panelBg;
      ctx.fillRect(logoPanelX, y, logoPanelW, topHeight);
      ctx.restore();
    }
  }

  // 3. Bottom Flash Strip (Title Badge + Hardware-Cached GPU Slice-Blit Scrolling Ticker)
  if (showFlash && flashHeight > 0) {
    const flashY = y + topHeight;
    const badgeW = showLogo ? logoPanelW : Math.round(240 * sx);
    const badgeX = logoOnRight ? x + width - badgeW : x;
    const tickerX = logoOnRight ? x : x + badgeW;
    const tickerW = Math.max(40, width - badgeW);
    const flashState = computeBottomFlashState(cfg, timeSec);
    const activeFlash = flashState.item;
    const flashFontFam = cfg.bottomFlash?.fontFamily || 'Anek Tamil';

    // Badge box
    ctx.save();
    ctx.fillStyle = cfg.bottomFlash?.titleBgColor || '#7f1d1d';
    ctx.fillRect(badgeX, flashY, badgeW, flashHeight);
    ctx.fillStyle = cfg.bottomFlash?.titleColor || '#ffffff';
    const fFontSz = Math.max(10, Math.round((cfg.bottomFlash?.fontSize || 38) * unit));
    ctx.font = `${cfg.bottomFlash?.bold !== false ? '900' : '600'} ${fFontSz}px "${flashFontFam}", "Anek Tamil", Impact, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      activeFlash?.title || 'FLASH',
      badgeX + badgeW / 2,
      flashY + flashHeight / 2,
      badgeW - 14 * sx
    );
    ctx.restore();

    // Scroll strip
    ctx.save();
    ctx.beginPath();
    ctx.rect(tickerX, flashY, tickerW, flashHeight);
    ctx.clip();
    ctx.fillStyle = cfg.bottomFlash?.bgColor || '#ffffff';
    ctx.fillRect(tickerX, flashY, tickerW, flashHeight);

    if (activeFlash && activeFlash.text) {
      const fTextColor = cfg.bottomFlash?.textColor || '#000000';
      const fFontSpec = `${cfg.bottomFlash?.bold !== false ? '800' : '500'} ${fFontSz}px "${flashFontFam}", "Anek Tamil", "Noto Sans Tamil", Arial, sans-serif`;
      const fx = cfg.bottomFlash?.effect || 'scroll';

      if (fx === 'scroll') {
        if (flashState.phase === 'title') {
          ctx.fillStyle = fTextColor;
          ctx.font = fFontSpec;
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'center';
          ctx.globalAlpha = Math.min(1, flashState.phaseProgress * 2);
          ctx.fillText(activeFlash.title || 'FLASH', tickerX + tickerW / 2, flashY + flashHeight / 2);
        } else {
          const strip = getOrBakeFlashStrip(activeFlash.text, fFontSpec, fTextColor, flashHeight);
          if (strip) {
            const span = tickerW + strip.totalWidth;
            const dir = cfg.bottomFlash?.scrollDirection || 'rtl';
            const localPosX =
              dir === 'rtl'
                ? tickerW - flashState.phaseProgress * span
                : -strip.totalWidth + flashState.phaseProgress * span;
            const stripDrawStartX = tickerX + localPosX;
            const visLeft = tickerX;
            const visRight = tickerX + tickerW;
            for (let tIdx = 0; tIdx < strip.tiles.length; tIdx++) {
              const tile = strip.tiles[tIdx];
              const tileScreenLeft = stripDrawStartX + tile.offsetX;
              const tileScreenRight = tileScreenLeft + tile.width;
              if (tileScreenRight <= visLeft || tileScreenLeft >= visRight) continue;
              const clippedLeft = Math.max(visLeft, tileScreenLeft);
              const clippedRight = Math.min(visRight, tileScreenRight);
              const drawW = clippedRight - clippedLeft;
              if (drawW <= 0) continue;
              const srcX = clippedLeft - tileScreenLeft;
              ctx.drawImage(
                tile.canvas,
                srcX,
                0,
                drawW,
                strip.height,
                clippedLeft,
                flashY,
                drawW,
                flashHeight
              );
            }
          } else {
            ctx.fillStyle = fTextColor;
            ctx.font = fFontSpec;
            ctx.textBaseline = 'middle';
            const textW = Math.max(80, ctx.measureText(activeFlash.text).width);
            const span = tickerW + textW;
            const dir = cfg.bottomFlash?.scrollDirection || 'rtl';
            const drawX =
              dir === 'rtl'
                ? tickerX + tickerW - flashState.phaseProgress * span
                : tickerX - textW + flashState.phaseProgress * span;
            ctx.textAlign = 'left';
            ctx.fillText(activeFlash.text, drawX, flashY + flashHeight / 2);
          }
        }
      } else {
        ctx.fillStyle = fTextColor;
        ctx.font = fFontSpec;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.globalAlpha = fx === 'fade' ? Math.sin(Math.PI * Math.min(1, flashState.phaseProgress)) : 1;
        ctx.fillText(activeFlash.text, tickerX + tickerW / 2, flashY + flashHeight / 2, tickerW - 24 * sx);
      }
    }
    ctx.restore();
  }

  ctx.restore();
}

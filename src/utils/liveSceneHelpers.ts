import type { ChromaKeyConfig, LiveSceneConfig, LiveSceneLayer, LiveSceneLayerType } from '../types/playout';

export type SceneZOrderAction = 'top' | 'front' | 'up' | 'down' | 'back' | 'bottom';

export const DEFAULT_CHROMA_KEY_CONFIG: ChromaKeyConfig = {
  enabled: false,
  mode: 'color',
  color: '#00b140',
  similarity: 38,
  smoothness: 16,
  spill: 38,
  aiSensitivity: 52,
  aiEdgeFeather: 30,
};

export function createDefaultSceneLayer(
  type: LiveSceneLayerType,
  opts?: { id?: string; name?: string; zIndex?: number; deviceId?: string }
): LiveSceneLayer {
  const id = opts?.id || `layer-${type}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const isPiP = type === 'browser' || type === 'call';
  const defaultNames: Record<LiveSceneLayerType, string> = {
    camera: 'Camera / USB HDMI',
    video: 'Video Playlist',
    image: 'Image Graphic',
    slideshow: 'Image Slideshow',
    browser: 'Browser Input',
    call: 'Call / Window Share',
  };
  return {
    id,
    type,
    name: opts?.name || defaultNames[type],
    enabled: true,
    zIndex: opts?.zIndex ?? 0,
    x: isPiP ? 1240 : 0,
    y: isPiP ? 60 : 0,
    width: isPiP ? 640 : 1920,
    height: isPiP ? 360 : 1080,
    opacity: 1,
    fitMode: type === 'camera' || type === 'video' ? 'cover' : 'contain',
    cropTop: 0,
    cropBottom: 0,
    cropLeft: 0,
    cropRight: 0,
    deviceId: opts?.deviceId,
    loop: true,
    intervalSec: 5,
    muted: type !== 'camera',
    volume: 100,
    playlistItems: [],
    browserUrl: type === 'browser' ? 'https://example.com' : undefined,
    chromaKey: { ...DEFAULT_CHROMA_KEY_CONFIG },
  };
}

export function createDefaultLiveSceneConfig(cameraDeviceId?: string): LiveSceneConfig {
  return {
    id: 'live-scene-main',
    name: 'Live Camera + CG Scene',
    backgroundColor: '#04070d',
    layers: [
      createDefaultSceneLayer('camera', {
        id: 'layer-camera-primary',
        name: 'Camera / USB HDMI',
        zIndex: 0,
        deviceId: cameraDeviceId,
      }),
    ],
    cgOverlayMode: 'all',
    updatedAt: Date.now(),
  };
}

/**
 * Reorders layers in scene stack.
 * Lowest zIndex (0) = Back / Bottom (background), highest zIndex (N-1) = Top / Front (foreground).
 */
export function reorderSceneLayer(
  layers: LiveSceneLayer[],
  layerId: string,
  action: SceneZOrderAction
): LiveSceneLayer[] {
  const sorted = [...layers].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  const idx = sorted.findIndex((l) => l.id === layerId);
  if (idx < 0) return sorted;

  const [item] = sorted.splice(idx, 1);
  if (action === 'top' || action === 'front') {
    sorted.push(item);
  } else if (action === 'bottom' || action === 'back') {
    sorted.unshift(item);
  } else if (action === 'up') {
    const nextIdx = Math.min(sorted.length, idx + 1);
    sorted.splice(nextIdx, 0, item);
  } else if (action === 'down') {
    const nextIdx = Math.max(0, idx - 1);
    sorted.splice(nextIdx, 0, item);
  }

  return sorted.map((layer, zIdx) => ({ ...layer, zIndex: zIdx }));
}

export function clampCropPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(45, Math.round(value)));
}

/**
 * Validates user-supplied browser source URLs to http:// or https:// only (rejects javascript:/data:/file:).
 */
export function sanitizeHttpBrowserUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const withProto = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProto);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export interface ChromaHistoryEntry {
  layerId: string;
  chromaKey: ChromaKeyConfig;
  label: string;
}

export function createClearedChromaKeyConfig(): ChromaKeyConfig {
  return { ...DEFAULT_CHROMA_KEY_CONFIG, enabled: false };
}

export function pushChromaHistory(
  stack: ChromaHistoryEntry[],
  entry: ChromaHistoryEntry,
  maxEntries = 30
): ChromaHistoryEntry[] {
  const cloned: ChromaHistoryEntry = {
    layerId: entry.layerId,
    chromaKey: { ...DEFAULT_CHROMA_KEY_CONFIG, ...(entry.chromaKey || {}) },
    label: entry.label,
  };
  const next = [...stack, cloned];
  return next.length > maxEntries ? next.slice(next.length - maxEntries) : next;
}

export function popChromaHistory(
  stack: ChromaHistoryEntry[],
  layerId?: string
): { entry: ChromaHistoryEntry | null; nextStack: ChromaHistoryEntry[] } {
  if (!stack.length) return { entry: null, nextStack: stack };
  if (!layerId) {
    return {
      entry: stack[stack.length - 1],
      nextStack: stack.slice(0, -1),
    };
  }
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i].layerId === layerId) {
      return {
        entry: stack[i],
        nextStack: [...stack.slice(0, i), ...stack.slice(i + 1)],
      };
    }
  }
  return { entry: null, nextStack: stack };
}

export type ChromaFieldResetKey =
  | 'color'
  | 'similarity'
  | 'smoothness'
  | 'spill'
  | 'aiSensitivity'
  | 'aiEdgeFeather'
  | 'all';

export function cloneChromaKeyConfig(cfg?: Partial<ChromaKeyConfig> | null): ChromaKeyConfig {
  return {
    ...DEFAULT_CHROMA_KEY_CONFIG,
    ...(cfg || {}),
  };
}

export function resetChromaField(
  cfg: Partial<ChromaKeyConfig> | null | undefined,
  field: ChromaFieldResetKey
): ChromaKeyConfig {
  const base = cloneChromaKeyConfig(cfg);
  if (field === 'all') {
    return {
      ...DEFAULT_CHROMA_KEY_CONFIG,
      enabled: base.enabled,
      mode: base.mode,
    };
  }
  if (field === 'color') {
    return { ...base, color: DEFAULT_CHROMA_KEY_CONFIG.color };
  }
  if (field === 'similarity') {
    return { ...base, similarity: DEFAULT_CHROMA_KEY_CONFIG.similarity };
  }
  if (field === 'smoothness') {
    return { ...base, smoothness: DEFAULT_CHROMA_KEY_CONFIG.smoothness };
  }
  if (field === 'spill') {
    return { ...base, spill: DEFAULT_CHROMA_KEY_CONFIG.spill };
  }
  if (field === 'aiSensitivity') {
    return { ...base, aiSensitivity: DEFAULT_CHROMA_KEY_CONFIG.aiSensitivity };
  }
  return { ...base, aiEdgeFeather: DEFAULT_CHROMA_KEY_CONFIG.aiEdgeFeather };
}



import type {
  MediaCompatibilityStatus,
  MediaPlaybackStrategy,
  MediaProbeMetadata,
  OutputScalingPreset,
  PlaylistItem,
  VideoEngineSettings,
} from '../../types/playout';

export interface ClientEngineCapabilities {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  vlcAvailable?: boolean;
  vlcPath?: string;
  vlcVersion?: string;
  mediaBackends?: ('ffmpeg' | 'vlc')[];
  supportedFormatsCount?: number;
  hardwareEncoders: string[];
  preferredEncoder: string;
  decoders: Record<string, boolean>;
  cpuCores: number;
  totalMemoryMb: number;
  freeMemoryMb: number;
  activeFfmpegProcesses?: number;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${bytes} B`;
}

export function getResolutionBadgeLabel(info?: MediaProbeMetadata): string {
  if (!info) return '';
  if (info.resolutionLabel) return info.resolutionLabel;
  const w = info.width || 0;
  const h = info.height || 0;
  const maxDim = Math.max(w, h);
  const minDim = Math.min(w, h);
  if (maxDim >= 3800 || minDim >= 2100) return '4K UHD';
  if (maxDim >= 2500 || minDim >= 1400) return '2K QHD';
  if (maxDim >= 1900 || minDim >= 1060) return 'FHD 1080p';
  if (maxDim >= 1260 || minDim >= 700) return 'HD 720p';
  if (maxDim > 0) return `SD ${w}x${h}`;
  return '';
}

export function getCompatibilityBadgeMeta(status?: MediaCompatibilityStatus): {
  label: string;
  tone: 'emerald' | 'amber' | 'sky' | 'rose' | 'zinc';
} {
  switch (status) {
    case 'ready':
      return { label: 'Ready', tone: 'emerald' };
    case 'processing':
      return { label: 'Processing', tone: 'sky' };
    case 'converting':
      return { label: 'Converting', tone: 'amber' };
    case 'unsupported':
      return { label: 'FFmpeg Stream', tone: 'amber' };
    case 'error':
      return { label: 'Error', tone: 'rose' };
    case 'missing':
      return { label: 'Missing', tone: 'rose' };
    default:
      return { label: 'Ready', tone: 'zinc' };
  }
}

export function inferStrategyFromUrl(url: string, info?: MediaProbeMetadata): MediaPlaybackStrategy {
  if (info?.playbackStrategy) return info.playbackStrategy;
  const lower = String(url || '').toLowerCase();
  if (!lower) return 'native';
  if (lower.includes('/api/media/hls-manifest') || lower.includes('.m3u8')) return 'ffmpeg_hls';
  if (lower.includes('/api/media/vlc-stream')) {
    return lower.includes('engine=vlc') ? 'vlc_stream' : 'ffmpeg_fmp4';
  }
  if (lower.endsWith('.swf')) return 'swf';
  if (/\.(png|jpg|jpeg|gif|webp|svg|bmp|ico|apng)(\?|$)/.test(lower)) return 'image';
  return 'native';
}

export function buildTranscodePlayUrl(
  sourceUrl: string,
  settings?: Partial<VideoEngineSettings>,
  preferHls = false
): string {
  const cleanUrl = String(sourceUrl || '').trim();
  if (!cleanUrl) return '';
  if (cleanUrl.startsWith('blob:') || cleanUrl.startsWith('data:')) return cleanUrl;

  const preset: OutputScalingPreset = settings?.scalingPreset || 'original';
  const cw = settings?.customWidth ? `&w=${Math.round(settings.customWidth)}` : '';
  const ch = settings?.customHeight ? `&h=${Math.round(settings.customHeight)}` : '';
  const hw = settings?.hardwareAcceleration === false ? '&hw=0' : '&hw=1';
  const prefEngine = settings?.preferredDecoderEngine;
  const engineParam =
    prefEngine === 'vlc' || prefEngine === 'ffmpeg' ? `&engine=${prefEngine}` : '';

  // Extract raw underlying media path if already wrapped in /api/media/vlc-stream
  let rawPath = cleanUrl;
  if (cleanUrl.startsWith('/api/media/vlc-stream')) {
    try {
      const parsed = new URL(cleanUrl, 'http://localhost');
      rawPath = parsed.searchParams.get('url') || cleanUrl;
    } catch {}
  }

  // If operator explicitly selected VLC engine, route directly through /api/media/vlc-stream?engine=vlc
  if (prefEngine !== 'vlc' && (preferHls || settings?.preferHlsTranscoding)) {
    return `/api/media/hls-manifest?url=${encodeURIComponent(rawPath)}&scale=${encodeURIComponent(preset)}${cw}${ch}${hw}${engineParam}`;
  }
  return `/api/media/vlc-stream?url=${encodeURIComponent(rawPath)}&live=1&scale=${encodeURIComponent(preset)}${cw}${ch}${hw}${engineParam}`;
}

export interface DuplicateImportReport<T extends { title?: string; fileName?: string; serverUrl?: string; url?: string; mediaInfo?: MediaProbeMetadata }> {
  uniqueItems: T[];
  duplicates: Array<{ candidate: T; existingTitle: string }>;
}

export function findDuplicatePlaylistItems<
  E extends { id?: string; title?: string; fileName?: string; serverUrl?: string; url?: string; mediaInfo?: MediaProbeMetadata },
  C extends { title?: string; fileName?: string; serverUrl?: string; url?: string; file?: File; mediaInfo?: MediaProbeMetadata }
>(existing: E[], candidates: C[]): DuplicateImportReport<C> {
  const seenKeys = new Map<string, string>();
  const stripStampPrefix = (name: string) =>
    name.trim().toLowerCase().replace(/^\d{10,15}_\d{0,4}_?/, '');

  for (const ex of existing) {
    const label = ex.title || ex.fileName || 'Existing clip';
    const rawName = (ex.fileName || ex.title || '').trim().toLowerCase();
    if (rawName) {
      const size = ex.mediaInfo?.fileSize || 0;
      seenKeys.set(size ? `name:${stripStampPrefix(rawName)}:${size}` : `name:${stripStampPrefix(rawName)}`, label);
    }
    const sUrl = (ex.serverUrl || '').trim();
    if (sUrl && (sUrl.startsWith('/uploads/') || sUrl.startsWith('/api/'))) {
      seenKeys.set(`url:${sUrl}`, label);
    }
  }

  const uniqueItems: C[] = [];
  const duplicates: Array<{ candidate: C; existingTitle: string }> = [];

  for (const cand of candidates) {
    const rawName = (cand.fileName || cand.title || cand.file?.name || '').trim().toLowerCase();
    const size = cand.file?.size || cand.mediaInfo?.fileSize || 0;
    const keyWithSize = rawName && size ? `name:${stripStampPrefix(rawName)}:${size}` : '';
    const keyNameOnly = rawName ? `name:${stripStampPrefix(rawName)}` : '';
    const sUrl = (cand.serverUrl || '').trim();
    const urlKey = sUrl && (sUrl.startsWith('/uploads/') || sUrl.startsWith('/api/')) ? `url:${sUrl}` : '';

    const matchedExisting =
      (urlKey && seenKeys.get(urlKey)) ||
      (keyWithSize && seenKeys.get(keyWithSize)) ||
      (!size && keyNameOnly && seenKeys.get(keyNameOnly)) ||
      '';

    if (matchedExisting) {
      duplicates.push({ candidate: cand, existingTitle: matchedExisting });
    } else {
      uniqueItems.push(cand);
      if (keyWithSize) seenKeys.set(keyWithSize, cand.title || rawName);
      else if (keyNameOnly) seenKeys.set(keyNameOnly, cand.title || rawName);
      if (urlKey) seenKeys.set(urlKey, cand.title || rawName);
    }
  }

  return { uniqueItems, duplicates };
}

export async function fetchEngineCapabilities(forceRefresh = false): Promise<ClientEngineCapabilities | null> {
  try {
    const res = await fetch(`/api/media/capabilities${forceRefresh ? '?refresh=1' : ''}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.success) return null;
    return data as ClientEngineCapabilities;
  } catch {
    return null;
  }
}

export async function probeMediaUrlOnServer(url: string): Promise<MediaProbeMetadata | null> {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl || cleanUrl.startsWith('blob:') || cleanUrl.startsWith('data:')) {
    return null;
  }
  try {
    const res = await fetch('/api/media/probe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: cleanUrl }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.mediaInfo || null;
  } catch {
    return null;
  }
}

export function getClipMediaSummary(item?: PlaylistItem | null): string {
  if (!item?.mediaInfo) return '';
  const m = item.mediaInfo;
  const parts: string[] = [];
  const res = getResolutionBadgeLabel(m);
  if (res) parts.push(res);
  if (m.videoCodec) parts.push(m.videoCodec.toUpperCase());
  if (m.fps) parts.push(`${Math.round(m.fps * 100) / 100}fps`);
  if (m.audioCodec) parts.push(m.audioCodec.toUpperCase());
  if (m.fileSize) parts.push(formatFileSize(m.fileSize));
  return parts.join(' · ');
}

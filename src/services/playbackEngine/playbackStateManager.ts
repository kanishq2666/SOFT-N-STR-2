import type {
  PlaybackDecoderKind,
  PlaybackEngineState,
} from '../../types/playout';

export interface PlaybackEngineSnapshot {
  state: PlaybackEngineState;
  decoder: PlaybackDecoderKind;
  clipId: string | null;
  clipTitle: string;
  clipUrl: string;
  bufferSecondsAhead: number;
  stallCount: number;
  lastError: string | null;
  updatedAt: number;
}

export type PlaybackLifecycleEvent =
  | { type: 'LOAD_START'; clipId: string; title: string; url: string; decoder: PlaybackDecoderKind }
  | { type: 'WAITING_BUFFER' }
  | { type: 'PLAYING_ACTIVE'; bufferAhead?: number }
  | { type: 'BUFFER_UPDATE'; bufferAhead: number }
  | { type: 'STALL_RECOVERED' }
  | { type: 'COMPLETED' }
  | { type: 'ADVANCE_NEXT' }
  | { type: 'ERROR'; error: string }
  | { type: 'RESET' };

export function createInitialPlaybackSnapshot(): PlaybackEngineSnapshot {
  return {
    state: 'READY',
    decoder: 'native',
    clipId: null,
    clipTitle: '',
    clipUrl: '',
    bufferSecondsAhead: 0,
    stallCount: 0,
    lastError: null,
    updatedAt: Date.now(),
  };
}

export function transitionPlaybackState(
  prev: PlaybackEngineSnapshot,
  event: PlaybackLifecycleEvent
): PlaybackEngineSnapshot {
  const now = Date.now();
  switch (event.type) {
    case 'LOAD_START':
      return {
        ...prev,
        state: 'LOADING',
        decoder: event.decoder,
        clipId: event.clipId,
        clipTitle: event.title,
        clipUrl: event.url,
        bufferSecondsAhead: 0,
        lastError: null,
        updatedAt: now,
      };
    case 'WAITING_BUFFER':
      return {
        ...prev,
        state: 'BUFFERING',
        stallCount: prev.state === 'PLAYING' ? prev.stallCount + 1 : prev.stallCount,
        updatedAt: now,
      };
    case 'PLAYING_ACTIVE':
      return {
        ...prev,
        state: 'PLAYING',
        bufferSecondsAhead:
          typeof event.bufferAhead === 'number' ? event.bufferAhead : prev.bufferSecondsAhead,
        lastError: null,
        updatedAt: now,
      };
    case 'BUFFER_UPDATE':
      return {
        ...prev,
        bufferSecondsAhead: Math.max(0, Math.round(event.bufferAhead * 10) / 10),
        updatedAt: now,
      };
    case 'STALL_RECOVERED':
      return {
        ...prev,
        state: 'PLAYING',
        lastError: null,
        updatedAt: now,
      };
    case 'COMPLETED':
      return {
        ...prev,
        state: 'COMPLETED',
        updatedAt: now,
      };
    case 'ADVANCE_NEXT':
      return {
        ...prev,
        state: 'NEXT_VIDEO',
        updatedAt: now,
      };
    case 'ERROR':
      return {
        ...prev,
        state: 'ERROR',
        lastError: event.error || 'Decoder playback error',
        updatedAt: now,
      };
    case 'RESET':
    default:
      return createInitialPlaybackSnapshot();
  }
}

export function resolveDecoderKindFromUrl(url: string, mediaType?: string): PlaybackDecoderKind {
  if (mediaType === 'swf') return 'swf';
  if (mediaType === 'image') return 'image';
  if (mediaType === 'youtube') return 'youtube';
  if (mediaType === 'live_stream') return 'live';
  const lower = String(url || '').toLowerCase();
  if (lower.includes('/api/media/hls-manifest') || lower.includes('.m3u8')) {
    return 'ffmpeg_hls';
  }
  if (lower.includes('/api/media/vlc-stream')) {
    return lower.includes('engine=vlc') ? 'vlc_stream' : 'ffmpeg_fmp4';
  }
  return 'native';
}

export function getBufferAheadSeconds(videoEl: HTMLVideoElement | null): number {
  if (!videoEl || !videoEl.buffered || videoEl.buffered.length === 0) return 0;
  const ct = videoEl.currentTime || 0;
  for (let i = 0; i < videoEl.buffered.length; i++) {
    const start = videoEl.buffered.start(i);
    const end = videoEl.buffered.end(i);
    if (ct >= start - 0.5 && ct <= end) {
      return Math.max(0, end - ct);
    }
  }
  return 0;
}

export function getStateBadgeTone(state: PlaybackEngineState): {
  label: string;
  colorClass: string;
} {
  switch (state) {
    case 'READY':
      return { label: 'READY', colorClass: 'bg-zinc-800 text-zinc-300 border-zinc-700' };
    case 'LOADING':
      return { label: 'LOADING', colorClass: 'bg-sky-950/80 text-sky-300 border-sky-700/70' };
    case 'BUFFERING':
      return { label: 'BUFFERING', colorClass: 'bg-amber-950/80 text-amber-300 border-amber-700/70' };
    case 'PLAYING':
      return { label: 'PLAYING', colorClass: 'bg-emerald-950/80 text-emerald-300 border-emerald-700/70' };
    case 'COMPLETED':
      return { label: 'COMPLETED', colorClass: 'bg-indigo-950/80 text-indigo-300 border-indigo-700/70' };
    case 'NEXT_VIDEO':
      return { label: 'NEXT VIDEO', colorClass: 'bg-cyan-950/80 text-cyan-300 border-cyan-700/70' };
    case 'ERROR':
      return { label: 'RECOVERY', colorClass: 'bg-rose-950/80 text-rose-300 border-rose-700/70' };
    default:
      return { label: 'READY', colorClass: 'bg-zinc-800 text-zinc-300 border-zinc-700' };
  }
}

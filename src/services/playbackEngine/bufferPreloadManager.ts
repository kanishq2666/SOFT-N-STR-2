import type {
  PlaylistItem,
  ScheduledProgram,
  TVChannel,
} from '../../types/playout';

export interface PreloadTarget {
  clipId: string;
  title: string;
  url: string;
  kind: 'video' | 'image' | 'swf';
}

function getClipSourceUrl(clip?: PlaylistItem | null): string {
  if (!clip) return '';
  const srv = String(clip.serverUrl || '').trim();
  if (srv && !srv.startsWith('blob:')) return srv;
  return String(clip.videoUrl || clip.url || srv || '').trim();
}

function isVideoPlayableClip(clip?: PlaylistItem | null): boolean {
  if (!clip || clip.enabled === false) return false;
  const src = getClipSourceUrl(clip);
  if (!src || src.startsWith('data:')) return false;
  const hint = String(clip.fileName || clip.title || src).toLowerCase();
  if (hint.endsWith('.swf') || src.toLowerCase().includes('.swf')) return false;
  if (/\.(png|jpg|jpeg|gif|webp|svg|bmp|ico|apng)(\?|$)/i.test(hint)) return false;
  return true;
}

function getEnabledItems(items: PlaylistItem[] = []): PlaylistItem[] {
  return items.filter((item) => item && item.enabled !== false);
}

function findActiveProgram(channel: TVChannel): ScheduledProgram | null {
  if (!channel.activeProgramId || !Array.isArray(channel.scheduledPrograms)) return null;
  return channel.scheduledPrograms.find((p) => p.id === channel.activeProgramId) || null;
}

export function resolveNextPreloadClip(channel: TVChannel): PreloadTarget | null {
  if (!channel) return null;

  // 1. News Card Playout Queue next clip (if active card has mediaPlaylist > 1)
  if (channel.newsCardPlayout?.active) {
    const cards = Array.isArray(channel.newsCardPlayout.cards) ? channel.newsCardPlayout.cards : [];
    const activeCard =
      cards.find((c) => c.id === channel.newsCardPlayout?.activeCardId) ||
      cards[channel.newsCardPlayout.currentIndex || 0];
    if (activeCard && activeCard.sourceType === 'video') {
      const mediaPlaylist = Array.isArray(activeCard.mediaPlaylist) ? activeCard.mediaPlaylist : [];
      const videoClips = mediaPlaylist.filter((c) => c && c.kind !== 'image' && (c.serverUrl || c.url));
      if (videoClips.length > 1) {
        const idx = Math.max(0, activeCard.activeMediaIndex || 0);
        const next = videoClips[(idx + 1) % videoClips.length];
        const url = String(next.serverUrl || next.url || '').trim();
        if (url && !url.startsWith('data:')) {
          return {
            clipId: next.id,
            title: next.title || next.fileName || 'News Card Video',
            url,
            kind: 'video',
          };
        }
      }
    }
    return null;
  }

  // 2. Scheduled Program next clip
  const activeProg = findActiveProgram(channel);
  if (activeProg) {
    const clips = getEnabledItems(activeProg.playlist || []);
    if (clips.length > 1) {
      const idx = Math.max(0, channel.activeProgramClipIndex || 0);
      const next = clips[(idx + 1) % clips.length];
      if (isVideoPlayableClip(next)) {
        const url = getClipSourceUrl(next);
        return {
          clipId: next.id,
          title: next.title || 'Next Program Clip',
          url,
          kind: 'video',
        };
      }
    }
    return null;
  }

  // 3. Main Playlist next clip
  const enabledList = getEnabledItems(channel.playlist || []);
  if (enabledList.length <= 1) return null;

  const activeList = channel.playlist || [];
  const currRaw = activeList[channel.currentClipIndex];
  const currEnabledIdx = currRaw
    ? enabledList.findIndex((it) => it.id === currRaw.id)
    : -1;
  const nextIdx = currEnabledIdx >= 0 ? (currEnabledIdx + 1) % enabledList.length : 0;
  const nextClip = enabledList[nextIdx];
  if (!isVideoPlayableClip(nextClip)) return null;

  const url = getClipSourceUrl(nextClip);
  if (!url || url.startsWith('data:')) return null;

  return {
    clipId: nextClip.id,
    title: nextClip.title || 'Next Clip',
    url,
    kind: 'video',
  };
}

export function disposePreloadVideoElement(videoEl: HTMLVideoElement | null): void {
  if (!videoEl) return;
  try {
    videoEl.pause();
    videoEl.removeAttribute('src');
    videoEl.load();
  } catch {}
}

export function warmPreloadVideoElement(
  videoEl: HTMLVideoElement | null,
  target: PreloadTarget | null
): string | null {
  if (!videoEl || !target || !target.url) {
    disposePreloadVideoElement(videoEl);
    return null;
  }
  const currentAttr = videoEl.getAttribute('data-preload-url') || '';
  if (currentAttr === target.url) {
    return target.url;
  }
  disposePreloadVideoElement(videoEl);
  try {
    videoEl.muted = true;
    videoEl.preload = 'auto';
    videoEl.setAttribute('data-preload-url', target.url);
    videoEl.setAttribute('data-preload-clip-id', target.clipId);
    // HLS manifests warm via fetch head/text rather than raw <video src=".m3u8"> on Chromium
    if (target.url.includes('/api/media/hls-manifest') || target.url.includes('.m3u8')) {
      fetch(target.url, { method: 'GET' }).catch(() => {});
    } else {
      videoEl.src = target.url;
      videoEl.load();
    }
    return target.url;
  } catch {
    return null;
  }
}

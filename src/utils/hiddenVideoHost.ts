/**
 * Keeps background <video> decoders (CG video layers, animated video logos, scene layers)
 * mounted inside an on-screen 16x16 compositor-visible host behind opaque foreground layers
 * so Chromium / WebView2 / Intel & AMD GPUs never freeze or drop frames on detached videos.
 */
let hiddenHostEl: HTMLDivElement | null = null;
let customHostContainer: HTMLElement | null = null;

export function setHiddenVideoHostContainer(container: HTMLElement | null): void {
  customHostContainer = container && container.isConnected ? container : null;
  if (typeof document === 'undefined') return;
  try {
    const existing =
      hiddenHostEl && hiddenHostEl.isConnected
        ? hiddenHostEl
        : (document.getElementById('ashoka-bg-video-host') as HTMLDivElement | null);
    if (!existing) return;
    if (customHostContainer) {
      existing.style.zIndex = '0';
      if (existing.parentElement !== customHostContainer) {
        customHostContainer.appendChild(existing);
      }
    } else if (document.body && existing.parentElement !== document.body) {
      existing.style.zIndex = '-1';
      document.body.appendChild(existing);
    }
  } catch {}
}

export function ensureHiddenVideoHost(): HTMLDivElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  const targetParent =
    customHostContainer && customHostContainer.isConnected ? customHostContainer : document.body;
  if (!hiddenHostEl || !hiddenHostEl.isConnected) {
    const existing = document.getElementById('ashoka-bg-video-host') as HTMLDivElement | null;
    if (existing) {
      hiddenHostEl = existing;
    } else {
      const host = document.createElement('div');
      host.id = 'ashoka-bg-video-host';
      host.setAttribute('aria-hidden', 'true');
      host.style.position = 'fixed';
      host.style.bottom = '0';
      host.style.left = '0';
      host.style.width = '64px';
      host.style.height = '36px';
      host.style.opacity = '1';
      host.style.overflow = 'hidden';
      host.style.pointerEvents = 'none';
      host.style.zIndex = customHostContainer ? '0' : '-1';
      targetParent.appendChild(host);
      hiddenHostEl = host;
    }
  }
  if (hiddenHostEl && hiddenHostEl.parentElement !== targetParent) {
    try {
      hiddenHostEl.style.zIndex = customHostContainer ? '0' : '-1';
      targetParent.appendChild(hiddenHostEl);
    } catch {}
  }
  return hiddenHostEl;
}

export function attachBackgroundVideoElement(vid: HTMLVideoElement | null | undefined): void {
  if (!vid) return;
  const host = ensureHiddenVideoHost();
  if (!host) return;
  try {
    vid.style.position = 'absolute';
    vid.style.top = '0';
    vid.style.left = '0';
    vid.style.width = '64px';
    vid.style.height = '36px';
    vid.style.objectFit = 'fill';
    vid.style.pointerEvents = 'none';
    if (vid.parentElement !== host) {
      host.appendChild(vid);
    }
  } catch {}
}

export function detachBackgroundVideoElement(vid: HTMLVideoElement | null | undefined): void {
  if (!vid) return;
  try {
    if (vid.parentElement) {
      vid.parentElement.removeChild(vid);
    }
  } catch {}
}

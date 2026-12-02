import { useCallback, useEffect, useState } from 'react';

export const DEFAULT_BROADCAST_AND_TAMIL_FONTS: string[] = [
  'Anek Tamil',
  'Noto Sans Tamil',
  'Mukta Malar',
  'Hind Madurai',
  'Latha',
  'Vijaya',
  'Nirmala UI',
  'Impact',
  'Arial Black',
  'Montserrat',
  'Oswald',
  'Bebas Neue',
  'JetBrains Mono',
  'Inter',
  'Roboto',
  'Segoe UI',
  'Arial',
  'Helvetica Neue',
  'Verdana',
  'Tahoma',
  'Trebuchet MS',
  'Georgia',
  'Times New Roman',
  'Courier New',
  'system-ui',
];

export function mergeFontLists(...lists: Array<readonly string[] | undefined | null>): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const cleaned = String(raw || '').trim().replace(/^["']+|["']+$/g, '');
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(cleaned);
    }
  }
  return merged;
}

let cachedFonts: string[] | null = null;
let inflightLoad: Promise<string[]> | null = null;
const fontListeners = new Set<(fonts: string[]) => void>();

function notifyFontListeners(list: string[]) {
  fontListeners.forEach((cb) => {
    try {
      cb(list);
    } catch {}
  });
}

function getInjectedNativeFonts(): string[] {
  if (typeof window === 'undefined') return [];
  const raw = (window as unknown as { __ASHOKA_SYSTEM_FONTS__?: unknown }).__ASHOKA_SYSTEM_FONTS__;
  return Array.isArray(raw)
    ? raw.map((f) => String(f || '').trim()).filter(Boolean)
    : [];
}

export function ensureCustomFontsStylesheetLoaded(bustCache = false): void {
  if (typeof document === 'undefined') return;
  const id = 'ashoka-custom-fonts-stylesheet';
  const href = bustCache ? `/api/fonts/custom.css?t=${Date.now()}` : '/api/fonts/custom.css';
  let link = document.getElementById(id) as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = href;
    document.head.appendChild(link);
  } else if (bustCache) {
    link.href = href;
  }
}

async function readBrowserLocalFontsSafe(): Promise<string[]> {
  if (typeof window === 'undefined') return [];
  const fn = (window as unknown as { queryLocalFonts?: () => Promise<Array<{ family?: string }>> })
    .queryLocalFonts;
  if (typeof fn !== 'function') return [];
  try {
    const permApi = navigator.permissions;
    if (permApi?.query) {
      const st = await permApi.query({ name: 'local-fonts' as PermissionName }).catch(() => null);
      if (st && st.state === 'denied') return [];
      if (st && st.state !== 'granted') return [];
    }
    const entries = await fn();
    return Array.isArray(entries)
      ? entries.map((e) => String(e?.family || '').trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

async function fetchBackendFonts(refresh = false): Promise<{
  systemFonts: string[];
  customFonts: Array<{ family: string; url: string }>;
}> {
  const sysUrl = refresh ? '/api/system-fonts?refresh=1' : '/api/system-fonts';
  const [sysData, customData] = await Promise.all([
    fetch(sysUrl)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetch('/api/fonts/list')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);
  const systemFonts = Array.isArray(sysData?.fonts) ? (sysData.fonts as string[]) : [];
  const customFonts = Array.isArray(customData?.fonts)
    ? (customData.fonts as Array<{ family: string; url: string }>)
    : [];
  return { systemFonts, customFonts };
}

async function preloadCustomFontFaces(customFonts: Array<{ family: string; url: string }>) {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  for (const cf of customFonts) {
    if (!cf?.family || !cf?.url) continue;
    try {
      const face = new FontFace(cf.family, `url("${cf.url}")`);
      const loaded = await face.load();
      (document.fonts as any)?.add?.(loaded);
    } catch {}
  }
}

export async function uploadCustomFontFile(file: File): Promise<{
  success: boolean;
  family?: string;
  url?: string;
  fonts?: string[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/fonts/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: file,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data?.family) {
      return { success: false, error: data?.error || 'Font install failed' };
    }
    ensureCustomFontsStylesheetLoaded(true);
    if (data.url) {
      await preloadCustomFontFaces([{ family: data.family, url: data.url }]);
    }
    const next = mergeFontLists(
      [data.family],
      cachedFonts || DEFAULT_BROADCAST_AND_TAMIL_FONTS,
      getInjectedNativeFonts()
    );
    cachedFonts = next;
    notifyFontListeners(next);
    // Notify 2nd Display window to reload custom font CSS too
    try {
      const bc = new BroadcastChannel('ashoka_custom_fonts_sync_v1');
      bc.postMessage({ type: 'CUSTOM_FONTS_UPDATED', family: data.family, url: data.url });
      bc.close();
    } catch {}
    return { success: true, family: data.family, url: data.url, fonts: next };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Font upload error' };
  }
}

export async function requestBrowserLocalFonts(): Promise<string[]> {
  if (typeof window === 'undefined') return cachedFonts || DEFAULT_BROADCAST_AND_TAMIL_FONTS;
  ensureCustomFontsStylesheetLoaded(true);

  const backendPromise = fetchBackendFonts(true);
  const fn = (window as unknown as { queryLocalFonts?: () => Promise<Array<{ family?: string }>> })
    .queryLocalFonts;
  const browserPromise =
    typeof fn === 'function'
      ? fn()
          .then((entries) =>
            Array.isArray(entries)
              ? entries.map((e) => String(e?.family || '').trim()).filter(Boolean)
              : []
          )
          .catch(() => [] as string[])
      : Promise.resolve([] as string[]);

  const [backend, browserFonts] = await Promise.all([backendPromise, browserPromise]);
  if (backend.customFonts.length > 0) {
    void preloadCustomFontFaces(backend.customFonts);
  }
  const nativeFonts = getInjectedNativeFonts();
  const customFamilies = backend.customFonts.map((f) => f.family);
  const allDiscovered = mergeFontLists(
    nativeFonts,
    backend.systemFonts,
    browserFonts
  ).sort((a, b) => a.localeCompare(b));

  cachedFonts = mergeFontLists(
    customFamilies,
    DEFAULT_BROADCAST_AND_TAMIL_FONTS,
    allDiscovered
  );
  notifyFontListeners(cachedFonts);
  return cachedFonts;
}

export async function loadSystemFonts(): Promise<string[]> {
  ensureCustomFontsStylesheetLoaded(false);
  const nativeFonts = getInjectedNativeFonts();
  if (
    cachedFonts &&
    cachedFonts.length > DEFAULT_BROADCAST_AND_TAMIL_FONTS.length + nativeFonts.length
  ) {
    return cachedFonts;
  }
  if (inflightLoad) return inflightLoad;

  inflightLoad = (async () => {
    const [backend, browserFonts] = await Promise.all([
      fetchBackendFonts(false),
      readBrowserLocalFontsSafe(),
    ]);
    if (backend.customFonts.length > 0) {
      void preloadCustomFontFaces(backend.customFonts);
    }
    const customFamilies = backend.customFonts.map((f) => f.family);
    const discoveredSorted = mergeFontLists(
      nativeFonts,
      backend.systemFonts,
      browserFonts
    ).sort((a, b) => a.localeCompare(b));
    const combined = mergeFontLists(
      customFamilies,
      DEFAULT_BROADCAST_AND_TAMIL_FONTS,
      discoveredSorted
    );
    cachedFonts = combined;
    inflightLoad = null;
    notifyFontListeners(combined);
    return combined;
  })();

  return inflightLoad;
}

export function useSystemFonts(): {
  fonts: string[];
  refreshLocalFonts: () => Promise<string[]>;
  uploadCustomFont: (file: File) => Promise<{
    success: boolean;
    family?: string;
    url?: string;
    fonts?: string[];
    error?: string;
  }>;
  supportsLocalFontPicker: boolean;
  isRefreshing: boolean;
  isUploadingFont: boolean;
} {
  const [fonts, setFonts] = useState<string[]>(() =>
    cachedFonts ||
    mergeFontLists(DEFAULT_BROADCAST_AND_TAMIL_FONTS, getInjectedNativeFonts())
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isUploadingFont, setIsUploadingFont] = useState(false);

  useEffect(() => {
    let mounted = true;
    const listener = (next: string[]) => {
      if (mounted) setFonts(next);
    };
    fontListeners.add(listener);
    loadSystemFonts().then((list) => {
      if (mounted) setFonts(list);
    });
    return () => {
      mounted = false;
      fontListeners.delete(listener);
    };
  }, []);

  const refreshLocalFonts = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const next = await requestBrowserLocalFonts();
      setFonts(next);
      return next;
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  const uploadCustomFont = useCallback(async (file: File) => {
    setIsUploadingFont(true);
    try {
      const result = await uploadCustomFontFile(file);
      if (result.fonts) {
        setFonts(result.fonts);
      }
      return result;
    } finally {
      setIsUploadingFont(false);
    }
  }, []);

  const supportsLocalFontPicker =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts === 'function';

  return {
    fonts,
    refreshLocalFonts,
    uploadCustomFont,
    supportsLocalFontPicker,
    isRefreshing,
    isUploadingFont,
  };
}

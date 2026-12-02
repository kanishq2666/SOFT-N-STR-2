import type { PlaylistItem } from '../types/playout';
import { estimateMediaDurationSec } from './folderImport';

export interface NativePickedFile {
  id: string;
  url: string;
  serverUrl: string;
  fileName: string;
  title: string;
  size: number;
  duration?: number;
  folderName?: string;
  localPath?: string;
  isImage?: boolean;
  isSwf?: boolean;
}

export interface NativePickResult {
  usedNative: boolean;
  cancelled: boolean;
  folderName?: string;
  folderPath?: string;
  files: NativePickedFile[];
}

interface PendingIpcRequest {
  resolve: (result: NativePickResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pendingIpcRequests = new Map<string, PendingIpcRequest>();
let webViewListenerBound = false;
let ipcCounter = 0;

function getWebViewBridge(): {
  postMessage: (message: unknown) => void;
  addEventListener: (event: string, listener: (e: any) => void) => void;
} | null {
  if (typeof window === 'undefined') return null;
  const win = window as any;
  if (win.__ASHOKA_NATIVE_HOST_IPC__ !== true) return null;
  const wv = win.chrome?.webview;
  if (wv && typeof wv.postMessage === 'function' && typeof wv.addEventListener === 'function') {
    return wv;
  }
  return null;
}

function ensureWebViewMessageListener() {
  if (webViewListenerBound) return;
  const wv = getWebViewBridge();
  if (!wv) return;
  webViewListenerBound = true;
  wv.addEventListener('message', (event: any) => {
    try {
      const raw = event?.data;
      const msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!msg || msg.type !== 'ASHOKA_NATIVE_PICK_RESULT') return;
      const reqId = String(msg.requestId || '');
      const pending = pendingIpcRequests.get(reqId);
      if (!pending) return;
      pendingIpcRequests.delete(reqId);
      clearTimeout(pending.timer);

      if (msg.ok === false) {
        pending.resolve({ usedNative: false, cancelled: false, files: [] });
        return;
      }

      const payload = msg.payload || msg;
      const files: NativePickedFile[] = Array.isArray(payload?.files) ? payload.files : [];
      pending.resolve({
        usedNative: true,
        cancelled: Boolean(msg.cancelled),
        folderName:
          typeof msg.folderName === 'string'
            ? msg.folderName
            : typeof payload?.folderName === 'string'
              ? payload.folderName
              : undefined,
        folderPath: typeof msg.folderPath === 'string' ? msg.folderPath : undefined,
        files,
      });
    } catch {}
  });
}

/**
 * Synchronous capability check: returns TRUE ONLY when running inside the foreground
 * native Windows WebView2 host (`Ashoka_MSO_Playlist.exe`) with direct STA dialog IPC.
 * In web browsers or older hosts, returns FALSE synchronously so HTML `<input type="file">`
 * opens immediately inside the same click gesture with zero delay or deadlock!
 */
export function getCachedNativeWindowsPickerAvailable(): boolean {
  return Boolean(getWebViewBridge());
}

export async function isNativeWindowsPickerAvailable(): Promise<boolean> {
  return Boolean(getWebViewBridge());
}

function invokeNativePickerIpc(
  type: 'ASHOKA_NATIVE_PICK_FILES' | 'ASHOKA_NATIVE_PICK_FOLDER',
  kind: 'video' | 'cg' | 'all'
): Promise<NativePickResult> {
  const wv = getWebViewBridge();
  if (!wv) {
    return Promise.resolve({ usedNative: false, cancelled: false, files: [] });
  }
  ensureWebViewMessageListener();
  const requestId = `pick_${Date.now()}_${++ipcCounter}`;
  return new Promise<NativePickResult>((resolve) => {
    // Allow generous time for user browsing folders; clean fallback if IPC somehow never replies
    const timer = setTimeout(() => {
      if (pendingIpcRequests.has(requestId)) {
        pendingIpcRequests.delete(requestId);
        resolve({ usedNative: false, cancelled: false, files: [] });
      }
    }, 300000);
    pendingIpcRequests.set(requestId, { resolve, timer });
    try {
      wv.postMessage({ type, requestId, kind });
    } catch {
      pendingIpcRequests.delete(requestId);
      clearTimeout(timer);
      resolve({ usedNative: false, cancelled: false, files: [] });
    }
  });
}

export async function pickNativeWindowsFiles(
  kind: 'video' | 'cg' | 'all' = 'video'
): Promise<NativePickResult> {
  return invokeNativePickerIpc('ASHOKA_NATIVE_PICK_FILES', kind);
}

export async function pickNativeWindowsFolder(
  kind: 'video' | 'cg' | 'all' = 'video'
): Promise<NativePickResult> {
  return invokeNativePickerIpc('ASHOKA_NATIVE_PICK_FOLDER', kind);
}

export function buildPlaylistItemsFromNativePickedFiles(
  files: NativePickedFile[],
  options?: {
    idPrefix?: string;
    category?: PlaylistItem['category'];
    fallbackFolderName?: string;
    batchTimestamp?: number;
  }
): PlaylistItem[] {
  const batchTs = options?.batchTimestamp ?? Date.now();
  const idPrefix = options?.idPrefix || 'vid';
  const category = options?.category || 'PROGRAM';
  return (files || []).map((f, idx) => {
    const cleanTitle = (f.title || f.fileName || 'Untitled').replace(/\.[^/.]+$/, '');
    const dur =
      typeof f.duration === 'number' && f.duration > 0
        ? Math.ceil(f.duration)
        : f.isImage
          ? 15
          : estimateMediaDurationSec(f.size || 0, f.fileName || '');
    const persistedUrl = f.serverUrl || f.url;
    return {
      id: `${idPrefix}-${batchTs}-${idx}`,
      title: cleanTitle,
      category,
      duration: dur,
      url: persistedUrl,
      videoUrl: persistedUrl,
      serverUrl: persistedUrl,
      sourceType: 'local',
      fileName: f.fileName,
      fileSize: f.size || 0,
      isTranscoding: false,
      enabled: true,
      folderName: f.folderName || options?.fallbackFolderName,
    } as PlaylistItem;
  });
}

/**
 * Probes real duration of a persisted URL via a lightweight <video preload="metadata">
 * without re-uploading or duplicating the file on disk.
 */
export function probePersistedUrlDuration(url: string, fallbackDuration = 30): Promise<number> {
  if (typeof document === 'undefined' || !url) {
    return Promise.resolve(fallbackDuration);
  }
  return new Promise((resolve) => {
    let settled = false;
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    const finish = (dur: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        v.removeAttribute('src');
        v.load();
      } catch {}
      resolve(Math.max(1, Math.ceil(dur)));
    };
    const timer = setTimeout(() => finish(fallbackDuration), 3500);
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration) && v.duration > 0) {
        finish(v.duration);
      } else {
        finish(fallbackDuration);
      }
    };
    v.onerror = () => finish(fallbackDuration);
    v.src = url;
  });
}

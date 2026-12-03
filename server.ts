import express, { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import os from 'os';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { execFile, spawn } from 'child_process';
import dns from 'dns/promises';
import net from 'net';
import { promisify } from 'util';
import {
  generateAshokaIcoBuffer,
  buildSelfExtractingOfflineOnlineSetupExe,
  buildStandaloneUninstallerExe,
  generateObsStyleInstallerHta,
  generateUninstallerHta,
  generateUninstallBat,
  buildZipArchiveBuffer,
} from './src/server/windowsExeBuilder';
import {
  KANISHQ_MASTER_KEY,
  StationLicenseRecord,
  computeLicenseSignature,
  evaluateLicenseStatus,
  verifyLicenseSignature,
} from './src/utils/licenseCrypto';
import {
  parseYouTubeBatchInput,
  YOUTUBE_VIDEO_ID_REGEX,
  YOUTUBE_PLAYLIST_ID_REGEX,
} from './src/utils/youtubeLive';
import {
  compactChannel,
  compactCgStatePayload,
  compactPlayoutStateEnvelope,
} from './src/utils/stateCompactor';
import {
  HLS_CACHE_ROOT,
  LEGACY_FORCE_ENCODE_CONTAINERS,
  ProbedMediaInfo,
  buildMediaProbeMetadata,
  buildScaleFilter,
  detectEngineCapabilities,
  ensureHlsJob,
  evaluateMediaCompatibility,
  getActiveFfmpegCount,
  getHlsJobDir,
  getMaxBitrateForScale,
  killAllActiveFfmpeg,
  parseScalingDimensions,
  probeMediaWithFfprobe,
  pruneCacheDirectories,
  registerFfmpegChild,
  startVlcLiveHttpRelay,
  transcodeWithVlcToMp4,
} from './src/server/mediaEngine';
import type { MediaProbeMetadata, NewsCardCustomCgTemplate, OutputScalingPreset, YouTubeQueueItem } from './src/types/playout';
import { createStarterCustomCgTemplates } from './src/utils/newsCardEngine';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure multi-resolution Windows .ico file & persistent data/upload directories exist
const assetsDir = path.join(__dirname, 'public', 'assets');
const uploadsDir = path.join(__dirname, 'public', 'uploads');
const dataDir = path.join(__dirname, 'data');
const uploadsDirResolved = path.resolve(uploadsDir);
const stateFilePath = path.join(dataDir, 'ashoka_playout_state.json');
const cgStateFilePath = path.join(dataDir, 'ashoka_cg_state.json');
const newsBannerPresetsFilePath = path.join(dataDir, 'news_banner_presets.json');
const newsCardCgTemplatesFilePath = path.join(dataDir, 'news_card_cg_templates.json');
const mediaRegistryPath = path.join(dataDir, 'media_registry.json');

try {
  if (!fs.existsSync(assetsDir)) fs.mkdirSync(assetsDir, { recursive: true });
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(assetsDir, 'ashoka-icon.ico'), generateAshokaIcoBuffer());
} catch {}

function isSafeConfinedPath(baseDirResolved: string, targetPath: string): boolean {
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(baseDirResolved + path.sep);
}

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map((n) => parseInt(n, 10));
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(clean.slice(7));
    }
    return false;
  }
  return true;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP/HTTPS stream URLs are allowed');
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Private/local stream hosts are blocked');
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private IP addresses are blocked');
    }
    return parsed;
  }
  const records = await dns.lookup(host, { all: true }).catch(() => []);
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('Unable to resolve stream host');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Stream host resolves to a restricted network address');
    }
  }
  return parsed;
}

interface MediaRegistryEntry {
  url: string;
  fileName: string;
  safeName: string;
  duration?: number;
  transcoded?: boolean;
  fileSize?: number;
  updatedAt: string;
}

function writeJsonAtomic(filePath: string, serialized: string) {
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, serialized, 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

function loadMediaRegistry(): Record<string, MediaRegistryEntry> {
  try {
    if (fs.existsSync(mediaRegistryPath)) {
      const raw = fs.readFileSync(mediaRegistryPath, 'utf-8');
      const parsed = JSON.parse(raw) || {};
      const compactStr = JSON.stringify(parsed);
      if (raw.length > compactStr.length + 128) {
        try {
          writeJsonAtomic(mediaRegistryPath, compactStr);
        } catch {}
      }
      return parsed;
    }
  } catch {}
  return {};
}

function saveMediaRegistry(reg: Record<string, MediaRegistryEntry>) {
  try {
    writeJsonAtomic(mediaRegistryPath, JSON.stringify(reg));
  } catch {}
}

let mediaRegistry: Record<string, MediaRegistryEntry> = loadMediaRegistry();

function parseSwfDurationSecFromDisk(filePath: string): number | undefined {
  try {
    if (!fs.existsSync(filePath)) return undefined;
    const buf = fs.readFileSync(filePath);
    if (buf.length < 12) return undefined;
    const sig = buf.subarray(0, 3).toString('ascii');
    if (sig !== 'FWS' && sig !== 'CWS') return undefined;
    const body = sig === 'CWS' ? zlib.inflateSync(buf.subarray(8)) : buf.subarray(8);
    if (body.length < 12) return undefined;
    const nBits = body[0] >> 3;
    const rectBytes = Math.ceil((5 + nBits * 4) / 8);
    if (body.length < rectBytes + 4) return undefined;
    const fps = Math.max(1, body[rectBytes + 1] + body[rectBytes] / 256 || 25);
    const rootFrames = Math.max(1, body.readUInt16LE(rectBytes + 2));
    let maxSpriteFrames = 0;
    try {
      let pos = rectBytes + 4;
      let checked = 0;
      while (pos + 2 <= body.length && checked < 4000) {
        const th = body.readUInt16LE(pos);
        const tt = th >> 6;
        let tl = th & 0x3f;
        pos += 2;
        if (tl === 0x3f) {
          if (pos + 4 > body.length) break;
          tl = body.readUInt32LE(pos);
          pos += 4;
        }
        if (tt === 0) break;
        if (tt === 39 && tl >= 4 && pos + 4 <= body.length) {
          const sf = body.readUInt16LE(pos + 2);
          if (sf > maxSpriteFrames) maxSpriteFrames = sf;
        }
        if (tl < 0 || pos + tl > body.length) break;
        pos += tl;
        checked++;
      }
    } catch {}
    const frames = Math.max(rootFrames, maxSpriteFrames);
    return frames <= 2 ? 15 : Math.max(2, Math.ceil(frames / fps));
  } catch {
    return undefined;
  }
}

function resolveUploadedFileUrl(
  fileNameOrTitle?: string,
  currentUrl?: string
): { url: string; duration?: number } | null {
  if (currentUrl && currentUrl.startsWith('/uploads/')) {
    const rel = path.basename(currentUrl.replace(/^\/uploads\//, '').split('?')[0]);
    const fullP = path.join(uploadsDir, rel);
    if (fs.existsSync(fullP)) {
      const dur = rel.toLowerCase().endsWith('.swf') ? parseSwfDurationSecFromDisk(fullP) : undefined;
      return { url: `/uploads/${rel}`, duration: dur };
    }
  }
  const fallbackFromUrl =
    currentUrl && currentUrl.startsWith('/uploads/')
      ? path
          .basename(currentUrl.split('?')[0])
          .replace(/^\d{10,15}_/, '')
      : '';
  const rawKey = (fileNameOrTitle || fallbackFromUrl || '').trim();
  if (!rawKey) return null;
  const safeKey = rawKey.replace(/[^a-zA-Z0-9._-]/g, '_').toLowerCase();
  const baseNoExt = safeKey.replace(/\.[^/.]+$/, '');

  // 1. Check mediaRegistry
  const direct = mediaRegistry[rawKey.toLowerCase()] || mediaRegistry[safeKey] || mediaRegistry[baseNoExt];
  if (direct && direct.url) {
    const rel = path.basename(direct.url.replace(/^\/uploads\//, ''));
    const fullP = path.join(uploadsDir, rel);
    if (fs.existsSync(fullP)) {
      const dur =
        direct.duration ||
        (rel.toLowerCase().endsWith('.swf') ? parseSwfDurationSecFromDisk(fullP) : undefined);
      return { url: direct.url, duration: dur };
    }
  }

  // 2. Scan uploadsDir for matching uploaded/transcoded file (including extension-stripped titles)
  try {
    const files = fs.readdirSync(uploadsDir);
    for (let i = files.length - 1; i >= 0; i--) {
      const f = files[i];
      const fLower = f.toLowerCase();
      const fNoExt = fLower.replace(/\.[^/.]+$/, '');
      if (
        fLower.endsWith(`_${safeKey}`) ||
        fLower.endsWith(`_${baseNoExt}_vlc.mp4`) ||
        fNoExt.endsWith(`_${baseNoExt}`) ||
        fLower === safeKey
      ) {
        const fullP = path.join(uploadsDir, f);
        const dur = fLower.endsWith('.swf') ? parseSwfDurationSecFromDisk(fullP) : undefined;
        return { url: `/uploads/${f}`, duration: dur };
      }
    }
  } catch {}
  return null;
}

function repairChannelMediaUrls(
  stateObj: any,
  opts: { keepActiveLiveState?: boolean } = {}
): any {
  if (!stateObj || !Array.isArray(stateObj.channels)) return stateObj;
  const keepActive = Boolean(opts.keepActiveLiveState);
  const fixItem = (it: any) => {
    if (!it) return it;
    const normalizedEnabled = it.enabled !== false;
    const u = it.url || it.videoUrl || it.imageUrl || '';
    if (u.startsWith('data:image/') || u.startsWith('/api/media/local-file')) {
      return { ...it, enabled: normalizedEnabled };
    }
    const resolved = resolveUploadedFileUrl(it.fileName || it.name || it.title, u);
    if (resolved) {
      const next: any = {
        ...it,
        enabled: normalizedEnabled,
        url: resolved.url,
        duration:
          resolved.duration && (!it.duration || it.duration === 15 || it.duration === 30)
            ? resolved.duration
            : it.duration,
        isTranscoding: false,
      };
      if ('videoUrl' in it) next.videoUrl = resolved.url;
      if ('imageUrl' in it) next.imageUrl = resolved.url;
      return next;
    }
    return { ...it, enabled: normalizedEnabled };
  };

  const fixLogoItem = (logo: any) => {
    if (!logo || typeof logo !== 'object') return logo;
    let nextLogo = { ...logo };
    if (Array.isArray(nextLogo.playlist) && nextLogo.playlist.length > 0) {
      nextLogo.playlist = nextLogo.playlist.map((item: any) => {
        if (!item) return item;
        const itemUrl = String(item.url || '');
        if (itemUrl.startsWith('data:image/')) return item;
        const res = resolveUploadedFileUrl(item.fileName || item.name || item.title, itemUrl);
        if (res) {
          const isSwf = res.url.toLowerCase().endsWith('.swf');
          return {
            ...item,
            url: res.url,
            type: isSwf ? 'swf' : item.type,
          };
        }
        return item;
      });
    }
    const u = String(nextLogo.imageUrl || nextLogo.url || '');
    const lbl = String(nextLogo.fileName || nextLogo.name || nextLogo.label || '');
    if (!u.startsWith('data:image/') || lbl.toLowerCase().endsWith('.swf')) {
      const resolved = resolveUploadedFileUrl(lbl, u.startsWith('data:image/') ? '' : u);
      if (resolved) {
        const isSwf = resolved.url.toLowerCase().endsWith('.swf');
        nextLogo.imageUrl = resolved.url;
        if ('url' in nextLogo) nextLogo.url = resolved.url;
        if (isSwf) nextLogo.mediaType = 'swf';
      } else if (Array.isArray(nextLogo.playlist) && nextLogo.playlist.length > 0) {
        const idx = Math.min(Math.max(0, nextLogo.currentIndex || 0), nextLogo.playlist.length - 1);
        const active = nextLogo.playlist[idx] || nextLogo.playlist[0];
        if (active?.url && (!u || u.startsWith('blob:'))) {
          nextLogo.imageUrl = active.url;
          if (active.type) nextLogo.mediaType = active.type;
        }
      }
    }
    return nextLogo;
  };

  if (Array.isArray(stateObj.everyNMinAds)) {
    stateObj.everyNMinAds = stateObj.everyNMinAds.map(fixItem);
  }

  stateObj.channels = stateObj.channels.map((ch: any) => {
    const g = ch.graphics
      ? {
          ...ch.graphics,
          channelLogo: fixLogoItem(ch.graphics.channelLogo),
          sponsorLogo1: fixLogoItem(ch.graphics.sponsorLogo1),
          sponsorLogo2: fixLogoItem(ch.graphics.sponsorLogo2),
          sponsorLogo3: fixLogoItem(ch.graphics.sponsorLogo3),
          sponsorLogo4: fixLogoItem(ch.graphics.sponsorLogo4),
          sponsor1Logo: ch.graphics.sponsor1Logo ? fixLogoItem(ch.graphics.sponsor1Logo) : undefined,
          sponsor2Logo: ch.graphics.sponsor2Logo ? fixLogoItem(ch.graphics.sponsor2Logo) : undefined,
        }
      : ch.graphics;

    const savedMain =
      !keepActive &&
      ch.savedMainPlaybackState &&
      typeof ch.savedMainPlaybackState.clipIndex === 'number' &&
      typeof ch.savedMainPlaybackState.currentTime === 'number'
        ? ch.savedMainPlaybackState
        : null;

    return {
      ...ch,
      loopMode: ch.loopMode === 'off' ? 'off' : 'playlist',
      loopFolders: [],
      currentClipIndex: savedMain ? savedMain.clipIndex : ch.currentClipIndex || 0,
      currentTime: savedMain ? savedMain.currentTime : ch.currentTime || 0,
      savedMainPlaybackState: keepActive
        ? ch.savedMainPlaybackState
        : ch.liveInput?.active
        ? savedMain
        : null,
      activeEveryNMinAd: keepActive && ch.activeEveryNMinAd ? fixItem(ch.activeEveryNMinAd) : null,
      everyNMinQueue: keepActive && Array.isArray(ch.everyNMinQueue)
        ? ch.everyNMinQueue.map(fixItem)
        : [],
      activeProgramId: keepActive ? ch.activeProgramId ?? null : null,
      graphics: g,
      playlist: Array.isArray(ch.playlist) ? ch.playlist.map(fixItem) : [],
      scheduledPrograms: Array.isArray(ch.scheduledPrograms)
        ? ch.scheduledPrograms.map((p: any) => ({
            ...p,
            clips: Array.isArray(p.clips) ? p.clips.map(fixItem) : [],
            playlist: Array.isArray(p.playlist) ? p.playlist.map(fixItem) : undefined,
          }))
        : [],
      everyNMinAds: Array.isArray(ch.everyNMinAds) ? ch.everyNMinAds.map(fixItem) : [],
      bottomOverlay: ch.bottomOverlay
        ? {
            ...ch.bottomOverlay,
            playlist: Array.isArray(ch.bottomOverlay.playlist)
              ? ch.bottomOverlay.playlist.map(fixItem)
              : [],
          }
        : ch.bottomOverlay,
      topOverlay: ch.topOverlay
        ? {
            ...ch.topOverlay,
            playlist: Array.isArray(ch.topOverlay.playlist)
              ? ch.topOverlay.playlist.map(fixItem)
              : [],
          }
        : ch.topOverlay,
      lShape: ch.lShape
        ? {
            ...ch.lShape,
            playlist: Array.isArray(ch.lShape.playlist)
              ? ch.lShape.playlist.map(fixItem)
              : [],
          }
        : ch.lShape,
      newsBanner: ch.newsBanner
        ? {
            ...ch.newsBanner,
            logo: ch.newsBanner.logo
              ? (() => {
                  const u = String(ch.newsBanner.logo.logoUrl || '');
                  if (!u || u.startsWith('data:image/') || u.startsWith('/api/media/local-file')) return ch.newsBanner.logo;
                  const resolved = resolveUploadedFileUrl(undefined, u);
                  return resolved
                    ? { ...ch.newsBanner.logo, logoUrl: resolved.url }
                    : ch.newsBanner.logo;
                })()
              : ch.newsBanner.logo,
          }
        : ch.newsBanner,
      newsCardPlayout: ch.newsCardPlayout
        ? (() => {
            const fixCardUrl = (raw?: string) => {
              const u = String(raw || '').trim();
              if (!u || u.startsWith('data:') || u.startsWith('/api/media/local-file') || u.startsWith('/assets/')) return u;
              const resolved = resolveUploadedFileUrl(undefined, u);
              return resolved ? resolved.url : u;
            };
            const ncp = ch.newsCardPlayout;
            return {
              ...ncp,
              defaultBgmUrl: fixCardUrl(ncp.defaultBgmUrl),
              cards: Array.isArray(ncp.cards)
                ? ncp.cards.map((card: any) => ({
                    ...card,
                    videoUrl: fixCardUrl(card.serverUrl || card.videoUrl),
                    imageUrl: fixCardUrl(card.imageServerUrl || card.imageUrl),
                    secondaryMediaUrl: fixCardUrl(card.secondaryMediaServerUrl || card.secondaryMediaUrl),
                    bgmUrl: fixCardUrl(card.bgmUrl),
                    mediaPlaylist: Array.isArray(card.mediaPlaylist)
                      ? card.mediaPlaylist.map((v: any) => ({
                          ...v,
                          url: fixCardUrl(v.serverUrl || v.url),
                        }))
                      : card.mediaPlaylist,
                    cg: card.cg
                      ? {
                          ...card.cg,
                          reporterPhotoUrl: fixCardUrl(card.cg.reporterPhotoUrl),
                          logoUrl: fixCardUrl(card.cg.logoUrl),
                        }
                      : card.cg,
                    customCgTemplate: card.customCgTemplate
                      ? {
                          ...card.customCgTemplate,
                          layers: Array.isArray(card.customCgTemplate.layers)
                            ? card.customCgTemplate.layers.map((lyr: any) => ({
                                ...lyr,
                                mediaUrl: fixCardUrl(lyr.serverUrl || lyr.mediaUrl),
                                serverUrl: fixCardUrl(lyr.serverUrl || lyr.mediaUrl),
                                sequenceUrls: Array.isArray(lyr.sequenceUrls)
                                  ? lyr.sequenceUrls.map((su: string) => fixCardUrl(su))
                                  : lyr.sequenceUrls,
                              }))
                            : card.customCgTemplate.layers,
                        }
                      : card.customCgTemplate,
                  }))
                : ncp.cards,
            };
          })()
        : ch.newsCardPlayout,
    };
  });
  return stateObj;
}

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '50mb' }));

// Allow cross-origin requests from local desktop software
app.use((req: Request, res: Response, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-File-Name');
  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }
  next();
});

const MEDIA_MIME_MAP: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
  '.m2v': 'video/mpeg',
  '.mpv': 'video/mpeg',
  '.vob': 'video/mpeg',
  '.ts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.mts': 'video/mp2t',
  '.flv': 'video/x-flv',
  '.f4v': 'video/x-flv',
  '.wmv': 'video/x-ms-wmv',
  '.asf': 'video/x-ms-asf',
  '.3gp': 'video/3gpp',
  '.3g2': 'video/3gpp2',
  '.ogv': 'video/ogg',
  '.ogg': 'video/ogg',
  '.mxf': 'application/mxf',
  '.divx': 'video/divx',
  '.xvid': 'video/x-msvideo',
  '.rm': 'application/vnd.rn-realmedia',
  '.rmvb': 'application/vnd.rn-realmedia-vbr',
  '.dat': 'video/mpeg',
  '.dv': 'video/x-dv',
  '.wtv': 'video/x-ms-wtv',
  '.hevc': 'video/hevc',
  '.h265': 'video/hevc',
  '.mp3': 'audio/mpeg',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.swf': 'application/x-shockwave-flash',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function streamFileWithRange(req: Request, res: Response, filePath: string) {
  try {
    const stat = fs.statSync(filePath);
    const total = stat.size;
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MEDIA_MIME_MAP[ext] || 'application/octet-stream';

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');

    if (req.method === 'HEAD') {
      res.status(200).setHeader('Content-Length', String(total)).end();
      return;
    }

    const range = req.headers.range;
    if (range) {
      const match = range.match(/bytes=(\d*)-(\d*)/);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        let end = match[2] ? Math.min(total - 1, parseInt(match[2], 10)) : total - 1;
        // Stream open-ended video ranges in 32 MB chunks so 4K/100Mbps playback & seeking never stall
        const MAX_OPEN_RANGE_CHUNK = 32 * 1024 * 1024;
        if (!match[2] && end - start + 1 > MAX_OPEN_RANGE_CHUNK) {
          end = Math.min(total - 1, start + MAX_OPEN_RANGE_CHUNK - 1);
        }
        if (start >= total || start > end) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }
        const chunkSize = end - start + 1;
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(chunkSize));
        const stream = fs.createReadStream(filePath, {
          start,
          end,
          highWaterMark: 512 * 1024,
        });
        req.on('close', () => {
          stream.destroy();
        });
        stream.on('error', () => {
          if (!res.headersSent) res.status(500).end();
        });
        stream.pipe(res);
        return;
      }
    }

    res.status(200);
    res.setHeader('Content-Length', String(total));
    const stream = fs.createReadStream(filePath, { highWaterMark: 512 * 1024 });
    req.on('close', () => {
      stream.destroy();
    });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    stream.pipe(res);
  } catch {
    if (!res.headersSent) res.status(404).send('Media not found');
  }
}

// Serve uploaded media files statically from /uploads with range support & automatic filename fallback
app.use(
  '/uploads',
  express.static(uploadsDir, { acceptRanges: true, maxAge: '1d' }),
  (req: Request, res: Response, next) => {
    try {
      const rawBase = decodeURIComponent(path.basename(req.path || '')).replace(/^\d{10,15}_/, '');
      if (rawBase) {
        const resolved = resolveUploadedFileUrl(rawBase);
        if (resolved && resolved.url) {
          const rel = path.basename(resolved.url.replace(/^\/uploads\//, ''));
          const fullPath = path.join(uploadsDir, rel);
          if (fs.existsSync(fullPath)) {
            streamFileWithRange(req, res, fullPath);
            return;
          }
        }
      }
    } catch {}
    next();
  }
);

// Serve local Ruffle Flash engine files from node_modules/@ruffle-rs/ruffle without duplicating 28 MB into public/ruffle
const ruffleNodeModulesDir = path.join(process.cwd(), 'node_modules', '@ruffle-rs', 'ruffle');
const publicRuffleDir = path.join(process.cwd(), 'public', 'ruffle');
if (fs.existsSync(ruffleNodeModulesDir)) {
  app.use('/ruffle', express.static(ruffleNodeModulesDir, { maxAge: '7d' }));
}
if (fs.existsSync(publicRuffleDir)) {
  app.use('/ruffle', express.static(publicRuffleDir, { maxAge: '7d' }));
}
const aistudioAssetsDir = path.join(process.cwd(), 'public', 'assets', 'aistudio');
if (fs.existsSync(aistudioAssetsDir)) {
  app.use('/assets/aistudio', express.static(aistudioAssetsDir, { maxAge: '1d' }));
}

// Load persistent playout state from disk if available
function loadPersistedState(): any {
  try {
    if (fs.existsSync(stateFilePath)) {
      const raw = fs.readFileSync(stateFilePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.channels)) {
        const repaired = repairChannelMediaUrls(parsed, { keepActiveLiveState: false });
        const compacted = compactPlayoutStateEnvelope(repaired);
        const compactStr = JSON.stringify(compacted);
        if (raw.length > compactStr.length + 256) {
          try {
            writeJsonAtomic(stateFilePath, compactStr);
          } catch {}
        }
        return compacted;
      }
    }
  } catch {}
  return {
    appName: 'ASHOKA PLAYOUT',
    updatedAt: new Date().toISOString(),
    everyNMinEnabled: false,
    everyNMinInterval: 15,
    isLicensed: false,
    channels: [],
  };
}

function savePersistedState(stateObj: any) {
  try {
    const repaired = repairChannelMediaUrls(stateObj, { keepActiveLiveState: false });
    const compacted = compactPlayoutStateEnvelope(repaired);
    syncedPlayoutState = compacted;
    writeJsonAtomic(stateFilePath, JSON.stringify(compacted));
  } catch {}
}

function loadCgBackendState(): any {
  try {
    if (fs.existsSync(cgStateFilePath)) {
      const raw = fs.readFileSync(cgStateFilePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const wrapped = repairChannelMediaUrls(
          {
            channels: [
              {
                bottomOverlay: parsed.bottomOverlay,
                topOverlay: parsed.topOverlay,
                lShape: parsed.lShape,
                graphics: parsed.graphics,
                newsBanner: parsed.newsBanner,
                newsCardPlayout: parsed.newsCardPlayout,
              },
            ],
          },
          { keepActiveLiveState: false }
        );
        const repairedCh = wrapped?.channels?.[0] || {};
        const compacted = compactCgStatePayload({
          ok: true,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
          updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
          channelId: parsed.channelId || 1,
          bottomOverlay: repairedCh.bottomOverlay ?? parsed.bottomOverlay ?? null,
          topOverlay: repairedCh.topOverlay ?? parsed.topOverlay ?? null,
          lShape: repairedCh.lShape ?? parsed.lShape ?? null,
          graphics: repairedCh.graphics ?? parsed.graphics ?? null,
          newsBanner: repairedCh.newsBanner ?? parsed.newsBanner ?? null,
          newsCardPlayout: repairedCh.newsCardPlayout ?? parsed.newsCardPlayout ?? null,
        });
        const compactStr = JSON.stringify(compacted);
        if (raw.length > compactStr.length + 128) {
          try {
            writeJsonAtomic(cgStateFilePath, compactStr);
          } catch {}
        }
        return compacted;
      }
    }
  } catch {}
  return {
    ok: true,
    updatedAt: new Date().toISOString(),
    updatedAtMs: 0,
    bottomOverlay: null,
    topOverlay: null,
    lShape: null,
    graphics: null,
    newsBanner: null,
    newsCardPlayout: null,
  };
}

let syncedCgState: any = loadCgBackendState();

function saveCgBackendState(cgPayload: any): any {
  try {
    const wrapped = repairChannelMediaUrls(
      {
        channels: [
          {
            bottomOverlay: cgPayload?.bottomOverlay ?? null,
            topOverlay: cgPayload?.topOverlay ?? null,
            lShape: cgPayload?.lShape ?? null,
            graphics: cgPayload?.graphics ?? null,
            newsBanner: cgPayload?.newsBanner ?? null,
            newsCardPlayout: cgPayload?.newsCardPlayout ?? null,
          },
        ],
      },
      { keepActiveLiveState: false }
    );
    const repairedCh = wrapped?.channels?.[0] || {};
    syncedCgState = compactCgStatePayload({
      ok: true,
      updatedAt: new Date().toISOString(),
      updatedAtMs:
        typeof cgPayload?.updatedAtMs === 'number' ? cgPayload.updatedAtMs : Date.now(),
      channelId: cgPayload?.channelId || 1,
      bottomOverlay: repairedCh.bottomOverlay ?? cgPayload?.bottomOverlay ?? null,
      topOverlay: repairedCh.topOverlay ?? cgPayload?.topOverlay ?? null,
      lShape: repairedCh.lShape ?? cgPayload?.lShape ?? null,
      graphics: repairedCh.graphics ?? cgPayload?.graphics ?? null,
      newsBanner: repairedCh.newsBanner ?? cgPayload?.newsBanner ?? null,
      newsCardPlayout: repairedCh.newsCardPlayout ?? cgPayload?.newsCardPlayout ?? null,
    });
    writeJsonAtomic(cgStateFilePath, JSON.stringify(syncedCgState));
  } catch {}
  return syncedCgState;
}

let syncedPlayoutState: any = loadPersistedState();

// Real System CPU Percentage Sampler (os.cpus() delta across all cores)
function readCpuSnapshot() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    for (const type of Object.keys(cpu.times) as Array<keyof typeof cpu.times>) {
      total += cpu.times[type];
    }
    idle += cpu.times.idle;
  }
  return { idle, total };
}

let prevCpuSnap = readCpuSnapshot();
let currentRealCpuPercent = 8;

setInterval(() => {
  try {
    const nextSnap = readCpuSnapshot();
    const idleDiff = nextSnap.idle - prevCpuSnap.idle;
    const totalDiff = nextSnap.total - prevCpuSnap.total;
    prevCpuSnap = nextSnap;
    if (totalDiff > 0) {
      const usage = Math.round((1 - idleDiff / totalDiff) * 100);
      currentRealCpuPercent = Math.max(1, Math.min(100, usage));
    }
  } catch {}
}, 1500);

// 1. Health & Real System CPU/RAM Telemetry API
app.get(['/api/health', '/api/system/stats'], (_req: Request, res: Response) => {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const ramPercent = totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0;
  const licenseEval = evaluateLicenseStatus(syncedPlayoutState.licenseRecord);

  res.json({
    status: 'ok',
    version: 'Ashoka Playout',
    serverTimeIso: new Date().toISOString(),
    cpuPercent: currentRealCpuPercent,
    cpuCores: os.cpus().length,
    ramPercent,
    usedRamGb: Number((usedMem / (1024 * 1024 * 1024)).toFixed(1)),
    totalRamGb: Number((totalMem / (1024 * 1024 * 1024)).toFixed(1)),
    app: 'Ashoka Playout - Single-Channel Playout Automation Studio',
    channels: 1,
    uptime: process.uptime(),
    licenseStatus: licenseEval,
    playoutState: syncedPlayoutState,
  });
});

// 1a-3. Hardware Multi-Display Output Discovery (Detects 1, 2, 3, 4+ Connected Displays on Windows / Linux)
app.get('/api/system/displays', async (_req: Request, res: Response) => {
  const detectedDisplays: Array<{
    index: number;
    id: string;
    name: string;
    resolution: string;
    isPrimary: boolean;
    connected: boolean;
    left?: number;
    top?: number;
    width?: number;
    height?: number;
  }> = [];

  try {
    if (process.platform === 'win32') {
      const { stdout } = await execFileAsync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Screen]::AllScreens | Select-Object DeviceName, Primary, @{N='Width';E={$_.Bounds.Width}}, @{N='Height';E={$_.Bounds.Height}}, @{N='Left';E={$_.Bounds.X}}, @{N='Top';E={$_.Bounds.Y}} | ConvertTo-Json -Compress",
        ],
        { timeout: 1800 }
      );
      if (stdout && stdout.trim()) {
        const parsed = JSON.parse(stdout.trim());
        const list = Array.isArray(parsed) ? parsed : [parsed];
        list.forEach((scr: any, idx: number) => {
          const w = Number(scr?.Width) || 1920;
          const h = Number(scr?.Height) || 1080;
          const num = idx + 1;
          detectedDisplays.push({
            index: num,
            id: `display-${num}`,
            name: scr?.Primary
              ? `Display ${num} — Primary Studio Monitor (${w}×${h})`
              : `Display ${num} — TV / HDMI Playout Output (${w}×${h})`,
            resolution: `${w}×${h}`,
            isPrimary: Boolean(scr?.Primary),
            connected: true,
            left: Number(scr?.Left) || 0,
            top: Number(scr?.Top) || 0,
            width: w,
            height: h,
          });
        });
      }
    } else {
      const { stdout } = await execFileAsync('xrandr', ['--query'], { timeout: 1000 }).catch(
        () => ({ stdout: '' })
      );
      if (stdout && stdout.trim()) {
        const lines = stdout.trim().split('\n');
        let idx = 0;
        for (const line of lines) {
          if (line.includes(' connected')) {
            idx++;
            const parts = line.trim().split(/\s+/);
            const portName = parts[0] || `HDMI-${idx}`;
            const isPrim = line.includes('primary');
            const resMatch = line.match(/(\d{3,5})x(\d{3,5})\+(\d+)\+(\d+)/);
            const w = resMatch ? Number(resMatch[1]) : 1920;
            const h = resMatch ? Number(resMatch[2]) : 1080;
            const left = resMatch ? Number(resMatch[3]) : (idx - 1) * 1920;
            const top = resMatch ? Number(resMatch[4]) : 0;
            detectedDisplays.push({
              index: idx,
              id: `display-${idx}`,
              name: isPrim
                ? `Display ${idx} (${portName}) — Primary Monitor (${w}×${h})`
                : `Display ${idx} (${portName}) — Broadcast Output (${w}×${h})`,
              resolution: `${w}×${h}`,
              isPrimary: isPrim,
              connected: true,
              left,
              top,
              width: w,
              height: h,
            });
          }
        }
      }
    }
  } catch {}

  res.json({
    success: true,
    detectedCount: detectedDisplays.length,
    displays: detectedDisplays,
  });
});

let cachedSystemFontsList: string[] | null = null;

// 1a-4. Local System Fonts Discovery (Windows/Linux/macOS installed fonts)
app.get('/api/system-fonts', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  if (!forceRefresh && cachedSystemFontsList && cachedSystemFontsList.length > 0) {
    res.json({ success: true, fonts: cachedSystemFontsList });
    return;
  }

  const foundSet = new Set<string>();
  const addFont = (raw: string) => {
    const clean = String(raw || '')
      .trim()
      .replace(/^["']+|["']+$/g, '')
      .split(',')[0]
      .trim();
    if (clean && clean.length >= 2 && clean.length <= 80) {
      foundSet.add(clean);
    }
  };

  try {
    if (process.platform === 'win32') {
      const { stdout } = await execFileAsync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          'Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }',
        ],
        { timeout: 2500 }
      ).catch(() => ({ stdout: '' }));
      stdout.split(/\r?\n/).forEach(addFont);
    } else {
      const { stdout } = await execFileAsync('fc-list', [':', 'family'], {
        timeout: 2000,
      }).catch(() => ({ stdout: '' }));
      stdout.split(/\r?\n/).forEach((line) => {
        line.split(',').forEach(addFont);
      });
    }
  } catch {}

  const homeDir = os.homedir();
  const fontDirs =
    process.platform === 'win32'
      ? [
          path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'),
          path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts'),
        ]
      : [
          '/usr/share/fonts',
          '/usr/local/share/fonts',
          path.join(homeDir, '.fonts'),
          path.join(homeDir, '.local', 'share', 'fonts'),
          '/System/Library/Fonts',
          '/Library/Fonts',
        ];
  const walkFonts = (dir: string, depth = 0) => {
    if (!dir || depth > 4) return;
    try {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          walkFonts(path.join(dir, entry.name), depth + 1);
        } else if (/\.(ttf|otf|ttc|woff2?)$/i.test(entry.name)) {
          const base = entry.name
            .replace(/\.(ttf|otf|ttc|woff2?)$/i, '')
            .replace(/[-_](Regular|Bold|Italic|Medium|SemiBold|ExtraBold|Light|Thin)$/i, '')
            .replace(/[-_]+/g, ' ');
          addFont(base);
        }
        if (foundSet.size >= 600) break;
      }
    } catch {}
  };
  for (const d of fontDirs) {
    if (foundSet.size >= 800) break;
    walkFonts(d, 0);
  }

  // Merge user-installed custom fonts from /public/uploads/fonts
  const customFonts = loadCustomFontsRegistry();
  for (const cf of customFonts) {
    addFont(cf.family);
  }

  const sorted = Array.from(foundSet).sort((a, b) => a.localeCompare(b));
  cachedSystemFontsList = sorted;
  res.json({ success: true, fonts: sorted, count: sorted.length });
});

interface CustomFontEntry {
  family: string;
  fileName: string;
  url: string;
  format: string;
  installedAt: string;
}

const customFontsDir = path.join(uploadsDir, 'fonts');
if (!fs.existsSync(customFontsDir)) {
  fs.mkdirSync(customFontsDir, { recursive: true });
}
const customFontsRegistryPath = path.join(dataDir, 'custom_fonts.json');

function loadCustomFontsRegistry(): CustomFontEntry[] {
  try {
    if (fs.existsSync(customFontsRegistryPath)) {
      const parsed = JSON.parse(fs.readFileSync(customFontsRegistryPath, 'utf-8'));
      if (Array.isArray(parsed)) {
        return parsed.filter((f) => f && f.family && f.fileName && fs.existsSync(path.join(customFontsDir, f.fileName)));
      }
    }
  } catch {}
  // Also auto-discover any font files dropped directly into uploads/fonts
  try {
    const entries: CustomFontEntry[] = [];
    for (const fname of fs.readdirSync(customFontsDir)) {
      if (!/\.(ttf|otf|woff2?)$/i.test(fname)) continue;
      const ext = path.extname(fname).toLowerCase();
      const family = fname
        .replace(/^\d{10,15}_/, '')
        .replace(/\.(ttf|otf|woff2?)$/i, '')
        .replace(/[-_]+/g, ' ')
        .trim();
      const format =
        ext === '.woff2' ? 'woff2' : ext === '.woff' ? 'woff' : ext === '.otf' ? 'opentype' : 'truetype';
      entries.push({
        family: family || fname,
        fileName: fname,
        url: `/uploads/fonts/${encodeURIComponent(fname)}`,
        format,
        installedAt: new Date().toISOString(),
      });
    }
    return entries;
  } catch {
    return [];
  }
}

function saveCustomFontsRegistry(list: CustomFontEntry[]) {
  try {
    fs.writeFileSync(customFontsRegistryPath, JSON.stringify(list, null, 2), 'utf-8');
  } catch {}
}

// 1a-5. Custom Installed Fonts List, CSS @font-face Stylesheet & Upload (.ttf/.otf/.woff/.woff2)
app.get('/api/fonts/list', (_req: Request, res: Response) => {
  const fonts = loadCustomFontsRegistry();
  res.json({ success: true, fonts });
});

app.get('/api/fonts/custom.css', (_req: Request, res: Response) => {
  const fonts = loadCustomFontsRegistry();
  const css = fonts
    .map((f) => {
      const safeFamily = f.family.replace(/["\\]/g, '');
      return `@font-face {\n  font-family: "${safeFamily}";\n  src: url("${f.url}") format("${f.format}");\n  font-display: swap;\n}`;
    })
    .join('\n\n');
  res.setHeader('Content-Type', 'text/css; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.send(css);
});

app.post('/api/fonts/upload', async (req: Request, res: Response) => {
  try {
    const rawHeaderName =
      (req.headers['x-file-name'] as string) ||
      (req.query.name as string) ||
      `custom_font_${Date.now()}.ttf`;
    const decodedName = decodeURIComponent(rawHeaderName);
    const ext = path.extname(decodedName).toLowerCase();
    if (!['.ttf', '.otf', '.woff', '.woff2'].includes(ext)) {
      res.status(400).json({ success: false, error: 'Only .ttf, .otf, .woff, .woff2 fonts are supported' });
      return;
    }
    const safeName = decodedName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const finalFileName = `${Date.now()}_${safeName}`;
    const targetPath = path.join(customFontsDir, finalFileName);
    if (!isSafeConfinedPath(path.resolve(customFontsDir), targetPath)) {
      res.status(400).json({ success: false, error: 'Invalid font path' });
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const ws = fs.createWriteStream(targetPath);
      req.pipe(ws);
      ws.on('finish', resolve);
      ws.on('error', reject);
      req.on('error', reject);
    });

    const family = decodedName
      .replace(/\.(ttf|otf|woff2?)$/i, '')
      .replace(/[-_](Regular|Bold|Italic|Medium|SemiBold|ExtraBold|Light|Thin)$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim() || `Custom Font ${Date.now()}`;
    const format =
      ext === '.woff2' ? 'woff2' : ext === '.woff' ? 'woff' : ext === '.otf' ? 'opentype' : 'truetype';
    const url = `/uploads/fonts/${encodeURIComponent(finalFileName)}`;

    const existing = loadCustomFontsRegistry().filter(
      (f) => f.family.toLowerCase() !== family.toLowerCase()
    );
    existing.unshift({
      family,
      fileName: finalFileName,
      url,
      format,
      installedAt: new Date().toISOString(),
    });
    saveCustomFontsRegistry(existing);
    cachedSystemFontsList = null;

    res.json({ success: true, family, url, fileName: finalFileName });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Font upload failed' });
  }
});

// 1b. Kanishq Master Key License Activation & Lock Endpoint
app.post('/api/playout/license/activate', (req: Request, res: Response) => {
  const { masterKey, clientName, licenseKey, startDate, expiryDate } = req.body || {};
  if (String(masterKey || '').trim() !== KANISHQ_MASTER_KEY) {
    res.status(403).json({
      success: false,
      error: 'Invalid Kanishq Master Key! Unauthorized license modification blocked.',
    });
    return;
  }
  const cleanClient = String(clientName || '').trim();
  const cleanExpiry = String(expiryDate || '').trim();
  if (!cleanClient || !cleanExpiry) {
    res.status(400).json({
      success: false,
      error: 'Client Name and Expiry Date are required.',
    });
    return;
  }
  const cleanStart = String(startDate || new Date().toISOString().slice(0, 10)).trim();
  const cleanLicenseKey = String(licenseKey || `ASHOKA-${cleanClient.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)}`).trim();

  const recordBase = {
    clientName: cleanClient,
    licenseKey: cleanLicenseKey,
    startDate: cleanStart,
    expiryDate: cleanExpiry,
    isLocked: true,
    activatedAt: new Date().toISOString(),
  };
  const signature = computeLicenseSignature(recordBase);
  const signedRecord: StationLicenseRecord = {
    ...recordBase,
    signature,
  };

  const evaluated = evaluateLicenseStatus(signedRecord);
  syncedPlayoutState = {
    ...syncedPlayoutState,
    updatedAt: new Date().toISOString(),
    licenseRecord: signedRecord,
    isLicensed: evaluated.isValidAndActive,
  };
  savePersistedState(syncedPlayoutState);

  res.json({
    success: true,
    licenseRecord: signedRecord,
    licenseStatus: evaluated,
    isLicensed: evaluated.isValidAndActive,
  });
});

// 2. Playout State Sync & Persistent Save (Single Channel + Live Input + CG + Programs + Every N Min)
app.post(['/api/playout/state', '/api/playout/save'], (req: Request, res: Response) => {
  if (req.body && Array.isArray(req.body.channels)) {
    // Only accept a licenseRecord if its cryptographic Kanishq signature is 100% valid
    let nextLicenseRecord: StationLicenseRecord | undefined = syncedPlayoutState.licenseRecord;
    if (req.body.licenseRecord && verifyLicenseSignature(req.body.licenseRecord)) {
      nextLicenseRecord = req.body.licenseRecord;
    }
    const evaluated = evaluateLicenseStatus(nextLicenseRecord);

    syncedPlayoutState = {
      appName: 'ASHOKA PLAYOUT',
      updatedAt: new Date().toISOString(),
      updatedAtMs: typeof req.body.updatedAtMs === 'number' ? req.body.updatedAtMs : Date.now(),
      everyNMinAds: Array.isArray(req.body.everyNMinAds)
        ? req.body.everyNMinAds
        : syncedPlayoutState.everyNMinAds || [],
      everyNMinEnabled: req.body.everyNMinEnabled ?? syncedPlayoutState.everyNMinEnabled ?? false,
      everyNMinInterval: req.body.everyNMinInterval ?? syncedPlayoutState.everyNMinInterval ?? 15,
      licenseRecord: nextLicenseRecord,
      isLicensed: evaluated.isValidAndActive,
      channels: req.body.channels.slice(0, 1),
    };
    savePersistedState(syncedPlayoutState);
  }
  res.json({
    success: true,
    savedAt: syncedPlayoutState.updatedAt,
    state: syncedPlayoutState,
  });
});

app.get(['/api/playout/state', '/api/playout/load'], (_req: Request, res: Response) => {
  syncedPlayoutState = loadPersistedState();
  const evaluated = evaluateLicenseStatus(syncedPlayoutState.licenseRecord);
  syncedPlayoutState.isLicensed = evaluated.isValidAndActive;
  res.json(syncedPlayoutState);
});

// 2a-live. High-speed real-time live sync bridge for 2nd Display / isolated kiosk profiles
let livePlayoutSyncSnapshot: any = null;
let lastLiveSyncSeq = 0;
let lastLiveSyncHostSessionId = '';

// Cross-process WebRTC signaling & Display 2 open/closed status bridge (for isolated WebView2 profiles)
interface RtcSignalEnvelope {
  id: number;
  target: 'host' | 'viewer';
  viewerId: string;
  payload: any;
  createdAtMs: number;
}
let nextRtcSignalId = 1;
const rtcSignalQueue: RtcSignalEnvelope[] = [];
let displayOutputStatus: { open: boolean; updatedAtMs: number } = {
  open: false,
  updatedAtMs: 0,
};
let relayedCameraFrame: { dataUrl: string; sourceType: string; updatedAtMs: number; seq: number } = {
  dataUrl: '',
  sourceType: 'camera',
  updatedAtMs: 0,
  seq: 0,
};

app.post('/api/display/status', (req: Request, res: Response) => {
  try {
    const open = Boolean(req.body?.open);
    displayOutputStatus = { open, updatedAtMs: Date.now() };
    res.json({ ok: true, ...displayOutputStatus });
  } catch {
    res.json({ ok: false });
  }
});

app.get('/api/display/status', (_req: Request, res: Response) => {
  res.json(displayOutputStatus);
});

app.post('/api/display/camera-frame', (req: Request, res: Response) => {
  try {
    if (req.body?.active === false) {
      relayedCameraFrame = {
        dataUrl: '',
        sourceType: relayedCameraFrame.sourceType,
        updatedAtMs: 0,
        seq: relayedCameraFrame.seq,
      };
      res.json({ ok: true, active: false });
      return;
    }
    const raw = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const isAllowedImg =
      raw.startsWith('data:image/jpeg;base64,') || raw.startsWith('data:image/webp;base64,');
    if (!isAllowedImg || raw.length > 1_500_000) {
      res.json({ ok: false });
      return;
    }
    const sourceType = req.body?.sourceType === 'scene' ? 'scene' : 'camera';
    const nextSeq = relayedCameraFrame.seq + 1;
    relayedCameraFrame = { dataUrl: raw, sourceType, updatedAtMs: Date.now(), seq: nextSeq };
    res.json({ ok: true, seq: nextSeq });
  } catch {
    res.json({ ok: false });
  }
});

app.get('/api/display/camera-frame', (req: Request, res: Response) => {
  const now = Date.now();
  if (!relayedCameraFrame.dataUrl || now - relayedCameraFrame.updatedAtMs > 4000) {
    relayedCameraFrame.dataUrl = '';
    res.json({ active: false, seq: 0 });
    return;
  }
  const sinceSeq = Number(req.query.sinceSeq || 0) || 0;
  if (sinceSeq > 0 && sinceSeq === relayedCameraFrame.seq) {
    res.json({
      active: true,
      unchanged: true,
      seq: relayedCameraFrame.seq,
      sourceType: relayedCameraFrame.sourceType,
    });
    return;
  }
  res.json({
    active: true,
    seq: relayedCameraFrame.seq,
    updatedAtMs: relayedCameraFrame.updatedAtMs,
    sourceType: relayedCameraFrame.sourceType,
    dataUrl: relayedCameraFrame.dataUrl,
  });
});

app.post('/api/rtc/signal', (req: Request, res: Response) => {
  try {
    const target = req.body?.target === 'host' ? 'host' : 'viewer';
    const viewerId = String(req.body?.viewerId || '');
    const payload = req.body?.payload;
    if (payload && typeof payload === 'object') {
      const now = Date.now();
      const id = nextRtcSignalId++;
      rtcSignalQueue.push({ id, target, viewerId, payload, createdAtMs: now });
      if (rtcSignalQueue.length > 200) {
        rtcSignalQueue.splice(0, rtcSignalQueue.length - 200);
      }
      // Prune entries older than 30s
      while (rtcSignalQueue.length > 0 && now - rtcSignalQueue[0].createdAtMs > 30000) {
        rtcSignalQueue.shift();
      }
      res.json({ ok: true, id });
      return;
    }
    res.json({ ok: false });
  } catch {
    res.json({ ok: false });
  }
});

app.get('/api/rtc/signal', (req: Request, res: Response) => {
  try {
    const role = req.query.role === 'host' ? 'host' : 'viewer';
    const viewerId = String(req.query.viewerId || '');
    const after = Number(req.query.after || 0) || 0;
    const now = Date.now();
    const messages = rtcSignalQueue.filter((item) => {
      if (item.id <= after) return false;
      if (now - item.createdAtMs > 30000) return false;
      if (item.target !== role) return false;
      if (role === 'viewer' && viewerId && item.viewerId && item.viewerId !== viewerId) {
        return false;
      }
      return true;
    });
    const lastId = messages.length > 0 ? messages[messages.length - 1].id : after;
    res.json({ messages, lastId });
  } catch {
    res.json({ messages: [], lastId: 0 });
  }
});

app.post('/api/playout/live-sync', (req: Request, res: Response) => {
  try {
    if (req.body && req.body.channel) {
      const incomingSeq = typeof req.body.syncSeq === 'number' ? req.body.syncSeq : 0;
      const incomingSessionId =
        typeof req.body.hostSessionId === 'string' ? req.body.hostSessionId.trim() : '';
      const isNewHostSession =
        (incomingSessionId && incomingSessionId !== lastLiveSyncHostSessionId) ||
        (incomingSeq > 0 && incomingSeq <= 5 && lastLiveSyncSeq > 10) ||
        (incomingSeq > 0 && lastLiveSyncSeq - incomingSeq > 25);

      if (isNewHostSession) {
        if (incomingSessionId) {
          lastLiveSyncHostSessionId = incomingSessionId;
        }
        lastLiveSyncSeq = incomingSeq;
      } else if (incomingSeq > 2 && lastLiveSyncSeq > 0 && incomingSeq < lastLiveSyncSeq) {
        res.json({ ok: true, ignoredStale: true });
        return;
      } else if (incomingSeq > 0) {
        if (incomingSessionId && !lastLiveSyncHostSessionId) {
          lastLiveSyncHostSessionId = incomingSessionId;
        }
        lastLiveSyncSeq = incomingSeq;
      }

      const repairedWrapper = repairChannelMediaUrls(
        { channels: [req.body.channel] },
        { keepActiveLiveState: true }
      );
      const repairedChannel = compactChannel(repairedWrapper?.channels?.[0] || req.body.channel, {
        keepActiveLiveState: true,
      });
      livePlayoutSyncSnapshot = {
        ...req.body,
        channel: repairedChannel,
        serverTimestampMs: Date.now(),
      };
    }
    res.json({ ok: true });
  } catch {
    res.json({ ok: false });
  }
});

app.get('/api/playout/live-sync', (req: Request, res: Response) => {
  const sinceSeq = Number(req.query.sinceSeq || 0) || 0;
  if (sinceSeq > 0 && lastLiveSyncSeq > 0 && sinceSeq === lastLiveSyncSeq && livePlayoutSyncSnapshot) {
    res.json({ unchanged: true, syncSeq: lastLiveSyncSeq });
    return;
  }
  if (livePlayoutSyncSnapshot && livePlayoutSyncSnapshot.channel) {
    res.json(livePlayoutSyncSnapshot);
    return;
  }
  const evaluated = evaluateLicenseStatus(syncedPlayoutState.licenseRecord);
  res.json({
    updatedAtMs: syncedPlayoutState.updatedAtMs || 0,
    isLicensed: evaluated.isValidAndActive,
    licenseRecord: syncedPlayoutState.licenseRecord || null,
    channel: syncedPlayoutState.channels?.[0] || null,
    time: 0,
  });
});

// 2a-cg. Dedicated CG Backend State API (Overlay, L-Shape, Ticker, Logo sync independent of video pipeline)
app.get('/api/cg/state', (_req: Request, res: Response) => {
  syncedCgState = loadCgBackendState();
  res.json(syncedCgState);
});

app.post('/api/cg/save', (req: Request, res: Response) => {
  try {
    const savedCg = saveCgBackendState(req.body || {});
    if (Array.isArray(syncedPlayoutState.channels) && syncedPlayoutState.channels[0]) {
      const ch0 = syncedPlayoutState.channels[0];
      syncedPlayoutState.channels[0] = {
        ...ch0,
        bottomOverlay: savedCg.bottomOverlay ?? ch0.bottomOverlay,
        topOverlay: savedCg.topOverlay ?? ch0.topOverlay,
        lShape: savedCg.lShape ?? ch0.lShape,
        graphics: savedCg.graphics ?? ch0.graphics,
        newsBanner: savedCg.newsBanner ?? ch0.newsBanner,
        newsCardPlayout: savedCg.newsCardPlayout ?? ch0.newsCardPlayout,
      };
    }
    if (livePlayoutSyncSnapshot && livePlayoutSyncSnapshot.channel) {
      livePlayoutSyncSnapshot = {
        ...livePlayoutSyncSnapshot,
        channel: {
          ...livePlayoutSyncSnapshot.channel,
          bottomOverlay: savedCg.bottomOverlay ?? livePlayoutSyncSnapshot.channel.bottomOverlay,
          topOverlay: savedCg.topOverlay ?? livePlayoutSyncSnapshot.channel.topOverlay,
          lShape: savedCg.lShape ?? livePlayoutSyncSnapshot.channel.lShape,
          graphics: savedCg.graphics ?? livePlayoutSyncSnapshot.channel.graphics,
          newsBanner: savedCg.newsBanner ?? livePlayoutSyncSnapshot.channel.newsBanner,
          newsCardPlayout:
            savedCg.newsCardPlayout ?? livePlayoutSyncSnapshot.channel.newsCardPlayout,
        },
        serverTimestampMs: Date.now(),
      };
    }
    res.json({ ok: true, ...savedCg });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Failed to save CG state' });
  }
});

interface NewsBannerPresetRecord {
  id: string;
  name: string;
  savedAt: string;
  config: any;
}

function loadNewsBannerPresets(): NewsBannerPresetRecord[] {
  try {
    if (fs.existsSync(newsBannerPresetsFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(newsBannerPresetsFilePath, 'utf-8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

function saveNewsBannerPresets(list: NewsBannerPresetRecord[]) {
  try {
    writeJsonAtomic(newsBannerPresetsFilePath, JSON.stringify(list, null, 2));
  } catch {}
}

app.get('/api/news-banner/presets', (_req: Request, res: Response) => {
  res.json({ success: true, presets: loadNewsBannerPresets() });
});

app.post('/api/news-banner/presets', (req: Request, res: Response) => {
  try {
    const rawName = String(req.body?.name || '').trim();
    const config = req.body?.config;
    if (!rawName || !config || typeof config !== 'object') {
      res.status(400).json({ success: false, error: 'Preset name and config are required' });
      return;
    }
    const existing = loadNewsBannerPresets();
    const id =
      String(req.body?.id || '').trim() ||
      `nb-preset-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const record: NewsBannerPresetRecord = {
      id,
      name: rawName,
      savedAt: new Date().toISOString(),
      config,
    };
    const filtered = existing.filter((p) => p.id !== id);
    const updated = [record, ...filtered].slice(0, 50);
    saveNewsBannerPresets(updated);
    res.json({ success: true, preset: record, presets: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to save preset' });
  }
});

app.delete('/api/news-banner/presets/:id', (req: Request, res: Response) => {
  try {
    const targetId = decodeURIComponent(String(req.params.id || '')).trim();
    const existing = loadNewsBannerPresets();
    const updated = existing.filter((p) => p.id !== targetId);
    saveNewsBannerPresets(updated);
    res.json({ success: true, presets: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to delete preset' });
  }
});

function loadNewsCardCgTemplates(): NewsCardCustomCgTemplate[] {
  try {
    if (fs.existsSync(newsCardCgTemplatesFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(newsCardCgTemplatesFilePath, 'utf-8'));
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {}
  const starters = createStarterCustomCgTemplates('');
  saveNewsCardCgTemplates(starters);
  return starters;
}

function saveNewsCardCgTemplates(list: NewsCardCustomCgTemplate[]) {
  try {
    writeJsonAtomic(newsCardCgTemplatesFilePath, JSON.stringify(list, null, 2));
  } catch {}
}

app.get('/api/news-card-cg/templates', (_req: Request, res: Response) => {
  res.json({ success: true, templates: loadNewsCardCgTemplates() });
});

app.post('/api/news-card-cg/templates', (req: Request, res: Response) => {
  try {
    const rawTpl = req.body?.template as NewsCardCustomCgTemplate | undefined;
    const name = String(rawTpl?.name || req.body?.name || '').trim();
    if (!rawTpl || !name || !Array.isArray(rawTpl.layers)) {
      res.status(400).json({ success: false, error: 'CG Template name and layers are required' });
      return;
    }
    const existing = loadNewsCardCgTemplates();
    const nowIso = new Date().toISOString();
    const id =
      String(rawTpl.id || req.body?.id || '').trim() ||
      `cg_tpl_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const record: NewsCardCustomCgTemplate = {
      ...rawTpl,
      id,
      name,
      isDefault: Boolean(rawTpl.isDefault),
      createdAt: rawTpl.createdAt || nowIso,
      updatedAt: nowIso,
    };
    const existsIdx = existing.findIndex((t) => t.id === id);
    const updated =
      existsIdx >= 0
        ? existing.map((t, idx) => (idx === existsIdx ? record : t))
        : [record, ...existing];
    saveNewsCardCgTemplates(updated.slice(0, 80));
    res.json({ success: true, template: record, templates: updated.slice(0, 80) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to save CG template' });
  }
});

app.delete('/api/news-card-cg/templates/:id', (req: Request, res: Response) => {
  try {
    const targetId = decodeURIComponent(String(req.params.id || '')).trim();
    const existing = loadNewsCardCgTemplates();
    const updated = existing.filter((t) => t.id !== targetId);
    saveNewsCardCgTemplates(updated);
    res.json({ success: true, templates: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to delete CG template' });
  }
});

app.post('/api/app/exit', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// 2a-custom. Custom License Activation API
app.post('/api/license/activate', (req: Request, res: Response) => {
  try {
    const record = req.body?.licenseRecord;
    if (!record || !verifyLicenseSignature(record)) {
      res.status(400).json({ success: false, error: 'Invalid license signature or key' });
      return;
    }
    const evaluated = evaluateLicenseStatus(record);
    syncedPlayoutState = loadPersistedState();
    syncedPlayoutState.licenseRecord = record;
    syncedPlayoutState.isLicensed = evaluated.isValidAndActive;
    syncedPlayoutState.updatedAt = new Date().toISOString();
    syncedPlayoutState.updatedAtMs = Date.now();

    if (evaluated.isValidAndActive && Array.isArray(syncedPlayoutState.channels)) {
      syncedPlayoutState.channels = syncedPlayoutState.channels.map((ch: any) => ({
        ...ch,
        graphics: ch.graphics ? { ...ch.graphics, demoWatermarkEnabled: false } : ch.graphics,
      }));
    }

    savePersistedState(syncedPlayoutState);
    res.json({
      success: true,
      licenseRecord: record,
      isLicensed: evaluated.isValidAndActive,
      evaluated,
      state: syncedPlayoutState,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to activate license' });
  }
});

// 2b. Dedicated Backend Endpoint to Enable / Disable Any Individual File or Folder Across All Playlists
app.post('/api/playout/toggle-enable', (req: Request, res: Response) => {
  try {
    const {
      section: rawSection,
      scope: rawScope,
      itemId,
      programId,
      folderName,
      enabled,
      channelId = 1,
    } = req.body || {};
    const section = String(rawSection || rawScope || '').trim();
    const targetEnabled = Boolean(enabled);

    if (Array.isArray(syncedPlayoutState.channels)) {
      syncedPlayoutState.channels = syncedPlayoutState.channels.map((ch: any) => {
        if (channelId && ch.id && ch.id !== channelId) return ch;
        const nextCh = { ...ch };

        if (section === 'main' && Array.isArray(nextCh.playlist)) {
          nextCh.playlist = nextCh.playlist.map((it: any) => {
            if (folderName && it.folderName === folderName) {
              return { ...it, enabled: targetEnabled };
            }
            if (itemId && it.id === itemId) {
              return { ...it, enabled: targetEnabled };
            }
            return it;
          });
        } else if (section === 'program' && Array.isArray(nextCh.scheduledPrograms)) {
          nextCh.scheduledPrograms = nextCh.scheduledPrograms.map((p: any) => {
            if (programId && p.id === programId) {
              if (folderName) {
                return {
                  ...p,
                  playlist: Array.isArray(p.playlist)
                    ? p.playlist.map((c: any) =>
                        c.folderName === folderName || !c.folderName
                          ? { ...c, enabled: targetEnabled }
                          : c
                      )
                    : p.playlist,
                };
              }
              if (itemId) {
                const updatedClips = Array.isArray(p.playlist)
                  ? p.playlist.map((c: any) =>
                      c.id === itemId ? { ...c, enabled: targetEnabled } : c
                    )
                  : p.playlist;
                const anyClipEnabled = Array.isArray(updatedClips)
                  ? updatedClips.some((c: any) => c.enabled !== false)
                  : p.enabled;
                return {
                  ...p,
                  enabled: targetEnabled ? true : anyClipEnabled,
                  playlist: updatedClips,
                };
              }
              return {
                ...p,
                enabled: targetEnabled,
                playlist: Array.isArray(p.playlist)
                  ? p.playlist.map((c: any) => ({ ...c, enabled: targetEnabled }))
                  : p.playlist,
              };
            }
            return p;
          });
        } else if (section === 'every_n_min') {
          if (Array.isArray(nextCh.everyNMinAds)) {
            nextCh.everyNMinAds = nextCh.everyNMinAds.map((ad: any) => {
              if (folderName && ad.folderName === folderName) {
                return { ...ad, enabled: targetEnabled };
              }
              if (itemId && ad.id === itemId) {
                return { ...ad, enabled: targetEnabled };
              }
              return ad;
            });
          }
        } else if (section === 'bottom_overlay' && nextCh.bottomOverlay) {
          nextCh.bottomOverlay = {
            ...nextCh.bottomOverlay,
            playlist: Array.isArray(nextCh.bottomOverlay.playlist)
              ? nextCh.bottomOverlay.playlist.map((it: any) => {
                  if (folderName && it.folderName === folderName) {
                    return { ...it, enabled: targetEnabled };
                  }
                  if (itemId && it.id === itemId) {
                    return { ...it, enabled: targetEnabled };
                  }
                  return it;
                })
              : [],
          };
        } else if (section === 'top_overlay' && nextCh.topOverlay) {
          nextCh.topOverlay = {
            ...nextCh.topOverlay,
            playlist: Array.isArray(nextCh.topOverlay.playlist)
              ? nextCh.topOverlay.playlist.map((it: any) => {
                  if (folderName && it.folderName === folderName) {
                    return { ...it, enabled: targetEnabled };
                  }
                  if (itemId && it.id === itemId) {
                    return { ...it, enabled: targetEnabled };
                  }
                  return it;
                })
              : [],
          };
        } else if (section === 'bottom_ticker' && nextCh.graphics) {
          nextCh.graphics = {
            ...nextCh.graphics,
            tickerItems: Array.isArray(nextCh.graphics.tickerItems)
              ? nextCh.graphics.tickerItems.map((it: any) => {
                  if (folderName && it.folderName === folderName) {
                    return { ...it, enabled: targetEnabled };
                  }
                  if (itemId && it.id === itemId) {
                    return { ...it, enabled: targetEnabled };
                  }
                  return it;
                })
              : [],
          };
        } else if (section === 'top_ticker' && nextCh.graphics) {
          nextCh.graphics = {
            ...nextCh.graphics,
            topTickerItems: Array.isArray(nextCh.graphics.topTickerItems)
              ? nextCh.graphics.topTickerItems.map((it: any) => {
                  if (folderName && it.folderName === folderName) {
                    return { ...it, enabled: targetEnabled };
                  }
                  if (itemId && it.id === itemId) {
                    return { ...it, enabled: targetEnabled };
                  }
                  return it;
                })
              : [],
          };
        } else if (section === 'lshape' && nextCh.lShape) {
          nextCh.lShape = {
            ...nextCh.lShape,
            playlist: Array.isArray(nextCh.lShape.playlist)
              ? nextCh.lShape.playlist.map((it: any) => {
                  if (folderName && it.folderName === folderName) {
                    return { ...it, enabled: targetEnabled };
                  }
                  if (itemId && it.id === itemId) {
                    return { ...it, enabled: targetEnabled };
                  }
                  return it;
                })
              : [],
          };
        }

        return nextCh;
      });
    }

    if (section === 'every_n_min' && Array.isArray(syncedPlayoutState.everyNMinAds)) {
      syncedPlayoutState.everyNMinAds = syncedPlayoutState.everyNMinAds.map((ad: any) => {
        if (folderName && ad.folderName === folderName) {
          return { ...ad, enabled: targetEnabled };
        }
        if (itemId && ad.id === itemId) {
          return { ...ad, enabled: targetEnabled };
        }
        return ad;
      });
    }

    syncedPlayoutState.updatedAt = new Date().toISOString();
    syncedPlayoutState.updatedAtMs = Date.now();
    savePersistedState(syncedPlayoutState);

    res.json({
      success: true,
      section,
      itemId,
      programId,
      folderName,
      enabled: targetEnabled,
      updatedAt: syncedPlayoutState.updatedAt,
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Failed to toggle item state',
    });
  }
});

app.post('/api/playout/reset', (req: Request, res: Response) => {
  const existingLicense = syncedPlayoutState.licenseRecord;
  const evaluated = evaluateLicenseStatus(existingLicense);
  const resetChannels = Array.isArray(req.body?.channels) ? req.body.channels.slice(0, 1) : [];
  syncedPlayoutState = {
    appName: 'ASHOKA PLAYOUT',
    updatedAt: new Date().toISOString(),
    everyNMinAds: [],
    everyNMinEnabled: false,
    everyNMinInterval: 15,
    licenseRecord: existingLicense,
    isLicensed: evaluated.isValidAndActive,
    channels: resetChannels,
  };
  savePersistedState(syncedPlayoutState);
  saveCgBackendState({
    updatedAtMs: Date.now(),
    bottomOverlay: resetChannels[0]?.bottomOverlay ?? null,
    topOverlay: resetChannels[0]?.topOverlay ?? null,
    lShape: resetChannels[0]?.lShape ?? null,
    graphics: resetChannels[0]?.graphics ?? null,
    newsBanner: resetChannels[0]?.newsBanner ?? null,
  });
  res.json({
    success: true,
    state: syncedPlayoutState,
  });
});

const IMAGE_OR_SWF_EXTS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'bmp',
  'ico',
  'apng',
  'swf',
]);

async function transcodeToUniversalMp4(
  inputPath: string,
  outputPath: string,
  info: ProbedMediaInfo | null,
  forceReencode: boolean = false,
  ext: string = '',
  scalingPreset: OutputScalingPreset = 'original',
  customWidth?: number,
  customHeight?: number,
  preferredEngine: 'auto' | 'ffmpeg' | 'vlc' = 'auto'
): Promise<boolean> {
  const isLegacyContainer = LEGACY_FORCE_ENCODE_CONTAINERS.has(ext);
  const compat = evaluateMediaCompatibility(ext, info);

  const canCopyVideo =
    !forceReencode &&
    !isLegacyContainer &&
    scalingPreset === 'original' &&
    compat.canRemuxCopyVideo;

  const audioMapSpec =
    info && info.audioStreamIndex > 0 ? `0:a:${info.audioStreamIndex}?` : '0:a:0?';

  const { preset, maxWidth, maxHeight } = parseScalingDimensions(
    scalingPreset,
    customWidth,
    customHeight
  );
  const { maxrate, bufsize, level } = getMaxBitrateForScale(preset, info?.width || 0);
  const vf = buildScaleFilter(preset, maxWidth || undefined, maxHeight || undefined);

  const buildArgs = (includeAudio: boolean, forceEncodeVideo: boolean): string[] => {
    const args: string[] = [
      '-y',
      '-fflags',
      '+genpts+igndts',
      '-err_detect',
      'ignore_err',
      '-analyzeduration',
      '100M',
      '-probesize',
      '100M',
      '-threads',
      '0',
      '-i',
      inputPath,
      '-map',
      '0:v:0?',
    ];

    if (includeAudio) {
      args.push('-map', audioMapSpec);
    }

    if (canCopyVideo && !forceEncodeVideo) {
      args.push('-c:v', 'copy');
    } else {
      args.push(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '21',
        '-maxrate',
        maxrate,
        '-bufsize',
        bufsize,
        '-g',
        '60',
        '-keyint_min',
        '30',
        '-sc_threshold',
        '0',
        '-profile:v',
        'high',
        '-level:v',
        level,
        '-pix_fmt',
        'yuv420p',
        '-sws_flags',
        'fast_bilinear',
        '-vf',
        vf
      );
    }

    if (includeAudio && (!info || info.hasAudio)) {
      args.push(
        '-c:a',
        'aac',
        '-ac',
        '2',
        '-ar',
        '48000',
        '-b:a',
        '192k',
        '-af',
        'aresample=async=1:first_pts=0'
      );
    } else {
      args.push('-an');
    }

    args.push('-movflags', '+faststart', outputPath);
    return args;
  };

  const verifyValidVideoOutput = async (): Promise<boolean> => {
    if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size < 256) {
      return false;
    }
    const post = await probeMediaWithFfprobe(outputPath);
    if (post && !post.hasVideo) {
      try {
        if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
      } catch {}
      return false;
    }
    return true;
  };

  if (preferredEngine === 'vlc') {
    const vlcFirst = await transcodeWithVlcToMp4(inputPath, outputPath, {
      scalingPreset: preset,
      customWidth: maxWidth || undefined,
      customHeight: maxHeight || undefined,
    });
    if (vlcFirst && (await verifyValidVideoOutput())) {
      return true;
    }
  }

  try {
    await execFileAsync('ffmpeg', buildArgs(true, false), { maxBuffer: 30 * 1024 * 1024 });
    if (await verifyValidVideoOutput()) {
      return true;
    }
  } catch {
    try {
      await execFileAsync('ffmpeg', buildArgs(true, true), { maxBuffer: 30 * 1024 * 1024 });
      if (await verifyValidVideoOutput()) {
        return true;
      }
    } catch {
      try {
        await execFileAsync('ffmpeg', buildArgs(false, true), { maxBuffer: 30 * 1024 * 1024 });
        if (await verifyValidVideoOutput()) {
          return true;
        }
      } catch {}
    }
  }

  // Automatic VLC backend fallback if FFmpeg failed or is unavailable
  if (preferredEngine !== 'ffmpeg') {
    const vlcFallback = await transcodeWithVlcToMp4(inputPath, outputPath, {
      scalingPreset: preset,
      customWidth: maxWidth || undefined,
      customHeight: maxHeight || undefined,
    });
    if (vlcFallback && (await verifyValidVideoOutput())) {
      return true;
    }
  }
  return false;
}

function registerUploadedMedia(
  decodedName: string,
  safeName: string,
  url: string,
  duration?: number,
  transcoded?: boolean,
  fileSize?: number
) {
  const entry: MediaRegistryEntry = {
    url,
    fileName: decodedName,
    safeName,
    duration,
    transcoded,
    fileSize,
    updatedAt: new Date().toISOString(),
  };
  const lowerName = decodedName.toLowerCase();
  const lowerSafe = safeName.toLowerCase();
  const baseNoExt = lowerSafe.replace(/\.[^/.]+$/, '');
  mediaRegistry[lowerName] = entry;
  mediaRegistry[lowerSafe] = entry;
  mediaRegistry[baseNoExt] = entry;
  saveMediaRegistry(mediaRegistry);
  if (syncedPlayoutState && Array.isArray(syncedPlayoutState.channels)) {
    savePersistedState(syncedPlayoutState);
  }
}

async function processUploadedMediaFileOnDisk(
  targetPath: string,
  decodedName: string,
  safeName: string,
  finalFileName: string,
  stampTag: string
): Promise<{
  success: boolean;
  url: string;
  originalUrl?: string;
  fileName: string;
  duration?: number;
  transcoded: boolean;
  mediaInfo?: MediaProbeMetadata;
}> {
  const uploadedSize = fs.statSync(targetPath).size;
  const originalUrl = `/uploads/${finalFileName}`;
  registerUploadedMedia(decodedName, safeName, originalUrl, undefined, false, uploadedSize);

  const ext = (safeName.split('.').pop() || '').toLowerCase();
  if (IMAGE_OR_SWF_EXTS.has(ext)) {
    const swfDur = ext === 'swf' ? parseSwfDurationSecFromDisk(targetPath) : undefined;
    if (swfDur) {
      registerUploadedMedia(decodedName, safeName, originalUrl, swfDur, false, uploadedSize);
    }
    return {
      success: true,
      url: originalUrl,
      originalUrl,
      fileName: decodedName,
      duration: swfDur,
      transcoded: false,
      mediaInfo: {
        container: ext,
        fileSize: uploadedSize,
        duration: swfDur,
        hasVideo: ext === 'swf',
        hasAudio: false,
        compatibilityStatus: 'ready',
        playbackStrategy: ext === 'swf' ? 'swf' : 'image',
      },
    };
  }

  const info = await probeMediaWithFfprobe(targetPath);
  const compat = evaluateMediaCompatibility(ext, info);
  const mediaInfo = buildMediaProbeMetadata(info, compat);

  if (compat.needsTranscode) {
    // Large files or unsupported formats start instant progressive FFmpeg fMP4/HLS streaming without blocking upload HTTP
    if (uploadedSize > 20 * 1024 * 1024 || !info) {
      const liveStreamUrl = `/api/media/vlc-stream?url=${encodeURIComponent(originalUrl)}&live=1&scale=original`;
      registerUploadedMedia(
        decodedName,
        safeName,
        originalUrl,
        info?.duration || undefined,
        true,
        uploadedSize
      );
      return {
        success: true,
        url: liveStreamUrl,
        originalUrl,
        duration: info?.duration || undefined,
        transcoded: true,
        fileName: decodedName,
        mediaInfo: mediaInfo
          ? { ...mediaInfo, compatibilityStatus: 'ready', playbackStrategy: 'ffmpeg_fmp4' }
          : { container: ext, fileSize: uploadedSize, compatibilityStatus: 'converting', playbackStrategy: 'ffmpeg_fmp4' },
      };
    }

    const baseNoExt = safeName.replace(/\.[^/.]+$/, '');
    const transcodedFileName = `${stampTag}_${baseNoExt}_vlc.mp4`;
    const transcodedPath = path.join(uploadsDir, transcodedFileName);
    const ok = await transcodeToUniversalMp4(targetPath, transcodedPath, info, false, ext, 'original');
    if (ok) {
      const postInfo = await probeMediaWithFfprobe(transcodedPath);
      const finalDur = postInfo?.duration || info?.duration || 15;
      registerUploadedMedia(
        decodedName,
        safeName,
        `/uploads/${transcodedFileName}`,
        finalDur,
        true,
        uploadedSize
      );
      return {
        success: true,
        url: `/uploads/${transcodedFileName}`,
        originalUrl,
        duration: finalDur,
        transcoded: true,
        fileName: decodedName,
        mediaInfo: buildMediaProbeMetadata(info || postInfo, {
          ...compat,
          status: 'ready',
          strategy: compat.canRemuxCopyVideo ? 'ffmpeg_remux' : 'ffmpeg_fmp4',
        }, finalDur),
      };
    }

    return {
      success: true,
      url: `/api/media/vlc-stream?url=${encodeURIComponent(originalUrl)}&live=1&scale=original`,
      originalUrl,
      duration: info?.duration || undefined,
      transcoded: true,
      fileName: decodedName,
      mediaInfo: mediaInfo
        ? { ...mediaInfo, compatibilityStatus: 'unsupported', playbackStrategy: 'ffmpeg_fmp4' }
        : { container: ext, fileSize: uploadedSize, compatibilityStatus: 'unsupported', playbackStrategy: 'ffmpeg_fmp4' },
    };
  }

  // Already browser-native compatible (e.g. MP4 / MOV / M4V H.264 + AAC, WebM VP9 + Opus): zero re-encoding!
  registerUploadedMedia(
    decodedName,
    safeName,
    originalUrl,
    info?.duration || undefined,
    false,
    uploadedSize
  );
  return {
    success: true,
    url: originalUrl,
    originalUrl,
    duration: info?.duration || undefined,
    transcoded: false,
    fileName: decodedName,
    mediaInfo,
  };
}

let uploadSeqCounter = 0;
function nextUploadStampTag(): string {
  uploadSeqCounter = (uploadSeqCounter + 1) % 10000;
  return `${Date.now()}_${String(uploadSeqCounter).padStart(4, '0')}`;
}

// 3. Media File Upload API -> Streams videos, 4K files, old formats, SWFs, logos, and banners to /uploads/<filename>
app.post('/api/media/upload', async (req: Request, res: Response) => {
  try {
    const rawHeaderName =
      (req.headers['x-file-name'] as string) ||
      (req.query.name as string) ||
      `media_${Date.now()}.mp4`;
    const decodedName = decodeURIComponent(rawHeaderName);
    const safeName = decodedName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const stampTag = nextUploadStampTag();
    const finalFileName = `${stampTag}_${safeName}`;
    const targetPath = path.join(uploadsDir, finalFileName);

    if (Buffer.isBuffer(req.body) && req.body.length > 0) {
      fs.writeFileSync(targetPath, req.body);
    } else {
      await new Promise<void>((resolve, reject) => {
        const writeStream = fs.createWriteStream(targetPath);
        req.pipe(writeStream);
        writeStream.on('finish', () => resolve());
        writeStream.on('error', (err) => reject(err));
        req.on('error', (err) => reject(err));
      });
    }

    if (!fs.existsSync(targetPath) || fs.statSync(targetPath).size === 0) {
      res.status(400).json({ success: false, error: 'Empty file uploaded' });
      return;
    }

    const result = await processUploadedMediaFileOnDisk(
      targetPath,
      decodedName,
      safeName,
      finalFileName,
      stampTag
    );
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Upload failed' });
  }
});

// 3a-chunk. Chunked Media Upload API for large video files (>12MB, e.g. 100MB, 500MB, 2GB)
app.post('/api/media/upload-chunk', async (req: Request, res: Response) => {
  try {
    const uploadId = String(req.query.uploadId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const chunkIndex = parseInt(String(req.query.index || '0'), 10) || 0;
    if (!uploadId) {
      res.status(400).json({ success: false, error: 'Missing uploadId' });
      return;
    }
    const partPath = path.join(uploadsDir, `.part_${uploadId}.bin`);
    const flags = chunkIndex === 0 ? 'w' : 'a';

    if (Buffer.isBuffer(req.body) && req.body.length > 0) {
      if (chunkIndex === 0) {
        fs.writeFileSync(partPath, req.body);
      } else {
        fs.appendFileSync(partPath, req.body);
      }
    } else {
      await new Promise<void>((resolve, reject) => {
        const ws = fs.createWriteStream(partPath, { flags });
        req.pipe(ws);
        ws.on('finish', () => resolve());
        ws.on('error', (err) => reject(err));
        req.on('error', (err) => reject(err));
      });
    }

    res.json({ success: true, index: chunkIndex });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Chunk upload failed' });
  }
});

app.post('/api/media/upload-complete', async (req: Request, res: Response) => {
  try {
    const uploadId = String(req.body?.uploadId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const rawFileName = String(req.body?.fileName || `media_${Date.now()}.mp4`);
    const decodedName = decodeURIComponent(rawFileName);
    const safeName = decodedName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const partPath = path.join(uploadsDir, `.part_${uploadId}.bin`);

    if (!uploadId || !fs.existsSync(partPath) || fs.statSync(partPath).size === 0) {
      res.status(400).json({ success: false, error: 'Chunked upload file not found' });
      return;
    }

    const stampTag = nextUploadStampTag();
    const finalFileName = `${stampTag}_${safeName}`;
    const targetPath = path.join(uploadsDir, finalFileName);
    fs.renameSync(partPath, targetPath);

    const result = await processUploadedMediaFileOnDisk(
      targetPath,
      decodedName,
      safeName,
      finalFileName,
      stampTag
    );
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Chunk finalize failed' });
  }
});

// 3a. Resolve & stream any uploaded media by original fileName or title with HTTP 206 Range Support
app.get('/api/media/by-name/:name', (req: Request, res: Response) => {
  try {
    const rawName = decodeURIComponent(String(req.params.name || '')).trim();
    const resolved = resolveUploadedFileUrl(rawName);
    if (resolved && resolved.url) {
      const rel = path.basename(resolved.url.replace(/^\/uploads\//, ''));
      const fullPath = path.join(uploadsDir, rel);
      if (fs.existsSync(fullPath)) {
        streamFileWithRange(req, res, fullPath);
        return;
      }
    }
    res.status(404).send('Media not found');
  } catch {
    res.status(500).send('Error resolving media');
  }
});

// Helper: Resolve a confined local upload file path from /uploads/... or /api/media/by-name/...
function resolveConfinedUploadPath(rawUrl: string): { sourcePath: string; relName: string } | null {
  let cleanUrl = String(rawUrl || '').trim();
  if (!cleanUrl) return null;
  if (cleanUrl.startsWith('/api/media/vlc-stream')) {
    try {
      const parsed = new URL(cleanUrl, 'http://localhost');
      cleanUrl = parsed.searchParams.get('url') || '';
    } catch {}
  }

  let relName = '';
  if (cleanUrl.startsWith('/uploads/')) {
    relName = path.basename(decodeURIComponent(cleanUrl.replace(/^\/uploads\//, '').split('?')[0]));
  } else if (cleanUrl.startsWith('/api/media/by-name/')) {
    const targetName = decodeURIComponent(cleanUrl.replace(/^\/api\/media\/by-name\//, '').split('?')[0]);
    const resolved = resolveUploadedFileUrl(targetName);
    if (resolved?.url && resolved.url.startsWith('/uploads/')) {
      relName = path.basename(decodeURIComponent(resolved.url.replace(/^\/uploads\//, '')));
    }
  } else {
    return null;
  }

  const sourcePath = relName ? path.join(uploadsDir, relName) : '';
  if (!relName || !isSafeConfinedPath(uploadsDirResolved, sourcePath) || !fs.existsSync(sourcePath)) {
    return null;
  }
  return { sourcePath, relName };
}

// 3b-caps. Universal Engine Capabilities (FFmpeg/FFprobe, HW encoders, decoders, CPU/RAM)
app.get('/api/media/capabilities', async (req: Request, res: Response) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const caps = await detectEngineCapabilities(forceRefresh);
    res.json({
      success: true,
      ...caps,
      activeFfmpegProcesses: getActiveFfmpegCount(),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Capabilities probe failed' });
  }
});

// 3b-probe. Deep FFprobe Inspection Endpoint (accepts confined /uploads/*, /api/media/by-name/*, or external HTTP/HTTPS URL)
async function handleMediaProbeRequest(req: Request, res: Response) {
  try {
    const rawUrl = String((req.method === 'POST' ? req.body?.url : req.query.url) || '').trim();
    if (!rawUrl) {
      res.status(400).json({ success: false, error: 'Missing media url' });
      return;
    }

    let probeTarget = '';
    let ext = '';
    const localResolved = resolveConfinedUploadPath(rawUrl);
    if (localResolved) {
      probeTarget = localResolved.sourcePath;
      ext = (localResolved.relName.split('.').pop() || '').toLowerCase();
    } else if (/^https?:\/\//i.test(rawUrl)) {
      const safeExternal = await assertSafeExternalUrl(rawUrl);
      probeTarget = safeExternal.toString();
      ext = (safeExternal.pathname.split('.').pop() || '').toLowerCase();
    } else {
      res.status(400).json({ success: false, error: 'Unsupported or confined media path' });
      return;
    }

    const info = await probeMediaWithFfprobe(probeTarget);
    if (!info) {
      res.status(422).json({
        success: false,
        error: 'Unable to probe media streams with FFprobe',
        mediaInfo: {
          container: ext,
          hasVideo: false,
          hasAudio: false,
          compatibility: 'unsupported',
          strategy: 'ffmpeg_fmp4',
        },
      });
      return;
    }

    const compat = evaluateMediaCompatibility(ext || info.container, info);
    const mediaInfo = buildMediaProbeMetadata(info, compat);
    res.json({
      success: true,
      mediaInfo,
      compatibleDirect: !compat.needsTranscode,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'FFprobe failed' });
  }
}
app.get('/api/media/probe', handleMediaProbeRequest);
app.post('/api/media/probe', handleMediaProbeRequest);

// 3b-hls. Progressive FFmpeg HLS Transcoding & Serving (for 4K/HEVC/ProRes/VOB/MKV smooth buffered playback)
app.get('/api/media/hls-manifest', async (req: Request, res: Response) => {
  try {
    const rawUrl = String(req.query.url || '').trim();
    const resolved = resolveConfinedUploadPath(rawUrl);
    if (!resolved) {
      res.status(404).json({ success: false, error: 'Media file not found' });
      return;
    }

    const { preset, maxWidth, maxHeight } = parseScalingDimensions(
      String(req.query.scale || 'original'),
      req.query.w as string | undefined,
      req.query.h as string | undefined
    );
    const allowHw = req.query.hw !== '0' && req.query.hw !== 'false';

    const job = await ensureHlsJob(resolved.sourcePath, {
      scalingPreset: preset,
      customWidth: maxWidth || undefined,
      customHeight: maxHeight || undefined,
      allowHw,
    });

    if (!job || !fs.existsSync(job.playlistPath)) {
      res.status(415).json({ success: false, error: 'Failed to prepare HLS playback stream' });
      return;
    }

    const rawM3u8 = fs.readFileSync(job.playlistPath, 'utf-8');
    const rewritten = rawM3u8
      .split(/\r?\n/)
      .map((line) => {
        const t = line.trim();
        if (!t || t.startsWith('#')) return line;
        return `/api/media/hls/${job.jobKey}/${encodeURIComponent(path.basename(t))}`;
      })
      .join('\n');

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.send(rewritten);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'HLS manifest error' });
  }
});

app.get('/api/media/hls/:jobKey/index.m3u8', (req: Request, res: Response) => {
  const dir = getHlsJobDir(String(req.params.jobKey || ''));
  if (!dir) {
    res.status(404).send('HLS job not found');
    return;
  }
  const m3u8Path = path.join(dir, 'index.m3u8');
  if (!fs.existsSync(m3u8Path)) {
    res.status(404).send('Manifest not ready');
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(m3u8Path);
});

app.get('/api/media/hls/:jobKey/:segment', (req: Request, res: Response) => {
  const dir = getHlsJobDir(String(req.params.jobKey || ''));
  if (!dir) {
    res.status(404).send('HLS job not found');
    return;
  }
  const segName = path.basename(String(req.params.segment || ''));
  const segPath = path.join(dir, segName);
  const resolvedDir = path.resolve(dir);
  if (!isSafeConfinedPath(resolvedDir, segPath) || !fs.existsSync(segPath)) {
    res.status(404).send('Segment not found');
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', segName.endsWith('.ts') ? 'video/mp2t' : 'application/octet-stream');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(segPath);
});

// 3b. On-Demand FFmpeg Universal H.264/AAC Re-Encode & Stream Endpoint with HTTP 206 Range Support (4K/2K/FHD/HD/SD/Original)
const inFlightVlcTranscodes = new Map<string, Promise<boolean>>();

app.get('/api/media/vlc-stream', async (req: Request, res: Response) => {
  try {
    const rawUrl = String(req.query.url || '').trim();
    const resolved = resolveConfinedUploadPath(rawUrl);
    if (!resolved) {
      res.status(rawUrl ? 404 : 400).json({ success: false, error: 'Media file not found' });
      return;
    }

    const { sourcePath, relName } = resolved;
    const { preset, maxWidth, maxHeight } = parseScalingDimensions(
      String(req.query.scale || 'original'),
      req.query.w as string | undefined,
      req.query.h as string | undefined
    );
    const allowHw = req.query.hw !== '0' && req.query.hw !== 'false';
    const rawEngine = String(req.query.engine || 'auto').toLowerCase().trim();
    const preferredEngine: 'auto' | 'ffmpeg' | 'vlc' =
      rawEngine === 'vlc' ? 'vlc' : rawEngine === 'ffmpeg' ? 'ffmpeg' : 'auto';
    const scaleTag =
      preset === 'original'
        ? ''
        : preset === 'custom'
          ? `_${maxWidth}x${maxHeight}`
          : `_${preset}`;

    const ext = (relName.split('.').pop() || '').toLowerCase();
    const baseNoExt = relName.replace(/\.[^/.]+$/, '');
    const cachedName = baseNoExt.endsWith('_reencoded_h264')
      ? `${baseNoExt}.mp4`
      : `${baseNoExt}${scaleTag}_reencoded_h264.mp4`;
    const cachedPath = path.join(uploadsDir, cachedName);
    if (!isSafeConfinedPath(uploadsDirResolved, cachedPath)) {
      res.status(400).json({ success: false, error: 'Invalid cache path' });
      return;
    }

    if (fs.existsSync(cachedPath)) {
      streamFileWithRange(req, res, cachedPath);
      return;
    }

    const sourceSize = fs.statSync(sourcePath).size;
    const preferLiveStream =
      req.query.live === '1' || req.query.live === 'true' || sourceSize > 12 * 1024 * 1024;

    if (preferLiveStream && req.method !== 'HEAD') {
      // Real-time progressive fragmented H.264/AAC MP4 streaming via FFmpeg + VLC dual backend:
      // Starts playing video + audio in ~1 second for 4K/2K/HEVC/ProRes/MKV/AVI/VOB/TS/MXF/WMV/FLV movies!
      const [info, caps] = await Promise.all([
        probeMediaWithFfprobe(sourcePath),
        detectEngineCapabilities(),
      ]);

      const streamViaVlcLiveRelay = async (): Promise<boolean> => {
        if (!caps.vlcAvailable) return false;
        const relay = await startVlcLiveHttpRelay(sourcePath, {
          scalingPreset: preset,
          customWidth: maxWidth || undefined,
          customHeight: maxHeight || undefined,
          mux: 'fmp4',
        });
        if (!relay) return false;

        let cleaned = false;
        const cleanupRelay = () => {
          if (cleaned) return;
          cleaned = true;
          relay.cleanup();
        };
        req.on('close', cleanupRelay);
        res.on('close', cleanupRelay);

        if (!res.headersSent) {
          res.status(200);
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Content-Type', relay.contentType);
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Ashoka-Media-Engine', 'vlc');
        }
        relay.streamResponse.pipe(res);
        relay.streamResponse.on('error', () => {
          cleanupRelay();
          if (!res.writableEnded) {
            try {
              res.end();
            } catch {}
          }
        });
        relay.streamResponse.on('end', () => {
          cleanupRelay();
        });
        return true;
      };

      // If VLC is explicitly preferred (or FFmpeg is absent), stream directly via VLC backend first
      if ((preferredEngine === 'vlc' || !caps.ffmpegAvailable) && caps.vlcAvailable) {
        const startedVlc = await streamViaVlcLiveRelay();
        if (startedVlc) return;
        if (!caps.ffmpegAvailable) {
          if (!res.headersSent) {
            res.status(415).json({ success: false, error: 'VLC failed to stream unsupported media' });
          }
          return;
        }
      }

      const compat = evaluateMediaCompatibility(ext, info);
      const audioMapSpec =
        info && info.audioStreamIndex > 0 ? `0:a:${info.audioStreamIndex}?` : '0:a:0?';

      const canCopyLiveVideo =
        compat.canRemuxCopyVideo &&
        (!maxWidth || (info && info.width > 0 && info.width <= maxWidth && info.height <= (maxHeight || 99999)));

      const ffArgs: string[] = [
        '-fflags',
        '+genpts+igndts',
        '-err_detect',
        'ignore_err',
        '-analyzeduration',
        '50M',
        '-probesize',
        '50M',
        '-threads',
        '0',
        '-i',
        sourcePath,
        '-map',
        '0:v:0?',
        '-map',
        audioMapSpec,
      ];

      if (canCopyLiveVideo) {
        ffArgs.push('-c:v', 'copy');
      } else {
        const useHwEncoder =
          allowHw &&
          caps.hardwareEncoders.length > 0 &&
          caps.preferredEncoder !== 'libx264' &&
          caps.preferredEncoder !== 'vlc_x264' &&
          caps.preferredEncoder !== 'h264_vaapi';
        const encoder = useHwEncoder ? caps.preferredEncoder : 'libx264';
        const { maxrate, bufsize, level } = getMaxBitrateForScale(preset, info?.width || 0);
        const vf = buildScaleFilter(preset, maxWidth || undefined, maxHeight || undefined);

        ffArgs.push('-c:v', encoder);
        if (encoder === 'libx264') {
          ffArgs.push(
            '-preset',
            'ultrafast',
            '-tune',
            'zerolatency',
            '-crf',
            '22',
            '-profile:v',
            'high',
            '-level:v',
            level
          );
        }
        ffArgs.push(
          '-maxrate',
          maxrate,
          '-bufsize',
          bufsize,
          '-g',
          '60',
          '-pix_fmt',
          'yuv420p',
          '-sws_flags',
          'fast_bilinear',
          '-vf',
          vf
        );
      }

      if (!info || info.hasAudio) {
        ffArgs.push(
          '-c:a',
          'aac',
          '-ac',
          '2',
          '-ar',
          '48000',
          '-b:a',
          '160k',
          '-af',
          'aresample=async=1:first_pts=0'
        );
      } else {
        ffArgs.push('-an');
      }

      ffArgs.push(
        '-f',
        'mp4',
        '-movflags',
        'frag_keyframe+empty_moov+default_base_moof',
        'pipe:1'
      );

      const child = spawn('ffmpeg', ffArgs, { stdio: ['ignore', 'pipe', 'ignore'] });
      registerFfmpegChild(child, `vlc-stream:${relName}`);

      let killed = false;
      let firstChunkSent = false;
      let fallbackTriggered = false;
      const cleanup = () => {
        if (killed) return;
        killed = true;
        try {
          child.kill('SIGKILL');
        } catch {}
      };
      req.on('close', cleanup);
      res.on('close', cleanup);

      const triggerVlcFallbackOrFail = () => {
        if (firstChunkSent || fallbackTriggered || res.headersSent || killed) return;
        fallbackTriggered = true;
        if (preferredEngine !== 'ffmpeg' && caps.vlcAvailable) {
          streamViaVlcLiveRelay()
            .then((ok) => {
              if (!ok && !res.headersSent) {
                res.status(415).json({ success: false, error: 'Unsupported or corrupted video file' });
              }
            })
            .catch(() => {
              if (!res.headersSent) {
                res.status(415).json({ success: false, error: 'Unsupported or corrupted video file' });
              }
            });
          return;
        }
        res.status(415).json({ success: false, error: 'Unsupported or corrupted video file' });
      };

      child.stdout.on('data', (chunk: Buffer) => {
        if (!chunk || chunk.length === 0) return;
        if (!firstChunkSent) {
          firstChunkSent = true;
          if (!res.headersSent) {
            res.status(200);
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Content-Type', 'video/mp4');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Ashoka-Media-Engine', 'ffmpeg');
          }
        }
        if (!res.writableEnded) {
          const ok = res.write(chunk);
          if (!ok) {
            child.stdout.pause();
            res.once('drain', () => {
              try {
                child.stdout.resume();
              } catch {}
            });
          }
        }
      });
      child.stdout.on('end', () => {
        if (!firstChunkSent) {
          triggerVlcFallbackOrFail();
        } else if (!res.writableEnded) {
          try {
            res.end();
          } catch {}
        }
      });
      child.on('error', () => {
        if (!firstChunkSent) {
          triggerVlcFallbackOrFail();
        } else if (!res.writableEnded) {
          try {
            res.end();
          } catch {}
        }
      });
      child.on('close', () => {
        if (!firstChunkSent) {
          triggerVlcFallbackOrFail();
        }
      });
      return;
    }

    if (!fs.existsSync(cachedPath)) {
      let job = inFlightVlcTranscodes.get(cachedPath);
      if (!job) {
        job = (async () => {
          const info = await probeMediaWithFfprobe(sourcePath);
          if (!info || !info.hasVideo) {
            return transcodeToUniversalMp4(
              sourcePath,
              cachedPath,
              null,
              true,
              ext,
              preset,
              maxWidth || undefined,
              maxHeight || undefined,
              preferredEngine
            );
          }
          return transcodeToUniversalMp4(
            sourcePath,
            cachedPath,
            info,
            true,
            ext,
            preset,
            maxWidth || undefined,
            maxHeight || undefined,
            preferredEngine
          );
        })().finally(() => {
          inFlightVlcTranscodes.delete(cachedPath);
        });
        inFlightVlcTranscodes.set(cachedPath, job);
      }
      const ok = await job;
      if (!ok) {
        try {
          if (fs.existsSync(cachedPath)) fs.unlinkSync(cachedPath);
        } catch {}
        res.status(415).json({ success: false, error: 'Unsupported or corrupted video file' });
        return;
      }
    }

    streamFileWithRange(req, res, cachedPath);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'VLC stream error' });
  }
});

// 4. M3U8 / HLS / HTTP Live Stream CORS Proxy (SSRF-hardened; rewrites segments, keys, maps, and variant playlists)
app.get('/api/live/m3u8-proxy', async (req: Request, res: Response) => {
  const targetUrl = String(req.query.url || '').trim();
  if (!targetUrl) {
    res.status(400).send('Missing url');
    return;
  }

  try {
    const validatedUrl = await assertSafeExternalUrl(targetUrl);
    const upstream = await fetch(validatedUrl.toString(), {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!upstream.ok) {
      res.status(upstream.status).send(`Upstream error ${upstream.status}`);
      return;
    }

    const finalUrl = upstream.url || validatedUrl.toString();
    await assertSafeExternalUrl(finalUrl);
    const contentType = upstream.headers.get('content-type') || '';
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

    const isM3u8 =
      finalUrl.toLowerCase().includes('.m3u8') ||
      targetUrl.toLowerCase().includes('.m3u8') ||
      contentType.toLowerCase().includes('mpegurl') ||
      contentType.toLowerCase().includes('x-mpegurl');

    if (isM3u8) {
      const text = await upstream.text();
      const baseUrl = new URL('.', finalUrl).toString();
      const rewriteUri = (rawUri: string) => {
        try {
          const abs = new URL(rawUri, baseUrl).toString();
          return `/api/live/m3u8-proxy?url=${encodeURIComponent(abs)}`;
        } catch {
          return rawUri;
        }
      };

      const rewritten = text
        .split(/\r?\n/)
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return line;
          if (trimmed.startsWith('#')) {
            // Rewrite URI="..." inside #EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA, #EXT-X-I-FRAME-STREAM-INF, etc.
            return line.replace(/URI="([^"]+)"/gi, (_m, uriVal) => `URI="${rewriteUri(uriVal)}"`);
          }
          return rewriteUri(trimmed);
        })
        .join('\n');
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.send(rewritten);
      return;
    }

    if (contentType) {
      res.setHeader('Content-Type', contentType);
    }
    const contentLen = upstream.headers.get('content-length');
    if (contentLen) {
      res.setHeader('Content-Length', contentLen);
    }

    if (upstream.body && typeof (upstream.body as any).getReader === 'function') {
      const reader = (upstream.body as any).getReader();
      let reqClosed = false;
      req.on('close', () => {
        reqClosed = true;
        reader.cancel().catch(() => {});
      });
      while (!reqClosed) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(Buffer.from(value));
      }
      res.end();
      return;
    }

    const arrayBuf = await upstream.arrayBuffer();
    res.send(Buffer.from(arrayBuf));
  } catch (err: any) {
    if (!res.headersSent) {
      res.status(502).send(err?.message || 'Proxy error');
    } else {
      try {
        res.end();
      } catch {}
    }
  }
});

// 5b. YouTube Video / Live / Playlist Resolver (safely parses pasted batches and expands YouTube playlists)
const YT_FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Cookie: 'CONSENT=YES+cb; SOCS=CAI',
};

async function fetchYouTubeOEmbedTitle(videoId: string): Promise<{ title?: string } | null> {
  if (!YOUTUBE_VIDEO_ID_REGEX.test(videoId)) return null;
  try {
    const resp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      { headers: YT_FETCH_HEADERS, signal: AbortSignal.timeout(3500) }
    );
    if (!resp.ok) return null;
    const json = (await resp.json()) as any;
    return {
      title: typeof json?.title === 'string' && json.title.trim() ? json.title.trim() : undefined,
    };
  } catch {
    return null;
  }
}

async function resolveYouTubePlaylistFromRss(playlistId: string): Promise<YouTubeQueueItem[]> {
  if (!YOUTUBE_PLAYLIST_ID_REGEX.test(playlistId)) return [];
  try {
    const resp = await fetch(
      `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`,
      { headers: YT_FETCH_HEADERS, signal: AbortSignal.timeout(5000) }
    );
    if (!resp.ok) return [];
    const xml = await resp.text();
    const collected: YouTubeQueueItem[] = [];
    const seen = new Set<string>();
    const entryMatches = xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi);
    for (const m of entryMatches) {
      const entry = m[1] || '';
      const vid = entry.match(/<yt:videoId>([A-Za-z0-9_-]{11})<\/yt:videoId>/i)?.[1] || '';
      if (!vid || !YOUTUBE_VIDEO_ID_REGEX.test(vid) || seen.has(vid)) continue;
      seen.add(vid);
      const rawTitle = entry.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
      const cleanTitle = rawTitle
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .trim();
      collected.push({
        id: `yt-${vid}-${collected.length}`,
        videoId: vid,
        playlistId,
        url: `https://www.youtube.com/watch?v=${vid}`,
        title: cleanTitle || `YouTube Video (${vid})`,
        isLive: false,
        enabled: true,
      });
    }
    return collected;
  } catch {
    return [];
  }
}

async function resolveYouTubePlaylistFromWeb(playlistId: string): Promise<YouTubeQueueItem[]> {
  if (!YOUTUBE_PLAYLIST_ID_REGEX.test(playlistId)) return [];
  const collected: YouTubeQueueItem[] = [];
  const seen = new Set<string>();
  try {
    const resp = await fetch(`https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`, {
      headers: YT_FETCH_HEADERS,
      signal: AbortSignal.timeout(7000),
    });
    if (resp.ok) {
      const html = await resp.text();
      const match =
        html.match(/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/) ||
        html.match(/window\["ytInitialData"\]\s*=\s*(\{[\s\S]*?\});/);
      if (match?.[1]) {
        try {
          const data = JSON.parse(match[1]);
          const walk = (node: any) => {
            if (!node || typeof node !== 'object') return;
            const r = node.playlistVideoRenderer || node.playlistPanelVideoRenderer;
            if (r && typeof r === 'object') {
              const vid = String(r.videoId || '').trim();
              if (YOUTUBE_VIDEO_ID_REGEX.test(vid) && !seen.has(vid)) {
                seen.add(vid);
                const titleRuns = Array.isArray(r.title?.runs)
                  ? r.title.runs.map((x: any) => x.text || '').join('')
                  : '';
                const simpleTitle = String(
                  r.title?.simpleText || titleRuns || `YouTube Video (${vid})`
                ).trim();
                const lenSec = parseInt(String(r.lengthSeconds || '0'), 10) || undefined;
                const badgeList = Array.isArray(r.thumbnailOverlays)
                  ? JSON.stringify(r.thumbnailOverlays)
                  : '';
                const isLive = badgeList.includes('"style":"LIVE"') || Boolean(r.isLivePlayback);
                collected.push({
                  id: `yt-${vid}-${collected.length}`,
                  videoId: vid,
                  playlistId,
                  url: `https://www.youtube.com/watch?v=${vid}`,
                  title: simpleTitle,
                  isLive,
                  enabled: true,
                  durationSec: lenSec,
                });
              }
              return;
            }
            if (Array.isArray(node)) {
              for (const item of node) walk(item);
            } else {
              for (const k of Object.keys(node)) walk(node[k]);
            }
          };
          walk(data);
        } catch {}
      }
      // Regex safety fallback if ytInitialData structure changed
      if (collected.length === 0) {
        for (const rm of html.matchAll(/"playlistVideoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"/g)) {
          const vid = rm[1];
          if (YOUTUBE_VIDEO_ID_REGEX.test(vid) && !seen.has(vid)) {
            seen.add(vid);
            collected.push({
              id: `yt-${vid}-${collected.length}`,
              videoId: vid,
              playlistId,
              url: `https://www.youtube.com/watch?v=${vid}`,
              title: `YouTube Video (${vid})`,
              isLive: false,
              enabled: true,
            });
          }
        }
      }
    }
  } catch {}

  if (collected.length > 0) return collected;
  return resolveYouTubePlaylistFromRss(playlistId);
}

async function resolveChannelLiveVideoFromWeb(channelLiveUrl: string): Promise<YouTubeQueueItem | null> {
  try {
    const parsed = new URL(channelLiveUrl);
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(parsed.hostname.toLowerCase())) {
      return null;
    }
    const resp = await fetch(parsed.toString(), {
      headers: YT_FETCH_HEADERS,
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const canonicalMatch = html.match(/<link\s+rel="canonical"\s+href="https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})"/i);
    const idMatch = canonicalMatch?.[1] || html.match(/"videoId":"([A-Za-z0-9_-]{11})"/)?.[1];
    if (!idMatch || !YOUTUBE_VIDEO_ID_REGEX.test(idMatch)) return null;
    const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
    const rawTitle = titleMatch?.[1]?.replace(/\s*-\s*YouTube\s*$/i, '').trim() || `YouTube Live (${idMatch})`;
    return {
      id: `yt-${idMatch}-live`,
      videoId: idMatch,
      url: `https://www.youtube.com/watch?v=${idMatch}`,
      title: rawTitle,
      isLive: true,
      enabled: true,
    };
  } catch {
    return null;
  }
}

app.post('/api/live/youtube/resolve', async (req: Request, res: Response) => {
  try {
    const rawText = typeof req.body?.inputText === 'string'
      ? req.body.inputText
      : typeof req.body?.rawText === 'string'
      ? req.body.rawText
      : Array.isArray(req.body?.urls)
      ? req.body.urls.join('\n')
      : '';

    const { tokens, invalidTokens } = parseYouTubeBatchInput(rawText);
    const resolvedItems: YouTubeQueueItem[] = [];
    const seenVideoIds = new Set<string>();
    const seenPlaylistFallbacks = new Set<string>();
    const unresolvedPlaylists: string[] = [];

    const pushUniqueItem = (it: YouTubeQueueItem) => {
      if (it.videoId && YOUTUBE_VIDEO_ID_REGEX.test(it.videoId)) {
        if (seenVideoIds.has(it.videoId)) return;
        seenVideoIds.add(it.videoId);
        resolvedItems.push({
          ...it,
          id: it.id || `yt-${it.videoId}-${resolvedItems.length}`,
          enabled: it.enabled !== false,
        });
        return;
      }
      if (it.playlistId && YOUTUBE_PLAYLIST_ID_REGEX.test(it.playlistId)) {
        if (seenPlaylistFallbacks.has(it.playlistId)) return;
        seenPlaylistFallbacks.add(it.playlistId);
        resolvedItems.push({
          ...it,
          videoId: '',
          id: it.id || `yt-pl-${it.playlistId}-${resolvedItems.length}`,
          enabled: it.enabled !== false,
        });
      }
    };

    const oembedJobs: Array<Promise<void>> = [];

    for (const token of tokens) {
      if (token.kind === 'video' && token.videoId) {
        const item: YouTubeQueueItem = {
          id: `yt-${token.videoId}-${resolvedItems.length}`,
          videoId: token.videoId,
          playlistId: token.playlistId,
          url: token.url,
          title: token.title,
          isLive: Boolean(token.isLiveHint),
          enabled: true,
        };
        pushUniqueItem(item);
        oembedJobs.push(
          fetchYouTubeOEmbedTitle(token.videoId).then((meta) => {
            if (meta?.title) {
              item.title = meta.title;
            }
          })
        );
      } else if (token.kind === 'playlist' && token.playlistId) {
        const plItems = await resolveYouTubePlaylistFromWeb(token.playlistId);
        if (plItems.length === 0) {
          unresolvedPlaylists.push(token.playlistId);
          // Fallback to native YouTube playlist embed so playlist ALWAYS adds & plays
          pushUniqueItem({
            id: `yt-pl-${token.playlistId}-${resolvedItems.length}`,
            videoId: '',
            playlistId: token.playlistId,
            url: `https://www.youtube.com/playlist?list=${token.playlistId}`,
            title: `YouTube Playlist (${token.playlistId})`,
            isLive: false,
            enabled: true,
          });
        } else {
          plItems.forEach((pItem) => pushUniqueItem(pItem));
        }
      } else if (token.kind === 'channel_live') {
        const liveItem = await resolveChannelLiveVideoFromWeb(token.url);
        if (liveItem) {
          pushUniqueItem(liveItem);
        }
      }
    }

    await Promise.allSettled(oembedJobs);

    res.json({
      success: true,
      items: resolvedItems,
      invalidTokens,
      unresolvedPlaylists,
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Failed to resolve YouTube links',
      items: [],
    });
  }
});

// 6. Native Windows Multi-Resolution Icon (.ico)
app.get('/assets/ashoka-icon.ico', (_req: Request, res: Response) => {
  const icoBuf = generateAshokaIcoBuffer();
  res.setHeader('Content-Type', 'image/x-icon');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(icoBuf);
});

// 7. OBS-Style Windows Setup Wizard (.hta)
app.get('/api/installer/obs-wizard.hta', (_req: Request, res: Response) => {
  const hta = generateObsStyleInstallerHta();
  res.setHeader('Content-Type', 'application/hta; charset=utf-8');
  res.send(hta);
});

// 7b. OBS-Style Windows Uninstaller Wizard (.hta) & uninstall scripts
app.get('/api/installer/uninstaller-wizard.hta', (_req: Request, res: Response) => {
  const hta = generateUninstallerHta();
  res.setHeader('Content-Type', 'application/hta; charset=utf-8');
  res.send(hta);
});

app.get(['/api/download/uninstall.bat', '/download/uninstall.bat'], (_req: Request, res: Response) => {
  const bat = generateUninstallBat();
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="uninstall.bat"');
  res.send(bat);
});

app.get(
  ['/api/download/Uninstall.exe', '/api/download/uninstall.exe', '/download/Uninstall.exe', '/download/uninstall.exe'],
  (_req: Request, res: Response) => {
    const exeBuffer = buildStandaloneUninstallerExe();
    res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
    res.setHeader('Content-Disposition', 'attachment; filename="Uninstall.exe"');
    res.setHeader('Content-Length', exeBuffer.length.toString());
    res.send(exeBuffer);
  }
);

// 8. Downloadable Genuine Windows ashokacabletvplayout.settop.exe Installer
app.get(
  [
    '/download/ashokacabletvplayout.settop.exe',
    '/api/download/ashokacabletvplayout.settop.exe',
    '/ashokacabletvplayout.settop.exe',
    '/download/Setup.exe',
    '/api/download/Setup.exe',
    '/api/download/AshokaPlayout_Setup.exe',
    '/api/download/AshokaPlayout.exe',
    '/api/download/Ashoka_MSO_Playlist_Setup.exe',
    '/api/download/Ashoka_MSO_Playlist.exe',
  ],
  (req: Request, res: Response) => {
    const outFileName = req.path.toLowerCase().includes('setup.exe')
      ? 'Setup.exe'
      : 'ashokacabletvplayout.settop.exe';
    const exeBuffer = buildSelfExtractingOfflineOnlineSetupExe(__dirname);
    res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
    res.setHeader('Content-Disposition', `attachment; filename="${outFileName}"`);
    res.setHeader('Content-Length', exeBuffer.length.toString());
    res.send(exeBuffer);
  }
);

// 9. Lightweight Software + Backend Code Export (< 5 MB, excludes uploaded media & node_modules)
app.get(
  ['/api/download/software-code.zip', '/api/export/backend-code.zip'],
  (_req: Request, res: Response) => {
    try {
      const entries: Array<{ name: string; data: Buffer; compress?: boolean }> = [];
      const addFileIfExists = (relPath: string, compress = true) => {
        const full = path.join(__dirname, relPath);
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          entries.push({ name: relPath.replace(/\\/g, '/'), data: fs.readFileSync(full), compress });
        }
      };
      const addDirRecursive = (relDir: string) => {
        const base = path.join(__dirname, relDir);
        if (!fs.existsSync(base)) return;
        for (const item of fs.readdirSync(base)) {
          const itemRel = path.join(relDir, item);
          const full = path.join(__dirname, itemRel);
          const st = fs.statSync(full);
          if (st.isDirectory()) {
            addDirRecursive(itemRel);
          } else if (st.isFile()) {
            const isBinaryVideo = item.toLowerCase().endsWith('.mp4');
            entries.push({
              name: itemRel.replace(/\\/g, '/'),
              data: fs.readFileSync(full),
              compress: !isBinaryVideo,
            });
          }
        }
      };

      for (const f of [
        'server.ts',
        'index.html',
        'package.json',
        'tsconfig.json',
        'vite.config.ts',
        'metadata.json',
        '.env.example',
        '.gitignore',
        'public/manifest.json',
        'public/sw.js',
        'public/assets/ashoka-icon.svg',
        'public/assets/ashoka-icon.ico',
      ]) {
        addFileIfExists(f, true);
      }
      addDirRecursive('src');
      addDirRecursive('data');
      addDirRecursive('public/videos');

      const zipBuffer = buildZipArchiveBuffer(entries);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="ashoka-playout-software-code.zip"');
      res.setHeader('Content-Length', zipBuffer.length.toString());
      res.send(zipBuffer);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to build software code archive' });
    }
  }
);

// Mount Vite in dev mode or serve static files in production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const cacheMaintenanceTimer = setInterval(() => {
    try {
      pruneCacheDirectories(uploadsDir, HLS_CACHE_ROOT);
    } catch {}
  }, 30 * 60 * 1000);
  cacheMaintenanceTimer.unref();

  const rtcPruneTimer = setInterval(() => {
    const now = Date.now();
    while (rtcSignalQueue.length > 0 && now - rtcSignalQueue[0].createdAtMs > 30000) {
      rtcSignalQueue.shift();
    }
    if (relayedCameraFrame.dataUrl && now - relayedCameraFrame.updatedAtMs > 10000) {
      relayedCameraFrame.dataUrl = '';
    }
  }, 30 * 1000);
  rtcPruneTimer.unref();

  const shutdownFfmpeg = () => {
    clearInterval(cacheMaintenanceTimer);
    clearInterval(rtcPruneTimer);
    killAllActiveFfmpeg();
  };
  process.once('SIGINT', shutdownFfmpeg);
  process.once('SIGTERM', shutdownFfmpeg);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ashoka Playout Studio running at http://localhost:${PORT}`);
    // Prune stale temporary HLS/transcode cache folders safely on startup
    setTimeout(() => {
      try {
        pruneCacheDirectories(uploadsDir, HLS_CACHE_ROOT);
      } catch {}
    }, 5000).unref();
  });
}

startServer();

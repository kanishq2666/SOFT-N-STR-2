import { ChildProcess, execFile, spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import type {
  MediaCompatibilityStatus,
  MediaPlaybackStrategy,
  MediaProbeMetadata,
  OutputScalingPreset,
} from '../types/playout';

const execFileAsync = promisify(execFile);

export const HLS_CACHE_ROOT = path.join(os.tmpdir(), 'ashoka-hls');

// Note: 'mov' and 'm4v' are intentionally NOT force-transcoded by extension!
// Compatibility is evaluated strictly from the FFprobe codec/pixel-format/audio inspection.
export const CONTAINER_REMUX_OR_TRANSCODE_SET = new Set([
  'mkv',
  'avi',
  'mpg',
  'mpeg',
  'vob',
  'ts',
  'm2ts',
  'mts',
  'flv',
  'f4v',
  'wmv',
  'asf',
  '3gp',
  '3g2',
  'dat',
  'divx',
  'xvid',
  'rm',
  'rmvb',
  'mxf',
  'mp2',
  'm2v',
  'mpv',
  'ogv',
  'ogg',
  'dv',
  'hdv',
  'tod',
  'mod',
  'trp',
  'tp',
  'evo',
  'wtv',
  'dvr-ms',
  'amv',
  '264',
  '265',
  '266',
  'h264',
  'h265',
  'h266',
  'vvc',
  'hevc',
  'avchd',
  'prores',
  'dnxhd',
  'dnxhr',
  'nut',
  'y4m',
]);

export const LEGACY_FORCE_ENCODE_CONTAINERS = new Set([
  'dat',
  'vob',
  'mpg',
  'mpeg',
  'avi',
  'wmv',
  'asf',
  '3gp',
  '3g2',
  'divx',
  'xvid',
  'rm',
  'rmvb',
  'dv',
  'ogv',
]);

export interface ProbedMediaInfo {
  duration: number;
  width: number;
  height: number;
  resolutionLabel: string;
  fps: number;
  isVfr: boolean;
  bitrateKbps: number;
  container: string;
  formatLongName: string;
  fileSize: number;
  videoCodec: string;
  profile: string;
  pixFmt: string;
  colorSpace: string;
  colorPrimaries: string;
  audioCodec: string;
  audioChannels: number;
  audioSampleRate: number;
  audioStreamIndex: number;
  hasVideo: boolean;
  hasAudio: boolean;
}

export interface EngineCapabilities {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  vlcAvailable: boolean;
  vlcPath?: string;
  vlcVersion?: string;
  mediaBackends: ('ffmpeg' | 'vlc')[];
  supportedFormatsCount: number;
  hardwareEncoders: string[];
  preferredEncoder: string;
  decoders: {
    h264: boolean;
    hevc: boolean;
    vvc: boolean;
    av1: boolean;
    prores: boolean;
    dnxhd: boolean;
    mpeg2: boolean;
  };
  cpuCores: number;
  totalMemoryMb: number;
  freeMemoryMb: number;
  detectedAt: string;
}

export interface CompatibilityEvaluation {
  needsTranscode: boolean;
  canRemuxCopyVideo: boolean;
  canCopyAudio: boolean;
  strategy: MediaPlaybackStrategy;
  status: MediaCompatibilityStatus;
  reason?: string;
}

export function getResolutionLabel(width: number, height: number): string {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  const maxDim = Math.max(w, h);
  const minDim = Math.min(w, h);
  if (maxDim >= 3800 || minDim >= 2100) return '4K UHD';
  if (maxDim >= 2500 || minDim >= 1400) return '2K QHD';
  if (maxDim >= 1900 || minDim >= 1060) return 'FHD 1080p';
  if (maxDim >= 1260 || minDim >= 700) return 'HD 720p';
  if (maxDim > 0) return `SD ${w}x${h}`;
  return 'SD';
}

function parseFractionFps(raw?: string | number | null): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 && raw <= 240 ? Math.round(raw * 100) / 100 : 0;
  }
  if (!raw || typeof raw !== 'string') return 0;
  const clean = raw.trim();
  if (!clean || clean === '0/0') return 0;
  if (clean.includes('/')) {
    const [numStr, denStr] = clean.split('/');
    const num = parseFloat(numStr);
    const den = parseFloat(denStr);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      const val = num / den;
      if (val > 0 && val <= 240) {
        return Math.round(val * 100) / 100;
      }
    }
    return 0;
  }
  const direct = parseFloat(clean);
  return Number.isFinite(direct) && direct > 0 && direct <= 240
    ? Math.round(direct * 100) / 100
    : 0;
}

function parseTagDurationSec(tagVal: any): number {
  if (!tagVal || typeof tagVal !== 'string') return 0;
  const m = tagVal.trim().match(/^(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return 0;
  return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
}

export async function probeMediaWithFfprobe(filePath: string): Promise<ProbedMediaInfo | null> {
  try {
    const isRemote = /^https?:\/\//i.test(filePath);
    const fileSize = !isRemote && fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'quiet',
        '-analyzeduration',
        '100M',
        '-probesize',
        '100M',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        filePath,
      ],
      { timeout: 20000, maxBuffer: 12 * 1024 * 1024 }
    );
    const data = JSON.parse(stdout || '{}');
    const streams: any[] = Array.isArray(data.streams) ? data.streams : [];
    const vStream = streams.find((s) => s.codec_type === 'video');
    const aStreams = streams.filter((s) => s.codec_type === 'audio');
    const aStream = aStreams.find((s) => Number(s.channels || 0) > 0) || aStreams[0];
    const audioStreamIndex = aStream ? Math.max(0, aStreams.indexOf(aStream)) : 0;

    const rawDur =
      parseFloat(data?.format?.duration) ||
      parseFloat(vStream?.duration) ||
      parseFloat(aStream?.duration) ||
      parseTagDurationSec(vStream?.tags?.DURATION) ||
      parseTagDurationSec(vStream?.tags?.duration) ||
      parseTagDurationSec(data?.format?.tags?.DURATION) ||
      parseTagDurationSec(data?.format?.tags?.duration) ||
      0;

    const width = Number(vStream?.width || 0);
    const height = Number(vStream?.height || 0);
    const avgFps = parseFractionFps(vStream?.avg_frame_rate);
    const rFps = parseFractionFps(vStream?.r_frame_rate);
    const fps = avgFps || rFps || 0;
    const isVfr = Boolean(avgFps > 0 && rFps > 0 && Math.abs(avgFps - rFps) > 0.75);

    const rawBitrate =
      parseFloat(data?.format?.bit_rate) ||
      parseFloat(vStream?.bit_rate) ||
      0;
    const bitrateKbps = rawBitrate > 0 ? Math.round(rawBitrate / 1000) : 0;

    const extFromPath = (filePath.split('?')[0].split('.').pop() || '').toLowerCase();
    const container = extFromPath || String(data?.format?.format_name || '').split(',')[0].toLowerCase();

    return {
      duration: rawDur > 0 && Number.isFinite(rawDur) ? Math.max(1, Math.ceil(rawDur)) : 15,
      width,
      height,
      resolutionLabel: getResolutionLabel(width, height),
      fps,
      isVfr,
      bitrateKbps,
      container,
      formatLongName: String(data?.format?.format_long_name || ''),
      fileSize,
      videoCodec: String(vStream?.codec_name || '').toLowerCase(),
      profile: String(vStream?.profile || '').toLowerCase(),
      pixFmt: String(vStream?.pix_fmt || '').toLowerCase(),
      colorSpace: String(vStream?.color_space || '').toLowerCase(),
      colorPrimaries: String(vStream?.color_primaries || '').toLowerCase(),
      audioCodec: String(aStream?.codec_name || '').toLowerCase(),
      audioChannels: Number(aStream?.channels || 0),
      audioSampleRate: Number(aStream?.sample_rate || 0),
      audioStreamIndex,
      hasVideo: Boolean(vStream),
      hasAudio: Boolean(aStream),
    };
  } catch {
    return null;
  }
}

export function isH264BrowserCompatible(info: ProbedMediaInfo): boolean {
  if (!info.hasVideo) return false;
  if (info.videoCodec !== 'h264') return false;
  if (
    info.profile.includes('10') ||
    info.profile.includes('4:2:2') ||
    info.profile.includes('4:4:4')
  ) {
    return false;
  }
  if (
    info.pixFmt &&
    info.pixFmt !== 'yuv420p' &&
    info.pixFmt !== 'yuvj420p' &&
    info.pixFmt !== 'nv12'
  ) {
    return false;
  }
  return true;
}

export function evaluateMediaCompatibility(
  extInput: string,
  info: ProbedMediaInfo | null
): CompatibilityEvaluation {
  const ext = String(extInput || '').toLowerCase().replace(/^\./, '');
  if (!info || !info.hasVideo) {
    return {
      needsTranscode: true,
      canRemuxCopyVideo: false,
      canCopyAudio: false,
      strategy: 'ffmpeg_fmp4',
      status: 'converting',
      reason: info ? 'No decodable video stream detected' : 'Unprobed media stream',
    };
  }

  const isWebm = ext === 'webm';
  const isBrowserMp4Like = ext === 'mp4' || ext === 'mov' || ext === 'm4v';

  // WebM browser check: VP8 / VP9 / AV1 + Opus / Vorbis (or silent)
  if (isWebm) {
    const vOk = info.videoCodec === 'vp8' || info.videoCodec === 'vp9' || info.videoCodec === 'av1';
    const aOk =
      !info.hasAudio ||
      ((info.audioCodec === 'opus' || info.audioCodec === 'vorbis') &&
        info.audioChannels > 0 &&
        info.audioChannels <= 2 &&
        info.audioStreamIndex === 0);
    if (vOk && aOk) {
      return {
        needsTranscode: false,
        canRemuxCopyVideo: true,
        canCopyAudio: true,
        strategy: 'native',
        status: 'ready',
      };
    }
  }

  // MP4 / MOV / M4V direct compatibility check by ACTUAL probed codec (not extension!)
  const h264Ok = isH264BrowserCompatible(info);
  const vp9OrAv1InMp4Ok =
    isBrowserMp4Like &&
    (info.videoCodec === 'vp9' || info.videoCodec === 'av1') &&
    (!info.pixFmt || info.pixFmt === 'yuv420p' || info.pixFmt === 'nv12');

  const audioMp4Compatible =
    !info.hasAudio ||
    ((info.audioCodec === 'aac' || info.audioCodec === 'mp3') &&
      info.audioChannels > 0 &&
      info.audioChannels <= 2 &&
      (info.audioSampleRate === 0 ||
        (info.audioSampleRate >= 22050 && info.audioSampleRate <= 48000)) &&
      info.audioStreamIndex === 0);

  if (isBrowserMp4Like && (h264Ok || vp9OrAv1InMp4Ok) && audioMp4Compatible) {
    return {
      needsTranscode: false,
      canRemuxCopyVideo: true,
      canCopyAudio: true,
      strategy: 'native',
      status: 'ready',
    };
  }

  const canRemuxCopyVideo = h264Ok && !LEGACY_FORCE_ENCODE_CONTAINERS.has(ext);
  const canCopyAudio =
    info.hasAudio &&
    (info.audioCodec === 'aac' || info.audioCodec === 'mp3') &&
    info.audioChannels > 0 &&
    info.audioChannels <= 2;

  const isContainerForce = CONTAINER_REMUX_OR_TRANSCODE_SET.has(ext);
  const reasonParts: string[] = [];
  if (isContainerForce && !isBrowserMp4Like) reasonParts.push(`Container .${ext}`);
  if (!h264Ok && !vp9OrAv1InMp4Ok) {
    reasonParts.push(`Video codec ${info.videoCodec || 'unknown'}${info.pixFmt ? ` (${info.pixFmt})` : ''}`);
  }
  if (!audioMp4Compatible && info.hasAudio) {
    reasonParts.push(`Audio codec ${info.audioCodec || 'unknown'} ${info.audioChannels}ch`);
  }

  return {
    needsTranscode: true,
    canRemuxCopyVideo,
    canCopyAudio,
    strategy: canRemuxCopyVideo ? 'ffmpeg_remux' : 'ffmpeg_fmp4',
    status: 'ready',
    reason: reasonParts.join(' · ') || 'FFmpeg stream compatibility',
  };
}

export function buildMediaProbeMetadata(
  info: ProbedMediaInfo | null,
  compat: CompatibilityEvaluation,
  fallbackDuration?: number
): MediaProbeMetadata | undefined {
  if (!info) return undefined;
  return {
    container: info.container,
    formatLongName: info.formatLongName || undefined,
    fileSize: info.fileSize || undefined,
    duration: info.duration || fallbackDuration || undefined,
    width: info.width || undefined,
    height: info.height || undefined,
    resolutionLabel: info.resolutionLabel,
    fps: info.fps || undefined,
    isVfr: info.isVfr || undefined,
    bitrateKbps: info.bitrateKbps || undefined,
    videoCodec: info.videoCodec || undefined,
    videoProfile: info.profile || undefined,
    pixFmt: info.pixFmt || undefined,
    colorSpace: info.colorSpace || undefined,
    colorPrimaries: info.colorPrimaries || undefined,
    audioCodec: info.audioCodec || undefined,
    audioChannels: info.audioChannels || undefined,
    audioSampleRate: info.audioSampleRate || undefined,
    hasVideo: info.hasVideo,
    hasAudio: info.hasAudio,
    compatibilityStatus: compat.status,
    playbackStrategy: compat.strategy,
    compatibilityReason: compat.reason,
  };
}

export function parseScalingDimensions(
  preset?: OutputScalingPreset | string,
  customW?: number | string,
  customH?: number | string
): { maxWidth: number | null; maxHeight: number | null; preset: OutputScalingPreset } {
  const clean = String(preset || 'original').toLowerCase().trim() as OutputScalingPreset;
  switch (clean) {
    case '4k':
      return { maxWidth: 3840, maxHeight: 2160, preset: '4k' };
    case '2k':
      return { maxWidth: 2560, maxHeight: 1440, preset: '2k' };
    case '1080p':
      return { maxWidth: 1920, maxHeight: 1080, preset: '1080p' };
    case '720p':
      return { maxWidth: 1280, maxHeight: 720, preset: '720p' };
    case '480p':
      return { maxWidth: 854, maxHeight: 480, preset: '480p' };
    case '360p':
      return { maxWidth: 640, maxHeight: 360, preset: '360p' };
    case 'custom': {
      const wRaw = Number(customW) || 1920;
      const hRaw = Number(customH) || 1080;
      const clampedW = Math.max(160, Math.min(7680, Math.round(wRaw / 2) * 2));
      const clampedH = Math.max(90, Math.min(4320, Math.round(hRaw / 2) * 2));
      return { maxWidth: clampedW, maxHeight: clampedH, preset: 'custom' };
    }
    case 'original':
    default:
      return { maxWidth: null, maxHeight: null, preset: 'original' };
  }
}

export function buildScaleFilter(
  preset?: OutputScalingPreset | string,
  customW?: number | string,
  customH?: number | string
): string {
  const { maxWidth, maxHeight } = parseScalingDimensions(preset, customW, customH);
  if (maxWidth && maxHeight) {
    return `scale='min(${maxWidth},iw)':'min(${maxHeight},ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1`;
  }
  return 'scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1';
}

export function getMaxBitrateForScale(
  preset: OutputScalingPreset,
  sourceWidth = 0
): { maxrate: string; bufsize: string; level: string } {
  if (preset === '4k' || (preset === 'original' && sourceWidth >= 3000)) {
    return { maxrate: '24000k', bufsize: '48000k', level: '5.1' };
  }
  if (preset === '2k' || (preset === 'original' && sourceWidth >= 2400)) {
    return { maxrate: '14000k', bufsize: '28000k', level: '5.0' };
  }
  if (preset === '720p' || preset === '480p' || preset === '360p') {
    return { maxrate: '4500k', bufsize: '9000k', level: '4.0' };
  }
  return { maxrate: '10000k', bufsize: '20000k', level: '4.2' };
}

// ---------- Cross-Platform VLC 3.x / 4.x Binary Discovery & Streaming Helpers ----------

export interface VlcDetectionResult {
  available: boolean;
  vlcPath?: string;
  vlcVersion?: string;
}

export function getCandidateVlcPaths(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const candidates: string[] = [];
  if (env.VLC_PATH && env.VLC_PATH.trim()) {
    candidates.push(env.VLC_PATH.trim());
  }
  if (platform === 'win32') {
    const pf = env.ProgramFiles || 'C:\\Program Files';
    const pfX86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const localApp = env.LOCALAPPDATA || '';
    candidates.push(
      path.win32.join(pf, 'VideoLAN', 'VLC', 'vlc.exe'),
      path.win32.join(pfX86, 'VideoLAN', 'VLC', 'vlc.exe')
    );
    if (localApp) {
      candidates.push(
        path.win32.join(localApp, 'Programs', 'VideoLAN', 'VLC', 'vlc.exe'),
        path.win32.join(localApp, 'Microsoft', 'WinGet', 'Links', 'vlc.exe')
      );
    }
    candidates.push('C:\\ProgramData\\chocolatey\\bin\\vlc.exe', 'vlc.exe', 'vlc');
  } else if (platform === 'darwin') {
    candidates.push(
      '/Applications/VLC.app/Contents/MacOS/VLC',
      '/opt/homebrew/bin/vlc',
      '/usr/local/bin/vlc',
      'cvlc',
      'vlc'
    );
  } else {
    candidates.push(
      '/usr/bin/cvlc',
      '/usr/bin/vlc',
      '/usr/local/bin/cvlc',
      '/usr/local/bin/vlc',
      '/snap/bin/vlc',
      'cvlc',
      'vlc'
    );
  }
  return Array.from(new Set(candidates.filter(Boolean)));
}

export function parseVlcVersionOutput(rawOutput: string): string | undefined {
  const text = String(rawOutput || '');
  const m =
    text.match(/VLC\s+version\s+([0-9]+\.[0-9]+(?:\.[0-9a-zA-Z._-]+)?)/i) ||
    text.match(/VLC\s+media\s+player\s+([0-9]+\.[0-9]+(?:\.[0-9a-zA-Z._-]+)?)/i) ||
    text.match(/\b([3-9]\.[0-9]+\.[0-9]+(?:-[a-zA-Z0-9]+)?)\b/);
  return m ? m[1].trim() : undefined;
}

export async function detectVlcCapabilities(): Promise<VlcDetectionResult> {
  const candidates = getCandidateVlcPaths();
  for (const bin of candidates) {
    const looksAbsolute = bin.includes('/') || bin.includes('\\');
    if (looksAbsolute && !fs.existsSync(bin)) continue;
    try {
      const { stdout, stderr } = await execFileAsync(bin, ['--version'], {
        timeout: 3500,
        maxBuffer: 1024 * 1024,
      });
      const version = parseVlcVersionOutput(`${stdout || ''}\n${stderr || ''}`);
      return {
        available: true,
        vlcPath: bin,
        vlcVersion: version || '3.x+',
      };
    } catch {
      // Try next candidate
    }
  }
  return { available: false };
}

export function sanitizeVlcSoutDst(filePath: string): string {
  // VLC --sout dst='...' expects backslashes/single quotes escaped cleanly
  return String(filePath || '')
    .replace(/\\/g, '/')
    .replace(/'/g, "\\'");
}

export interface VlcTranscodeOptions {
  scalingPreset?: OutputScalingPreset | string;
  customWidth?: number;
  customHeight?: number;
  videoBitrateKbps?: number;
  audioBitrateKbps?: number;
  mux?: 'mp4' | 'ts' | 'fmp4';
}

export function resolveVlcBitrateKbps(
  preset: OutputScalingPreset,
  explicitKbps?: number
): number {
  if (explicitKbps && Number.isFinite(explicitKbps)) {
    return Math.max(800, Math.min(24000, Math.round(explicitKbps)));
  }
  if (preset === '4k') return 18000;
  if (preset === '2k') return 12000;
  if (preset === '720p') return 4500;
  if (preset === '480p' || preset === '360p') return 2500;
  return 8000;
}

export function buildVlcFileTranscodeArgs(
  inputPath: string,
  outputPath: string,
  opts: VlcTranscodeOptions = {}
): string[] {
  const { preset, maxWidth, maxHeight } = parseScalingDimensions(
    opts.scalingPreset,
    opts.customWidth,
    opts.customHeight
  );
  const vb = resolveVlcBitrateKbps(preset, opts.videoBitrateKbps);
  const ab = Math.max(96, Math.min(320, Math.round(opts.audioBitrateKbps || 192)));
  const scaleProps =
    maxWidth && maxHeight ? `,maxwidth=${maxWidth},maxheight=${maxHeight}` : '';
  const safeDst = sanitizeVlcSoutDst(outputPath);
  const sout = `#transcode{vcodec=h264,venc=x264{preset=veryfast,keyint=60,min-keyint=30},vb=${vb}${scaleProps},acodec=mp4a,ab=${ab},channels=2,samplerate=48000}:standard{access=file,mux=mp4,dst='${safeDst}'}`;
  return [
    '-I',
    'dummy',
    '--dummy-quiet',
    '--no-video-title-show',
    '--no-osd',
    '--no-interact',
    '--play-and-exit',
    inputPath,
    `--sout=${sout}`,
    'vlc://quit',
  ];
}

export function buildVlcHttpLiveStreamArgs(
  inputPath: string,
  port: number,
  streamToken: string,
  opts: VlcTranscodeOptions = {}
): string[] {
  const { preset, maxWidth, maxHeight } = parseScalingDimensions(
    opts.scalingPreset,
    opts.customWidth,
    opts.customHeight
  );
  const vb = resolveVlcBitrateKbps(preset, opts.videoBitrateKbps);
  const ab = Math.max(96, Math.min(320, Math.round(opts.audioBitrateKbps || 160)));
  const scaleProps =
    maxWidth && maxHeight ? `,maxwidth=${maxWidth},maxheight=${maxHeight}` : '';
  const safePort = Math.max(1024, Math.min(65535, Math.floor(port)));
  const safeToken = String(streamToken || 'stream').replace(/[^a-zA-Z0-9_-]/g, '');
  const muxExpr =
    opts.mux === 'ts'
      ? 'ts'
      : 'ffmpeg{mux=mp4,movflags=frag_keyframe+empty_moov+default_base_moof}';
  const ext = opts.mux === 'ts' ? 'ts' : 'mp4';
  const sout = `#transcode{vcodec=h264,venc=x264{preset=ultrafast,tune=zerolatency,keyint=60},vb=${vb}${scaleProps},acodec=mp4a,ab=${ab},channels=2,samplerate=48000}:http{mux=${muxExpr},dst=127.0.0.1:${safePort}/${safeToken}.${ext}}`;
  return [
    '-I',
    'dummy',
    '--dummy-quiet',
    '--no-video-title-show',
    '--no-osd',
    '--no-interact',
    '--play-and-exit',
    inputPath,
    `--sout=${sout}`,
    'vlc://quit',
  ];
}

export function allocateLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', (err) => reject(err));
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to allocate loopback port')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

export async function transcodeWithVlcToMp4(
  inputPath: string,
  outputPath: string,
  opts: VlcTranscodeOptions = {}
): Promise<boolean> {
  const caps = await detectEngineCapabilities();
  if (!caps.vlcAvailable || !caps.vlcPath) return false;
  const args = buildVlcFileTranscodeArgs(inputPath, outputPath, opts);
  try {
    await execFileAsync(caps.vlcPath, args, {
      timeout: 300000,
      maxBuffer: 10 * 1024 * 1024,
    });
    return fs.existsSync(outputPath) && fs.statSync(outputPath).size > 256;
  } catch {
    return false;
  }
}

export interface VlcLiveHttpRelayHandle {
  child: ChildProcess;
  streamResponse: http.IncomingMessage;
  contentType: string;
  cleanup: () => void;
}

export async function startVlcLiveHttpRelay(
  inputPath: string,
  opts: VlcTranscodeOptions = {}
): Promise<VlcLiveHttpRelayHandle | null> {
  const caps = await detectEngineCapabilities();
  if (!caps.vlcAvailable || !caps.vlcPath) return null;

  let port: number;
  try {
    port = await allocateLoopbackPort();
  } catch {
    return null;
  }

  const token = crypto.randomBytes(6).toString('hex');
  const muxMode = opts.mux || 'fmp4';
  const ext = muxMode === 'ts' ? 'ts' : 'mp4';
  const args = buildVlcHttpLiveStreamArgs(inputPath, port, token, {
    ...opts,
    mux: muxMode,
  });

  const child = spawn(caps.vlcPath, args, {
    stdio: ['ignore', 'ignore', 'ignore'],
  });
  registerFfmpegChild(child, `vlc-http:${path.basename(inputPath)}`);

  let exited = false;
  let cleanedUp = false;
  child.once('exit', () => {
    exited = true;
  });
  child.once('error', () => {
    exited = true;
  });

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    try {
      if (!child.killed) child.kill('SIGKILL');
    } catch {}
  };

  const targetUrl = `http://127.0.0.1:${port}/${token}.${ext}`;
  const deadline = Date.now() + 9000;

  while (Date.now() < deadline && !exited) {
    const incoming = await new Promise<http.IncomingMessage | null>((resolve) => {
      const req = http.get(targetUrl, (res) => {
        if ((res.statusCode || 0) >= 200 && (res.statusCode || 0) < 300) {
          resolve(res);
        } else {
          res.resume();
          resolve(null);
        }
      });
      req.setTimeout(1500, () => {
        req.destroy();
        resolve(null);
      });
      req.on('error', () => resolve(null));
    });
    if (incoming) {
      return {
        child,
        streamResponse: incoming,
        contentType: muxMode === 'ts' ? 'video/mp2t' : 'video/mp4',
        cleanup: () => {
          try {
            incoming.destroy();
          } catch {}
          cleanup();
        },
      };
    }
    await new Promise((r) => setTimeout(r, 180));
  }

  cleanup();
  return null;
}

// ---------- Capabilities Probe Cache ----------

let cachedCapabilities: EngineCapabilities | null = null;
let cachedCapabilitiesAt = 0;

export async function detectEngineCapabilities(forceRefresh = false): Promise<EngineCapabilities> {
  const now = Date.now();
  if (!forceRefresh && cachedCapabilities && now - cachedCapabilitiesAt < 5 * 60 * 1000) {
    return cachedCapabilities;
  }

  let ffmpegAvailable = false;
  let ffprobeAvailable = false;
  let encodersStdout = '';
  let decodersStdout = '';

  const [ffmpegOk, ffprobeOk, vlcInfo] = await Promise.all([
    (async () => {
      try {
        const [encRes, decRes] = await Promise.all([
          execFileAsync('ffmpeg', ['-hide_banner', '-encoders'], { timeout: 6000 }),
          execFileAsync('ffmpeg', ['-hide_banner', '-decoders'], { timeout: 6000 }),
        ]);
        encodersStdout = String(encRes.stdout || '').toLowerCase();
        decodersStdout = String(decRes.stdout || '').toLowerCase();
        return true;
      } catch {
        return false;
      }
    })(),
    (async () => {
      try {
        await execFileAsync('ffprobe', ['-version'], { timeout: 4000 });
        return true;
      } catch {
        return false;
      }
    })(),
    detectVlcCapabilities(),
  ]);

  ffmpegAvailable = ffmpegOk;
  ffprobeAvailable = ffprobeOk;

  // Probe hardware encoders conservatively (only mark usable if test encode succeeds or driver exists)
  const candidateHw = ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_vaapi'];
  const hardwareEncoders: string[] = [];
  for (const hw of candidateHw) {
    if (!encodersStdout.includes(hw)) continue;
    try {
      const extraArgs =
        hw === 'h264_vaapi'
          ? ['-vaapi_device', '/dev/dri/renderD128', '-f', 'lavfi', '-i', 'color=black:s=64x64:d=0.1', '-vf', 'format=nv12,hwupload', '-c:v', hw, '-f', 'null', '-']
          : ['-f', 'lavfi', '-i', 'color=black:s=64x64:d=0.1', '-c:v', hw, '-f', 'null', '-'];
      await execFileAsync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...extraArgs], {
        timeout: 3500,
      });
      hardwareEncoders.push(hw);
    } catch {
      // Driver/GPU device unavailable on this host — skip so software libx264 fallback is reliable
    }
  }

  const mediaBackends: ('ffmpeg' | 'vlc')[] = [];
  if (ffmpegAvailable) mediaBackends.push('ffmpeg');
  if (vlcInfo.available) mediaBackends.push('vlc');

  const caps: EngineCapabilities = {
    ffmpegAvailable,
    ffprobeAvailable,
    vlcAvailable: vlcInfo.available,
    vlcPath: vlcInfo.vlcPath,
    vlcVersion: vlcInfo.vlcVersion,
    mediaBackends,
    supportedFormatsCount: CONTAINER_REMUX_OR_TRANSCODE_SET.size + 4, // + mp4, mov, m4v, webm
    hardwareEncoders,
    preferredEncoder: hardwareEncoders[0] || (vlcInfo.available ? 'vlc_x264' : 'libx264'),
    decoders: {
      h264: decodersStdout.includes('h264') || vlcInfo.available,
      hevc: decodersStdout.includes('hevc') || vlcInfo.available,
      vvc: decodersStdout.includes('vvc') || decodersStdout.includes('h266'),
      av1: decodersStdout.includes('av1') || decodersStdout.includes('libdav1d') || vlcInfo.available,
      prores: decodersStdout.includes('prores') || vlcInfo.available,
      dnxhd: decodersStdout.includes('dnxhd') || vlcInfo.available,
      mpeg2: decodersStdout.includes('mpeg2video') || vlcInfo.available,
    },
    cpuCores: Math.max(1, os.cpus().length),
    totalMemoryMb: Math.round(os.totalmem() / (1024 * 1024)),
    freeMemoryMb: Math.round(os.freemem() / (1024 * 1024)),
    detectedAt: new Date().toISOString(),
  };

  cachedCapabilities = caps;
  cachedCapabilitiesAt = now;
  return caps;
}

// ---------- Active FFmpeg Process Registry & Cache Maintenance (24/7 Stability) ----------

interface TrackedFfmpegProcess {
  id: string;
  child: ChildProcess;
  startedAt: number;
  label: string;
}

const activeFfmpegRegistry = new Map<string, TrackedFfmpegProcess>();
const MAX_CONCURRENT_STREAMING_FFMPEG = 6;

export function registerFfmpegChild(child: ChildProcess, label: string): string {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  // Enforce concurrency cap by reaping oldest orphaned job if saturated
  if (activeFfmpegRegistry.size >= MAX_CONCURRENT_STREAMING_FFMPEG) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [k, rec] of activeFfmpegRegistry.entries()) {
      if (rec.startedAt < oldestTime) {
        oldestTime = rec.startedAt;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      const old = activeFfmpegRegistry.get(oldestKey);
      activeFfmpegRegistry.delete(oldestKey);
      try {
        old?.child.kill('SIGKILL');
      } catch {}
    }
  }

  activeFfmpegRegistry.set(id, {
    id,
    child,
    startedAt: Date.now(),
    label,
  });

  const cleanup = () => {
    activeFfmpegRegistry.delete(id);
  };
  child.once('close', cleanup);
  child.once('error', cleanup);
  child.once('exit', cleanup);
  return id;
}

export function getActiveFfmpegCount(): number {
  return activeFfmpegRegistry.size;
}

export function killAllActiveFfmpeg(): void {
  for (const [id, rec] of activeFfmpegRegistry.entries()) {
    activeFfmpegRegistry.delete(id);
    try {
      rec.child.kill('SIGKILL');
    } catch {}
  }
}

export function pruneCacheDirectories(
  uploadsDir: string,
  hlsBaseDir: string = HLS_CACHE_ROOT,
  maxTranscodeCacheBytes = 2.5 * 1024 * 1024 * 1024,
  maxHlsAgeMs = 4 * 60 * 60 * 1000
): { removedFiles: number; removedHlsDirs: number } {
  let removedFiles = 0;
  let removedHlsDirs = 0;
  const now = Date.now();

  // 1. Prune stale HLS jobs in os.tmpdir()/ashoka-hls
  try {
    if (fs.existsSync(hlsBaseDir)) {
      const dirs = fs.readdirSync(hlsBaseDir, { withFileTypes: true });
      for (const d of dirs) {
        if (!d.isDirectory()) continue;
        const fullDir = path.join(hlsBaseDir, d.name);
        try {
          const st = fs.statSync(fullDir);
          if (now - st.mtimeMs > maxHlsAgeMs) {
            fs.rmSync(fullDir, { recursive: true, force: true });
            removedHlsDirs++;
          }
        } catch {}
      }
    }
  } catch {}

  // 2. Enforce disk budget for auto-generated *_reencoded_h264.mp4 cache files (never delete original uploads)
  try {
    if (fs.existsSync(uploadsDir)) {
      const cached: Array<{ path: string; size: number; mtimeMs: number }> = [];
      let totalSize = 0;
      for (const name of fs.readdirSync(uploadsDir)) {
        if (!name.endsWith('_reencoded_h264.mp4')) continue;
        const full = path.join(uploadsDir, name);
        try {
          const st = fs.statSync(full);
          if (!st.isFile()) continue;
          totalSize += st.size;
          cached.push({ path: full, size: st.size, mtimeMs: st.mtimeMs });
        } catch {}
      }
      if (totalSize > maxTranscodeCacheBytes) {
        cached.sort((a, b) => a.mtimeMs - b.mtimeMs);
        for (const item of cached) {
          if (totalSize <= maxTranscodeCacheBytes * 0.75) break;
          try {
            fs.unlinkSync(item.path);
            totalSize -= item.size;
            removedFiles++;
          } catch {}
        }
      }
    }
  } catch {}

  return { removedFiles, removedHlsDirs };
}

// ---------- Progressive HLS Segment Transcoder Manager ----------

export interface HlsJobOptions {
  scalingPreset?: OutputScalingPreset;
  customWidth?: number;
  customHeight?: number;
  allowHw?: boolean;
}

interface HlsJobState {
  jobKey: string;
  dir: string;
  playlistPath: string;
  sourcePath: string;
  lastAccessAt: number;
  completed: boolean;
  failed: boolean;
  child?: ChildProcess;
  readyPromise: Promise<boolean>;
}

const activeHlsJobs = new Map<string, HlsJobState>();

export function computeHlsJobKey(sourcePath: string, opts: HlsJobOptions = {}): string {
  const { preset, maxWidth, maxHeight } = parseScalingDimensions(
    opts.scalingPreset,
    opts.customWidth,
    opts.customHeight
  );
  const raw = `${sourcePath}|${preset}|${maxWidth || 0}x${maxHeight || 0}`;
  return crypto.createHash('sha1').update(raw).digest('hex').slice(0, 20);
}

export async function ensureHlsJob(
  sourcePath: string,
  opts: HlsJobOptions = {}
): Promise<HlsJobState | null> {
  if (!fs.existsSync(sourcePath)) return null;
  if (!fs.existsSync(HLS_CACHE_ROOT)) {
    fs.mkdirSync(HLS_CACHE_ROOT, { recursive: true });
  }

  const jobKey = computeHlsJobKey(sourcePath, opts);
  const existing = activeHlsJobs.get(jobKey);
  if (existing && !existing.failed && fs.existsSync(existing.dir)) {
    existing.lastAccessAt = Date.now();
    await existing.readyPromise;
    return existing.failed ? null : existing;
  }

  const dir = path.join(HLS_CACHE_ROOT, jobKey);
  const playlistPath = path.join(dir, 'index.m3u8');

  // Reuse already completed HLS cache on disk if present
  if (fs.existsSync(playlistPath)) {
    const content = fs.readFileSync(playlistPath, 'utf-8');
    if (content.includes('#EXT-X-ENDLIST') && content.includes('.ts')) {
      const reused: HlsJobState = {
        jobKey,
        dir,
        playlistPath,
        sourcePath,
        lastAccessAt: Date.now(),
        completed: true,
        failed: false,
        readyPromise: Promise.resolve(true),
      };
      activeHlsJobs.set(jobKey, reused);
      return reused;
    }
  }

  try {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  } catch {}

  const ext = (sourcePath.split('.').pop() || '').toLowerCase();
  const info = await probeMediaWithFfprobe(sourcePath);
  const compat = evaluateMediaCompatibility(ext, info);
  const caps = await detectEngineCapabilities();
  const { preset, maxWidth, maxHeight } = parseScalingDimensions(
    opts.scalingPreset,
    opts.customWidth,
    opts.customHeight
  );

  // Only copy video stream when scalingPreset === 'original' (or unscaled) AND codec is H.264 8-bit 4:2:0
  const canCopyVideo =
    compat.canRemuxCopyVideo &&
    (!maxWidth || (info && info.width > 0 && info.width <= maxWidth && info.height <= (maxHeight || 99999)));

  const audioMapSpec =
    info && info.audioStreamIndex > 0 ? `0:a:${info.audioStreamIndex}?` : '0:a:0?';

  const ffArgs: string[] = [
    '-y',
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

  if (canCopyVideo) {
    ffArgs.push('-c:v', 'copy');
  } else {
    const useHwEncoder =
      opts.allowHw !== false &&
      caps.hardwareEncoders.length > 0 &&
      caps.preferredEncoder !== 'libx264' &&
      caps.preferredEncoder !== 'h264_vaapi';
    const encoder = useHwEncoder ? caps.preferredEncoder : 'libx264';
    const { maxrate, bufsize, level } = getMaxBitrateForScale(preset, info?.width || 0);
    const vf = buildScaleFilter(preset, maxWidth || undefined, maxHeight || undefined);

    ffArgs.push('-c:v', encoder);
    if (encoder === 'libx264') {
      ffArgs.push('-preset', 'veryfast', '-crf', '22', '-profile:v', 'high', '-level:v', level);
    }
    ffArgs.push(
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
    'hls',
    '-hls_time',
    '3',
    '-hls_list_size',
    '0',
    '-hls_playlist_type',
    'event',
    '-hls_flags',
    'independent_segments+temp_file',
    '-hls_segment_filename',
    path.join(dir, 'seg_%05d.ts'),
    playlistPath
  );

  const child = spawn('ffmpeg', ffArgs, { stdio: ['ignore', 'ignore', 'ignore'] });
  registerFfmpegChild(child, `hls:${jobKey}`);

  const jobState: HlsJobState = {
    jobKey,
    dir,
    playlistPath,
    sourcePath,
    lastAccessAt: Date.now(),
    completed: false,
    failed: false,
    child,
    readyPromise: Promise.resolve(false),
  };

  jobState.readyPromise = new Promise<boolean>((resolve) => {
    let settled = false;
    const deadline = Date.now() + 25000;

    const poll = setInterval(() => {
      if (settled) return;
      try {
        if (fs.existsSync(playlistPath)) {
          const text = fs.readFileSync(playlistPath, 'utf-8');
          if (text.includes('.ts')) {
            settled = true;
            clearInterval(poll);
            resolve(true);
            return;
          }
        }
      } catch {}
      if (Date.now() > deadline) {
        settled = true;
        clearInterval(poll);
        jobState.failed = true;
        resolve(false);
      }
    }, 150);

    child.once('close', (code) => {
      if (code === 0 && fs.existsSync(playlistPath)) {
        jobState.completed = true;
        if (!settled) {
          settled = true;
          clearInterval(poll);
          resolve(true);
        }
      } else {
        jobState.failed = true;
        if (!settled) {
          settled = true;
          clearInterval(poll);
          resolve(false);
        }
      }
    });

    child.once('error', () => {
      jobState.failed = true;
      if (!settled) {
        settled = true;
        clearInterval(poll);
        resolve(false);
      }
    });
  });

  activeHlsJobs.set(jobKey, jobState);
  const ok = await jobState.readyPromise;
  return ok ? jobState : null;
}

export function getHlsJobDir(jobKey: string): string | null {
  const cleanKey = String(jobKey || '').replace(/[^a-f0-9]/gi, '');
  if (!cleanKey || cleanKey !== jobKey) return null;
  const dir = path.join(HLS_CACHE_ROOT, cleanKey);
  const resolvedBase = path.resolve(HLS_CACHE_ROOT);
  const resolvedDir = path.resolve(dir);
  if (!resolvedDir.startsWith(resolvedBase + path.sep)) return null;
  if (!fs.existsSync(resolvedDir)) return null;
  const tracked = activeHlsJobs.get(cleanKey);
  if (tracked) tracked.lastAccessAt = Date.now();
  return resolvedDir;
}

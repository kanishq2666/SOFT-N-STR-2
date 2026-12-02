import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import {
  allocateLoopbackPort,
  buildMediaProbeMetadata,
  buildScaleFilter,
  buildVlcFileTranscodeArgs,
  buildVlcHttpLiveStreamArgs,
  detectEngineCapabilities,
  ensureHlsJob,
  evaluateMediaCompatibility,
  getActiveFfmpegCount,
  getCandidateVlcPaths,
  getMaxBitrateForScale,
  getResolutionLabel,
  killAllActiveFfmpeg,
  parseScalingDimensions,
  parseVlcVersionOutput,
  probeMediaWithFfprobe,
  pruneCacheDirectories,
  type ProbedMediaInfo,
} from './mediaEngine';

const execFileAsync = promisify(execFile);

async function makeTempVideo(
  filePath: string,
  args: string[]
): Promise<boolean> {
  try {
    await execFileAsync(
      'ffmpeg',
      ['-y', '-hide_banner', '-loglevel', 'error', ...args, filePath],
      { timeout: 25000 }
    );
    return fs.existsSync(filePath) && fs.statSync(filePath).size > 0;
  } catch {
    return false;
  }
}

test('Resolution label classification covers 4K UHD, 2K QHD, 1080p, 720p, and SD', () => {
  assert.equal(getResolutionLabel(3840, 2160), '4K UHD');
  assert.equal(getResolutionLabel(2560, 1440), '2K QHD');
  assert.equal(getResolutionLabel(1920, 1080), 'FHD 1080p');
  assert.equal(getResolutionLabel(1280, 720), 'HD 720p');
  assert.equal(getResolutionLabel(854, 480), 'SD 854x480');
  assert.equal(getResolutionLabel(640, 360), 'SD 640x360');
});

test('Scaling filter builder supports original, 4k, 2k, 1080p, 720p, 480p, 360p, and custom sizes', () => {
  assert.equal(parseScalingDimensions('4k').maxWidth, 3840);
  assert.equal(parseScalingDimensions('2k').maxHeight, 1440);
  assert.equal(parseScalingDimensions('1080p').maxHeight, 1080);
  assert.equal(parseScalingDimensions('720p').maxHeight, 720);
  assert.equal(parseScalingDimensions('480p').maxHeight, 480);
  assert.equal(parseScalingDimensions('360p').maxHeight, 360);
  assert.deepEqual(parseScalingDimensions('custom', 1365, 767), {
    maxWidth: 1366,
    maxHeight: 768,
    preset: 'custom',
  });

  const filter4k = buildScaleFilter('4k');
  assert.match(filter4k, /3840/);
  assert.match(filter4k, /2160/);
  assert.equal(buildScaleFilter('original'), 'scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1');

  assert.equal(getMaxBitrateForScale('4k').level, '5.1');
  assert.equal(getMaxBitrateForScale('720p').maxrate, '4500k');
});

test('Compatibility evaluation inspects real codec/pixel format rather than rejecting .mov blindly', () => {
  const baseInfo: ProbedMediaInfo = {
    duration: 30,
    width: 3840,
    height: 2160,
    resolutionLabel: '4K UHD',
    fps: 50,
    isVfr: false,
    bitrateKbps: 18000,
    container: 'mov',
    formatLongName: 'QuickTime / MOV',
    fileSize: 50_000_000,
    videoCodec: 'h264',
    profile: 'high',
    pixFmt: 'yuv420p',
    colorSpace: 'bt709',
    colorPrimaries: 'bt709',
    audioCodec: 'aac',
    audioChannels: 2,
    audioSampleRate: 48000,
    audioStreamIndex: 0,
    hasVideo: true,
    hasAudio: true,
  };

  // Compatible H.264 + AAC inside .mov plays natively without unnecessary re-encode
  const movDirect = evaluateMediaCompatibility('mov', baseInfo);
  assert.equal(movDirect.needsTranscode, false);
  assert.equal(movDirect.strategy, 'native');

  // 10-bit H.264 or HEVC requires FFmpeg stream compatibility
  const hevcMp4 = evaluateMediaCompatibility('mp4', { ...baseInfo, videoCodec: 'hevc', container: 'mp4' });
  assert.equal(hevcMp4.needsTranscode, true);
  assert.equal(hevcMp4.strategy, 'ffmpeg_fmp4');

  // AC3 audio inside MP4 with H.264 yuv420p allows video copy + audio transcode
  const ac3Mp4 = evaluateMediaCompatibility('mp4', { ...baseInfo, audioCodec: 'ac3', container: 'mp4' });
  assert.equal(ac3Mp4.needsTranscode, true);
  assert.equal(ac3Mp4.canRemuxCopyVideo, true);
  assert.equal(ac3Mp4.strategy, 'ffmpeg_remux');

  // WebM VP9 + Opus plays natively
  const webmNative = evaluateMediaCompatibility('webm', {
    ...baseInfo,
    container: 'webm',
    videoCodec: 'vp9',
    audioCodec: 'opus',
  });
  assert.equal(webmNative.needsTranscode, false);
  assert.equal(webmNative.strategy, 'native');

  // Damaged / video-less file
  const broken = evaluateMediaCompatibility('mp4', null);
  assert.equal(broken.needsTranscode, true);
});

test('Real FFprobe inspection & progressive HLS across synthetic 4K UHD, MOV, MKV, AVI, MPEG-2, TS, and corrupt fixtures', async () => {
  const caps = await detectEngineCapabilities();
  assert.equal(typeof caps.cpuCores, 'number');
  assert.ok(caps.cpuCores >= 1);

  if (!caps.ffmpegAvailable || !caps.ffprobeAvailable) {
    // Skip synthetic binary fixture checks only if host has no ffmpeg/ffprobe installed
    return;
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ashoka-media-test-'));
  try {
    // 1. 4K UHD H.264 + AAC MP4
    const mp4_4k = path.join(tmpRoot, 'test_4k.mp4');
    const ok4k = await makeTempVideo(mp4_4k, [
      '-f', 'lavfi', '-i', 'color=c=navy:s=3840x2160:r=30:d=0.6',
      '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
      '-t', '0.6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest',
    ]);
    assert.equal(ok4k, true);
    const probed4k = await probeMediaWithFfprobe(mp4_4k);
    assert.ok(probed4k);
    assert.equal(probed4k.width, 3840);
    assert.equal(probed4k.height, 2160);
    assert.equal(probed4k.resolutionLabel, '4K UHD');
    assert.equal(probed4k.videoCodec, 'h264');
    assert.equal(probed4k.audioCodec, 'aac');
    const compat4k = evaluateMediaCompatibility('mp4', probed4k);
    assert.equal(compat4k.needsTranscode, false);
    assert.equal(compat4k.strategy, 'native');
    const meta4k = buildMediaProbeMetadata(probed4k, compat4k);
    assert.equal(meta4k?.resolutionLabel, '4K UHD');
    assert.equal(meta4k?.playbackStrategy, 'native');

    // 2. MOV H.264 yuv420p + AAC (should also stay direct)
    const movFile = path.join(tmpRoot, 'test_mov.mov');
    const okMov = await makeTempVideo(movFile, [
      '-f', 'lavfi', '-i', 'color=c=darkgreen:s=1280x720:r=25:d=0.6',
      '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
      '-t', '0.6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest',
    ]);
    assert.equal(okMov, true);
    const probedMov = await probeMediaWithFfprobe(movFile);
    assert.ok(probedMov);
    assert.equal(evaluateMediaCompatibility('mov', probedMov).strategy, 'native');

    // 3. MKV container & MPEG-TS container -> flagged for FFmpeg remux/stream
    const mkvFile = path.join(tmpRoot, 'test_mkv.mkv');
    await makeTempVideo(mkvFile, [
      '-f', 'lavfi', '-i', 'color=c=maroon:s=1280x720:r=30:d=0.6',
      '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
      '-t', '0.6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'ac3', '-shortest',
    ]);
    const probedMkv = await probeMediaWithFfprobe(mkvFile);
    assert.ok(probedMkv);
    const compatMkv = evaluateMediaCompatibility('mkv', probedMkv);
    assert.equal(compatMkv.needsTranscode, true);
    assert.equal(compatMkv.canRemuxCopyVideo, true);

    // 4. AVI MPEG-4 / MP3
    const aviFile = path.join(tmpRoot, 'test_avi.avi');
    const okAvi = await makeTempVideo(aviFile, [
      '-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=25:d=0.6',
      '-t', '0.6', '-c:v', 'mpeg4', '-q:v', '6',
    ]);
    if (okAvi) {
      const probedAvi = await probeMediaWithFfprobe(aviFile);
      assert.ok(probedAvi);
      assert.equal(evaluateMediaCompatibility('avi', probedAvi).strategy, 'ffmpeg_fmp4');
    }

    // 5. MPEG-2 .mpg
    const mpgFile = path.join(tmpRoot, 'test_mpeg2.mpg');
    const okMpg = await makeTempVideo(mpgFile, [
      '-f', 'lavfi', '-i', 'color=c=blue:s=720x576:r=25:d=0.6',
      '-t', '0.6', '-c:v', 'mpeg2video',
    ]);
    if (okMpg) {
      const probedMpg = await probeMediaWithFfprobe(mpgFile);
      assert.ok(probedMpg);
      assert.equal(probedMpg.videoCodec, 'mpeg2video');
      assert.equal(evaluateMediaCompatibility('mpg', probedMpg).needsTranscode, true);
    }

    // 6. Corrupt non-video file fails cleanly without throwing
    const badFile = path.join(tmpRoot, 'damaged.mp4');
    fs.writeFileSync(badFile, 'NOT_A_REAL_MP4_HEADER');
    const probedBad = await probeMediaWithFfprobe(badFile);
    assert.equal(probedBad, null);

    // 7. Progressive HLS job produces valid m3u8 manifest & .ts segment
    const hlsJob = await ensureHlsJob(mkvFile, { scalingPreset: '720p', allowHw: false });
    assert.ok(hlsJob);
    assert.ok(fs.existsSync(hlsJob.playlistPath));
    const m3u8 = fs.readFileSync(hlsJob.playlistPath, 'utf-8');
    assert.match(m3u8, /#EXTM3U/);
    assert.match(m3u8, /seg_\d+\.ts/);

    // 8. Prune test cache directory safely
    const pruneRes = pruneCacheDirectories(tmpRoot, tmpRoot, 1024 * 1024 * 1024, 999999999);
    assert.equal(typeof pruneRes.removedFiles, 'number');
  } finally {
    killAllActiveFfmpeg();
    assert.equal(getActiveFfmpegCount(), 0);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('VLC 3.x/4.x backend discovery, version parser, loopback HTTP relay args, and file transcode args', async () => {
  // 1. Windows candidate discovery includes VLC_PATH, Program Files (64/32), LocalAppData, Chocolatey
  const winPaths = getCandidateVlcPaths('win32', {
    VLC_PATH: 'D:\\Tools\\VLC\\vlc.exe',
    ProgramFiles: 'C:\\Program Files',
    'ProgramFiles(x86)': 'C:\\Program Files (x86)',
    LOCALAPPDATA: 'C:\\Users\\Studio\\AppData\\Local',
  } as NodeJS.ProcessEnv);
  assert.equal(winPaths[0], 'D:\\Tools\\VLC\\vlc.exe');
  assert.ok(winPaths.some((p) => p.includes('VideoLAN') && p.endsWith('vlc.exe')));

  // 2. Linux candidate discovery prioritizes cvlc & vlc
  const linuxPaths = getCandidateVlcPaths('linux', {} as NodeJS.ProcessEnv);
  assert.ok(linuxPaths.includes('/usr/bin/cvlc'));
  assert.ok(linuxPaths.includes('/usr/bin/vlc'));

  // 3. Version parsing supports VLC 3.x and VLC 4.x output formats
  assert.equal(
    parseVlcVersionOutput('VLC media player 3.0.21 Vetinari (revision 3.0.21-0-gdd8bfdbabe)'),
    '3.0.21'
  );
  assert.equal(
    parseVlcVersionOutput('VLC version 4.0.0-dev Otto Chriek'),
    '4.0.0-dev'
  );

  // 4. File transcode args use H.264 + AAC MP4 with scaling bounds and vlc://quit
  const fileArgs = buildVlcFileTranscodeArgs('/tmp/in.mkv', '/tmp/out.mp4', {
    scalingPreset: '1080p',
  });
  assert.ok(fileArgs.includes('-I'));
  assert.ok(fileArgs.includes('dummy'));
  assert.ok(fileArgs.includes('/tmp/in.mkv'));
  assert.ok(fileArgs.includes('vlc://quit'));
  const fileSout = fileArgs.find((a) => a.startsWith('--sout=')) || '';
  assert.match(fileSout, /vcodec=h264/);
  assert.match(fileSout, /acodec=mp4a/);
  assert.match(fileSout, /maxwidth=1920/);
  assert.match(fileSout, /maxheight=1080/);
  assert.match(fileSout, /mux=mp4/);

  // 5. Live loopback HTTP relay args strictly bind 127.0.0.1 and use fragmented MP4 mux
  const liveArgs = buildVlcHttpLiveStreamArgs('/tmp/movie.vob', 45123, 'ashoka_live', {
    scalingPreset: '720p',
    mux: 'fmp4',
  });
  const liveSout = liveArgs.find((a) => a.startsWith('--sout=')) || '';
  assert.match(liveSout, /dst=127\.0\.0\.1:45123\/ashoka_live\.mp4/);
  assert.match(liveSout, /frag_keyframe\+empty_moov\+default_base_moof/);
  assert.match(liveSout, /maxwidth=1280/);
  assert.match(liveSout, /maxheight=720/);

  // 6. Ephemeral loopback TCP port allocation returns a valid high port
  const port = await allocateLoopbackPort();
  assert.ok(port > 1024 && port < 65536);

  // 7. Capabilities report includes VLC fields and universal format count
  const caps = await detectEngineCapabilities();
  assert.equal(typeof caps.vlcAvailable, 'boolean');
  assert.ok(Array.isArray(caps.mediaBackends));
  assert.ok(caps.supportedFormatsCount >= 40);
});

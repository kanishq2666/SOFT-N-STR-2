import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  generateAshokaIcoBuffer,
  buildStandaloneUninstallerExe,
  generateUninstallBat,
  buildSelfExtractingOfflineOnlineSetupExe,
} from './windowsExeBuilder.ts';

function assertValidPe32GuiExe(buf: Buffer, label: string) {
  assert.ok(buf.length > 1024, `${label} must be > 1KB`);
  assert.equal(buf.toString('ascii', 0, 2), 'MZ', `${label} must start with MZ DOS stub`);
  const peOffset = buf.readUInt32LE(0x3c);
  assert.ok(peOffset > 0 && peOffset + 24 < buf.length, `${label} valid e_lfanew`);
  assert.equal(buf.toString('ascii', peOffset, peOffset + 4), 'PE\0\0', `${label} must contain PE\\0\\0`);
  // IMAGE_SUBSYSTEM_WINDOWS_GUI = 2 at OptionalHeader + 68
  const optionalHeaderOffset = peOffset + 24;
  const subsystem = buf.readUInt16LE(optionalHeaderOffset + 68);
  assert.equal(subsystem, 2, `${label} subsystem should be Windows GUI (2)`);
  const dllCharacteristics = buf.readUInt16LE(optionalHeaderOffset + 70);
  assert.equal(dllCharacteristics & 0x8100, 0x8100, `${label} must set NX_COMPAT | TERMINAL_SERVER_AWARE`);
  const peChecksum = buf.readUInt32LE(optionalHeaderOffset + 64);
  assert.ok(peChecksum !== 0, `${label} must compute non-zero PE32 CheckSum`);
  // Check .rsrc section header exists (contains RT_ICON, RT_GROUP_ICON, RT_VERSION, RT_MANIFEST)
  const asciiHeader = buf.toString('ascii', peOffset, Math.min(buf.length, peOffset + 512));
  assert.ok(asciiHeader.includes('.rsrc'), `${label} must include .rsrc section`);
  // Verify Unicode GetModuleFileNameW / SetEnvironmentVariableW imports in .rdata
  const importsAscii = buf.toString('ascii', 0x600, Math.min(buf.length, 0x1000));
  assert.ok(importsAscii.includes('GetModuleFileNameW'), `${label} must import GetModuleFileNameW`);
  assert.ok(importsAscii.includes('SetEnvironmentVariableW'), `${label} must import SetEnvironmentVariableW`);
  // Verify embedded RT_MANIFEST (asInvoker) and RT_VERSION in .rsrc
  const rsrcText = buf.toString('utf8', 0x1000, Math.min(buf.length, 0x6000));
  assert.ok(
    rsrcText.includes('<requestedExecutionLevel level="asInvoker" uiAccess="false"/>'),
    `${label} must embed asInvoker Win32 RT_MANIFEST to avoid UAC Installer Detection prompts`
  );
  const rsrcUtf16 = buf.toString('utf16le', 0x1000, Math.min(buf.length, 0x6000));
  assert.ok(rsrcUtf16.includes('VS_VERSION_INFO'), `${label} must embed VS_VERSION_INFO`);
  assert.ok(rsrcUtf16.includes('Ashoka Media Tech'), `${label} must embed CompanyName in RT_VERSION`);
}

describe('windowsExeBuilder installer, icon & uninstaller', () => {
  it('generates a valid 5-resolution Windows .ico buffer', () => {
    const ico = generateAshokaIcoBuffer();
    assert.equal(ico.readUInt16LE(0), 0); // Reserved = 0
    assert.equal(ico.readUInt16LE(2), 1); // Type = 1 (ICO)
    assert.equal(ico.readUInt16LE(4), 5); // 5 resolutions: 256, 64, 48, 32, 16
    assert.ok(ico.length > 50_000, 'ICO buffer should contain 32-bit DIB frames');
  });

  it('builds a valid standalone PE32 GUI Uninstall.exe with embedded icon, manifest & version', () => {
    const uninst = buildStandaloneUninstallerExe();
    assertValidPe32GuiExe(uninst, 'Uninstall.exe');
    const text = uninst.toString('latin1');
    assert.ok(text.includes('uninstall_gui.ps1'), 'Uninstall.exe launches uninstall_gui.ps1');
    assert.ok(text.includes('powershell.exe -STA'), 'Uninstall.exe launches PowerShell in STA mode');
  });

  it('generateUninstallBat cleans both Ashoka Playout and legacy shortcuts & registry', () => {
    const bat = generateUninstallBat();
    assert.ok(bat.includes('Ashoka Playout.lnk'));
    assert.ok(bat.includes('Ashoka Cable TV Playout.lnk'));
    assert.ok(bat.includes('Ashoka MSO Playlist.lnk'));
    assert.ok(bat.includes('Uninstall\\AshokaPlayout'));
    assert.ok(bat.includes('Uninstall\\Ashoka_MSO_Playlist'));
    assert.ok(bat.includes('Uninstall\\Ashoka_Cable_TV_Playout'));
  });

  it('builds self-extracting ashokacabletvplayout.settop.exe with RT_MANIFEST, streaming PS1 & ZIP payload', () => {
    const rootDir = process.cwd();
    const distIndex = path.join(rootDir, 'dist', 'index.html');
    if (!fs.existsSync(distIndex)) {
      return; // Skip payload test only if dist has not been built yet
    }
    const exe = buildSelfExtractingOfflineOnlineSetupExe(rootDir);
    assertValidPe32GuiExe(exe, 'ashokacabletvplayout.settop.exe');

    const cmdArea = exe.toString('ascii', 0x600, 0x1000);
    assert.ok(cmdArea.includes('powershell.exe -STA'), 'Setup bootstrapper must run in STA mode');
    assert.ok(!cmdArea.includes('iex '), 'Setup bootstrapper must not use iex (Invoke-Expression)');
    assert.ok(cmdArea.includes('Unblock-File'), 'Setup bootstrapper must unblock MOTW');

    const latin1 = exe.toString('latin1');
    assert.ok(latin1.includes('<<<ASHOKA_PS1_START>>>'), 'must embed PS1 installer script');
    assert.ok(latin1.includes('Ashoka Playout Setup'), 'setup wizard title updated');
    assert.ok(latin1.includes('Ashoka Media Tech'), 'publisher updated to Ashoka Media Tech');
    assert.ok(latin1.includes('ExtractAssociatedIcon($env:ASHOKA_EXE)'), 'setup form assigns Ashoka EXE icon');
    assert.ok(latin1.includes('if (-not (Test-AshokaAdmin)) { return }'), 'setup must skip UAC-prompting WebView2 bootstrapper when non-admin');

    const startTag = '<<<ASHOKA_RAW_ZIP_START>>>';
    const endTag = '<<<ASHOKA_RAW_ZIP_END>>>';
    const startIdx = latin1.indexOf(startTag);
    const endIdx = latin1.lastIndexOf(endTag);
    assert.ok(startIdx > 0 && endIdx > startIdx, 'must contain raw ZIP markers');

    const zipSlice = exe.subarray(startIdx + startTag.length, endIdx);
    // ZIP local file header starts with PK\x03\x04 and ends with EOCD PK\x05\x06
    assert.equal(zipSlice.toString('ascii', 0, 2), 'PK');
    assert.ok(zipSlice.includes(Buffer.from('app/index.html', 'utf8')), 'ZIP bundles app/index.html');
    assert.ok(zipSlice.includes(Buffer.from('app/AshokaHost.exe.manifest', 'utf8')), 'ZIP bundles AshokaHost.exe.manifest');
    assert.ok(zipSlice.includes(Buffer.from('app/assets/ashoka-icon.ico', 'utf8')), 'ZIP bundles ashoka-icon.ico');
    assert.ok(zipSlice.includes(Buffer.from('Uninstall.exe', 'utf8')), 'ZIP bundles Uninstall.exe');
    assert.ok(zipSlice.includes(Buffer.from('uninstall.bat', 'utf8')), 'ZIP bundles uninstall.bat');
  });

  it('embeds persistent media_registry.json and native STA file/folder pickers in offline_backend.ps1', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src', 'server', 'windowsExeBuilder.ts'), 'utf8');
    assert.ok(src.includes('"/api/native/capabilities"'), 'must expose /api/native/capabilities');
    assert.ok(src.includes('"/api/native/pick-files"'), 'must expose /api/native/pick-files');
    assert.ok(src.includes('"/api/native/pick-folder"'), 'must expose /api/native/pick-folder');
    assert.ok(src.includes('"/api/media/register-local"'), 'must expose /api/media/register-local');
    assert.ok(src.includes('"/api/media/local-file"'), 'must expose /api/media/local-file');
    assert.ok(src.includes('"media_registry.json"'), 'must persist native paths in media_registry.json');
    assert.ok(src.includes('AshokaBackendServer_v16.dll'), 'must bump backend DLL version to v16 and clean older DLLs');
    assert.ok(src.includes('"/api/display/camera-frame"'), 'C# backend must expose /api/display/camera-frame relay');
    assert.ok(src.includes('HandleCameraFrame'), 'C# backend must implement HandleCameraFrame');
    assert.ok(src.includes('"/api/news-card-cg/templates"'), 'C# backend must expose /api/news-card-cg/templates CRUD');
    assert.ok(src.includes('HandleNewsCardCgTemplates'), 'C# backend must implement HandleNewsCardCgTemplates');
    assert.ok(src.includes('-PrecompileOnly'), 'installer must precompile backend DLL during setup for instant i3-i7 launch');
    assert.ok(src.includes('KillTrackedOutputChildren(false)'), 'opening 2nd Display must not kill active live RTMP/VLC streams');
    assert.ok(src.includes('KillTrackedOutputChildren(true)'), 'exiting app must cleanly terminate all child windows and media processes');
    assert.ok(src.includes('_activeMediaProcs'), 'C# backend must track and cap active streaming media child processes');
    assert.ok(src.includes('KillAllActiveMediaProcs'), 'C# backend must cleanly terminate active media processes on exit');
    assert.ok(src.includes('StartMaintenanceSweeper'), 'C# backend must run 24/7 periodic maintenance sweeper');
    assert.ok(src.includes('RunPeriodicMaintenanceSweep'), 'C# backend must prune stale HLS caches, RTC signals, and idle RTMP sessions');
    assert.ok(src.includes('hReq.KeepAlive = false;'), 'HandleM3u8Proxy must disable KeepAlive to prevent 24/7 socket pool exhaustion');
    assert.ok(src.includes('"/api/media/capabilities"'), 'C# backend must expose /api/media/capabilities');
    assert.ok(src.includes('"/api/media/probe"'), 'C# backend must expose /api/media/probe');
    assert.ok(src.includes('"/api/media/hls-manifest"'), 'C# backend must expose /api/media/hls-manifest');
    assert.ok(src.includes('"/api/media/hls/"'), 'C# backend must expose /api/media/hls/ segments');
    assert.ok(src.includes('TryReadVlcRegistryInstallDir'), 'C# backend must discover installed VLC via Windows Registry');
    assert.ok(src.includes('GetVlcVersion'), 'C# backend must report installed VLC version');
    assert.ok(src.includes('TryStreamViaVlcHttpRelay'), 'C# backend must stream live via VLC 127.0.0.1 loopback HTTP relay');
    assert.ok(src.includes('TryTranscodeFileWithVlc'), 'C# backend must support VLC file transcode fallback');
    assert.ok(src.includes('dst=127.0.0.1:'), 'VLC HTTP relay must strictly bind loopback 127.0.0.1');
    assert.ok(!src.includes('pVCodec == "hevc"'), 'C# backend must transcode HEVC to universal H.264 instead of black-screen copy');
    assert.ok(src.includes('"/api/rtc/signal"'), 'C# backend must expose /api/rtc/signal for cross-process WebRTC signaling');
    assert.ok(src.includes('"/api/display/status"'), 'C# backend must expose /api/display/status for cross-process Display 2 status');
    assert.ok(src.includes('req.QueryString["sinceSeq"]'), 'HandleLiveSync must support lightweight sinceSeq unchanged fast-path');
    assert.ok(src.includes('ProcessPriorityClass.BelowNormal'), 'background FFmpeg pre-encoder must run at BelowNormal priority so Studio never hangs');
    assert.ok(src.includes('-threads 2'), 'background FFmpeg pre-encoder must cap thread count to prevent CPU starvation');
    assert.ok(src.includes('AppendYouTubePlaylistItems'), 'C# backend must expand YouTube playlists and support native fallback');
    assert.ok(src.includes('ytObj.ContainsKey("inputText")'), 'C# HandleYouTubeResolve must read inputText field sent by frontend');
    assert.ok(src.includes('ThreadPool.SetMinThreads(64, 64)'), 'must raise .NET ThreadPool minimum threads for simultaneous dual-display HD streaming');
    assert.ok(src.includes('res.StatusCode = 415'), 'must return HTTP 415 when fallback transcode fails so unsupported formats skip immediately');
    assert.ok(src.includes('EnqueueBroadcastPreEncode'), 'must run background hardware broadcast pre-encoder for smooth 2nd Display playback');
    assert.ok(src.includes('33554432'), 'SendFileWithRange must use 32 MB chunks for smooth 4K playback');
    assert.ok(src.includes('FileOptions.SequentialScan'), 'SendFileWithRange must open files with SequentialScan');
    assert.ok(src.includes('DetectPreferredHwH264Encoder'), 'must auto-detect GPU NVENC/QSV/AMF encoders');
    assert.ok(src.includes('FindVlcTool'), 'must support VLC CLI fallback and explicit VLC mode');
    assert.ok(src.includes('obs-studio'), 'must discover media tools installed alongside OBS Studio / VLC');
    assert.ok(src.includes('LastWriteTimeUtc'), 'must auto-recompile AshokaPlayout.exe when AshokaHost.cs is newer');
    assert.ok(src.includes('ApartmentState.STA'), 'WinForms dialogs must run on STA thread');
    assert.ok(src.includes('_vlc.mp4'), 'HandleMediaByName must match transcoded _vlc.mp4 files');

    const hostCs = fs.readFileSync(path.join(process.cwd(), 'src', 'server', 'webview2', 'AshokaHost.cs'), 'utf8');
    assert.ok(hostCs.includes('IsProcessElevated'), 'AshokaHost.cs must guard WebView2 bootstrapper with IsProcessElevated');
    assert.ok(hostCs.includes('IsWindowVisible'), 'AshokaHost.cs must verify window visibility before reusing an existing Studio process');
    assert.ok(hostCs.includes('ASHOKA_UI_PAINTED'), 'AshokaHost.cs must verify first frame paint and auto-recover from GPU black screens');
    assert.ok(hostCs.includes('--safe-gpu'), 'AshokaHost.cs must support automatic safe-GPU fallback across all i3-i7 drivers');
    assert.ok(hostCs.includes('--disable-gpu-compositing'), 'AshokaHost.cs safe-GPU mode must disable broken GPU compositing');
    assert.ok(!hostCs.includes('--enable-hardware-overlays='), 'AshokaHost.cs must not force experimental hardware overlays that black-screen Intel/hybrid GPUs');
    assert.ok(!hostCs.includes('--ignore-gpu-blocklist'), 'AshokaHost.cs must respect Windows GPU driver blocklist to prevent black screens');
    assert.ok(hostCs.includes('SetThreadExecutionState'), 'AshokaHost.cs must prevent Windows sleep/display blanking during 24/7 broadcast');
    assert.ok(hostCs.includes('PreventWindowsSleep'), 'AshokaHost.cs must periodically refresh anti-sleep execution state');
    assert.ok(hostCs.includes('core.ProcessFailed'), 'AshokaHost.cs must auto-reload on Chromium renderer/GPU crash or hang');
    assert.ok(hostCs.includes('CalculateNativeWinOcclusion'), 'AshokaHost.cs must disable native window occlusion throttling');
    assert.ok(hostCs.includes('backendWatchdogTimer'), 'AshokaHost.cs must keep local broadcast backend alive until explicit user close');
    assert.ok(hostCs.includes('SetUnhandledExceptionMode'), 'AshokaHost.cs must guard WinForms UI thread against fatal unhandled exceptions');
    assert.ok(hostCs.includes('__ASHOKA_NATIVE_HOST_IPC__'), 'AshokaHost.cs must inject __ASHOKA_NATIVE_HOST_IPC__');
    assert.ok(hostCs.includes('ASHOKA_OPEN_DISPLAY'), 'AshokaHost.cs must handle ASHOKA_OPEN_DISPLAY IPC');
    assert.ok(hostCs.includes('webview_data_display_'), 'AshokaHost.cs must isolate 2nd Display WebView2 UserDataFolder from Studio');
    assert.ok(hostCs.includes('NonActivatingOutputForm'), 'AshokaHost.cs must prevent 2nd Display window from stealing Studio focus');
    assert.ok(hostCs.includes('ASHOKA_NATIVE_PICK_FILES'), 'AshokaHost.cs must handle foreground file picker IPC');
    assert.ok(hostCs.includes('ASHOKA_NATIVE_PICK_FOLDER'), 'AshokaHost.cs must handle foreground folder picker IPC');
    assert.ok(hostCs.includes('LaunchOutputChildDirect'), 'AshokaHost.cs must launch 2nd Display directly from foreground');
    assert.ok(hostCs.includes('PlatformHEVCDecoderSupport'), 'AshokaHost.cs must enable hardware HEVC/4K decode');
    assert.ok(hostCs.includes('--enable-accelerated-video-decode'), 'AshokaHost.cs must enable accelerated video decode');
    assert.ok(hostCs.includes('*.hevc;*.h265'), 'AshokaHost.cs file dialog must include extended VLC video formats');
  });
});


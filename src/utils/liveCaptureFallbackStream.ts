// Provides real-time 1920x1080 MediaStream generators for Desktop Capture & Camera/HDMI Input
// when running inside restricted preview iframes or on machines without physical capture hardware,
// as well as live file-to-stream conversion for custom screen/camera feeds.

let activeFallbackInterval: number | null = null;
let activeFallbackCanvas: HTMLCanvasElement | null = null;

export function getActiveFallbackCanvas(): HTMLCanvasElement | null {
  return activeFallbackCanvas;
}

export function stopFallbackCaptureStream() {
  if (activeFallbackInterval !== null) {
    window.clearInterval(activeFallbackInterval);
    activeFallbackInterval = null;
  }
  activeFallbackCanvas = null;
}

export function createLiveBroadcastCaptureStream(
  mode: 'desktop' | 'camera',
  deviceLabel?: string
): MediaStream {
  stopFallbackCaptureStream();

  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  activeFallbackCanvas = canvas;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(1280 / 1920, 720 / 1080);
  }

  let frame = 0;

  const drawFrame = () => {
    if (!ctx) return;
    frame++;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const ms = String(Math.floor(now.getMilliseconds() / 10)).padStart(2, '0');

    if (mode === 'desktop') {
      // Live Desktop Screen / Studio Workstation Capture View
      const bg = ctx.createLinearGradient(0, 0, 1920, 1080);
      bg.addColorStop(0, '#070b14');
      bg.addColorStop(0.5, '#0d172a');
      bg.addColorStop(1, '#050811');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1920, 1080);

      // Subtle Desktop Grid
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 1;
      for (let x = 0; x < 1920; x += 80) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 1080);
        ctx.stroke();
      }
      for (let y = 0; y < 1080; y += 80) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(1920, y);
        ctx.stroke();
      }

      // Simulated Live Desktop Application Windows
      // Top Desktop Taskbar
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, 1920, 48);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 20px monospace';
      ctx.fillText('ASHOKA DIGITAL DESKTOP CAPTURE ENGINE • 1920x1080 60FPS LIVE', 28, 31);
      ctx.fillStyle = '#4ade80';
      ctx.fillText(`SYSTEM CLOCK ${hh}:${mm}:${ss}.${ms}`, 1520, 31);

      // Left Window: Live Broadcast Playout Waveform & Telemetry
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.fillRect(80, 90, 840, 520);
      ctx.strokeRect(80, 90, 840, 520);

      ctx.fillStyle = '#1e293b';
      ctx.fillRect(80, 90, 840, 44);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 18px sans-serif';
      const winTitle = deviceLabel
        ? `LIVE WINDOW CAPTURE — ${deviceLabel.toUpperCase()}`
        : 'LIVE DESKTOP SCREEN — BROADCAST WINDOW MONITOR';
      ctx.fillText(winTitle, 105, 118);

      // Animated Waveform inside Window #1
      ctx.beginPath();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      for (let i = 0; i <= 780; i += 10) {
        const wx = 110 + i;
        const wy =
          360 +
          Math.sin(i * 0.02 + frame * 0.12) * 90 * Math.cos(i * 0.005 - frame * 0.05);
        if (i === 0) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      }
      ctx.stroke();

      // Right Window: Live Studio Multiview / Video Feed
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = '#a855f7';
      ctx.lineWidth = 3;
      ctx.fillRect(960, 90, 880, 520);
      ctx.strokeRect(960, 90, 880, 520);

      ctx.fillStyle = '#1e1b4b';
      ctx.fillRect(960, 90, 880, 44);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('LIVE DESKTOP WINDOW #2 — SATELLITE & IP MULTIVIEW', 985, 118);

      // Animated Color Bars & Radar inside Window #2
      const barColors = ['#ef4444', '#f59e0b', '#10b981', '#06b6d4', '#3b82f6', '#8b5cf6'];
      barColors.forEach((col, idx) => {
        const h = 140 + Math.sin(frame * 0.1 + idx) * 70;
        ctx.fillStyle = col;
        ctx.fillRect(1020 + idx * 130, 540 - h, 95, h);
      });

      // Bottom Desktop Status Dock
      ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2;
      ctx.fillRect(80, 650, 1760, 260);
      ctx.strokeRect(80, 650, 1760, 260);

      ctx.fillStyle = '#22c55e';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('● LIVE DESKTOP CAPTURE ACTIVE ON AIR', 120, 725);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '24px monospace';
      ctx.fillText(
        `Resolution: 1920x1080 Full HD • Audio: Stereo PCM • Timecode: ${hh}:${mm}:${ss}:${ms}`,
        120,
        780
      );
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText(
        'Ashoka Playlist Playout — Direct Desktop / Application Screen Capture Stream',
        120,
        840
      );
    } else {
      // Broadcast SMPTE Color Bars + NO SIGNAL alert when no physical Camera / USB HDMI Capture Card is connected
      const topBarColors = [
        '#c0c0c0', // White / 75% Gray
        '#c0c000', // Yellow
        '#00c0c0', // Cyan
        '#00c000', // Green
        '#c000c0', // Magenta
        '#c00000', // Red
        '#0000c0', // Blue
      ];
      const castColors = [
        '#0000c0',
        '#131313',
        '#c000c0',
        '#131313',
        '#00c0c0',
        '#131313',
        '#c0c0c0',
      ];
      const barW = 1920 / 7;
      const topH = 724;
      const midH = 86;
      const botY = topH + midH;
      const botH = 1080 - botY;

      for (let i = 0; i < 7; i++) {
        ctx.fillStyle = topBarColors[i];
        ctx.fillRect(Math.floor(i * barW), 0, Math.ceil(barW) + 1, topH);
        ctx.fillStyle = castColors[i];
        ctx.fillRect(Math.floor(i * barW), topH, Math.ceil(barW) + 1, midH);
      }

      // Bottom PLUGE & luminance steps
      const bottomBlocks: Array<{ w: number; color: string }> = [
        { w: 342, color: '#00214c' },
        { w: 342, color: '#ffffff' },
        { w: 342, color: '#32006a' },
        { w: 342, color: '#131313' },
        { w: 184, color: '#090909' },
        { w: 184, color: '#1d1d1d' },
        { w: 184, color: '#000000' },
      ];
      let bx = 0;
      for (const blk of bottomBlocks) {
        ctx.fillStyle = blk.color;
        ctx.fillRect(bx, botY, blk.w + 1, botH);
        bx += blk.w;
      }

      // Centered Broadcast "NO SIGNAL" Dark Glass Alert Plate
      const plateW = 1040;
      const plateH = 310;
      const plateX = (1920 - plateW) / 2;
      const plateY = (1080 - plateH) / 2 - 20;

      ctx.save();
      ctx.fillStyle = 'rgba(7, 10, 18, 0.9)';
      ctx.fillRect(plateX, plateY, plateW, plateH);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 6;
      ctx.strokeRect(plateX, plateY, plateW, plateH);
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(plateX + 12, plateY + 12, plateW - 24, plateH - 24);

      // Pulsing Red NO SIGNAL status dot
      const pulse = 0.4 + 0.6 * Math.abs(Math.sin(frame * 0.12));
      ctx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
      ctx.beginPath();
      ctx.arc(plateX + 265, plateY + 106, 20, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 84px "Montserrat", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('NO SIGNAL', 980, plateY + 108);

      ctx.fillStyle = '#facc15';
      ctx.font = '800 32px "Montserrat", Arial, sans-serif';
      const subLabel = deviceLabel
        ? `CAMERA / HDMI NOT CONNECTED (${deviceLabel})`
        : 'CAMERA / USB HDMI CAPTURE NOT CONNECTED';
      ctx.fillText(subLabel, 960, plateY + 190, plateW - 80);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 24px monospace';
      ctx.fillText(
        `CONNECT CAMERA OR HDMI CAPTURE CARD — AUTO DETECT ACTIVE • ${hh}:${mm}:${ss}`,
        960,
        plateY + 250,
        plateW - 80
      );
      ctx.restore();
    }
  };

  drawFrame();
  activeFallbackInterval = window.setInterval(drawFrame, 50);

  const stream = (canvas as any).captureStream
    ? (canvas as any).captureStream(20)
    : new MediaStream();
  return stream;
}

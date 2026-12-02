import React, { useState } from 'react';
import {
  Clock,
  Save,
  Palette,
  Type,
  Sparkles,
  Eye,
  EyeOff,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';
import {
  TVChannel,
  BackInTimerConfig,
  BackInTimerStyle,
} from '../types/playout';
import { DEFAULT_BACK_IN_TIMER_CONFIG } from './BackInTimerEditorModal';
import { mergeFontLists, useSystemFonts } from '../utils/systemFonts';

interface BackInTimerStudioPanelProps {
  channel: TVChannel;
  onUpdateBackInTimer: (partial: Partial<BackInTimerConfig>) => void;
  onSaveChannel?: () => void;
}

const FONT_OPTIONS = [
  { label: 'Impact (TV Broadcast)', value: 'Impact, Arial Black, sans-serif' },
  { label: 'Arial Black (Heavy)', value: '"Arial Black", Gadget, sans-serif' },
  { label: 'System UI / Inter', value: 'system-ui, -apple-system, sans-serif' },
  { label: 'Monospace Digital', value: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
  { label: 'Oswald Condensed', value: '"Oswald", "Arial Narrow", sans-serif' },
  { label: 'Trebuchet MS', value: '"Trebuchet MS", sans-serif' },
];

export const BackInTimerStudioPanel: React.FC<BackInTimerStudioPanelProps> = ({
  channel,
  onUpdateBackInTimer,
  onSaveChannel,
}) => {
  const cfg: BackInTimerConfig = {
    ...DEFAULT_BACK_IN_TIMER_CONFIG,
    ...((channel.graphics as any)?.backInTimer || channel.backInTimer || {}),
  };

  const [savedToast, setSavedToast] = useState(false);
  const { fonts: systemFonts, refreshLocalFonts, isRefreshing } = useSystemFonts();

  const handleApplyStyle = (style: BackInTimerStyle) => {
    if (style === 'split_badge') {
      onUpdateBackInTimer({
        enabled: true,
        style: 'split_badge',
        labelBgColor: '#cc0000',
        labelTextColor: '#ffffff',
        timerBgColor: '#ffffff',
        timerTextColor: '#000000',
        borderColor: '#ffffff',
      });
    } else if (style === 'glass_pill') {
      onUpdateBackInTimer({
        enabled: true,
        style: 'glass_pill',
        labelTextColor: '#ffffff',
        timerTextColor: '#38bdf8',
        borderColor: '#38bdf8',
      });
    } else {
      onUpdateBackInTimer({
        enabled: true,
        style: 'news_box',
        labelBgColor: '#1e1b4b',
        labelTextColor: '#ffffff',
        timerTextColor: '#fbbf24',
        borderColor: '#a855f7',
      });
    }
  };

  return (
    <div className="bg-zinc-950 p-3 rounded-lg border border-zinc-800 shadow-lg space-y-3 text-xs font-mono">
      {/* Header + Save CG */}
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Clock className="w-4 h-4 text-rose-400 shrink-0" />
          <h3 className="text-xs font-black text-white uppercase truncate">
            BACK IN SEC CG STUDIO
          </h3>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onUpdateBackInTimer({ enabled: cfg.enabled === false ? true : false })}
            className={`px-2 py-1 rounded text-[10px] font-black flex items-center gap-1 transition cursor-pointer ${
              cfg.enabled !== false
                ? 'bg-emerald-600 text-white'
                : 'bg-zinc-900 text-zinc-400 border border-zinc-700'
            }`}
          >
            {cfg.enabled !== false ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
            <span>{cfg.enabled !== false ? 'ON AIR' : 'OFF'}</span>
          </button>
          {onSaveChannel && (
            <button
              type="button"
              onClick={() => {
                onSaveChannel();
                setSavedToast(true);
                setTimeout(() => setSavedToast(false), 2000);
              }}
              className={`px-2.5 py-1 rounded text-[10px] font-black flex items-center gap-1 transition cursor-pointer ${
                savedToast ? 'bg-emerald-500 text-black' : 'bg-red-600 hover:bg-red-500 text-white'
              }`}
            >
              <Save className="w-3 h-3" />
              <span>{savedToast ? 'SAVED!' : 'Save CG'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick Visibility Mode Bar (Always Live / During Ads / During Programs) */}
      <div className="bg-rose-950/30 border border-rose-500/40 rounded p-2 space-y-1.5">
        <div className="flex items-center justify-between text-[10px]">
          <span className="font-black text-rose-200 uppercase">Show On Live Output &amp; 2nd Display</span>
          <span className="text-[9px] text-amber-300 font-bold">
            {cfg.enabled === false
              ? 'HIDDEN'
              : cfg.showAlways
                ? 'ALWAYS ON'
                : cfg.showDuringAds !== false
                  ? 'ADS ONLY'
                  : 'CUSTOM'}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1 text-[9px]">
          <button
            type="button"
            onClick={() =>
              onUpdateBackInTimer({
                enabled: true,
                showAlways: !cfg.showAlways,
              })
            }
            className={`py-1 px-1.5 rounded border font-black cursor-pointer transition ${
              cfg.showAlways
                ? 'bg-emerald-600 text-white border-emerald-400'
                : 'bg-zinc-900 text-zinc-300 border-zinc-700 hover:text-white'
            }`}
          >
            {cfg.showAlways ? '✓ Always Live' : 'Always Live'}
          </button>
          <button
            type="button"
            onClick={() =>
              onUpdateBackInTimer({
                enabled: true,
                showDuringAds: cfg.showDuringAds === false,
              })
            }
            className={`py-1 px-1.5 rounded border font-black cursor-pointer transition ${
              cfg.showDuringAds !== false
                ? 'bg-rose-600 text-white border-rose-400'
                : 'bg-zinc-900 text-zinc-300 border-zinc-700 hover:text-white'
            }`}
          >
            {cfg.showDuringAds !== false ? '✓ During Ads' : 'During Ads'}
          </button>
          <button
            type="button"
            onClick={() =>
              onUpdateBackInTimer({
                enabled: true,
                showDuringPrograms: !cfg.showDuringPrograms,
              })
            }
            className={`py-1 px-1.5 rounded border font-black cursor-pointer transition ${
              cfg.showDuringPrograms
                ? 'bg-sky-600 text-white border-sky-400'
                : 'bg-zinc-900 text-zinc-300 border-zinc-700 hover:text-white'
            }`}
          >
            {cfg.showDuringPrograms ? '✓ Programs' : 'Programs'}
          </button>
        </div>
      </div>

      {/* 1. Badge Style */}
      <div className="space-y-1.5">
        <div className="text-[10px] font-bold text-slate-400 flex items-center gap-1 uppercase">
          <Sparkles className="w-3 h-3 text-amber-400" />
          <span>1. Badge Design Preset</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 text-[10px]">
          {(
            [
              { id: 'split_badge', label: 'Split TV Box', sub: 'BACK IN | 00:57' },
              { id: 'glass_pill', label: 'Neon Pill', sub: '● BACK IN 00:57' },
              { id: 'news_box', label: 'News Bar', sub: '⏱ RESUMES 00:57' },
            ] as const
          ).map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => handleApplyStyle(st.id)}
              className={`p-2 rounded border text-left transition cursor-pointer ${
                (cfg.style || 'split_badge') === st.id
                  ? 'bg-rose-950/60 border-rose-500 text-white'
                  : 'bg-black/60 border-zinc-800 text-zinc-300 hover:border-zinc-600'
              }`}
            >
              <div className="font-bold truncate">{st.label}</div>
              <div className="text-[9px] text-amber-300 truncate mt-0.5">{st.sub}</div>
            </button>
          ))}
        </div>
      </div>

      {/* 2. Badge Label & Format */}
      <div className="grid grid-cols-2 gap-2 bg-black/60 p-2.5 rounded border border-zinc-800">
        <div>
          <label className="text-[10px] text-zinc-400 block mb-1">Badge Text:</label>
          <input
            type="text"
            value={cfg.labelText ?? 'BACK IN'}
            onChange={(e) => onUpdateBackInTimer({ labelText: e.target.value })}
            className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs text-white font-bold"
            placeholder="BACK IN"
          />
        </div>
        <div>
          <label className="text-[10px] text-zinc-400 block mb-1">Countdown Format:</label>
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => onUpdateBackInTimer({ timeFormat: 'mm_ss' })}
              className={`py-1 rounded text-[10px] font-bold border cursor-pointer ${
                (cfg.timeFormat || 'mm_ss') === 'mm_ss'
                  ? 'bg-rose-600 text-white border-rose-400'
                  : 'bg-zinc-900 text-zinc-300 border-zinc-700'
              }`}
            >
              MM:SS
            </button>
            <button
              type="button"
              onClick={() => onUpdateBackInTimer({ timeFormat: 'seconds_only' })}
              className={`py-1 rounded text-[10px] font-bold border cursor-pointer ${
                cfg.timeFormat === 'seconds_only'
                  ? 'bg-rose-600 text-white border-rose-400'
                  : 'bg-zinc-900 text-zinc-300 border-zinc-700'
              }`}
            >
              57s Only
            </button>
          </div>
        </div>
      </div>

      {/* 3. Place & Position Matrix + X/Y */}
      <div className="bg-black/60 p-2.5 rounded border border-zinc-800 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold text-rose-300 uppercase">
            2. Place &amp; Position (1920×1080)
          </span>
          <button
            type="button"
            onClick={() =>
              onUpdateBackInTimer({ position: 'top-left', offsetX: 36, offsetY: 36 })
            }
            className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-amber-300 hover:bg-zinc-800 cursor-pointer"
          >
            Reset Place
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1 text-[9px]">
          {(
            [
              ['top-left', '↖ Top-Left'],
              ['top-center', '↑ Top-Center'],
              ['top-right', '↗ Top-Right'],
              ['bottom-left', '↙ Bot-Left'],
              ['bottom-center', '↓ Bot-Center'],
              ['bottom-right', '↘ Bot-Right'],
            ] as [BackInTimerConfig['position'], string][]
          ).map(([posKey, posLabel]) => (
            <button
              key={posKey}
              type="button"
              onClick={() => onUpdateBackInTimer({ enabled: true, position: posKey })}
              className={`py-1 px-1 rounded border font-bold cursor-pointer ${
                (cfg.position || 'top-left') === posKey
                  ? 'bg-rose-600 text-white border-rose-400'
                  : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:text-white'
              }`}
            >
              {posLabel}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 text-[10px]">
          <div>
            <div className="flex justify-between text-zinc-400 mb-0.5">
              <span>Place X</span>
              <span className="text-white tabular-nums">{cfg.offsetX ?? 36}px</span>
            </div>
            <input
              type="range"
              min={-800}
              max={1600}
              step={4}
              value={cfg.offsetX ?? 36}
              onChange={(e) => onUpdateBackInTimer({ offsetX: Number(e.target.value) })}
              className="w-full accent-rose-500"
            />
          </div>
          <div>
            <div className="flex justify-between text-zinc-400 mb-0.5">
              <span>Place Y</span>
              <span className="text-white tabular-nums">{cfg.offsetY ?? 36}px</span>
            </div>
            <input
              type="range"
              min={-450}
              max={950}
              step={4}
              value={cfg.offsetY ?? 36}
              onChange={(e) => onUpdateBackInTimer({ offsetY: Number(e.target.value) })}
              className="w-full accent-rose-500"
            />
          </div>
        </div>
      </div>

      {/* 4. Size & Font Controls */}
      <div className="bg-black/60 p-2.5 rounded border border-zinc-800 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold text-amber-300 uppercase flex items-center gap-1">
            <Type className="w-3 h-3" />
            <span>3. Size &amp; Typography</span>
          </span>
          <button
            type="button"
            onClick={() => onUpdateBackInTimer({ fontSize: 26, scale: 1 })}
            className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-amber-300 hover:bg-zinc-800 cursor-pointer"
          >
            Reset Size
          </button>
        </div>
        <div className="grid grid-cols-4 gap-1 text-[9px]">
          {[
            { label: 'Compact', fontSize: 20, scale: 0.8 },
            { label: 'Standard', fontSize: 26, scale: 1.0 },
            { label: 'Large', fontSize: 32, scale: 1.3 },
            { label: 'Jumbo', fontSize: 40, scale: 1.7 },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() =>
                onUpdateBackInTimer({ fontSize: preset.fontSize, scale: preset.scale })
              }
              className={`py-1 rounded border font-bold cursor-pointer ${
                Math.abs((cfg.scale || 1) - preset.scale) < 0.08
                  ? 'bg-amber-500 text-black border-amber-300'
                  : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:text-white'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 text-[10px]">
          <div>
            <div className="flex justify-between text-zinc-400 mb-0.5">
              <span>Font Size</span>
              <span className="text-white tabular-nums">{cfg.fontSize ?? 26}px</span>
            </div>
            <input
              type="range"
              min={14}
              max={64}
              value={cfg.fontSize ?? 26}
              onChange={(e) => onUpdateBackInTimer({ fontSize: Number(e.target.value) })}
              className="w-full accent-amber-400"
            />
          </div>
          <div>
            <div className="flex justify-between text-zinc-400 mb-0.5">
              <span>Scale</span>
              <span className="text-white tabular-nums">{Math.round((cfg.scale || 1) * 100)}%</span>
            </div>
            <input
              type="range"
              min={50}
              max={250}
              step={5}
              value={Math.round((cfg.scale || 1) * 100)}
              onChange={(e) => onUpdateBackInTimer({ scale: Number(e.target.value) / 100 })}
              className="w-full accent-amber-400"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={cfg.fontFamily || FONT_OPTIONS[0].value}
            onChange={(e) => onUpdateBackInTimer({ fontFamily: e.target.value })}
            className="flex-1 bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-[10px] text-white"
          >
            {FONT_OPTIONS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
            {mergeFontLists(systemFonts)
              .filter((f) => !FONT_OPTIONS.some((o) => o.value === f))
              .map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
          </select>
          <button
            type="button"
            onClick={refreshLocalFonts}
            className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-sky-400 hover:text-sky-300 flex items-center gap-1 text-[9px] cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Fonts</span>
          </button>
        </div>
      </div>

      {/* 5. Colors & Visibility */}
      <div className="bg-black/60 p-2.5 rounded border border-zinc-800 space-y-2">
        <div className="text-[10px] font-bold text-slate-300 uppercase flex items-center gap-1">
          <Palette className="w-3 h-3 text-sky-400" />
          <span>4. Colors &amp; Broadcast Visibility</span>
        </div>
        <div className="grid grid-cols-5 gap-1.5 text-[9px]">
          {[
            { key: 'labelBgColor', label: 'Label BG', def: '#cc0000' },
            { key: 'labelTextColor', label: 'Label Txt', def: '#ffffff' },
            { key: 'timerBgColor', label: 'Time BG', def: '#ffffff' },
            { key: 'timerTextColor', label: 'Time Txt', def: '#000000' },
            { key: 'borderColor', label: 'Border', def: '#ffffff' },
          ].map((c) => (
            <label key={c.key} className="flex flex-col items-center gap-1 cursor-pointer">
              <span className="text-zinc-400 truncate">{c.label}</span>
              <input
                type="color"
                value={(cfg as any)[c.key] || c.def}
                onChange={(e) => onUpdateBackInTimer({ [c.key]: e.target.value })}
                className="w-7 h-6 rounded border border-zinc-700 bg-transparent cursor-pointer"
              />
            </label>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5 pt-1 text-[10px]">
          <label className="flex items-center gap-1.5 cursor-pointer bg-zinc-900/70 px-2 py-1 rounded border border-zinc-800">
            <input
              type="checkbox"
              checked={Boolean(cfg.showAlways)}
              onChange={(e) => onUpdateBackInTimer({ showAlways: e.target.checked })}
              className="accent-rose-500"
            />
            <span className="text-amber-300 font-bold">Always Show Live</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer bg-zinc-900/70 px-2 py-1 rounded border border-zinc-800">
            <input
              type="checkbox"
              checked={cfg.showDuringAds !== false}
              onChange={(e) => onUpdateBackInTimer({ showDuringAds: e.target.checked })}
              className="accent-rose-500"
            />
            <span className="text-zinc-200">During Ads</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer bg-zinc-900/70 px-2 py-1 rounded border border-zinc-800">
            <input
              type="checkbox"
              checked={Boolean(cfg.showDuringPrograms)}
              onChange={(e) => onUpdateBackInTimer({ showDuringPrograms: e.target.checked })}
              className="accent-rose-500"
            />
            <span className="text-zinc-200">During Programs</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer bg-zinc-900/70 px-2 py-1 rounded border border-zinc-800">
            <input
              type="checkbox"
              checked={cfg.showBorder !== false}
              onChange={(e) => onUpdateBackInTimer({ showBorder: e.target.checked })}
              className="accent-rose-500"
            />
            <span className="text-zinc-200">Show Border</span>
          </label>
        </div>
        <div className="flex items-center gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => onUpdateBackInTimer({ ...DEFAULT_BACK_IN_TIMER_CONFIG })}
            className="flex-1 py-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Defaults</span>
          </button>
          {onSaveChannel && (
            <button
              type="button"
              onClick={() => {
                onSaveChannel();
                setSavedToast(true);
                setTimeout(() => setSavedToast(false), 2000);
              }}
              className={`flex-[1.5] py-1.5 rounded text-[10px] font-black flex items-center justify-center gap-1 transition cursor-pointer ${
                savedToast
                  ? 'bg-emerald-500 text-black'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savedToast ? 'APPLIED LIVE!' : 'Save & Apply Live'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

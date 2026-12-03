import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Plus,
  Trash2,
  Upload,
  Save,
  RefreshCw,
  FolderOpen,
} from 'lucide-react';
import type {
  NewsBannerBgEffect,
  NewsBannerConfig,
  NewsBannerFlashItem,
  NewsBannerItem,
  NewsBannerTextEffect,
  NewsBannerTransition,
  TVChannel,
} from '../types/playout';
import {
  createDefaultNewsBannerConfig,
  mergeNewsBannerConfig,
  NEWS_BANNER_BG_EFFECTS,
  NEWS_BANNER_TEXT_EFFECTS,
  NEWS_BANNER_TRANSITIONS,
  renderNewsBannerFrame,
} from '../utils/newsBannerEngine';
import { uploadMediaFileToBackend } from '../services/swfEngine';
import { mergeFontLists, useSystemFonts } from '../utils/systemFonts';

interface NewsBannerMakerModalProps {
  channel: TVChannel;
  onUpdateNewsBanner: (updater: NewsBannerConfig | ((prev: NewsBannerConfig) => NewsBannerConfig)) => void;
  onSaveChannel?: () => void;
  onClose: () => void;
}

interface NewsBannerPresetRecord {
  id: string;
  name: string;
  savedAt: string;
  config: NewsBannerConfig;
}

type NewsTabId = 'news_items' | 'breaking' | 'logo' | 'date_time' | 'style' | 'bottom_flash';

function toPickerHex(value: string, fallback = '#ffffff'): string {
  const clean = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(clean)) return clean;
  if (/^#[0-9a-f]{3}$/i.test(clean)) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
  }
  return fallback;
}

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  accent?: 'emerald' | 'red';
  label?: string;
}> = ({ checked, onChange, accent = 'red', label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 ${
      checked
        ? accent === 'emerald'
          ? 'bg-emerald-600'
          : 'bg-red-600'
        : 'bg-slate-600'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-150 ${
        checked ? 'translate-x-6' : 'translate-x-1'
      }`}
    />
  </button>
);

const ColorBarInput: React.FC<{
  label: string;
  value: string;
  fallbackHex?: string;
  onChange: (val: string) => void;
}> = ({ label, value, fallbackHex = '#ffffff', onChange }) => {
  const pickerRef = useRef<HTMLInputElement | null>(null);
  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-medium text-slate-400">{label}</div>
      <div className="relative flex items-center">
        <button
          type="button"
          onClick={() => pickerRef.current?.click()}
          style={{ backgroundColor: value || fallbackHex }}
          className="w-full h-8 rounded-md border-2 border-[#364156] hover:border-slate-300 transition cursor-pointer shadow-inner"
          title={`Pick ${label}: ${value}`}
        />
        <input
          ref={pickerRef}
          type="color"
          value={toPickerHex(value, fallbackHex)}
          onChange={(e) => onChange(e.target.value)}
          className="sr-only"
        />
      </div>
    </div>
  );
};

export const NewsBannerMakerModal: React.FC<NewsBannerMakerModalProps> = ({
  channel,
  onUpdateNewsBanner,
  onSaveChannel,
  onClose,
}) => {
  const fallbackLogo = channel.graphics?.channelLogo?.url || '';
  const [config, setConfig] = useState<NewsBannerConfig>(() =>
    mergeNewsBannerConfig(channel.newsBanner, fallbackLogo)
  );
  const [activeTab, setActiveTab] = useState<NewsTabId>('news_items');
  const [lastSavedStr, setLastSavedStr] = useState<string>(() => {
    if (channel.newsBanner?.lastSavedAt) return channel.newsBanner.lastSavedAt;
    return new Date().toLocaleTimeString();
  });
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [presets, setPresets] = useState<NewsBannerPresetRecord[]>([]);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [presetStatusMsg, setPresetStatusMsg] = useState('');

  const {
    fonts,
    refreshLocalFonts,
    uploadCustomFont,
    isRefreshing,
    isUploadingFont,
  } = useSystemFonts();
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const fontUploadInputRef = useRef<HTMLInputElement | null>(null);
  const fontUploadTargetRef = useRef<'style' | 'breaking' | 'infoStrip' | 'dateTime' | 'bottomFlash'>('style');
  const imgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const configRef = useRef(config);
  configRef.current = config;

  const triggerInstallCustomFont = (
    target: 'style' | 'breaking' | 'infoStrip' | 'dateTime' | 'bottomFlash'
  ) => {
    fontUploadTargetRef.current = target;
    fontUploadInputRef.current?.click();
  };

  const handleInstallCustomFontChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const res = await uploadCustomFont(file);
    if (res.success && res.family) {
      const fam = res.family;
      const target = fontUploadTargetRef.current;
      applyConfigUpdate((prev) => {
        if (target === 'breaking') return { ...prev, breaking: { ...prev.breaking, fontFamily: fam } };
        if (target === 'infoStrip') return { ...prev, logo: { ...prev.logo, infoStripFontFamily: fam } };
        if (target === 'dateTime') return { ...prev, dateTime: { ...prev.dateTime, fontFamily: fam } };
        if (target === 'bottomFlash') return { ...prev, bottomFlash: { ...prev.bottomFlash, fontFamily: fam } };
        return { ...prev, style: { ...prev.style, fontFamily: fam } };
      });
    }
  };

  useEffect(() => {
    fetch('/api/news-banner/presets')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.presets)) setPresets(d.presets);
      })
      .catch(() => {});
  }, []);

  // Auto-save edits into channel state & update timestamp (never call parent setState inside React's state updater)
  const applyConfigUpdate = (updater: (prev: NewsBannerConfig) => NewsBannerConfig) => {
    const next = updater(configRef.current);
    const savedNow = new Date().toLocaleTimeString();
    const stamped: NewsBannerConfig = {
      ...next,
      lastSavedAt: savedNow,
    };
    configRef.current = stamped;
    setConfig(stamped);
    setLastSavedStr(savedNow);
    onUpdateNewsBanner(stamped);
  };

  // Continuous 60fps Live 1920x200 Preview Canvas
  useEffect(() => {
    let running = true;
    let rafId = 0;

    const getCachedImage = (url: string): HTMLImageElement | null => {
      if (!url) return null;
      const existing = imgCacheRef.current.get(url);
      if (existing) return existing;
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.src = url;
      imgCacheRef.current.set(url, im);
      return im;
    };

    const drawFrame = (ts: number) => {
      if (!running) return;
      const canvas = previewCanvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        renderNewsBannerFrame(
          ctx,
          configRef.current,
          0,
          0,
          canvas.width,
          canvas.height,
          ts,
          getCachedImage,
          fallbackLogo
        );
      }
      rafId = requestAnimationFrame(drawFrame);
    };
    rafId = requestAnimationFrame(drawFrame);
    return () => {
      running = false;
      cancelAnimationFrame(rafId);
      imgCacheRef.current.clear();
    };
  }, [fallbackLogo]);

  const handleSaveAndApply = () => {
    const savedNow = new Date().toLocaleTimeString();
    const applied: NewsBannerConfig = {
      ...configRef.current,
      enabled: true,
      channelBottomEnabled: true,
      outputEnabled: true,
      lastSavedAt: savedNow,
    };
    configRef.current = applied;
    setConfig(applied);
    setLastSavedStr(savedNow);
    onUpdateNewsBanner(applied);
    if (onSaveChannel) {
      setTimeout(() => onSaveChannel(), 40);
    }
  };

  const handleSavePreset = async () => {
    const cleanName = presetNameInput.trim() || `News Look ${new Date().toLocaleTimeString()}`;
    try {
      const resp = await fetch('/api/news-banner/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanName, config }),
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && Array.isArray(data?.presets)) {
        setPresets(data.presets);
        setPresetNameInput('');
        setPresetStatusMsg(`Saved "${cleanName}"`);
        setTimeout(() => setPresetStatusMsg(''), 2200);
      }
    } catch {}
  };

  const handleLoadPreset = (preset: NewsBannerPresetRecord) => {
    const merged = mergeNewsBannerConfig(preset.config, fallbackLogo);
    applyConfigUpdate(() => merged);
    setPresetStatusMsg(`Loaded "${preset.name}"`);
    setTimeout(() => setPresetStatusMsg(''), 2200);
  };

  const handleDeletePreset = async (presetId: string) => {
    try {
      const resp = await fetch(`/api/news-banner/presets/${encodeURIComponent(presetId)}`, {
        method: 'DELETE',
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && Array.isArray(data?.presets)) {
        setPresets(data.presets);
      }
    } catch {}
  };

  const handleLogoUpload = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setIsUploadingLogo(true);
    const prevUrl = configRef.current.logo.logoUrl;
    const localUrl = URL.createObjectURL(file);
    try {
      applyConfigUpdate((prev) => ({
        ...prev,
        logo: { ...prev.logo, show: true, logoUrl: localUrl },
      }));
      if (prevUrl && prevUrl.startsWith('blob:') && prevUrl !== localUrl) {
        try {
          URL.revokeObjectURL(prevUrl);
        } catch {}
      }
      const uploaded = await uploadMediaFileToBackend(file).catch(() => null);
      const uploadedUrl = uploaded?.url;
      if (uploadedUrl) {
        applyConfigUpdate((prev) => ({
          ...prev,
          logo: { ...prev.logo, show: true, logoUrl: uploadedUrl },
        }));
        try {
          URL.revokeObjectURL(localUrl);
        } catch {}
      }
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleAddNewsItem = () => {
    const item: NewsBannerItem = {
      id: `news-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      line1: 'New breaking headline goes here',
      line2: '',
      enabled: true,
    };
    applyConfigUpdate((prev) => ({
      ...prev,
      items: [...(prev.items || []), item],
    }));
  };

  const handleAddFlashItem = () => {
    const item: NewsBannerFlashItem = {
      id: `flash-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      title: 'FLASH',
      text: 'Latest live news flash scrolls across the bottom broadcast strip.',
      enabled: true,
    };
    applyConfigUpdate((prev) => ({
      ...prev,
      bottomFlash: {
        ...prev.bottomFlash,
        items: [...(prev.bottomFlash?.items || []), item],
      },
    }));
  };

  const activeFontList = mergeFontLists([config.style.fontFamily], fonts);
  const activeBreakingFontList = mergeFontLists([config.breaking.fontFamily], fonts);
  const activeInfoStripFontList = mergeFontLists(
    [config.logo.infoStripFontFamily || 'Anek Tamil'],
    fonts
  );
  const activeDateTimeFontList = mergeFontLists(
    [config.dateTime.fontFamily || 'JetBrains Mono'],
    fonts
  );
  const activeBottomFlashFontList = mergeFontLists(
    [config.bottomFlash.fontFamily || 'Anek Tamil'],
    fonts
  );

  const isBannerOnChannel =
    config.channelBottomEnabled !== undefined
      ? Boolean(config.channelBottomEnabled)
      : Boolean(config.enabled);
  const isOutputEnabled =
    config.outputEnabled !== undefined
      ? Boolean(config.outputEnabled)
      : Boolean(config.enabled);

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 select-none">
      <div className="w-full max-w-6xl max-h-[94vh] flex flex-col rounded-2xl bg-[#0e1422] border border-[#232f48] shadow-2xl text-slate-100 overflow-hidden">
        {/* Top Header */}
        <div className="px-5 py-3.5 bg-[#0b101c] border-b border-[#1f293e] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-[#161f33] hover:bg-[#1f2b45] border border-[#2b3954] text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
            <div>
              <div className="text-sm font-black text-white flex items-center gap-2">
                <span aria-hidden="true">📰</span>
                <span>NEWS Banner Maker</span>
              </div>
              <div className="text-[11px] text-slate-400">
                1920 × 200 broadcast strip
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs">
            {/* Placement Selector (Bottom / Top / After Live -> Top) */}
            <div className="flex items-center gap-1 bg-[#141c2e] border border-[#24304a] rounded-lg p-0.5">
              <button
                type="button"
                onClick={() =>
                  applyConfigUpdate((prev) => ({ ...prev, position: 'bottom' }))
                }
                className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer transition ${
                  config.position !== 'top'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Bottom
              </button>
              <button
                type="button"
                onClick={() =>
                  applyConfigUpdate((prev) => ({ ...prev, position: 'top' }))
                }
                className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer transition ${
                  config.position === 'top'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Top
              </button>
              <button
                type="button"
                onClick={() =>
                  applyConfigUpdate((prev) => ({
                    ...prev,
                    afterLiveTop: !prev.afterLiveTop,
                  }))
                }
                title="Automatically move 1920x200 News Banner to Top when Live Input is On Air"
                className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer transition ${
                  config.afterLiveTop
                    ? 'bg-amber-500 text-black'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                After Live → Top
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-300 font-medium">
                {config.position === 'top' ? 'Channel top' : 'Channel bottom'}
              </span>
              <ToggleSwitch
                checked={isBannerOnChannel}
                onChange={(next) =>
                  applyConfigUpdate((prev) => ({
                    ...prev,
                    channelBottomEnabled: next,
                    enabled: next || prev.outputEnabled !== false,
                  }))
                }
                accent="emerald"
                label="Channel Banner Output Toggle"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-300 font-medium">Output (RTMP / UDP / Display)</span>
              <ToggleSwitch
                checked={isOutputEnabled}
                onChange={(next) =>
                  applyConfigUpdate((prev) => ({
                    ...prev,
                    outputEnabled: next,
                    enabled: next || prev.channelBottomEnabled !== false,
                  }))
                }
                accent="emerald"
                label="RTMP UDP Display Output Toggle"
              />
            </div>

            <span className="px-3 py-1 rounded-full bg-emerald-950/80 border border-emerald-500/60 text-emerald-300 text-[10px] font-black tracking-wide uppercase">
              AUTO-SAVED
            </span>
          </div>
        </div>

        {/* Live Preview — actual output is 1920×200 */}
        <div className="px-5 pt-3 pb-2 bg-[#0b101b] border-b border-[#1c2539] space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>LIVE PREVIEW — actual output is 1920×200</span>
            <span className="font-mono text-[10px] text-slate-500">
              Placement: {config.position === 'top' ? 'TOP' : 'BOTTOM'}
              {config.afterLiveTop ? ' · AUTO TOP ON LIVE' : ''}
            </span>
          </div>
          <div className="w-full aspect-[1920/200] rounded border border-[#2a3652] bg-black overflow-hidden shadow-lg">
            <canvas
              ref={previewCanvasRef}
              width={1920}
              height={200}
              className="w-full h-full block"
            />
          </div>
        </div>

        {/* Saved Templates / Presets Snapshot Strip */}
        <div className="px-5 py-2 bg-[#0a0f1a] border-b border-[#1d273c] flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300 shrink-0">
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Saved News Presets:</span>
          </div>
          <input
            type="text"
            value={presetNameInput}
            onChange={(e) => setPresetNameInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSavePreset()}
            placeholder="Preset name (e.g. Evening Breaking)"
            className="w-48 bg-[#0f1626] border border-[#2b3954] rounded-md px-2.5 py-1 text-[11px] text-white"
          />
          <button
            type="button"
            onClick={handleSavePreset}
            className="px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-500 text-black font-black text-[11px] cursor-pointer"
          >
            Save Snapshot Preset
          </button>
          {presetStatusMsg && (
            <span className="text-[11px] font-bold text-emerald-400">{presetStatusMsg}</span>
          )}
          <div className="flex flex-wrap items-center gap-1.5 ml-auto">
            {presets.map((p) => (
              <div
                key={p.id}
                className="flex items-center rounded-md bg-[#141d31] border border-[#2a3854] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => handleLoadPreset(p)}
                  className="px-2.5 py-1 text-[11px] font-bold text-sky-200 hover:bg-[#1e2c48] cursor-pointer"
                  title={`Load preset saved ${p.savedAt}`}
                >
                  Load: {p.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePreset(p.id)}
                  className="px-1.5 py-1 text-rose-400 hover:bg-rose-950/70 cursor-pointer"
                  title="Delete Preset"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* 6 Navigation Tabs */}
        <div className="px-5 pt-2.5 bg-[#0e1422] border-b border-[#1d273c] flex items-center gap-2 overflow-x-auto">
          {(
            [
              { id: 'news_items', label: 'News Items' },
              { id: 'breaking', label: 'Breaking' },
              { id: 'logo', label: 'Logo' },
              { id: 'date_time', label: 'Date/Time' },
              { id: 'style', label: 'Style' },
              { id: 'bottom_flash', label: 'Bottom Flash' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3.5 py-2 text-xs font-bold rounded-t-lg border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === t.id
                  ? 'bg-[#172136] text-white border-sky-400'
                  : 'text-slate-400 hover:text-slate-200 border-transparent'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Scrollable Tab Workspace */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5">
          <div className="rounded-xl bg-[#0b101b] border border-[#1f293e] p-4 space-y-4">
            {/* TAB 1: NEWS ITEMS */}
            {activeTab === 'news_items' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-black text-white">News Stories</div>
                    <div className="text-[11px] text-slate-400">
                      Each story shows: BREAKING flash → line 1 → line 2 slides up. Add 100+ stories — they rotate forever.
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs text-slate-400">Per news duration</span>
                    <input
                      type="number"
                      min={2}
                      max={120}
                      value={config.perNewsDurationSec}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          perNewsDurationSec: Math.max(2, Number(e.target.value) || 9),
                        }))
                      }
                      className="w-16 bg-[#0f1626] border border-[#2d3954] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono tabular-nums"
                    />
                    <span className="text-xs text-slate-400">sec</span>
                    <button
                      type="button"
                      onClick={handleAddNewsItem}
                      className="px-3.5 py-1.5 rounded-lg bg-[#991b1b] hover:bg-[#b91c1c] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add News</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {(config.items || []).map((item, idx) => (
                    <div
                      key={item.id}
                      className="p-2.5 rounded-lg bg-[#0f1626] border border-[#1f293e] flex items-center gap-2.5"
                    >
                      <span className="w-7 h-7 rounded bg-red-600 text-white text-xs font-black flex items-center justify-center shrink-0 tabular-nums">
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={item.line1}
                        onChange={(e) =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            items: prev.items.map((it) =>
                              it.id === item.id ? { ...it, line1: e.target.value } : it
                            ),
                          }))
                        }
                        placeholder="Headline line 1"
                        className="flex-1 min-w-0 bg-[#080c15] border border-[#26324c] rounded-lg px-3 py-2 text-xs text-white font-medium"
                      />
                      <input
                        type="text"
                        value={item.line2 || ''}
                        onChange={(e) =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            items: prev.items.map((it) =>
                              it.id === item.id ? { ...it, line2: e.target.value } : it
                            ),
                          }))
                        }
                        placeholder="Headline line 2 (optional)"
                        className="flex-1 min-w-0 bg-[#080c15] border border-[#26324c] rounded-lg px-3 py-2 text-xs text-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            items:
                              prev.items.length > 1
                                ? prev.items.filter((it) => it.id !== item.id)
                                : prev.items,
                          }))
                        }
                        className="p-2 rounded hover:bg-rose-950/70 text-rose-400 hover:text-rose-300 cursor-pointer shrink-0"
                        title="Delete News Story"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 2: BREAKING */}
            {activeTab === 'breaking' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Breaking text</div>
                    <input
                      type="text"
                      value={config.breaking.text}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          breaking: { ...prev.breaking, text: e.target.value },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-bold"
                    />
                  </div>
                  <ColorBarInput
                    label="Text color"
                    value={config.breaking.textColor}
                    fallbackHex="#ffffff"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        breaking: { ...prev.breaking, textColor: v },
                      }))
                    }
                  />
                  <ColorBarInput
                    label="Background"
                    value={config.breaking.bgColor}
                    fallbackHex="#dc2626"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        breaking: { ...prev.breaking, bgColor: v },
                      }))
                    }
                  />
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Font size <span className="tabular-nums text-white">{config.breaking.fontSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={24}
                      max={140}
                      value={config.breaking.fontSize}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          breaking: { ...prev.breaking, fontSize: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-red-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Intro duration <span className="tabular-nums text-white">{config.breaking.introDurationSec.toFixed(1)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={5}
                      step={0.1}
                      value={config.breaking.introDurationSec}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          breaking: {
                            ...prev.breaking,
                            introDurationSec: Number(e.target.value),
                          },
                        }))
                      }
                      className="w-full accent-red-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Bold</div>
                    <ToggleSwitch
                      checked={config.breaking.bold}
                      onChange={(next) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          breaking: { ...prev.breaking, bold: next },
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Text effect</div>
                    <select
                      value={config.breaking.textEffect}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          breaking: {
                            ...prev.breaking,
                            textEffect: e.target.value as NewsBannerTextEffect,
                          },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      {NEWS_BANNER_TEXT_EFFECTS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Animated background (10 FX)
                    </div>
                    <select
                      value={config.breaking.bgEffect}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          breaking: {
                            ...prev.breaking,
                            bgEffect: e.target.value as NewsBannerBgEffect,
                          },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      {NEWS_BANNER_BG_EFFECTS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label.toLowerCase()}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                      <span>Font family (System &amp; Tamil styles)</span>
                      <button
                        type="button"
                        onClick={refreshLocalFonts}
                        className="text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                        <span>{isRefreshing ? 'Scanning...' : 'Scan PC Fonts'}</span>
                      </button>
                    </div>
                    <select
                      value={config.breaking.fontFamily}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          breaking: { ...prev.breaking, fontFamily: e.target.value },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      {activeBreakingFontList.map((f) => (
                        <option key={f} value={f} style={{ fontFamily: f }}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Breaking box mode
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            breaking: {
                              ...prev.breaking,
                              showBgBox: true,
                              transparentTextOnly: false,
                            },
                          }))
                        }
                        className={`px-2 py-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          config.breaking.showBgBox !== false && !config.breaking.transparentTextOnly
                            ? 'bg-emerald-600 border-emerald-400 text-white'
                            : 'bg-[#0f1626] border-[#2b3954] text-slate-300'
                        }`}
                      >
                        With Box BG
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            breaking: {
                              ...prev.breaking,
                              showBgBox: false,
                              transparentTextOnly: true,
                            },
                          }))
                        }
                        className={`px-2 py-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          config.breaking.showBgBox === false || config.breaking.transparentTextOnly
                            ? 'bg-amber-500 border-amber-300 text-black'
                            : 'bg-[#0f1626] border-[#2b3954] text-slate-300'
                        }`}
                      >
                        Transparent Text
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <ColorBarInput
                      label="Text 2nd color"
                      value={config.breaking.textColor2 || config.breaking.textColor}
                      fallbackHex="#facc15"
                      onChange={(v) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          breaking: { ...prev.breaking, textColor2: v },
                        }))
                      }
                    />
                    <ColorBarInput
                      label="BG 2nd color"
                      value={config.breaking.bgColor2 || config.breaking.bgColor}
                      fallbackHex="#7f1d1d"
                      onChange={(v) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          breaking: { ...prev.breaking, bgColor2: v },
                        }))
                      }
                    />
                    <ColorBarInput
                      label="Outline color"
                      value={config.breaking.strokeColor || '#000000'}
                      fallbackHex="#000000"
                      onChange={(v) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          breaking: { ...prev.breaking, strokeColor: v },
                        }))
                      }
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: LOGO */}
            {activeTab === 'logo' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Show logo</div>
                    <ToggleSwitch
                      checked={config.logo.show}
                      onChange={(next) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          logo: { ...prev.logo, show: next },
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Position</div>
                    <select
                      value={config.logo.position}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          logo: {
                            ...prev.logo,
                            position: e.target.value as 'left' | 'right',
                          },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      <option value="left">Left</option>
                      <option value="right">Right</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Logo size <span className="tabular-nums text-white">{config.logo.sizePct}%</span>
                    </div>
                    <input
                      type="range"
                      min={30}
                      max={100}
                      value={config.logo.sizePct}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          logo: { ...prev.logo, sizePct: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-red-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Panel width <span className="tabular-nums text-white">{config.logo.panelWidthPx}px</span>
                    </div>
                    <input
                      type="range"
                      min={140}
                      max={520}
                      value={config.logo.panelWidthPx}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          logo: { ...prev.logo, panelWidthPx: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-red-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                  <ColorBarInput
                    label="Panel background"
                    value={config.logo.panelBgColor}
                    fallbackHex="#ffffff"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        logo: { ...prev.logo, panelBgColor: v },
                      }))
                    }
                  />
                  <div className="md:col-span-2 space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Logo file (PNG / JPG / GIF)
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          handleLogoUpload(e.target.files);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        disabled={isUploadingLogo}
                        className="px-3.5 py-2 rounded-lg bg-[#182238] hover:bg-[#22304d] border border-[#2d3b58] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{isUploadingLogo ? 'Uploading...' : 'Upload Logo'}</span>
                      </button>
                      {(config.logo.logoUrl || fallbackLogo) && (
                        <img
                          src={config.logo.logoUrl || fallbackLogo}
                          alt="Channel logo preview"
                          className="h-9 w-auto max-w-[90px] object-contain rounded bg-white p-0.5 border border-slate-600"
                        />
                      )}
                      {config.logo.logoUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            applyConfigUpdate((prev) => ({
                              ...prev,
                              logo: { ...prev.logo, logoUrl: '' },
                            }))
                          }
                          className="px-3 py-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-900 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Logo Bottom Info Strip */}
                <div className="pt-3 border-t border-[#1e2940] space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-white">
                        Logo Bottom Info Strip (rotating, transparent)
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Shows Date / Time / Day / Website / any text one-by-one like satellite TV channels. Tokens: {'{time}'} {'{date}'} {'{day}'}
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={config.logo.showInfoStrip}
                      onChange={(next) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          logo: { ...prev.logo, showInfoStrip: next },
                        }))
                      }
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                    <ColorBarInput
                      label="Text color"
                      value={config.logo.infoStripTextColor}
                      fallbackHex="#000000"
                      onChange={(v) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          logo: { ...prev.logo, infoStripTextColor: v },
                        }))
                      }
                    />
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-400">
                        Background (rgba supported)
                      </div>
                      <input
                        type="text"
                        value={config.logo.infoStripBgColor}
                        onChange={(e) =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            logo: { ...prev.logo, infoStripBgColor: e.target.value },
                          }))
                        }
                        placeholder="rgba(255,255,255,0)"
                        className="w-full h-8 bg-[#0f1626] border border-[#2b3954] rounded-lg px-2.5 text-xs text-slate-200 font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-400">
                        Font size <span className="tabular-nums text-white">{config.logo.infoStripFontSize}px</span>
                      </div>
                      <input
                        type="range"
                        min={12}
                        max={36}
                        value={config.logo.infoStripFontSize}
                        onChange={(e) =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            logo: {
                              ...prev.logo,
                              infoStripFontSize: Number(e.target.value),
                            },
                          }))
                        }
                        className="w-full accent-red-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-400">
                        Change every <span className="tabular-nums text-white">{config.logo.infoStripIntervalSec}s</span>
                      </div>
                      <input
                        type="range"
                        min={3}
                        max={60}
                        value={config.logo.infoStripIntervalSec}
                        onChange={(e) =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            logo: {
                              ...prev.logo,
                              infoStripIntervalSec: Number(e.target.value),
                            },
                          }))
                        }
                        className="w-full accent-red-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                        <span>Info strip font (System &amp; Tamil)</span>
                        <button
                          type="button"
                          onClick={refreshLocalFonts}
                          className="text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                          <span>{isRefreshing ? 'Scanning...' : 'Scan PC Fonts'}</span>
                        </button>
                      </div>
                      <select
                        value={config.logo.infoStripFontFamily || 'Anek Tamil'}
                        onChange={(e) =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            logo: { ...prev.logo, infoStripFontFamily: e.target.value },
                          }))
                        }
                        className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                      >
                        {activeInfoStripFontList.map((f) => (
                          <option key={f} value={f} style={{ fontFamily: f }}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Rotating items (one per line)
                    </div>
                    <textarea
                      rows={4}
                      value={(config.logo.infoStripItems || []).join('\n')}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          logo: {
                            ...prev.logo,
                            infoStripItems: e.target.value.split('\n'),
                          },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-mono"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: DATE/TIME */}
            {activeTab === 'date_time' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Show date/time</div>
                    <ToggleSwitch
                      checked={config.dateTime.show}
                      onChange={(next) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          dateTime: { ...prev.dateTime, show: next },
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Bold</div>
                    <ToggleSwitch
                      checked={config.dateTime.bold}
                      onChange={(next) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          dateTime: { ...prev.dateTime, bold: next },
                        }))
                      }
                    />
                  </div>
                  <ColorBarInput
                    label="Text color"
                    value={config.dateTime.textColor}
                    fallbackHex="#ffffff"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        dateTime: { ...prev.dateTime, textColor: v },
                      }))
                    }
                  />
                  <ColorBarInput
                    label="Background"
                    value={config.dateTime.bgColor}
                    fallbackHex="#dc2626"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        dateTime: { ...prev.dateTime, bgColor: v },
                      }))
                    }
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Font size <span className="tabular-nums text-white">{config.dateTime.fontSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={14}
                      max={64}
                      value={config.dateTime.fontSize}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          dateTime: { ...prev.dateTime, fontSize: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-red-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Effect</div>
                    <select
                      value={config.dateTime.effect}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          dateTime: {
                            ...prev.dateTime,
                            effect: e.target.value as NewsBannerTextEffect,
                          },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      {NEWS_BANNER_TEXT_EFFECTS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                      <span>Font family (System Fonts)</span>
                      <button
                        type="button"
                        onClick={refreshLocalFonts}
                        className="text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                        <span>{isRefreshing ? 'Scanning...' : 'Scan PC Fonts'}</span>
                      </button>
                    </div>
                    <select
                      value={config.dateTime.fontFamily || 'JetBrains Mono'}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          dateTime: { ...prev.dateTime, fontFamily: e.target.value },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      {activeDateTimeFontList.map((f) => (
                        <option key={f} value={f} style={{ fontFamily: f }}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: STYLE */}
            {activeTab === 'style' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-5 gap-4 items-end">
                  <ColorBarInput
                    label="Main bg color 1"
                    value={config.style.bgColor1}
                    fallbackHex="#16a34a"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        style: { ...prev.style, bgColor1: v },
                      }))
                    }
                  />
                  <ColorBarInput
                    label="Main bg color 2"
                    value={config.style.bgColor2}
                    fallbackHex="#052e16"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        style: { ...prev.style, bgColor2: v },
                      }))
                    }
                  />
                  <ColorBarInput
                    label="Text color 1"
                    value={config.style.textColor}
                    fallbackHex="#ffffff"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        style: { ...prev.style, textColor: v },
                      }))
                    }
                  />
                  <ColorBarInput
                    label="Text color 2"
                    value={config.style.textColor2 || config.style.textColor}
                    fallbackHex="#fde047"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        style: { ...prev.style, textColor2: v },
                      }))
                    }
                  />
                  <ColorBarInput
                    label="Outline color"
                    value={config.style.textStrokeColor || '#000000'}
                    fallbackHex="#000000"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        style: { ...prev.style, textStrokeColor: v },
                      }))
                    }
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Headline background box
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            style: {
                              ...prev.style,
                              showBgBox: true,
                              transparentTextOnly: false,
                            },
                          }))
                        }
                        className={`px-2 py-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          config.style.showBgBox !== false && !config.style.transparentTextOnly
                            ? 'bg-emerald-600 border-emerald-400 text-white'
                            : 'bg-[#0f1626] border-[#2b3954] text-slate-300'
                        }`}
                      >
                        With Background Box
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            style: {
                              ...prev.style,
                              showBgBox: false,
                              transparentTextOnly: true,
                            },
                          }))
                        }
                        className={`px-2 py-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          config.style.showBgBox === false || config.style.transparentTextOnly
                            ? 'bg-amber-500 border-amber-300 text-black'
                            : 'bg-[#0f1626] border-[#2b3954] text-slate-300'
                        }`}
                      >
                        Transparent Text Only
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Headline text effect</div>
                    <select
                      value={config.style.textEffect || 'none'}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          style: {
                            ...prev.style,
                            textEffect: e.target.value as NewsBannerTextEffect,
                          },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      {NEWS_BANNER_TEXT_EFFECTS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      News font size <span className="tabular-nums text-white">{config.style.fontSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={96}
                      value={config.style.fontSize}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          style: { ...prev.style, fontSize: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-red-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Bold</div>
                    <ToggleSwitch
                      checked={config.style.bold}
                      onChange={(next) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          style: { ...prev.style, bold: next },
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Background effect</div>
                    <select
                      value={config.style.bgEffect}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          style: {
                            ...prev.style,
                            bgEffect: e.target.value as NewsBannerBgEffect,
                          },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      {NEWS_BANNER_BG_EFFECTS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">News transition</div>
                    <select
                      value={config.style.transition}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          style: {
                            ...prev.style,
                            transition: e.target.value as NewsBannerTransition,
                          },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      {NEWS_BANNER_TRANSITIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <input
                      ref={fontUploadInputRef}
                      type="file"
                      accept=".ttf,.otf,.woff,.woff2"
                      className="hidden"
                      onChange={handleInstallCustomFontChange}
                    />
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-400 gap-2">
                      <span>News font family ({activeFontList.length} PC &amp; Tamil fonts)</span>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => triggerInstallCustomFont('style')}
                          disabled={isUploadingFont}
                          className="text-emerald-400 hover:text-emerald-300 flex items-center gap-1 cursor-pointer font-semibold"
                          title="Install a custom .ttf / .otf / .woff / .woff2 font file"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{isUploadingFont ? 'Installing...' : 'Install Font'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={refreshLocalFonts}
                          className="text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                          <span>{isRefreshing ? 'Scanning...' : 'Scan PC Fonts'}</span>
                        </button>
                      </div>
                    </div>
                    <select
                      value={config.style.fontFamily}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          style: { ...prev.style, fontFamily: e.target.value },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      {activeFontList.map((f) => (
                        <option key={f} value={f} style={{ fontFamily: `"${f}", sans-serif` }}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Line 2 vertical offset <span className="tabular-nums text-white">{config.style.line2OffsetPx}px</span>
                    </div>
                    <input
                      type="range"
                      min={-24}
                      max={36}
                      value={config.style.line2OffsetPx}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          style: {
                            ...prev.style,
                            line2OffsetPx: Number(e.target.value),
                          },
                        }))
                      }
                      className="w-full accent-red-500"
                    />
                  </div>
                </div>

                {/* Banner Size & Screen Placement (PGM + 2nd Display) */}
                <div className="pt-3 border-t border-[#1e2940] space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold text-white">
                      Banner Size &amp; Placement (1920 × 1080 Screen)
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          heightPx: 200,
                          widthPx: 1920,
                          offsetX: 0,
                          offsetY: 0,
                        }))
                      }
                      className="px-2.5 py-1 rounded bg-[#162033] hover:bg-[#1f2d47] border border-[#2b3954] text-[11px] font-semibold text-sky-300 cursor-pointer"
                    >
                      Reset 1920×200
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-400">
                        Height <span className="tabular-nums text-white">{config.heightPx || 200}px</span>
                      </div>
                      <input
                        type="range"
                        min={110}
                        max={360}
                        step={5}
                        value={config.heightPx || 200}
                        onChange={(e) =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            heightPx: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-red-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-400">
                        Width <span className="tabular-nums text-white">{config.widthPx || 1920}px</span>
                      </div>
                      <input
                        type="range"
                        min={960}
                        max={1920}
                        step={10}
                        value={config.widthPx || 1920}
                        onChange={(e) =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            widthPx: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-red-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-400">
                        Place X <span className="tabular-nums text-white">{config.offsetX || 0}px</span>
                      </div>
                      <input
                        type="range"
                        min={-600}
                        max={600}
                        step={5}
                        value={config.offsetX || 0}
                        onChange={(e) =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            offsetX: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-red-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-400">
                        Place Y <span className="tabular-nums text-white">{config.offsetY || 0}px</span>
                      </div>
                      <input
                        type="range"
                        min={-600}
                        max={600}
                        step={5}
                        value={config.offsetY || 0}
                        onChange={(e) =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            offsetY: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-red-500"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-400">Font preview</div>
                  <div
                    style={{
                      background: `linear-gradient(90deg, ${config.style.bgColor1}, ${config.style.bgColor2})`,
                      color: config.style.textColor,
                      fontFamily: `"${config.style.fontFamily}", "Anek Tamil", "Noto Sans Tamil", sans-serif`,
                      fontWeight: config.style.bold ? 800 : 500,
                    }}
                    className="w-full rounded-lg px-4 py-3 text-lg sm:text-xl tracking-wide border border-[#26344f] truncate"
                  >
                    ASHOKA NEWS · Breaking News · செய்திகள்
                  </div>
                </div>
              </div>
            )}

            {/* TAB 6: BOTTOM FLASH */}
            {activeTab === 'bottom_flash' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Show bottom flash</div>
                    <ToggleSwitch
                      checked={config.bottomFlash.show}
                      onChange={(next) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          bottomFlash: { ...prev.bottomFlash, show: next },
                        }))
                      }
                    />
                  </div>
                  <ColorBarInput
                    label="Text color"
                    value={config.bottomFlash.textColor}
                    fallbackHex="#000000"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        bottomFlash: { ...prev.bottomFlash, textColor: v },
                      }))
                    }
                  />
                  <ColorBarInput
                    label="Background"
                    value={config.bottomFlash.bgColor}
                    fallbackHex="#ffffff"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        bottomFlash: { ...prev.bottomFlash, bgColor: v },
                      }))
                    }
                  />
                  <ColorBarInput
                    label="Title color"
                    value={config.bottomFlash.titleColor}
                    fallbackHex="#ffffff"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        bottomFlash: { ...prev.bottomFlash, titleColor: v },
                      }))
                    }
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  <ColorBarInput
                    label="Title background"
                    value={config.bottomFlash.titleBgColor}
                    fallbackHex="#7f1d1d"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        bottomFlash: { ...prev.bottomFlash, titleBgColor: v },
                      }))
                    }
                  />
                  <ColorBarInput
                    label="Title bg 2nd color"
                    value={config.bottomFlash.titleBgColor2 || config.bottomFlash.titleBgColor}
                    fallbackHex="#450a0a"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        bottomFlash: { ...prev.bottomFlash, titleBgColor2: v },
                      }))
                    }
                  />
                  <ColorBarInput
                    label="Text 2nd color"
                    value={config.bottomFlash.textColor2 || config.bottomFlash.textColor}
                    fallbackHex="#facc15"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        bottomFlash: { ...prev.bottomFlash, textColor2: v },
                      }))
                    }
                  />
                  <ColorBarInput
                    label="Outline color"
                    value={config.bottomFlash.textStrokeColor || '#000000'}
                    fallbackHex="#000000"
                    onChange={(v) =>
                      applyConfigUpdate((prev) => ({
                        ...prev,
                        bottomFlash: { ...prev.bottomFlash, textStrokeColor: v },
                      }))
                    }
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Bottom strip box mode
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            bottomFlash: {
                              ...prev.bottomFlash,
                              showBgBox: true,
                              transparentTextOnly: false,
                            },
                          }))
                        }
                        className={`px-2 py-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          config.bottomFlash.showBgBox !== false && !config.bottomFlash.transparentTextOnly
                            ? 'bg-emerald-600 border-emerald-400 text-white'
                            : 'bg-[#0f1626] border-[#2b3954] text-slate-300'
                        }`}
                      >
                        With Box BG
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyConfigUpdate((prev) => ({
                            ...prev,
                            bottomFlash: {
                              ...prev.bottomFlash,
                              showBgBox: false,
                              transparentTextOnly: true,
                            },
                          }))
                        }
                        className={`px-2 py-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          config.bottomFlash.showBgBox === false || config.bottomFlash.transparentTextOnly
                            ? 'bg-amber-500 border-amber-300 text-black'
                            : 'bg-[#0f1626] border-[#2b3954] text-slate-300'
                        }`}
                      >
                        Transparent Text
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Flash text effect</div>
                    <select
                      value={config.bottomFlash.textEffect || 'none'}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          bottomFlash: {
                            ...prev.bottomFlash,
                            textEffect: e.target.value as NewsBannerTextEffect,
                          },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      {NEWS_BANNER_TEXT_EFFECTS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Font size <span className="tabular-nums text-white">{config.bottomFlash.fontSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={18}
                      max={60}
                      value={config.bottomFlash.fontSize}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          bottomFlash: {
                            ...prev.bottomFlash,
                            fontSize: Number(e.target.value),
                          },
                        }))
                      }
                      className="w-full accent-red-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Bold</div>
                    <ToggleSwitch
                      checked={config.bottomFlash.bold}
                      onChange={(next) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          bottomFlash: { ...prev.bottomFlash, bold: next },
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Effect</div>
                    <select
                      value={config.bottomFlash.effect}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          bottomFlash: {
                            ...prev.bottomFlash,
                            effect: e.target.value as 'scroll' | 'fade' | 'cut',
                          },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      <option value="scroll">Scroll (ticker)</option>
                      <option value="fade">Fade</option>
                      <option value="cut">Cut</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">Scroll direction</div>
                    <select
                      value={config.bottomFlash.scrollDirection}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          bottomFlash: {
                            ...prev.bottomFlash,
                            scrollDirection: e.target.value as 'rtl' | 'ltr',
                          },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      <option value="rtl">Right → Left</option>
                      <option value="ltr">Left → Right</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Title show <span className="tabular-nums text-white">{config.bottomFlash.titleShowSec.toFixed(1)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={6}
                      step={0.1}
                      value={config.bottomFlash.titleShowSec}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          bottomFlash: {
                            ...prev.bottomFlash,
                            titleShowSec: Number(e.target.value),
                          },
                        }))
                      }
                      className="w-full accent-red-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Scroll duration <span className="tabular-nums text-white">{config.bottomFlash.scrollDurationSec.toFixed(1)}s</span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={45}
                      step={0.5}
                      value={config.bottomFlash.scrollDurationSec}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          bottomFlash: {
                            ...prev.bottomFlash,
                            scrollDurationSec: Number(e.target.value),
                          },
                        }))
                      }
                      className="w-full accent-red-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                      <span>Flash font (System &amp; Tamil)</span>
                      <button
                        type="button"
                        onClick={refreshLocalFonts}
                        className="text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                        <span>{isRefreshing ? 'Scanning...' : 'Scan PC Fonts'}</span>
                      </button>
                    </div>
                    <select
                      value={config.bottomFlash.fontFamily || 'Anek Tamil'}
                      onChange={(e) =>
                        applyConfigUpdate((prev) => ({
                          ...prev,
                          bottomFlash: { ...prev.bottomFlash, fontFamily: e.target.value },
                        }))
                      }
                      className="w-full bg-[#0f1626] border border-[#2b3954] rounded-lg px-3 py-2 text-xs text-white font-semibold"
                    >
                      {activeBottomFlashFontList.map((f) => (
                        <option key={f} value={f} style={{ fontFamily: f }}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Flash Items */}
                <div className="pt-3 border-t border-[#1e2940] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-white">Flash Items</div>
                      <div className="text-[11px] text-slate-400">
                        Each item: TITLE shows at centre → then the full flash text scrolls across the bottom strip, then the next item.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddFlashItem}
                      className="px-3.5 py-1.5 rounded-lg bg-[#991b1b] hover:bg-[#b91c1c] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Flash Item</span>
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {(config.bottomFlash.items || []).map((fi, idx) => (
                      <div
                        key={fi.id}
                        className="p-2.5 rounded-lg bg-[#0f1626] border border-[#1f293e] flex items-center gap-2.5"
                      >
                        <span className="w-7 h-7 rounded bg-red-600 text-white text-xs font-black flex items-center justify-center shrink-0 tabular-nums">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={fi.title}
                          onChange={(e) =>
                            applyConfigUpdate((prev) => ({
                              ...prev,
                              bottomFlash: {
                                ...prev.bottomFlash,
                                items: prev.bottomFlash.items.map((x) =>
                                  x.id === fi.id ? { ...x, title: e.target.value } : x
                                ),
                              },
                            }))
                          }
                          placeholder="FLASH"
                          className="w-36 sm:w-48 bg-[#080c15] border border-[#26324c] rounded-lg px-3 py-2 text-xs text-white font-bold"
                        />
                        <input
                          type="text"
                          value={fi.text}
                          onChange={(e) =>
                            applyConfigUpdate((prev) => ({
                              ...prev,
                              bottomFlash: {
                                ...prev.bottomFlash,
                                items: prev.bottomFlash.items.map((x) =>
                                  x.id === fi.id ? { ...x, text: e.target.value } : x
                                ),
                              },
                            }))
                          }
                          placeholder="Flash scroll text..."
                          className="flex-1 min-w-0 bg-[#080c15] border border-[#26324c] rounded-lg px-3 py-2 text-xs text-slate-200"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            applyConfigUpdate((prev) => ({
                              ...prev,
                              bottomFlash: {
                                ...prev.bottomFlash,
                                items:
                                  prev.bottomFlash.items.length > 1
                                    ? prev.bottomFlash.items.filter((x) => x.id !== fi.id)
                                    : prev.bottomFlash.items,
                              },
                            }))
                          }
                          className="p-2 rounded hover:bg-rose-950/70 text-rose-400 hover:text-rose-300 cursor-pointer shrink-0"
                          title="Delete Flash Item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#0b101c] border-t border-[#1f293e] flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-white">All settings saved</div>
            <div className="text-[11px] text-slate-400">
              Last saved {lastSavedStr} — logo, news, breaking, date/time, style and bottom flash are stored and burned into the output.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const def = createDefaultNewsBannerConfig(fallbackLogo);
                applyConfigUpdate(() => def);
              }}
              className="px-3 py-2 rounded-lg bg-[#161f33] hover:bg-[#1f2b45] border border-[#2b3954] text-slate-300 text-xs font-semibold cursor-pointer"
            >
              Reset Default
            </button>
            <button
              type="button"
              onClick={handleSaveAndApply}
              className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-400/70 text-white text-xs font-black tracking-wide flex items-center gap-2 shadow-lg cursor-pointer transition"
            >
              <Save className="w-3.5 h-3.5" />
              <span>SAVE &amp; APPLY TO OUTPUT</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Video,
  Film,
  Image as ImageIcon,
  Images,
  Globe,
  PhoneCall,
  Eye,
  EyeOff,
  X,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  ChevronsDown,
  Pipette,
  Sparkles,
  Crop,
  Sliders,
  Radio,
  Monitor,
  Plus,
  Trash2,
  Volume2,
  VolumeX,
  RefreshCw,
  Upload,
  Check,
  Maximize2,
  Layers,
  Undo2,
  RotateCcw,
  Palette,
} from 'lucide-react';
import type {
  ChromaKeyColorType,
  LiveOverlayMode,
  LiveSceneConfig,
  LiveSceneLayer,
  LiveSceneLayerType,
  LiveSceneMediaItem,
  TVChannel,
} from '../types/playout';
import { liveSceneCompositor } from '../services/liveSceneCompositor';
import { aiChromaEngine } from '../services/aiChromaEngine';
import { uploadMediaFileToBackend } from '../services/swfEngine';
import {
  ChromaFieldResetKey,
  ChromaHistoryEntry,
  clampCropPct,
  cloneChromaKeyConfig,
  createDefaultLiveSceneConfig,
  createDefaultSceneLayer,
  DEFAULT_CHROMA_KEY_CONFIG,
  inferChromaKeyColorType,
  normalizeObsChromaKeyConfig,
  OBS_CHROMA_KEY_COLORS,
  popChromaHistory,
  pushChromaHistory,
  reorderSceneLayer,
  resetChromaField,
  sanitizeHttpBrowserUrl,
  SceneZOrderAction,
} from '../utils/liveSceneHelpers';

interface LiveCgSceneStudioModalProps {
  channel: TVChannel;
  onSaveAndTelecast: (sceneConfig: LiveSceneConfig, cgOverlayMode: LiveOverlayMode) => void;
  onClose: () => void;
}

const CHROMA_PRESETS = [
  { label: 'Green', color: '#00b140' },
  { label: 'Blue', color: '#0047bb' },
  { label: 'Red', color: '#d92626' },
  { label: 'Black', color: '#050505' },
  { label: 'White', color: '#f8fafc' },
];

function getLayerIcon(type: LiveSceneLayerType) {
  switch (type) {
    case 'camera':
      return <Video className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
    case 'video':
      return <Film className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
    case 'image':
      return <ImageIcon className="w-3.5 h-3.5 text-purple-400 shrink-0" />;
    case 'slideshow':
      return <Images className="w-3.5 h-3.5 text-pink-400 shrink-0" />;
    case 'browser':
      return <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />;
    case 'call':
      return <PhoneCall className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
  }
}

export const LiveCgSceneStudioModal: React.FC<LiveCgSceneStudioModalProps> = ({
  channel,
  onSaveAndTelecast,
  onClose,
}) => {
  const initialScene = useMemo<LiveSceneConfig>(() => {
    const existing = channel.liveInput?.sceneConfig;
    if (existing && Array.isArray(existing.layers) && existing.layers.length > 0) {
      return {
        ...existing,
        layers: existing.layers.map((l, idx) => ({
          ...l,
          zIndex: typeof l.zIndex === 'number' ? l.zIndex : idx,
          chromaKey: normalizeObsChromaKeyConfig(l.chromaKey),
        })),
      };
    }
    return createDefaultLiveSceneConfig(channel.liveInput?.cameraDeviceId);
  }, []);

  const [draftScene, setDraftScene] = useState<LiveSceneConfig>(initialScene);
  const [cgMode, setCgMode] = useState<LiveOverlayMode>(
    initialScene.cgOverlayMode || channel.liveInput?.liveOverlayMode || 'all'
  );
  const [selectedLayerId, setSelectedLayerId] = useState<string>(
    initialScene.layers[initialScene.layers.length - 1]?.id || ''
  );
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [aiBgFlash, setAiBgFlash] = useState(false);
  const [browserDraftUrl, setBrowserDraftUrl] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [chromaHistory, setChromaHistory] = useState<ChromaHistoryEntry[]>([]);

  const lastHistoryPushRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    mode: 'move' | 'resize';
    layerId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const sortedLayersTopFirst = useMemo(
    () => [...draftScene.layers].sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0)),
    [draftScene.layers]
  );

  const selectedLayer = useMemo(
    () => draftScene.layers.find((l) => l.id === selectedLayerId) || draftScene.layers[0] || null,
    [draftScene.layers, selectedLayerId]
  );

  useEffect(() => {
    if (selectedLayer?.type === 'browser') {
      setBrowserDraftUrl(selectedLayer.browserUrl || 'https://example.com');
    }
  }, [selectedLayer?.id]);

  const refreshDevices = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setVideoDevices(list.filter((d) => d.kind === 'videoinput'));
    } catch {}
  };

  useEffect(() => {
    refreshDevices();
  }, []);

  // Drive isolated preview runtimes while editing draft (NEVER leaks onto live PGM OUT or 2nd Display before Save!)
  useEffect(() => {
    liveSceneCompositor.setPreviewConfig({ ...draftScene, cgOverlayMode: cgMode });
  }, [draftScene, cgMode]);

  useEffect(() => {
    return () => {
      liveSceneCompositor.clearPreviewRuntimes();
    };
  }, []);

  useEffect(() => {
    let running = true;
    let rafId = 0;
    const drawLoop = () => {
      if (!running) return;
      const canvas = previewCanvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        liveSceneCompositor.renderPreviewToTargetCanvas(ctx, 1280, 720, draftScene);
      }
      rafId = requestAnimationFrame(drawLoop);
    };
    rafId = requestAnimationFrame(drawLoop);
    return () => {
      running = false;
      cancelAnimationFrame(rafId);
    };
  }, [draftScene]);

  const updateLayer = (layerId: string, updater: (prev: LiveSceneLayer) => LiveSceneLayer) => {
    setDraftScene((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => (l.id === layerId ? updater(l) : l)),
    }));
  };

  const recordChromaSnapshot = (
    layer: LiveSceneLayer,
    label: string,
    debounceKey?: string
  ) => {
    const now = Date.now();
    const key = `${layer.id}:${debounceKey || label}`;
    if (
      !debounceKey ||
      lastHistoryPushRef.current.key !== key ||
      now - lastHistoryPushRef.current.ts > 650
    ) {
      setChromaHistory((prev) =>
        pushChromaHistory(prev, {
          layerId: layer.id,
          chromaKey: cloneChromaKeyConfig(layer.chromaKey),
          label,
        })
      );
    }
    lastHistoryPushRef.current = { key, ts: now };
  };

  const handleUndoChroma = (layerId?: string) => {
    setChromaHistory((prevStack) => {
      const { entry, nextStack } = popChromaHistory(prevStack, layerId);
      if (!entry) return prevStack;
      updateLayer(entry.layerId, (prev) => ({
        ...prev,
        chromaKey: cloneChromaKeyConfig(entry.chromaKey),
      }));
      return nextStack;
    });
  };

  const handleResetChromaField = (layer: LiveSceneLayer, field: ChromaFieldResetKey) => {
    recordChromaSnapshot(layer, `Reset ${field}`);
    updateLayer(layer.id, (prev) => ({
      ...prev,
      chromaKey: resetChromaField(prev.chromaKey, field),
    }));
  };

  const handleAddSource = (type: LiveSceneLayerType) => {
    const maxZ = draftScene.layers.reduce((m, l) => Math.max(m, l.zIndex ?? 0), -1);
    const created = createDefaultSceneLayer(type, {
      zIndex: maxZ + 1,
      deviceId: type === 'camera' ? videoDevices[0]?.deviceId : undefined,
    });
    setDraftScene((prev) => ({
      ...prev,
      layers: [...prev.layers, created],
    }));
    setSelectedLayerId(created.id);
    if (type === 'call') {
      void liveSceneCompositor.triggerLayerScreenOrCallCapture(created.id, 'call', true);
    }
  };

  const handleDeleteSource = (layerId: string) => {
    setDraftScene((prev) => {
      const remaining = prev.layers.filter((l) => l.id !== layerId);
      const reindexed = remaining.map((l, idx) => ({ ...l, zIndex: idx }));
      if (selectedLayerId === layerId) {
        setSelectedLayerId(reindexed[reindexed.length - 1]?.id || '');
      }
      return { ...prev, layers: reindexed };
    });
  };

  const handleReorder = (layerId: string, action: SceneZOrderAction) => {
    setDraftScene((prev) => ({
      ...prev,
      layers: reorderSceneLayer(prev.layers, layerId, action),
    }));
  };

  const handleUploadLayerFiles = async (
    layerId: string,
    files: FileList | null,
    targetType: 'video' | 'image' | 'slideshow'
  ) => {
    if (!files || files.length === 0) return;
    setUploadingMedia(true);
    try {
      const items: LiveSceneMediaItem[] = [];
      for (let idx = 0; idx < files.length; idx++) {
        const f = files[idx];
        const blobUrl = URL.createObjectURL(f);
        let finalUrl = blobUrl;
        try {
          const uploaded = await uploadMediaFileToBackend(f);
          if (uploaded?.url) finalUrl = uploaded.url;
        } catch {}
        items.push({
          id: `item-${Date.now()}-${idx}`,
          title: f.name,
          fileName: f.name,
          url: finalUrl,
          mediaType: targetType === 'video' ? 'video' : 'image',
          durationSec: 15,
        });
      }

      updateLayer(layerId, (prev) => {
        if (targetType === 'image') {
          return {
            ...prev,
            mediaUrl: items[0]?.url || prev.mediaUrl,
            playlistItems: items.slice(0, 1),
          };
        }
        return {
          ...prev,
          mediaUrl: prev.mediaUrl || items[0]?.url,
          playlistItems: [...(prev.playlistItems || []), ...items],
        };
      });
    } finally {
      setUploadingMedia(false);
    }
  };

  // Pointer drag / resize on interactive 16:9 stage
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      const box = stageWrapperRef.current?.getBoundingClientRect();
      if (!drag || !box || box.width <= 0 || box.height <= 0) return;
      const scaleX = 1920 / box.width;
      const scaleY = 1080 / box.height;
      const dx = Math.round((e.clientX - drag.startClientX) * scaleX);
      const dy = Math.round((e.clientY - drag.startClientY) * scaleY);

      updateLayer(drag.layerId, (prev) => {
        if (drag.mode === 'move') {
          return {
            ...prev,
            x: Math.max(-1600, Math.min(1880, drag.origX + dx)),
            y: Math.max(-900, Math.min(1040, drag.origY + dy)),
          };
        }
        return {
          ...prev,
          width: Math.max(80, Math.min(1920, drag.origW + dx)),
          height: Math.max(60, Math.min(1080, drag.origH + dy)),
        };
      });
    };
    const onPointerUp = () => {
      dragStateRef.current = null;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!eyedropperActive || !selectedLayer) return;
    const box = stageWrapperRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return;
    const canvasX = ((e.clientX - box.left) / box.width) * 1920;
    const canvasY = ((e.clientY - box.top) / box.height) * 1080;
    const pickedHex = liveSceneCompositor.sampleLayerColorAtCanvasPoint(
      selectedLayer,
      canvasX,
      canvasY,
      true
    );
    if (pickedHex) {
      recordChromaSnapshot(selectedLayer, 'Eyedropper Color');
      updateLayer(selectedLayer.id, (prev) => ({
        ...prev,
        chromaKey: {
          ...DEFAULT_CHROMA_KEY_CONFIG,
          ...(prev.chromaKey || {}),
          enabled: true,
          mode: 'color',
          color: pickedHex,
        },
      }));
    }
    setEyedropperActive(false);
  };

  const handleSaveAndTelecastClick = () => {
    const finalConfig: LiveSceneConfig = {
      ...draftScene,
      cgOverlayMode: cgMode,
      updatedAt: Date.now(),
    };
    liveSceneCompositor.setConfig(finalConfig);
    onSaveAndTelecast(finalConfig, cgMode);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const safeBrowserUrl =
    selectedLayer?.type === 'browser'
      ? sanitizeHttpBrowserUrl(selectedLayer.browserUrl || '')
      : '';

  return (
    <div className="fixed inset-0 z-[120] bg-black/90 flex items-center justify-center p-3 font-sans text-white">
      <div className="bg-[#090d16] border border-[#24314a] rounded-xl w-full max-w-[1440px] max-h-[94vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-4 py-2.5 bg-[#0f1624] border-b border-[#1e293d] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/50 flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <div className="text-xs font-black tracking-wide uppercase text-white flex items-center gap-2">
                <span>LIVE CAMERA + CHROMA KEY &amp; CG SCENE STUDIO</span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-600/80 text-[10px] font-mono">
                  1920×1080 COMPOSITOR
                </span>
              </div>
              <div className="text-[11px] text-slate-400">
                Mix Camera, Video Loop, Image, Slideshow, Browser &amp; Call/Window with Crop (T/B/L/R), Z-Order &amp; Color / AI Chroma Key
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={cgMode}
              onChange={(e) => setCgMode(e.target.value as LiveOverlayMode)}
              className="bg-[#070b12] border border-[#2b3954] rounded-lg px-2.5 py-1.5 text-xs font-bold text-amber-300"
              title="CG Overlay Mode on Live Telecast"
            >
              <option value="all">CG: Show All (Logos, Tickers, L-Shape, Clock)</option>
              <option value="logo_clock_only">CG: Logos + Clock Only</option>
              <option value="clean">CG: Clean Telecast (Scene Only)</option>
            </select>

            <button
              type="button"
              onClick={handleSaveAndTelecastClick}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center gap-1.5 shadow-lg cursor-pointer"
            >
              {savedNotice ? <Check className="w-4 h-4" /> : <Radio className="w-4 h-4" />}
              <span>{savedNotice ? 'TELECASTING LIVE!' : 'Save & Telecast Live'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-[#161f32] hover:bg-[#23314d] text-slate-300 hover:text-white cursor-pointer"
              title="Close Scene Studio"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 3-Column Studio Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* LEFT: UNIFIED SOURCES & Z-ORDER */}
          <div className="lg:col-span-3 border-r border-[#1c263b] bg-[#0b101b] flex flex-col min-h-0 overflow-hidden">
            <div className="p-2.5 border-b border-[#1c263b] space-y-2 shrink-0">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                <span>Add Scene Input Source</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => handleAddSource('camera')}
                  className="px-2 py-1.5 rounded bg-[#121a2b] hover:bg-amber-950/70 border border-[#24324d] hover:border-amber-400/60 flex items-center gap-1 cursor-pointer"
                >
                  <Video className="w-3 h-3 text-amber-400" /> Camera
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSource('video')}
                  className="px-2 py-1.5 rounded bg-[#121a2b] hover:bg-sky-950/70 border border-[#24324d] hover:border-sky-400/60 flex items-center gap-1 cursor-pointer"
                >
                  <Film className="w-3 h-3 text-sky-400" /> Video
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSource('image')}
                  className="px-2 py-1.5 rounded bg-[#121a2b] hover:bg-purple-950/70 border border-[#24324d] hover:border-purple-400/60 flex items-center gap-1 cursor-pointer"
                >
                  <ImageIcon className="w-3 h-3 text-purple-400" /> Image
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSource('slideshow')}
                  className="px-2 py-1.5 rounded bg-[#121a2b] hover:bg-pink-950/70 border border-[#24324d] hover:border-pink-400/60 flex items-center gap-1 cursor-pointer"
                >
                  <Images className="w-3 h-3 text-pink-400" /> Slide
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSource('browser')}
                  className="px-2 py-1.5 rounded bg-[#121a2b] hover:bg-cyan-950/70 border border-[#24324d] hover:border-cyan-400/60 flex items-center gap-1 cursor-pointer"
                >
                  <Globe className="w-3 h-3 text-cyan-400" /> Browser
                </button>
                <button
                  type="button"
                  onClick={() => handleAddSource('call')}
                  className="px-2 py-1.5 rounded bg-[#121a2b] hover:bg-emerald-950/70 border border-[#24324d] hover:border-emerald-400/60 flex items-center gap-1 cursor-pointer"
                >
                  <PhoneCall className="w-3 h-3 text-emerald-400" /> Call
                </button>
              </div>
            </div>

            {/* Z-Order Controls (Front/Top -> Back/Bottom) */}
            <div className="px-2.5 py-2 border-b border-[#1c263b] bg-[#0d1320] flex flex-wrap items-center justify-between gap-1 shrink-0">
              <span className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1">
                <Layers className="w-3 h-3 text-sky-400" /> Layer Order
              </span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { op: 'top', label: 'Top', icon: <ChevronsUp className="w-3 h-3" /> },
                    { op: 'front', label: 'Front', icon: null },
                    { op: 'up', label: 'Up', icon: <ArrowUp className="w-3 h-3" /> },
                    { op: 'down', label: 'Down', icon: <ArrowDown className="w-3 h-3" /> },
                    { op: 'back', label: 'Back', icon: null },
                    { op: 'bottom', label: 'Bottom', icon: <ChevronsDown className="w-3 h-3" /> },
                  ] as const
                ).map((btn) => (
                  <button
                    key={btn.op}
                    type="button"
                    disabled={!selectedLayer}
                    onClick={() => selectedLayer && handleReorder(selectedLayer.id, btn.op)}
                    className="px-1.5 py-1 rounded bg-[#141d30] hover:bg-[#1f2d4a] disabled:opacity-40 text-[10px] font-bold text-slate-200 flex items-center gap-0.5 cursor-pointer"
                    title={`Move Layer ${btn.label}`}
                  >
                    {btn.icon}
                    <span>{btn.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Sources List (All Inputs in One Side with Icon, Eye, Settings, Close X) */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {sortedLayersTopFirst.length === 0 ? (
                <div className="text-center text-xs text-slate-500 py-8">
                  No sources added yet. Click any input button above.
                </div>
              ) : (
                sortedLayersTopFirst.map((layer, displayIdx) => {
                  const isSel = selectedLayer?.id === layer.id;
                  const isBottomMost = (layer.zIndex ?? 0) === 0;
                  return (
                    <div
                      key={layer.id}
                      onClick={() => setSelectedLayerId(layer.id)}
                      className={`p-2 rounded-lg border flex items-center gap-2 cursor-pointer transition text-xs ${
                        isSel
                          ? 'bg-sky-950/60 border-sky-400 shadow'
                          : 'bg-[#101624] border-[#1f293d] hover:border-[#324366]'
                      }`}
                    >
                      {getLayerIcon(layer.type)}
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{layer.name}</span>
                          {layer.chromaKey?.enabled && (
                            <span className="px-1 rounded bg-emerald-600/70 text-[9px] font-mono shrink-0">
                              {layer.chromaKey.mode === 'ai' ? 'AI KEY' : 'CHROMA'}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 flex items-center gap-1.5">
                          <span>#{displayIdx + 1}</span>
                          <span>•</span>
                          <span>{isBottomMost ? 'BG' : 'FG'}</span>
                          <span>•</span>
                          <span>
                            {layer.width}×{layer.height}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateLayer(layer.id, (prev) => ({ ...prev, enabled: !prev.enabled }));
                        }}
                        className={`p-1 rounded cursor-pointer ${
                          layer.enabled !== false
                            ? 'text-emerald-400 hover:bg-emerald-950/60'
                            : 'text-slate-500 hover:bg-slate-800'
                        }`}
                        title={layer.enabled !== false ? 'Hide Layer' : 'Show Layer'}
                      >
                        {layer.enabled !== false ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {(layer.type === 'camera' || layer.type === 'video' || layer.type === 'call') && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateLayer(layer.id, (prev) => ({ ...prev, muted: !prev.muted }));
                          }}
                          className={`p-1 rounded cursor-pointer ${
                            layer.muted !== false
                              ? 'text-rose-400 hover:bg-rose-950/60'
                              : 'text-sky-400 hover:bg-sky-950/60'
                          }`}
                          title={layer.muted !== false ? 'Unmute Source' : 'Mute Source'}
                        >
                          {layer.muted !== false ? (
                            <VolumeX className="w-3.5 h-3.5" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedLayerId(layer.id);
                        }}
                        className="p-1 rounded text-slate-300 hover:text-white hover:bg-[#1a253c] cursor-pointer"
                        title="Configure Layer"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteSource(layer.id);
                        }}
                        className="p-1 rounded text-rose-400 hover:text-rose-200 hover:bg-rose-950/70 cursor-pointer"
                        title="Remove Source (X)"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* CENTER: 16:9 COMPOSITE STAGE PREVIEW WITH DRAG/RESIZE & EYEDROPPER */}
          <div className="lg:col-span-5 bg-[#05080f] p-3 flex flex-col justify-between gap-2.5 overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 text-emerald-400" />
                <span>LIVE 16:9 COMPOSITE STAGE (DRAG TO MOVE • CORNER TO RESIZE)</span>
              </div>
              {eyedropperActive && (
                <span className="px-2 py-0.5 rounded bg-amber-500 text-black text-[10px] font-black animate-pulse">
                  CLICK ON STAGE TO PICK KEY COLOR
                </span>
              )}
            </div>

            {/* 16:9 Canvas + Interactive Bounding Box Overlay */}
            <div
              ref={stageWrapperRef}
              onClick={handleStageClick}
              className={`relative w-full aspect-video bg-black rounded-lg border-2 border-[#23324d] overflow-hidden shadow-2xl ${
                eyedropperActive ? 'cursor-crosshair' : 'cursor-default'
              }`}
            >
              <canvas
                ref={previewCanvasRef}
                width={1280}
                height={720}
                className="w-full h-full block object-contain pointer-events-none"
              />

              {selectedLayer && !eyedropperActive && (
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragStateRef.current = {
                      mode: 'move',
                      layerId: selectedLayer.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: selectedLayer.x,
                      origY: selectedLayer.y,
                      origW: selectedLayer.width,
                      origH: selectedLayer.height,
                    };
                  }}
                  style={{
                    left: `${(selectedLayer.x / 1920) * 100}%`,
                    top: `${(selectedLayer.y / 1080) * 100}%`,
                    width: `${(selectedLayer.width / 1920) * 100}%`,
                    height: `${(selectedLayer.height / 1080) * 100}%`,
                  }}
                  className="absolute border-2 border-dashed border-amber-400 bg-amber-400/5 cursor-move"
                >
                  <span className="px-1.5 py-0.5 bg-amber-400 text-black text-[9px] font-black uppercase rounded-br">
                    {selectedLayer.name}
                  </span>
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragStateRef.current = {
                        mode: 'resize',
                        layerId: selectedLayer.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: selectedLayer.x,
                        origY: selectedLayer.y,
                        origW: selectedLayer.width,
                        origH: selectedLayer.height,
                      };
                    }}
                    className="absolute -right-1.5 -bottom-1.5 w-4 h-4 rounded-sm bg-amber-400 border border-black cursor-nwse-resize"
                    title="Drag to resize layer"
                  />
                </div>
              )}
            </div>

            {/* Quick Stage Layout Presets + Stage Background Color */}
            <div className="space-y-2">
              {selectedLayer && (
                <div className="bg-[#0b111e] border border-[#1d283f] rounded-lg p-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-400 font-bold mr-1">Quick Fit:</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateLayer(selectedLayer.id, (prev) => ({
                        ...prev,
                        x: 0,
                        y: 0,
                        width: 1920,
                        height: 1080,
                      }))
                    }
                    className="px-2 py-1 rounded bg-[#141e33] hover:bg-[#1e2d4d] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3 text-sky-400" /> Full 1920×1080
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateLayer(selectedLayer.id, (prev) => ({
                        ...prev,
                        x: 0,
                        y: 0,
                        width: 1920,
                        height: 1080,
                      }));
                      handleReorder(selectedLayer.id, 'bottom');
                    }}
                    className="px-2 py-1 rounded bg-[#141e33] hover:bg-[#1e2d4d] font-bold text-purple-300 cursor-pointer"
                  >
                    Make Background
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateLayer(selectedLayer.id, (prev) => ({
                        ...prev,
                        x: 1260,
                        y: 50,
                        width: 610,
                        height: 343,
                      }))
                    }
                    className="px-2 py-1 rounded bg-[#141e33] hover:bg-[#1e2d4d] font-bold cursor-pointer"
                  >
                    PIP Top-Right
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateLayer(selectedLayer.id, (prev) => ({
                        ...prev,
                        x: 1260,
                        y: 660,
                        width: 610,
                        height: 343,
                      }))
                    }
                    className="px-2 py-1 rounded bg-[#141e33] hover:bg-[#1e2d4d] font-bold cursor-pointer"
                  >
                    PIP Bottom-Right
                  </button>
                </div>
              )}

              <div className="bg-[#0b111e] border border-[#1d283f] rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 font-bold text-slate-300">
                  <Palette className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Stage Background Color:</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="color"
                    aria-label="Stage Background Color"
                    value={draftScene.backgroundColor || '#04070d'}
                    onChange={(e) =>
                      setDraftScene((prev) => ({
                        ...prev,
                        backgroundColor: e.target.value,
                      }))
                    }
                    className="w-7 h-6 rounded bg-transparent border border-[#2b3954] cursor-pointer"
                  />
                  {[
                    { label: 'Studio', color: '#04070d' },
                    { label: 'Black', color: '#000000' },
                    { label: 'Green', color: '#00b140' },
                    { label: 'Blue', color: '#0047bb' },
                    { label: 'White', color: '#ffffff' },
                  ].map((sw) => (
                    <button
                      key={sw.color}
                      type="button"
                      onClick={() =>
                        setDraftScene((prev) => ({
                          ...prev,
                          backgroundColor: sw.color,
                        }))
                      }
                      style={{ backgroundColor: sw.color }}
                      className={`w-5 h-5 rounded border cursor-pointer ${
                        (draftScene.backgroundColor || '#04070d').toLowerCase() === sw.color
                          ? 'border-amber-400 ring-1 ring-amber-400'
                          : 'border-white/40'
                      }`}
                      title={`Stage Background: ${sw.label}`}
                    />
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setDraftScene((prev) => ({
                        ...prev,
                        backgroundColor: '#04070d',
                      }))
                    }
                    className="px-2 py-0.5 rounded bg-[#141e33] hover:bg-[#1e2d4d] text-[10px] text-slate-300 font-bold cursor-pointer"
                  >
                    Reset BG
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: PER-LAYER SOURCE, CROP (T/B/L/R), TRANSFORM & CHROMA/AI KEY INSPECTOR */}
          <div className="lg:col-span-4 border-l border-[#1c263b] bg-[#0b101b] overflow-y-auto p-3 space-y-3 text-xs">
            {!selectedLayer ? (
              <div className="text-center text-slate-500 py-12">
                Select a source on the left to adjust Crop, Chroma Key, Audio, or Size.
              </div>
            ) : (
              <>
                {/* Layer Name */}
                <div className="bg-[#101624] border border-[#202b40] rounded-lg p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-black text-amber-300 uppercase text-[11px]">
                      {getLayerIcon(selectedLayer.type)}
                      <span>{selectedLayer.type.toUpperCase()} SOURCE SETTINGS</span>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={selectedLayer.name}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, (prev) => ({ ...prev, name: e.target.value }))
                    }
                    className="w-full bg-[#070a10] border border-[#283652] rounded px-2.5 py-1.5 text-xs font-bold text-white"
                  />

                  {/* Camera Device Picker */}
                  {selectedLayer.type === 'camera' && (
                    <div className="flex items-center gap-1.5 pt-1">
                      <select
                        value={selectedLayer.deviceId || ''}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, (prev) => ({
                            ...prev,
                            deviceId: e.target.value || undefined,
                          }))
                        }
                        className="flex-1 bg-[#070a10] border border-[#283652] rounded px-2 py-1.5 text-xs"
                      >
                        <option value="">Default System Camera / USB HDMI Card</option>
                        {videoDevices.map((d, idx) => (
                          <option key={d.deviceId || idx} value={d.deviceId}>
                            {d.label || `USB HDMI / Camera ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={refreshDevices}
                        className="p-1.5 rounded bg-[#162036] hover:bg-[#223152] cursor-pointer"
                        title="Refresh Cameras"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Video / Image / Slideshow Uploads & Playlist */}
                  {(selectedLayer.type === 'video' ||
                    selectedLayer.type === 'image' ||
                    selectedLayer.type === 'slideshow') && (
                    <div className="space-y-2 pt-1">
                      <label className="w-full py-2 px-3 rounded-lg bg-sky-700 hover:bg-sky-600 text-white font-bold text-center flex items-center justify-center gap-1.5 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {uploadingMedia
                            ? 'Uploading...'
                            : selectedLayer.type === 'video'
                            ? 'Add Video(s) to Layer Playlist'
                            : selectedLayer.type === 'slideshow'
                            ? 'Add Slideshow Images'
                            : 'Choose Background / Graphic Image'}
                        </span>
                        <input
                          type="file"
                          multiple={selectedLayer.type !== 'image'}
                          accept={
                            selectedLayer.type === 'video'
                              ? 'video/*,.mp4,.mpg,.mpeg,.avi,.mkv,.mov,.ts,.flv,.wmv,.webm'
                              : 'image/*'
                          }
                          onChange={(e) =>
                            handleUploadLayerFiles(
                              selectedLayer.id,
                              e.target.files,
                              selectedLayer.type as 'video' | 'image' | 'slideshow'
                            )
                          }
                          className="hidden"
                        />
                      </label>

                      {selectedLayer.type === 'video' && (
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <label className="flex items-center gap-1.5 font-bold text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selectedLayer.loop !== false}
                              onChange={(e) =>
                                updateLayer(selectedLayer.id, (prev) => ({
                                  ...prev,
                                  loop: e.target.checked,
                                }))
                              }
                            />
                            <span>Loop Video Playlist</span>
                          </label>
                          <div className="flex items-center gap-1">
                            <span className="text-slate-400">Vol</span>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={selectedLayer.volume ?? 100}
                              onChange={(e) =>
                                updateLayer(selectedLayer.id, (prev) => ({
                                  ...prev,
                                  volume: Number(e.target.value),
                                  muted: false,
                                }))
                              }
                              className="w-20 accent-sky-400"
                            />
                          </div>
                        </div>
                      )}

                      {selectedLayer.type === 'slideshow' && (
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-300 font-bold">Slide Interval (sec):</span>
                          <input
                            type="number"
                            min={1}
                            max={120}
                            value={selectedLayer.intervalSec || 5}
                            onChange={(e) =>
                              updateLayer(selectedLayer.id, (prev) => ({
                                ...prev,
                                intervalSec: Math.max(1, Number(e.target.value) || 5),
                              }))
                            }
                            className="w-16 bg-[#070a10] border border-[#283652] rounded px-2 py-1 text-center font-mono"
                          />
                        </div>
                      )}

                      {(selectedLayer.playlistItems || []).length > 0 && (
                        <div className="max-h-24 overflow-y-auto divide-y divide-[#1a2336] border border-[#1e2940] rounded bg-[#070a11]">
                          {(selectedLayer.playlistItems || []).map((item, idx) => (
                            <div
                              key={item.id}
                              className="px-2 py-1 flex items-center justify-between gap-2 text-[10px]"
                            >
                              <span className="truncate text-slate-200">
                                {idx + 1}. {item.title}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateLayer(selectedLayer.id, (prev) => ({
                                    ...prev,
                                    playlistItems: (prev.playlistItems || []).filter(
                                      (it) => it.id !== item.id
                                    ),
                                  }))
                                }
                                className="text-rose-400 hover:text-rose-200 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Browser Source */}
                  {selectedLayer.type === 'browser' && (
                    <div className="space-y-2 pt-1">
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={browserDraftUrl}
                          onChange={(e) => setBrowserDraftUrl(e.target.value)}
                          placeholder="https://scorecard.example.com"
                          className="flex-1 bg-[#070a10] border border-[#283652] rounded px-2 py-1.5 text-[11px] font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const safe = sanitizeHttpBrowserUrl(browserDraftUrl);
                            if (safe) {
                              setBrowserDraftUrl(safe);
                              updateLayer(selectedLayer.id, (prev) => ({
                                ...prev,
                                browserUrl: safe,
                              }));
                            }
                          }}
                          className="px-2.5 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-[11px] cursor-pointer"
                        >
                          Load URL
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          liveSceneCompositor.triggerLayerScreenOrCallCapture(
                            selectedLayer.id,
                            'browser',
                            true
                          )
                        }
                        className="w-full py-1.5 rounded bg-[#142238] hover:bg-[#1d3152] border border-cyan-500/40 text-cyan-200 font-bold text-[11px] cursor-pointer"
                      >
                        Capture Live Browser Tab for Broadcast Output
                      </button>
                      {safeBrowserUrl && (
                        <div className="h-24 rounded overflow-hidden border border-[#24324d] bg-black">
                          <iframe
                            src={safeBrowserUrl}
                            sandbox="allow-scripts allow-same-origin"
                            referrerPolicy="no-referrer"
                            title={selectedLayer.name}
                            className="w-full h-full border-0 pointer-events-none"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Call / Window Capture */}
                  {selectedLayer.type === 'call' && (
                    <button
                      type="button"
                      onClick={() =>
                        liveSceneCompositor.triggerLayerScreenOrCallCapture(
                          selectedLayer.id,
                          'call',
                          true
                        )
                      }
                      className="w-full py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      <span>Share Live Call / App Window</span>
                    </button>
                  )}
                </div>

                {/* Transform (X / Y / W / H / Opacity / Fit) */}
                <div className="bg-[#101624] border border-[#202b40] rounded-lg p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-black text-sky-300 uppercase">
                    <span>Position, Size &amp; Opacity</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateLayer(selectedLayer.id, (prev) => ({
                            ...prev,
                            x: 0,
                            y: 0,
                            width: 1920,
                            height: 1080,
                            opacity: 1,
                            fitMode: 'cover',
                          }))
                        }
                        className="text-[10px] font-semibold text-slate-400 hover:text-white underline cursor-pointer normal-case"
                      >
                        Reset
                      </button>
                      <select
                        value={selectedLayer.fitMode || 'cover'}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, (prev) => ({
                            ...prev,
                            fitMode: e.target.value as 'cover' | 'contain',
                          }))
                        }
                        className="bg-[#070a10] border border-[#283652] rounded px-1.5 py-0.5 text-[10px]"
                      >
                        <option value="cover">Fill Box</option>
                        <option value="contain">Fit Aspect</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono">
                    {(
                      [
                        { key: 'x', label: 'X' },
                        { key: 'y', label: 'Y' },
                        { key: 'width', label: 'W' },
                        { key: 'height', label: 'H' },
                      ] as const
                    ).map((f) => (
                      <label key={f.key} className="space-y-0.5">
                        <span className="text-slate-400">{f.label}</span>
                        <input
                          type="number"
                          value={Math.round(selectedLayer[f.key])}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, (prev) => ({
                              ...prev,
                              [f.key]: Number(e.target.value) || 0,
                            }))
                          }
                          className="w-full bg-[#070a10] border border-[#283652] rounded px-1.5 py-1 text-white"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="text-slate-400 font-bold w-16">Opacity:</span>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={Math.round((selectedLayer.opacity ?? 1) * 100)}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, (prev) => ({
                          ...prev,
                          opacity: Number(e.target.value) / 100,
                        }))
                      }
                      className="flex-1 accent-sky-400"
                    />
                    <span className="font-mono w-9 text-right">
                      {Math.round((selectedLayer.opacity ?? 1) * 100)}%
                    </span>
                  </div>
                </div>

                {/* CROP (Top / Bottom / Left / Right — Works for ALL Layer Sources) */}
                <div className="bg-[#101624] border border-[#202b40] rounded-lg p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-[11px] font-black text-purple-300 uppercase">
                      <Crop className="w-3.5 h-3.5" />
                      <span>Crop Edges (Top / Bottom / Left / Right)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateLayer(selectedLayer.id, (prev) => ({
                          ...prev,
                          cropTop: 0,
                          cropBottom: 0,
                          cropLeft: 0,
                          cropRight: 0,
                        }))
                      }
                      className="text-[10px] text-slate-400 hover:text-white underline cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[10px]">
                    {(
                      [
                        { key: 'cropTop', label: 'Top %' },
                        { key: 'cropBottom', label: 'Bottom %' },
                        { key: 'cropLeft', label: 'Left %' },
                        { key: 'cropRight', label: 'Right %' },
                      ] as const
                    ).map((c) => (
                      <div key={c.key} className="space-y-0.5">
                        <div className="flex justify-between text-slate-300">
                          <span>{c.label}</span>
                          <span className="font-mono">{selectedLayer[c.key] || 0}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={45}
                          value={selectedLayer[c.key] || 0}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, (prev) => ({
                              ...prev,
                              [c.key]: clampCropPct(Number(e.target.value)),
                            }))
                          }
                          className="w-full accent-purple-400"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* OBS CHROMA KEY FILTER + AI CHROMA CUTOUT */}
                {(() => {
                  const ck = normalizeObsChromaKeyConfig(selectedLayer.chromaKey);
                  const activeColorType: ChromaKeyColorType =
                    ck.keyColorType || inferChromaKeyColorType(ck.color);
                  const patchChroma = (
                    label: string,
                    patch: Partial<typeof ck>,
                    debounceKey?: string
                  ) => {
                    recordChromaSnapshot(selectedLayer, label, debounceKey);
                    updateLayer(selectedLayer.id, (prev) => ({
                      ...prev,
                      chromaKey: {
                        ...normalizeObsChromaKeyConfig(prev.chromaKey),
                        ...patch,
                        obsScale: true,
                      },
                    }));
                  };

                  return (
                    <div className="bg-[#101624] border-2 border-emerald-500/40 rounded-lg p-2.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-black text-emerald-300 uppercase">
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Chroma Key Filter &amp; AI Cutout</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={!chromaHistory.some((h) => h.layerId === selectedLayer.id)}
                            onClick={() => handleUndoChroma(selectedLayer.id)}
                            className="px-2 py-0.5 rounded bg-[#182236] hover:bg-[#23324f] disabled:opacity-40 text-amber-300 font-bold text-[10px] flex items-center gap-1 cursor-pointer"
                            title="Undo / Back to previous chroma color & settings"
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>
                              Undo ({chromaHistory.filter((h) => h.layerId === selectedLayer.id).length})
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResetChromaField(selectedLayer, 'all')}
                            className="px-2 py-0.5 rounded bg-[#182236] hover:bg-rose-950/70 text-slate-300 hover:text-rose-200 font-bold text-[10px] flex items-center gap-1 cursor-pointer"
                            title="Reset all Chroma Key Filter values to OBS Defaults (400 / 80 / 100 / 1.0000)"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Defaults</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => patchChroma('Toggle Key', { enabled: !ck.enabled })}
                            className={`px-2.5 py-0.5 rounded font-black text-[10px] cursor-pointer ${
                              ck.enabled
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {ck.enabled ? 'KEY: ON' : 'KEY: OFF'}
                          </button>
                        </div>
                      </div>

                      {/* Mode Toggle: OBS Color Chroma vs Crystal-Clear AI Cutout */}
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => patchChroma('Mode: Color', { enabled: true, mode: 'color' })}
                          className={`py-1.5 rounded font-bold text-[11px] cursor-pointer border ${
                            (ck.mode || 'color') === 'color'
                              ? 'bg-emerald-950 border-emerald-400 text-emerald-200'
                              : 'bg-[#070a10] border-[#24304a] text-slate-400'
                          }`}
                        >
                          Chroma Key (OBS Filter)
                        </button>
                        <button
                          type="button"
                          onClick={() => patchChroma('Mode: AI', { enabled: true, mode: 'ai' })}
                          className={`py-1.5 rounded font-bold text-[11px] cursor-pointer border flex items-center justify-center gap-1 ${
                            ck.mode === 'ai'
                              ? 'bg-indigo-950 border-indigo-400 text-indigo-200'
                              : 'bg-[#070a10] border-[#24304a] text-slate-400'
                          }`}
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>AI Auto Chroma</span>
                        </button>
                      </div>

                      {(ck.mode || 'color') === 'color' ? (
                        <div className="space-y-2 text-[10px]">
                          {/* OBS Key Color Type Selector */}
                          <div className="bg-[#090d16] border border-[#1f293d] rounded p-2 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-300 font-bold">Key Color Type</span>
                              <select
                                aria-label="Key Color Type"
                                value={activeColorType}
                                onChange={(e) => {
                                  const nextType = e.target.value as ChromaKeyColorType;
                                  const nextColor =
                                    nextType === 'custom'
                                      ? ck.color
                                      : OBS_CHROMA_KEY_COLORS[nextType];
                                  patchChroma(`Key Type: ${nextType}`, {
                                    enabled: true,
                                    mode: 'color',
                                    keyColorType: nextType,
                                    color: nextColor,
                                  });
                                }}
                                className="bg-[#121a2a] border border-[#2a3954] rounded px-2 py-1 text-white font-semibold"
                              >
                                <option value="green">Green</option>
                                <option value="blue">Blue</option>
                                <option value="magenta">Magenta</option>
                                <option value="custom">Custom</option>
                              </select>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <input
                                type="color"
                                aria-label="Chroma Key Color"
                                value={ck.color || '#00b140'}
                                onChange={(e) =>
                                  patchChroma(
                                    'Color Picker',
                                    {
                                      enabled: true,
                                      mode: 'color',
                                      keyColorType: inferChromaKeyColorType(e.target.value),
                                      color: e.target.value,
                                    },
                                    'color'
                                  )
                                }
                                className="w-8 h-7 rounded bg-transparent border border-[#2b3954] cursor-pointer"
                                title="Choose Any Key Color"
                              />
                              <input
                                type="text"
                                value={ck.color || '#00b140'}
                                onChange={(e) =>
                                  patchChroma(
                                    'Color Hex',
                                    {
                                      enabled: true,
                                      mode: 'color',
                                      keyColorType: inferChromaKeyColorType(e.target.value),
                                      color: e.target.value,
                                    },
                                    'color'
                                  )
                                }
                                className="w-20 bg-[#070a10] border border-[#283652] rounded px-1.5 py-1 text-[10px] font-mono text-white"
                              />
                              {CHROMA_PRESETS.map((p) => (
                                <button
                                  key={p.color}
                                  type="button"
                                  onClick={() =>
                                    patchChroma(`Preset ${p.label}`, {
                                      enabled: true,
                                      mode: 'color',
                                      keyColorType: inferChromaKeyColorType(p.color),
                                      color: p.color,
                                    })
                                  }
                                  style={{ backgroundColor: p.color }}
                                  className="w-5 h-5 rounded border border-white/40 cursor-pointer"
                                  title={`Preset: ${p.label}`}
                                />
                              ))}
                              <button
                                type="button"
                                onClick={() => setEyedropperActive((prev) => !prev)}
                                className={`ml-auto px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                                  eyedropperActive
                                    ? 'bg-amber-500 text-black'
                                    : 'bg-[#172338] hover:bg-[#233452] text-amber-300'
                                }`}
                                title="Pick key color directly from preview"
                              >
                                <Pipette className="w-3 h-3" />
                                <span>Pick Color</span>
                              </button>
                            </div>
                          </div>

                          {/* OBS Filter Numeric + Slider Parameters (1-1000 scale) */}
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-1.5">
                              <span className="w-28 text-slate-300 shrink-0">Similarity (1-1000)</span>
                              <input
                                type="range"
                                min={1}
                                max={1000}
                                value={Math.round(ck.similarity ?? 400)}
                                onChange={(e) =>
                                  patchChroma('Similarity', { similarity: Number(e.target.value) }, 'similarity')
                                }
                                className="flex-1 accent-emerald-400"
                              />
                              <input
                                type="number"
                                min={1}
                                max={1000}
                                value={Math.round(ck.similarity ?? 400)}
                                onChange={(e) =>
                                  patchChroma(
                                    'Similarity',
                                    { similarity: Math.max(1, Math.min(1000, Number(e.target.value) || 1)) },
                                    'similarity'
                                  )
                                }
                                className="w-14 bg-[#070a10] border border-[#283652] rounded px-1 py-0.5 text-right font-mono text-white"
                              />
                            </div>

                            <div className="flex items-center gap-1.5">
                              <span className="w-28 text-slate-300 shrink-0">Smoothness (1-1000)</span>
                              <input
                                type="range"
                                min={1}
                                max={1000}
                                value={Math.round(ck.smoothness ?? 80)}
                                onChange={(e) =>
                                  patchChroma('Smoothness', { smoothness: Number(e.target.value) }, 'smoothness')
                                }
                                className="flex-1 accent-emerald-400"
                              />
                              <input
                                type="number"
                                min={1}
                                max={1000}
                                value={Math.round(ck.smoothness ?? 80)}
                                onChange={(e) =>
                                  patchChroma(
                                    'Smoothness',
                                    { smoothness: Math.max(1, Math.min(1000, Number(e.target.value) || 1)) },
                                    'smoothness'
                                  )
                                }
                                className="w-14 bg-[#070a10] border border-[#283652] rounded px-1 py-0.5 text-right font-mono text-white"
                              />
                            </div>

                            <div className="flex items-center gap-1.5">
                              <span className="w-28 text-slate-300 shrink-0" title="Key Color Spill Reduction (1-1000)">
                                Spill Red. (1-1000)
                              </span>
                              <input
                                type="range"
                                min={1}
                                max={1000}
                                value={Math.round(ck.spill ?? 100)}
                                onChange={(e) =>
                                  patchChroma('Spill Reduction', { spill: Number(e.target.value) }, 'spill')
                                }
                                className="flex-1 accent-emerald-400"
                              />
                              <input
                                type="number"
                                min={1}
                                max={1000}
                                value={Math.round(ck.spill ?? 100)}
                                onChange={(e) =>
                                  patchChroma(
                                    'Spill Reduction',
                                    { spill: Math.max(1, Math.min(1000, Number(e.target.value) || 1)) },
                                    'spill'
                                  )
                                }
                                className="w-14 bg-[#070a10] border border-[#283652] rounded px-1 py-0.5 text-right font-mono text-white"
                              />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2 text-[10px]">
                          <div className="text-slate-300 leading-relaxed">
                            Crystal-Clear AI Cutout cleanly removes messy rooms or studio backdrops around presenters with sharp contour edges. Capture a clean background frame once for ultra-clean keying.
                          </div>
                          <div className="grid grid-cols-[1fr_auto] gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                aiChromaEngine.requestCaptureCleanBackground(`preview:${selectedLayer.id}`);
                                setAiBgFlash(true);
                                setTimeout(() => setAiBgFlash(false), 1200);
                              }}
                              className="py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
                            >
                              {aiBgFlash ? '✓ Background Reference Captured' : 'Capture Clean Background Plate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => aiChromaEngine.clearAiBackground(`preview:${selectedLayer.id}`)}
                              className="px-2 py-1.5 rounded bg-[#182236] hover:bg-[#23324f] text-slate-300 font-bold cursor-pointer"
                              title="Reset automatic background model"
                            >
                              Re-Auto
                            </button>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="w-24 text-slate-300">AI Sensitivity</span>
                            <input
                              type="range"
                              min={10}
                              max={95}
                              value={Math.round(ck.aiSensitivity ?? 62)}
                              onChange={(e) =>
                                patchChroma(
                                  'AI Sensitivity',
                                  { mode: 'ai', aiSensitivity: Number(e.target.value) },
                                  'aiSensitivity'
                                )
                              }
                              className="flex-1 accent-indigo-400"
                            />
                            <span className="w-8 text-right font-mono text-slate-300">
                              {Math.round(ck.aiSensitivity ?? 62)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="w-24 text-slate-300">Edge Sharpness</span>
                            <input
                              type="range"
                              min={5}
                              max={90}
                              value={Math.round(ck.aiEdgeFeather ?? 24)}
                              onChange={(e) =>
                                patchChroma(
                                  'Edge Feather',
                                  { mode: 'ai', aiEdgeFeather: Number(e.target.value) },
                                  'aiEdgeFeather'
                                )
                              }
                              className="flex-1 accent-indigo-400"
                            />
                            <span className="w-8 text-right font-mono text-slate-300">
                              {Math.round(ck.aiEdgeFeather ?? 24)}
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Shared OBS Tone & Key Opacity Filter Sliders (Opacity, Contrast, Brightness, Gamma) */}
                      <div className="pt-1.5 border-t border-[#1e2a40] space-y-1.5 text-[10px]">
                        <div className="flex items-center gap-1.5">
                          <span className="w-20 text-slate-300 shrink-0">Opacity</span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.01}
                            value={ck.opacity ?? 1}
                            onChange={(e) =>
                              patchChroma('Key Opacity', { opacity: Number(e.target.value) }, 'opacity')
                            }
                            className="flex-1 accent-sky-400"
                          />
                          <input
                            type="number"
                            min={0}
                            max={1}
                            step={0.01}
                            value={(ck.opacity ?? 1).toFixed(4)}
                            onChange={(e) =>
                              patchChroma(
                                'Key Opacity',
                                { opacity: Math.max(0, Math.min(1, Number(e.target.value) || 0)) },
                                'opacity'
                              )
                            }
                            className="w-16 bg-[#070a10] border border-[#283652] rounded px-1 py-0.5 text-right font-mono text-white"
                          />
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="w-20 text-slate-300 shrink-0">Contrast</span>
                          <input
                            type="range"
                            min={-2}
                            max={2}
                            step={0.01}
                            value={ck.contrast ?? 0}
                            onChange={(e) =>
                              patchChroma('Contrast', { contrast: Number(e.target.value) }, 'contrast')
                            }
                            className="flex-1 accent-sky-400"
                          />
                          <input
                            type="number"
                            min={-2}
                            max={2}
                            step={0.01}
                            value={(ck.contrast ?? 0).toFixed(4)}
                            onChange={(e) =>
                              patchChroma(
                                'Contrast',
                                { contrast: Math.max(-2, Math.min(2, Number(e.target.value) || 0)) },
                                'contrast'
                              )
                            }
                            className="w-16 bg-[#070a10] border border-[#283652] rounded px-1 py-0.5 text-right font-mono text-white"
                          />
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="w-20 text-slate-300 shrink-0">Brightness</span>
                          <input
                            type="range"
                            min={-1}
                            max={1}
                            step={0.01}
                            value={ck.brightness ?? 0}
                            onChange={(e) =>
                              patchChroma('Brightness', { brightness: Number(e.target.value) }, 'brightness')
                            }
                            className="flex-1 accent-sky-400"
                          />
                          <input
                            type="number"
                            min={-1}
                            max={1}
                            step={0.01}
                            value={(ck.brightness ?? 0).toFixed(4)}
                            onChange={(e) =>
                              patchChroma(
                                'Brightness',
                                { brightness: Math.max(-1, Math.min(1, Number(e.target.value) || 0)) },
                                'brightness'
                              )
                            }
                            className="w-16 bg-[#070a10] border border-[#283652] rounded px-1 py-0.5 text-right font-mono text-white"
                          />
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="w-20 text-slate-300 shrink-0">Gamma</span>
                          <input
                            type="range"
                            min={-1}
                            max={1}
                            step={0.01}
                            value={ck.gamma ?? 0}
                            onChange={(e) =>
                              patchChroma('Gamma', { gamma: Number(e.target.value) }, 'gamma')
                            }
                            className="flex-1 accent-sky-400"
                          />
                          <input
                            type="number"
                            min={-1}
                            max={1}
                            step={0.01}
                            value={(ck.gamma ?? 0).toFixed(2)}
                            onChange={(e) =>
                              patchChroma(
                                'Gamma',
                                { gamma: Math.max(-1, Math.min(1, Number(e.target.value) || 0)) },
                                'gamma'
                              )
                            }
                            className="w-16 bg-[#070a10] border border-[#283652] rounded px-1 py-0.5 text-right font-mono text-white"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

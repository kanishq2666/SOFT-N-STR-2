import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  ChevronsDown,
  ChevronsUp,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  Film,
  FlipHorizontal,
  FlipVertical,
  Grid,
  Image as ImageIcon,
  Images,
  Layers,
  Lock,
  MapPin,
  Palette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shapes,
  Sparkles,
  Square,
  Trash2,
  Type,
  Unlock,
  Upload,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import type {
  NewsCardCgLayer,
  NewsCardCgLayerBinding,
  NewsCardCgLayerType,
  NewsCardCustomCgTemplate,
  NewsCardItem,
  NewsCardTextEffect,
  NewsCardVectorPattern,
  TVChannel,
} from '../types/playout';
import {
  NEWS_CARD_6_COLOR_PRESETS,
  NEWS_CARD_TEXT_EFFECTS,
  NEWS_CARD_VECTOR_PATTERNS,
  createDefaultNewsCard,
  createStarterCustomCgTemplates,
  exportNewsCgTemplateJson,
  loadLocalSavedNewsCgTemplates,
  mergeNewsCgTemplateLists,
  normalizeImportedNewsCgTemplate,
  renderNewsCardFrame,
  resolveActiveNewsCardMedia,
  saveLocalSavedNewsCgTemplates,
} from '../utils/newsCardEngine';
import { useSystemFonts } from '../utils/systemFonts';
import { liveSceneCompositor } from '../services/liveSceneCompositor';
import { saveMediaToOfflineVault } from '../services/offlineMediaVault';
import {
  ALL_CG_MEDIA_ACCEPT,
  ALL_VIDEO_AND_SWF_ACCEPT,
  uploadMediaFileToBackend,
} from '../services/swfEngine';
import { videoGenerator } from '../services/videoGenerator';

interface NewsCardCgMakerModalProps {
  channel: TVChannel;
  selectedCard: NewsCardItem | null;
  initialTemplate?: NewsCardCustomCgTemplate | null;
  activeLiveStream?: MediaStream | null;
  channelLogoUrl: string;
  onApplyToNewsCard: (
    template: NewsCardCustomCgTemplate,
    autoPlayNow?: boolean,
    keepModalOpen?: boolean
  ) => void;
  onTemplateSaved?: (
    template: NewsCardCustomCgTemplate,
    allTemplates: NewsCardCustomCgTemplate[]
  ) => void;
  onOpenChromaStudio?: () => void;
  onClose: () => void;
}

const LAYER_PALETTE: Array<{
  type: NewsCardCgLayerType;
  label: string;
  short: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { type: 'text', label: 'Add Text', short: '+ Text', icon: Type },
  { type: 'breaking_headline', label: 'Breaking Headline', short: '+ Headline', icon: Zap },
  { type: 'flash_box', label: 'Flash Box', short: '+ Flash Box', icon: Sparkles },
  { type: 'swf_flash', label: 'Flash (SWF)', short: '+ Flash SWF', icon: Wand2 },
  { type: 'image', label: 'Image Slot', short: '+ Image', icon: ImageIcon },
  { type: 'image_sequence', label: 'Image Sequence', short: '+ Img Seq', icon: Images },
  { type: 'video', label: 'Video / Photo Box', short: '+ Video Box', icon: Film },
  { type: 'camera', label: 'Camera / Chroma Box', short: '+ Camera Box', icon: Camera },
  { type: 'ticker', label: 'Ticker / Scroll / Roll', short: '+ Ticker/Roll', icon: RefreshCw },
  { type: 'clock', label: 'Live Clock', short: '+ Clock', icon: Clock },
  { type: 'location', label: 'Location Stamp', short: '+ Location', icon: MapPin },
  { type: 'logo', label: 'Station Logo', short: '+ Logo', icon: Square },
  { type: 'shape', label: 'Shape / Graphic', short: '+ Shape', icon: Shapes },
  { type: 'vector_bg', label: 'Animated Vector BG', short: '+ Vector BG', icon: Layers },
];

const BINDING_OPTIONS: Array<{ value: NewsCardCgLayerBinding; label: string }> = [
  { value: 'none', label: 'Static / Custom Text Only' },
  { value: 'headline', label: 'Playout: Main Breaking Headline' },
  { value: 'subHeadline', label: 'Playout: Top / Sub-Headline' },
  { value: 'flash', label: 'Playout: Flash Box Label' },
  { value: 'headerLeft', label: 'Playout: Header Left Tag' },
  { value: 'headerRight', label: 'Playout: Header Right Tag' },
  { value: 'location', label: 'Playout: Location Stamp' },
  { value: 'reporter', label: 'Playout: Reporter Name' },
  { value: 'ticker', label: 'Playout: Bottom Ticker Text' },
  { value: 'brandFooter', label: 'Playout: Channel / Brand Footer' },
];

async function uploadCgAssetFile(file: File): Promise<string> {
  const blobUrl = URL.createObjectURL(file);
  if (file.size <= 50 * 1024 * 1024) {
    saveMediaToOfflineVault(file).catch(() => {});
  }
  try {
    const uploaded = await uploadMediaFileToBackend(file);
    if (uploaded?.url && typeof uploaded.url === 'string') {
      return uploaded.url;
    }
  } catch {}
  return blobUrl;
}

function createLayerDefaults(
  type: NewsCardCgLayerType,
  nextZ: number,
  channelLogoUrl: string
): NewsCardCgLayer {
  const id = `lyr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const base: NewsCardCgLayer = {
    id,
    name: `${type.replace(/_/g, ' ').toUpperCase()}`,
    type,
    x: 160,
    y: 180,
    w: 560,
    h: 120,
    zIndex: nextZ,
    visible: true,
    locked: false,
    opacity: 1,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#facc15',
    shadowEnabled: true,
    inEffect: 'none',
    animSpeed: 1,
  };

  switch (type) {
    case 'vector_bg':
      return {
        ...base,
        name: 'Animated Vector Layer',
        x: 0,
        y: 0,
        w: 1920,
        h: 1080,
        zIndex: Math.min(nextZ, 5),
        borderWidth: 0,
        borderRadius: 0,
        vectorPattern: 'world_dots',
        vectorAccentColor: '#facc15',
      };
    case 'shape':
      return {
        ...base,
        name: 'Graphic Bar / Shape',
        x: 80,
        y: 120,
        w: 760,
        h: 140,
        shapeKind: 'rounded',
        fillColor: '#09090b',
        fillColor2: '#18181b',
        borderColor: '#facc15',
        borderWidth: 3,
      };
    case 'flash_box':
      return {
        ...base,
        name: 'Breaking Flash Box',
        binding: 'flash',
        text: 'BREAKING FLASH',
        x: 80,
        y: 130,
        w: 520,
        h: 96,
        fillColor: '#facc15',
        fillColor2: '#eab308',
        textColor: '#09090b',
        borderColor: '#ffffff',
        borderWidth: 3,
        fontFamily: 'Montserrat, Arial, sans-serif',
        fontSize: 42,
        fontBold: true,
        textAlign: 'center',
        textCase: 'upper',
        flashAnimated: true,
        inEffect: 'flash_pulse',
      };
    case 'breaking_headline':
      return {
        ...base,
        name: 'Breaking Headline Box',
        binding: 'headline',
        text: 'Put your Breaking news text here...',
        x: 80,
        y: 260,
        w: 840,
        h: 480,
        fillColor: '#0a0b10',
        fillColor2: '#161924',
        textColor: '#ffffff',
        borderColor: '#facc15',
        borderWidth: 4,
        fontFamily: 'Noto Sans Tamil, Montserrat, Arial, sans-serif',
        fontSize: 52,
        fontBold: true,
        lineHeight: 1.4,
        textAlign: 'center',
        inEffect: 'zoom',
      };
    case 'text':
      return {
        ...base,
        name: 'Broadcast Text',
        binding: 'none',
        text: 'NEWS CHANNEL WORLD',
        x: 120,
        y: 48,
        w: 700,
        h: 82,
        fillColor: '#dc2626',
        fillColor2: '#991b1b',
        textColor: '#ffffff',
        fontFamily: 'Montserrat, Arial, sans-serif',
        fontSize: 38,
        fontBold: true,
        textAlign: 'center',
      };
    case 'video':
      return {
        ...base,
        name: 'Playout Video / Photo Box',
        x: 960,
        y: 140,
        w: 880,
        h: 560,
        fillColor: '#04060a',
        borderColor: '#facc15',
        borderWidth: 4,
        mediaFitMode: 'cover',
      };
    case 'camera':
      return {
        ...base,
        name: 'Live Camera / Chroma Box',
        x: 960,
        y: 140,
        w: 880,
        h: 560,
        fillColor: '#04060a',
        borderColor: '#ef4444',
        borderWidth: 4,
        mediaFitMode: 'cover',
        useChromaScene: false,
      };
    case 'image':
      return {
        ...base,
        name: 'Image / Graphic',
        x: 120,
        y: 180,
        w: 480,
        h: 320,
        fillColor: '#0f172a',
        borderColor: '#38bdf8',
        borderWidth: 2,
        mediaFitMode: 'contain',
      };
    case 'image_sequence':
      return {
        ...base,
        name: 'Animated Image Seq',
        x: 120,
        y: 180,
        w: 360,
        h: 240,
        fillColor: '#0f172a',
        sequenceUrls: [],
        sequenceIntervalMs: 220,
        mediaFitMode: 'contain',
      };
    case 'swf_flash':
      return {
        ...base,
        name: 'SWF Flash Animation',
        x: 140,
        y: 160,
        w: 520,
        h: 220,
        borderWidth: 0,
      };
    case 'ticker':
      return {
        ...base,
        name: 'Scrolling Ticker / Roll',
        binding: 'ticker',
        text: 'NEWS CHANNEL WORLD • BREAKING NEWS UPDATES • STAY TUNED',
        x: 0,
        y: 984,
        w: 1680,
        h: 96,
        fillColor: '#09090b',
        textColor: '#ffffff',
        borderColor: '#facc15',
        borderWidth: 2,
        borderRadius: 0,
        fontSize: 36,
        fontBold: true,
        tickerDirection: 'left',
        tickerSpeed: 3.2,
      };
    case 'clock':
      return {
        ...base,
        name: 'Broadcast Clock',
        x: 1680,
        y: 984,
        w: 240,
        h: 96,
        fillColor: '#facc15',
        textColor: '#09090b',
        borderRadius: 0,
        borderWidth: 0,
        fontSize: 34,
        fontBold: true,
        clockFormat: 'hh:mm AM',
      };
    case 'location':
      return {
        ...base,
        name: 'Location Stamp',
        binding: 'location',
        text: 'Salem',
        x: 980,
        y: 160,
        w: 240,
        h: 52,
        fillColor: '#dc2626',
        textColor: '#ffffff',
        fontSize: 26,
        fontBold: true,
        borderRadius: 8,
      };
    case 'logo':
      return {
        ...base,
        name: 'Channel Logo',
        mediaUrl: channelLogoUrl,
        x: 1660,
        y: 22,
        w: 224,
        h: 88,
        fillColor: '#ffffff',
        borderRadius: 10,
      };
  }
}

export const NewsCardCgMakerModal: React.FC<NewsCardCgMakerModalProps> = ({
  selectedCard,
  initialTemplate,
  activeLiveStream,
  channelLogoUrl,
  onApplyToNewsCard,
  onTemplateSaved,
  onOpenChromaStudio,
  onClose,
}) => {
  const starters = useMemo(
    () => createStarterCustomCgTemplates(channelLogoUrl),
    [channelLogoUrl]
  );

  const initialDraft = useMemo<NewsCardCustomCgTemplate>(() => {
    if (initialTemplate) {
      return JSON.parse(JSON.stringify(initialTemplate));
    }
    if (selectedCard?.template === 'custom_cg' && selectedCard.customCgTemplate) {
      return JSON.parse(JSON.stringify(selectedCard.customCgTemplate));
    }
    return JSON.parse(JSON.stringify(starters[0]));
  }, [initialTemplate, selectedCard, starters]);

  const [templates, setTemplates] = useState<NewsCardCustomCgTemplate[]>(() =>
    mergeNewsCgTemplateLists(loadLocalSavedNewsCgTemplates(), [], starters)
  );
  const [draft, setDraft] = useState<NewsCardCustomCgTemplate>(initialDraft);
  const [selectedLayerId, setSelectedLayerId] = useState<string>(
    initialDraft.layers[initialDraft.layers.length - 1]?.id || ''
  );
  const [showSafeGuides, setShowSafeGuides] = useState(true);
  const [animEpoch, setAnimEpoch] = useState(() => Date.now());
  const [statusMsg, setStatusMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const draftRef = useRef<NewsCardCustomCgTemplate>(initialDraft);
  const appliedTemplateIdRef = useRef<string | null>(
    selectedCard?.template === 'custom_cg' && selectedCard?.customCgTemplateId === initialDraft.id
      ? initialDraft.id
      : null
  );
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    if (!initialTemplate) return;
    const cloned: NewsCardCustomCgTemplate = JSON.parse(JSON.stringify(initialTemplate));
    const isSameTpl = draftRef.current?.id === cloned.id;
    setDraft(cloned);
    draftRef.current = cloned;
    setSelectedLayerId((prevId) =>
      isSameTpl && cloned.layers.some((l) => l.id === prevId)
        ? prevId
        : cloned.layers[cloned.layers.length - 1]?.id || ''
    );
    appliedTemplateIdRef.current =
      selectedCard?.template === 'custom_cg' && selectedCard?.customCgTemplateId === cloned.id
        ? cloned.id
        : null;
    if (!isSameTpl) {
      setAnimEpoch(Date.now());
    }
  }, [initialTemplate]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewCamRef = useRef<HTMLVideoElement | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const layerImageInputRef = useRef<HTMLInputElement | null>(null);
  const layerVideoInputRef = useRef<HTMLInputElement | null>(null);
  const layerSeqInputRef = useRef<HTMLInputElement | null>(null);
  const layerSwfInputRef = useRef<HTMLInputElement | null>(null);
  const importTemplateInputRef = useRef<HTMLInputElement | null>(null);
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

  const { fonts: systemFonts, refreshLocalFonts: scanSystemFonts } = useSystemFonts();

  // Load saved CG Maker templates from backend and merge with local system cache
  useEffect(() => {
    let active = true;
    fetch('/api/news-card-cg/templates')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.templates || !Array.isArray(data.templates)) return;
        const merged = mergeNewsCgTemplateLists(
          data.templates,
          loadLocalSavedNewsCgTemplates(),
          starters
        );
        setTemplates(merged);
        saveLocalSavedNewsCgTemplates(merged);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [starters]);

  // Attach active News Card video and camera stream for realistic live preview inside CG Maker
  useEffect(() => {
    const vidEl = previewVideoRef.current;
    if (vidEl && selectedCard) {
      const resolved = resolveActiveNewsCardMedia(selectedCard);
      const vidUrl = resolved.kind === 'video' ? resolved.serverUrl || resolved.url : '';
      if (vidUrl) {
        if (vidEl.dataset.srcUrl !== vidUrl) {
          vidEl.dataset.srcUrl = vidUrl;
          vidEl.src = vidUrl;
          vidEl.muted = true;
          vidEl.loop = true;
          vidEl.load();
        }
        vidEl.play().catch(() => {});
      } else {
        vidEl.pause();
        vidEl.removeAttribute('src');
        vidEl.dataset.srcUrl = '';
      }
    }
    const camEl = previewCamRef.current;
    if (camEl) {
      if (activeLiveStream && camEl.srcObject !== activeLiveStream) {
        camEl.srcObject = activeLiveStream;
        camEl.muted = true;
        camEl.play().catch(() => {});
      }
    }
  }, [selectedCard, activeLiveStream]);

  // Keep selectedLayerId valid
  useEffect(() => {
    if (!draft.layers.some((l) => l.id === selectedLayerId)) {
      setSelectedLayerId(draft.layers[draft.layers.length - 1]?.id || '');
    }
  }, [draft.layers, selectedLayerId]);

  const sortedTopFirst = useMemo(
    () => [...draft.layers].sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0)),
    [draft.layers]
  );

  const selectedLayer = useMemo(
    () => draft.layers.find((l) => l.id === selectedLayerId) || null,
    [draft.layers, selectedLayerId]
  );

  // Live 30fps CG stage rendering using shared broadcast renderNewsCardFrame
  useEffect(() => {
    let rafId = 0;
    let lastTs = 0;

    const getImage = (url: string): HTMLImageElement | null => {
      if (!url) return null;
      const cache = imageCacheRef.current;
      let img = cache.get(url);
      if (!img) {
        img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = url;
        cache.set(url, img);
      }
      return img.complete && img.naturalWidth > 0 ? img : null;
    };

    const previewCard: NewsCardItem = createDefaultNewsCard(
      'custom_cg',
      {
        ...(selectedCard || {}),
        template: 'custom_cg',
        customCgTemplateId: draft.id,
        customCgTemplate: draft,
      },
      channelLogoUrl
    );

    const draw = (ts: number) => {
      rafId = requestAnimationFrame(draw);
      if (ts - lastTs < 33) return;
      lastTs = ts;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const resolved = resolveActiveNewsCardMedia(previewCard);
      const primaryImg =
        resolved.kind === 'image' && (resolved.serverUrl || resolved.url)
          ? getImage(resolved.serverUrl || resolved.url)
          : null;
      const secImg =
        resolved.secondaryServerUrl || resolved.secondaryUrl
          ? getImage(resolved.secondaryServerUrl || resolved.secondaryUrl)
          : null;

      const usesChromaCam =
        draft.layers.some((l) => l.type === 'camera' && l.visible !== false && l.useChromaScene) ||
        Boolean(selectedCard?.cameraUseChromaScene);
      const chromaLiveCanvas = usesChromaCam ? liveSceneCompositor.getLiveCanvas() : null;

      renderNewsCardFrame(ctx, previewCard, 0, 0, canvas.width, canvas.height, ts, {
        videoElement: previewVideoRef.current,
        cameraVideoElement: previewCamRef.current,
        cameraCanvas: chromaLiveCanvas,
        fallbackCanvas: chromaLiveCanvas,
        imageElement: primaryImg,
        secondaryImageElement: secImg,
        getImage,
        getVideo: (u, hint) => videoGenerator.getOrLoadCgVideo(u, hint, true),
        fallbackChannelLogoUrl: channelLogoUrl,
        cardStartedAt: animEpoch,
      });
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [draft, selectedCard, channelLogoUrl, animEpoch]);

  // Global mouse move / up handlers for smooth drag-move & resize in 1920x1080 coords
  useEffect(() => {
    const onMove = (ev: MouseEvent) => {
      const drag = dragStateRef.current;
      const stage = stageBoxRef.current;
      if (!drag || !stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dx = ((ev.clientX - drag.startClientX) / rect.width) * 1920;
      const dy = ((ev.clientY - drag.startClientY) / rect.height) * 1080;

      setDraft((prev) => ({
        ...prev,
        layers: prev.layers.map((lyr) => {
          if (lyr.id !== drag.layerId || lyr.locked) return lyr;
          if (drag.mode === 'move') {
            return {
              ...lyr,
              x: Math.round(Math.max(-400, Math.min(1880, drag.origX + dx))),
              y: Math.round(Math.max(-200, Math.min(1040, drag.origY + dy))),
            };
          }
          return {
            ...lyr,
            w: Math.round(Math.max(40, Math.min(1920, drag.origW + dx))),
            h: Math.round(Math.max(24, Math.min(1080, drag.origH + dy))),
          };
        }),
      }));
    };

    const onUp = () => {
      dragStateRef.current = null;
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const updateLayer = (id: string, patch: Partial<NewsCardCgLayer>) => {
    setDraft((prev) => {
      const next = {
        ...prev,
        layers: prev.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      };
      draftRef.current = next;
      return next;
    });
  };

  const handleAddLayer = (type: NewsCardCgLayerType) => {
    const maxZ = draft.layers.reduce((m, l) => Math.max(m, l.zIndex ?? 0), 10);
    const created = createLayerDefaults(type, maxZ + 2, channelLogoUrl);
    setDraft((prev) => ({
      ...prev,
      layers: [...prev.layers, created],
    }));
    setSelectedLayerId(created.id);
    setAnimEpoch(Date.now());
  };

  const handleDuplicateLayer = (layer: NewsCardCgLayer) => {
    const maxZ = draft.layers.reduce((m, l) => Math.max(m, l.zIndex ?? 0), 10);
    const copy: NewsCardCgLayer = {
      ...layer,
      id: `lyr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `${layer.name} Copy`,
      x: Math.min(1800, layer.x + 28),
      y: Math.min(980, layer.y + 28),
      zIndex: maxZ + 1,
    };
    setDraft((prev) => ({
      ...prev,
      layers: [...prev.layers, copy],
    }));
    setSelectedLayerId(copy.id);
  };

  const handleDeleteLayer = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      layers: prev.layers.filter((l) => l.id !== id),
    }));
  };

  const handleReorderLayer = (
    id: string,
    action: 'top' | 'up' | 'down' | 'back'
  ) => {
    setDraft((prev) => {
      const ordered = [...prev.layers].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
      const idx = ordered.findIndex((l) => l.id === id);
      if (idx < 0) return prev;
      const [item] = ordered.splice(idx, 1);
      if (action === 'top') ordered.push(item);
      else if (action === 'back') ordered.unshift(item);
      else if (action === 'up') ordered.splice(Math.min(ordered.length, idx + 1), 0, item);
      else if (action === 'down') ordered.splice(Math.max(0, idx - 1), 0, item);
      const reindexed = ordered.map((l, i) => ({ ...l, zIndex: (i + 1) * 5 }));
      return { ...prev, layers: reindexed };
    });
  };

  const handleApply6ColorPreset = (presetIndex: number) => {
    const preset = NEWS_CARD_6_COLOR_PRESETS[presetIndex];
    if (!preset) return;
    setDraft((prev) => ({
      ...prev,
      flashPaletteIndex: presetIndex,
      backgroundColor: preset.bgColor1,
      backgroundColor2: preset.bgColor2,
      vectorAccentColor: preset.cardBorderColor,
      layers: prev.layers.map((l) => {
        if (l.type === 'flash_box') {
          return {
            ...l,
            fillColor: preset.flashBoxBg,
            fillColor2: preset.flashBoxBg,
            textColor: preset.flashBoxColor,
            borderColor: preset.cardBorderColor,
          };
        }
        if (l.type === 'breaking_headline') {
          return {
            ...l,
            fillColor: preset.cardBgColor,
            fillColor2: preset.cardBgColor,
            textColor: preset.cardTextColor,
            borderColor: preset.cardBorderColor,
          };
        }
        if (l.type === 'ticker') {
          return {
            ...l,
            fillColor: preset.bottomBarBg,
            textColor: preset.bottomBarTextColor,
            borderColor: preset.cardBorderColor,
          };
        }
        if (l.type === 'clock') {
          return {
            ...l,
            fillColor: preset.bottomBarLabelBg,
            textColor: preset.bottomBarLabelColor,
          };
        }
        if (l.binding === 'headerLeft') {
          return {
            ...l,
            fillColor: preset.headerLeftBg,
            fillColor2: preset.headerLeftBg,
            textColor: preset.headerLeftColor,
          };
        }
        if (l.binding === 'headerRight') {
          return {
            ...l,
            textColor: preset.headerRightColor,
          };
        }
        if (l.type === 'vector_bg') {
          return {
            ...l,
            vectorAccentColor: preset.cardBorderColor,
          };
        }
        if (l.type === 'video' || l.type === 'camera') {
          return {
            ...l,
            borderColor: preset.cardBorderColor,
          };
        }
        return l;
      }),
    }));
    setStatusMsg(`Applied ${preset.name}`);
  };

  const handleNewBlankTemplate = () => {
    const id = `cg_tpl_${Date.now()}`;
    const fresh: NewsCardCustomCgTemplate = {
      id,
      name: `Custom News CG ${templates.length + 1}`,
      category: 'Custom',
      isDefault: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      width: 1920,
      height: 1080,
      backgroundColor: '#050507',
      backgroundColor2: '#13151d',
      vectorPattern: 'world_dots',
      vectorAccentColor: '#facc15',
      flashPaletteIndex: 1,
      layers: [
        createLayerDefaults('breaking_headline', 10, channelLogoUrl),
        createLayerDefaults('flash_box', 15, channelLogoUrl),
        createLayerDefaults('video', 12, channelLogoUrl),
        createLayerDefaults('ticker', 30, channelLogoUrl),
        createLayerDefaults('clock', 35, channelLogoUrl),
        createLayerDefaults('logo', 40, channelLogoUrl),
      ],
    };
    setDraft(fresh);
    setSelectedLayerId(fresh.layers[0].id);
    setStatusMsg('Created blank CG template');
  };

  const persistTemplateToSystem = async (targetTpl: NewsCardCustomCgTemplate, successLabel: string) => {
    const cleanName = String(targetTpl.name || '').trim();
    if (!cleanName) {
      setStatusMsg('Enter a template name before saving.');
      return;
    }
    const nowIso = new Date().toISOString();
    const record: NewsCardCustomCgTemplate = {
      ...targetTpl,
      id:
        String(targetTpl.id || '').trim() ||
        `cg_tpl_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      name: cleanName,
      isDefault: false,
      createdAt: targetTpl.createdAt || nowIso,
      updatedAt: nowIso,
    };

    // Immediately persist locally so reloads or switching panels never lose the saved CG template
    const immediateList = mergeNewsCgTemplateLists(
      [record],
      mergeNewsCgTemplateLists(templates, loadLocalSavedNewsCgTemplates(), starters),
      starters
    );
    setDraft(record);
    setTemplates(immediateList);
    saveLocalSavedNewsCgTemplates(immediateList);
    onTemplateSaved?.(record, immediateList);
    setStatusMsg(successLabel);

    setIsSaving(true);
    try {
      const resp = await fetch('/api/news-card-cg/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ template: record }),
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.success) {
        const savedRecord = (data.template as NewsCardCustomCgTemplate) || record;
        const mergedServer = Array.isArray(data.templates)
          ? mergeNewsCgTemplateLists(data.templates, [savedRecord], starters)
          : immediateList;
        setTemplates(mergedServer);
        setDraft(savedRecord);
        saveLocalSavedNewsCgTemplates(mergedServer);
        onTemplateSaved?.(savedRecord, mergedServer);
        setStatusMsg(successLabel);
      } else {
        setStatusMsg(`${successLabel} (Saved locally)`);
      }
    } catch {
      setStatusMsg(`${successLabel} (Saved locally)`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveTemplateToSystem = async () => {
    await persistTemplateToSystem(draft, 'Saved CG template to system!');
  };

  const handleExportCgTemplateFile = () => {
    const cleanName = (draft.name || 'news_card_cg').trim().replace(/[^a-zA-Z0-9_-]+/g, '_');
    const jsonText = exportNewsCgTemplateJson(draft);
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cleanName || 'news_card_cg'}.ashcg.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatusMsg('Exported portable CG template file (.ashcg.json)');
  };

  const handleImportCgTemplateFile = async (file: File) => {
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText);
      const normalized = normalizeImportedNewsCgTemplate(parsed);
      if (!normalized) {
        setStatusMsg('Invalid CG template file. Please select a valid .ashcg.json template.');
        return;
      }
      setSelectedLayerId(normalized.layers[normalized.layers.length - 1]?.id || '');
      setAnimEpoch(Date.now());
      await persistTemplateToSystem(normalized, `Imported "${normalized.name}" & saved to system!`);
    } catch {
      setStatusMsg('Could not read CG template file.');
    }
  };

  const handleDeleteTemplate = async (targetId: string) => {
    const remainingLocal = templates.filter((t) => t.id !== targetId);
    setTemplates(remainingLocal);
    saveLocalSavedNewsCgTemplates(remainingLocal);
    if (draft.id === targetId && remainingLocal[0]) {
      setDraft(JSON.parse(JSON.stringify(remainingLocal[0])));
    }
    try {
      const resp = await fetch(`/api/news-card-cg/templates/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.success && Array.isArray(data.templates)) {
        setTemplates(data.templates);
        saveLocalSavedNewsCgTemplates(data.templates);
        if (draft.id === targetId && data.templates[0]) {
          setDraft(JSON.parse(JSON.stringify(data.templates[0])));
        }
        setStatusMsg('Deleted CG template.');
      }
    } catch {
      setStatusMsg('Removed CG template locally.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#04070f]/95 backdrop-blur-sm flex flex-col text-slate-100 overflow-hidden">
      {/* Hidden Asset Inputs & Live Media Elements */}
      <input
        ref={layerImageInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.svg"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f || !selectedLayer) return;
          const targetLayerId = selectedLayer.id;
          const instantBlob = URL.createObjectURL(f);
          updateLayer(targetLayerId, {
            mediaUrl: instantBlob,
            serverUrl: '',
            fileName: f.name,
          });
          const url = await uploadCgAssetFile(f);
          const resolvedSrv = url.startsWith('/uploads/') ? url : '';
          const curDraft = draftRef.current;
          const nextDraft: NewsCardCustomCgTemplate = {
            ...curDraft,
            layers: curDraft.layers.map((l) =>
              l.id === targetLayerId
                ? { ...l, mediaUrl: l.mediaUrl || url, serverUrl: resolvedSrv, fileName: f.name }
                : l
            ),
          };
          draftRef.current = nextDraft;
          setDraft(nextDraft);
          if (resolvedSrv && appliedTemplateIdRef.current === nextDraft.id) {
            onApplyToNewsCard(nextDraft, false, true);
          }
        }}
      />
      <input
        ref={layerVideoInputRef}
        type="file"
        accept={ALL_CG_MEDIA_ACCEPT}
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f || !selectedLayer) return;
          const targetLayerId = selectedLayer.id;
          const instantBlob = URL.createObjectURL(f);
          updateLayer(targetLayerId, {
            mediaUrl: instantBlob,
            serverUrl: '',
            fileName: f.name,
          });
          setStatusMsg(`Uploading "${f.name}" to video box...`);
          const url = await uploadCgAssetFile(f);
          const resolvedSrv = url.startsWith('/uploads/') ? url : '';
          const curDraft = draftRef.current;
          const nextDraft: NewsCardCustomCgTemplate = {
            ...curDraft,
            layers: curDraft.layers.map((l) =>
              l.id === targetLayerId
                ? { ...l, mediaUrl: l.mediaUrl || url, serverUrl: resolvedSrv, fileName: f.name }
                : l
            ),
          };
          draftRef.current = nextDraft;
          setDraft(nextDraft);
          if (resolvedSrv && appliedTemplateIdRef.current === nextDraft.id) {
            onApplyToNewsCard(nextDraft, false, true);
          }
          setStatusMsg(`Loaded "${f.name}" in video box.`);
        }}
      />
      <input
        ref={importTemplateInputRef}
        type="file"
        accept=".json,.ashcg,.ashcg.json,application/json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          await handleImportCgTemplateFile(f);
        }}
      />
      <input
        ref={layerSeqInputRef}
        type="file"
        multiple
        accept="image/*,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={async (e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length === 0 || !selectedLayer) return;
          const uploadedUrls = await Promise.all(files.map((f) => uploadCgAssetFile(f)));
          updateLayer(selectedLayer.id, {
            sequenceUrls: [...(selectedLayer.sequenceUrls || []), ...uploadedUrls],
          });
        }}
      />
      <input
        ref={layerSwfInputRef}
        type="file"
        accept={ALL_VIDEO_AND_SWF_ACCEPT}
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f || !selectedLayer) return;
          const targetLayerId = selectedLayer.id;
          const instantBlob = URL.createObjectURL(f);
          updateLayer(targetLayerId, {
            mediaUrl: instantBlob,
            serverUrl: '',
            fileName: f.name,
          });
          const url = await uploadCgAssetFile(f);
          const resolvedSrv = url.startsWith('/uploads/') ? url : '';
          const curDraft = draftRef.current;
          const nextDraft: NewsCardCustomCgTemplate = {
            ...curDraft,
            layers: curDraft.layers.map((l) =>
              l.id === targetLayerId
                ? { ...l, mediaUrl: l.mediaUrl || url, serverUrl: resolvedSrv, fileName: f.name }
                : l
            ),
          };
          draftRef.current = nextDraft;
          setDraft(nextDraft);
          if (resolvedSrv && appliedTemplateIdRef.current === nextDraft.id) {
            onApplyToNewsCard(nextDraft, false, true);
          }
        }}
      />
      <video
        ref={previewVideoRef}
        className="fixed bottom-0 right-0 w-16 h-9 opacity-1 pointer-events-none -z-10"
        playsInline
        muted
        loop
        autoPlay
        crossOrigin="anonymous"
      />
      <video
        ref={previewCamRef}
        className="fixed bottom-0 right-16 w-16 h-9 opacity-1 pointer-events-none -z-10"
        playsInline
        muted
        autoPlay
      />

      {/* TOP BROADCAST STUDIO HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0a0f1c] border-b border-[#1f2c47]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-500/15 border border-amber-400/50 text-amber-300 text-xs font-extrabold tracking-wide">
            <Layers className="w-4 h-4" />
            <span>NEWS CARD CG MAKER STUDIO</span>
          </div>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
            placeholder="CG Template Name..."
            className="w-48 bg-[#050811] border border-[#2a3b5e] rounded px-2.5 py-1 text-xs font-bold text-white focus:outline-none focus:border-amber-400"
          />
          <button
            type="button"
            onClick={handleNewBlankTemplate}
            className="px-2 py-1 rounded bg-[#141e33] hover:bg-[#1e2c4a] border border-[#2b3c5e] text-xs font-semibold text-sky-300 flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSaveTemplateToSystem}
            className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save to System'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCgTemplateFile}
            className="px-2 py-1 rounded bg-indigo-700 hover:bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            title="Download CG template file (.ashcg.json) to transfer to another system"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CG File</span>
          </button>
          <button
            type="button"
            onClick={() => importTemplateInputRef.current?.click()}
            className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-600 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            title="Upload CG template file (.ashcg.json) from another system"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload CG File</span>
          </button>
          <button
            type="button"
            onClick={() => handleDeleteTemplate(draft.id)}
            className="px-2 py-1 rounded bg-[#1a131f] hover:bg-rose-700 border border-rose-700/60 text-xs font-semibold text-rose-200 hover:text-white flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete</span>
          </button>
          {statusMsg && (
            <span className="text-[11px] font-semibold text-amber-300 px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30">
              {statusMsg}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowSafeGuides((v) => !v)}
            className={`px-2 py-1 rounded border text-xs font-semibold flex items-center gap-1 cursor-pointer ${
              showSafeGuides
                ? 'bg-sky-700/30 border-sky-400 text-sky-200'
                : 'bg-[#121a2d] border-[#293a5c] text-slate-400'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            <span>Safe Grid</span>
          </button>
          <button
            type="button"
            onClick={() => setAnimEpoch(Date.now())}
            className="px-2 py-1 rounded bg-[#121a2d] hover:bg-[#1e2c4a] border border-[#293a5c] text-xs font-semibold text-amber-300 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Replay FX</span>
          </button>
          {onOpenChromaStudio && (
            <button
              type="button"
              onClick={onOpenChromaStudio}
              className="px-2.5 py-1 rounded bg-purple-700 hover:bg-purple-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Chroma Key &amp; CG Studio</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const savedRecord: NewsCardCustomCgTemplate = {
                ...draft,
                id:
                  String(draft.id || '').trim() ||
                  `cg_tpl_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                name: String(draft.name || '').trim() || 'Custom News CG',
                isDefault: false,
                createdAt: draft.createdAt || new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              };
              appliedTemplateIdRef.current = savedRecord.id;
              void persistTemplateToSystem(savedRecord, 'Loaded & saved to News Card');
              onApplyToNewsCard(savedRecord, false);
            }}
            className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Load to Card</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const savedRecord: NewsCardCustomCgTemplate = {
                ...draft,
                id:
                  String(draft.id || '').trim() ||
                  `cg_tpl_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                name: String(draft.name || '').trim() || 'Custom News CG',
                isDefault: false,
                createdAt: draft.createdAt || new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              };
              appliedTemplateIdRef.current = savedRecord.id;
              void persistTemplateToSystem(savedRecord, 'Loaded & aired to News Card');
              onApplyToNewsCard(savedRecord, true);
            }}
            className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Play ON AIR</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded bg-[#151e33] hover:bg-rose-700 text-slate-300 hover:text-white cursor-pointer"
            title="Close CG Maker"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* MAIN 3-PANE BROADCAST CG WORKSPACE */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* LEFT PANE: OBJECT PALETTE + SAVED SYSTEM TEMPLATES */}
        <div className="lg:col-span-3 flex flex-col min-h-0 bg-[#070b15] border-r border-[#1f2c47] overflow-y-auto p-2.5 space-y-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300 mb-1.5">
              CG Objects &amp; Input Boxes
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {LAYER_PALETTE.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => handleAddLayer(item.type)}
                    className="px-2 py-1.5 rounded bg-[#10182b] hover:bg-[#1a2744] border border-[#253556] text-[11px] font-semibold text-slate-100 flex items-center gap-1.5 cursor-pointer text-left"
                    title={item.label}
                  >
                    <Icon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">{item.short}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[#1c2842] pt-2.5 flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-sky-300">
                Saved &amp; Default Templates ({templates.length})
              </span>
            </div>
            <div className="space-y-1.5 overflow-y-auto pr-1">
              {templates.map((tpl) => {
                const active = tpl.id === draft.id;
                return (
                  <div
                    key={tpl.id}
                    onClick={() => {
                      setDraft(JSON.parse(JSON.stringify(tpl)));
                      setAnimEpoch(Date.now());
                      setStatusMsg(`Loaded "${tpl.name}"`);
                    }}
                    className={`p-2 rounded border cursor-pointer transition ${
                      active
                        ? 'bg-red-950/50 border-amber-400 text-white'
                        : 'bg-[#0c1324] border-[#1f2c48] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-bold truncate">{tpl.name}</span>
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => {
                            appliedTemplateIdRef.current = tpl.id;
                            onApplyToNewsCard(tpl, false);
                          }}
                          className="px-1.5 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-black text-[10px] font-bold cursor-pointer"
                          title="Use Template in News Card Playout"
                        >
                          Use
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTemplate(tpl.id)}
                          className="p-1 rounded bg-[#151e33] hover:bg-rose-700 text-slate-300 hover:text-white cursor-pointer"
                          title="Delete Template"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2">
                      <span>{tpl.layers.length} layers</span>
                      <span>·</span>
                      <span className="truncate">{tpl.vectorPattern || 'clean'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* CENTER STAGE: INTERACTIVE 1920x1080 CHECKERBOARD CANVAS + 6-COLOR FLASH PRESETS */}
        <div className="lg:col-span-5 flex flex-col min-h-0 bg-[#050811] p-3 space-y-2.5 overflow-y-auto">
          <div
            ref={stageBoxRef}
            className="relative w-full aspect-video rounded border-2 border-[#2a3b5e] overflow-hidden select-none shadow-2xl"
            style={{
              backgroundImage:
                'linear-gradient(45deg, #1a202c 25%, transparent 25%), linear-gradient(-45deg, #1a202c 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1a202c 75%), linear-gradient(-45deg, transparent 75%, #1a202c 75%)',
              backgroundSize: '24px 24px',
              backgroundPosition: '0 0, 0 12px, 12px -12px, -12px 0',
              backgroundColor: '#111622',
            }}
            onMouseDown={(ev) => {
              const rect = ev.currentTarget.getBoundingClientRect();
              const vx = ((ev.clientX - rect.left) / rect.width) * 1920;
              const vy = ((ev.clientY - rect.top) / rect.height) * 1080;
              const hit = sortedTopFirst.find(
                (l) =>
                  l.visible !== false &&
                  vx >= l.x &&
                  vx <= l.x + l.w &&
                  vy >= l.y &&
                  vy <= l.y + l.h
              );
              if (hit) {
                setSelectedLayerId(hit.id);
                if (!hit.locked) {
                  dragStateRef.current = {
                    mode: 'move',
                    layerId: hit.id,
                    startClientX: ev.clientX,
                    startClientY: ev.clientY,
                    origX: hit.x,
                    origY: hit.y,
                    origW: hit.w,
                    origH: hit.h,
                  };
                }
              }
            }}
          >
            <canvas
              ref={canvasRef}
              width={1280}
              height={720}
              className="w-full h-full block pointer-events-none"
            />

            {/* Broadcast Safe Action & Title Guides */}
            {showSafeGuides && (
              <div className="absolute inset-0 pointer-events-none">
                <div className="absolute inset-[5%] border border-dashed border-sky-400/40" />
                <div className="absolute inset-[10%] border border-dashed border-amber-400/45" />
              </div>
            )}

            {/* Selected Layer Bounding Box & Resize Handle */}
            {selectedLayer && selectedLayer.visible !== false && (
              <div
                style={{
                  left: `${(selectedLayer.x / 1920) * 100}%`,
                  top: `${(selectedLayer.y / 1080) * 100}%`,
                  width: `${(selectedLayer.w / 1920) * 100}%`,
                  height: `${(selectedLayer.h / 1080) * 100}%`,
                }}
                className={`absolute border-2 pointer-events-none ${
                  selectedLayer.locked ? 'border-rose-400/80 border-dashed' : 'border-amber-400'
                }`}
              >
                <span className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-amber-400 text-black text-[10px] font-extrabold whitespace-nowrap">
                  {selectedLayer.name} (Z:{selectedLayer.zIndex})
                </span>
                {!selectedLayer.locked && (
                  <div
                    onMouseDown={(ev) => {
                      ev.stopPropagation();
                      dragStateRef.current = {
                        mode: 'resize',
                        layerId: selectedLayer.id,
                        startClientX: ev.clientX,
                        startClientY: ev.clientY,
                        origX: selectedLayer.x,
                        origY: selectedLayer.y,
                        origW: selectedLayer.w,
                        origH: selectedLayer.h,
                      };
                    }}
                    className="pointer-events-auto absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-sm bg-red-500 border border-white cursor-nwse-resize"
                    title="Drag to Resize Box"
                  />
                )}
              </div>
            )}
          </div>

          {/* 6-COLOR FLASH CALL-CHANGE PALETTES & ANIMATED VECTOR BG CONTROLS */}
          <div className="p-2.5 rounded bg-[#0a1020] border border-[#1f2c47] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-amber-300 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5" />
                <span>6-Color Flash Quick Theme Change</span>
              </span>
              <span className="text-[10px] text-slate-400">
                1-Click applies full Black / Flash palette
              </span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {NEWS_CARD_6_COLOR_PRESETS.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleApply6ColorPreset(idx)}
                  className={`p-1.5 rounded border text-left cursor-pointer ${
                    draft.flashPaletteIndex === idx
                      ? 'border-amber-400 bg-amber-500/15'
                      : 'border-[#243454] bg-[#060913] hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center gap-1 mb-1">
                    <span
                      className="w-3 h-3 rounded-sm border border-white/20"
                      style={{ backgroundColor: p.bgColor1 }}
                    />
                    <span
                      className="w-3 h-3 rounded-sm border border-white/20"
                      style={{ backgroundColor: p.flashBoxBg }}
                    />
                    <span
                      className="w-3 h-3 rounded-sm border border-white/20"
                      style={{ backgroundColor: p.headerLeftBg }}
                    />
                  </div>
                  <div className="text-[10px] font-bold text-slate-200 truncate">
                    {p.name.replace(/^\d+\.\s*/, '')}
                  </div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-[#19243d] text-[11px]">
              <label className="flex flex-col gap-1 text-slate-300">
                <span>Vector Pattern BG</span>
                <select
                  value={draft.vectorPattern || 'none'}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      vectorPattern: e.target.value as NewsCardVectorPattern,
                    }))
                  }
                  className="bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white"
                >
                  {NEWS_CARD_VECTOR_PATTERNS.map((vp) => (
                    <option key={vp.id} value={vp.id}>
                      {vp.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-slate-300">
                <span>BG Color 1</span>
                <input
                  type="color"
                  value={draft.backgroundColor || '#050507'}
                  onChange={(e) => setDraft((p) => ({ ...p, backgroundColor: e.target.value }))}
                  className="w-full h-7 rounded bg-transparent cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-1 text-slate-300">
                <span>BG Color 2</span>
                <input
                  type="color"
                  value={draft.backgroundColor2 || '#14151c'}
                  onChange={(e) => setDraft((p) => ({ ...p, backgroundColor2: e.target.value }))}
                  className="w-full h-7 rounded bg-transparent cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-1 text-slate-300">
                <span>Vector Accent</span>
                <input
                  type="color"
                  value={draft.vectorAccentColor || '#facc15'}
                  onChange={(e) => setDraft((p) => ({ ...p, vectorAccentColor: e.target.value }))}
                  className="w-full h-7 rounded bg-transparent cursor-pointer"
                />
              </label>
            </div>
          </div>
        </div>

        {/* RIGHT PANE: Z-ORDER LAYER STACK PRIORITY + SELECTED OBJECT PROPERTIES */}
        <div className="lg:col-span-4 flex flex-col min-h-0 bg-[#070b15] border-l border-[#1f2c47] overflow-y-auto p-2.5 space-y-3">
          {/* LAYER PRIORITY TOOLBAR & LIST */}
          <div className="p-2 rounded bg-[#0b1120] border border-[#1f2c48] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-[11px] font-extrabold text-amber-300 uppercase">
                Layers &amp; Z-Priority ({sortedTopFirst.length})
              </span>
              {selectedLayer && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleReorderLayer(selectedLayer.id, 'top')}
                    className="p-1 rounded bg-[#141f36] hover:bg-[#203054] text-amber-300 cursor-pointer"
                    title="Move To Top (Front)"
                  >
                    <ChevronsUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReorderLayer(selectedLayer.id, 'up')}
                    className="p-1 rounded bg-[#141f36] hover:bg-[#203054] text-slate-200 cursor-pointer"
                    title="Move Up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReorderLayer(selectedLayer.id, 'down')}
                    className="p-1 rounded bg-[#141f36] hover:bg-[#203054] text-slate-200 cursor-pointer"
                    title="Move Down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReorderLayer(selectedLayer.id, 'back')}
                    className="p-1 rounded bg-[#141f36] hover:bg-[#203054] text-sky-300 cursor-pointer"
                    title="Move To Back"
                  >
                    <ChevronsDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDuplicateLayer(selectedLayer)}
                    className="p-1 rounded bg-[#141f36] hover:bg-[#203054] text-slate-200 cursor-pointer"
                    title="Duplicate Layer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteLayer(selectedLayer.id)}
                    className="p-1 rounded bg-[#141f36] hover:bg-rose-700 text-rose-300 hover:text-white cursor-pointer"
                    title="Delete Layer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
              {sortedTopFirst.map((lyr) => {
                const isSel = lyr.id === selectedLayerId;
                return (
                  <div
                    key={lyr.id}
                    onClick={() => setSelectedLayerId(lyr.id)}
                    className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] cursor-pointer ${
                      isSel
                        ? 'bg-amber-500/20 border-amber-400 text-white'
                        : 'bg-[#070b14] border-[#1c2740] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateLayer(lyr.id, { visible: lyr.visible === false });
                      }}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      {lyr.visible === false ? (
                        <EyeOff className="w-3.5 h-3.5 text-rose-400" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateLayer(lyr.id, { locked: !lyr.locked });
                      }}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      {lyr.locked ? (
                        <Lock className="w-3 h-3 text-amber-400" />
                      ) : (
                        <Unlock className="w-3 h-3 text-slate-500" />
                      )}
                    </button>
                    <span className="px-1 py-0.5 rounded bg-[#121c30] text-[9px] font-mono text-sky-300 uppercase shrink-0">
                      {lyr.type.replace('_', ' ')}
                    </span>
                    <span className="flex-1 truncate font-semibold">{lyr.name}</span>
                    <span className="text-[10px] font-mono text-slate-400">Z{lyr.zIndex}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* SELECTED LAYER INSPECTOR */}
          {selectedLayer ? (
            <div className="p-2.5 rounded bg-[#0b1120] border border-[#1f2c48] space-y-2.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={selectedLayer.name}
                  onChange={(e) => updateLayer(selectedLayer.id, { name: e.target.value })}
                  className="flex-1 bg-[#050811] border border-[#273759] rounded px-2 py-1 text-xs font-bold text-white"
                />
                <button
                  type="button"
                  onClick={() => updateLayer(selectedLayer.id, { flipH: !selectedLayer.flipH })}
                  className={`p-1.5 rounded border cursor-pointer ${
                    selectedLayer.flipH
                      ? 'bg-sky-600 border-sky-400 text-white'
                      : 'bg-[#11192c] border-[#253556] text-slate-300'
                  }`}
                  title="Flip Horizontal"
                >
                  <FlipHorizontal className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => updateLayer(selectedLayer.id, { flipV: !selectedLayer.flipV })}
                  className={`p-1.5 rounded border cursor-pointer ${
                    selectedLayer.flipV
                      ? 'bg-sky-600 border-sky-400 text-white'
                      : 'bg-[#11192c] border-[#253556] text-slate-300'
                  }`}
                  title="Flip Vertical"
                >
                  <FlipVertical className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Coordinates X, Y, W, H, Radius, Opacity */}
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ['X', 'x'],
                    ['Y', 'y'],
                    ['W', 'w'],
                    ['H', 'h'],
                  ] as const
                ).map(([lbl, key]) => (
                  <label key={key} className="flex flex-col gap-0.5 text-slate-400">
                    <span>{lbl}</span>
                    <input
                      type="number"
                      value={selectedLayer[key]}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { [key]: Number(e.target.value) || 0 })
                      }
                      className="bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white font-mono"
                    />
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-slate-400">
                  <span>Opacity ({Math.round((selectedLayer.opacity ?? 1) * 100)}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selectedLayer.opacity ?? 1}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, { opacity: Number(e.target.value) })
                    }
                    className="accent-amber-500"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-slate-400">
                  <span>Radius ({selectedLayer.borderRadius ?? 0}px)</span>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    value={selectedLayer.borderRadius ?? 0}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, {
                        borderRadius: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white font-mono"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-slate-400">
                  <span>Border W ({selectedLayer.borderWidth ?? 0}px)</span>
                  <input
                    type="number"
                    min={0}
                    max={24}
                    value={selectedLayer.borderWidth ?? 0}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, {
                        borderWidth: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white font-mono"
                  />
                </label>
              </div>

              {/* Colors */}
              <div className="grid grid-cols-5 gap-1.5">
                <label className="flex flex-col gap-0.5 text-slate-400">
                  <span>Fill 1</span>
                  <input
                    type="color"
                    value={
                      selectedLayer.fillColor && selectedLayer.fillColor !== 'transparent'
                        ? selectedLayer.fillColor
                        : '#09090b'
                    }
                    onChange={(e) => updateLayer(selectedLayer.id, { fillColor: e.target.value })}
                    className="w-full h-7 rounded bg-transparent cursor-pointer"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-slate-400">
                  <span>Fill 2</span>
                  <input
                    type="color"
                    value={
                      selectedLayer.fillColor2 && selectedLayer.fillColor2 !== 'transparent'
                        ? selectedLayer.fillColor2
                        : selectedLayer.fillColor && selectedLayer.fillColor !== 'transparent'
                          ? selectedLayer.fillColor
                          : '#18181b'
                    }
                    onChange={(e) => updateLayer(selectedLayer.id, { fillColor2: e.target.value })}
                    className="w-full h-7 rounded bg-transparent cursor-pointer"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-slate-400">
                  <span>Border</span>
                  <input
                    type="color"
                    value={selectedLayer.borderColor || '#facc15'}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, { borderColor: e.target.value })
                    }
                    className="w-full h-7 rounded bg-transparent cursor-pointer"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-slate-400">
                  <span>Text 1</span>
                  <input
                    type="color"
                    value={selectedLayer.textColor || '#ffffff'}
                    onChange={(e) => updateLayer(selectedLayer.id, { textColor: e.target.value })}
                    className="w-full h-7 rounded bg-transparent cursor-pointer"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-slate-400">
                  <span>Text 2</span>
                  <input
                    type="color"
                    value={selectedLayer.textColor2 || selectedLayer.textColor || '#facc15'}
                    onChange={(e) => updateLayer(selectedLayer.id, { textColor2: e.target.value })}
                    className="w-full h-7 rounded bg-transparent cursor-pointer"
                  />
                </label>
              </div>

              {(selectedLayer.type === 'text' ||
                selectedLayer.type === 'breaking_headline' ||
                selectedLayer.type === 'flash_box') && (
                <div className="grid grid-cols-2 gap-1.5 items-end pt-1">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-400">Box Background</span>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateLayer(selectedLayer.id, {
                            showBgBox: true,
                            transparentTextOnly: false,
                          })
                        }
                        className={`py-1 px-1.5 rounded text-[10px] font-bold border cursor-pointer ${
                          selectedLayer.showBgBox !== false && !selectedLayer.transparentTextOnly
                            ? 'bg-emerald-600 border-emerald-400 text-white'
                            : 'bg-[#050811] border-[#273759] text-slate-300'
                        }`}
                      >
                        With Box
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateLayer(selectedLayer.id, {
                            showBgBox: false,
                            transparentTextOnly: true,
                          })
                        }
                        className={`py-1 px-1.5 rounded text-[10px] font-bold border cursor-pointer ${
                          selectedLayer.showBgBox === false || selectedLayer.transparentTextOnly
                            ? 'bg-amber-500 border-amber-300 text-black'
                            : 'bg-[#050811] border-[#273759] text-slate-300'
                        }`}
                      >
                        Transparent
                      </button>
                    </div>
                  </div>
                  <label className="flex flex-col gap-0.5 text-slate-400">
                    <span>Text Effect</span>
                    <select
                      value={selectedLayer.textEffect || 'glitter_shine'}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, {
                          textEffect: e.target.value as NewsCardTextEffect,
                        })
                      }
                      className="bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white"
                    >
                      {NEWS_CARD_TEXT_EFFECTS.map((ef) => (
                        <option key={ef.id} value={ef.id}>
                          {ef.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {/* Playout Data Binding + Text Controls */}
              {(selectedLayer.type === 'text' ||
                selectedLayer.type === 'breaking_headline' ||
                selectedLayer.type === 'flash_box' ||
                selectedLayer.type === 'ticker' ||
                selectedLayer.type === 'location') && (
                <div className="space-y-2 pt-1 border-t border-[#19243d]">
                  <label className="flex flex-col gap-0.5 text-slate-300">
                    <span>Live Playout Input Binding</span>
                    <select
                      value={selectedLayer.binding || 'none'}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, {
                          binding: e.target.value as NewsCardCgLayerBinding,
                        })
                      }
                      className="bg-[#050811] border border-[#273759] rounded px-2 py-1 text-xs text-white"
                    >
                      {BINDING_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <textarea
                    rows={2}
                    value={selectedLayer.text || ''}
                    onChange={(e) => updateLayer(selectedLayer.id, { text: e.target.value })}
                    placeholder="Default / fallback text..."
                    className="w-full bg-[#050811] border border-[#273759] rounded px-2 py-1 text-xs text-white"
                  />
                  <div className="flex items-center gap-1.5">
                    <select
                      value={selectedLayer.fontFamily || 'Montserrat, Arial, sans-serif'}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { fontFamily: e.target.value })
                      }
                      className="flex-1 bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white"
                    >
                      {systemFonts.map((fn) => (
                        <option key={fn} value={fn}>
                          {fn}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => scanSystemFonts()}
                      className="px-2 py-1 rounded bg-[#141f36] border border-[#273759] text-[10px] text-sky-300 cursor-pointer"
                    >
                      Scan
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 items-end">
                    <label className="flex flex-col gap-0.5 text-slate-400">
                      <span>Font Size</span>
                      <input
                        type="number"
                        min={12}
                        max={180}
                        value={selectedLayer.fontSize ?? 42}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, {
                            fontSize: Math.max(12, Number(e.target.value) || 42),
                          })
                        }
                        className="bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white font-mono"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-slate-400">
                      <span>Align</span>
                      <select
                        value={selectedLayer.textAlign || 'center'}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, {
                            textAlign: e.target.value as 'left' | 'center' | 'right',
                          })
                        }
                        className="bg-[#050811] border border-[#273759] rounded px-1 py-1 text-xs text-white"
                      >
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-0.5 text-slate-400">
                      <span>Case</span>
                      <select
                        value={selectedLayer.textCase || 'original'}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, {
                            textCase: e.target.value as 'original' | 'upper' | 'lower' | 'title',
                          })
                        }
                        className="bg-[#050811] border border-[#273759] rounded px-1 py-1 text-xs text-white"
                      >
                        <option value="original">Orig</option>
                        <option value="upper">UPPER</option>
                        <option value="lower">lower</option>
                        <option value="title">Title</option>
                      </select>
                    </label>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateLayer(selectedLayer.id, {
                            fontBold: !(selectedLayer.fontBold !== false),
                          })
                        }
                        className={`flex-1 py-1 rounded border font-black cursor-pointer ${
                          selectedLayer.fontBold !== false
                            ? 'bg-sky-600 border-sky-400 text-white'
                            : 'bg-[#050811] border-[#273759] text-slate-400'
                        }`}
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateLayer(selectedLayer.id, {
                            fontItalic: !selectedLayer.fontItalic,
                          })
                        }
                        className={`flex-1 py-1 rounded border italic font-bold cursor-pointer ${
                          selectedLayer.fontItalic
                            ? 'bg-sky-600 border-sky-400 text-white'
                            : 'bg-[#050811] border-[#273759] text-slate-400'
                        }`}
                      >
                        I
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Animation In Effect & Type-Specific Options */}
              <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[#19243d]">
                <label className="flex flex-col gap-0.5 text-slate-300">
                  <span>In Animation</span>
                  <select
                    value={selectedLayer.inEffect || 'none'}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, {
                        inEffect: e.target.value as NewsCardCgLayer['inEffect'],
                      })
                    }
                    className="bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white"
                  >
                    <option value="none">None</option>
                    <option value="fade">Fade In</option>
                    <option value="slide_left">Slide Left</option>
                    <option value="slide_right">Slide Right</option>
                    <option value="slide_up">Rise Up</option>
                    <option value="zoom">Zoom In</option>
                    <option value="flash_pulse">Flash Pulse</option>
                  </select>
                </label>
                <label className="flex flex-col gap-0.5 text-slate-300">
                  <span>Speed ({(selectedLayer.animSpeed ?? 1).toFixed(1)}x)</span>
                  <input
                    type="range"
                    min={0.5}
                    max={3}
                    step={0.1}
                    value={selectedLayer.animSpeed ?? 1}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, { animSpeed: Number(e.target.value) })
                    }
                    className="accent-amber-500 mt-1"
                  />
                </label>
              </div>

              {selectedLayer.type === 'camera' && (
                <div className="p-2 rounded bg-purple-950/30 border border-purple-500/40 space-y-1.5">
                  <label className="flex items-center gap-2 text-xs text-purple-200 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedLayer.useChromaScene)}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { useChromaScene: e.target.checked })
                      }
                      className="accent-purple-500"
                    />
                    <span>Use Chroma Key &amp; CG Studio Output</span>
                  </label>
                  {onOpenChromaStudio && (
                    <button
                      type="button"
                      onClick={onOpenChromaStudio}
                      className="w-full py-1 rounded bg-purple-700 hover:bg-purple-600 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Open Chroma Key &amp; CG Studio
                    </button>
                  )}
                </div>
              )}

              {(selectedLayer.type === 'video' ||
                selectedLayer.type === 'camera' ||
                selectedLayer.type === 'image' ||
                selectedLayer.type === 'image_sequence') && (
                <label className="flex flex-col gap-0.5 text-slate-300">
                  <span>Box Fit Mode</span>
                  <select
                    value={selectedLayer.mediaFitMode || 'cover'}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, {
                        mediaFitMode: e.target.value as 'fill' | 'cover' | 'contain',
                      })
                    }
                    className="bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white"
                  >
                    <option value="fill">Fill Box (Stretch)</option>
                    <option value="cover">Crop Cover</option>
                    <option value="contain">Fit Inside</option>
                  </select>
                </label>
              )}

              {selectedLayer.type === 'video' && (
                <div className="space-y-1.5 p-2 rounded bg-sky-950/30 border border-sky-500/40">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => layerVideoInputRef.current?.click()}
                      className="flex-1 py-1.5 rounded bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span className="truncate">
                        {selectedLayer.fileName ? `Replace (${selectedLayer.fileName})` : 'Upload Video / Photo'}
                      </span>
                    </button>
                    {(selectedLayer.mediaUrl || selectedLayer.serverUrl) && (
                      <button
                        type="button"
                        onClick={() =>
                          updateLayer(selectedLayer.id, {
                            mediaUrl: '',
                            serverUrl: '',
                            fileName: '',
                          })
                        }
                        className="px-2 py-1.5 rounded bg-slate-800 hover:bg-rose-700 text-slate-200 text-[10px] font-semibold cursor-pointer"
                        title="Use active News Card playout video/photo instead"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {selectedLayer.mediaUrl || selectedLayer.serverUrl
                      ? `Direct Box Media: ${selectedLayer.fileName || 'Uploaded Clip'}`
                      : 'Currently synced with News Card Playout active Video / Photo'}
                  </div>
                </div>
              )}

              {(selectedLayer.type === 'image' || selectedLayer.type === 'logo') && (
                <button
                  type="button"
                  onClick={() => layerImageInputRef.current?.click()}
                  className="w-full py-1.5 rounded bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{selectedLayer.fileName ? `Replace (${selectedLayer.fileName})` : 'Upload Image / Logo'}</span>
                </button>
              )}

              {selectedLayer.type === 'image_sequence' && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => layerSeqInputRef.current?.click()}
                    className="flex-1 py-1.5 rounded bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Add Sequence Frames ({(selectedLayer.sequenceUrls || []).length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLayer(selectedLayer.id, { sequenceUrls: [] })}
                    className="px-2 py-1.5 rounded bg-rose-900/60 hover:bg-rose-700 text-white text-[10px] cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              )}

              {selectedLayer.type === 'swf_flash' && (
                <button
                  type="button"
                  onClick={() => layerSwfInputRef.current?.click()}
                  className="w-full py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-black text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{selectedLayer.fileName ? `SWF: ${selectedLayer.fileName}` : 'Upload SWF Flash File'}</span>
                </button>
              )}

              {selectedLayer.type === 'ticker' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="flex flex-col gap-0.5 text-slate-300">
                    <span>Direction / Roll</span>
                    <select
                      value={selectedLayer.tickerDirection || 'left'}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, {
                          tickerDirection: e.target.value as 'left' | 'right' | 'up' | 'down',
                        })
                      }
                      className="bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white"
                    >
                      <option value="left">Crawl Left &lt;&lt;</option>
                      <option value="right">Crawl Right &gt;&gt;</option>
                      <option value="up">Roll Up ^</option>
                      <option value="down">Roll Down v</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-0.5 text-slate-300">
                    <span>Speed ({(selectedLayer.tickerSpeed ?? 3.2).toFixed(1)})</span>
                    <input
                      type="range"
                      min={0.4}
                      max={12}
                      step={0.2}
                      value={selectedLayer.tickerSpeed ?? 3.2}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { tickerSpeed: Number(e.target.value) })
                      }
                      className="accent-amber-500 mt-1"
                    />
                  </label>
                </div>
              )}

              {selectedLayer.type === 'clock' && (
                <label className="flex flex-col gap-0.5 text-slate-300">
                  <span>Clock Format</span>
                  <select
                    value={selectedLayer.clockFormat || 'hh:mm AM'}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, { clockFormat: e.target.value })
                    }
                    className="bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white"
                  >
                    <option value="hh:mm AM">12-Hour (hh:mm AM)</option>
                    <option value="HH:mm:ss">24-Hour (HH:mm:ss)</option>
                    <option value="DD MMM hh:mm">Date + Time</option>
                  </select>
                </label>
              )}

              {selectedLayer.type === 'shape' && (
                <label className="flex flex-col gap-0.5 text-slate-300">
                  <span>Shape Style</span>
                  <select
                    value={selectedLayer.shapeKind || 'rounded'}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, {
                        shapeKind: e.target.value as NewsCardCgLayer['shapeKind'],
                      })
                    }
                    className="bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white"
                  >
                    <option value="rect">Rectangle</option>
                    <option value="rounded">Rounded Box</option>
                    <option value="circle">Circle / Oval</option>
                    <option value="chevron">Broadcast Chevron</option>
                  </select>
                </label>
              )}

              {selectedLayer.type === 'vector_bg' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="flex flex-col gap-0.5 text-slate-300">
                    <span>Pattern</span>
                    <select
                      value={selectedLayer.vectorPattern || 'world_dots'}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, {
                          vectorPattern: e.target.value as NewsCardVectorPattern,
                        })
                      }
                      className="bg-[#050811] border border-[#273759] rounded px-1.5 py-1 text-xs text-white"
                    >
                      {NEWS_CARD_VECTOR_PATTERNS.map((vp) => (
                        <option key={vp.id} value={vp.id}>
                          {vp.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-0.5 text-slate-300">
                    <span>Accent</span>
                    <input
                      type="color"
                      value={selectedLayer.vectorAccentColor || '#facc15'}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { vectorAccentColor: e.target.value })
                      }
                      className="w-full h-7 rounded bg-transparent cursor-pointer"
                    />
                  </label>
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 text-center text-xs text-slate-400">
              Select a layer on the stage or stack to edit its properties.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Square,
  SkipBack,
  SkipForward,
  Repeat,
  Plus,
  Trash2,
  Copy,
  Download,
  ArrowUp,
  ArrowDown,
  Music,
  Film,
  Camera,
  Image as ImageIcon,
  Type,
  Sliders,
  LayoutTemplate,
  Upload,
  Check,
  Volume2,
  VolumeX,
  RefreshCw,
  FolderPlus,
  ListVideo,
  Save,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  User,
  Megaphone,
  RotateCcw,
  Pencil,
  Radio,
  Link,
  Layers,
  Wand2,
  Palette,
} from 'lucide-react';
import {
  LiveInputConfig,
  LiveOverlayMode,
  LiveSceneConfig,
  NewsCardBgEffect,
  NewsCardCGStyle,
  NewsCardCustomCgTemplate,
  NewsCardItem,
  NewsCardMediaClip,
  NewsCardPlayoutConfig,
  NewsCardSourceType,
  NewsCardTemplateId,
  NewsCardTextEffect,
  NewsCardTextSlide,
  NewsCardVectorPattern,
  TVChannel,
} from '../types/playout';
import {
  NEWS_CARD_6_COLOR_PRESETS,
  NEWS_CARD_BG_EFFECTS,
  NEWS_CARD_TEMPLATES,
  NEWS_CARD_TEXT_EFFECTS,
  NEWS_CARD_VECTOR_PATTERNS,
  computeEffectiveNewsCardDurationSec,
  createDefaultNewsCard,
  createDefaultNewsCardCG,
  createStarterCustomCgTemplates,
  exportNewsCgTemplateJson,
  loadLocalSavedNewsCgTemplates,
  mergeNewsCgTemplateLists,
  mergeNewsCardPlayoutConfig,
  normalizeImportedNewsCgTemplate,
  normalizeTemplateId,
  renderNewsCardFrame,
  resolveActiveNewsCardMedia,
  saveLocalSavedNewsCgTemplates,
} from '../utils/newsCardEngine';
import {
  extractYouTubePlaylistId,
  extractYouTubeVideoId,
  isSupportedM3u8LiveUrl,
  isYouTubeChannelLiveUrl,
} from '../utils/youtubeLive';
import { useSystemFonts } from '../utils/systemFonts';
import {
  registerLiveMediaInVault,
  saveMediaToOfflineVault,
} from '../services/offlineMediaVault';
import { ALL_VIDEO_AND_SWF_ACCEPT, uploadMediaFileToBackend } from '../services/swfEngine';
import { liveSceneCompositor } from '../services/liveSceneCompositor';
import { videoGenerator } from '../services/videoGenerator';
import { createDefaultLiveSceneConfig } from '../utils/liveSceneHelpers';
import { NewsCardCgMakerModal } from './NewsCardCgMakerModal';
import { LiveCgSceneStudioModal } from './LiveCgSceneStudioModal';

interface NewsCardPlayoutPanelProps {
  channel: TVChannel;
  activeLiveStream?: MediaStream | null;
  onUpdateNewsCardPlayout: (
    updater:
      | NewsCardPlayoutConfig
      | ((prev: NewsCardPlayoutConfig) => NewsCardPlayoutConfig)
  ) => void;
  onPlayNewsCardNow: (
    cardIndex?: number,
    overrideCardPatch?: Partial<NewsCardItem>,
    fallbackNewCard?: NewsCardItem
  ) => void;
  onStopNewsCardPlayout: () => void;
  onNextNewsCard: () => void;
  onPrevNewsCard: () => void;
  onStartCameraCapture?: (deviceId?: string, keepNewsCardActive?: boolean) => void;
  onUpdateLiveInput?: (partial: Partial<LiveInputConfig>) => void;
  onSaveChannel?: () => void;
}

type CgEditorTab = 'template' | 'text' | 'style';

const COLOR_THEMES: Array<{
  name: string;
  bgColor1: string;
  bgColor2: string;
  cardBgColor: string;
  cardTextColor: string;
  headerLeftBg: string;
  headerLeftColor: string;
  headerRightBg: string;
  headerRightColor: string;
}> = [
  {
    name: 'Breaking Red & Yellow',
    bgColor1: '#6e0505',
    bgColor2: '#b91c1c',
    cardBgColor: '#facc15',
    cardTextColor: '#09090b',
    headerLeftBg: '#ef4444',
    headerLeftColor: '#ffffff',
    headerRightBg: '#facc15',
    headerRightColor: '#09090b',
  },
  {
    name: 'White Flash & Crimson',
    bgColor1: '#7f0606',
    bgColor2: '#b91c1c',
    cardBgColor: '#f8fafc',
    cardTextColor: '#7f1d1d',
    headerLeftBg: '#991b1b',
    headerLeftColor: '#ffffff',
    headerRightBg: '#b91c1c',
    headerRightColor: '#ffffff',
  },
  {
    name: 'Royal Crimson & Gold',
    bgColor1: '#5c0303',
    bgColor2: '#991b1b',
    cardBgColor: '#8b0000',
    cardTextColor: '#ffffff',
    headerLeftBg: '#991b1b',
    headerLeftColor: '#ffffff',
    headerRightBg: '#facc15',
    headerRightColor: '#09090b',
  },
  {
    name: 'Prime News Navy',
    bgColor1: '#0a1636',
    bgColor2: '#1d4ed8',
    cardBgColor: '#f8fafc',
    cardTextColor: '#0f172a',
    headerLeftBg: '#dc2626',
    headerLeftColor: '#ffffff',
    headerRightBg: '#facc15',
    headerRightColor: '#09090b',
  },
  {
    name: 'Royal Gold & Obsidian',
    bgColor1: '#111827',
    bgColor2: '#374151',
    cardBgColor: '#1e1b18',
    cardTextColor: '#fef08a',
    headerLeftBg: '#b45309',
    headerLeftColor: '#ffffff',
    headerRightBg: '#facc15',
    headerRightColor: '#09090b',
  },
];

const DUAL_VISUAL_TEMPLATES = new Set<NewsCardTemplateId>([
  'polimer_white',
  'polimer_red',
  'sun_dual_video',
  'video_camera_split_black',
  'camera_video_flash_black',
  'custom_cg',
]);

const REPORTER_TEMPLATES = new Set<NewsCardTemplateId>([
  'polimer_white',
  'polimer_red',
]);

function uploadMediaInBackground(
  file: File,
  onServerUrl: (serverUrl: string) => void
): { blobUrl: string; vaultId: string; fileName: string } {
  const { vaultId, blobUrl } = registerLiveMediaInVault(file);
  if (file.size <= 50 * 1024 * 1024) {
    saveMediaToOfflineVault(file, undefined, vaultId).catch(() => {});
  }
  uploadMediaFileToBackend(file)
    .then((res) => {
      if (res?.url && typeof res.url === 'string') {
        onServerUrl(res.url);
      }
    })
    .catch(() => {});
  return { blobUrl, vaultId, fileName: file.name };
}

export const NewsCardPlayoutPanel: React.FC<NewsCardPlayoutPanelProps> = ({
  channel,
  activeLiveStream,
  onUpdateNewsCardPlayout,
  onPlayNewsCardNow,
  onStopNewsCardPlayout,
  onNextNewsCard,
  onPrevNewsCard,
  onStartCameraCapture,
  onUpdateLiveInput,
  onSaveChannel,
}) => {
  const chLogoCfg = channel.graphics?.channelLogo;
  const chLogoPlaylist = Array.isArray(chLogoCfg?.playlist) ? chLogoCfg!.playlist! : [];
  const chLogoIdx = Math.max(
    0,
    Math.min(Math.max(0, chLogoPlaylist.length - 1), chLogoCfg?.currentIndex || 0)
  );
  const channelLogoUrl =
    chLogoPlaylist[chLogoIdx]?.url ||
    chLogoCfg?.url ||
    channel.graphics?.customLogoUrl ||
    '';
  const config = mergeNewsCardPlayoutConfig(channel.newsCardPlayout, channelLogoUrl);
  const [selectedCardId, setSelectedCardId] = useState<string>(
    config.activeCardId || config.cards[0]?.id || ''
  );
  const [editorTab, setEditorTab] = useState<CgEditorTab>('template');
  const [templatePage, setTemplatePage] = useState<number>(0);
  const [uploadingTag, setUploadingTag] = useState<string>('');
  const [savedToast, setSavedToast] = useState(false);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [previewAnimEpoch, setPreviewAnimEpoch] = useState<number>(() => Date.now());
  const [editingSlideId, setEditingSlideId] = useState<string | null>(null);
  const [newSlideHeadline, setNewSlideHeadline] = useState('');
  const [newSlideSubHeadline, setNewSlideSubHeadline] = useState('');
  const [ytInputUrl, setYtInputUrl] = useState('');
  const [ytResolving, setYtResolving] = useState(false);
  const [ytStatusMsg, setYtStatusMsg] = useState('');
  const [hlsInputUrl, setHlsInputUrl] = useState('');
  const [hlsStatusMsg, setHlsStatusMsg] = useState('');
  const [showCgMakerModal, setShowCgMakerModal] = useState(false);
  const [editingCgTemplate, setEditingCgTemplate] = useState<NewsCardCustomCgTemplate | null>(null);
  const [showChromaStudioModal, setShowChromaStudioModal] = useState(false);
  const [savedCgTemplates, setSavedCgTemplates] = useState<NewsCardCustomCgTemplate[]>(() =>
    mergeNewsCgTemplateLists(
      loadLocalSavedNewsCgTemplates(),
      [],
      createStarterCustomCgTemplates(channelLogoUrl)
    )
  );
  const [cgImportNotice, setCgImportNotice] = useState('');

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewCameraRef = useRef<HTMLVideoElement | null>(null);
  const previewImageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const defaultBgmInputRef = useRef<HTMLInputElement | null>(null);
  const cardBgmInputRef = useRef<HTMLInputElement | null>(null);
  const cardVideoInputRef = useRef<HTMLInputElement | null>(null);
  const cardImageInputRef = useRef<HTMLInputElement | null>(null);
  const secondaryImageInputRef = useRef<HTMLInputElement | null>(null);
  const reporterPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const newsLogoInputRef = useRef<HTMLInputElement | null>(null);
  const playlistVideoInputRef = useRef<HTMLInputElement | null>(null);
  const playlistPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const playlistPromoInputRef = useRef<HTMLInputElement | null>(null);
  const batchVideosInputRef = useRef<HTMLInputElement | null>(null);
  const customFontInputRef = useRef<HTMLInputElement | null>(null);
  const importCgTemplateInputRef = useRef<HTMLInputElement | null>(null);

  const {
    fonts: systemFonts,
    isRefreshing: isScanningFonts,
    isUploadingFont,
    refreshLocalFonts: scanSystemFonts,
    uploadCustomFont,
  } = useSystemFonts();

  const selectedIndex = Math.max(
    0,
    config.cards.findIndex((c) => c.id === selectedCardId)
  );
  const selectedCard: NewsCardItem | null =
    config.cards[selectedIndex] || config.cards[0] || null;

  const selectedMedia = resolveActiveNewsCardMedia(selectedCard);
  const totalTemplatePages = Math.max(1, Math.ceil(NEWS_CARD_TEMPLATES.length / 5));
  const safeTemplatePage = Math.max(0, Math.min(templatePage, totalTemplatePages - 1));
  const pageStartIdx = safeTemplatePage * 5;
  const pageEndIdx = Math.min(NEWS_CARD_TEMPLATES.length, pageStartIdx + 5);
  const pageTemplates = NEWS_CARD_TEMPLATES.slice(pageStartIdx, pageEndIdx);

  useEffect(() => {
    if (!selectedCard && config.cards.length > 0) {
      setSelectedCardId(config.cards[0].id);
    }
  }, [config.cards, selectedCard]);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((devs) => setVideoDevices(devs.filter((d) => d.kind === 'videoinput')))
      .catch(() => {});
  }, [activeLiveStream]);

  const refreshSavedCgTemplates = async () => {
    const starters = createStarterCustomCgTemplates(channelLogoUrl);
    try {
      const resp = await fetch('/api/news-card-cg/templates');
      if (!resp.ok) return;
      const data = await resp.json().catch(() => null);
      if (Array.isArray(data?.templates) && data.templates.length > 0) {
        const merged = mergeNewsCgTemplateLists(
          data.templates,
          loadLocalSavedNewsCgTemplates(),
          starters
        );
        setSavedCgTemplates(merged);
        saveLocalSavedNewsCgTemplates(merged);
      }
    } catch {
      const localOnly = mergeNewsCgTemplateLists(loadLocalSavedNewsCgTemplates(), [], starters);
      if (localOnly.length > 0) setSavedCgTemplates(localOnly);
    }
  };

  useEffect(() => {
    refreshSavedCgTemplates();
  }, [channelLogoUrl]);

  // Attach live video / mediaPlaylist clip / camera to mini preview video & camera elements
  useEffect(() => {
    const v = previewVideoRef.current;
    const camEl = previewCameraRef.current;
    if (!v || !selectedCard) return;
    const resolved = resolveActiveNewsCardMedia(selectedCard);
    const tplId = normalizeTemplateId(selectedCard.template);
    const needsCameraBox =
      resolved.kind === 'camera' ||
      Boolean(selectedCard.cameraEnabled) ||
      tplId === 'video_camera_split_black' ||
      tplId === 'camera_video_flash_black' ||
      (tplId === 'custom_cg' &&
        Boolean(selectedCard.customCgTemplate?.layers?.some((l) => l.type === 'camera' && l.visible !== false)));

    if (camEl) {
      if (needsCameraBox && activeLiveStream) {
        if (camEl.srcObject !== activeLiveStream) {
          camEl.removeAttribute('src');
          camEl.srcObject = activeLiveStream;
        }
        camEl.muted = true;
        camEl.play().catch(() => {});
      } else if (camEl.srcObject) {
        camEl.srcObject = null;
      }
    }

    const usesCardChroma =
      Boolean(selectedCard.cameraUseChromaScene) ||
      (tplId === 'custom_cg' &&
        Boolean(
          selectedCard.customCgTemplate?.layers?.some(
            (l) => l.type === 'camera' && l.visible !== false && l.useChromaScene
          )
        ));

    if (needsCameraBox && usesCardChroma) {
      if (!liveSceneCompositor.hasActiveLiveConfig()) {
        liveSceneCompositor.setConfig(
          channel.liveInput?.sceneConfig ||
            createDefaultLiveSceneConfig(
              selectedCard.cameraDeviceId || channel.liveInput?.cameraDeviceId
            )
        );
      }
    }

    if (resolved.kind === 'camera' && activeLiveStream) {
      if (v.srcObject !== activeLiveStream) {
        v.removeAttribute('src');
        v.srcObject = activeLiveStream;
      }
      v.muted = true;
      v.play().catch(() => {});
      return;
    }
    if (v.srcObject) {
      v.srcObject = null;
    }

    const vidSrc = resolved.kind === 'video' ? resolved.url || resolved.serverUrl : '';
    if (resolved.kind === 'video' && vidSrc) {
      if (v.dataset.loadedSrc !== vidSrc) {
        v.dataset.loadedSrc = vidSrc;
        v.src = vidSrc;
        v.loop = true;
        v.muted = true;
        v.load();
      }
      v.play().catch(() => {});
    } else {
      v.pause();
      v.removeAttribute('src');
      v.dataset.loadedSrc = '';
    }
  }, [
    selectedCard?.id,
    selectedCard?.template,
    selectedCard?.cameraEnabled,
    selectedCard?.cameraUseChromaScene,
    selectedCard?.customCgTemplate,
    selectedMedia.kind,
    selectedMedia.url,
    selectedMedia.serverUrl,
    selectedMedia.clipIndex,
    activeLiveStream,
    channel.id,
    channel.liveInput?.sceneConfig,
  ]);

  // Live 30fps mini CG canvas preview loop
  useEffect(() => {
    let rafId = 0;
    let lastDraw = 0;
    const getImage = (url: string): HTMLImageElement | null => {
      if (!url) return null;
      const cache = previewImageCacheRef.current;
      let img = cache.get(url);
      if (!img) {
        img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = url;
        cache.set(url, img);
      }
      return img.complete && img.naturalWidth > 0 ? img : null;
    };

    const draw = (ts: number) => {
      rafId = requestAnimationFrame(draw);
      if (ts - lastDraw < 33) return;
      lastDraw = ts;
      const canvas = previewCanvasRef.current;
      if (!canvas || !selectedCard) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const resolved = resolveActiveNewsCardMedia(selectedCard);
      const imgEl =
        resolved.kind === 'image' && resolved.url ? getImage(resolved.url) : null;
      const secImgEl = resolved.secondaryUrl ? getImage(resolved.secondaryUrl) : null;
      const tplId = normalizeTemplateId(selectedCard.template);
      const usesPreviewChroma =
        Boolean(selectedCard.cameraUseChromaScene) ||
        (tplId === 'custom_cg' &&
          Boolean(
            selectedCard.customCgTemplate?.layers?.some(
              (l) => l.type === 'camera' && l.visible !== false && l.useChromaScene
            )
          ));
      const previewChromaCanvas = usesPreviewChroma ? liveSceneCompositor.getLiveCanvas() : null;
      renderNewsCardFrame(ctx, selectedCard, 0, 0, canvas.width, canvas.height, ts, {
        videoElement: previewVideoRef.current,
        cameraVideoElement: previewCameraRef.current,
        cameraCanvas: previewChromaCanvas,
        fallbackCanvas: previewChromaCanvas,
        imageElement: imgEl,
        secondaryImageElement: secImgEl,
        getImage,
        getVideo: (u, hint) => videoGenerator.getOrLoadCgVideo(u, hint, true),
        fallbackChannelLogoUrl: channelLogoUrl,
        cardStartedAt: previewAnimEpoch,
      });
    };
    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [selectedCard, channelLogoUrl, previewAnimEpoch]);

  const updateConfig = (
    updater: (prev: NewsCardPlayoutConfig) => NewsCardPlayoutConfig
  ) => {
    onUpdateNewsCardPlayout((prev) =>
      updater(mergeNewsCardPlayoutConfig(prev, channelLogoUrl))
    );
  };

  const updateCardById = (cardId: string, updater: (card: NewsCardItem) => NewsCardItem, bumpAirTimestamp = false) => {
    const now = Date.now();
    updateConfig((prev) => ({
      ...prev,
      ...(bumpAirTimestamp && prev.active && prev.activeCardId === cardId
        ? { mediaClipStartedAt: now }
        : {}),
      cards: prev.cards.map((c) => (c.id === cardId ? updater(c) : c)),
    }));
  };

  const updateSelectedCard = (patch: Partial<NewsCardItem>, bumpAirTimestamp = false) => {
    if (!selectedCard) return;
    updateCardById(selectedCard.id, (c) => ({ ...c, ...patch }), bumpAirTimestamp);
  };

  const updateSelectedCardCG = (patch: Partial<NewsCardCGStyle>) => {
    if (!selectedCard) return;
    updateCardById(selectedCard.id, (c) => ({ ...c, cg: { ...c.cg, ...patch } }));
  };

  const applyCustomCgTemplateToRundown = (
    tpl: NewsCardCustomCgTemplate,
    autoPlayNow = false,
    keepModalOpen = false
  ) => {
    const clonedTpl: NewsCardCustomCgTemplate = JSON.parse(JSON.stringify(tpl));
    const layers = Array.isArray(clonedTpl.layers) ? clonedTpl.layers : [];
    const hasCamLayer = layers.some((l) => l.type === 'camera' && l.visible !== false);
    const hasChromaLayer = layers.some(
      (l) => l.type === 'camera' && l.visible !== false && l.useChromaScene
    );
    const hasVideoLayerWithMedia = layers.some(
      (l) => l.type === 'video' && l.visible !== false && Boolean(l.serverUrl || l.mediaUrl)
    );
    const headlineLayer = layers.find(
      (l) =>
        (l.type === 'breaking_headline' || l.binding === 'headline') &&
        typeof l.text === 'string' &&
        l.text.trim().length > 0
    );
    const subLayer = layers.find(
      (l) => l.binding === 'subHeadline' && typeof l.text === 'string' && l.text.trim().length > 0
    );

    if (selectedCard) {
      const nextSource: NewsCardSourceType =
        selectedCard.sourceType === 'card_only'
          ? hasCamLayer
            ? 'camera'
            : hasVideoLayerWithMedia
              ? 'video'
              : selectedCard.sourceType
          : selectedCard.sourceType;
      const patch: Partial<NewsCardItem> = {
        template: 'custom_cg',
        customCgTemplateId: clonedTpl.id,
        customCgTemplate: clonedTpl,
        sourceType: nextSource,
        cameraEnabled: hasCamLayer || Boolean(selectedCard.cameraEnabled),
        ...(hasChromaLayer ? { cameraUseChromaScene: true } : {}),
        ...(clonedTpl.name &&
        (selectedCard.title.startsWith('Full Breaking') ||
          selectedCard.title.startsWith('Custom CG') ||
          selectedCard.title.startsWith('Half Breaking'))
          ? { title: clonedTpl.name }
          : {}),
      };
      updateCardById(selectedCard.id, (c) => ({ ...c, ...patch }), autoPlayNow);
      if (autoPlayNow) {
        onPlayNewsCardNow(selectedIndex, patch);
      }
    } else {
      const newCard = createDefaultNewsCard(
        'custom_cg',
        {
          title: clonedTpl.name || 'Custom CG News Card',
          sourceType: hasCamLayer ? 'camera' : 'video',
          cameraEnabled: hasCamLayer,
          cameraUseChromaScene: hasChromaLayer,
          customCgTemplateId: clonedTpl.id,
          customCgTemplate: clonedTpl,
          ...(headlineLayer?.text ? { headlineText: headlineLayer.text } : {}),
          ...(subLayer?.text ? { subHeadlineText: subLayer.text } : {}),
        },
        channelLogoUrl
      );
      if (autoPlayNow) {
        onPlayNewsCardNow(0, undefined, newCard);
      } else {
        updateConfig((prev) => ({
          ...prev,
          activeCardId: newCard.id,
          currentIndex: prev.cards.length,
          cards: [...prev.cards, newCard],
        }));
      }
      setSelectedCardId(newCard.id);
    }

    setEditingCgTemplate(clonedTpl);
    setPreviewAnimEpoch(Date.now());
    if (!keepModalOpen) {
      setShowCgMakerModal(false);
    }
    window.setTimeout(() => onSaveChannel?.(), 60);
  };

  const handleSwitchTemplate = (tpl: NewsCardTemplateId) => {
    if (!selectedCard) return;
    const safeTpl = normalizeTemplateId(tpl);
    const nextCg = createDefaultNewsCardCG(safeTpl, channelLogoUrl);
    nextCg.fontFamily = selectedCard.cg.fontFamily || nextCg.fontFamily;
    nextCg.logoUrl = selectedCard.cg.logoUrl || channelLogoUrl;
    nextCg.locationText = selectedCard.cg.locationText || 'Salem';
    nextCg.reporterName = selectedCard.cg.reporterName || nextCg.reporterName;
    nextCg.reporterPhotoUrl = selectedCard.cg.reporterPhotoUrl || '';
    const nextSource: NewsCardSourceType =
      safeTpl === 'full_breaking'
        ? 'card_only'
        : selectedCard.sourceType === 'card_only'
          ? 'video'
          : selectedCard.sourceType;
    const isCameraSplitTpl =
      safeTpl === 'video_camera_split_black' || safeTpl === 'camera_video_flash_black';
    const nextCustomCg =
      safeTpl === 'custom_cg'
        ? selectedCard.customCgTemplate || savedCgTemplates[0] || createStarterCustomCgTemplates(channelLogoUrl)[0]
        : selectedCard.customCgTemplate;
    updateSelectedCard({
      template: safeTpl,
      sourceType: nextSource,
      cameraEnabled: isCameraSplitTpl ? true : selectedCard.cameraEnabled,
      customCgTemplate: nextCustomCg,
      customCgTemplateId: nextCustomCg?.id || selectedCard.customCgTemplateId,
      bgmEnabled: safeTpl === 'full_breaking' ? true : selectedCard.bgmEnabled,
      cg: nextCg,
    });
    setPreviewAnimEpoch(Date.now());
  };

  const handleAddCard = (tpl: NewsCardTemplateId) => {
    const newCard = createDefaultNewsCard(tpl, {}, channelLogoUrl);
    updateConfig((prev) => ({
      ...prev,
      cards: [...prev.cards, newCard],
    }));
    setSelectedCardId(newCard.id);
    setPreviewAnimEpoch(Date.now());
  };

  const handleDuplicateCard = (card: NewsCardItem) => {
    const copy: NewsCardItem = {
      ...card,
      id: `ncard_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: `${card.title} (Copy)`,
      cg: { ...card.cg },
      mediaPlaylist: (card.mediaPlaylist || []).map((m) => ({
        ...m,
        id: `nclip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      })),
      textSlides: (card.textSlides || []).map((s) => ({
        ...s,
        id: `nslide_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      })),
    };
    updateConfig((prev) => ({
      ...prev,
      cards: [...prev.cards, copy],
    }));
    setSelectedCardId(copy.id);
  };

  const handleRemoveCard = (cardId: string) => {
    updateConfig((prev) => {
      const nextCards = prev.cards.filter((c) => c.id !== cardId);
      const nextIdx = Math.max(0, Math.min(nextCards.length - 1, prev.currentIndex));
      return {
        ...prev,
        cards: nextCards,
        currentIndex: nextIdx,
        activeCardId: nextCards[nextIdx]?.id || null,
        active: nextCards.length > 0 ? prev.active : false,
      };
    });
  };

  const handleMoveCard = (idx: number, dir: -1 | 1) => {
    updateConfig((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.cards.length) return prev;
      const arr = [...prev.cards];
      const [item] = arr.splice(idx, 1);
      arr.splice(target, 0, item);
      return { ...prev, cards: arr };
    });
  };

  // Instant 0ms upload helpers (immediately bind blobUrl for instant Preview + PGM OUT playback, persist serverUrl in background)
  const handleUploadDefaultBgm = (file: File) => {
    setUploadingTag('default-bgm');
    const { blobUrl, fileName } = uploadMediaInBackground(file, (serverUrl) => {
      updateConfig((prev) => ({
        ...prev,
        defaultBgmUrl: serverUrl,
        defaultBgmFileName: fileName,
      }));
      setUploadingTag('');
    });
    updateConfig((prev) => ({
      ...prev,
      defaultBgmUrl: blobUrl,
      defaultBgmFileName: fileName,
    }));
    setTimeout(() => setUploadingTag((t) => (t === 'default-bgm' ? '' : t)), 1500);
  };

  const handleUploadCardBgm = (file: File) => {
    if (!selectedCard) return;
    const cardId = selectedCard.id;
    setUploadingTag('card-bgm');
    const { blobUrl, fileName } = uploadMediaInBackground(file, (serverUrl) => {
      updateCardById(cardId, (c) => ({ ...c, bgmUrl: serverUrl, bgmFileName: fileName }));
      setUploadingTag('');
    });
    updateCardById(cardId, (c) => ({
      ...c,
      bgmUrl: blobUrl,
      bgmFileName: fileName,
      bgmEnabled: true,
    }));
    setTimeout(() => setUploadingTag((t) => (t === 'card-bgm' ? '' : t)), 1500);
  };

  const handleUploadCardVideo = (file: File) => {
    if (!selectedCard) return;
    const cardId = selectedCard.id;
    const targetIdx = selectedIndex;
    const baseTitle = file.name.replace(/\.[^.]+$/, '');
    const clipId = `nclip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setUploadingTag('card-video');
    const { blobUrl, vaultId, fileName } = uploadMediaInBackground(file, (serverUrl) => {
      updateCardById(cardId, (c) => ({
        ...c,
        serverUrl,
        videoUrl: c.videoUrl || serverUrl,
        mediaPlaylist: (c.mediaPlaylist || []).map((m) =>
          m.id === clipId
            ? { ...m, serverUrl, url: m.url || serverUrl }
            : m
        ),
      }));
      setUploadingTag('');
      window.setTimeout(() => onSaveChannel?.(), 40);
    });
    updateCardById(
      cardId,
      (c) => {
        const isGeneric =
          c.title.startsWith('Full Breaking') ||
          c.title.startsWith('Half Breaking') ||
          c.title.startsWith('Headlines') ||
          c.title.startsWith('White Flash') ||
          c.title.startsWith('Crimson Flash') ||
          c.title.startsWith('Gold Split') ||
          c.title.startsWith('Dual Visual') ||
          c.title.startsWith('3D Studio') ||
          c.title.startsWith('Arrow Flash') ||
          c.title.startsWith('Crystal Bevel');
        const hasExistingList = (c.mediaPlaylist || []).length > 0;
        const nextPlaylist = hasExistingList
          ? [
              {
                id: clipId,
                title: baseTitle,
                kind: 'video' as const,
                url: blobUrl,
                serverUrl: '',
                fileName,
                vaultId,
                durationSec: c.durationSec || 15,
              },
              ...(c.mediaPlaylist || []),
            ]
          : c.mediaPlaylist || [];
        return {
          ...c,
          sourceType: 'video',
          videoUrl: blobUrl,
          serverUrl: '',
          videoFileName: fileName,
          vaultId,
          mediaPlaylist: nextPlaylist,
          activeMediaIndex: 0,
          title: isGeneric ? baseTitle : c.title,
        };
      },
      true
    );
    // Immediately play uploaded news video on PGM OUT + 2nd Display
    onPlayNewsCardNow(targetIdx);
    setTimeout(() => setUploadingTag((t) => (t === 'card-video' ? '' : t)), 1500);
  };

  const handleUploadCardImage = (file: File) => {
    if (!selectedCard) return;
    const cardId = selectedCard.id;
    const targetIdx = selectedIndex;
    const baseTitle = file.name.replace(/\.[^.]+$/, '');
    const clipId = `nclip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setUploadingTag('card-image');
    const { blobUrl, vaultId, fileName } = uploadMediaInBackground(file, (serverUrl) => {
      updateCardById(cardId, (c) => ({
        ...c,
        imageServerUrl: serverUrl,
        imageUrl: c.imageUrl || serverUrl,
        mediaPlaylist: (c.mediaPlaylist || []).map((m) =>
          m.id === clipId
            ? { ...m, serverUrl, url: m.url || serverUrl }
            : m
        ),
      }));
      setUploadingTag('');
      window.setTimeout(() => onSaveChannel?.(), 40);
    });
    updateCardById(
      cardId,
      (c) => {
        const hasExistingList = (c.mediaPlaylist || []).length > 0;
        const nextPlaylist = hasExistingList
          ? [
              {
                id: clipId,
                title: baseTitle,
                kind: 'image' as const,
                url: blobUrl,
                serverUrl: '',
                fileName,
                vaultId,
                durationSec: c.durationSec || 10,
              },
              ...(c.mediaPlaylist || []),
            ]
          : c.mediaPlaylist || [];
        return {
          ...c,
          sourceType: 'image',
          imageUrl: blobUrl,
          imageServerUrl: '',
          imageFileName: fileName,
          mediaPlaylist: nextPlaylist,
          activeMediaIndex: 0,
        };
      },
      true
    );
    // Immediately display uploaded news photo on PGM OUT + 2nd Display
    onPlayNewsCardNow(targetIdx);
    setTimeout(() => setUploadingTag((t) => (t === 'card-image' ? '' : t)), 1500);
  };

  const handleUploadSecondaryImage = (file: File) => {
    if (!selectedCard) return;
    const cardId = selectedCard.id;
    setUploadingTag('secondary-image');
    const { blobUrl, fileName } = uploadMediaInBackground(file, (serverUrl) => {
      updateCardById(cardId, (c) => ({
        ...c,
        secondaryMediaServerUrl: serverUrl,
        secondaryMediaUrl: c.secondaryMediaUrl || serverUrl,
      }));
      setUploadingTag('');
      window.setTimeout(() => onSaveChannel?.(), 40);
    });
    updateCardById(cardId, (c) => ({
      ...c,
      secondaryMediaUrl: blobUrl,
      secondaryMediaServerUrl: '',
      secondaryMediaFileName: fileName,
      secondaryMediaType: 'image',
    }));
    setTimeout(() => setUploadingTag((t) => (t === 'secondary-image' ? '' : t)), 1500);
  };

  const handleUploadReporterPhoto = (file: File) => {
    if (!selectedCard) return;
    const cardId = selectedCard.id;
    setUploadingTag('reporter-photo');
    const { blobUrl } = uploadMediaInBackground(file, (serverUrl) => {
      updateCardById(cardId, (c) => ({
        ...c,
        cg: {
          ...c.cg,
          reporterPhotoUrl:
            c.cg.reporterPhotoUrl === blobUrl ? serverUrl : c.cg.reporterPhotoUrl,
        },
      }));
      setUploadingTag('');
      window.setTimeout(() => onSaveChannel?.(), 40);
    });
    updateCardById(cardId, (c) => ({
      ...c,
      cg: { ...c.cg, reporterPhotoUrl: blobUrl },
    }));
    setTimeout(() => setUploadingTag((t) => (t === 'reporter-photo' ? '' : t)), 1500);
  };

  const handleUploadNewsLogo = (file: File) => {
    if (!selectedCard) return;
    const cardId = selectedCard.id;
    setUploadingTag('news-logo');
    const { blobUrl } = uploadMediaInBackground(file, (serverUrl) => {
      updateCardById(cardId, (c) => ({
        ...c,
        cg: {
          ...c.cg,
          showLogoBadge: true,
          logoUrl: c.cg.logoUrl === blobUrl ? serverUrl : c.cg.logoUrl,
        },
      }));
      setUploadingTag('');
      window.setTimeout(() => onSaveChannel?.(), 40);
    });
    updateCardById(cardId, (c) => ({
      ...c,
      cg: { ...c.cg, showLogoBadge: true, logoUrl: blobUrl },
    }));
    setTimeout(() => setUploadingTag((t) => (t === 'news-logo' ? '' : t)), 1500);
  };

  const handleApplyNewsLogoToAllCards = () => {
    if (!selectedCard) return;
    const targetLogoUrl = selectedCard.cg.logoUrl || channelLogoUrl || '';
    const targetShow = selectedCard.cg.showLogoBadge !== false;
    updateConfig((prev) => ({
      ...prev,
      cards: prev.cards.map((card) => ({
        ...card,
        cg: {
          ...card.cg,
          showLogoBadge: targetShow,
          logoUrl: targetLogoUrl,
        },
      })),
    }));
  };

  // Per-card multi-media playlist: + Add Video / + Add Photo / + Add Promo or Ad
  const handleAddMediaClipsToCard = (
    files: FileList,
    kind: NewsCardMediaClip['kind']
  ) => {
    if (!selectedCard) return;
    const arr = Array.from(files);
    if (arr.length === 0) return;
    const cardId = selectedCard.id;
    setUploadingTag(`clip-${kind}`);

    const createdClips: NewsCardMediaClip[] = arr.map((file, idx) => {
      const clipId = `nclip_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      const isImg = kind === 'image' || file.type.startsWith('image/');
      const resolvedKind: NewsCardMediaClip['kind'] = isImg ? 'image' : kind;
      const { blobUrl, vaultId, fileName } = uploadMediaInBackground(file, (serverUrl) => {
        updateCardById(cardId, (c) => ({
          ...c,
          mediaPlaylist: (c.mediaPlaylist || []).map((m) =>
            m.id === clipId ? { ...m, serverUrl, url: m.url || serverUrl } : m
          ),
        }));
        window.setTimeout(() => onSaveChannel?.(), 40);
      });
      return {
        id: clipId,
        title: file.name.replace(/\.[^.]+$/, ''),
        kind: resolvedKind,
        url: blobUrl,
        serverUrl: '',
        fileName,
        vaultId,
        durationSec: isImg ? 8 : 15,
      };
    });

    updateCardById(
      cardId,
      (c) => {
        const existing = c.mediaPlaylist || [];
        const nextList = [...existing, ...createdClips];
        const firstNew = createdClips[0];
        return {
          ...c,
          sourceType:
            c.sourceType === 'card_only'
              ? firstNew.kind === 'image'
                ? 'image'
                : 'video'
              : c.sourceType,
          mediaPlaylist: nextList,
          activeMediaIndex: existing.length === 0 ? 0 : c.activeMediaIndex || 0,
        };
      },
      true
    );
    setTimeout(() => setUploadingTag(''), 1200);
  };

  const handleAddMainPlaylistClipToCard = (clipId: string) => {
    if (!selectedCard || !clipId) return;
    const clip = (channel.playlist || []).find((c) => c.id === clipId);
    if (!clip) return;
    const newItem: NewsCardMediaClip = {
      id: `nclip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: clip.title || clip.fileName || 'News Video',
      kind: 'video',
      url: clip.serverUrl || clip.videoUrl || clip.url || '',
      serverUrl: clip.serverUrl || '',
      fileName: clip.fileName || clip.title || '',
      vaultId: clip.vaultId || '',
      durationSec: Math.max(5, Math.round(clip.duration || 15)),
    };
    updateCardById(
      selectedCard.id,
      (c) => {
        const existing = c.mediaPlaylist || [];
        return {
          ...c,
          sourceType: c.sourceType === 'card_only' ? 'video' : c.sourceType,
          mediaPlaylist: [...existing, newItem],
          activeMediaIndex: existing.length === 0 ? 0 : c.activeMediaIndex || 0,
        };
      },
      true
    );
  };

  const handleBatchImportVideos = (files: FileList) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setUploadingTag('batch-videos');
    const created: NewsCardItem[] = arr.map((file, idx) => {
      const cardId = `ncard_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      const cleanTitle = file.name.replace(/\.[^.]+$/, '');
      const { blobUrl, vaultId, fileName } = uploadMediaInBackground(file, (serverUrl) => {
        updateCardById(cardId, (c) => ({
          ...c,
          serverUrl,
          videoUrl: c.videoUrl || serverUrl,
        }));
        window.setTimeout(() => onSaveChannel?.(), 40);
      });
      return createDefaultNewsCard(
        'news_headline',
        {
          id: cardId,
          title: cleanTitle,
          headlineText: cleanTitle,
          sourceType: 'video',
          videoUrl: blobUrl,
          serverUrl: '',
          videoFileName: fileName,
          vaultId,
          autoVideoDuration: true,
        },
        channelLogoUrl
      );
    });
    if (created.length > 0) {
      updateConfig((prev) => ({
        ...prev,
        cards: [...prev.cards, ...created],
      }));
      setSelectedCardId(created[0].id);
    }
    setTimeout(() => setUploadingTag(''), 1200);
  };

  const handleImportFromMainPlaylist = () => {
    const enabledClips = (channel.playlist || []).filter((c) => c.enabled !== false);
    if (enabledClips.length === 0) return;
    const newCards: NewsCardItem[] = enabledClips.slice(0, 25).map((clip) =>
      createDefaultNewsCard(
        'news_headline',
        {
          title: clip.title || clip.fileName || 'News Video',
          headlineText: clip.title || 'Breaking News Report',
          sourceType: 'video',
          videoUrl: clip.serverUrl || clip.videoUrl || clip.url || '',
          serverUrl: clip.serverUrl || '',
          videoFileName: clip.fileName || clip.title || '',
          vaultId: clip.vaultId || '',
          durationSec: Math.max(10, Math.round(clip.duration || 20)),
          autoVideoDuration: true,
        },
        channelLogoUrl
      )
    );
    updateConfig((prev) => ({
      ...prev,
      cards: [...prev.cards, ...newCards],
    }));
    if (newCards[0]) setSelectedCardId(newCards[0].id);
  };

  // Multi-Breaking-Text Slides CRUD
  const handleAddTextSlide = () => {
    if (!selectedCard) return;
    const txt = newSlideHeadline.trim() || selectedCard.headlineText || 'Breaking News Flash...';
    const slide: NewsCardTextSlide = {
      id: `nslide_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      headlineText: txt,
      subHeadlineText: newSlideSubHeadline.trim(),
      durationSec: selectedCard.slideIntervalSec || 6,
    };
    updateCardById(selectedCard.id, (c) => ({
      ...c,
      textSlides: [...(c.textSlides || []), slide],
    }));
    setNewSlideHeadline('');
    setNewSlideSubHeadline('');
    setPreviewAnimEpoch(Date.now());
  };

  const handleUpdateTextSlide = (slideId: string, patch: Partial<NewsCardTextSlide>) => {
    if (!selectedCard) return;
    updateCardById(selectedCard.id, (c) => ({
      ...c,
      textSlides: (c.textSlides || []).map((s) => (s.id === slideId ? { ...s, ...patch } : s)),
    }));
  };

  const handleDeleteTextSlide = (slideId: string) => {
    if (!selectedCard) return;
    updateCardById(selectedCard.id, (c) => ({
      ...c,
      textSlides: (c.textSlides || []).filter((s) => s.id !== slideId),
    }));
    if (editingSlideId === slideId) setEditingSlideId(null);
  };

  const handleMoveTextSlide = (idx: number, dir: -1 | 1) => {
    if (!selectedCard) return;
    updateCardById(selectedCard.id, (c) => {
      const list = [...(c.textSlides || [])];
      const target = idx + dir;
      if (target < 0 || target >= list.length) return c;
      const [item] = list.splice(idx, 1);
      list.splice(target, 0, item);
      return { ...c, textSlides: list };
    });
  };

  const handleSaveToast = () => {
    if (onSaveChannel) onSaveChannel();
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  const templateShortLabel = (tpl: NewsCardTemplateId): string => {
    const safe = normalizeTemplateId(tpl);
    return NEWS_CARD_TEMPLATES.find((t) => t.id === safe)?.shortLabel || 'News Card';
  };

  const isDualVisual = selectedCard
    ? DUAL_VISUAL_TEMPLATES.has(normalizeTemplateId(selectedCard.template))
    : false;
  const hasReporterSlot = selectedCard
    ? REPORTER_TEMPLATES.has(normalizeTemplateId(selectedCard.template))
    : false;

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#070a12] text-slate-100 overflow-hidden">
      {/* Hidden File Inputs */}
      <input
        ref={defaultBgmInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.aac,.ogg,.m4a"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadDefaultBgm(f);
          e.target.value = '';
        }}
      />
      <input
        ref={cardBgmInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.aac,.ogg,.m4a"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadCardBgm(f);
          e.target.value = '';
        }}
      />
      <input
        ref={cardVideoInputRef}
        type="file"
        accept={ALL_VIDEO_AND_SWF_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadCardVideo(f);
          e.target.value = '';
        }}
      />
      <input
        ref={cardImageInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadCardImage(f);
          e.target.value = '';
        }}
      />
      <input
        ref={secondaryImageInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadSecondaryImage(f);
          e.target.value = '';
        }}
      />
      <input
        ref={reporterPhotoInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadReporterPhoto(f);
          e.target.value = '';
        }}
      />
      <input
        ref={newsLogoInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.svg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadNewsLogo(f);
          e.target.value = '';
        }}
      />
      <input
        ref={playlistVideoInputRef}
        type="file"
        multiple
        accept={ALL_VIDEO_AND_SWF_ACCEPT}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) handleAddMediaClipsToCard(e.target.files, 'video');
          e.target.value = '';
        }}
      />
      <input
        ref={playlistPhotoInputRef}
        type="file"
        multiple
        accept="image/*,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) handleAddMediaClipsToCard(e.target.files, 'image');
          e.target.value = '';
        }}
      />
      <input
        ref={playlistPromoInputRef}
        type="file"
        multiple
        accept={`${ALL_VIDEO_AND_SWF_ACCEPT},image/*,.png,.jpg,.jpeg,.webp`}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) handleAddMediaClipsToCard(e.target.files, 'promo');
          e.target.value = '';
        }}
      />
      <input
        ref={batchVideosInputRef}
        type="file"
        multiple
        accept={ALL_VIDEO_AND_SWF_ACCEPT}
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleBatchImportVideos(e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={customFontInputRef}
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          const res = await uploadCustomFont(f);
          if (res?.success && res.family) {
            updateSelectedCardCG({ fontFamily: res.family });
          }
        }}
      />
      <video
        ref={previewVideoRef}
        className="fixed bottom-0 right-0 w-16 h-9 opacity-1 pointer-events-none -z-10"
        playsInline
        autoPlay
        muted
        loop
        crossOrigin="anonymous"
        onLoadedMetadata={(e) => {
          e.currentTarget.play().catch(() => {});
        }}
        onCanPlay={(e) => {
          e.currentTarget.play().catch(() => {});
        }}
      />
      <video
        ref={previewCameraRef}
        className="fixed bottom-0 right-16 w-16 h-9 opacity-1 pointer-events-none -z-10"
        playsInline
        autoPlay
        muted
        onLoadedMetadata={(e) => {
          e.currentTarget.play().catch(() => {});
        }}
        onCanPlay={(e) => {
          e.currentTarget.play().catch(() => {});
        }}
      />

      {/* TOP TRANSPORT & BGM BAR */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0b0f19] border-b border-[#1f293d]">
        <div className="flex flex-wrap items-center gap-1.5">
          {!config.active ? (
            <button
              type="button"
              onClick={() => onPlayNewsCardNow(selectedIndex)}
              disabled={config.cards.length === 0}
              className="px-3.5 py-1.5 rounded bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Play News Playout</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStopNewsCardPlayout}
              className="px-3.5 py-1.5 rounded bg-rose-700 hover:bg-rose-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop News (Return Main)</span>
            </button>
          )}

          <button
            type="button"
            onClick={onPrevNewsCard}
            disabled={config.cards.length < 2}
            className="p-1.5 rounded bg-[#141b2d] hover:bg-[#1e2942] border border-[#28354f] text-slate-200 disabled:opacity-40 cursor-pointer"
            title="Previous News Card"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onNextNewsCard}
            disabled={config.cards.length < 2}
            className="p-1.5 rounded bg-[#141b2d] hover:bg-[#1e2942] border border-[#28354f] text-slate-200 disabled:opacity-40 cursor-pointer"
            title="Next News Card"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() =>
              updateConfig((prev) => ({ ...prev, loopPlaylist: !prev.loopPlaylist }))
            }
            className={`px-2.5 py-1.5 rounded text-xs font-semibold border flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              config.loopPlaylist
                ? 'bg-amber-600/20 border-amber-500 text-amber-300'
                : 'bg-[#141b2d] border-[#28354f] text-slate-400'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            <span>{config.loopPlaylist ? 'Loop ON' : 'Loop OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => defaultBgmInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded bg-[#141b2d] hover:bg-[#1e2942] border border-[#28354f] text-xs font-semibold text-sky-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            title="Set Default Background Music (MP3/WAV) for Breaking News Cards"
          >
            <Music className="w-3.5 h-3.5" />
            <span className="max-w-[130px] truncate">
              {uploadingTag === 'default-bgm'
                ? 'Uploading BGM...'
                : config.defaultBgmFileName || 'Default BGM Music'}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setEditingCgTemplate(
                selectedCard &&
                  normalizeTemplateId(selectedCard.template) === 'custom_cg' &&
                  selectedCard.customCgTemplate
                  ? JSON.parse(JSON.stringify(selectedCard.customCgTemplate))
                  : null
              );
              setShowCgMakerModal(true);
            }}
            className="px-2.5 py-1.5 rounded bg-indigo-700 hover:bg-indigo-600 border border-indigo-400/50 text-white text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Open Full Broadcast News Card CG Maker Studio"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>CG Maker Studio</span>
          </button>
          <button
            type="button"
            onClick={() => setShowChromaStudioModal(true)}
            className="px-2.5 py-1.5 rounded bg-teal-700 hover:bg-teal-600 border border-teal-400/50 text-white text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Open Chroma Key & Live CG Scene Studio for News Card Camera Box"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Chroma Key &amp; CG</span>
          </button>
          <button
            type="button"
            onClick={() => batchVideosInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded bg-[#141b2d] hover:bg-[#1e2942] border border-[#28354f] text-xs font-semibold text-emerald-300 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>{uploadingTag === 'batch-videos' ? 'Adding...' : 'Add News Videos'}</span>
          </button>
          <button
            type="button"
            onClick={handleImportFromMainPlaylist}
            disabled={!channel.playlist || channel.playlist.length === 0}
            className="px-2.5 py-1.5 rounded bg-[#141b2d] hover:bg-[#1e2942] border border-[#28354f] text-xs font-semibold text-amber-300 disabled:opacity-40 flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Convert Main Playlist videos into News Headline Cards"
          >
            <ListVideo className="w-3.5 h-3.5" />
            <span>From Playlist</span>
          </button>
          <button
            type="button"
            onClick={handleSaveToast}
            className="px-2.5 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            {savedToast ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            <span>{savedToast ? 'Saved' : 'Save'}</span>
          </button>
        </div>
      </div>

      {/* QUICK-ADD 12-TEMPLATE STRIP (PAGINATED 5 PER PAGE WITH BACK / MORE) */}
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 bg-[#090d17] border-b border-[#1b2336]">
        <span className="text-[11px] font-semibold text-slate-400 mr-0.5">
          Add Card ({pageStartIdx + 1}-{pageEndIdx}/{NEWS_CARD_TEMPLATES.length}):
        </span>
        {safeTemplatePage > 0 && (
          <button
            type="button"
            onClick={() => setTemplatePage(Math.max(0, safeTemplatePage - 1))}
            className="px-2 py-1 rounded bg-[#1a243b] hover:bg-[#243252] border border-amber-500/60 text-[11px] font-bold text-amber-300 flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
          >
            <ChevronLeft className="w-3 h-3" />
            <span>Back</span>
          </button>
        )}
        {pageTemplates.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            onClick={() => handleAddCard(tpl.id)}
            className="px-2.5 py-1 rounded bg-[#131a2a] hover:bg-[#1e2942] border border-[#283652] text-[11px] font-semibold text-slate-100 flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title={tpl.description}
          >
            <Plus className="w-3 h-3 text-amber-400" />
            <span>{tpl.shortLabel}</span>
          </button>
        ))}
        {safeTemplatePage < totalTemplatePages - 1 && (
          <button
            type="button"
            onClick={() =>
              setTemplatePage(Math.min(totalTemplatePages - 1, safeTemplatePage + 1))
            }
            className="px-2 py-1 rounded bg-[#1a243b] hover:bg-[#243252] border border-amber-500/60 text-[11px] font-bold text-amber-300 flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
          >
            <span>
              More ({Math.min(5, NEWS_CARD_TEMPLATES.length - pageEndIdx)})
            </span>
            <ChevronRight className="w-3 h-3" />
          </button>
        )}
        <span className="ml-auto text-[11px] text-slate-400 font-mono tabular-nums">
          {config.cards.filter((c) => c.enabled !== false).length}/{config.cards.length} active
          {config.active ? ' · ON AIR' : ' · STANDBY'}
        </span>
      </div>

      {/* MAIN SPLIT WORKSPACE: LEFT RUNDOWN PLAYLIST + RIGHT CG STUDIO EDITOR */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* LEFT COLUMN: NEWS CARD PLAYLIST RUNDOWN */}
        <div className="lg:col-span-5 flex flex-col min-h-0 border-r border-[#1f293d] bg-[#080c15]">
          <div className="flex-1 overflow-y-auto divide-y divide-[#172033]">
            {config.cards.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-xs text-slate-400">
                  No news cards in the rundown yet.
                </p>
                <button
                  type="button"
                  onClick={() => handleAddCard('full_breaking')}
                  className="px-3 py-1.5 rounded bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer"
                >
                  Add First Breaking Card
                </button>
              </div>
            ) : (
              config.cards.map((card, idx) => {
                const isSelected = selectedCard?.id === card.id;
                const isOnAir =
                  config.active &&
                  (config.activeCardId === card.id || config.currentIndex === idx);
                const clipCount = (card.mediaPlaylist || []).length;
                const slideCount = (card.textSlides || []).length;
                return (
                  <div
                    key={card.id}
                    onClick={() => {
                      setSelectedCardId(card.id);
                      setPreviewAnimEpoch(Date.now());
                    }}
                    className={`px-3 py-2 flex items-start gap-2 cursor-pointer transition-colors ${
                      isOnAir
                        ? 'bg-red-950/50'
                        : isSelected
                          ? 'bg-[#121a2d]'
                          : 'hover:bg-[#0d1322]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={card.enabled !== false}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        updateCardById(card.id, (c) => ({ ...c, enabled: checked }));
                      }}
                      className="mt-1 accent-amber-500 cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white truncate">
                          {idx + 1}. {card.title || 'Untitled News Card'}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                          {card.autoVideoDuration !== false &&
                          (card.sourceType === 'video' || clipCount > 0)
                            ? clipCount > 1
                              ? `${clipCount} Clips`
                              : 'Full Video'
                            : `${card.durationSec}s`}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {templateShortLabel(card.template)}
                        {' · '}
                        {clipCount > 0
                          ? `Playlist (${clipCount})`
                          : card.sourceType === 'card_only'
                            ? 'Card + BGM'
                            : card.sourceType === 'camera'
                              ? 'Live Camera'
                              : card.sourceType === 'image'
                                ? card.imageFileName || 'Photo'
                                : card.videoFileName || 'News Video'}
                        {slideCount > 0 ? ` · ${slideCount + 1} Slides` : ''}
                        {card.bgmEnabled ? ' · BGM' : ''}
                        {isOnAir ? ' · ON AIR' : ''}
                      </div>
                      <div className="text-[11px] text-amber-200/80 truncate mt-0.5">
                        {(card.headlineText || '').replace(/\s*\n\s*/g, ' ')}
                      </div>
                    </div>
                    <div
                      className="flex items-center gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(normalizeTemplateId(card.template) === 'custom_cg' ||
                        Boolean(card.customCgTemplate)) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCardId(card.id);
                            const tplToEdit =
                              card.customCgTemplate ||
                              savedCgTemplates.find((t) => t.id === card.customCgTemplateId) ||
                              savedCgTemplates[0] ||
                              createStarterCustomCgTemplates(channelLogoUrl)[0];
                            setEditingCgTemplate(JSON.parse(JSON.stringify(tplToEdit)));
                            setShowCgMakerModal(true);
                          }}
                          className="p-1.5 rounded bg-indigo-700 hover:bg-indigo-600 text-amber-300 cursor-pointer"
                          title="Edit Loaded Custom CG Layout, Colors, Text & Media"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCardId(card.id);
                          onPlayNewsCardNow(idx);
                        }}
                        className={`p-1.5 rounded text-white cursor-pointer ${
                          isOnAir
                            ? 'bg-red-600'
                            : 'bg-emerald-700 hover:bg-emerald-600'
                        }`}
                        title="Take This Card ON AIR Immediately"
                      >
                        <Play className="w-3 h-3 fill-current" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveCard(idx, -1)}
                        disabled={idx === 0}
                        className="p-1 rounded bg-[#151e33] hover:bg-[#1f2c4a] text-slate-300 disabled:opacity-30 cursor-pointer"
                        title="Move Up"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveCard(idx, 1)}
                        disabled={idx === config.cards.length - 1}
                        className="p-1 rounded bg-[#151e33] hover:bg-[#1f2c4a] text-slate-300 disabled:opacity-30 cursor-pointer"
                        title="Move Down"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicateCard(card)}
                        className="p-1 rounded bg-[#151e33] hover:bg-[#1f2c4a] text-slate-300 cursor-pointer"
                        title="Duplicate Card"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveCard(card.id)}
                        className="p-1 rounded bg-[#151e33] hover:bg-rose-700 text-slate-300 hover:text-white cursor-pointer"
                        title="Delete Card"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: LIVE CG PREVIEW + CHARACTER GENERATOR EDITOR */}
        <div className="lg:col-span-7 flex flex-col min-h-0 bg-[#0a0f1c] overflow-y-auto p-3 space-y-3">
          {selectedCard ? (
            <>
              {/* LIVE 16:9 MINI BROADCAST CG MONITOR */}
              <div className="flex flex-col sm:flex-row items-stretch gap-3">
                <div className="w-full sm:w-64 shrink-0 bg-black rounded border border-[#263450] overflow-hidden aspect-video relative">
                  <canvas
                    ref={previewCanvasRef}
                    width={640}
                    height={360}
                    className="w-full h-full block"
                  />
                  <button
                    type="button"
                    onClick={() => setPreviewAnimEpoch(Date.now())}
                    className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 hover:bg-black text-[10px] font-semibold text-amber-300 border border-amber-500/40 flex items-center gap-1 cursor-pointer"
                    title="Replay Entrance Animation"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>Replay FX</span>
                  </button>
                </div>
                <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Card Name in Rundown
                    </label>
                    <input
                      type="text"
                      value={selectedCard.title}
                      onChange={(e) => updateSelectedCard({ title: e.target.value })}
                      className="w-full bg-[#060911] border border-[#273552] rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onPlayNewsCardNow(selectedIndex)}
                      className="px-3 py-1.5 rounded bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>Take Card ON AIR</span>
                    </button>
                    {(normalizeTemplateId(selectedCard.template) === 'custom_cg' ||
                      Boolean(selectedCard.customCgTemplate)) && (
                      <button
                        type="button"
                        onClick={() => {
                          const tplToEdit =
                            selectedCard.customCgTemplate ||
                            savedCgTemplates.find(
                              (t) => t.id === selectedCard.customCgTemplateId
                            ) ||
                            savedCgTemplates[0] ||
                            createStarterCustomCgTemplates(channelLogoUrl)[0];
                          setEditingCgTemplate(JSON.parse(JSON.stringify(tplToEdit)));
                          setShowCgMakerModal(true);
                        }}
                        className="px-2.5 py-1.5 rounded bg-indigo-700 hover:bg-indigo-600 border border-indigo-400/50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        title="Edit Loaded Custom CG Template"
                      >
                        <Pencil className="w-3 h-3 text-amber-300" />
                        <span>Edit CG</span>
                      </button>
                    )}
                    <select
                      value={selectedCard.overlayMode || 'news_card_only'}
                      onChange={(e) =>
                        updateSelectedCard({
                          overlayMode: e.target.value as NewsCardItem['overlayMode'],
                        })
                      }
                      className="bg-[#060911] border border-[#273552] rounded px-2 py-1.5 text-[11px] text-slate-200"
                      title="Channel CG Overlays during this News Card"
                    >
                      <option value="news_card_only">CG Mode: News Card Only</option>
                      <option value="with_channel_logo">CG Mode: Card + Channel Logo</option>
                      <option value="all_overlays">CG Mode: Card + All Channel Overlays</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        updateSelectedCardCG({ showBottomBar: !selectedCard.cg.showBottomBar })
                      }
                      className={`px-2.5 py-1.5 rounded text-[11px] font-bold border cursor-pointer whitespace-nowrap ${
                        selectedCard.cg.showBottomBar
                          ? 'bg-emerald-700/30 border-emerald-500 text-emerald-300'
                          : 'bg-[#141b2d] border-[#28354f] text-slate-400'
                      }`}
                      title="Turn Bottom News Scroll ON or OFF for this template"
                    >
                      Ticker: {selectedCard.cg.showBottomBar ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>
              </div>

              {/* CG STUDIO TABS */}
              <div className="flex items-center gap-1 border-b border-[#1f2b42] pb-2">
                <button
                  type="button"
                  onClick={() => setEditorTab('template')}
                  className={`px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    editorTab === 'template'
                      ? 'bg-amber-500 text-black'
                      : 'bg-[#121a2c] text-slate-300 hover:text-white'
                  }`}
                >
                  <LayoutTemplate className="w-3.5 h-3.5" />
                  <span>Templates, Media &amp; BGM</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditorTab('text')}
                  className={`px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    editorTab === 'text'
                      ? 'bg-amber-500 text-black'
                      : 'bg-[#121a2c] text-slate-300 hover:text-white'
                  }`}
                >
                  <Type className="w-3.5 h-3.5" />
                  <span>Breaking Text &amp; Slides</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditorTab('style')}
                  className={`px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    editorTab === 'style'
                      ? 'bg-amber-500 text-black'
                      : 'bg-[#121a2c] text-slate-300 hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Animations, Glitter &amp; Fonts</span>
                </button>
              </div>

              {/* TAB 1: 12 TEMPLATES (5 PER PAGE), MULTI-MEDIA PLAYLIST, REPORTER & BGM */}
              {editorTab === 'template' && (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Select Broadcast Template (Page {safeTemplatePage + 1}/{totalTemplatePages}: {pageStartIdx + 1}–{pageEndIdx} of {NEWS_CARD_TEMPLATES.length})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setTemplatePage(Math.max(0, safeTemplatePage - 1))}
                          disabled={safeTemplatePage === 0}
                          className="px-2 py-0.5 rounded bg-[#141d31] hover:bg-[#1e2c4a] disabled:opacity-40 border border-[#2a3b5c] text-[11px] font-semibold text-amber-300 flex items-center gap-0.5 cursor-pointer"
                        >
                          <ChevronLeft className="w-3 h-3" />
                          <span>Back</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setTemplatePage(
                              Math.min(totalTemplatePages - 1, safeTemplatePage + 1)
                            )
                          }
                          disabled={safeTemplatePage >= totalTemplatePages - 1}
                          className="px-2 py-0.5 rounded bg-[#141d31] hover:bg-[#1e2c4a] disabled:opacity-40 border border-[#2a3b5c] text-[11px] font-semibold text-amber-300 flex items-center gap-0.5 cursor-pointer"
                        >
                          <span>Next</span>
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                      {pageTemplates.map((tpl) => {
                        const active = normalizeTemplateId(selectedCard.template) === tpl.id;
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => handleSwitchTemplate(tpl.id)}
                            className={`p-2 rounded border text-left transition cursor-pointer ${
                              active
                                ? 'bg-red-950/70 border-amber-400 text-white'
                                : 'bg-[#0e1525] border-[#24324d] text-slate-300 hover:border-slate-500'
                            }`}
                          >
                            <div className="text-[11px] font-bold truncate">{tpl.shortLabel}</div>
                            <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-2 leading-tight">
                              {tpl.description}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* SAVED CG MAKER TEMPLATES (SYSTEM LIBRARY: APPLY / EXPORT / IMPORT / EDIT / DELETE) */}
                  <div className="p-2.5 rounded bg-[#0c1222] border border-indigo-500/40 space-y-2">
                    <input
                      ref={importCgTemplateInputRef}
                      type="file"
                      accept=".json,.ashcg,.ashcg.json,application/json"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const parsed = JSON.parse(await file.text());
                          const imported = normalizeImportedNewsCgTemplate(parsed);
                          if (!imported) {
                            setCgImportNotice('Invalid .ashcg.json template file.');
                            return;
                          }
                          const nextMerged = mergeNewsCgTemplateLists(
                            [imported],
                            savedCgTemplates,
                            createStarterCustomCgTemplates(channelLogoUrl)
                          );
                          setSavedCgTemplates(nextMerged);
                          saveLocalSavedNewsCgTemplates(nextMerged);
                          applyCustomCgTemplateToRundown(imported, false, true);
                          await fetch('/api/news-card-cg/templates', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ template: imported }),
                          }).catch(() => {});
                          onSaveChannel?.();
                          setCgImportNotice(`Imported "${imported.name}"!`);
                          setTimeout(() => setCgImportNotice(''), 2500);
                        } catch {
                          setCgImportNotice('Could not read CG template file.');
                        }
                      }}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11px] font-bold text-indigo-300 flex items-center gap-1.5">
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Saved News Card CG Maker Templates ({savedCgTemplates.length})</span>
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => importCgTemplateInputRef.current?.click()}
                          className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-600 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                          title="Upload portable CG template (.ashcg.json) from another computer"
                        >
                          <Upload className="w-3 h-3" />
                          <span>Upload CG File</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCgTemplate(
                              selectedCard &&
                                normalizeTemplateId(selectedCard.template) === 'custom_cg' &&
                                selectedCard.customCgTemplate
                                ? JSON.parse(JSON.stringify(selectedCard.customCgTemplate))
                                : null
                            );
                            setShowCgMakerModal(true);
                          }}
                          className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Open CG Maker Studio</span>
                        </button>
                      </div>
                    </div>
                    {cgImportNotice && (
                      <div className="text-[10px] text-amber-300 font-semibold px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30">
                        {cgImportNotice}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
                      {savedCgTemplates.map((tpl) => {
                        const isAssigned =
                          normalizeTemplateId(selectedCard.template) === 'custom_cg' &&
                          (selectedCard.customCgTemplateId === tpl.id ||
                            selectedCard.customCgTemplate?.id === tpl.id);
                        return (
                          <div
                            key={tpl.id}
                            className={`p-1.5 rounded border flex items-center justify-between gap-1.5 ${
                              isAssigned
                                ? 'bg-indigo-950/60 border-amber-400 text-white'
                                : 'bg-[#070b15] border-[#212e4a] text-slate-300'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] font-bold truncate">{tpl.name}</div>
                              <div className="text-[9px] text-slate-400 truncate">
                                {tpl.layers?.length || 0} layers · {tpl.vectorPattern || 'none'}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  applyCustomCgTemplateToRundown(tpl, false, true);
                                }}
                                className="px-1.5 py-0.5 rounded bg-sky-700 hover:bg-sky-600 text-white text-[10px] font-bold cursor-pointer"
                                title="Load this CG template into News Card"
                              >
                                Use
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const clean = (tpl.name || 'news_card_cg').trim().replace(/[^a-zA-Z0-9_-]+/g, '_');
                                  const blob = new Blob([exportNewsCgTemplateJson(tpl)], {
                                    type: 'application/json',
                                  });
                                  const url = URL.createObjectURL(blob);
                                  const a = document.createElement('a');
                                  a.href = url;
                                  a.download = `${clean || 'news_card_cg'}.ashcg.json`;
                                  document.body.appendChild(a);
                                  a.click();
                                  document.body.removeChild(a);
                                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                                }}
                                className="p-1 rounded bg-[#141e33] hover:bg-indigo-700 text-sky-300 hover:text-white cursor-pointer"
                                title="Download / Export CG Template File (.ashcg.json)"
                              >
                                <Download className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const cloned: NewsCardCustomCgTemplate = JSON.parse(JSON.stringify(tpl));
                                  setEditingCgTemplate(cloned);
                                  applyCustomCgTemplateToRundown(cloned, false, true);
                                  setShowCgMakerModal(true);
                                }}
                                className="p-1 rounded bg-[#141e33] hover:bg-[#1e2c4a] text-amber-300 cursor-pointer"
                                title="Edit in CG Maker Studio"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextLocal = savedCgTemplates.filter((item) => item.id !== tpl.id);
                                  setSavedCgTemplates(nextLocal);
                                  saveLocalSavedNewsCgTemplates(nextLocal);
                                  try {
                                    await fetch(
                                      `/api/news-card-cg/templates/${encodeURIComponent(tpl.id)}`,
                                      { method: 'DELETE' }
                                    );
                                    await refreshSavedCgTemplates();
                                  } catch {}
                                }}
                                className="p-1 rounded bg-[#141e33] hover:bg-rose-700 text-slate-300 hover:text-white cursor-pointer"
                                title="Delete Saved CG Template"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* SOURCE TYPE PICKER */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'card_only', label: 'Card + BGM Only', icon: Music },
                        { id: 'video', label: 'News Video', icon: Film },
                        { id: 'camera', label: 'Live Camera / HDMI', icon: Camera },
                        { id: 'image', label: 'Photo / Poster', icon: ImageIcon },
                        { id: 'youtube', label: 'YouTube Live / Link', icon: Link },
                        { id: 'hls', label: 'HLS / M3U8 Live', icon: Radio },
                      ] as const
                    ).map((src) => {
                      const Icon = src.icon;
                      const active = selectedCard.sourceType === src.id;
                      return (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => {
                            updateSelectedCard({ sourceType: src.id }, true);
                            if (src.id === 'camera' && onStartCameraCapture) {
                              onStartCameraCapture(selectedCard.cameraDeviceId || undefined, true);
                            }
                            if (src.id === 'youtube') {
                              setYtInputUrl(selectedCard.youtubeUrl || '');
                            }
                            if (src.id === 'hls') {
                              setHlsInputUrl(selectedCard.hlsUrl || '');
                            }
                          }}
                          className={`px-2.5 py-2 rounded border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                            active
                              ? 'bg-sky-600 border-sky-400 text-white'
                              : 'bg-[#0e1525] border-[#24324d] text-slate-300 hover:text-white'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{src.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* PRIMARY VIDEO SOURCE CONTROLS */}
                  {selectedCard.sourceType === 'video' && (
                    <div className="p-2.5 rounded bg-[#0d1424] border border-[#22304c] space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => cardVideoInputRef.current?.click()}
                          className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {uploadingTag === 'card-video'
                              ? 'Loading Video...'
                              : 'Upload News Video'}
                          </span>
                        </button>
                        <select
                          value=""
                          onChange={(e) => {
                            const clipId = e.target.value;
                            const clip = (channel.playlist || []).find((c) => c.id === clipId);
                            if (!clip) return;
                            updateSelectedCard(
                              {
                                sourceType: 'video',
                                videoUrl: clip.serverUrl || clip.videoUrl || clip.url || '',
                                serverUrl: clip.serverUrl || '',
                                videoFileName: clip.fileName || clip.title || '',
                                vaultId: clip.vaultId || '',
                                durationSec: Math.max(10, Math.round(clip.duration || 20)),
                              },
                              true
                            );
                          }}
                          className="flex-1 min-w-[160px] bg-[#060911] border border-[#273552] rounded px-2 py-1.5 text-xs text-slate-200"
                        >
                          <option value="">Or Pick Video from Main Playlist...</option>
                          {(channel.playlist || []).map((clip) => (
                            <option key={clip.id} value={clip.id}>
                              {clip.title || clip.fileName}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedCard({ videoMuted: !selectedCard.videoMuted })
                          }
                          className="px-2.5 py-1.5 rounded bg-[#162036] border border-[#293856] text-xs flex items-center gap-1 cursor-pointer"
                        >
                          {selectedCard.videoMuted ? (
                            <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                          )}
                          <span>{selectedCard.videoMuted ? 'Muted' : 'Audio ON'}</span>
                        </button>
                      </div>
                      <div className="text-[11px] text-slate-300 font-mono truncate">
                        Primary Video: {selectedCard.videoFileName || 'None selected'}
                      </div>
                    </div>
                  )}

                  {/* PRIMARY PHOTO SOURCE CONTROLS */}
                  {selectedCard.sourceType === 'image' && (
                    <div className="p-2.5 rounded bg-[#0d1424] border border-[#22304c] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => cardImageInputRef.current?.click()}
                          className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {uploadingTag === 'card-image' ? 'Loading...' : 'Upload Photo / Poster'}
                          </span>
                        </button>
                        <span className="text-[11px] font-mono text-slate-300 truncate max-w-[220px]">
                          {selectedCard.imageFileName || 'No photo uploaded'}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* LIVE CAMERA SOURCE CONTROLS */}
                  {selectedCard.sourceType === 'camera' && (
                    <div className="p-2.5 rounded bg-[#0d1424] border border-[#22304c] flex flex-wrap items-center gap-2">
                      <select
                        value={selectedCard.cameraDeviceId || ''}
                        onChange={(e) => {
                          const devId = e.target.value;
                          updateSelectedCard({ cameraDeviceId: devId });
                          if (onStartCameraCapture) {
                            onStartCameraCapture(devId || undefined, true);
                          }
                        }}
                        className="flex-1 min-w-[180px] bg-[#060911] border border-[#273552] rounded px-2 py-1.5 text-xs text-slate-200"
                      >
                        <option value="">Default Live Camera / Capture Card</option>
                        {videoDevices.map((d, i) => (
                          <option key={d.deviceId || i} value={d.deviceId}>
                            {d.label || `Camera / HDMI Input ${i + 1}`}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          if (onStartCameraCapture) {
                            onStartCameraCapture(selectedCard.cameraDeviceId || undefined, true);
                          }
                          if (!config.active) {
                            onPlayNewsCardNow(selectedIndex);
                          }
                        }}
                        className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold cursor-pointer"
                      >
                        Start Live Camera
                      </button>
                    </div>
                  )}

                  {/* YOUTUBE LIVE / VIDEO / PLAYLIST SOURCE CONTROLS */}
                  {selectedCard.sourceType === 'youtube' && (
                    <div className="p-2.5 rounded bg-[#0d1424] border border-[#22304c] space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={ytInputUrl || selectedCard.youtubeUrl || ''}
                          onChange={(e) => setYtInputUrl(e.target.value)}
                          placeholder="Paste YouTube Live / Video / Channel / Playlist URL..."
                          className="flex-1 min-w-[200px] bg-[#060911] border border-[#273552] rounded px-2.5 py-1.5 text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={ytResolving}
                          onClick={async () => {
                            const raw = (ytInputUrl || selectedCard.youtubeUrl || '').trim();
                            if (!raw) return;
                            setYtResolving(true);
                            setYtStatusMsg('');
                            try {
                              let vidId = extractYouTubeVideoId(raw) || '';
                              const playlistId = extractYouTubePlaylistId(raw);
                              const isChannelLive = isYouTubeChannelLiveUrl(raw);
                              const isLiveLink = isChannelLive || /\/live\b/i.test(raw);
                              let queueItems: any[] = [];
                              if (!vidId || Boolean(playlistId) || isChannelLive) {
                                const resp = await fetch('/api/live/youtube/resolve', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ url: raw }),
                                });
                                if (resp.ok) {
                                  const data = await resp.json().catch(() => null);
                                  if (Array.isArray(data?.items) && data.items.length > 0) {
                                    queueItems = data.items
                                      .filter((it: any) => it && it.videoId)
                                      .map((it: any, i: number) => ({
                                        id: `ncyt_${Date.now()}_${i}`,
                                        url: it.url || `https://www.youtube.com/watch?v=${it.videoId}`,
                                        videoId: it.videoId,
                                        title: it.title || `YouTube #${i + 1}`,
                                        isLive: Boolean(it.isLive),
                                        enabled: true,
                                      }));
                                    vidId = queueItems[0]?.videoId || vidId;
                                  } else if (data?.videoId) {
                                    vidId = data.videoId;
                                  }
                                }
                              }
                              if (vidId) {
                                if (queueItems.length === 0) {
                                  queueItems = [
                                    {
                                      id: `ncyt_${Date.now()}`,
                                      url: raw,
                                      videoId: vidId,
                                      title: `YouTube (${vidId})`,
                                      isLive: isLiveLink,
                                      enabled: true,
                                    },
                                  ];
                                }
                                updateSelectedCard(
                                  {
                                    sourceType: 'youtube',
                                    youtubeUrl: raw,
                                    youtubeVideoId: vidId,
                                    youtubeQueue: queueItems,
                                    youtubeQueueIndex: 0,
                                  },
                                  true
                                );
                                setYtStatusMsg(
                                  queueItems.length > 1
                                    ? `Loaded YouTube Playlist (${queueItems.length} videos)`
                                    : `Loaded YouTube Video / Live (${vidId})`
                                );
                                if (!config.active) {
                                  onPlayNewsCardNow(selectedIndex);
                                }
                              } else {
                                setYtStatusMsg('Enter a valid YouTube Live, Video, or Playlist link.');
                              }
                            } catch {
                              setYtStatusMsg('Could not resolve YouTube link.');
                            } finally {
                              setYtResolving(false);
                            }
                          }}
                          className="px-3 py-1.5 rounded bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                        >
                          {ytResolving ? 'Loading...' : 'Load YouTube Live'}
                        </button>
                      </div>
                      <div className="text-[11px] text-slate-300 font-mono truncate">
                        {ytStatusMsg ||
                          (selectedCard.youtubeVideoId
                            ? `Active YouTube ID: ${selectedCard.youtubeVideoId} (${(selectedCard.youtubeQueue || []).length || 1} item)`
                            : 'Paste any YouTube Live, Video, or Playlist URL and click Load')}
                      </div>
                    </div>
                  )}

                  {/* HLS / M3U8 LIVE STREAM SOURCE CONTROLS */}
                  {selectedCard.sourceType === 'hls' && (
                    <div className="p-2.5 rounded bg-[#0d1424] border border-[#22304c] space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={hlsInputUrl || selectedCard.hlsUrl || ''}
                          onChange={(e) => setHlsInputUrl(e.target.value)}
                          placeholder="https://example.com/live/stream.m3u8"
                          className="flex-1 min-w-[200px] bg-[#060911] border border-[#273552] rounded px-2.5 py-1.5 text-xs text-white font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const raw = (hlsInputUrl || selectedCard.hlsUrl || '').trim();
                            const check = isSupportedM3u8LiveUrl(raw);
                            if (!check.valid) {
                              setHlsStatusMsg(
                                check.isRejectedRtmp
                                  ? 'RTMP/RTSP not supported directly — paste an HTTP(S) .m3u8 HLS link.'
                                  : 'Please enter a valid HTTP(S) .m3u8 HLS stream URL.'
                              );
                              return;
                            }
                            setHlsInputUrl(check.normalizedUrl);
                            setHlsStatusMsg(`HLS Stream Ready: ${check.normalizedUrl}`);
                            updateSelectedCard(
                              {
                                sourceType: 'hls',
                                hlsUrl: check.normalizedUrl,
                              },
                              true
                            );
                            if (!config.active) {
                              onPlayNewsCardNow(selectedIndex);
                            }
                          }}
                          className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                        >
                          Load HLS / M3U8
                        </button>
                      </div>
                      <div className="text-[11px] text-slate-300 font-mono truncate">
                        {hlsStatusMsg ||
                          (selectedCard.hlsUrl
                            ? `Active HLS Stream: ${selectedCard.hlsUrl}`
                            : 'Paste any live .m3u8 stream link for News Card video playback')}
                      </div>
                    </div>
                  )}

                  {/* SIMULTANEOUS LIVE CAMERA BOX + CHROMA KEY & CG STUDIO */}
                  <div className="p-2.5 rounded bg-[#0c1424] border border-teal-500/40 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-xs font-bold text-teal-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedCard.cameraEnabled)}
                          onChange={(e) => {
                            const nextVal = e.target.checked;
                            updateSelectedCard({ cameraEnabled: nextVal });
                            if (nextVal && onStartCameraCapture) {
                              onStartCameraCapture(selectedCard.cameraDeviceId || undefined, true);
                            }
                          }}
                          className="accent-teal-400"
                        />
                        <Camera className="w-3.5 h-3.5" />
                        <span>Enable Camera Box (Split / Overlay Input)</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowChromaStudioModal(true)}
                        className="px-2.5 py-1 rounded bg-teal-700 hover:bg-teal-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Layers className="w-3 h-3" />
                        <span>Open Chroma Key &amp; CG Studio</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedCard.cameraDeviceId || ''}
                        onChange={(e) => {
                          const devId = e.target.value;
                          updateSelectedCard({ cameraDeviceId: devId, cameraEnabled: true });
                          if (onStartCameraCapture) {
                            onStartCameraCapture(devId || undefined, true);
                          }
                        }}
                        className="flex-1 min-w-[160px] bg-[#060911] border border-[#273552] rounded px-2 py-1 text-xs text-slate-200"
                      >
                        <option value="">Default Camera / HDMI Capture</option>
                        {videoDevices.map((d, i) => (
                          <option key={d.deviceId || i} value={d.deviceId}>
                            {d.label || `Camera Input ${i + 1}`}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          updateSelectedCard({ cameraEnabled: true });
                          if (onStartCameraCapture) {
                            onStartCameraCapture(selectedCard.cameraDeviceId || undefined, true);
                          }
                        }}
                        className="px-2.5 py-1 rounded bg-sky-700 hover:bg-sky-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Start Camera
                      </button>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedCard.cameraUseChromaScene)}
                          onChange={(e) =>
                            updateSelectedCard({
                              cameraEnabled: true,
                              cameraUseChromaScene: e.target.checked,
                            })
                          }
                          className="accent-teal-400"
                        />
                        <span>Use Chroma Key &amp; CG Scene</span>
                      </label>
                    </div>
                  </div>

                  {/* MEDIA FIT-TO-BOX MODE (VIDEO / CAMERA / PHOTO) */}
                  {selectedCard.sourceType !== 'card_only' && (
                    <div className="p-2 rounded bg-[#0d1424] border border-[#22304c] flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Video / Camera Box Fit:
                      </span>
                      <div className="flex items-center gap-1">
                        {(
                          [
                            { id: 'fill', label: 'Fill Box (100% Stretch)' },
                            { id: 'cover', label: 'Crop Fill' },
                            { id: 'contain', label: 'Fit Inside' },
                          ] as const
                        ).map((opt) => {
                          const activeFit = (selectedCard.cg.mediaFitMode || 'fill') === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateSelectedCardCG({ mediaFitMode: opt.id })}
                              className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                                activeFit
                                  ? 'bg-amber-500 border-amber-400 text-black'
                                  : 'bg-[#080d19] border-[#253352] text-slate-300 hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* PER-CARD MULTI-MEDIA PLAYLIST (+ VIDEO / + PHOTO / + PROMO & AD) */}
                  {selectedCard.sourceType !== 'card_only' && (
                    <div className="p-2.5 rounded bg-[#0b1222] border border-[#223352] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-[11px] font-bold text-amber-300">
                          Card Media Playlist ({(selectedCard.mediaPlaylist || []).length} clips — plays one by one inside this card)
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            onClick={() => playlistVideoInputRef.current?.click()}
                            className="px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Video</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => playlistPhotoInputRef.current?.click()}
                            className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-600 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Photo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => playlistPromoInputRef.current?.click()}
                            className="px-2 py-1 rounded bg-purple-700 hover:bg-purple-600 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Megaphone className="w-3 h-3" />
                            <span>+ Promo / Ad</span>
                          </button>
                          {(channel.playlist || []).length > 0 && (
                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value) handleAddMainPlaylistClipToCard(e.target.value);
                              }}
                              className="bg-[#060911] border border-[#293a5a] rounded px-1.5 py-1 text-[11px] text-slate-200 max-w-[145px]"
                            >
                              <option value="">+ Main Clip...</option>
                              {(channel.playlist || []).map((clip) => (
                                <option key={clip.id} value={clip.id}>
                                  {clip.title || clip.fileName}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>

                      {(selectedCard.mediaPlaylist || []).length > 0 && (
                        <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                          {(selectedCard.mediaPlaylist || []).map((clip, cIdx) => {
                            const isActiveClip = (selectedCard.activeMediaIndex || 0) === cIdx;
                            return (
                              <div
                                key={clip.id}
                                className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] ${
                                  isActiveClip
                                    ? 'bg-red-950/50 border-amber-400 text-white'
                                    : 'bg-[#070b15] border-[#1d2a42] text-slate-300'
                                }`}
                              >
                                <span className="font-mono text-[10px] text-slate-400 w-4">
                                  {cIdx + 1}.
                                </span>
                                <span
                                  className={`px-1 py-0.5 rounded text-[9px] font-bold uppercase ${
                                    clip.kind === 'image'
                                      ? 'bg-sky-900 text-sky-200'
                                      : clip.kind === 'promo' || clip.kind === 'ad'
                                        ? 'bg-purple-900 text-purple-200'
                                        : 'bg-emerald-900 text-emerald-200'
                                  }`}
                                >
                                  {clip.kind}
                                </span>
                                <span className="flex-1 truncate font-medium">
                                  {clip.title || clip.fileName}
                                </span>
                                {clip.kind === 'image' && (
                                  <label className="flex items-center gap-1 text-[10px] text-slate-400 shrink-0">
                                    <input
                                      type="number"
                                      min={2}
                                      max={300}
                                      value={clip.durationSec || 8}
                                      onChange={(e) => {
                                        const val = Math.max(2, Number(e.target.value) || 8);
                                        updateCardById(selectedCard.id, (c) => ({
                                          ...c,
                                          mediaPlaylist: (c.mediaPlaylist || []).map((m) =>
                                            m.id === clip.id ? { ...m, durationSec: val } : m
                                          ),
                                        }));
                                      }}
                                      className="w-11 bg-[#060911] border border-[#2a3b5c] rounded px-1 py-0.5 text-[10px] text-white font-mono"
                                    />
                                    <span>s</span>
                                  </label>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSelectedCard({ activeMediaIndex: cIdx }, true)
                                  }
                                  className="p-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white cursor-pointer"
                                  title="Play This Clip Now"
                                >
                                  <Play className="w-2.5 h-2.5 fill-current" />
                                </button>
                                <button
                                  type="button"
                                  disabled={cIdx === 0}
                                  onClick={() => {
                                    updateCardById(selectedCard.id, (c) => {
                                      const arr = [...(c.mediaPlaylist || [])];
                                      const [it] = arr.splice(cIdx, 1);
                                      arr.splice(cIdx - 1, 0, it);
                                      return { ...c, mediaPlaylist: arr };
                                    });
                                  }}
                                  className="p-1 rounded bg-[#141e33] hover:bg-[#1e2c4a] disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowUp className="w-2.5 h-2.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={cIdx === (selectedCard.mediaPlaylist || []).length - 1}
                                  onClick={() => {
                                    updateCardById(selectedCard.id, (c) => {
                                      const arr = [...(c.mediaPlaylist || [])];
                                      const [it] = arr.splice(cIdx, 1);
                                      arr.splice(cIdx + 1, 0, it);
                                      return { ...c, mediaPlaylist: arr };
                                    });
                                  }}
                                  className="p-1 rounded bg-[#141e33] hover:bg-[#1e2c4a] disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowDown className="w-2.5 h-2.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateCardById(selectedCard.id, (c) => {
                                      const next = (c.mediaPlaylist || []).filter(
                                        (m) => m.id !== clip.id
                                      );
                                      return {
                                        ...c,
                                        mediaPlaylist: next,
                                        activeMediaIndex: Math.max(
                                          0,
                                          Math.min(next.length - 1, c.activeMediaIndex || 0)
                                        ),
                                      };
                                    }, true);
                                  }}
                                  className="p-1 rounded bg-[#141e33] hover:bg-rose-700 text-slate-300 hover:text-white cursor-pointer"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* DUAL VISUAL SLOT & REPORTER CONTROLS */}
                  {(isDualVisual || hasReporterSlot) && (
                    <div className="p-2.5 rounded bg-[#0d1424] border border-[#22304c] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {isDualVisual && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-semibold text-slate-300">
                            2nd Visual Photo (Dual Split Slot)
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => secondaryImageInputRef.current?.click()}
                              className="px-2.5 py-1 rounded bg-sky-700 hover:bg-sky-600 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Upload className="w-3 h-3" />
                              <span>
                                {uploadingTag === 'secondary-image'
                                  ? 'Loading...'
                                  : 'Upload 2nd Photo'}
                              </span>
                            </button>
                            {selectedCard.secondaryMediaUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateSelectedCard({
                                    secondaryMediaUrl: '',
                                    secondaryMediaFileName: '',
                                  })
                                }
                                className="px-2 py-1 rounded bg-rose-900/60 hover:bg-rose-700 text-white text-[10px] cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate font-mono">
                            {selectedCard.secondaryMediaFileName ||
                              'Auto-uses 2nd playlist photo or live frame'}
                          </div>
                        </div>
                      )}

                      {hasReporterSlot && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-semibold text-slate-300">
                            Reporter Name &amp; Photo
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={selectedCard.cg.reporterName || ''}
                              onChange={(e) =>
                                updateSelectedCardCG({ reporterName: e.target.value })
                              }
                              placeholder="சேலம் செய்தியாளர்"
                              className="flex-1 min-w-0 bg-[#060911] border border-[#273552] rounded px-2 py-1 text-[11px] text-white"
                            />
                            <button
                              type="button"
                              onClick={() => reporterPhotoInputRef.current?.click()}
                              className="px-2 py-1 rounded bg-[#162036] hover:bg-[#1f2d4b] border border-[#2b3c5e] text-[11px] text-sky-300 flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <User className="w-3 h-3" />
                              <span>Photo</span>
                            </button>
                            {selectedCard.cg.reporterPhotoUrl && (
                              <button
                                type="button"
                                onClick={() => updateSelectedCardCG({ reporterPhotoUrl: '' })}
                                className="px-1.5 py-1 rounded bg-rose-900/60 hover:bg-rose-700 text-white text-[10px] cursor-pointer"
                              >
                                ×
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* DURATION MODE (FULL VIDEO vs FIXED DURATION LOOP) & BGM CONTROLS */}
                  <div className="p-2.5 rounded bg-[#0d1424] border border-[#22304c] grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-300">
                        Card Playback Duration &amp; Loop
                      </div>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedCard.autoVideoDuration !== false}
                          onChange={(e) =>
                            updateSelectedCard({ autoVideoDuration: e.target.checked })
                          }
                          className="accent-amber-500"
                        />
                        <span>Play full video / clips then skip to next news</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-400">
                          {selectedCard.autoVideoDuration === false
                            ? 'Fixed Duration (Video Loops):'
                            : 'Card / Photo Hold Time:'}
                        </span>
                        <input
                          type="number"
                          min={3}
                          max={3600}
                          value={selectedCard.durationSec}
                          onChange={(e) =>
                            updateSelectedCard({
                              durationSec: Math.max(3, Number(e.target.value) || 15),
                            })
                          }
                          className="w-20 bg-[#060911] border border-[#273552] rounded px-2 py-1 text-xs text-white font-mono"
                        />
                        <span className="text-[11px] text-slate-400">sec</span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedCard.bgmEnabled)}
                            onChange={(e) =>
                              updateSelectedCard({ bgmEnabled: e.target.checked })
                            }
                            className="accent-amber-500"
                          />
                          <span>Background Music (BGM)</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => cardBgmInputRef.current?.click()}
                          className="px-2 py-0.5 rounded bg-[#162036] hover:bg-[#1f2d4b] border border-[#2b3c5e] text-[10px] font-semibold text-sky-300 flex items-center gap-1 cursor-pointer"
                        >
                          <Music className="w-3 h-3" />
                          <span>
                            {uploadingTag === 'card-bgm' ? 'Loading...' : 'Card BGM'}
                          </span>
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-slate-400">Vol</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={selectedCard.bgmVolume ?? 85}
                          onChange={(e) =>
                            updateSelectedCard({ bgmVolume: Number(e.target.value) })
                          }
                          className="flex-1 accent-amber-500"
                        />
                        <span className="text-[10px] font-mono text-slate-300 w-8 text-right">
                          {selectedCard.bgmVolume ?? 85}%
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate font-mono">
                        {selectedCard.bgmFileName ||
                          config.defaultBgmFileName ||
                          'Upload Default BGM or Card BGM'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: BREAKING TEXT, MULTI-SLIDE BREAKING POINTS & BARS */}
              {editorTab === 'text' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Main Breaking News / Headline Text (Press Enter for Multi-Line)
                    </label>
                    <textarea
                      rows={3}
                      value={selectedCard.headlineText}
                      onChange={(e) => updateSelectedCard({ headlineText: e.target.value })}
                      className="w-full bg-[#060911] border border-[#273552] rounded px-2.5 py-2 text-sm text-white focus:outline-none focus:border-amber-400"
                      placeholder="Put your Breaking news text here..."
                    />
                  </div>

                  {/* QUICK TAMIL / MULTI-LINE SPACING STRIP */}
                  <div className="p-2 rounded bg-[#0d1424] border border-[#22304c] grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                    <label className="flex flex-col gap-1 text-slate-300">
                      <span className="flex justify-between">
                        <span>Line Space (Tamil 2nd Line)</span>
                        <span className="font-mono text-amber-300">
                          {(selectedCard.cg.lineHeight ?? 1.45).toFixed(2)}x
                        </span>
                      </span>
                      <input
                        type="range"
                        min={1.0}
                        max={2.4}
                        step={0.05}
                        value={selectedCard.cg.lineHeight ?? 1.45}
                        onChange={(e) =>
                          updateSelectedCardCG({ lineHeight: Number(e.target.value) })
                        }
                        className="accent-amber-500"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-slate-300">
                      <span className="flex justify-between">
                        <span>Top Space</span>
                        <span className="font-mono text-amber-300">
                          {selectedCard.cg.textPaddingTop ?? 0}px
                        </span>
                      </span>
                      <input
                        type="range"
                        min={-80}
                        max={120}
                        step={2}
                        value={selectedCard.cg.textPaddingTop ?? 0}
                        onChange={(e) =>
                          updateSelectedCardCG({ textPaddingTop: Number(e.target.value) })
                        }
                        className="accent-amber-500"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-slate-300">
                      <span className="flex justify-between">
                        <span>Bottom Space</span>
                        <span className="font-mono text-amber-300">
                          {selectedCard.cg.textPaddingBottom ?? 0}px
                        </span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={120}
                        step={2}
                        value={selectedCard.cg.textPaddingBottom ?? 0}
                        onChange={(e) =>
                          updateSelectedCardCG({ textPaddingBottom: Number(e.target.value) })
                        }
                        className="accent-amber-500"
                      />
                    </label>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Top Headline / Sub-Headline Bar (Used in Multi-Box, Split &amp; Headlines)
                    </label>
                    <input
                      type="text"
                      value={selectedCard.subHeadlineText || ''}
                      onChange={(e) =>
                        updateSelectedCard({ subHeadlineText: e.target.value })
                      }
                      className="w-full bg-[#060911] border border-[#273552] rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
                      placeholder="Top breaking headline..."
                    />
                  </div>

                  {/* MULTI-BREAKING TEXT SLIDES (+ ADD / EDIT / DELETE) */}
                  <div className="p-2.5 rounded bg-[#0b1222] border border-[#223352] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-amber-300">
                        Animated Breaking Text Slides (Home + {(selectedCard.textSlides || []).length} extra slides · Total Cycle {computeEffectiveNewsCardDurationSec(selectedCard)}s)
                      </span>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                        <span>Slide Interval:</span>
                        <input
                          type="number"
                          min={2}
                          max={120}
                          value={selectedCard.slideIntervalSec || 6}
                          onChange={(e) =>
                            updateSelectedCard({
                              slideIntervalSec: Math.max(2, Number(e.target.value) || 6),
                            })
                          }
                          className="w-14 bg-[#060911] border border-[#273552] rounded px-1.5 py-0.5 text-xs text-white font-mono"
                        />
                        <span>sec</span>
                      </label>
                    </div>

                    {/* Add New Slide Box */}
                    <div className="flex flex-col sm:flex-row gap-1.5">
                      <input
                        type="text"
                        value={newSlideHeadline}
                        onChange={(e) => setNewSlideHeadline(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddTextSlide();
                          }
                        }}
                        placeholder="Type next Breaking News point to add..."
                        className="flex-1 bg-[#060911] border border-[#273552] rounded px-2.5 py-1.5 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={handleAddTextSlide}
                        className="px-3 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold flex items-center justify-center gap-1 cursor-pointer shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Breaking Slide</span>
                      </button>
                    </div>

                    {/* Existing Slides List with Edit / Reorder / Delete */}
                    {(selectedCard.textSlides || []).length > 0 && (
                      <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                        {(selectedCard.textSlides || []).map((slide, sIdx) => {
                          const isEditing = editingSlideId === slide.id;
                          return (
                            <div
                              key={slide.id}
                              className="p-2 rounded bg-[#070b15] border border-[#1d2a42] space-y-1.5"
                            >
                              <div className="flex items-start gap-2">
                                <span className="text-[10px] font-mono text-amber-400 mt-0.5 shrink-0">
                                  #{sIdx + 2}
                                </span>
                                {isEditing ? (
                                  <div className="flex-1 space-y-1">
                                    <textarea
                                      rows={2}
                                      value={slide.headlineText}
                                      onChange={(e) =>
                                        handleUpdateTextSlide(slide.id, {
                                          headlineText: e.target.value,
                                        })
                                      }
                                      className="w-full bg-[#0c1324] border border-amber-400 rounded px-2 py-1 text-xs text-white"
                                    />
                                    <input
                                      type="text"
                                      value={slide.subHeadlineText || ''}
                                      onChange={(e) =>
                                        handleUpdateTextSlide(slide.id, {
                                          subHeadlineText: e.target.value,
                                        })
                                      }
                                      placeholder="Optional top headline for this slide"
                                      className="w-full bg-[#0c1324] border border-[#273552] rounded px-2 py-1 text-[11px] text-slate-200"
                                    />
                                  </div>
                                ) : (
                                  <div className="flex-1 min-w-0 text-xs text-slate-100 whitespace-pre-wrap break-words">
                                    {slide.headlineText}
                                  </div>
                                )}
                                <div className="flex items-center gap-1 shrink-0">
                                  <input
                                    type="number"
                                    min={2}
                                    max={120}
                                    value={slide.durationSec || selectedCard.slideIntervalSec || 6}
                                    onChange={(e) =>
                                      handleUpdateTextSlide(slide.id, {
                                        durationSec: Math.max(2, Number(e.target.value) || 6),
                                      })
                                    }
                                    className="w-11 bg-[#060911] border border-[#2a3b5c] rounded px-1 py-0.5 text-[10px] text-white font-mono"
                                    title="Duration (seconds)"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingSlideId(isEditing ? null : slide.id)
                                    }
                                    className={`p-1 rounded cursor-pointer ${
                                      isEditing
                                        ? 'bg-emerald-700 text-white'
                                        : 'bg-[#141e33] hover:bg-[#1e2c4a] text-amber-300'
                                    }`}
                                    title={isEditing ? 'Done Editing' : 'Edit Slide'}
                                  >
                                    {isEditing ? (
                                      <Check className="w-3 h-3" />
                                    ) : (
                                      <Pencil className="w-3 h-3" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={sIdx === 0}
                                    onClick={() => handleMoveTextSlide(sIdx, -1)}
                                    className="p-1 rounded bg-[#141e33] hover:bg-[#1e2c4a] disabled:opacity-30 text-slate-300 cursor-pointer"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={sIdx === (selectedCard.textSlides || []).length - 1}
                                    onClick={() => handleMoveTextSlide(sIdx, 1)}
                                    className="p-1 rounded bg-[#141e33] hover:bg-[#1e2c4a] disabled:opacity-30 text-slate-300 cursor-pointer"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTextSlide(slide.id)}
                                    className="p-1 rounded bg-[#141e33] hover:bg-rose-700 text-slate-300 hover:text-white cursor-pointer"
                                    title="Delete Slide"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Header Left (BREAKING)
                      </label>
                      <input
                        type="text"
                        value={selectedCard.cg.headerLeftText}
                        onChange={(e) =>
                          updateSelectedCardCG({ headerLeftText: e.target.value })
                        }
                        className="w-full bg-[#060911] border border-[#273552] rounded px-2 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Header Right (NEWS)
                      </label>
                      <input
                        type="text"
                        value={selectedCard.cg.headerRightText}
                        onChange={(e) =>
                          updateSelectedCardCG({ headerRightText: e.target.value })
                        }
                        className="w-full bg-[#060911] border border-[#273552] rounded px-2 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Location (Default: Salem)
                      </label>
                      <input
                        type="text"
                        value={selectedCard.cg.locationText}
                        onChange={(e) =>
                          updateSelectedCardCG({ locationText: e.target.value })
                        }
                        placeholder="Salem"
                        className="w-full bg-[#060911] border border-[#273552] rounded px-2 py-1.5 text-xs text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        JUST NOW / Stamp Label
                      </label>
                      <input
                        type="text"
                        value={selectedCard.cg.justNowLabel || 'JUST NOW'}
                        onChange={(e) =>
                          updateSelectedCardCG({ justNowLabel: e.target.value })
                        }
                        className="w-full bg-[#060911] border border-[#273552] rounded px-2 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Channel / Brand Footer
                      </label>
                      <input
                        type="text"
                        value={selectedCard.cg.brandFooterText || ''}
                        onChange={(e) =>
                          updateSelectedCardCG({ brandFooterText: e.target.value })
                        }
                        placeholder="ASHOKA NEWS"
                        className="w-full bg-[#060911] border border-[#273552] rounded px-2 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Bottom Bar Label
                      </label>
                      <input
                        type="text"
                        value={selectedCard.cg.bottomBarLabel}
                        onChange={(e) =>
                          updateSelectedCardCG({ bottomBarLabel: e.target.value })
                        }
                        className="w-full bg-[#060911] border border-[#273552] rounded px-2 py-1.5 text-xs text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Flash Box Headline / Badge
                      </label>
                      <input
                        type="text"
                        value={selectedCard.cg.flashBoxText || ''}
                        onChange={(e) =>
                          updateSelectedCardCG({ flashBoxText: e.target.value })
                        }
                        placeholder="BREAKING FLASH"
                        className="w-full bg-[#060911] border border-[#273552] rounded px-2 py-1.5 text-xs text-white"
                      />
                    </div>
                    <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-400">
                      <span>Flash Box Bg</span>
                      <input
                        type="color"
                        value={selectedCard.cg.flashBoxBg || '#facc15'}
                        onChange={(e) =>
                          updateSelectedCardCG({ flashBoxBg: e.target.value })
                        }
                        className="w-full h-8 rounded bg-transparent cursor-pointer"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-400">
                      <span>Flash Box Text</span>
                      <input
                        type="color"
                        value={selectedCard.cg.flashBoxColor || '#09090b'}
                        onChange={(e) =>
                          updateSelectedCardCG({ flashBoxColor: e.target.value })
                        }
                        className="w-full h-8 rounded bg-transparent cursor-pointer"
                      />
                    </label>
                  </div>

                  <div className="p-2.5 rounded bg-[#0d1424] border border-[#22304c] space-y-2">
                    <div className="flex flex-wrap items-center gap-4 text-xs">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedCard.cg.showBottomBar}
                          onChange={(e) =>
                            updateSelectedCardCG({ showBottomBar: e.target.checked })
                          }
                          className="accent-amber-500"
                        />
                        <span>Bottom News Ticker</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedCard.cg.showLiveBadge}
                          onChange={(e) =>
                            updateSelectedCardCG({ showLiveBadge: e.target.checked })
                          }
                          className="accent-amber-500"
                        />
                        <span>LIVE Badge</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedCard.cg.showClockInBar}
                          onChange={(e) =>
                            updateSelectedCardCG({ showClockInBar: e.target.checked })
                          }
                          className="accent-amber-500"
                        />
                        <span>Live Clock</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedCard.cg.showLogoBadge}
                          onChange={(e) =>
                            updateSelectedCardCG({ showLogoBadge: e.target.checked })
                          }
                          className="accent-amber-500"
                        />
                        <span>News Logo</span>
                      </label>
                    </div>
                    {/* Dedicated News Card Logo Options (Upload, Channel Logo Reset, Preview & Apply All) */}
                    <div className="p-2 rounded bg-[#080d18] border border-[#22304c] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-14 h-9 rounded bg-white border border-slate-300 flex items-center justify-center overflow-hidden shrink-0">
                          {selectedCard.cg.logoUrl || channelLogoUrl ? (
                            <img
                              src={selectedCard.cg.logoUrl || channelLogoUrl}
                              alt="News Logo"
                              className="max-w-full max-h-full object-contain p-0.5"
                            />
                          ) : (
                            <span className="text-[9px] font-black text-red-700 leading-tight text-center">
                              LIVE
                              <br />
                              NEWS
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-amber-300 truncate">
                            News Card Logo (All 14 Templates)
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {selectedCard.cg.showLogoBadge
                              ? selectedCard.cg.logoUrl &&
                                selectedCard.cg.logoUrl !== channelLogoUrl
                                ? 'Custom News Logo Active'
                                : channelLogoUrl
                                ? 'Using Channel Logo'
                                : 'Default LIVE NEWS Badge'
                              : 'Hidden on this card'}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => newsLogoInputRef.current?.click()}
                          className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-600 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Upload className="w-3 h-3" />
                          <span>
                            {uploadingTag === 'news-logo' ? 'Uploading...' : 'Upload Logo'}
                          </span>
                        </button>
                        {channelLogoUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedCardCG({
                                showLogoBadge: true,
                                logoUrl: channelLogoUrl,
                              })
                            }
                            className="px-2 py-1 rounded bg-[#141e33] hover:bg-[#1e2c4a] border border-[#2b3c5e] text-[10px] font-semibold text-slate-200 cursor-pointer"
                          >
                            Use Channel Logo
                          </button>
                        )}
                        {selectedCard.cg.logoUrl && (
                          <button
                            type="button"
                            onClick={() => updateSelectedCardCG({ logoUrl: '' })}
                            className="px-2 py-1 rounded bg-[#1a131c] hover:bg-[#2a1a2b] border border-rose-700/60 text-[10px] font-semibold text-rose-300 cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                        {config.cards.length > 1 && (
                          <button
                            type="button"
                            onClick={handleApplyNewsLogoToAllCards}
                            className="px-2 py-1 rounded bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/60 text-[10px] font-bold text-amber-200 cursor-pointer"
                            title="Apply this News Logo and visibility setting to all News Cards"
                          >
                            Apply to All Cards
                          </button>
                        )}
                      </div>
                    </div>
                    {selectedCard.cg.showBottomBar && (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={selectedCard.cg.bottomBarText}
                          onChange={(e) =>
                            updateSelectedCardCG({ bottomBarText: e.target.value })
                          }
                          className="w-full bg-[#060911] border border-[#273552] rounded px-2 py-1.5 text-xs text-white"
                          placeholder="Bottom scrolling breaking news text..."
                        />
                        <div className="p-2 rounded bg-[#080d18] border border-[#22304c] space-y-1.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-amber-300 font-bold uppercase">
                              Bottom Ticker Speed:{' '}
                              <span className="font-mono text-white">
                                {Number(selectedCard.cg.bottomBarScrollSpeed ?? 2.8).toFixed(1)}
                              </span>
                            </span>
                            <div className="flex items-center gap-1">
                              {[
                                { label: 'Very Low', val: 0.4 },
                                { label: 'Low', val: 1.0 },
                                { label: 'Normal', val: 2.8 },
                                { label: 'Fast', val: 5.5 },
                              ].map((preset) => (
                                <button
                                  key={preset.val}
                                  type="button"
                                  onClick={() =>
                                    updateSelectedCardCG({ bottomBarScrollSpeed: preset.val })
                                  }
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold border cursor-pointer ${
                                    Math.abs(
                                      (selectedCard.cg.bottomBarScrollSpeed ?? 2.8) - preset.val
                                    ) < 0.15
                                      ? 'bg-amber-500 text-black border-amber-300'
                                      : 'bg-[#10182a] text-slate-300 border-[#273552] hover:bg-[#1a2744]'
                                  }`}
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateSelectedCardCG({
                                  bottomBarScrollSpeed: Math.max(
                                    0.2,
                                    Number(
                                      (
                                        (selectedCard.cg.bottomBarScrollSpeed ?? 2.8) - 0.2
                                      ).toFixed(1)
                                    )
                                  ),
                                })
                              }
                              className="px-2 py-0.5 rounded bg-[#141e33] hover:bg-[#1e2c4a] border border-[#2b3c5e] text-[10px] font-bold text-white cursor-pointer shrink-0"
                            >
                              − Slower
                            </button>
                            <input
                              type="range"
                              min={0.2}
                              max={15}
                              step={0.2}
                              value={selectedCard.cg.bottomBarScrollSpeed ?? 2.8}
                              onChange={(e) =>
                                updateSelectedCardCG({
                                  bottomBarScrollSpeed: Math.max(
                                    0.2,
                                    Math.min(15, Number(e.target.value))
                                  ),
                                })
                              }
                              className="flex-1 accent-amber-500"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateSelectedCardCG({
                                  bottomBarScrollSpeed: Math.min(
                                    15,
                                    Number(
                                      (
                                        (selectedCard.cg.bottomBarScrollSpeed ?? 2.8) + 0.2
                                      ).toFixed(1)
                                    )
                                  ),
                                })
                              }
                              className="px-2 py-0.5 rounded bg-[#141e33] hover:bg-[#1e2c4a] border border-[#2b3c5e] text-[10px] font-bold text-white cursor-pointer shrink-0"
                            >
                              Faster +
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: 6 ANIMATED BACKGROUNDS + GLITTER, 10 TEXT ANIMATIONS, COLORS & FONTS */}
              {editorTab === 'style' && (
                <div className="space-y-3">
                  {/* 6 ANIMATED BACKGROUND EFFECTS + BROADCAST GLITTER */}
                  <div className="p-2.5 rounded bg-[#0d1424] border border-[#22304c] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-amber-300">
                        Animated Background &amp; Broadcast Glitter (6 Effects)
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-slate-400">Glitter Intensity</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={selectedCard.cg.glitterIntensity ?? 75}
                          onChange={(e) =>
                            updateSelectedCardCG({
                              glitterIntensity: Number(e.target.value),
                            })
                          }
                          className="w-24 accent-amber-500"
                        />
                        <span className="text-[10px] font-mono text-amber-300 w-7 text-right">
                          {selectedCard.cg.glitterIntensity ?? 75}%
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {NEWS_CARD_BG_EFFECTS.map((fx) => {
                        const active =
                          (selectedCard.cg.bgEffect || 'glitter_sparkle') === fx.id;
                        return (
                          <button
                            key={fx.id}
                            type="button"
                            onClick={() =>
                              updateSelectedCardCG({ bgEffect: fx.id as NewsCardBgEffect })
                            }
                            className={`px-2 py-1.5 rounded border text-left cursor-pointer ${
                              active
                                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                                : 'bg-[#080d19] border-[#22304c] text-slate-300 hover:border-slate-500'
                            }`}
                          >
                            <div className="text-[11px] font-bold truncate">{fx.label}</div>
                            <div className="text-[9px] text-slate-400 truncate">
                              {fx.desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 10 ANIMATED BREAKING TEXT EFFECTS */}
                  <div className="p-2.5 rounded bg-[#0d1424] border border-[#22304c] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-amber-300">
                        Breaking Text Animations (10 Effects)
                      </span>
                      <button
                        type="button"
                        onClick={() => setPreviewAnimEpoch(Date.now())}
                        className="px-2 py-0.5 rounded bg-[#162138] hover:bg-[#223254] border border-amber-500/40 text-[10px] font-semibold text-amber-300 flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Preview Animation</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                      {NEWS_CARD_TEXT_EFFECTS.map((fx) => {
                        const active =
                          (selectedCard.cg.textEffect || 'glitter_shine') === fx.id;
                        return (
                          <button
                            key={fx.id}
                            type="button"
                            onClick={() => {
                              updateSelectedCardCG({
                                textEffect: fx.id as NewsCardTextEffect,
                              });
                              setPreviewAnimEpoch(Date.now());
                            }}
                            className={`px-2 py-1.5 rounded border text-left cursor-pointer ${
                              active
                                ? 'bg-red-950/70 border-amber-400 text-white'
                                : 'bg-[#080d19] border-[#22304c] text-slate-300 hover:border-slate-500'
                            }`}
                          >
                            <div className="text-[11px] font-bold truncate">{fx.label}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 6-COLOR FLASH CALL-CHANGE PRESETS + VECTOR BG PATTERN */}
                  <div className="p-2.5 rounded bg-[#0d1424] border border-[#22304c] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
                        <Palette className="w-3.5 h-3.5" />
                        <span>6-Color Flash Call-Change Presets</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] text-slate-400">Vector Pattern:</span>
                        <select
                          value={selectedCard.cg.vectorPattern || 'world_dots'}
                          onChange={(e) =>
                            updateSelectedCardCG({
                              vectorPattern: e.target.value as NewsCardVectorPattern,
                            })
                          }
                          className="bg-[#060911] border border-[#273552] rounded px-2 py-1 text-[11px] text-white"
                        >
                          {NEWS_CARD_VECTOR_PATTERNS.map((vp) => (
                            <option key={vp.id} value={vp.id}>
                              {vp.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {NEWS_CARD_6_COLOR_PRESETS.map((preset, pIdx) => {
                        const isActivePreset = (selectedCard.cg.flashPaletteIndex ?? -1) === pIdx;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              updateSelectedCardCG({
                                bgColor1: preset.bgColor1,
                                bgColor2: preset.bgColor2,
                                cardBgColor: preset.cardBgColor,
                                cardTextColor: preset.cardTextColor,
                                cardBorderColor: preset.cardBorderColor,
                                headerLeftBg: preset.headerLeftBg,
                                headerLeftColor: preset.headerLeftColor,
                                headerRightBg: preset.headerRightBg,
                                headerRightColor: preset.headerRightColor,
                                bottomBarBg: preset.bottomBarBg,
                                bottomBarTextColor: preset.bottomBarTextColor,
                                bottomBarLabelBg: preset.bottomBarLabelBg,
                                bottomBarLabelColor: preset.bottomBarLabelColor,
                                flashBoxBg: preset.flashBoxBg,
                                flashBoxColor: preset.flashBoxColor,
                                flashPaletteIndex: pIdx,
                              })
                            }
                            className={`px-2 py-1.5 rounded border text-left flex items-center gap-2 cursor-pointer ${
                              isActivePreset
                                ? 'bg-amber-500/20 border-amber-400 text-white'
                                : 'bg-[#080d19] border-[#253352] text-slate-200 hover:border-slate-400'
                            }`}
                          >
                            <span className="flex items-center gap-0.5 shrink-0">
                              <span
                                className="w-3 h-3 rounded-sm border border-white/30"
                                style={{ backgroundColor: preset.bgColor1 }}
                              />
                              <span
                                className="w-3 h-3 rounded-sm border border-white/30"
                                style={{ backgroundColor: preset.flashBoxBg }}
                              />
                              <span
                                className="w-3 h-3 rounded-sm border border-white/30"
                                style={{ backgroundColor: preset.cardBgColor }}
                              />
                            </span>
                            <span className="text-[11px] font-semibold truncate">{preset.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* SYSTEM FONTS + UPLOAD CUSTOM FONT */}
                  <div className="p-2.5 rounded bg-[#0d1424] border border-[#22304c] space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedCard.cg.fontFamily}
                        onChange={(e) =>
                          updateSelectedCardCG({ fontFamily: e.target.value })
                        }
                        className="flex-1 min-w-[180px] bg-[#060911] border border-[#273552] rounded px-2 py-1.5 text-xs text-white"
                      >
                        {systemFonts.map((fontName) => (
                          <option key={fontName} value={fontName}>
                            {fontName}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => scanSystemFonts()}
                        disabled={isScanningFonts}
                        className="px-2.5 py-1.5 rounded bg-[#162036] hover:bg-[#1f2e4d] border border-[#2b3c5e] text-xs font-semibold text-sky-300 flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isScanningFonts ? 'animate-spin' : ''}`}
                        />
                        <span>System Fonts</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => customFontInputRef.current?.click()}
                        disabled={isUploadingFont}
                        className="px-2.5 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{isUploadingFont ? 'Uploading...' : '+ Font'}</span>
                      </button>
                    </div>

                    {/* COMPLETE TYPOGRAPHY & TAMIL SPACING TOOLBAR (APPLIES TO ALL FONTS) */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#1c2842]">
                      <span className="text-[10px] font-semibold text-slate-400 mr-1">Align:</span>
                      {(['left', 'center', 'right'] as const).map((al) => (
                        <button
                          key={al}
                          type="button"
                          onClick={() => updateSelectedCardCG({ textAlign: al })}
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border cursor-pointer ${
                            (selectedCard.cg.textAlign || 'center') === al
                              ? 'bg-amber-500 border-amber-400 text-black'
                              : 'bg-[#080d19] border-[#253352] text-slate-300 hover:text-white'
                          }`}
                        >
                          {al}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedCardCG({ fontBold: !(selectedCard.cg.fontBold !== false) })
                        }
                        className={`px-2.5 py-0.5 rounded text-[11px] font-black border cursor-pointer ${
                          selectedCard.cg.fontBold !== false
                            ? 'bg-sky-600 border-sky-400 text-white'
                            : 'bg-[#080d19] border-[#253352] text-slate-400'
                        }`}
                        title="Bold Text"
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedCardCG({ fontItalic: !selectedCard.cg.fontItalic })
                        }
                        className={`px-2.5 py-0.5 rounded text-[11px] italic font-bold border cursor-pointer ${
                          selectedCard.cg.fontItalic
                            ? 'bg-sky-600 border-sky-400 text-white'
                            : 'bg-[#080d19] border-[#253352] text-slate-400'
                        }`}
                        title="Italic Text"
                      >
                        I
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedCardCG({
                            lineHeight: 1.45,
                            letterSpacing: 0,
                            textPaddingTop: 0,
                            textPaddingBottom: 0,
                            textStrokeWidth: 0,
                            fontItalic: false,
                            fontBold: true,
                          })
                        }
                        className="ml-auto px-2 py-0.5 rounded bg-[#141e33] hover:bg-[#1e2c4a] border border-[#2a3b5c] text-[10px] font-semibold text-slate-300 cursor-pointer"
                        title="Reset Line & Margin Spacing to Defaults"
                      >
                        Reset Spacing
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Font Size ({selectedCard.cg.fontSize}px)</span>
                        <input
                          type="range"
                          min={24}
                          max={110}
                          value={selectedCard.cg.fontSize}
                          onChange={(e) =>
                            updateSelectedCardCG({ fontSize: Number(e.target.value) })
                          }
                          className="accent-amber-500"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Line Space ({(selectedCard.cg.lineHeight ?? 1.45).toFixed(2)}x)</span>
                        <input
                          type="range"
                          min={1.0}
                          max={2.4}
                          step={0.05}
                          value={selectedCard.cg.lineHeight ?? 1.45}
                          onChange={(e) =>
                            updateSelectedCardCG({ lineHeight: Number(e.target.value) })
                          }
                          className="accent-amber-500"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Top Space ({selectedCard.cg.textPaddingTop ?? 0}px)</span>
                        <input
                          type="range"
                          min={-80}
                          max={120}
                          step={2}
                          value={selectedCard.cg.textPaddingTop ?? 0}
                          onChange={(e) =>
                            updateSelectedCardCG({ textPaddingTop: Number(e.target.value) })
                          }
                          className="accent-amber-500"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Bottom Space ({selectedCard.cg.textPaddingBottom ?? 0}px)</span>
                        <input
                          type="range"
                          min={0}
                          max={120}
                          step={2}
                          value={selectedCard.cg.textPaddingBottom ?? 0}
                          onChange={(e) =>
                            updateSelectedCardCG({ textPaddingBottom: Number(e.target.value) })
                          }
                          className="accent-amber-500"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Letter Space ({selectedCard.cg.letterSpacing ?? 0}px)</span>
                        <input
                          type="range"
                          min={-2}
                          max={12}
                          step={0.5}
                          value={selectedCard.cg.letterSpacing ?? 0}
                          onChange={(e) =>
                            updateSelectedCardCG({ letterSpacing: Number(e.target.value) })
                          }
                          className="accent-amber-500"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Text Outline ({selectedCard.cg.textStrokeWidth ?? 0}px)</span>
                        <input
                          type="range"
                          min={0}
                          max={8}
                          step={0.5}
                          value={selectedCard.cg.textStrokeWidth ?? 0}
                          onChange={(e) =>
                            updateSelectedCardCG({ textStrokeWidth: Number(e.target.value) })
                          }
                          className="accent-amber-500"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Outline Color</span>
                        <input
                          type="color"
                          value={selectedCard.cg.textStrokeColor || '#000000'}
                          onChange={(e) =>
                            updateSelectedCardCG({ textStrokeColor: e.target.value })
                          }
                          className="w-full h-7 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Split Ratio ({selectedCard.cg.videoSplitRatio ?? 54}%)</span>
                        <input
                          type="range"
                          min={35}
                          max={65}
                          value={selectedCard.cg.videoSplitRatio ?? 54}
                          onChange={(e) =>
                            updateSelectedCardCG({
                              videoSplitRatio: Number(e.target.value),
                            })
                          }
                          className="accent-amber-500"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Card Box Bg 1</span>
                        <input
                          type="color"
                          value={selectedCard.cg.cardBgColor}
                          onChange={(e) =>
                            updateSelectedCardCG({ cardBgColor: e.target.value })
                          }
                          className="w-full h-7 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Card Box Bg 2</span>
                        <input
                          type="color"
                          value={selectedCard.cg.cardBgColor2 || selectedCard.cg.cardBgColor}
                          onChange={(e) =>
                            updateSelectedCardCG({ cardBgColor2: e.target.value })
                          }
                          className="w-full h-7 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Card Text 1</span>
                        <input
                          type="color"
                          value={selectedCard.cg.cardTextColor}
                          onChange={(e) =>
                            updateSelectedCardCG({ cardTextColor: e.target.value })
                          }
                          className="w-full h-7 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Card Text 2</span>
                        <input
                          type="color"
                          value={selectedCard.cg.cardTextColor2 || selectedCard.cg.cardTextColor}
                          onChange={(e) =>
                            updateSelectedCardCG({ cardTextColor2: e.target.value })
                          }
                          className="w-full h-7 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Text Shadow</span>
                        <input
                          type="color"
                          value={selectedCard.cg.textShadowColor || '#000000'}
                          onChange={(e) =>
                            updateSelectedCardCG({ textShadowColor: e.target.value })
                          }
                          className="w-full h-7 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Bg Dark</span>
                        <input
                          type="color"
                          value={selectedCard.cg.bgColor1}
                          onChange={(e) =>
                            updateSelectedCardCG({ bgColor1: e.target.value })
                          }
                          className="w-full h-7 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Bg Accent</span>
                        <input
                          type="color"
                          value={selectedCard.cg.bgColor2}
                          onChange={(e) =>
                            updateSelectedCardCG({ bgColor2: e.target.value })
                          }
                          className="w-full h-7 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Header Left</span>
                        <input
                          type="color"
                          value={selectedCard.cg.headerLeftBg}
                          onChange={(e) =>
                            updateSelectedCardCG({ headerLeftBg: e.target.value })
                          }
                          className="w-full h-7 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Header Right</span>
                        <input
                          type="color"
                          value={selectedCard.cg.headerRightBg}
                          onChange={(e) =>
                            updateSelectedCardCG({ headerRightBg: e.target.value })
                          }
                          className="w-full h-7 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Flash Box</span>
                        <input
                          type="color"
                          value={selectedCard.cg.flashBoxBg || '#facc15'}
                          onChange={(e) =>
                            updateSelectedCardCG({ flashBoxBg: e.target.value })
                          }
                          className="w-full h-7 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-slate-400">
                        <span>Card Border</span>
                        <input
                          type="color"
                          value={selectedCard.cg.cardBorderColor || '#ffffff'}
                          onChange={(e) =>
                            updateSelectedCardCG({ cardBorderColor: e.target.value })
                          }
                          className="w-full h-7 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1c2842]">
                      <span className="text-[10px] font-semibold text-slate-400">Headline Box Mode:</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedCardCG({ showCardBgBox: true, transparentCardBox: false })
                        }
                        className={`px-2.5 py-1 rounded text-[10px] font-bold border cursor-pointer ${
                          selectedCard.cg.showCardBgBox !== false && !selectedCard.cg.transparentCardBox
                            ? 'bg-emerald-600 border-emerald-400 text-white'
                            : 'bg-[#080d19] border-[#253352] text-slate-300'
                        }`}
                      >
                        With Background Box
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedCardCG({ showCardBgBox: false, transparentCardBox: true })
                        }
                        className={`px-2.5 py-1 rounded text-[10px] font-bold border cursor-pointer ${
                          selectedCard.cg.showCardBgBox === false || selectedCard.cg.transparentCardBox
                            ? 'bg-amber-500 border-amber-300 text-black'
                            : 'bg-[#080d19] border-[#253352] text-slate-300'
                        }`}
                      >
                        Transparent Text Only
                      </button>
                      {(selectedCard.cg.cardBgColor2 || selectedCard.cg.cardTextColor2) && (
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedCardCG({ cardBgColor2: undefined, cardTextColor2: undefined })
                          }
                          className="ml-auto px-2 py-1 rounded bg-[#141e33] border border-[#2a3b5c] text-[10px] text-slate-300 hover:text-white cursor-pointer"
                        >
                          Clear 2nd Colors
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
              Select or add a News Card to edit its Character Generator properties.
            </div>
          )}
        </div>
      </div>

      {showCgMakerModal && (
        <NewsCardCgMakerModal
          channel={channel}
          selectedCard={selectedCard}
          initialTemplate={editingCgTemplate}
          activeLiveStream={activeLiveStream}
          channelLogoUrl={channelLogoUrl}
          onTemplateSaved={(savedTpl, allList) => {
            setSavedCgTemplates(allList);
            saveLocalSavedNewsCgTemplates(allList);
            const clonedSaved: NewsCardCustomCgTemplate = JSON.parse(JSON.stringify(savedTpl));
            setEditingCgTemplate(clonedSaved);
            if (
              selectedCard &&
              (selectedCard.customCgTemplateId === clonedSaved.id ||
                selectedCard.customCgTemplate?.id === clonedSaved.id)
            ) {
              const hasChromaLayer = Boolean(
                clonedSaved.layers?.some(
                  (l) => l.type === 'camera' && l.visible !== false && l.useChromaScene
                )
              );
              updateSelectedCard(
                {
                  template: 'custom_cg',
                  customCgTemplateId: clonedSaved.id,
                  customCgTemplate: clonedSaved,
                  cameraEnabled: Boolean(
                    clonedSaved.layers?.some((l) => l.type === 'camera' && l.visible !== false)
                  ),
                  ...(hasChromaLayer ? { cameraUseChromaScene: true } : {}),
                },
                Boolean(
                  channel.newsCardPlayout?.active &&
                    channel.newsCardPlayout?.activeCardId === selectedCard.id
                )
              );
            }
            window.setTimeout(() => onSaveChannel?.(), 60);
          }}
          onApplyToNewsCard={(tpl, autoPlayNow, keepModalOpen) => {
            applyCustomCgTemplateToRundown(tpl, Boolean(autoPlayNow), Boolean(keepModalOpen));
          }}
          onOpenChromaStudio={() => setShowChromaStudioModal(true)}
          onClose={() => {
            refreshSavedCgTemplates();
            setShowCgMakerModal(false);
          }}
        />
      )}

      {showChromaStudioModal && (
        <LiveCgSceneStudioModal
          channel={channel}
          onSaveAndTelecast={(sceneConfig: LiveSceneConfig, cgOverlayMode: LiveOverlayMode) => {
            const sceneCameraDeviceId =
              sceneConfig.layers?.find(
                (l) => l.type === 'camera' && l.enabled !== false && l.deviceId
              )?.deviceId ||
              sceneConfig.layers?.find((l) => l.type === 'camera' && l.deviceId)?.deviceId;
            const targetCamDev = sceneCameraDeviceId || channel.liveInput?.cameraDeviceId;
            onUpdateLiveInput?.({
              sceneConfig,
              liveOverlayMode: cgOverlayMode,
              cameraDeviceId: targetCamDev,
            });
            if (
              activeLiveStream &&
              activeLiveStream.getVideoTracks().some((t) => t.readyState === 'live')
            ) {
              liveSceneCompositor.provideExternalCameraStream(activeLiveStream, targetCamDev);
            }
            liveSceneCompositor.setConfig(sceneConfig);
            if (
              !activeLiveStream ||
              activeLiveStream.getVideoTracks().every((t) => t.readyState !== 'live')
            ) {
              onStartCameraCapture?.(targetCamDev, true);
            }

            if (selectedCard) {
              const isCustomCg = normalizeTemplateId(selectedCard.template) === 'custom_cg';
              const cameraTemplates = new Set<NewsCardTemplateId>([
                'camera_video_flash_black',
                'video_camera_split_black',
                'polimer_white',
                'polimer_red',
                'sun_dual_video',
                'half_breaking',
                'news_headline',
              ]);
              const nextPatch: Partial<NewsCardItem> = {
                cameraEnabled: true,
                cameraUseChromaScene: true,
                cameraDeviceId: sceneCameraDeviceId || selectedCard.cameraDeviceId,
              };
              if (!isCustomCg && !cameraTemplates.has(normalizeTemplateId(selectedCard.template))) {
                nextPatch.template = 'camera_video_flash_black';
              }
              if (
                selectedCard.sourceType === 'card_only' ||
                selectedCard.template === 'full_breaking'
              ) {
                nextPatch.sourceType = 'camera';
              }
              if (isCustomCg && selectedCard.customCgTemplate) {
                const clonedTpl: NewsCardCustomCgTemplate = JSON.parse(
                  JSON.stringify(selectedCard.customCgTemplate)
                );
                const hasCamLayer = clonedTpl.layers.some((l) => l.type === 'camera');
                clonedTpl.layers = hasCamLayer
                  ? clonedTpl.layers.map((l) =>
                      l.type === 'camera'
                        ? { ...l, visible: true, useChromaScene: true }
                        : l
                    )
                  : [
                      ...clonedTpl.layers,
                      {
                        id: `cg_cam_${Date.now()}`,
                        type: 'camera',
                        name: 'Chroma Camera',
                        visible: true,
                        x: 1020,
                        y: 190,
                        w: 840,
                        h: 620,
                        zIndex: 25,
                        useChromaScene: true,
                        borderColor: '#10b981',
                        borderWidth: 3,
                        borderRadius: 10,
                      },
                    ];
                nextPatch.customCgTemplate = clonedTpl;
                setEditingCgTemplate(clonedTpl);
              }
              updateCardById(selectedCard.id, (c) => ({ ...c, ...nextPatch }), true);
            } else {
              const newCamCard = createDefaultNewsCard(
                'camera_video_flash_black',
                {
                  title: 'Live Camera + Chroma CG',
                  sourceType: 'camera',
                  cameraEnabled: true,
                  cameraUseChromaScene: true,
                  cameraDeviceId:
                    sceneCameraDeviceId || channel.liveInput?.cameraDeviceId,
                },
                channelLogoUrl
              );
              updateConfig((prev) => ({
                ...prev,
                activeCardId: newCamCard.id,
                currentIndex: prev.cards.length,
                cards: [...prev.cards, newCamCard],
              }));
              setSelectedCardId(newCamCard.id);
            }
            setPreviewAnimEpoch(Date.now());
            setShowChromaStudioModal(false);
            window.setTimeout(() => onSaveChannel?.(), 60);
          }}
          onClose={() => setShowChromaStudioModal(false)}
        />
      )}
    </div>
  );
};

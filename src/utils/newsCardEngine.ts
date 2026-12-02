import {
  NewsCardBgEffect,
  NewsCardCGStyle,
  NewsCardItem,
  NewsCardMediaClip,
  NewsCardPlayoutConfig,
  NewsCardSourceType,
  NewsCardTemplateId,
  NewsCardTextEffect,
  NewsCardTextSlide,
} from '../types/playout';

export interface NewsCardTemplateMeta {
  id: NewsCardTemplateId;
  name: string;
  shortLabel: string;
  description: string;
  defaultSource: NewsCardSourceType;
  accentHex: string;
  supportsDualVisual?: boolean;
  supportsReporter?: boolean;
}

export const NEWS_CARD_TEMPLATES: NewsCardTemplateMeta[] = [
  // Page 1 (Templates 1–5)
  {
    id: 'full_breaking',
    name: 'Full Breaking News Flash',
    shortLabel: 'Full Breaking',
    description: 'Metallic crimson & riveted steel breaking plate, silver/red BREAKING NEWS header, animated slides & BGM',
    defaultSource: 'card_only',
    accentHex: '#ef4444',
  },
  {
    id: 'half_breaking',
    name: 'Half Breaking + Video / Camera',
    shortLabel: 'Half Breaking',
    description: 'Crimson & gold speed-chevron split: obsidian breaking card on left + framed live video, photo or camera on right',
    defaultSource: 'video',
    accentHex: '#f59e0b',
  },
  {
    id: 'news_headline',
    name: 'Headlines + Dual Bars',
    shortLabel: 'News Headlines',
    description: 'Full-screen News Video / Camera with top HEADLINES band, Salem Location pin, LIVE bug & dual ticker',
    defaultSource: 'video',
    accentHex: '#dc2626',
  },
  {
    id: 'polimer_white',
    name: 'White Flash + JUST NOW',
    shortLabel: 'White Flash',
    description: 'Top crimson headline, Left dual visual + reporter card, Right glossy white breaking card & JUST NOW bar',
    defaultSource: 'video',
    accentHex: '#b91c1c',
    supportsDualVisual: true,
    supportsReporter: true,
  },
  {
    id: 'polimer_red',
    name: 'Crimson Flash + Reporter',
    shortLabel: 'Crimson Flash',
    description: 'Top white BREAKING NEWS bar, Left dual visual + reporter tag, Right glowing crimson breaking text box',
    defaultSource: 'video',
    accentHex: '#991b1b',
    supportsDualVisual: true,
    supportsReporter: true,
  },
  // Page 2 (Templates 6–10)
  {
    id: 'sun_split',
    name: 'Gold Split Breaking',
    shortLabel: 'Gold Split',
    description: 'Royal sapphire & metallic gold studio split, angled gold/crimson header, left live visual & ruby gold-framed text box',
    defaultSource: 'video',
    accentHex: '#d97706',
  },
  {
    id: 'sun_dual_video',
    name: 'Dual Visual Split',
    shortLabel: 'Dual Video',
    description: 'Dual white + crimson top headlines, Left & Right split visuals with vertical BREAKING NEWS pillar & 3D Gold footer',
    defaultSource: 'video',
    accentHex: '#ea580c',
    supportsDualVisual: true,
  },
  {
    id: 'prime_blue_flash',
    name: 'Prime Blue Glitter Bulletin',
    shortLabel: 'Prime Blue',
    description: 'Broadcast navy-blue glitter studio backdrop, glowing cyan/gold breaking alert box + split video/photo',
    defaultSource: 'video',
    accentHex: '#2563eb',
  },
  {
    id: 'royal_gold_report',
    name: 'Royal Gold Special Report',
    shortLabel: 'Royal Gold',
    description: 'Luxury maroon & gold spotlight beams, metallic gold-framed breaking report + video/photo window',
    defaultSource: 'video',
    accentHex: '#ca8a04',
  },
  {
    id: 'studio_3d_plate',
    name: '3D Studio Breaking Stage',
    shortLabel: '3D Studio',
    description: 'Reflective dark broadcast studio with twin 3D black-and-gold brackets, Salem badge & glossy white flash screen',
    defaultSource: 'card_only',
    accentHex: '#eab308',
  },
  // Page 3 (Templates 11–14)
  {
    id: 'arrow_flash_plate',
    name: 'Arrow Flash Breaking',
    shortLabel: 'Arrow Flash',
    description: 'Silver-beveled right-arrow breaking plate, 3D red BREAKING NEWS arrow strip, yellow/black ticker & live clock',
    defaultSource: 'card_only',
    accentHex: '#ef4444',
  },
  {
    id: 'crystal_bevel_breaking',
    name: 'Crystal Bevel Breaking',
    shortLabel: 'Crystal Bevel',
    description: 'Faceted crimson studio backdrop, silver-crystal beveled BREAKING NEWS header & cut-corner royal red flash box',
    defaultSource: 'card_only',
    accentHex: '#991b1b',
  },
  {
    id: 'impact_crimson_frame',
    name: 'Impact Crimson Frame',
    shortLabel: 'Impact Frame',
    description: 'Dramatic spotlight backdrop, bold 3D outlined flash tag + crisp white BREAKING block, double-bordered crimson plate & gold ticker',
    defaultSource: 'card_only',
    accentHex: '#dc2626',
  },
  {
    id: 'steel_plate_breaking',
    name: 'Steel Plate Breaking',
    shortLabel: 'Steel Plate',
    description: 'Amber-ember dramatic backdrop, riveted brushed-steel location corner + crimson BREAKING block, 4-rivet maroon plate & sky-blue ticker',
    defaultSource: 'card_only',
    accentHex: '#b91c1c',
  },
];

export const NEWS_CARD_BG_EFFECTS: Array<{
  id: NewsCardBgEffect;
  label: string;
  desc: string;
}> = [
  { id: 'glitter_sparkle', label: '1. Broadcast Glitter & Sparkle', desc: 'Twinkling gold/white stars & light sheen' },
  { id: 'world_dots_pulse', label: '2. World Map Dots & Radar', desc: 'Animated world map grid with radar sweep' },
  { id: 'studio_beams', label: '3. Rotating Studio Spotlights', desc: 'Cinematic broadcast light beams + dust' },
  { id: 'neon_waves', label: '4. Broadcast Energy Waves', desc: 'Flowing crimson & gold glowing ribbons' },
  { id: 'matrix_ticker_bg', label: '5. Kinetic Glass Stripes & Shimmer', desc: 'Moving glass panels & bright glitter' },
  { id: 'fire_embers', label: '6. Rising Breaking Embers', desc: 'Glowing golden sparks rising upward' },
];

export const NEWS_CARD_TEXT_EFFECTS: Array<{
  id: NewsCardTextEffect;
  label: string;
}> = [
  { id: 'zoom_pop', label: '1. Zoom Pop In (Elastic)' },
  { id: 'glitter_shine', label: '2. Metallic Glitter Sweep' },
  { id: 'slide_left', label: '3. Slide From Left' },
  { id: 'slide_right', label: '4. Slide From Right' },
  { id: 'slide_up', label: '5. Rise Up Reveal' },
  { id: 'typewriter', label: '6. Breaking Wire Typewriter' },
  { id: 'word_cascade', label: '7. Word-by-Word Pop Cascade' },
  { id: 'flip_3d', label: '8. 3D Broadcast Card Flip' },
  { id: 'flash_pulse', label: '9. Urgent Breaking Flash Pulse' },
  { id: 'wave_float', label: '10. Kinetic Wave Float' },
];

const VALID_TEMPLATE_IDS = new Set<NewsCardTemplateId>(
  NEWS_CARD_TEMPLATES.map((t) => t.id)
);

export function normalizeTemplateId(raw?: string | null): NewsCardTemplateId {
  if (raw && VALID_TEMPLATE_IDS.has(raw as NewsCardTemplateId)) {
    return raw as NewsCardTemplateId;
  }
  if (raw === 'breaking_band') {
    return 'news_headline';
  }
  if (raw === 'sathiyam_3col' || raw === 'triple_window_grid') {
    return 'sun_dual_video';
  }
  if (raw === 'debate_multi_panel') {
    return 'polimer_white';
  }
  return 'full_breaking';
}

export function createDefaultNewsCardCG(
  template: NewsCardTemplateId,
  channelLogoUrl = ''
): NewsCardCGStyle {
  const safeTpl = normalizeTemplateId(template);
  const baseCommon: NewsCardCGStyle = {
    showHeader: true,
    headerLeftText: 'BREAKING',
    headerRightText: 'NEWS',
    headerLeftBg: '#b91c1c',
    headerLeftColor: '#ffffff',
    headerRightBg: '#e2e8f0',
    headerRightColor: '#09090b',
    bgColor1: '#1a0408',
    bgColor2: '#6b0816',
    showWorldMapDots: true,
    bgAlpha: 1,
    bgEffect: 'fire_embers',
    glitterIntensity: 78,
    textEffect: 'glitter_shine',
    cardBgColor: '#8c0712',
    cardTextColor: '#ffffff',
    cardBorderColor: '#fb7185',
    cardRadius: 12,
    cardShadow: true,
    fontFamily: 'Noto Sans Tamil, Montserrat, Arial, sans-serif',
    fontSize: 64,
    fontBold: true,
    fontItalic: false,
    lineHeight: 1.45,
    letterSpacing: 0,
    textPaddingTop: 0,
    textPaddingBottom: 0,
    textStrokeWidth: 0,
    textStrokeColor: '#000000',
    mediaFitMode: 'fill',
    textAlign: 'center',
    showLocation: false,
    locationText: 'Salem',
    locationBgColor: '#b91c1c',
    showLiveBadge: false,
    liveBadgeText: 'LIVE',
    showBottomBar: true,
    bottomBarLabel: 'SALEM NEWS',
    bottomBarText: 'சேலம் மற்றும் தமிழ்நாடு முக்கிய செய்திகள் • BREAKING FLASH NEWS UPDATE • STAY TUNED',
    bottomBarBg: '#f8fafc',
    bottomBarTextColor: '#09090b',
    bottomBarLabelBg: '#991b1b',
    bottomBarLabelColor: '#ffffff',
    showClockInBar: false,
    bottomBarScrollSpeed: 4,
    showLogoBadge: true,
    logoUrl: channelLogoUrl,
    inEffect: 'zoom',
    videoSplitRatio: 46,
    reporterName: 'சேலம் செய்தியாளர்',
    reporterPhotoUrl: '',
    brandFooterText: 'LIVE BREAKING NEWS',
    justNowLabel: 'JUST NOW',
  };

  if (safeTpl === 'news_headline') {
    return {
      ...baseCommon,
      headerLeftText: 'HEADLINES',
      headerRightText: '',
      headerLeftBg: '#b91c1c',
      headerLeftColor: '#ffffff',
      headerRightBg: '#facc15',
      headerRightColor: '#09090b',
      bgColor1: '#7f0606',
      bgColor2: '#b91c1c',
      bgEffect: 'glitter_sparkle',
      textEffect: 'slide_left',
      cardBgColor: '#b91c1c',
      cardTextColor: '#ffffff',
      cardBorderColor: '#facc15',
      cardRadius: 16,
      fontSize: 42,
      textAlign: 'left',
      showLocation: true,
      locationText: 'Salem',
      showLiveBadge: true,
      showBottomBar: true,
      bottomBarLabel: 'NEWS',
      showClockInBar: true,
    };
  }

  if (safeTpl === 'half_breaking') {
    return {
      ...baseCommon,
      headerLeftText: 'BREAKING',
      headerRightText: 'FLASH',
      headerLeftBg: '#facc15',
      headerLeftColor: '#09090b',
      headerRightBg: '#dc2626',
      headerRightColor: '#ffffff',
      bgColor1: '#240307',
      bgColor2: '#8a0a18',
      bgEffect: 'glitter_sparkle',
      textEffect: 'zoom_pop',
      cardBgColor: '#0c1324',
      cardTextColor: '#ffffff',
      cardBorderColor: '#f59e0b',
      cardRadius: 14,
      fontSize: 54,
      showBottomBar: true,
      bottomBarLabel: 'LIVE ALERT',
      bottomBarLabelBg: '#f59e0b',
      bottomBarLabelColor: '#09090b',
      bottomBarBg: '#09090b',
      bottomBarTextColor: '#ffffff',
      showClockInBar: true,
    };
  }

  if (safeTpl === 'polimer_white') {
    return {
      ...baseCommon,
      headerLeftText: 'சேலம் முக்கிய செய்தி',
      headerRightText: 'JUST NOW',
      headerLeftBg: '#8b0000',
      headerLeftColor: '#ffffff',
      headerRightBg: '#b91c1c',
      headerRightColor: '#ffffff',
      bgColor1: '#7c0707',
      bgColor2: '#b91c1c',
      bgEffect: 'glitter_sparkle',
      textEffect: 'slide_up',
      cardBgColor: '#f8fafc',
      cardTextColor: '#5c0606',
      cardBorderColor: '#e2e8f0',
      cardRadius: 8,
      fontSize: 48,
      showLocation: true,
      locationText: 'Salem',
      showBottomBar: false,
      justNowLabel: 'JUST NOW',
      reporterName: 'செய்தியாளர், சேலம்',
      videoSplitRatio: 50,
    };
  }

  if (safeTpl === 'polimer_red') {
    return {
      ...baseCommon,
      headerLeftText: 'BREAKING NEWS',
      headerRightText: 'சேலம் முக்கிய செய்திகள் உடனுக்குடன்',
      headerLeftBg: '#f1f5f9',
      headerLeftColor: '#b91c1c',
      headerRightBg: '#8b0000',
      headerRightColor: '#ffffff',
      bgColor1: '#5e0404',
      bgColor2: '#991b1b',
      bgEffect: 'fire_embers',
      textEffect: 'glitter_shine',
      cardBgColor: '#7f0606',
      cardTextColor: '#ffffff',
      cardBorderColor: '#f97316',
      cardRadius: 8,
      fontSize: 48,
      showLocation: true,
      locationText: 'Salem',
      showBottomBar: false,
      reporterName: 'செய்தியாளர், சேலம்',
      videoSplitRatio: 50,
    };
  }

  if (safeTpl === 'sun_split') {
    return {
      ...baseCommon,
      headerLeftText: 'சேலத்தில் இன்று நடைபெற்ற முக்கிய நிகழ்வு',
      headerRightText: 'BREAKING NEWS',
      headerLeftBg: '#b45309',
      headerLeftColor: '#ffffff',
      headerRightBg: '#facc15',
      headerRightColor: '#09090b',
      bgColor1: '#071636',
      bgColor2: '#13316e',
      bgEffect: 'studio_beams',
      textEffect: 'word_cascade',
      cardBgColor: '#7a0610',
      cardTextColor: '#ffffff',
      cardBorderColor: '#fbbf24',
      cardRadius: 10,
      fontSize: 48,
      showLocation: false,
      locationText: 'Salem',
      showBottomBar: false,
      bottomBarLabel: 'BREAKING',
      bottomBarLabelBg: '#ca8a04',
      bottomBarLabelColor: '#09090b',
      bottomBarBg: '#070c18',
      bottomBarTextColor: '#fef08a',
      videoSplitRatio: 46,
    };
  }

  if (safeTpl === 'studio_3d_plate') {
    return {
      ...baseCommon,
      headerLeftText: 'BREAKING NEWS',
      headerRightText: '',
      headerLeftBg: '#18181b',
      headerLeftColor: '#ffffff',
      headerRightBg: '#ca8a04',
      headerRightColor: '#09090b',
      bgColor1: '#27272a',
      bgColor2: '#52525b',
      bgEffect: 'studio_beams',
      textEffect: 'zoom_pop',
      cardBgColor: '#f8fafc',
      cardTextColor: '#09090b',
      cardBorderColor: '#991b1b',
      cardRadius: 6,
      fontSize: 66,
      showLocation: true,
      locationText: 'Salem',
      showBottomBar: false,
    };
  }

  if (safeTpl === 'arrow_flash_plate') {
    return {
      ...baseCommon,
      headerLeftText: 'BREAKING',
      headerRightText: 'FIRST',
      headerLeftBg: '#b91c1c',
      headerLeftColor: '#ffffff',
      headerRightBg: '#dc2626',
      headerRightColor: '#ffffff',
      bgColor1: '#7f0606',
      bgColor2: '#dc2626',
      bgEffect: 'glitter_sparkle',
      textEffect: 'glitter_shine',
      cardBgColor: '#ffffff',
      cardTextColor: '#09090b',
      cardBorderColor: '#e2e8f0',
      cardRadius: 4,
      fontSize: 66,
      showLocation: false,
      locationText: 'Salem',
      showBottomBar: true,
      bottomBarLabel: 'BREAKING',
      bottomBarBg: '#09090b',
      bottomBarTextColor: '#ffffff',
      bottomBarLabelBg: '#facc15',
      bottomBarLabelColor: '#09090b',
      showClockInBar: true,
    };
  }

  if (safeTpl === 'crystal_bevel_breaking') {
    return {
      ...baseCommon,
      headerLeftText: 'BREAKING',
      headerRightText: 'NEWS',
      headerLeftBg: '#f8fafc',
      headerLeftColor: '#991b1b',
      headerRightBg: '#f8fafc',
      headerRightColor: '#991b1b',
      bgColor1: '#6e0404',
      bgColor2: '#b91c1c',
      bgEffect: 'glitter_sparkle',
      textEffect: 'flip_3d',
      cardBgColor: '#7f0606',
      cardTextColor: '#ffffff',
      cardBorderColor: '#ffffff',
      cardRadius: 4,
      fontSize: 72,
      showLocation: false,
      locationText: 'Salem',
      showBottomBar: false,
    };
  }

  if (safeTpl === 'impact_crimson_frame') {
    return {
      ...baseCommon,
      headerLeftText: 'FLASH',
      headerRightText: 'BREAKING',
      headerLeftBg: '#18181b',
      headerLeftColor: '#ffffff',
      headerRightBg: '#f8fafc',
      headerRightColor: '#09090b',
      bgColor1: '#14171f',
      bgColor2: '#3f1d1d',
      bgEffect: 'fire_embers',
      glitterIntensity: 80,
      textEffect: 'zoom_pop',
      cardBgColor: '#990609',
      cardTextColor: '#ffffff',
      cardBorderColor: '#f87171',
      cardRadius: 4,
      fontSize: 82,
      showLocation: false,
      locationText: 'Salem',
      showLiveBadge: false,
      showBottomBar: true,
      bottomBarLabel: 'SALEM LIVE',
      bottomBarBg: '#facc15',
      bottomBarTextColor: '#09090b',
      bottomBarLabelBg: '#991b1b',
      bottomBarLabelColor: '#ffffff',
      bottomBarScrollSpeed: 2.5,
      showClockInBar: false,
    };
  }

  if (safeTpl === 'steel_plate_breaking') {
    return {
      ...baseCommon,
      headerLeftText: 'SALEM',
      headerRightText: 'BREAKING',
      headerLeftBg: '#cbd5e1',
      headerLeftColor: '#09090b',
      headerRightBg: '#dc2626',
      headerRightColor: '#ffffff',
      bgColor1: '#3b2412',
      bgColor2: '#9a6b39',
      bgEffect: 'fire_embers',
      glitterIntensity: 85,
      textEffect: 'glitter_shine',
      cardBgColor: '#8c050a',
      cardTextColor: '#ffffff',
      cardBorderColor: '#dc2626',
      cardRadius: 12,
      fontSize: 80,
      showLocation: true,
      locationText: 'Salem',
      showLiveBadge: false,
      showBottomBar: true,
      bottomBarLabel: 'BREAKING',
      bottomBarBg: '#bae6fd',
      bottomBarTextColor: '#09090b',
      bottomBarLabelBg: '#0369a1',
      bottomBarLabelColor: '#ffffff',
      bottomBarScrollSpeed: 2.5,
      showClockInBar: false,
    };
  }

  if (safeTpl === 'sun_dual_video') {
    return {
      ...baseCommon,
      headerLeftText: 'சேலத்தில் முக்கிய அறிவிப்பு — நேரலை காட்சிகள்',
      headerRightText: 'BREAKING NEWS',
      headerLeftBg: '#ffffff',
      headerLeftColor: '#09090b',
      headerRightBg: '#8b0000',
      headerRightColor: '#ffffff',
      bgColor1: '#e2e8f0',
      bgColor2: '#f1f5f9',
      bgEffect: 'studio_beams',
      textEffect: 'slide_left',
      cardBgColor: '#8b0000',
      cardTextColor: '#ffffff',
      cardBorderColor: '#facc15',
      cardRadius: 4,
      fontSize: 44,
      showLocation: false,
      locationText: 'Salem',
      showBottomBar: false,
    };
  }

  if (safeTpl === 'prime_blue_flash') {
    return {
      ...baseCommon,
      headerLeftText: 'PRIME',
      headerRightText: 'BULLETIN',
      headerLeftBg: '#0284c7',
      headerLeftColor: '#ffffff',
      headerRightBg: '#facc15',
      headerRightColor: '#09090b',
      bgColor1: '#071433',
      bgColor2: '#1d4ed8',
      bgEffect: 'neon_waves',
      textEffect: 'wave_float',
      cardBgColor: '#0f172a',
      cardTextColor: '#f8fafc',
      cardBorderColor: '#38bdf8',
      cardRadius: 18,
      fontSize: 52,
      showLocation: true,
      locationText: 'Salem',
      locationBgColor: '#0284c7',
      showLiveBadge: true,
      showBottomBar: true,
      bottomBarLabelBg: '#0369a1',
      videoSplitRatio: 48,
    };
  }

  if (safeTpl === 'royal_gold_report') {
    return {
      ...baseCommon,
      headerLeftText: 'SPECIAL',
      headerRightText: 'REPORT',
      headerLeftBg: '#ca8a04',
      headerLeftColor: '#09090b',
      headerRightBg: '#7f0606',
      headerRightColor: '#fef08a',
      bgColor1: '#2a0606',
      bgColor2: '#7f1d1d',
      bgEffect: 'glitter_sparkle',
      textEffect: 'glitter_shine',
      cardBgColor: '#18181b',
      cardTextColor: '#fef08a',
      cardBorderColor: '#eab308',
      cardRadius: 18,
      fontSize: 52,
      showLocation: true,
      locationText: 'Salem',
      locationBgColor: '#b45309',
      showLiveBadge: true,
      showBottomBar: true,
      bottomBarLabel: 'SPECIAL',
      bottomBarLabelBg: '#a16207',
      videoSplitRatio: 48,
    };
  }

  // Default: full_breaking
  return {
    ...baseCommon,
    fontSize: 74,
    bgEffect: 'glitter_sparkle',
    textEffect: 'glitter_shine',
  };
}

export function createDefaultNewsCard(
  template: NewsCardTemplateId = 'full_breaking',
  overrides: Partial<NewsCardItem> = {},
  channelLogoUrl = ''
): NewsCardItem {
  const safeTpl = normalizeTemplateId(template);
  const id =
    overrides.id ||
    `ncard_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const tplMeta = NEWS_CARD_TEMPLATES.find((t) => t.id === safeTpl);
  const defaultSource: NewsCardSourceType = tplMeta?.defaultSource || 'video';

  const defaultHeadline =
    safeTpl === 'full_breaking'
      ? 'Put your Breaking\nnews text here to\nFlash News..'
      : safeTpl === 'half_breaking'
        ? 'Put your\nBreaking news\ntext here to\nFlash News..'
        : safeTpl === 'polimer_white'
          ? 'சேலம் மாவட்டத்தில் இன்று\nமுக்கிய அறிவிப்பு வெளியீடு —\nநேரலை விவரம்'
          : safeTpl === 'polimer_red'
            ? 'சேலத்தில் முக்கிய திருப்பம்!\nஅதிகாரப்பூர்வ அறிவிப்பு\nவெளியானது'
            : safeTpl === 'sun_split'
              ? 'சேலம் முக்கிய செய்திகள் —\nமக்களுக்கான புதிய அறிவிப்பு\nவெளியானது'
              : safeTpl === 'sun_dual_video'
                ? 'சேலத்தில் முக்கிய நிகழ்வு — நேரலை காட்சிகள்'
                : safeTpl === 'prime_blue_flash'
                  ? 'PRIME BREAKING UPDATE\nSALEM LIVE SPECIAL REPORT'
                  : safeTpl === 'royal_gold_report'
                    ? 'SPECIAL REPORT — SALEM\nEXCLUSIVE BROADCAST COVERAGE'
                    : safeTpl === 'studio_3d_plate'
                      ? 'சேலத்தில் முக்கிய செய்தி\nநேரலை அறிவிப்பு வெளியானது'
                      : safeTpl === 'arrow_flash_plate'
                        ? 'சேலம்: முக்கிய செய்தி\nஉடனடி நேரலை அறிவிப்பு'
                        : safeTpl === 'crystal_bevel_breaking'
                          ? 'சேலத்தில் முக்கிய அறிவிப்பு\nஉடனடி செய்தி வெளியீடு'
                          : 'Breaking Headline News Update — Salem Live Report';

  const defaultSubHeadline =
    safeTpl === 'polimer_white'
      ? 'சேலம் முக்கிய செய்தி — உடனடி விசாரணை மற்றும் நேரலை தகவல்'
      : safeTpl === 'polimer_red'
        ? 'அன்று ஒருமுறை மட்டும் நிபந்தனையுடன் அனுமதி — முக்கிய செய்தி'
        : safeTpl === 'sun_split'
          ? 'சேலத்தில் முக்கிய நிகழ்வு — நேரலை செய்தி'
          : safeTpl === 'sun_dual_video'
            ? 'சேலத்தில் நடைபெற்ற முக்கிய நிகழ்வு — இரு கோண நேரலை காட்சிகள்'
            : '';

  const defaultTitle = tplMeta?.name || 'Full Breaking News Card';
  const baseCg = createDefaultNewsCardCG(safeTpl, channelLogoUrl);
  const mergedCg: NewsCardCGStyle = {
    ...baseCg,
    ...(overrides.cg || {}),
    locationText: overrides.cg?.locationText || baseCg.locationText || 'Salem',
    bgEffect: overrides.cg?.bgEffect || baseCg.bgEffect || 'glitter_sparkle',
    textEffect: overrides.cg?.textEffect || baseCg.textEffect || 'glitter_shine',
    glitterIntensity:
      typeof overrides.cg?.glitterIntensity === 'number'
        ? overrides.cg.glitterIntensity
        : baseCg.glitterIntensity ?? 75,
    lineHeight:
      typeof overrides.cg?.lineHeight === 'number'
        ? Math.max(1.0, Math.min(2.4, overrides.cg.lineHeight))
        : baseCg.lineHeight ?? 1.45,
    letterSpacing:
      typeof overrides.cg?.letterSpacing === 'number'
        ? Math.max(-4, Math.min(16, overrides.cg.letterSpacing))
        : baseCg.letterSpacing ?? 0,
    textPaddingTop:
      typeof overrides.cg?.textPaddingTop === 'number'
        ? Math.max(-100, Math.min(160, overrides.cg.textPaddingTop))
        : baseCg.textPaddingTop ?? 0,
    textPaddingBottom:
      typeof overrides.cg?.textPaddingBottom === 'number'
        ? Math.max(0, Math.min(160, overrides.cg.textPaddingBottom))
        : baseCg.textPaddingBottom ?? 0,
    fontItalic: Boolean(overrides.cg?.fontItalic ?? baseCg.fontItalic),
    textStrokeWidth:
      typeof overrides.cg?.textStrokeWidth === 'number'
        ? Math.max(0, Math.min(10, overrides.cg.textStrokeWidth))
        : baseCg.textStrokeWidth ?? 0,
    textStrokeColor: overrides.cg?.textStrokeColor || baseCg.textStrokeColor || '#000000',
    mediaFitMode: overrides.cg?.mediaFitMode || baseCg.mediaFitMode || 'fill',
    logoUrl:
      typeof overrides.cg?.logoUrl === 'string' && overrides.cg.logoUrl.trim().length > 0
        ? overrides.cg.logoUrl.trim()
        : baseCg.logoUrl || '',
    showLogoBadge:
      typeof overrides.cg?.showLogoBadge === 'boolean'
        ? overrides.cg.showLogoBadge
        : baseCg.showLogoBadge !== false,
  };

  const cleanPlaylist: NewsCardMediaClip[] = Array.isArray(overrides.mediaPlaylist)
    ? overrides.mediaPlaylist.filter((m) => m && (m.url || m.serverUrl))
    : [];

  const cleanSlides: NewsCardTextSlide[] = Array.isArray(overrides.textSlides)
    ? overrides.textSlides.filter((s) => s && typeof s.headlineText === 'string')
    : [];

  return {
    id,
    title: overrides.title || defaultTitle,
    enabled: overrides.enabled !== false,
    template: safeTpl,
    sourceType: overrides.sourceType || defaultSource,
    headlineText: overrides.headlineText ?? defaultHeadline,
    subHeadlineText: overrides.subHeadlineText ?? defaultSubHeadline,
    durationSec:
      typeof overrides.durationSec === 'number' && overrides.durationSec > 0
        ? overrides.durationSec
        : 15,
    autoVideoDuration: overrides.autoVideoDuration !== false,
    videoUrl: overrides.videoUrl || '',
    serverUrl: overrides.serverUrl || '',
    videoFileName: overrides.videoFileName || '',
    vaultId: overrides.vaultId || '',
    imageUrl: overrides.imageUrl || '',
    imageFileName: overrides.imageFileName || '',
    secondaryMediaUrl: overrides.secondaryMediaUrl || '',
    secondaryMediaFileName: overrides.secondaryMediaFileName || '',
    secondaryMediaType: overrides.secondaryMediaType || 'image',
    mediaPlaylist: cleanPlaylist,
    activeMediaIndex:
      typeof overrides.activeMediaIndex === 'number' && overrides.activeMediaIndex >= 0
        ? overrides.activeMediaIndex
        : 0,
    textSlides: cleanSlides,
    slideIntervalSec:
      typeof overrides.slideIntervalSec === 'number' && overrides.slideIntervalSec >= 2
        ? overrides.slideIntervalSec
        : 6,
    cameraDeviceId: overrides.cameraDeviceId || '',
    hlsUrl: overrides.hlsUrl || '',
    youtubeUrl: overrides.youtubeUrl || '',
    youtubeVideoId: overrides.youtubeVideoId || '',
    youtubeQueue: Array.isArray(overrides.youtubeQueue) ? overrides.youtubeQueue : [],
    youtubeQueueIndex:
      typeof overrides.youtubeQueueIndex === 'number' && overrides.youtubeQueueIndex >= 0
        ? overrides.youtubeQueueIndex
        : 0,
    videoMuted: Boolean(overrides.videoMuted),
    videoVolume:
      typeof overrides.videoVolume === 'number' ? overrides.videoVolume : 100,
    bgmUrl: overrides.bgmUrl || '',
    bgmFileName: overrides.bgmFileName || '',
    bgmEnabled:
      typeof overrides.bgmEnabled === 'boolean'
        ? overrides.bgmEnabled
        : safeTpl === 'full_breaking',
    bgmVolume:
      typeof overrides.bgmVolume === 'number' ? overrides.bgmVolume : 85,
    overlayMode: overrides.overlayMode || 'with_channel_logo',
    cg: mergedCg,
  };
}

export function createDefaultNewsCardPlayoutConfig(
  channelLogoUrl = ''
): NewsCardPlayoutConfig {
  return {
    active: false,
    isPlaying: false,
    loopPlaylist: true,
    currentIndex: 0,
    activeCardId: null,
    cardStartedAt: 0,
    mediaClipStartedAt: 0,
    defaultBgmUrl: '',
    defaultBgmFileName: '',
    defaultBgmVolume: 80,
    cards: [
      createDefaultNewsCard('full_breaking', { id: 'ncard_default_full' }, channelLogoUrl),
      createDefaultNewsCard(
        'half_breaking',
        { id: 'ncard_default_half', sourceType: 'video', title: 'Half Breaking + Video Card' },
        channelLogoUrl
      ),
      createDefaultNewsCard(
        'polimer_white',
        { id: 'ncard_default_white_flash', sourceType: 'video', title: 'White Flash + JUST NOW' },
        channelLogoUrl
      ),
      createDefaultNewsCard(
        'sun_split',
        { id: 'ncard_default_gold_split', sourceType: 'video', title: 'Gold Split Breaking' },
        channelLogoUrl
      ),
    ],
  };
}

function sanitizeLegacyNewsCardTitle(
  rawTitle: string | undefined,
  safeTpl: NewsCardTemplateId
): string | undefined {
  if (!rawTitle) return rawTitle;
  const trimmed = rawTitle.trim();
  const hasThirdParty = /\b(polimer|sun|sathiyam|aaj\s*tak|news\s*18)\b/i.test(trimmed);
  if (!hasThirdParty) return rawTitle;
  const tplMeta = NEWS_CARD_TEMPLATES.find((t) => t.id === safeTpl);
  return tplMeta?.name || 'Broadcast News Card';
}

export function mergeNewsCardPlayoutConfig(
  raw: Partial<NewsCardPlayoutConfig> | null | undefined,
  channelLogoUrl = ''
): NewsCardPlayoutConfig {
  const base = createDefaultNewsCardPlayoutConfig(channelLogoUrl);
  if (!raw || typeof raw !== 'object') return base;
  const rawCards = Array.isArray(raw.cards) ? raw.cards : base.cards;
  const normalizedCards = rawCards.map((c) => {
    const tpl = normalizeTemplateId(c?.template);
    const cleanTitle = sanitizeLegacyNewsCardTitle(c?.title, tpl);
    return createDefaultNewsCard(tpl, { ...c, title: cleanTitle }, channelLogoUrl);
  });
  const safeIndex =
    normalizedCards.length > 0
      ? Math.max(0, Math.min(normalizedCards.length - 1, Number(raw.currentIndex) || 0))
      : 0;
  return {
    active: Boolean(raw.active),
    isPlaying: Boolean(raw.isPlaying ?? raw.active),
    loopPlaylist: raw.loopPlaylist !== false,
    currentIndex: safeIndex,
    activeCardId: raw.activeCardId || normalizedCards[safeIndex]?.id || null,
    cardStartedAt: Number(raw.cardStartedAt) || 0,
    mediaClipStartedAt: Number(raw.mediaClipStartedAt) || 0,
    pausedAtMs: typeof raw.pausedAtMs === 'number' && raw.pausedAtMs > 0 ? raw.pausedAtMs : null,
    defaultBgmUrl: typeof raw.defaultBgmUrl === 'string' ? raw.defaultBgmUrl : '',
    defaultBgmFileName: typeof raw.defaultBgmFileName === 'string' ? raw.defaultBgmFileName : '',
    defaultBgmVolume:
      typeof raw.defaultBgmVolume === 'number'
        ? Math.max(0, Math.min(100, raw.defaultBgmVolume))
        : 80,
    cards: normalizedCards,
  };
}

export function getActiveNewsCard(
  config: NewsCardPlayoutConfig | null | undefined
): { card: NewsCardItem | null; index: number } {
  if (!config || !Array.isArray(config.cards) || config.cards.length === 0) {
    return { card: null, index: 0 };
  }
  if (config.activeCardId) {
    const byId = config.cards.findIndex((c) => c.id === config.activeCardId);
    if (byId >= 0) return { card: config.cards[byId], index: byId };
  }
  const idx = Math.max(0, Math.min(config.cards.length - 1, config.currentIndex || 0));
  return { card: config.cards[idx] || null, index: idx };
}

export function getNextEnabledNewsCardIndex(
  cards: NewsCardItem[],
  currentIndex: number,
  loopPlaylist: boolean,
  direction: 1 | -1 = 1
): number {
  if (!Array.isArray(cards) || cards.length === 0) return -1;
  const total = cards.length;
  for (let step = 1; step <= total; step++) {
    const rawNext = currentIndex + direction * step;
    if (!loopPlaylist && (rawNext < 0 || rawNext >= total)) {
      return -1;
    }
    const idx = ((rawNext % total) + total) % total;
    if (cards[idx]?.enabled !== false) {
      return idx;
    }
  }
  return -1;
}

export interface ResolvedCardMedia {
  kind: 'video' | 'image' | 'camera' | 'hls' | 'youtube' | 'none';
  url: string;
  serverUrl: string;
  fileName: string;
  vaultId?: string;
  clipIndex: number;
  clipCount: number;
  clipDurationSec: number;
  secondaryUrl: string;
  secondaryKind: 'image' | 'video';
}

export function resolveActiveNewsCardMedia(card: NewsCardItem | null | undefined): ResolvedCardMedia {
  if (!card) {
    return {
      kind: 'none',
      url: '',
      serverUrl: '',
      fileName: '',
      clipIndex: 0,
      clipCount: 0,
      clipDurationSec: 15,
      secondaryUrl: '',
      secondaryKind: 'image',
    };
  }
  const list = Array.isArray(card.mediaPlaylist) ? card.mediaPlaylist.filter((m) => m && (m.url || m.serverUrl)) : [];
  if (card.sourceType === 'camera') {
    return {
      kind: 'camera',
      url: '',
      serverUrl: '',
      fileName: 'Live Camera',
      clipIndex: 0,
      clipCount: list.length,
      clipDurationSec: card.durationSec || 15,
      secondaryUrl: card.secondaryMediaUrl || (list[0]?.kind === 'image' ? list[0].url : ''),
      secondaryKind: card.secondaryMediaType || 'image',
    };
  }
  if (card.sourceType === 'hls') {
    const cleanHls = String(card.hlsUrl || '').trim();
    return {
      kind: cleanHls ? 'hls' : 'none',
      url: cleanHls,
      serverUrl: cleanHls,
      fileName: cleanHls || 'HLS Live Stream',
      clipIndex: 0,
      clipCount: cleanHls ? 1 : 0,
      clipDurationSec: card.durationSec || 30,
      secondaryUrl: card.secondaryMediaUrl || '',
      secondaryKind: card.secondaryMediaType || 'image',
    };
  }
  if (card.sourceType === 'youtube') {
    const q = Array.isArray(card.youtubeQueue) ? card.youtubeQueue.filter((it) => it && it.enabled !== false && it.videoId) : [];
    const qIdx = Math.max(0, Math.min(Math.max(0, q.length - 1), card.youtubeQueueIndex || 0));
    const activeYt = q[qIdx];
    const ytId = activeYt?.videoId || String(card.youtubeVideoId || '').trim();
    const ytUrl = activeYt?.url || String(card.youtubeUrl || '').trim() || (ytId ? `https://www.youtube.com/watch?v=${ytId}` : '');
    return {
      kind: ytId || ytUrl ? 'youtube' : 'none',
      url: ytUrl,
      serverUrl: ytId,
      fileName: activeYt?.title || (ytId ? `YouTube (${ytId})` : 'YouTube Live'),
      clipIndex: qIdx,
      clipCount: Math.max(q.length, ytId ? 1 : 0),
      clipDurationSec: card.durationSec || 30,
      secondaryUrl: card.secondaryMediaUrl || '',
      secondaryKind: card.secondaryMediaType || 'image',
    };
  }
  if (list.length > 0) {
    const idx = Math.max(0, Math.min(list.length - 1, card.activeMediaIndex || 0));
    const active = list[idx];
    const nextItem = list.length > 1 ? list[(idx + 1) % list.length] : null;
    const secondaryUrl =
      card.secondaryMediaUrl ||
      (nextItem && nextItem.kind === 'image' ? nextItem.url || nextItem.serverUrl || '' : '');
    return {
      kind: active.kind === 'image' ? 'image' : 'video',
      url: active.url || active.serverUrl || '',
      serverUrl: active.serverUrl || '',
      fileName: active.fileName || active.title || '',
      vaultId: active.vaultId || card.vaultId,
      clipIndex: idx,
      clipCount: list.length,
      clipDurationSec: active.durationSec || card.durationSec || 10,
      secondaryUrl,
      secondaryKind: card.secondaryMediaType || 'image',
    };
  }
  if (card.sourceType === 'video' && (card.videoUrl || card.serverUrl)) {
    return {
      kind: 'video',
      url: card.videoUrl || card.serverUrl || '',
      serverUrl: card.serverUrl || '',
      fileName: card.videoFileName || card.title || '',
      vaultId: card.vaultId,
      clipIndex: 0,
      clipCount: 1,
      clipDurationSec: card.durationSec || 15,
      secondaryUrl: card.secondaryMediaUrl || card.imageUrl || '',
      secondaryKind: card.secondaryMediaType || 'image',
    };
  }
  if (card.sourceType === 'image' && card.imageUrl) {
    return {
      kind: 'image',
      url: card.imageUrl,
      serverUrl: '',
      fileName: card.imageFileName || card.title || '',
      clipIndex: 0,
      clipCount: 1,
      clipDurationSec: card.durationSec || 15,
      secondaryUrl: card.secondaryMediaUrl || '',
      secondaryKind: card.secondaryMediaType || 'image',
    };
  }
  return {
    kind: 'none',
    url: '',
    serverUrl: '',
    fileName: card.videoFileName || card.imageFileName || '',
    clipIndex: 0,
    clipCount: 0,
    clipDurationSec: card.durationSec || 15,
    secondaryUrl: card.secondaryMediaUrl || '',
    secondaryKind: card.secondaryMediaType || 'image',
  };
}

function buildEffectiveTextSlides(card: NewsCardItem): NewsCardTextSlide[] {
  const defaultSec = Math.max(2, Number(card.slideIntervalSec || 6));
  const extraSlides = Array.isArray(card.textSlides)
    ? card.textSlides.filter((s) => s && (s.headlineText || '').trim().length > 0)
    : [];
  const homeHeadline = String(card.headlineText || '').trim();
  if (extraSlides.length === 0) {
    return [
      {
        id: '__home__',
        headlineText: card.headlineText || '',
        subHeadlineText: card.subHeadlineText || '',
        durationSec: defaultSec,
      },
    ];
  }
  // Always include the Home/Main headline as Slide #1 before cycling through all extra "+ Breaking Slides"
  // (avoid duplicating only when the user manually typed the exact same text in Slide #1).
  if (
    homeHeadline.length > 0 &&
    extraSlides[0].headlineText.trim() !== homeHeadline
  ) {
    return [
      {
        id: '__home__',
        headlineText: card.headlineText || '',
        subHeadlineText: card.subHeadlineText || '',
        durationSec: defaultSec,
      },
      ...extraSlides,
    ];
  }
  return extraSlides;
}

/**
 * Computes the true minimum hold duration for a News Card so ALL Breaking Slides
 * (Home headline + every "+ Add Breaking Slide") finish playing completely before
 * the card loops or advances to the next card.
 */
export function computeEffectiveNewsCardDurationSec(card: NewsCardItem | null | undefined): number {
  if (!card) return 15;
  const baseDur = Math.max(3, Number(card.durationSec || 15));
  const slides = buildEffectiveTextSlides(card);
  if (slides.length <= 1) return baseDur;
  const defaultSec = Math.max(2, Number(card.slideIntervalSec || 6));
  const totalSlidesSec = slides.reduce(
    (sum, s) => sum + (s.durationSec && s.durationSec >= 2 ? Number(s.durationSec) : defaultSec),
    0
  );
  return Math.max(baseDur, Math.ceil(totalSlidesSec));
}

export function resolveActiveTextSlide(
  card: NewsCardItem,
  nowMs: number,
  cardStartedAt = 0
): { headline: string; subHeadline: string; slideIndex: number; slideCount: number; slideElapsedMs: number } {
  const slides = buildEffectiveTextSlides(card);

  if (slides.length <= 1) {
    const elapsed = cardStartedAt > 0 ? Math.max(0, nowMs - cardStartedAt) : nowMs % 7000;
    return {
      headline: slides[0]?.headlineText ?? card.headlineText ?? '',
      subHeadline: slides[0]?.subHeadlineText ?? card.subHeadlineText ?? '',
      slideIndex: 0,
      slideCount: 1,
      slideElapsedMs: elapsed,
    };
  }

  const defaultIntMs = Math.max(2000, Math.round((card.slideIntervalSec || 6) * 1000));
  const durations = slides.map((s) =>
    s.durationSec && s.durationSec >= 2 ? Math.round(s.durationSec * 1000) : defaultIntMs
  );
  const totalCycle = durations.reduce((a, b) => a + b, 0);
  const rawElapsed = cardStartedAt > 0 ? Math.max(0, nowMs - cardStartedAt) : nowMs;
  let pos = totalCycle > 0 ? rawElapsed % totalCycle : 0;
  let idx = 0;
  for (let i = 0; i < durations.length; i++) {
    if (pos < durations[i]) {
      idx = i;
      break;
    }
    pos -= durations[i];
  }
  const active = slides[idx] || slides[0];
  return {
    headline: active.headlineText || card.headlineText || '',
    subHeadline: active.subHeadlineText ?? card.subHeadlineText ?? '',
    slideIndex: idx,
    slideCount: slides.length,
    slideElapsedMs: pos,
  };
}

// =============================================================================
// HIGH-PERFORMANCE 60FPS BROADCAST CANVAS RENDERER FOR ALL 10 NEWS TEMPLATES
// =============================================================================

let cachedWorldMapCanvas: HTMLCanvasElement | null = null;

function getDottedWorldMapOverlay(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (cachedWorldMapCanvas) return cachedWorldMapCanvas;
  const w = 960;
  const h = 540;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;

  const blobs: Array<[number, number, number, number]> = [
    [0.2, 0.34, 0.14, 0.13],
    [0.28, 0.64, 0.08, 0.16],
    [0.51, 0.28, 0.1, 0.09],
    [0.52, 0.56, 0.09, 0.17],
    [0.72, 0.35, 0.18, 0.14],
    [0.68, 0.5, 0.06, 0.09],
    [0.82, 0.72, 0.08, 0.08],
  ];

  const step = 11;
  for (let y = step; y < h; y += step) {
    for (let x = step; x < w; x += step) {
      const nx = x / w;
      const ny = y / h;
      let hit = false;
      for (const [cx, cy, rx, ry] of blobs) {
        const dx = (nx - cx) / rx;
        const dy = (ny - cy) / ry;
        if (dx * dx + dy * dy <= 1.0) {
          hit = true;
          break;
        }
      }
      if (hit) {
        g.fillStyle = 'rgba(255, 85, 85, 0.44)';
        g.beginPath();
        g.arc(x, y, 2.3, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  cachedWorldMapCanvas = c;
  return c;
}

// Deterministic sparkle particles so 60fps glitter is silky smooth with zero allocations
const GLITTER_SEEDS = Array.from({ length: 64 }, (_, i) => ({
  x: ((i * 73.13 + 17) % 100) / 100,
  y: ((i * 41.79 + 9) % 100) / 100,
  speed: 0.25 + ((i * 19) % 10) * 0.08,
  phase: (i * 1.37) % (Math.PI * 2),
  size: 2.2 + ((i * 13) % 7) * 0.9,
  gold: i % 3 !== 0,
}));

function quoteCanvasFontStack(rawFont?: string): string {
  const clean = (rawFont || 'Montserrat, Arial, sans-serif').trim();
  const parts = clean
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      if (
        p.startsWith('"') ||
        p.startsWith("'") ||
        /^(sans-serif|serif|monospace|cursive|fantasy|system-ui)$/i.test(p)
      ) {
        return p;
      }
      return `"${p.replace(/"/g, '')}"`;
    });
  if (!parts.some((p) => /sans-serif/i.test(p))) {
    parts.push('sans-serif');
  }
  return parts.join(', ');
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / 4;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function drawAnimatedBroadcastBackground(
  ctx: CanvasRenderingContext2D,
  cg: NewsCardCGStyle,
  vx: number,
  vy: number,
  vw: number,
  vh: number,
  timestamp: number,
  lowResourceMode = false
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(vx, vy, vw, vh);
  ctx.clip();
  ctx.globalAlpha = Math.max(0, Math.min(1, cg.bgAlpha ?? 1));

  // Base gradient
  const grad = ctx.createLinearGradient(vx, vy, vx + vw, vy + vh);
  grad.addColorStop(0, cg.bgColor1 || '#6e0505');
  grad.addColorStop(0.55, cg.bgColor2 || '#b91c1c');
  grad.addColorStop(1, cg.bgColor1 || '#6e0505');
  ctx.fillStyle = grad;
  ctx.fillRect(vx, vy, vw, vh);

  const effect: NewsCardBgEffect = cg.bgEffect || 'glitter_sparkle';
  const intensity = Math.max(0.15, Math.min(1, (cg.glitterIntensity ?? 75) / 100));
  const tSec = timestamp / 1000;
  const particleStride = lowResourceMode ? 3 : 1;

  // World map dots (drawn on world_dots_pulse OR whenever showWorldMapDots is true)
  if (cg.showWorldMapDots || effect === 'world_dots_pulse') {
    const mapCanvas = getDottedWorldMapOverlay();
    if (mapCanvas) {
      ctx.save();
      const pulse = 0.65 + 0.35 * Math.sin(tSec * 2.2);
      ctx.globalAlpha = (effect === 'world_dots_pulse' ? 0.92 : 0.65) * pulse;
      ctx.drawImage(mapCanvas, vx, vy, vw, vh);
      ctx.restore();
    }
  }

  // Effect 1: Broadcast Glitter & Sparkle
  if (effect === 'glitter_sparkle') {
    // Diagonal shimmering studio light sweep
    const sweepPos = ((tSec * 0.24) % 1.6) - 0.3;
    const sx = vx + sweepPos * vw;
    const sweepGrad = ctx.createLinearGradient(sx - vw * 0.14, vy, sx + vw * 0.14, vy + vh);
    sweepGrad.addColorStop(0, 'rgba(255,255,255,0)');
    sweepGrad.addColorStop(0.5, `rgba(254,240,138,${0.18 * intensity})`);
    sweepGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sweepGrad;
    ctx.fillRect(vx, vy, vw, vh);

    // Floating twinkling 4-point broadcast stars & bokeh glitter dust
    for (let i = 0; i < GLITTER_SEEDS.length; i += particleStride) {
      const p = GLITTER_SEEDS[i];
      const px = vx + ((p.x + tSec * 0.015 * p.speed) % 1) * vw;
      const py = vy + ((p.y - tSec * 0.022 * p.speed + 10) % 1) * vh;
      const twinkle = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(tSec * (2.6 + p.speed * 2) + p.phase), 2);
      const r = (p.size * (vw / 1920)) * (0.7 + 0.5 * twinkle);
      ctx.fillStyle = p.gold
        ? `rgba(253, 224, 71, ${0.85 * twinkle * intensity})`
        : `rgba(255, 255, 255, ${0.9 * twinkle * intensity})`;
      if (!lowResourceMode && twinkle > 0.68) {
        drawFourPointStar(ctx, px, py, r * 2.4, r * 0.48);
      } else {
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (effect === 'world_dots_pulse') {
    // Radar light sweep across world map
    const rx = vx + ((tSec * 0.28) % 1.2 - 0.1) * vw;
    const rg = ctx.createLinearGradient(rx - vw * 0.12, vy, rx + vw * 0.04, vy);
    rg.addColorStop(0, 'rgba(250,204,21,0)');
    rg.addColorStop(0.85, `rgba(250,204,21,${0.26 * intensity})`);
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(rx - vw * 0.12, vy, vw * 0.16, vh);
  } else if (effect === 'studio_beams') {
    // Rotating broadcast studio spotlight rays from top-center & corners
    ctx.save();
    const cx = vx + vw * 0.5;
    const cy = vy - vh * 0.15;
    for (let i = 0; i < 6; i++) {
      const ang = Math.PI * 0.22 + (i / 5) * Math.PI * 0.56 + Math.sin(tSec * 0.7 + i) * 0.11;
      const len = Math.max(vw, vh) * 1.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang - 0.07) * len, cy + Math.sin(ang - 0.07) * len);
      ctx.lineTo(cx + Math.cos(ang + 0.07) * len, cy + Math.sin(ang + 0.07) * len);
      ctx.closePath();
      ctx.fillStyle =
        i % 2 === 0
          ? `rgba(255,255,255,${0.12 * intensity})`
          : `rgba(250,204,21,${0.1 * intensity})`;
      ctx.fill();
    }
    // Subtle glitter dust in beams
    for (let i = 0; i < 28; i += particleStride) {
      const p = GLITTER_SEEDS[i];
      const px = vx + p.x * vw;
      const py = vy + ((p.y + tSec * 0.015 * p.speed) % 1) * vh;
      const tw = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(tSec * 3 + p.phase));
      ctx.fillStyle = `rgba(255,255,255,${0.55 * tw * intensity})`;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1.5, p.size * (vw / 1920)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (effect === 'neon_waves') {
    // Flowing glowing energy wave ribbons
    ctx.save();
    for (let wIdx = 0; wIdx < 4; wIdx++) {
      ctx.beginPath();
      const baseY = vy + vh * (0.22 + wIdx * 0.2);
      const amp = vh * (0.045 + wIdx * 0.012);
      for (let step = 0; step <= 40; step++) {
        const px = vx + (step / 40) * vw;
        const py =
          baseY +
          Math.sin(step * 0.25 + tSec * (1.8 + wIdx * 0.4) + wIdx) * amp;
        if (step === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle =
        wIdx % 2 === 0
          ? `rgba(250,204,21,${0.32 * intensity})`
          : `rgba(255,255,255,${0.25 * intensity})`;
      ctx.lineWidth = Math.max(2, 5 * (vw / 1920));
      ctx.stroke();
    }
    ctx.restore();
  } else if (effect === 'matrix_ticker_bg') {
    // Kinetic moving glass stripes + glitter pulses
    ctx.save();
    const stripeW = vw * 0.09;
    const offset = (tSec * vw * 0.07) % (stripeW * 2);
    ctx.fillStyle = `rgba(255,255,255,${0.08 * intensity})`;
    for (let x = vx - stripeW * 3 + offset; x < vx + vw + stripeW * 2; x += stripeW * 2) {
      ctx.beginPath();
      ctx.moveTo(x, vy);
      ctx.lineTo(x + stripeW, vy);
      ctx.lineTo(x + stripeW - vh * 0.35, vy + vh);
      ctx.lineTo(x - vh * 0.35, vy + vh);
      ctx.closePath();
      ctx.fill();
    }
    for (let i = 0; i < 36; i += particleStride) {
      const p = GLITTER_SEEDS[i];
      const px = vx + p.x * vw;
      const py = vy + p.y * vh;
      const tw = Math.pow(0.5 + 0.5 * Math.sin(tSec * 4.2 + p.phase), 3);
      if (tw > 0.4) {
        ctx.fillStyle = `rgba(254,240,138,${0.8 * tw * intensity})`;
        drawFourPointStar(ctx, px, py, 6 * (vw / 1920), 1.4 * (vw / 1920));
      }
    }
    ctx.restore();
  } else if (effect === 'fire_embers') {
    // Rising glowing golden embers
    for (let i = 0; i < GLITTER_SEEDS.length; i += particleStride) {
      const p = GLITTER_SEEDS[i];
      const drift = Math.sin(tSec * 2 + p.phase) * vw * 0.015;
      const px = vx + p.x * vw + drift;
      const progress = (p.y - tSec * (0.09 + p.speed * 0.07) + 100) % 1;
      const py = vy + progress * vh;
      const alpha = Math.sin(progress * Math.PI) * 0.9 * intensity;
      const r = (p.size * 1.15) * (vw / 1920);
      ctx.fillStyle = p.gold
        ? `rgba(251, 191, 36, ${alpha})`
        : `rgba(255, 130, 60, ${alpha})`;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = (text || '').split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      if (lines.length > 0) lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth || !current) {
        current = test;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : ['BREAKING NEWS'];
}

function drawAnimatedMultilineText(
  ctx: CanvasRenderingContext2D,
  text: string,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  cg: NewsCardCGStyle,
  scale: number,
  timestamp: number,
  slideElapsedMs: number,
  options?: {
    textColor?: string;
    strokeColor?: string;
    fontSizeOverride?: number;
    alignOverride?: 'center' | 'left' | 'right';
    ignoreVerticalPadding?: boolean;
  }
) {
  const padX = Math.max(12, Math.round(30 * scale));
  const basePadY = Math.max(10, Math.round(22 * scale));
  const userTopPad = options?.ignoreVerticalPadding ? 0 : Math.round((cg.textPaddingTop ?? 0) * scale);
  const userBotPad = options?.ignoreVerticalPadding ? 0 : Math.round((cg.textPaddingBottom ?? 0) * scale);
  const innerTopY = boxY + basePadY + Math.max(0, userTopPad);
  const innerBotY = boxY + boxH - basePadY - Math.max(0, userBotPad);
  const availW = Math.max(60, boxW - padX * 2);
  const availH = Math.max(40, innerBotY - innerTopY);
  const verticalNudgeY = userTopPad < 0 ? userTopPad : 0;

  const fontStack = quoteCanvasFontStack(cg.fontFamily);
  const weight = cg.fontBold !== false ? '900' : '600';
  const italicPrefix = cg.fontItalic ? 'italic ' : '';
  const lhRatio = Math.max(1.0, Math.min(2.4, cg.lineHeight ?? 1.45));
  const letterSpacingPx = (cg.letterSpacing ?? 0) * scale;
  const supportsCanvasLetterSpacing = 'letterSpacing' in ctx;

  let fontPx = Math.max(
    14,
    Math.round((options?.fontSizeOverride ?? cg.fontSize ?? 58) * scale)
  );
  let lines: string[] = [];
  let lineHeight = fontPx * lhRatio;

  ctx.save();
  if (supportsCanvasLetterSpacing) {
    (ctx as any).letterSpacing = `${letterSpacingPx.toFixed(1)}px`;
  }

  for (let attempt = 0; attempt < 18; attempt++) {
    ctx.font = `${italicPrefix}${weight} ${fontPx}px ${fontStack}`;
    lines = wrapTextLines(ctx, text, availW);
    lineHeight = fontPx * lhRatio;
    if (lines.length * lineHeight <= availH || fontPx <= 15) {
      break;
    }
    fontPx = Math.max(15, Math.floor(fontPx * 0.88));
  }

  const effect: NewsCardTextEffect = cg.textEffect || 'zoom_pop';
  const enterT = Math.min(1, Math.max(0, slideElapsedMs / 650));
  const easeOutBack = (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };
  const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
  const tSec = timestamp / 1000;

  ctx.beginPath();
  ctx.rect(boxX, boxY, boxW, boxH);
  ctx.clip();

  const totalTextH = lines.length * lineHeight;
  const startY =
    innerTopY + (availH - totalTextH) / 2 + lineHeight / 2 + verticalNudgeY;
  const align = options?.alignOverride || cg.textAlign || 'center';
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const baseAnchorX =
    align === 'left'
      ? boxX + padX
      : align === 'right'
        ? boxX + boxW - padX
        : boxX + boxW / 2;

  const textColor = options?.textColor || cg.cardTextColor || '#09090b';
  const userStrokeW = Number(cg.textStrokeWidth ?? 0);
  const strokeColor =
    userStrokeW > 0
      ? cg.textStrokeColor || '#000000'
      : options?.strokeColor;
  const strokePx =
    userStrokeW > 0
      ? Math.max(1.5, Math.round(userStrokeW * 1.5 * scale))
      : Math.max(2, Math.round(5 * scale));

  // Apply container-level entrance transforms for card/block text effects
  const centerX = boxX + boxW / 2;
  const centerY = boxY + boxH / 2;
  if (effect === 'zoom_pop') {
    const sc = 0.72 + 0.28 * easeOutBack(enterT);
    ctx.translate(centerX, centerY);
    ctx.scale(sc, sc);
    ctx.translate(-centerX, -centerY);
    ctx.globalAlpha = Math.min(1, enterT * 1.6);
  } else if (effect === 'slide_left') {
    const dx = -(1 - easeOutCubic(enterT)) * boxW * 0.55;
    ctx.translate(dx, 0);
    ctx.globalAlpha = Math.min(1, enterT * 1.5);
  } else if (effect === 'slide_right') {
    const dx = (1 - easeOutCubic(enterT)) * boxW * 0.55;
    ctx.translate(dx, 0);
    ctx.globalAlpha = Math.min(1, enterT * 1.5);
  } else if (effect === 'slide_up') {
    const dy = (1 - easeOutCubic(enterT)) * boxH * 0.45;
    ctx.translate(0, dy);
    ctx.globalAlpha = Math.min(1, enterT * 1.5);
  } else if (effect === 'flip_3d') {
    const sx = Math.max(0.05, easeOutCubic(enterT));
    ctx.translate(centerX, centerY);
    ctx.scale(sx, 0.92 + 0.08 * easeOutCubic(enterT));
    ctx.translate(-centerX, -centerY);
    ctx.globalAlpha = Math.min(1, enterT * 1.4);
  } else if (effect === 'flash_pulse') {
    const pulse = enterT < 1
      ? 1 + 0.14 * Math.sin(enterT * Math.PI * 3) * (1 - enterT)
      : 1 + 0.018 * Math.sin(tSec * 4.5);
    ctx.translate(centerX, centerY);
    ctx.scale(pulse, pulse);
    ctx.translate(-centerX, -centerY);
  }

  // Typewriter character budget
  const totalChars = lines.reduce((sum, l) => sum + l.length, 0);
  const typeCharsAllowed =
    effect === 'typewriter'
      ? Math.max(1, Math.floor((slideElapsedMs / 1000) * Math.max(14, totalChars / 1.4)))
      : Infinity;
  let charsEmitted = 0;

  // Word cascade budget
  const wordsVisibleCount =
    effect === 'word_cascade'
      ? Math.max(1, Math.floor((slideElapsedMs / 1000) * 6.5) + 1)
      : Infinity;
  let wordsEmitted = 0;

  ctx.font = `${italicPrefix}${weight} ${fontPx}px ${fontStack}`;

  lines.forEach((line, i) => {
    let drawStr = line;
    let lineAlpha = 1;
    let lineOffsetY = 0;
    let lineOffsetX = 0;

    if (effect === 'typewriter') {
      const rem = typeCharsAllowed - charsEmitted;
      charsEmitted += line.length;
      if (rem <= 0) return;
      if (rem < line.length) {
        const cursor = Math.floor(tSec * 4) % 2 === 0 ? '▌' : '';
        drawStr = line.slice(0, rem) + cursor;
      }
    } else if (effect === 'word_cascade') {
      const words = line.split(/\s+/).filter(Boolean);
      const remWords = wordsVisibleCount - wordsEmitted;
      wordsEmitted += words.length;
      if (remWords <= 0) return;
      if (remWords < words.length) {
        drawStr = words.slice(0, remWords).join(' ');
      }
    } else if (effect === 'wave_float') {
      const lineEnter = Math.min(1, Math.max(0, (slideElapsedMs - i * 110) / 500));
      lineAlpha = easeOutCubic(lineEnter);
      lineOffsetY =
        (1 - easeOutCubic(lineEnter)) * 22 * scale +
        Math.sin(tSec * 2.6 + i * 0.8) * 3.5 * scale;
    } else if (effect === 'glitter_shine') {
      const lineEnter = Math.min(1, Math.max(0, (slideElapsedMs - i * 70) / 420));
      lineAlpha = easeOutCubic(lineEnter);
      lineOffsetX = -(1 - easeOutCubic(lineEnter)) * 26 * scale;
    }

    const py = startY + i * lineHeight + lineOffsetY;
    const px = baseAnchorX + lineOffsetX;

    ctx.save();
    ctx.globalAlpha *= lineAlpha;

    if (strokeColor) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = strokePx;
      ctx.lineJoin = 'round';
      ctx.strokeText(drawStr, px, py, availW);
    }

    ctx.fillStyle = textColor;
    ctx.fillText(drawStr, px, py, availW);

    // Metallic glitter light sweep over text for glitter_shine & flash_pulse
    if (effect === 'glitter_shine' || effect === 'flash_pulse') {
      const shinePhase = ((tSec * 0.55) % 1.8) - 0.4;
      const shineX = boxX + shinePhase * boxW;
      const shineGrad = ctx.createLinearGradient(
        shineX - 90 * scale,
        py - fontPx * 0.5,
        shineX + 90 * scale,
        py + fontPx * 0.5
      );
      shineGrad.addColorStop(0, 'rgba(255,255,255,0)');
      shineGrad.addColorStop(0.5, 'rgba(255,255,255,0.68)');
      shineGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = shineGrad;
      ctx.fillText(drawStr, px, py, availW);
    }
    ctx.restore();
  });

  // Subtle card glitter sheen sweep for glitter_shine
  if (effect === 'glitter_shine') {
    const sheen = ((tSec * 0.42) % 2.0) - 0.5;
    const sx = boxX + sheen * boxW;
    const sg = ctx.createLinearGradient(sx - 70 * scale, boxY, sx + 70 * scale, boxY + boxH);
    sg.addColorStop(0, 'rgba(255,255,255,0)');
    sg.addColorStop(0.5, 'rgba(255,255,255,0.16)');
    sg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(boxX, boxY, boxW, boxH);
  }

  ctx.restore();
}

function drawTopLogoCard(
  ctx: CanvasRenderingContext2D,
  cg: NewsCardCGStyle,
  x: number,
  y: number,
  w: number,
  h: number,
  getImage?: (url: string) => HTMLImageElement | null,
  fallbackChannelLogoUrl?: string
) {
  if (!cg.showLogoBadge) return;
  const logoSrc = cg.logoUrl || fallbackChannelLogoUrl || '';
  const img = logoSrc && getImage ? getImage(logoSrc) : null;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = '#f8fafc';
  drawRoundedRectPath(ctx, x, y, w, h, Math.max(4, h * 0.08));
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = Math.max(1.5, h * 0.025);
  ctx.stroke();
  ctx.restore();

  if (img && img.complete && img.naturalWidth > 0) {
    const pad = Math.max(4, h * 0.09);
    const maxW = w - pad * 2;
    const maxH = h - pad * 2;
    const ar = img.naturalWidth / img.naturalHeight;
    let dw = maxW;
    let dh = dw / ar;
    if (dh > maxH) {
      dh = maxH;
      dw = dh * ar;
    }
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    ctx.save();
    ctx.fillStyle = '#b91c1c';
    ctx.font = `900 ${Math.max(11, Math.round(h * 0.34))}px "Montserrat", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LIVE', x + w / 2, y + h * 0.36, w - 12);
    ctx.fillStyle = '#0f172a';
    ctx.font = `800 ${Math.max(9, Math.round(h * 0.25))}px "Montserrat", Arial, sans-serif`;
    ctx.fillText('NEWS', x + w / 2, y + h * 0.72, w - 12);
    ctx.restore();
  }
}

function drawHeaderBanner(
  ctx: CanvasRenderingContext2D,
  cg: NewsCardCGStyle,
  cx: number,
  y: number,
  w: number,
  h: number,
  scale: number
) {
  if (!cg.showHeader) return;
  const x = cx - w / 2;
  const leftText = (cg.headerLeftText || 'BREAKING').trim();
  const rightText = (cg.headerRightText || 'NEWS').trim();

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 16 * scale;
  ctx.shadowOffsetY = 4 * scale;
  ctx.fillStyle = cg.headerRightBg || '#facc15';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = Math.max(2, 4 * scale);
  ctx.strokeRect(x, y, w, h);
  ctx.restore();

  const fontStack = quoteCanvasFontStack(cg.fontFamily);
  let fontSize = Math.max(16, Math.round(h * 0.58));
  const innerPadX = Math.max(14, Math.round(22 * scale));
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  if (rightText) {
    // Measure both sides so BREAKING and NEWS ALWAYS fit comfortably inside their boxes with zero clipping
    ctx.font = `900 ${fontSize}px ${fontStack}`;
    const rawLeftW = Math.max(40, ctx.measureText(leftText).width);
    ctx.font = `italic 900 ${fontSize}px ${fontStack}`;
    const rawRightW = Math.max(40, ctx.measureText(rightText).width);

    const totalTextW = rawLeftW + rawRightW + innerPadX * 4;
    if (totalTextW > w - 8) {
      fontSize = Math.max(12, Math.floor(fontSize * ((w - 8) / totalTextW)));
    }
    ctx.font = `900 ${fontSize}px ${fontStack}`;
    const finalLeftNeed = ctx.measureText(leftText).width + innerPadX * 2;
    ctx.font = `italic 900 ${fontSize}px ${fontStack}`;
    const finalRightNeed = ctx.measureText(rightText).width + innerPadX * 2;

    const leftRatio = Math.max(0.38, Math.min(0.72, finalLeftNeed / Math.max(1, finalLeftNeed + finalRightNeed)));
    const splitX = x + Math.round(w * leftRatio);
    const leftBoxW = Math.max(20, splitX - x - 2);
    const rightBoxW = Math.max(20, x + w - splitX - 2);

    ctx.fillStyle = cg.headerLeftBg || '#ef4444';
    ctx.fillRect(x + 2, y + 2, leftBoxW, h - 4);
    ctx.fillStyle = cg.headerRightBg || '#facc15';
    ctx.fillRect(splitX, y + 2, rightBoxW, h - 4);

    ctx.font = `900 ${fontSize}px ${fontStack}`;
    ctx.fillStyle = cg.headerLeftColor || '#ffffff';
    ctx.fillText(leftText, x + 2 + leftBoxW / 2, y + h / 2 + 1, leftBoxW - innerPadX);

    ctx.font = `italic 900 ${fontSize}px ${fontStack}`;
    ctx.fillStyle = cg.headerRightColor || '#09090b';
    ctx.fillText(rightText, splitX + rightBoxW / 2, y + h / 2 + 1, rightBoxW - innerPadX);
  } else {
    ctx.fillStyle = cg.headerLeftBg || '#b91c1c';
    ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
    ctx.font = `900 ${fontSize}px ${fontStack}`;
    const measured = ctx.measureText(leftText).width;
    if (measured > w - innerPadX * 2) {
      fontSize = Math.max(12, Math.floor(fontSize * ((w - innerPadX * 2) / Math.max(1, measured))));
      ctx.font = `900 ${fontSize}px ${fontStack}`;
    }
    ctx.fillStyle = cg.headerLeftColor || '#ffffff';
    ctx.fillText(leftText, x + w / 2, y + h / 2 + 1, w - innerPadX * 2);
  }
  ctx.restore();
}

function drawFittedMedia(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  x: number,
  y: number,
  w: number,
  h: number,
  fitMode: 'fill' | 'cover' | 'contain' = 'fill'
) {
  if (fitMode === 'fill' || srcW <= 0 || srcH <= 0) {
    // Stretch / Fill 100% of the media box edge-to-edge (no black bars, no cropped edges)
    ctx.drawImage(source, x, y, w, h);
    return;
  }
  const ar = srcW / srcH;
  const boxAr = w / h;
  let dw = w;
  let dh = h;
  let dx = x;
  let dy = y;
  if (fitMode === 'contain') {
    if (ar > boxAr) {
      dw = w;
      dh = w / ar;
      dy = y + (h - dh) / 2;
    } else {
      dh = h;
      dw = h * ar;
      dx = x + (w - dw) / 2;
    }
  } else {
    // 'cover'
    if (ar > boxAr) {
      dh = h;
      dw = h * ar;
      dx = x - (dw - w) / 2;
    } else {
      dw = w;
      dh = w / ar;
      dy = y - (dh - h) / 2;
    }
  }
  ctx.drawImage(source, dx, dy, dw, dh);
}

function drawCoverSource(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  x: number,
  y: number,
  w: number,
  h: number
) {
  drawFittedMedia(ctx, source, srcW, srcH, x, y, w, h, 'cover');
}

function drawVideoOrMediaIntoRect(
  ctx: CanvasRenderingContext2D,
  card: NewsCardItem,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  videoEl?: HTMLVideoElement | null,
  imageEl?: HTMLImageElement | null,
  fallbackCanvas?: HTMLCanvasElement | null
) {
  ctx.save();
  if (radius > 0) {
    drawRoundedRectPath(ctx, x, y, w, h, radius);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }
  ctx.fillStyle = '#090d16';
  ctx.fillRect(x, y, w, h);

  const fitMode = card.cg?.mediaFitMode || 'fill';
  const resolved = resolveActiveNewsCardMedia(card);
  let drew = false;

  if (resolved.kind === 'youtube') {
    // Cut a crisp transparent viewport window so the live YouTubeBroadcastLayer iframe shines cleanly inside the News Card frame
    ctx.clearRect(x, y, w, h);
    ctx.restore();
    return;
  }

  if (
    (resolved.kind === 'video' || resolved.kind === 'hls' || resolved.kind === 'camera') &&
    videoEl &&
    videoEl.videoWidth > 0 &&
    videoEl.videoHeight > 0
  ) {
    drawFittedMedia(ctx, videoEl, videoEl.videoWidth, videoEl.videoHeight, x, y, w, h, fitMode);
    drew = true;
  } else if (
    resolved.kind === 'camera' &&
    fallbackCanvas &&
    fallbackCanvas.width > 0 &&
    fallbackCanvas.height > 0
  ) {
    drawFittedMedia(ctx, fallbackCanvas, fallbackCanvas.width, fallbackCanvas.height, x, y, w, h, fitMode);
    drew = true;
  } else if (imageEl && imageEl.complete && imageEl.naturalWidth > 0) {
    drawFittedMedia(ctx, imageEl, imageEl.naturalWidth, imageEl.naturalHeight, x, y, w, h, fitMode);
    drew = true;
  } else if (videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
    // Fallback: if a decoded video frame is ready, always draw it instead of blank box
    drawFittedMedia(ctx, videoEl, videoEl.videoWidth, videoEl.videoHeight, x, y, w, h, fitMode);
    drew = true;
  }

  if (!drew) {
    if (resolved.kind === 'camera') {
      // Crisp mini SMPTE Color Bars + NO SIGNAL inside camera box when no capture hardware attached
      const bars = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
      const bw = w / bars.length;
      bars.forEach((col, i) => {
        ctx.fillStyle = col;
        ctx.fillRect(x + Math.floor(i * bw), y, Math.ceil(bw) + 1, h);
      });
      const plateW = Math.min(w * 0.82, Math.max(180, w * 0.68));
      const plateH = Math.min(h * 0.42, Math.max(66, h * 0.34));
      const px = x + (w - plateW) / 2;
      const py = y + (h - plateH) / 2;
      ctx.fillStyle = 'rgba(7, 10, 18, 0.9)';
      ctx.fillRect(px, py, plateW, plateH);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = Math.max(2, w * 0.004);
      ctx.strokeRect(px, py, plateW, plateH);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.max(14, Math.round(plateH * 0.36))}px "Montserrat", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('NO SIGNAL', x + w / 2, py + plateH * 0.4, plateW - 16);
      ctx.fillStyle = '#facc15';
      ctx.font = `800 ${Math.max(10, Math.round(plateH * 0.18))}px "Montserrat", Arial, sans-serif`;
      ctx.fillText('CAMERA / HDMI NOT CONNECTED', x + w / 2, py + plateH * 0.74, plateW - 16);
    } else {
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#0f172a');
      g.addColorStop(1, '#1e293b');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      const s = w / 960;
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.font = `700 ${Math.max(13, Math.round(26 * s))}px "Montserrat", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label =
        resolved.kind === 'image'
          ? 'LOADING NEWS PHOTO...'
          : resolved.fileName
            ? `LOADING: ${resolved.fileName}`
            : 'ADD VIDEO / PHOTO OR CAMERA';
      ctx.fillText(label, x + w / 2, y + h / 2, w - 24);
    }
  }
  ctx.restore();
}

function drawDualVisualColumn(
  ctx: CanvasRenderingContext2D,
  card: NewsCardItem,
  x: number,
  y: number,
  w: number,
  h: number,
  videoEl: HTMLVideoElement | null | undefined,
  primaryImg: HTMLImageElement | null | undefined,
  secondaryImg: HTMLImageElement | null | undefined,
  fallbackCanvas: HTMLCanvasElement | null | undefined
) {
  const hasSecond = Boolean(secondaryImg && secondaryImg.complete && secondaryImg.naturalWidth > 0);
  if (!hasSecond) {
    drawVideoOrMediaIntoRect(ctx, card, x, y, w, h, 0, videoEl, primaryImg, fallbackCanvas);
    return;
  }
  const halfH = Math.floor(h / 2) - 2;
  drawVideoOrMediaIntoRect(ctx, card, x, y, w, halfH, 0, videoEl, primaryImg, fallbackCanvas);
  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(x, y + halfH, w, 4);
  ctx.beginPath();
  ctx.rect(x, y + halfH + 4, w, h - halfH - 4);
  ctx.clip();
  drawFittedMedia(
    ctx,
    secondaryImg!,
    secondaryImg!.naturalWidth,
    secondaryImg!.naturalHeight,
    x,
    y + halfH + 4,
    w,
    h - halfH - 4,
    card.cg?.mediaFitMode || 'fill'
  );
  ctx.restore();
}

function drawReporterBadge(
  ctx: CanvasRenderingContext2D,
  cg: NewsCardCGStyle,
  x: number,
  y: number,
  scale: number,
  getImage?: (url: string) => HTMLImageElement | null
) {
  const name = (cg.reporterName || '').trim();
  if (!name) return;
  const photo = cg.reporterPhotoUrl && getImage ? getImage(cg.reporterPhotoUrl) : null;
  const stripH = Math.round(46 * scale);
  const photoSize = photo ? Math.round(92 * scale) : 0;
  const fontStack = quoteCanvasFontStack(cg.fontFamily);
  ctx.save();
  ctx.font = `800 ${Math.max(12, Math.round(24 * scale))}px ${fontStack}`;
  const textW = Math.min(Math.round(440 * scale), ctx.measureText(name).width + 38 * scale);

  const stripX = x + (photo ? photoSize : 0);
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  ctx.fillRect(stripX, y - stripH, textW, stripH);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = Math.max(1, 2 * scale);
  ctx.strokeRect(stripX, y - stripH, textW, stripH);

  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`📞 ${name}`, stripX + 12 * scale, y - stripH / 2 + 1, textW - 20 * scale);

  if (photo && photo.complete && photo.naturalWidth > 0) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y - photoSize, photoSize, photoSize);
    drawCoverSource(ctx, photo, photo.naturalWidth, photo.naturalHeight, x + 2, y - photoSize + 2, photoSize - 4, photoSize - 4);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, 3 * scale);
    ctx.strokeRect(x, y - photoSize, photoSize, photoSize);
  }
  ctx.restore();
}

function drawGold3DBreakingFooter(
  ctx: CanvasRenderingContext2D,
  label: string,
  vx: number,
  vy: number,
  vw: number,
  h: number,
  scale: number,
  timestamp: number
) {
  ctx.save();
  const bg = ctx.createLinearGradient(vx, vy, vx, vy + h);
  bg.addColorStop(0, '#5a0202');
  bg.addColorStop(0.5, '#8f0707');
  bg.addColorStop(1, '#3b0202');
  ctx.fillStyle = bg;
  ctx.fillRect(vx, vy, vw, h);

  // Top gold accent rule
  ctx.fillStyle = '#facc15';
  ctx.fillRect(vx, vy, vw, Math.max(2, 4 * scale));

  // Metallic 3D italic BREAKING NEWS typography
  const fontSize = Math.max(20, Math.round(h * 0.72));
  ctx.font = `italic 900 ${fontSize}px "Montserrat", "Impact", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cx = vx + vw / 2;
  const cy = vy + h * 0.54;

  // Deep shadow extrusion
  ctx.fillStyle = '#1f0202';
  ctx.fillText(label, cx + 4 * scale, cy + 5 * scale, vw - 40);

  // Gold metallic gradient fill
  const tg = ctx.createLinearGradient(cx, vy + h * 0.12, cx, vy + h * 0.92);
  tg.addColorStop(0, '#ffffff');
  tg.addColorStop(0.42, '#fef08a');
  tg.addColorStop(0.75, '#f59e0b');
  tg.addColorStop(1, '#fef9c3');
  ctx.fillStyle = tg;
  ctx.fillText(label, cx, cy, vw - 40);

  // Animated specular glint sweep
  const shine = ((timestamp / 1000 * 0.45) % 1.8) - 0.4;
  const sx = vx + shine * vw;
  const sg = ctx.createLinearGradient(sx - 120 * scale, vy, sx + 120 * scale, vy + h);
  sg.addColorStop(0, 'rgba(255,255,255,0)');
  sg.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  sg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sg;
  ctx.fillText(label, cx, cy, vw - 40);

  ctx.restore();
}

function drawBottomTickerBar(
  ctx: CanvasRenderingContext2D,
  cg: NewsCardCGStyle,
  vx: number,
  vy: number,
  vw: number,
  vh: number,
  timestamp: number,
  dualBarMode = false
) {
  if (!cg.showBottomBar) return;
  const scale = vw / 1920;
  const fontStack = quoteCanvasFontStack(cg.fontFamily);
  const rawSpeed = Number(cg.bottomBarScrollSpeed ?? 4);
  const clampedSpeed = Number.isFinite(rawSpeed) ? Math.max(0.2, Math.min(15, rawSpeed)) : 4;
  const speedPxPerSec = Math.max(8, clampedSpeed * 34) * scale;

  if (dualBarMode) {
    const row1H = Math.round(64 * scale);
    const row2H = Math.round(68 * scale);
    const row2Y = vy + vh - row2H;
    const row1Y = row2Y - row1H;

    // Row 1: Crimson breaking band
    ctx.save();
    ctx.fillStyle = '#a80909';
    ctx.fillRect(vx, row1Y, vw, row1H);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(vx, row1Y, vw, Math.max(2, 3 * scale));
    ctx.beginPath();
    ctx.rect(vx, row1Y, vw, row1H);
    ctx.clip();
    const text1 = (cg.bottomBarText || 'BREAKING NEWS UPDATES').trim();
    ctx.font = `900 ${Math.max(15, Math.round(35 * scale))}px ${fontStack}`;
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const m1 = Math.max(vw * 0.5, ctx.measureText(text1).width + 140 * scale);
    const off1 = ((timestamp / 1000) * speedPxPerSec) % m1;
    for (let x = vx - off1; x < vx + vw + m1; x += m1) {
      ctx.fillText(text1, x, row1Y + row1H / 2 + 1);
    }
    ctx.restore();

    // Row 2: Clock + White scrolling ticker
    ctx.save();
    ctx.fillStyle = cg.bottomBarBg || '#ffffff';
    ctx.fillRect(vx, row2Y, vw, row2H);
    const clockW = cg.showClockInBar ? Math.round(290 * scale) : Math.round(210 * scale);
    ctx.beginPath();
    ctx.rect(vx + clockW, row2Y, vw - clockW, row2H);
    ctx.clip();
    ctx.font = `900 ${Math.max(15, Math.round(36 * scale))}px ${fontStack}`;
    ctx.fillStyle = cg.bottomBarTextColor || '#09090b';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const text2 = (cg.bottomBarText || 'STAY TUNED FOR LIVE UPDATES').trim();
    const m2 = Math.max(vw * 0.5, ctx.measureText(text2).width + 140 * scale);
    const off2 = ((timestamp / 1000) * speedPxPerSec * 0.85) % m2;
    for (let x = vx + clockW - off2; x < vx + vw + m2; x += m2) {
      ctx.fillText(text2, x, row2Y + row2H / 2 + 1);
    }
    ctx.restore();

    ctx.save();
    const cgGrad = ctx.createLinearGradient(vx, row2Y, vx + clockW, row2Y + row2H);
    cgGrad.addColorStop(0, '#09090b');
    cgGrad.addColorStop(1, '#27272a');
    ctx.fillStyle = cgGrad;
    ctx.fillRect(vx, row2Y, clockW, row2H);
    const now = new Date();
    const labelStr = cg.showClockInBar
      ? now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
      : (cg.bottomBarLabel || 'NEWS').toUpperCase();
    ctx.font = `900 ${Math.max(15, Math.round(35 * scale))}px "Montserrat", Arial, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelStr, vx + clockW / 2, row2Y + row2H / 2 + 1, clockW - 18);
    ctx.restore();
    return;
  }

  // Single broadcast ticker bar (respects showBottomBar strictly + optional right-side Live Clock)
  const barH = Math.round(78 * scale);
  const barY = vy + vh - barH;
  const labelW = Math.round(255 * scale);
  const clockW = cg.showClockInBar ? Math.round(220 * scale) : 0;
  const trackStartX = vx + labelW;
  const trackW = Math.max(80, vw - labelW - clockW);

  ctx.save();
  ctx.fillStyle = cg.bottomBarBg || '#f8fafc';
  ctx.fillRect(vx, barY, vw, barH);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(vx, barY, vw, Math.max(2, 3 * scale));

  ctx.beginPath();
  ctx.rect(trackStartX, barY, trackW, barH);
  ctx.clip();
  const scrollText = (cg.bottomBarText || 'BREAKING NEWS UPDATES').trim();
  ctx.font = `900 ${Math.max(15, Math.round(36 * scale))}px ${fontStack}`;
  ctx.fillStyle = cg.bottomBarTextColor || '#09090b';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const metric = Math.max(trackW * 0.65, ctx.measureText(scrollText).width + 160 * scale);
  const offset = ((timestamp / 1000) * speedPxPerSec) % metric;
  for (let x = trackStartX - offset; x < trackStartX + trackW + metric; x += metric) {
    ctx.fillText(scrollText, x, barY + barH / 2 + 1);
  }
  ctx.restore();

  // Slanted badge on left
  ctx.save();
  ctx.fillStyle = cg.bottomBarLabelBg || '#991b1b';
  ctx.beginPath();
  ctx.moveTo(vx, barY);
  ctx.lineTo(vx + labelW - 18 * scale, barY);
  ctx.lineTo(vx + labelW + 10 * scale, barY + barH);
  ctx.lineTo(vx, barY + barH);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = cg.bottomBarLabelColor || '#ffffff';
  ctx.font = `900 ${Math.max(14, Math.round(32 * scale))}px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    (cg.bottomBarLabel || 'NEWS').trim(),
    vx + labelW * 0.47,
    barY + barH / 2 + 1,
    labelW - 24
  );

  // Optional right-side Live Broadcast Clock
  if (clockW > 0) {
    const clockX = vx + vw - clockW;
    const cgGrad = ctx.createLinearGradient(clockX, barY, clockX + clockW, barY + barH);
    cgGrad.addColorStop(0, '#991b1b');
    cgGrad.addColorStop(1, '#580202');
    ctx.fillStyle = cgGrad;
    ctx.fillRect(clockX, barY, clockW, barH);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(clockX, barY, Math.max(2, 4 * scale), barH);
    const now = new Date();
    const timeStr = now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.max(14, Math.round(31 * scale))}px "Montserrat", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(timeStr, clockX + clockW / 2 + 2 * scale, barY + barH / 2 + 1, clockW - 14);
  }
  ctx.restore();
}

function drawLocationAndLiveBadges(
  ctx: CanvasRenderingContext2D,
  cg: NewsCardCGStyle,
  vx: number,
  vy: number,
  vw: number,
  vh: number,
  scale: number,
  timestamp: number,
  bottomClearancePx: number
) {
  const fontStack = quoteCanvasFontStack(cg.fontFamily);
  if (cg.showLocation && (cg.locationText || 'Salem').trim()) {
    const locText = (cg.locationText || 'Salem').trim();
    const bx = vx + Math.round(32 * scale);
    const by = vy + vh - bottomClearancePx - Math.round(64 * scale);
    const bh = Math.round(48 * scale);
    ctx.save();
    ctx.font = `800 ${Math.max(13, Math.round(27 * scale))}px ${fontStack}`;
    const tw = ctx.measureText(locText).width;
    const bw = Math.max(Math.round(170 * scale), tw + Math.round(78 * scale));

    ctx.fillStyle = cg.locationBgColor || '#b91c1c';
    drawRoundedRectPath(ctx, bx, by, bw, bh, 6 * scale);
    ctx.fill();

    // Red pin graphic
    const pinX = bx + Math.round(30 * scale);
    const pinY = by + bh * 0.4;
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(pinX, pinY - 12 * scale, 15 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(pinX - 12 * scale, pinY - 4 * scale);
    ctx.lineTo(pinX + 12 * scale, pinY - 4 * scale);
    ctx.lineTo(pinX, pinY + 18 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(pinX, pinY - 12 * scale, 6 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(locText, bx + Math.round(58 * scale), by + bh / 2 + 1, bw - Math.round(68 * scale));
    ctx.restore();
  }

  if (cg.showLiveBadge) {
    const liveW = Math.round(145 * scale);
    const liveH = Math.round(46 * scale);
    const lx = vx + vw - liveW - Math.round(36 * scale);
    const ly = vy + Math.round(155 * scale);
    const pulse = 0.65 + 0.35 * Math.sin(timestamp / 240);
    ctx.save();
    ctx.fillStyle = '#dc2626';
    drawRoundedRectPath(ctx, lx, ly, liveW, liveH, 23 * scale);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(1.5, 2.5 * scale);
    ctx.stroke();

    ctx.fillStyle = `rgba(255,255,255,${pulse})`;
    ctx.beginPath();
    ctx.arc(lx + 26 * scale, ly + liveH / 2, 9 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.max(13, Math.round(25 * scale))}px "Montserrat", Arial, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText((cg.liveBadgeText || 'LIVE').trim(), lx + 46 * scale, ly + liveH / 2 + 1);
    ctx.restore();
  }
}

export interface RenderNewsCardOptions {
  videoElement?: HTMLVideoElement | null;
  imageElement?: HTMLImageElement | null;
  secondaryImageElement?: HTMLImageElement | null;
  fallbackCanvas?: HTMLCanvasElement | null;
  getImage?: (url: string) => HTMLImageElement | null;
  fallbackChannelLogoUrl?: string;
  cardStartedAt?: number;
  lowResourceMode?: boolean;
}

export function renderNewsCardFrame(
  ctx: CanvasRenderingContext2D,
  card: NewsCardItem,
  vx: number,
  vy: number,
  vw: number,
  vh: number,
  timestamp: number,
  options: RenderNewsCardOptions = {}
) {
  const cg = card.cg;
  const scale = vw / 1920;
  const tpl = normalizeTemplateId(card.template);
  const nowMs = Date.now();
  const slide = resolveActiveTextSlide(card, nowMs, options.cardStartedAt || 0);
  const headlineStr = slide.headline || card.headlineText || '';
  const subHeadlineStr = slide.subHeadline || card.subHeadlineText || cg.headerLeftText || '';

  const resolvedMedia = resolveActiveNewsCardMedia(card);
  const primaryImg =
    options.imageElement ||
    (resolvedMedia.kind === 'image' && resolvedMedia.url && options.getImage
      ? options.getImage(resolvedMedia.url)
      : null);
  const secondaryImg =
    options.secondaryImageElement ||
    (resolvedMedia.secondaryUrl && options.getImage
      ? options.getImage(resolvedMedia.secondaryUrl)
      : null);

  ctx.save();
  ctx.beginPath();
  ctx.rect(vx, vy, vw, vh);
  ctx.clip();

  // =========================================================================
  // TEMPLATE 1: FULL BREAKING NEWS FLASH (Metallic Crimson & Riveted Steel Plate)
  // =========================================================================
  if (tpl === 'full_breaking') {
    drawAnimatedBroadcastBackground(ctx, cg, vx, vy, vw, vh, timestamp, Boolean(options.lowResourceMode));

    // Metallic Brushed Steel & Vivid Crimson Top Header Banner
    if (cg.showHeader) {
      const hW = Math.round(1080 * scale);
      const hH = Math.round(118 * scale);
      const hX = vx + Math.round((vw - hW) / 2) - Math.round(40 * scale);
      const hY = vy + Math.round(40 * scale);
      const leftText = (cg.headerLeftText || 'BREAKING').trim();
      const rightText = (cg.headerRightText || 'NEWS').trim();
      const fontStack = quoteCanvasFontStack(cg.fontFamily);

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 24 * scale;
      ctx.shadowOffsetY = 6 * scale;

      // Left glossy crimson beveled block
      const splitX = rightText ? hX + Math.round(hW * 0.58) : hX + hW;
      const lg = ctx.createLinearGradient(hX, hY, hX, hY + hH);
      lg.addColorStop(0, '#ef4444');
      lg.addColorStop(0.5, cg.headerLeftBg || '#b91c1c');
      lg.addColorStop(1, '#68040c');
      ctx.fillStyle = lg;
      ctx.fillRect(hX, hY, splitX - hX, hH);

      // Right brushed metallic silver/white block
      if (rightText) {
        const rg = ctx.createLinearGradient(splitX, hY, splitX, hY + hH);
        rg.addColorStop(0, '#ffffff');
        rg.addColorStop(0.5, cg.headerRightBg || '#e2e8f0');
        rg.addColorStop(1, '#94a3b8');
        ctx.fillStyle = rg;
        ctx.fillRect(splitX, hY, hX + hW - splitX, hH);
      }

      // Metallic rim frame
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = Math.max(2, 4 * scale);
      ctx.strokeRect(hX, hY, hW, hH);

      let hf = Math.max(18, Math.round(hH * 0.6));
      ctx.font = `900 ${hf}px ${fontStack}`;
      const lw = splitX - hX - Math.round(28 * scale);
      const lMeasured = ctx.measureText(leftText).width;
      if (lMeasured > lw) {
        hf = Math.max(14, Math.floor(hf * (lw / Math.max(1, lMeasured))));
      }
      ctx.font = `900 ${hf}px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = cg.headerLeftColor || '#ffffff';
      ctx.fillText(leftText, hX + (splitX - hX) / 2, hY + hH / 2 + 2, lw);

      if (rightText) {
        const rw = hX + hW - splitX - Math.round(28 * scale);
        ctx.font = `900 ${hf}px ${fontStack}`;
        ctx.fillStyle = cg.headerRightColor || '#09090b';
        ctx.fillText(rightText, splitX + (hX + hW - splitX) / 2, hY + hH / 2 + 2, rw);
      }
      ctx.restore();
    }

    drawTopLogoCard(
      ctx,
      cg,
      vx + vw - Math.round(315 * scale),
      vy + Math.round(38 * scale),
      Math.round(265 * scale),
      Math.round(118 * scale),
      options.getImage,
      options.fallbackChannelLogoUrl
    );

    const tickerH = cg.showBottomBar ? Math.round(78 * scale) : 0;
    const cardW = Math.round(vw * 0.84);
    const cardX = vx + Math.round((vw - cardW) / 2);
    const cardY = vy + Math.round(188 * scale);
    const cardH = Math.max(200, vy + vh - tickerH - cardY - Math.round(44 * scale));
    const rad = Math.round((cg.cardRadius || 12) * scale);

    ctx.save();
    if (cg.cardShadow !== false) {
      ctx.shadowColor = 'rgba(0,0,0,0.68)';
      ctx.shadowBlur = 36 * scale;
      ctx.shadowOffsetY = 14 * scale;
    }
    // Deep glossy metallic crimson plate
    drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, rad);
    const plateGrad = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
    plateGrad.addColorStop(0, '#b91c1c');
    plateGrad.addColorStop(0.45, cg.cardBgColor || '#8c0712');
    plateGrad.addColorStop(1, '#4a0309');
    ctx.fillStyle = plateGrad;
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Upper studio specular highlight band
    ctx.save();
    drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, rad);
    ctx.clip();
    const gloss = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH * 0.45);
    gloss.addColorStop(0, 'rgba(255,255,255,0.22)');
    gloss.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gloss;
    ctx.fillRect(cardX, cardY, cardW, cardH * 0.45);
    ctx.restore();

    // Outer luminous crimson/silver bevel border + inner fine gold hairline
    drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, rad);
    ctx.strokeStyle = cg.cardBorderColor || '#fb7185';
    ctx.lineWidth = Math.max(3, 6 * scale);
    ctx.stroke();

    const inset = Math.round(14 * scale);
    drawRoundedRectPath(ctx, cardX + inset, cardY + inset, cardW - inset * 2, cardH - inset * 2, Math.max(4, rad - inset / 2));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = Math.max(1, 2 * scale);
    ctx.stroke();

    // Four broadcast corner metallic rivets
    const rivetOff = Math.round(28 * scale);
    const rivetR = Math.max(3, 7 * scale);
    const rivets: Array<[number, number]> = [
      [cardX + rivetOff, cardY + rivetOff],
      [cardX + cardW - rivetOff, cardY + rivetOff],
      [cardX + rivetOff, cardY + cardH - rivetOff],
      [cardX + cardW - rivetOff, cardY + cardH - rivetOff],
    ];
    for (const [rx, ry] of rivets) {
      const rg = ctx.createRadialGradient(rx - rivetR * 0.3, ry - rivetR * 0.3, 1, rx, ry, rivetR);
      rg.addColorStop(0, '#ffffff');
      rg.addColorStop(0.6, '#cbd5e1');
      rg.addColorStop(1, '#334155');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(rx, ry, rivetR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    drawAnimatedMultilineText(
      ctx,
      headlineStr,
      cardX + Math.round(28 * scale),
      cardY + Math.round(22 * scale),
      cardW - Math.round(56 * scale),
      cardH - Math.round(44 * scale),
      cg,
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: cg.cardTextColor || '#ffffff', strokeColor: 'rgba(0,0,0,0.45)' }
    );
    drawBottomTickerBar(ctx, cg, vx, vy, vw, vh, timestamp, false);
    ctx.restore();
    return;
  }

  // =========================================================================
  // TEMPLATE 2: HALF BREAKING + VIDEO / CAMERA (Crimson & Gold Speed-Chevron Split)
  // =========================================================================
  if (tpl === 'half_breaking') {
    drawAnimatedBroadcastBackground(ctx, cg, vx, vy, vw, vh, timestamp, Boolean(options.lowResourceMode));

    // Bold Golden-Yellow & Crimson Speed-Chevron Header Bar (>>>)
    if (cg.showHeader) {
      const barX = vx + Math.round(48 * scale);
      const barY = vy + Math.round(38 * scale);
      const barW = vw - Math.round(380 * scale);
      const barH = Math.round(112 * scale);
      const leftText = (cg.headerLeftText || 'BREAKING').trim();
      const rightText = (cg.headerRightText || 'FLASH').trim();
      const fontStack = quoteCanvasFontStack(cg.fontFamily);

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 20 * scale;
      ctx.shadowOffsetY = 6 * scale;

      // Dark obsidian rail base
      ctx.fillStyle = '#09090b';
      ctx.fillRect(barX, barY, barW, barH);

      // Left vivid gold angled badge
      const leftW = Math.round(barW * 0.48);
      const slant = Math.round(34 * scale);
      const goldG = ctx.createLinearGradient(barX, barY, barX, barY + barH);
      goldG.addColorStop(0, '#fef08a');
      goldG.addColorStop(0.5, cg.headerLeftBg || '#facc15');
      goldG.addColorStop(1, '#ca8a04');
      ctx.fillStyle = goldG;
      ctx.beginPath();
      ctx.moveTo(barX, barY);
      ctx.lineTo(barX + leftW, barY);
      ctx.lineTo(barX + leftW - slant, barY + barH);
      ctx.lineTo(barX, barY + barH);
      ctx.closePath();
      ctx.fill();

      // Animated triple speed chevrons (>>>) between left & right
      const chevPulse = ((timestamp / 1000) * 1.4) % 1;
      for (let c = 0; c < 3; c++) {
        const cx = barX + leftW + Math.round((c * 28 + chevPulse * 14) * scale);
        ctx.fillStyle = c === 2 ? '#ef4444' : c === 1 ? '#f97316' : '#fef08a';
        ctx.beginPath();
        ctx.moveTo(cx, barY + Math.round(12 * scale));
        ctx.lineTo(cx + Math.round(22 * scale), barY + Math.round(12 * scale));
        ctx.lineTo(cx + Math.round(42 * scale), barY + barH / 2);
        ctx.lineTo(cx + Math.round(22 * scale), barY + barH - Math.round(12 * scale));
        ctx.lineTo(cx, barY + barH - Math.round(12 * scale));
        ctx.lineTo(cx + Math.round(20 * scale), barY + barH / 2);
        ctx.closePath();
        ctx.fill();
      }

      // Right crimson flash ribbon
      if (rightText) {
        const rx = barX + leftW + Math.round(122 * scale);
        const rw = Math.max(80, barX + barW - rx);
        const redG = ctx.createLinearGradient(rx, barY, rx + rw, barY + barH);
        redG.addColorStop(0, cg.headerRightBg || '#dc2626');
        redG.addColorStop(1, '#7f1d1d');
        ctx.fillStyle = redG;
        ctx.beginPath();
        ctx.moveTo(rx + Math.round(18 * scale), barY);
        ctx.lineTo(rx + rw, barY);
        ctx.lineTo(rx + rw, barY + barH);
        ctx.lineTo(rx, barY + barH);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = cg.headerRightColor || '#ffffff';
        ctx.font = `900 ${Math.max(18, Math.round(barH * 0.52))}px ${fontStack}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(rightText, rx + rw * 0.52, barY + barH / 2 + 2, rw - Math.round(36 * scale));
      }

      ctx.fillStyle = cg.headerLeftColor || '#09090b';
      ctx.font = `900 ${Math.max(18, Math.round(barH * 0.56))}px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(leftText, barX + (leftW - slant * 0.5) / 2, barY + barH / 2 + 2, leftW - Math.round(42 * scale));

      // Sleek bright accent bottom beam
      ctx.fillStyle = '#facc15';
      ctx.fillRect(barX, barY + barH - Math.max(2, 4 * scale), barW, Math.max(2, 4 * scale));
      ctx.restore();
    }

    drawTopLogoCard(
      ctx,
      cg,
      vx + vw - Math.round(308 * scale),
      vy + Math.round(36 * scale),
      Math.round(260 * scale),
      Math.round(114 * scale),
      options.getImage,
      options.fallbackChannelLogoUrl
    );

    const marginX = Math.round(48 * scale);
    const gap = Math.round(30 * scale);
    const topY = vy + Math.round(182 * scale);
    const bottomPad = cg.showBottomBar ? Math.round(104 * scale) : Math.round(42 * scale);
    const contentH = Math.max(200, vy + vh - bottomPad - topY);
    const ratio = Math.max(35, Math.min(62, cg.videoSplitRatio || 46)) / 100;
    const totalInnerW = vw - marginX * 2 - gap;
    const leftW = Math.round(totalInnerW * ratio);
    const rightW = totalInnerW - leftW;
    const leftX = vx + marginX;
    const rightX = leftX + leftW + gap;
    const radius = Math.round((cg.cardRadius || 14) * scale);

    // Left Sleek Obsidian/Navy Breaking Panel with Gold & Crimson Trim
    ctx.save();
    if (cg.cardShadow !== false) {
      ctx.shadowColor = 'rgba(0,0,0,0.58)';
      ctx.shadowBlur = 32 * scale;
      ctx.shadowOffsetY = 12 * scale;
    }
    drawRoundedRectPath(ctx, leftX, topY, leftW, contentH, radius);
    const leftGrad = ctx.createLinearGradient(leftX, topY, leftX, topY + contentH);
    leftGrad.addColorStop(0, '#16203a');
    leftGrad.addColorStop(0.55, cg.cardBgColor || '#0c1324');
    leftGrad.addColorStop(1, '#070b14');
    ctx.fillStyle = leftGrad;
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Top crimson accent bar inside left card
    ctx.save();
    drawRoundedRectPath(ctx, leftX, topY, leftW, contentH, radius);
    ctx.clip();
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(leftX, topY, leftW, Math.round(14 * scale));
    ctx.fillStyle = '#facc15';
    ctx.fillRect(leftX, topY + Math.round(14 * scale), leftW, Math.max(2, 4 * scale));
    ctx.restore();

    drawRoundedRectPath(ctx, leftX, topY, leftW, contentH, radius);
    ctx.strokeStyle = cg.cardBorderColor || '#f59e0b';
    ctx.lineWidth = Math.max(2, 4 * scale);
    ctx.stroke();
    ctx.restore();

    drawAnimatedMultilineText(
      ctx,
      headlineStr,
      leftX + Math.round(16 * scale),
      topY + Math.round(24 * scale),
      leftW - Math.round(32 * scale),
      contentH - Math.round(38 * scale),
      cg,
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: cg.cardTextColor || '#ffffff' }
    );

    drawVideoOrMediaIntoRect(
      ctx,
      card,
      rightX,
      topY,
      rightW,
      contentH,
      radius,
      options.videoElement,
      primaryImg,
      options.fallbackCanvas
    );

    ctx.save();
    drawRoundedRectPath(ctx, rightX, topY, rightW, contentH, radius);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(2, 4 * scale);
    ctx.stroke();
    ctx.restore();

    drawBottomTickerBar(ctx, cg, vx, vy, vw, vh, timestamp, false);
    ctx.restore();
    return;
  }

  // =========================================================================
  // TEMPLATE 3: NEWS HEADLINES + DUAL BARS (Salem Pin + LIVE Bug)
  // =========================================================================
  if (tpl === 'news_headline') {
    drawVideoOrMediaIntoRect(ctx, card, vx, vy, vw, vh, 0, options.videoElement, primaryImg, options.fallbackCanvas);

    const bandY = vy + Math.round(32 * scale);
    const bandH = Math.round(92 * scale);
    const bandX = vx + Math.round(28 * scale);
    const bandW = vw - Math.round(56 * scale);

    if (cg.showHeader) {
      ctx.save();
      ctx.fillStyle = cg.headerRightBg || '#facc15';
      ctx.fillRect(bandX, bandY, bandW, bandH);

      const innerW = Math.round(bandW * 0.44);
      const innerX = vx + Math.round((vw - innerW) / 2);
      const ig = ctx.createLinearGradient(innerX, bandY, innerX + innerW, bandY + bandH);
      ig.addColorStop(0, '#7f0606');
      ig.addColorStop(0.5, cg.headerLeftBg || '#b91c1c');
      ig.addColorStop(1, '#7f0606');
      ctx.fillStyle = ig;
      ctx.fillRect(innerX, bandY + 4 * scale, innerW, bandH - 8 * scale);

      const fontStack = quoteCanvasFontStack(cg.fontFamily);
      ctx.font = `900 ${Math.max(18, Math.round(bandH * 0.56))}px ${fontStack}`;
      ctx.fillStyle = cg.headerLeftColor || '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `»  ${(cg.headerLeftText || 'HEADLINES').trim()}  «`,
        innerX + innerW / 2,
        bandY + bandH / 2 + 1,
        innerW - 24
      );
      ctx.restore();
    }

    drawTopLogoCard(
      ctx,
      cg,
      bandX + bandW - Math.round(280 * scale),
      bandY - Math.round(6 * scale),
      Math.round(274 * scale),
      bandH + Math.round(12 * scale),
      options.getImage,
      options.fallbackChannelLogoUrl
    );

    drawLocationAndLiveBadges(
      ctx,
      cg,
      vx,
      vy,
      vw,
      vh,
      scale,
      timestamp,
      cg.showBottomBar ? Math.round(136 * scale) : Math.round(32 * scale)
    );
    drawBottomTickerBar(ctx, cg, vx, vy, vw, vh, timestamp, true);
    ctx.restore();
    return;
  }

  // =========================================================================
  // TEMPLATE 4: POLIMER WHITE + JUST NOW (Attached Image 1)
  // =========================================================================
  if (tpl === 'polimer_white') {
    drawAnimatedBroadcastBackground(ctx, cg, vx, vy, vw, vh, timestamp, Boolean(options.lowResourceMode));

    // Top deep crimson full-width 2-line headline bar
    const topH = Math.round(vh * 0.19);
    ctx.save();
    const hg = ctx.createLinearGradient(vx, vy, vx, vy + topH);
    hg.addColorStop(0, '#680202');
    hg.addColorStop(0.5, '#a80909');
    hg.addColorStop(1, '#580202');
    ctx.fillStyle = hg;
    ctx.fillRect(vx, vy, vw, topH);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(vx, vy + topH - Math.max(2, 4 * scale), vw, Math.max(2, 4 * scale));
    ctx.restore();

    drawAnimatedMultilineText(
      ctx,
      subHeadlineStr || cg.headerLeftText || 'சேலம் முக்கிய செய்தி',
      vx + Math.round(30 * scale),
      vy + Math.round(6 * scale),
      vw - Math.round(60 * scale),
      topH - Math.round(14 * scale),
      { ...cg, textEffect: 'slide_left' },
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: '#ffffff', fontSizeOverride: 54, alignOverride: 'center' }
    );

    const tickerH = cg.showBottomBar ? Math.round(78 * scale) : 0;
    const bodyY = vy + topH;
    const footerStripH = Math.round(vh * 0.11);
    const bodyH = Math.max(200, vh - topH - tickerH);
    const splitW = Math.round(vw * (Math.max(40, Math.min(58, cg.videoSplitRatio || 50)) / 100));
    const rightX = vx + splitW;
    const rightW = vw - splitW;

    // Left Half: Dual stacked or full News Visual + Reporter Photo & Strip
    drawDualVisualColumn(
      ctx,
      card,
      vx,
      bodyY,
      splitW,
      bodyH,
      options.videoElement,
      primaryImg,
      secondaryImg,
      options.fallbackCanvas
    );
    drawReporterBadge(
      ctx,
      cg,
      vx + Math.round(28 * scale),
      vy + vh - tickerH - Math.round(18 * scale),
      scale,
      options.getImage
    );

    // Right Half: Glossy white card with diagonal studio sheen + maroon bold breaking text
    const whiteH = bodyH - footerStripH;
    ctx.save();
    const wg = ctx.createLinearGradient(rightX, bodyY, rightX + rightW, bodyY + whiteH);
    wg.addColorStop(0, '#ffffff');
    wg.addColorStop(0.55, '#f1f5f9');
    wg.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = cg.cardBgColor || '#ffffff';
    ctx.fillRect(rightX, bodyY, rightW, whiteH);
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = wg;
    ctx.fillRect(rightX, bodyY, rightW, whiteH);
    ctx.restore();

    drawAnimatedMultilineText(
      ctx,
      headlineStr,
      rightX + Math.round(20 * scale),
      bodyY + Math.round(16 * scale),
      rightW - Math.round(40 * scale),
      whiteH - Math.round(32 * scale),
      cg,
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: cg.cardTextColor || '#5c0606' }
    );

    // Bottom-right JUST NOW crimson bar + date/time + channel logo
    const jnY = bodyY + whiteH;
    ctx.save();
    const jg = ctx.createLinearGradient(rightX, jnY, rightX + rightW, jnY + footerStripH);
    jg.addColorStop(0, '#8b0000');
    jg.addColorStop(0.6, '#c40f0f');
    jg.addColorStop(1, '#700404');
    ctx.fillStyle = jg;
    ctx.fillRect(rightX, jnY, rightW, footerStripH);

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.max(18, Math.round(footerStripH * 0.54))}px "Montserrat", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      (cg.justNowLabel || 'JUST NOW').toUpperCase(),
      rightX + rightW * 0.44,
      jnY + footerStripH * 0.44,
      rightW * 0.56
    );

    // Date / Time strip
    const now = new Date();
    const dtStr = `${now.toLocaleDateString('en-GB')}  ${now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(rightX, jnY + footerStripH - Math.round(28 * scale), Math.round(300 * scale), Math.round(28 * scale));
    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 ${Math.max(10, Math.round(17 * scale))}px monospace`;
    ctx.textAlign = 'left';
    ctx.fillText(dtStr, rightX + Math.round(12 * scale), jnY + footerStripH - Math.round(13 * scale));
    ctx.restore();

    drawTopLogoCard(
      ctx,
      cg,
      vx + vw - Math.round(260 * scale),
      jnY - Math.round(8 * scale),
      Math.round(240 * scale),
      footerStripH + Math.round(4 * scale),
      options.getImage,
      options.fallbackChannelLogoUrl
    );
    drawBottomTickerBar(ctx, cg, vx, vy, vw, vh, timestamp, false);
    ctx.restore();
    return;
  }

  // =========================================================================
  // TEMPLATE 5: CRIMSON FLASH + REPORTER
  // =========================================================================
  if (tpl === 'polimer_red') {
    drawAnimatedBroadcastBackground(ctx, cg, vx, vy, vw, vh, timestamp, Boolean(options.lowResourceMode));

    // Top White Bar: BREAKING NEWS in bold crimson
    const bar1H = Math.round(vh * 0.095);
    const bar2H = Math.round(vh * 0.105);
    const tickerH = cg.showBottomBar ? Math.round(78 * scale) : 0;
    ctx.save();
    const wbg = ctx.createLinearGradient(vx, vy, vx, vy + bar1H);
    wbg.addColorStop(0, '#f8fafc');
    wbg.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = wbg;
    ctx.fillRect(vx, vy, vw, bar1H);
    ctx.fillStyle = '#b91c1c';
    ctx.font = `900 ${Math.max(20, Math.round(bar1H * 0.72))}px "Montserrat", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((cg.headerLeftText || 'BREAKING NEWS').toUpperCase(), vx + vw / 2, vy + bar1H / 2 + 1);

    // Sub-header crimson bar with white sub-headline
    const b2Y = vy + bar1H;
    ctx.fillStyle = '#8b0000';
    ctx.fillRect(vx, b2Y, vw, bar2H);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(vx, b2Y + bar2H - Math.max(2, 3 * scale), vw, Math.max(2, 3 * scale));
    ctx.restore();

    drawAnimatedMultilineText(
      ctx,
      subHeadlineStr || cg.headerRightText || 'சேலம் முக்கிய செய்திகள் உடனுக்குடன்',
      vx + Math.round(28 * scale),
      b2Y + Math.round(4 * scale),
      vw - Math.round(56 * scale),
      bar2H - Math.round(8 * scale),
      { ...cg, textEffect: 'slide_right' },
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: '#ffffff', fontSizeOverride: 44, alignOverride: 'center', ignoreVerticalPadding: true }
    );

    const bodyY = b2Y + bar2H;
    const bodyH = Math.max(200, vh - bar1H - bar2H - tickerH);
    const splitW = Math.round(vw * (Math.max(40, Math.min(58, cg.videoSplitRatio || 50)) / 100));
    const rightX = vx + splitW;
    const rightW = vw - splitW;

    // Left Dual Visual + Reporter strip
    drawDualVisualColumn(
      ctx,
      card,
      vx,
      bodyY,
      splitW,
      bodyH,
      options.videoElement,
      primaryImg,
      secondaryImg,
      options.fallbackCanvas
    );
    drawReporterBadge(
      ctx,
      cg,
      vx + Math.round(22 * scale),
      vy + vh - tickerH - Math.round(16 * scale),
      scale,
      options.getImage
    );

    // Right Glowing Crimson Frame + White Bold Text
    const pad = Math.round(22 * scale);
    const boxX = rightX + pad;
    const boxY = bodyY + pad;
    const boxW = rightW - pad * 2;
    const boxH = Math.max(120, bodyH - pad * 2 - Math.round(28 * scale));

    ctx.save();
    const rg = ctx.createRadialGradient(
      boxX + boxW * 0.5,
      boxY + boxH * 0.5,
      boxW * 0.1,
      boxX + boxW * 0.5,
      boxY + boxH * 0.5,
      boxW * 0.75
    );
    rg.addColorStop(0, '#991b1b');
    rg.addColorStop(1, '#450404');
    ctx.fillStyle = cg.cardBgColor || '#7f0606';
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = rg;
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.globalAlpha = 1;
    ctx.shadowColor = '#f97316';
    ctx.shadowBlur = 18 * scale;
    ctx.strokeStyle = cg.cardBorderColor || '#f97316';
    ctx.lineWidth = Math.max(2, 4 * scale);
    ctx.strokeRect(boxX, boxY, boxW, boxH);
    ctx.restore();

    drawAnimatedMultilineText(
      ctx,
      headlineStr,
      boxX + Math.round(16 * scale),
      boxY + Math.round(16 * scale),
      boxW - Math.round(32 * scale),
      boxH - Math.round(32 * scale),
      cg,
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: cg.cardTextColor || '#ffffff' }
    );

    // Date/time + Logo at bottom right (positioned cleanly above ticker)
    const now = new Date();
    const dtStr = `${now.toLocaleDateString('en-GB')} ${now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
    const bottomEdge = vy + vh - tickerH;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(rightX, bottomEdge - Math.round(36 * scale), Math.round(285 * scale), Math.round(32 * scale));
    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 ${Math.max(10, Math.round(18 * scale))}px monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(dtStr, rightX + Math.round(10 * scale), bottomEdge - Math.round(20 * scale));
    ctx.restore();

    drawTopLogoCard(
      ctx,
      cg,
      vx + vw - Math.round(255 * scale),
      bottomEdge - Math.round(98 * scale),
      Math.round(238 * scale),
      Math.round(86 * scale),
      options.getImage,
      options.fallbackChannelLogoUrl
    );
    drawBottomTickerBar(ctx, cg, vx, vy, vw, vh, timestamp, false);
    ctx.restore();
    return;
  }

  // =========================================================================
  // TEMPLATE 6: GOLD SPLIT BREAKING (Redesigned Royal Gold & Sapphire Studio Split)
  // =========================================================================
  if (tpl === 'sun_split') {
    drawAnimatedBroadcastBackground(ctx, cg, vx, vy, vw, vh, timestamp, Boolean(options.lowResourceMode));

    // Subtle luxury golden studio beam overlay
    ctx.save();
    const beamG = ctx.createLinearGradient(vx, vy, vx + vw, vy + vh);
    beamG.addColorStop(0, 'rgba(250, 204, 21, 0.08)');
    beamG.addColorStop(0.5, 'rgba(15, 23, 42, 0.12)');
    beamG.addColorStop(1, 'rgba(245, 158, 11, 0.14)');
    ctx.fillStyle = beamG;
    ctx.fillRect(vx, vy, vw, vh);
    ctx.restore();

    const tickerH = cg.showBottomBar ? Math.round(78 * scale) : 0;
    const footerH = Math.round(vh * (cg.showBottomBar ? 0.12 : 0.145));
    const padX = Math.round(38 * scale);
    const topBarY = vy + Math.round(28 * scale);
    const topBarH = Math.round(92 * scale);
    const logoW = cg.showLogoBadge ? Math.round(236 * scale) : 0;
    const topBarW = vw - padX * 2 - (logoW ? logoW + Math.round(16 * scale) : 0);
    const topBarX = vx + padX;
    const accentW = Math.round(18 * scale);
    const skew = Math.round(22 * scale);

    // Luxury Royal Sapphire & Metallic Gold Top Header Bar
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 18 * scale;
    const topG = ctx.createLinearGradient(topBarX, topBarY, topBarX + topBarW, topBarY + topBarH);
    topG.addColorStop(0, cg.headerLeftBg || '#1e1b4b');
    topG.addColorStop(0.55, '#312e81');
    topG.addColorStop(1, '#1e1b4b');
    ctx.beginPath();
    ctx.moveTo(topBarX, topBarY);
    ctx.lineTo(topBarX + topBarW, topBarY);
    ctx.lineTo(topBarX + topBarW - skew, topBarY + topBarH);
    ctx.lineTo(topBarX, topBarY + topBarH);
    ctx.closePath();
    ctx.fillStyle = topG;
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Gold left pillar & top/bottom metallic rim
    const goldG = ctx.createLinearGradient(topBarX, topBarY, topBarX, topBarY + topBarH);
    goldG.addColorStop(0, '#fef08a');
    goldG.addColorStop(0.5, cg.headerRightBg || '#facc15');
    goldG.addColorStop(1, '#b45309');
    ctx.fillStyle = goldG;
    ctx.fillRect(topBarX, topBarY, accentW, topBarH);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(2, 3.5 * scale);
    ctx.stroke();
    ctx.restore();

    drawAnimatedMultilineText(
      ctx,
      subHeadlineStr || cg.headerLeftText || 'சேலத்தில் முக்கிய நிகழ்வு',
      topBarX + accentW + Math.round(18 * scale),
      topBarY + Math.round(6 * scale),
      topBarW - accentW - skew - Math.round(32 * scale),
      topBarH - Math.round(12 * scale),
      { ...cg, textEffect: 'slide_left' },
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: cg.headerLeftColor || '#fef08a', fontSizeOverride: 44, alignOverride: 'left', ignoreVerticalPadding: true }
    );

    if (cg.showLogoBadge) {
      drawTopLogoCard(
        ctx,
        cg,
        vx + vw - padX - logoW,
        topBarY - Math.round(4 * scale),
        logoW,
        topBarH + Math.round(8 * scale),
        options.getImage,
        options.fallbackChannelLogoUrl
      );
    }

    const contentY = topBarY + topBarH + Math.round(22 * scale);
    const contentH = Math.max(180, vy + vh - tickerH - footerH - contentY - Math.round(18 * scale));
    const innerW = vw - padX * 2;
    const gap = Math.round(20 * scale);
    const leftRatio = Math.max(38, Math.min(55, cg.videoSplitRatio || 46)) / 100;
    const leftW = Math.round((innerW - gap) * leftRatio);
    const rightW = innerW - gap - leftW;
    const leftX = vx + padX;
    const rightX = leftX + leftW + gap;
    const frameR = Math.round(12 * scale);

    // Left Video / Camera / Photo Window with Royal Gold Bevel Frame
    drawVideoOrMediaIntoRect(
      ctx,
      card,
      leftX,
      contentY,
      leftW,
      contentH,
      frameR,
      options.videoElement,
      primaryImg,
      options.fallbackCanvas
    );

    ctx.save();
    drawRoundedRectPath(ctx, leftX, contentY, leftW, contentH, frameR);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(2, 4.5 * scale);
    ctx.stroke();
    ctx.restore();

    // Right Royal Ruby & Double-Gold Framed Breaking Plate
    ctx.save();
    if (cg.cardShadow !== false) {
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 26 * scale;
      ctx.shadowOffsetY = 8 * scale;
    }
    const rg = ctx.createLinearGradient(rightX, contentY, rightX + rightW, contentY + contentH);
    rg.addColorStop(0, cg.cardBgColor || '#7f0606');
    rg.addColorStop(0.5, '#9f1239');
    rg.addColorStop(1, '#4c0519');
    drawRoundedRectPath(ctx, rightX, contentY, rightW, contentH, frameR);
    ctx.fillStyle = rg;
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Double Metallic Gold Outer & Inner Rim
    ctx.strokeStyle = cg.cardBorderColor || '#facc15';
    ctx.lineWidth = Math.max(2, 4.5 * scale);
    ctx.stroke();

    const inset = Math.round(9 * scale);
    drawRoundedRectPath(ctx, rightX + inset, contentY + inset, rightW - inset * 2, contentH - inset * 2, Math.max(4, frameR - 4));
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.55)';
    ctx.lineWidth = Math.max(1, 1.8 * scale);
    ctx.stroke();

    // Top Gold Metallic Accent Tab
    const tabW = Math.round(Math.min(rightW * 0.42, 260 * scale));
    const tabH = Math.round(10 * scale);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(rightX + Math.round((rightW - tabW) / 2), contentY - Math.round(5 * scale), tabW, tabH);
    ctx.restore();

    drawAnimatedMultilineText(
      ctx,
      headlineStr,
      rightX + Math.round(24 * scale),
      contentY + Math.round(22 * scale),
      rightW - Math.round(48 * scale),
      contentH - Math.round(44 * scale),
      cg,
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: cg.cardTextColor || '#ffffff', strokeColor: 'rgba(0,0,0,0.65)' }
    );

    drawGold3DBreakingFooter(
      ctx,
      (cg.headerRightText || 'BREAKING NEWS').toUpperCase(),
      vx,
      vy + vh - tickerH - footerH,
      vw,
      footerH,
      scale,
      timestamp
    );
    drawBottomTickerBar(ctx, cg, vx, vy, vw, vh, timestamp, false);
    ctx.restore();
    return;
  }


  // =========================================================================
  // TEMPLATE 12: 3D STUDIO BREAKING STAGE (Attached Reference #4)
  // =========================================================================
  if (tpl === 'studio_3d_plate') {
    // Dark Metallic Studio Hall + Perspective Floor Arrows
    ctx.save();
    const bg = ctx.createLinearGradient(vx, vy, vx, vy + vh);
    bg.addColorStop(0, '#52525b');
    bg.addColorStop(0.55, '#3f3f46');
    bg.addColorStop(0.72, '#27272a');
    bg.addColorStop(1, '#111827');
    ctx.fillStyle = bg;
    ctx.fillRect(vx, vy, vw, vh);

    // Subtle Red Back Studio Pillars
    ctx.fillStyle = 'rgba(153, 27, 27, 0.72)';
    ctx.fillRect(vx + Math.round(220 * scale), vy, Math.round(150 * scale), vh);
    ctx.fillRect(vx + vw - Math.round(440 * scale), vy, Math.round(150 * scale), vh);

    // Glowing Gold Perspective Floor Chevrons
    const floorY = vy + Math.round(vh * 0.72);
    const chevronPhase = ((timestamp / 1000) * 0.5) % 1;
    for (let k = 0; k < 4; k++) {
      const t = (k + chevronPhase) / 4;
      const cy = floorY + t * (vh * 0.28);
      const halfW = (110 + t * 240) * scale;
      const thick = (18 + t * 26) * scale;
      ctx.fillStyle = `rgba(234, 179, 8, ${0.14 + t * 0.25})`;
      ctx.beginPath();
      ctx.moveTo(vx + vw / 2 - halfW, cy);
      ctx.lineTo(vx + vw / 2 + halfW, cy);
      ctx.lineTo(vx + vw / 2, cy + thick);
      ctx.closePath();
      ctx.fill();
    }

    // Top-left Location Badge (Salem) with Gold Trim
    if (cg.showLocation) {
      const locX = vx + Math.round(135 * scale);
      const locY = vy + Math.round(88 * scale);
      const locW = Math.round(230 * scale);
      const locH = Math.round(64 * scale);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(locX, locY, locW, locH);
      ctx.fillStyle = '#ca8a04';
      ctx.fillRect(locX + Math.round(12 * scale), locY + locH - Math.round(12 * scale), locW - Math.round(24 * scale), Math.round(5 * scale));
      ctx.fillStyle = '#09090b';
      ctx.font = `900 ${Math.max(13, Math.round(28 * scale))}px ${quoteCanvasFontStack(cg.fontFamily)}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cg.locationText || 'Salem', locX + locW / 2, locY + locH * 0.44, locW - 18);
    }

    // Twin 3D Black & Gold Studio Frame Brackets (Left & Right)
    const drawBracket = (isRight: boolean) => {
      ctx.save();
      ctx.fillStyle = '#18181b';
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = Math.max(2, 5 * scale);
      if (!isRight) {
        ctx.beginPath();
        ctx.moveTo(vx + Math.round(110 * scale), vy + Math.round(74 * scale));
        ctx.lineTo(vx + Math.round(390 * scale), vy + Math.round(84 * scale));
        ctx.lineTo(vx + Math.round(440 * scale), vy + Math.round(180 * scale));
        ctx.lineTo(vx + Math.round(275 * scale), vy + Math.round(180 * scale));
        ctx.lineTo(vx + Math.round(205 * scale), vy + Math.round(745 * scale));
        ctx.lineTo(vx + Math.round(540 * scale), vy + Math.round(745 * scale));
        ctx.lineTo(vx + Math.round(315 * scale), vy + Math.round(840 * scale));
        ctx.lineTo(vx + Math.round(24 * scale), vy + Math.round(835 * scale));
        ctx.closePath();
      } else {
        ctx.beginPath();
        ctx.moveTo(vx + vw - Math.round(180 * scale), vy + Math.round(92 * scale));
        ctx.lineTo(vx + vw - Math.round(445 * scale), vy + Math.round(92 * scale));
        ctx.lineTo(vx + vw - Math.round(510 * scale), vy + Math.round(190 * scale));
        ctx.lineTo(vx + vw - Math.round(345 * scale), vy + Math.round(190 * scale));
        ctx.lineTo(vx + vw - Math.round(270 * scale), vy + Math.round(755 * scale));
        ctx.lineTo(vx + vw - Math.round(585 * scale), vy + Math.round(755 * scale));
        ctx.lineTo(vx + vw - Math.round(390 * scale), vy + Math.round(840 * scale));
        ctx.lineTo(vx + vw - Math.round(95 * scale), vy + Math.round(840 * scale));
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    drawBracket(false);
    drawBracket(true);

    // Top Center Dark Metallic Header Plate with Red Under-Glow
    const headX = vx + Math.round(470 * scale);
    const headY = vy + Math.round(62 * scale);
    const headW = Math.round(920 * scale);
    const headH = Math.round(130 * scale);

    ctx.fillStyle = '#991b1b';
    ctx.fillRect(headX + Math.round(18 * scale), headY + headH - Math.round(6 * scale), headW - Math.round(36 * scale), Math.round(52 * scale));

    const plateG = ctx.createLinearGradient(headX, headY, headX, headY + headH);
    plateG.addColorStop(0, '#18181b');
    plateG.addColorStop(0.6, '#27272a');
    plateG.addColorStop(1, '#09090b');
    ctx.fillStyle = plateG;
    ctx.fillRect(headX, headY, headW, headH);
    ctx.fillStyle = '#ca8a04';
    ctx.fillRect(headX, headY, Math.round(14 * scale), headH);
    ctx.fillRect(headX + headW - Math.round(14 * scale), headY, Math.round(14 * scale), headH);

    // Auto-fitted Header Text (zero clip)
    const headerTitle = [cg.headerLeftText, cg.headerRightText].filter(Boolean).join(' ').trim() || 'BREAKING NEWS';
    let hFontSize = Math.max(18, Math.round(64 * scale));
    ctx.font = `900 ${hFontSize}px ${quoteCanvasFontStack(cg.fontFamily)}`;
    const measuredHeader = ctx.measureText(headerTitle).width;
    if (measuredHeader > headW - Math.round(68 * scale)) {
      hFontSize = Math.max(14, Math.floor(hFontSize * ((headW - Math.round(68 * scale)) / Math.max(1, measuredHeader))));
      ctx.font = `900 ${hFontSize}px ${quoteCanvasFontStack(cg.fontFamily)}`;
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(headerTitle, headX + headW / 2, headY + headH / 2 + 2, headW - Math.round(56 * scale));

    // Main Frosted Glossy White Breaking Screen
    const boxX = vx + Math.round(310 * scale);
    const boxY = vy + Math.round(240 * scale);
    const boxW = vw - Math.round(680 * scale);
    const boxH = Math.round(495 * scale);

    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 32 * scale;
    ctx.shadowOffsetY = 14 * scale;
    const wg = ctx.createLinearGradient(boxX, boxY, boxX + boxW, boxY + boxH);
    wg.addColorStop(0, '#ffffff');
    wg.addColorStop(0.55, '#e2e8f0');
    wg.addColorStop(1, '#f8fafc');
    ctx.fillStyle = wg;
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = cg.cardBorderColor || '#991b1b';
    ctx.lineWidth = Math.max(2, 5 * scale);
    ctx.strokeRect(boxX, boxY, boxW, boxH);
    ctx.restore();

    drawAnimatedMultilineText(
      ctx,
      headlineStr,
      boxX + Math.round(28 * scale),
      boxY + Math.round(24 * scale),
      boxW - Math.round(56 * scale),
      boxH - Math.round(48 * scale),
      cg,
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: cg.cardTextColor || '#09090b' }
    );

    if (cg.showLogoBadge) {
      drawTopLogoCard(
        ctx,
        cg,
        vx + vw - Math.round(215 * scale),
        vy + Math.round(30 * scale),
        Math.round(175 * scale),
        Math.round(92 * scale),
        options.getImage,
        options.fallbackChannelLogoUrl
      );
    }

    drawBottomTickerBar(ctx, cg, vx, vy, vw, vh, timestamp, false);
    ctx.restore();
    return;
  }

  // =========================================================================
  // TEMPLATE 13: ARROW FLASH BREAKING (Attached Reference #5)
  // =========================================================================
  if (tpl === 'arrow_flash_plate') {
    drawAnimatedBroadcastBackground(ctx, cg, vx, vy, vw, vh, timestamp, Boolean(options.lowResourceMode));

    const boxX = vx + Math.round(246 * scale);
    const boxY = vy + Math.round(108 * scale);
    const boxW = Math.round(1335 * scale);
    const boxH = Math.round(690 * scale);
    const arrowTip = Math.round(178 * scale);
    const headerBarH = Math.round(106 * scale);

    // Outer 3D Silver-Beveled Right-Pointing Arrow Frame
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 28 * scale;
    ctx.beginPath();
    ctx.moveTo(boxX, boxY);
    ctx.lineTo(boxX + boxW, boxY);
    ctx.lineTo(boxX + boxW + arrowTip, boxY + boxH / 2);
    ctx.lineTo(boxX + boxW, boxY + boxH);
    ctx.lineTo(boxX, boxY + boxH);
    ctx.closePath();
    const frameG = ctx.createLinearGradient(boxX, boxY, boxX + boxW + arrowTip, boxY + boxH);
    frameG.addColorStop(0, '#991b1b');
    frameG.addColorStop(0.72, '#dc2626');
    frameG.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = frameG;
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(2, 5 * scale);
    ctx.stroke();

    // Top Header Text inside Crimson Arrow Strip ("BREAKING FIRST") — auto-fitted zero clip
    const topBannerText = [cg.headerLeftText || 'BREAKING', cg.headerRightText || 'FIRST'].filter(Boolean).join(' ').toUpperCase();
    let topFont = Math.max(18, Math.round(64 * scale));
    ctx.font = `900 ${topFont}px "Montserrat", Arial, sans-serif`;
    const mTop = ctx.measureText(topBannerText).width;
    if (mTop > boxW - Math.round(80 * scale)) {
      topFont = Math.max(14, Math.floor(topFont * ((boxW - Math.round(80 * scale)) / Math.max(1, mTop))));
      ctx.font = `900 ${topFont}px "Montserrat", Arial, sans-serif`;
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(topBannerText, boxX + boxW * 0.48, boxY + headerBarH / 2 + 2, boxW - Math.round(64 * scale));

    // Inner Bright White Glossy Main Plate
    const innerPad = Math.round(28 * scale);
    const innerX = boxX + innerPad;
    const innerY = boxY + headerBarH;
    const innerW = boxW - innerPad * 2;
    const innerH = boxH - headerBarH - innerPad;
    const wg = ctx.createLinearGradient(innerX, innerY, innerX + innerW, innerY + innerH);
    wg.addColorStop(0, '#ffffff');
    wg.addColorStop(0.55, '#f1f5f9');
    wg.addColorStop(1, '#ffffff');
    ctx.fillStyle = wg;
    ctx.fillRect(innerX, innerY, innerW, innerH);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(1.5, 3 * scale);
    ctx.strokeRect(innerX, innerY, innerW, innerH);
    ctx.restore();

    drawAnimatedMultilineText(
      ctx,
      headlineStr,
      innerX + Math.round(24 * scale),
      innerY + Math.round(18 * scale),
      innerW - Math.round(48 * scale),
      innerH - Math.round(36 * scale),
      cg,
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: cg.cardTextColor || '#09090b' }
    );

    // Lower 3D Red BREAKING NEWS Arrow Banner
    const stripY = boxY + boxH + Math.round(16 * scale);
    const stripH = Math.round(146 * scale);
    const stripX = vx + Math.round(168 * scale);
    const stripW = Math.round(1505 * scale);
    const stripTip = Math.round(70 * scale);
    ctx.save();
    // Silver backdrop rail
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(vx + Math.round(60 * scale), stripY, vw - Math.round(120 * scale), stripH);
    // Red arrow bar
    ctx.beginPath();
    ctx.moveTo(stripX, stripY);
    ctx.lineTo(stripX + stripW, stripY);
    ctx.lineTo(stripX + stripW + stripTip, stripY + stripH / 2);
    ctx.lineTo(stripX + stripW, stripY + stripH);
    ctx.lineTo(stripX, stripY + stripH);
    ctx.closePath();
    const rg = ctx.createLinearGradient(stripX, stripY, stripX, stripY + stripH);
    rg.addColorStop(0, '#ef4444');
    rg.addColorStop(0.55, '#b91c1c');
    rg.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = rg;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, 3 * scale);
    ctx.stroke();

    const arrowTitle = 'BREAKING NEWS';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.max(22, Math.round(stripH * 0.72))}px "Montserrat", "Impact", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(arrowTitle, stripX + stripW / 2, stripY + stripH / 2 + 2, stripW - Math.round(80 * scale));
    ctx.restore();

    if (cg.showLogoBadge) {
      drawTopLogoCard(
        ctx,
        cg,
        vx + vw - Math.round(270 * scale),
        vy + Math.round(30 * scale),
        Math.round(210 * scale),
        Math.round(120 * scale),
        options.getImage,
        options.fallbackChannelLogoUrl
      );
    }

    // Bottom Ticker strictly respects cg.showBottomBar ON/OFF toggle
    drawBottomTickerBar(
      ctx,
      {
        ...cg,
        bottomBarLabelBg: cg.bottomBarLabelBg || '#facc15',
        bottomBarLabelColor: cg.bottomBarLabelColor || '#09090b',
        bottomBarBg: cg.bottomBarBg || '#09090b',
        bottomBarTextColor: cg.bottomBarTextColor || '#ffffff',
      },
      vx,
      vy,
      vw,
      vh,
      timestamp,
      false
    );

    ctx.restore();
    return;
  }

  // =========================================================================
  // TEMPLATE 14: CRYSTAL BEVEL BREAKING (Attached Reference #6)
  // =========================================================================
  if (tpl === 'crystal_bevel_breaking') {
    drawAnimatedBroadcastBackground(ctx, cg, vx, vy, vw, vh, timestamp, Boolean(options.lowResourceMode));

    const plateX = vx + Math.round(196 * scale);
    const plateY = vy + Math.round(138 * scale);
    const plateW = Math.round(1580 * scale);
    const headH = Math.round(124 * scale);
    const bodyY = plateY + headH;
    const bodyH = Math.round(646 * scale);
    const bevelCut = Math.round(108 * scale);

    ctx.save();
    // Silver-Crystal Faceted Left & Top Bevel Wing
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 30 * scale;
    const wingG = ctx.createLinearGradient(plateX - Math.round(120 * scale), plateY, plateX + plateW, bodyY + bodyH);
    wingG.addColorStop(0, '#f8fafc');
    wingG.addColorStop(0.25, '#94a3b8');
    wingG.addColorStop(0.55, '#e2e8f0');
    wingG.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = wingG;
    ctx.beginPath();
    ctx.moveTo(plateX, plateY);
    ctx.lineTo(plateX + Math.round(1210 * scale), plateY);
    ctx.lineTo(plateX + Math.round(1320 * scale), bodyY);
    ctx.lineTo(plateX + plateW, bodyY + bevelCut);
    ctx.lineTo(plateX + plateW + Math.round(42 * scale), bodyY + bodyH + Math.round(36 * scale));
    ctx.lineTo(plateX - Math.round(10 * scale), bodyY + bodyH);
    ctx.lineTo(plateX - Math.round(126 * scale), plateY + Math.round(115 * scale));
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Top Crisp White BREAKING NEWS Header Strip (zero clipping)
    const headW = Math.round(1220 * scale);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(plateX, plateY);
    ctx.lineTo(plateX + headW, plateY);
    ctx.lineTo(plateX + headW + Math.round(80 * scale), bodyY);
    ctx.lineTo(plateX, bodyY);
    ctx.closePath();
    ctx.fill();

    const headerStr = [cg.headerLeftText || 'BREAKING', cg.headerRightText || 'NEWS'].filter(Boolean).join(' ').toUpperCase();
    let hf = Math.max(20, Math.round(headH * 0.72));
    ctx.font = `900 ${hf}px "Montserrat", "Impact", Arial, sans-serif`;
    const mw = ctx.measureText(headerStr).width;
    if (mw > headW - Math.round(64 * scale)) {
      hf = Math.max(14, Math.floor(hf * ((headW - Math.round(64 * scale)) / Math.max(1, mw))));
      ctx.font = `900 ${hf}px "Montserrat", "Impact", Arial, sans-serif`;
    }
    ctx.fillStyle = cg.headerLeftColor || '#991b1b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(headerStr, plateX + headW * 0.5, plateY + headH / 2 + 2, headW - Math.round(48 * scale));

    // Deep Royal Crimson Cut-Corner Main Breaking Box
    ctx.beginPath();
    ctx.moveTo(plateX, bodyY);
    ctx.lineTo(plateX + plateW - bevelCut, bodyY);
    ctx.lineTo(plateX + plateW, bodyY + bevelCut);
    ctx.lineTo(plateX + plateW, bodyY + bodyH);
    ctx.lineTo(plateX, bodyY + bodyH);
    ctx.closePath();
    const bgG = ctx.createLinearGradient(plateX, bodyY, plateX, bodyY + bodyH);
    bgG.addColorStop(0, cg.cardBgColor || '#8f0707');
    bgG.addColorStop(1, '#580202');
    ctx.fillStyle = bgG;
    ctx.fill();
    ctx.strokeStyle = cg.cardBorderColor || '#ffffff';
    ctx.lineWidth = Math.max(2, 5 * scale);
    ctx.stroke();
    ctx.restore();

    drawAnimatedMultilineText(
      ctx,
      headlineStr,
      plateX + Math.round(42 * scale),
      bodyY + Math.round(32 * scale),
      plateW - Math.round(100 * scale),
      bodyH - Math.round(64 * scale),
      cg,
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: cg.cardTextColor || '#ffffff', strokeColor: 'rgba(0,0,0,0.4)' }
    );

    if (cg.showLogoBadge) {
      drawTopLogoCard(
        ctx,
        cg,
        vx + vw - Math.round(240 * scale),
        vy + Math.round(34 * scale),
        Math.round(190 * scale),
        Math.round(108 * scale),
        options.getImage,
        options.fallbackChannelLogoUrl
      );
    }

    drawBottomTickerBar(ctx, cg, vx, vy, vw, vh, timestamp, false);
    ctx.restore();
    return;
  }

  // =========================================================================
  // TEMPLATE 8: SUN DUAL VISUAL SPLIT (Attached Image 5)
  // =========================================================================
  if (tpl === 'sun_dual_video') {
    drawAnimatedBroadcastBackground(ctx, cg, vx, vy, vw, vh, timestamp, Boolean(options.lowResourceMode));

    const tickerH = cg.showBottomBar ? Math.round(78 * scale) : 0;
    const footerH = Math.round(vh * (cg.showBottomBar ? 0.135 : 0.165));
    const bar1H = Math.round(vh * 0.095);
    const bar2H = Math.round(vh * 0.125);
    const topPad = Math.round(24 * scale);
    const leftPad = Math.round(36 * scale);
    const headW = vw - Math.round(320 * scale);

    // Upper White Bar + Lower Crimson Bar
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(vx + leftPad, vy + topPad, headW, bar1H);
    ctx.fillStyle = '#8b0000';
    ctx.fillRect(vx + leftPad, vy + topPad + bar1H, headW, bar2H);
    ctx.restore();

    drawAnimatedMultilineText(
      ctx,
      subHeadlineStr || cg.headerLeftText || 'சேலத்தில் முக்கிய அறிவிப்பு',
      vx + leftPad + Math.round(16 * scale),
      vy + topPad + Math.round(4 * scale),
      headW - Math.round(32 * scale),
      bar1H - Math.round(8 * scale),
      { ...cg, textEffect: 'slide_left' },
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: '#09090b', fontSizeOverride: 44, alignOverride: 'center', ignoreVerticalPadding: true }
    );

    drawAnimatedMultilineText(
      ctx,
      headlineStr,
      vx + leftPad + Math.round(16 * scale),
      vy + topPad + bar1H + Math.round(4 * scale),
      headW - Math.round(32 * scale),
      bar2H - Math.round(8 * scale),
      cg,
      scale,
      timestamp,
      slide.slideElapsedMs,
      { textColor: '#ffffff', fontSizeOverride: 42, alignOverride: 'center', ignoreVerticalPadding: true }
    );

    drawTopLogoCard(
      ctx,
      cg,
      vx + vw - Math.round(268 * scale),
      vy + topPad,
      Math.round(234 * scale),
      bar1H + bar2H,
      options.getImage,
      options.fallbackChannelLogoUrl
    );

    // Dual Split Visuals with Vertical BREAKING NEWS center pillar
    const bodyY = vy + topPad + bar1H + bar2H + Math.round(12 * scale);
    const bodyH = Math.max(160, vy + vh - tickerH - footerH - bodyY - Math.round(10 * scale));
    const pillarW = Math.round(62 * scale);
    const sideW = Math.floor((vw - leftPad * 2 - pillarW) / 2);
    const leftX = vx + leftPad;
    const pillarX = leftX + sideW;
    const rightX = pillarX + pillarW;

    drawVideoOrMediaIntoRect(
      ctx,
      card,
      leftX,
      bodyY,
      sideW,
      bodyH,
      0,
      options.videoElement,
      primaryImg,
      options.fallbackCanvas
    );

    // Center Vertical Crimson/Gold Pillar
    ctx.save();
    ctx.fillStyle = '#8b0000';
    ctx.fillRect(pillarX, bodyY, pillarW, bodyH);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(2, 3 * scale);
    ctx.strokeRect(pillarX, bodyY, pillarW, bodyH);
    ctx.translate(pillarX + pillarW / 2, bodyY + bodyH / 2);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#fef08a';
    ctx.font = `900 ${Math.max(14, Math.round(32 * scale))}px "Montserrat", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BREAKING   NEWS', 0, 0, bodyH - 20);
    ctx.restore();

    // Right visual slot
    if (secondaryImg && secondaryImg.complete && secondaryImg.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(rightX, bodyY, sideW, bodyH);
      ctx.clip();
      drawFittedMedia(
        ctx,
        secondaryImg,
        secondaryImg.naturalWidth,
        secondaryImg.naturalHeight,
        rightX,
        bodyY,
        sideW,
        bodyH,
        cg.mediaFitMode || 'fill'
      );
      ctx.restore();
    } else {
      drawVideoOrMediaIntoRect(
        ctx,
        card,
        rightX,
        bodyY,
        sideW,
        bodyH,
        0,
        options.videoElement,
        primaryImg,
        options.fallbackCanvas
      );
    }

    drawGold3DBreakingFooter(
      ctx,
      (cg.headerRightText || 'BREAKING NEWS').toUpperCase(),
      vx,
      vy + vh - tickerH - footerH,
      vw,
      footerH,
      scale,
      timestamp
    );
    drawBottomTickerBar(ctx, cg, vx, vy, vw, vh, timestamp, false);
    ctx.restore();
    return;
  }

  // =========================================================================
  // TEMPLATE 13: IMPACT CRIMSON FRAME (Dramatic Spotlight + Double-Bevel Red Plate)
  // =========================================================================
  if (tpl === 'impact_crimson_frame') {
    const hasCustomMedia =
      card.sourceType === 'camera' ||
      (card.sourceType === 'video' && Boolean(options.videoElement)) ||
      (card.sourceType === 'image' && Boolean(primaryImg && primaryImg.complete && primaryImg.naturalWidth > 0));

    if (hasCustomMedia) {
      drawVideoOrMediaIntoRect(
        ctx,
        card,
        vx,
        vy,
        vw,
        vh,
        0,
        options.videoElement,
        primaryImg,
        options.fallbackCanvas
      );
      // Subtle dark dramatic vignette over custom backdrop so red frame pops cleanly
      ctx.save();
      const vig = ctx.createRadialGradient(
        vx + vw * 0.5,
        vy + vh * 0.45,
        vw * 0.12,
        vx + vw * 0.5,
        vy + vh * 0.5,
        vw * 0.72
      );
      vig.addColorStop(0, 'rgba(10, 12, 18, 0.18)');
      vig.addColorStop(1, 'rgba(5, 6, 10, 0.62)');
      ctx.fillStyle = vig;
      ctx.fillRect(vx, vy, vw, vh);
      ctx.restore();
    } else {
      // Dramatic broadcast storm sky + rotating studio searchlights + warm fire glow
      ctx.save();
      const skyGrad = ctx.createLinearGradient(vx, vy, vx, vy + vh);
      skyGrad.addColorStop(0, cg.bgColor1 || '#1c2331');
      skyGrad.addColorStop(0.5, '#2b2c36');
      skyGrad.addColorStop(1, cg.bgColor2 || '#3a140c');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(vx, vy, vw, vh);

      // Animated dramatic white spotlight shafts from top
      const tSec = timestamp / 1000;
      const beamSpecs = [
        { baseX: 0.18, angle: -0.22 + Math.sin(tSec * 0.6) * 0.06, w: 95 },
        { baseX: 0.44, angle: 0.12 + Math.cos(tSec * 0.5) * 0.05, w: 120 },
        { baseX: 0.78, angle: -0.3 + Math.sin(tSec * 0.7 + 1) * 0.07, w: 110 },
      ];
      for (const b of beamSpecs) {
        ctx.save();
        ctx.translate(vx + vw * b.baseX, vy);
        ctx.rotate(b.angle);
        const bg = ctx.createLinearGradient(0, 0, 0, vh * 0.85);
        bg.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
        bg.addColorStop(0.6, 'rgba(226, 232, 240, 0.06)');
        bg.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.moveTo(-b.w * 0.35 * scale, 0);
        ctx.lineTo(b.w * 0.35 * scale, 0);
        ctx.lineTo(b.w * 1.4 * scale, vh * 0.85);
        ctx.lineTo(-b.w * 1.4 * scale, vh * 0.85);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Fiery corner glow accents (left & right lower horizon)
      const fireL = ctx.createRadialGradient(vx, vy + vh * 0.78, 10, vx, vy + vh * 0.78, vw * 0.28);
      fireL.addColorStop(0, 'rgba(249, 115, 22, 0.42)');
      fireL.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = fireL;
      ctx.fillRect(vx, vy, vw, vh);

      const fireR = ctx.createRadialGradient(vx + vw, vy + vh * 0.65, 10, vx + vw, vy + vh * 0.65, vw * 0.28);
      fireR.addColorStop(0, 'rgba(234, 88, 12, 0.38)');
      fireR.addColorStop(1, 'rgba(234, 88, 12, 0)');
      ctx.fillStyle = fireR;
      ctx.fillRect(vx, vy, vw, vh);

      // Floating embers
      const intensity = Math.max(0, Math.min(1, (cg.glitterIntensity ?? 80) / 100));
      if (intensity > 0.05) {
        for (const seed of GLITTER_SEEDS) {
          const fy = ((seed.y - (tSec * seed.speed * 0.14)) % 1 + 1) % 1;
          const fx = (seed.x + Math.sin(tSec * 1.1 + seed.phase) * 0.025 + 1) % 1;
          const alpha = (0.35 + 0.55 * Math.abs(Math.sin(tSec * 3.1 + seed.phase))) * intensity;
          ctx.fillStyle = seed.gold
            ? `rgba(253, 186, 116, ${alpha.toFixed(3)})`
            : `rgba(248, 113, 113, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(vx + fx * vw, vy + fy * vh, seed.size * 1.1 * scale, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Optional Top-Right User Channel Logo (zero third-party channel logos)
    drawTopLogoCard(
      ctx,
      cg,
      vx + vw - Math.round(240 * scale),
      vy + Math.round(22 * scale),
      Math.round(205 * scale),
      Math.round(126 * scale),
      options.getImage,
      options.fallbackChannelLogoUrl
    );

    // Main Centered Crimson 3D Double-Border Frame
    const tickerH = cg.showBottomBar ? Math.round(86 * scale) : Math.round(28 * scale);
    const frameX = vx + Math.round(58 * scale);
    const frameY = vy + Math.round(188 * scale);
    const frameW = vw - Math.round(116 * scale);
    const frameH = Math.max(260, vy + vh - tickerH - Math.round(78 * scale) - frameY);

    ctx.save();
    // Outer soft drop shadow
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 34 * scale;
    ctx.shadowOffsetY = 12 * scale;
    ctx.fillStyle = cg.cardBgColor || '#990609';
    ctx.fillRect(frameX, frameY, frameW, frameH);
    ctx.restore();

    // Rich crimson vertical gradient inside frame
    ctx.save();
    const plateGrad = ctx.createLinearGradient(frameX, frameY, frameX, frameY + frameH);
    plateGrad.addColorStop(0, '#850307');
    plateGrad.addColorStop(0.42, cg.cardBgColor || '#bd080d');
    plateGrad.addColorStop(0.54, '#a60509');
    plateGrad.addColorStop(1, '#580104');
    ctx.fillStyle = plateGrad;
    ctx.fillRect(frameX, frameY, frameW, frameH);

    // Subtle animated light sweep across crimson frame
    const sweepPos = ((timestamp / 2800) % 1.8) - 0.4;
    const sweepX = frameX + sweepPos * frameW;
    const sweepGrad = ctx.createLinearGradient(
      sweepX - 180 * scale,
      frameY,
      sweepX + 180 * scale,
      frameY + frameH
    );
    sweepGrad.addColorStop(0, 'rgba(255,255,255,0)');
    sweepGrad.addColorStop(0.5, 'rgba(255,220,220,0.11)');
    sweepGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sweepGrad;
    ctx.fillRect(frameX, frameY, frameW, frameH);

    // Outer bright red-coral metallic bevel frame
    const borderCol = cg.cardBorderColor || '#f87171';
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = Math.max(4, 10 * scale);
    ctx.strokeRect(frameX, frameY, frameW, frameH);

    // Inner crisp highlight rule (double-bordered broadcast frame)
    const inset = Math.round(16 * scale);
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = Math.max(1.5, 3 * scale);
    ctx.strokeRect(frameX + inset, frameY + inset, frameW - inset * 2, frameH - inset * 2);

    // Top & bottom glowing flare glints on the bevel edge
    const glintTop = ctx.createRadialGradient(
      frameX + frameW * 0.5,
      frameY,
      2,
      frameX + frameW * 0.5,
      frameY,
      Math.round(180 * scale)
    );
    glintTop.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
    glintTop.addColorStop(0.35, 'rgba(254, 202, 202, 0.35)');
    glintTop.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glintTop;
    ctx.fillRect(frameX + frameW * 0.25, frameY - 14 * scale, frameW * 0.5, 28 * scale);

    const glintBot = ctx.createRadialGradient(
      frameX + frameW * 0.52,
      frameY + frameH,
      2,
      frameX + frameW * 0.52,
      frameY + frameH,
      Math.round(190 * scale)
    );
    glintBot.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    glintBot.addColorStop(0.4, 'rgba(252, 165, 165, 0.32)');
    glintBot.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glintBot;
    ctx.fillRect(frameX + frameW * 0.25, frameY + frameH - 12 * scale, frameW * 0.55, 24 * scale);
    ctx.restore();

    // Top Header Assembly resting directly on top edge of the crimson frame:
    // Left dramatic 3D outlined flash tag + Right crisp white BREAKING block
    if (cg.showHeader !== false) {
      const hdrH = Math.round(138 * scale);
      const hdrY = frameY - hdrH + Math.round(4 * scale);
      const leftTag = (cg.headerLeftText || 'FLASH').trim().toUpperCase();
      const rightTag = (cg.headerRightText || 'BREAKING').trim().toUpperCase();
      const hdrFont = quoteCanvasFontStack(cg.fontFamily);

      let cursorX = frameX + Math.round(105 * scale);
      if (leftTag) {
        ctx.save();
        ctx.font = `900 ${Math.max(28, Math.round(112 * scale))}px ${hdrFont}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const leftW = Math.min(vw * 0.34, ctx.measureText(leftTag).width);
        const ty = hdrY + hdrH * 0.52;
        // 3D crimson extruded drop shadow + black outline + white face
        ctx.fillStyle = '#b91c1c';
        ctx.fillText(leftTag, cursorX + 7 * scale, ty + 7 * scale, leftW + 10);
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(4, 12 * scale);
        ctx.strokeStyle = '#09090b';
        ctx.strokeText(leftTag, cursorX, ty, leftW + 10);
        ctx.fillStyle = cg.headerLeftColor || '#ffffff';
        ctx.fillText(leftTag, cursorX, ty, leftW + 10);
        cursorX += leftW + Math.round(28 * scale);
        ctx.restore();
      }

      if (rightTag) {
        ctx.save();
        ctx.font = `900 ${Math.max(28, Math.round(108 * scale))}px ${hdrFont}`;
        const textW = Math.min(vw * 0.45, ctx.measureText(rightTag).width);
        const boxW = textW + Math.round(44 * scale);
        const boxGrad = ctx.createLinearGradient(cursorX, hdrY, cursorX, hdrY + hdrH);
        boxGrad.addColorStop(0, cg.headerRightBg || '#ffffff');
        boxGrad.addColorStop(1, '#e2e8f0');
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 18 * scale;
        ctx.fillStyle = boxGrad;
        ctx.fillRect(cursorX, hdrY, boxW, hdrH);
        ctx.shadowBlur = 0;
        ctx.fillStyle = cg.headerRightColor || '#09090b';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(rightTag, cursorX + boxW / 2, hdrY + hdrH / 2 + 2 * scale, boxW - 22 * scale);
        ctx.restore();
      }
    }

    // Center Headline Text inside the double-bordered crimson frame
    drawAnimatedMultilineText(
      ctx,
      headlineStr,
      frameX + Math.round(38 * scale),
      frameY + Math.round(32 * scale),
      frameW - Math.round(76 * scale),
      frameH - Math.round(64 * scale),
      cg,
      scale,
      timestamp,
      slide.slideElapsedMs
    );

    // Optional Location / LIVE badges when operator turns them ON
    drawLocationAndLiveBadges(
      ctx,
      cg,
      vx,
      vy,
      vw,
      vh,
      scale,
      timestamp,
      cg.showBottomBar ? Math.round(98 * scale) : Math.round(32 * scale)
    );

    // Bottom Golden-Yellow Scrolling News Ticker Bar (respects Bottom Ticker ON/OFF toggle!)
    drawBottomTickerBar(ctx, cg, vx, vy, vw, vh, timestamp, false);
    ctx.restore();
    return;
  }

  // =========================================================================
  // TEMPLATE 14: STEEL PLATE BREAKING (Riveted Brushed Steel + 4-Rivet Maroon Plate)
  // =========================================================================
  if (tpl === 'steel_plate_breaking') {
    const hasCustomMedia =
      card.sourceType === 'camera' ||
      (card.sourceType === 'video' && Boolean(options.videoElement)) ||
      (card.sourceType === 'image' && Boolean(primaryImg && primaryImg.complete && primaryImg.naturalWidth > 0));

    if (hasCustomMedia) {
      drawVideoOrMediaIntoRect(
        ctx,
        card,
        vx,
        vy,
        vw,
        vh,
        0,
        options.videoElement,
        primaryImg,
        options.fallbackCanvas
      );
      ctx.save();
      ctx.fillStyle = 'rgba(24, 14, 6, 0.25)';
      ctx.fillRect(vx, vy, vw, vh);
      ctx.restore();
    } else {
      // Dramatic warm golden-amber hazy sky backdrop with glowing sun haze & floating embers
      ctx.save();
      const bgGrad = ctx.createLinearGradient(vx, vy, vx + vw, vy + vh);
      bgGrad.addColorStop(0, cg.bgColor2 || '#d6b482');
      bgGrad.addColorStop(0.45, '#b88b52');
      bgGrad.addColorStop(0.8, cg.bgColor1 || '#4d321c');
      bgGrad.addColorStop(1, '#26180d');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(vx, vy, vw, vh);

      // Warm backlit horizon flare on right
      const sunGlow = ctx.createRadialGradient(
        vx + vw * 0.88,
        vy + vh * 0.36,
        20,
        vx + vw * 0.88,
        vy + vh * 0.36,
        vw * 0.45
      );
      sunGlow.addColorStop(0, 'rgba(255, 247, 214, 0.65)');
      sunGlow.addColorStop(0.5, 'rgba(251, 191, 36, 0.18)');
      sunGlow.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = sunGlow;
      ctx.fillRect(vx, vy, vw, vh);

      // Subtle atmospheric dark clouds at top & ground horizon silhouette at bottom
      const groundGrad = ctx.createLinearGradient(vx, vy + vh * 0.72, vx, vy + vh);
      groundGrad.addColorStop(0, 'rgba(20, 12, 6, 0)');
      groundGrad.addColorStop(1, 'rgba(15, 9, 4, 0.78)');
      ctx.fillStyle = groundGrad;
      ctx.fillRect(vx, vy + vh * 0.72, vw, vh * 0.28);
      ctx.restore();
    }

    // Optional Top-Right User Channel Logo (zero third-party channel logos)
    drawTopLogoCard(
      ctx,
      cg,
      vx + vw - Math.round(230 * scale),
      vy + Math.round(20 * scale),
      Math.round(196 * scale),
      Math.round(122 * scale),
      options.getImage,
      options.fallbackChannelLogoUrl
    );

    const tickerH = cg.showBottomBar ? Math.round(86 * scale) : Math.round(28 * scale);
    const plateX = vx + Math.round(64 * scale);
    const plateY = vy + Math.round(238 * scale);
    const plateW = vw - Math.round(128 * scale);
    const plateH = Math.max(260, vy + vh - tickerH - Math.round(166 * scale) - plateY);
    const plateR = Math.round((cg.cardRadius || 12) * scale);

    // Top-Left Riveted Brushed-Steel Corner Plate + Crimson BREAKING Strip
    if (cg.showHeader !== false) {
      const hdrFont = quoteCanvasFontStack(cg.fontFamily);
      const tagText = (cg.locationText || cg.headerLeftText || 'SALEM').trim();
      const breakText = (cg.headerRightText || 'BREAKING').trim().toUpperCase();

      // 1) Angled crimson diagonal accent shadow strip behind the steel plate
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.lineTo(vx + Math.round(310 * scale), vy);
      ctx.lineTo(vx + Math.round(490 * scale), plateY + Math.round(6 * scale));
      ctx.lineTo(vx + Math.round(195 * scale), plateY + Math.round(6 * scale));
      ctx.lineTo(vx, vy + Math.round(82 * scale));
      ctx.closePath();
      const accentGrad = ctx.createLinearGradient(vx, vy, vx + Math.round(460 * scale), plateY);
      accentGrad.addColorStop(0, '#990609');
      accentGrad.addColorStop(1, '#dc2626');
      ctx.fillStyle = accentGrad;
      ctx.fill();
      ctx.restore();

      // 2) Angled brushed-metallic steel plate with 2 silver rivets
      const steelRightX = vx + Math.round(650 * scale);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 16 * scale;
      ctx.beginPath();
      ctx.moveTo(vx + Math.round(285 * scale), vy);
      ctx.lineTo(steelRightX, vy);
      ctx.lineTo(steelRightX + Math.round(85 * scale), plateY);
      ctx.lineTo(vx + Math.round(285 * scale), plateY);
      ctx.lineTo(vx + Math.round(170 * scale), vy + Math.round(126 * scale));
      ctx.closePath();
      const steelGrad = ctx.createLinearGradient(
        vx + Math.round(170 * scale),
        vy,
        steelRightX + Math.round(85 * scale),
        plateY
      );
      steelGrad.addColorStop(0, '#e2e8f0');
      steelGrad.addColorStop(0.35, '#94a3b8');
      steelGrad.addColorStop(0.65, '#cbd5e1');
      steelGrad.addColorStop(1, '#64748b');
      ctx.fillStyle = steelGrad;
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, 2.5 * scale);
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.stroke();

      // 2 realistic 3D metallic rivets on the left slanted edge of the steel plate
      const drawSilverRivet = (rx: number, ry: number) => {
        const rr = Math.max(4, 11 * scale);
        const rg = ctx.createRadialGradient(rx - rr * 0.3, ry - rr * 0.3, rr * 0.1, rx, ry, rr);
        rg.addColorStop(0, '#ffffff');
        rg.addColorStop(0.55, '#94a3b8');
        rg.addColorStop(1, '#334155');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(rx, ry, rr, 0, Math.PI * 2);
        ctx.fill();
      };
      drawSilverRivet(vx + Math.round(265 * scale), vy + Math.round(62 * scale));
      drawSilverRivet(vx + Math.round(206 * scale), vy + Math.round(128 * scale));

      // Bold black location/topic text on the steel plate
      ctx.shadowBlur = 0;
      ctx.font = `900 ${Math.max(26, Math.round(98 * scale))}px ${hdrFont}`;
      ctx.fillStyle = cg.headerLeftColor || '#09090b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        tagText,
        vx + Math.round(445 * scale),
        vy + Math.round(150 * scale),
        Math.round(350 * scale)
      );
      ctx.restore();

      // 3) Bright Crimson BREAKING Rectangular Block sitting flush to the right of the steel plate
      if (breakText) {
        const brX = steelRightX - Math.round(8 * scale);
        const brH = Math.round(156 * scale);
        const brY = plateY - brH - Math.round(10 * scale);
        ctx.save();
        ctx.font = `900 ${Math.max(28, Math.round(120 * scale))}px ${hdrFont}`;
        const measured = Math.min(vw * 0.52, ctx.measureText(breakText).width);
        const brW = Math.max(Math.round(520 * scale), measured + Math.round(64 * scale));
        const brGrad = ctx.createLinearGradient(brX, brY, brX, brY + brH);
        brGrad.addColorStop(0, '#ef1b1b');
        brGrad.addColorStop(1, cg.headerRightBg || '#b90a0a');
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = 16 * scale;
        ctx.fillStyle = brGrad;
        ctx.fillRect(brX, brY, brW, brH);
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = Math.max(1.5, 2 * scale);
        ctx.strokeRect(brX, brY, brW, brH);
        ctx.fillStyle = cg.headerRightColor || '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(breakText, brX + brW / 2, brY + brH / 2 + 2 * scale, brW - 30 * scale);
        ctx.restore();
      }
    }

    // Main Deep Crimson-Maroon Rounded Plate with 4 Glowing Red Corner Rivets
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 32 * scale;
    ctx.shadowOffsetY = 14 * scale;
    drawRoundedRectPath(ctx, plateX, plateY, plateW, plateH, plateR);
    const maroonGrad = ctx.createLinearGradient(plateX, plateY, plateX + plateW * 0.65, plateY + plateH);
    maroonGrad.addColorStop(0, '#9e060b');
    maroonGrad.addColorStop(0.45, cg.cardBgColor || '#b8080e');
    maroonGrad.addColorStop(1, '#4f0104');
    ctx.fillStyle = maroonGrad;
    ctx.fill();
    ctx.restore();

    // Subtle diagonal metallic sheen + floating orange embers inside the maroon plate
    ctx.save();
    drawRoundedRectPath(ctx, plateX, plateY, plateW, plateH, plateR);
    ctx.clip();
    const tSec = timestamp / 1000;
    const sweepPos = ((timestamp / 3000) % 1.8) - 0.4;
    const sweepX = plateX + sweepPos * plateW;
    const diagSheen = ctx.createLinearGradient(
      sweepX - 240 * scale,
      plateY,
      sweepX + 240 * scale,
      plateY + plateH
    );
    diagSheen.addColorStop(0, 'rgba(255,255,255,0)');
    diagSheen.addColorStop(0.5, 'rgba(255,255,255,0.09)');
    diagSheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = diagSheen;
    ctx.fillRect(plateX, plateY, plateW, plateH);

    const intensity = Math.max(0, Math.min(1, (cg.glitterIntensity ?? 85) / 100));
    if (intensity > 0.05) {
      for (const seed of GLITTER_SEEDS) {
        const fy = ((seed.y - (tSec * seed.speed * 0.16)) % 1 + 1) % 1;
        const fx = (seed.x + Math.sin(tSec * 1.2 + seed.phase) * 0.03 + 1) % 1;
        const alpha = (0.3 + 0.6 * Math.abs(Math.sin(tSec * 3.4 + seed.phase))) * intensity;
        ctx.fillStyle = seed.gold
          ? `rgba(251, 146, 60, ${alpha.toFixed(3)})`
          : `rgba(254, 215, 170, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(
          plateX + fx * plateW,
          plateY + fy * plateH,
          seed.size * 1.5 * scale,
          seed.size * 0.75 * scale,
          -0.4,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }
    ctx.restore();

    // Subtle metallic dark-crimson rim & 4 glowing red corner rivets
    ctx.save();
    drawRoundedRectPath(ctx, plateX, plateY, plateW, plateH, plateR);
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.55)';
    ctx.lineWidth = Math.max(2, 4 * scale);
    ctx.stroke();

    const rivetOff = Math.round(28 * scale);
    const rivetR = Math.max(5, 11 * scale);
    const rivetCoords: Array<[number, number]> = [
      [plateX + rivetOff, plateY + rivetOff],
      [plateX + plateW - rivetOff, plateY + rivetOff],
      [plateX + rivetOff, plateY + plateH - rivetOff],
      [plateX + plateW - rivetOff, plateY + plateH - rivetOff],
    ];
    for (const [rx, ry] of rivetCoords) {
      const rg = ctx.createRadialGradient(rx - rivetR * 0.25, ry - rivetR * 0.25, rivetR * 0.1, rx, ry, rivetR);
      rg.addColorStop(0, '#fca5a5');
      rg.addColorStop(0.55, '#dc2626');
      rg.addColorStop(1, '#450a0a');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(rx, ry, rivetR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Centered Bold White Headline inside the 4-rivet plate
    drawAnimatedMultilineText(
      ctx,
      headlineStr,
      plateX + Math.round(46 * scale),
      plateY + Math.round(34 * scale),
      plateW - Math.round(92 * scale),
      plateH - Math.round(68 * scale),
      cg,
      scale,
      timestamp,
      slide.slideElapsedMs
    );

    // Bottom Icy Sky-Blue Scrolling News Ticker Bar (respects Bottom Ticker ON/OFF toggle!)
    drawBottomTickerBar(ctx, cg, vx, vy, vw, vh, timestamp, false);
    ctx.restore();
    return;
  }

  // =========================================================================
  // TEMPLATES 9 & 10: PRIME BLUE FLASH & ROYAL GOLD SPECIAL REPORT
  // =========================================================================
  drawAnimatedBroadcastBackground(ctx, cg, vx, vy, vw, vh, timestamp, Boolean(options.lowResourceMode));
  drawHeaderBanner(
    ctx,
    cg,
    vx + vw * 0.48,
    vy + Math.round(38 * scale),
    Math.round(920 * scale),
    Math.round(108 * scale),
    scale
  );
  drawTopLogoCard(
    ctx,
    cg,
    vx + vw - Math.round(320 * scale),
    vy + Math.round(34 * scale),
    Math.round(270 * scale),
    Math.round(112 * scale),
    options.getImage,
    options.fallbackChannelLogoUrl
  );

  const marginX = Math.round(48 * scale);
  const gap = Math.round(30 * scale);
  const topY = vy + Math.round(186 * scale);
  const bottomPad = cg.showBottomBar ? Math.round(106 * scale) : Math.round(46 * scale);
  const contentH = Math.max(200, vy + vh - bottomPad - topY);
  const ratio = Math.max(36, Math.min(62, cg.videoSplitRatio || 48)) / 100;
  const totalInnerW = vw - marginX * 2 - gap;
  const leftW = Math.round(totalInnerW * ratio);
  const rightW = totalInnerW - leftW;
  const leftX = vx + marginX;
  const rightX = leftX + leftW + gap;
  const radius = Math.round((cg.cardRadius || 18) * scale);

  ctx.save();
  if (cg.cardShadow !== false) {
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 30 * scale;
    ctx.shadowOffsetY = 10 * scale;
  }
  drawRoundedRectPath(ctx, leftX, topY, leftW, contentH, radius);
  ctx.fillStyle = cg.cardBgColor || '#0f172a';
  ctx.fill();
  ctx.strokeStyle = cg.cardBorderColor || '#38bdf8';
  ctx.lineWidth = Math.max(2, 4 * scale);
  ctx.stroke();
  ctx.restore();

  drawAnimatedMultilineText(ctx, headlineStr, leftX, topY, leftW, contentH, cg, scale, timestamp, slide.slideElapsedMs);
  drawVideoOrMediaIntoRect(ctx, card, rightX, topY, rightW, contentH, radius, options.videoElement, primaryImg, options.fallbackCanvas);

  ctx.save();
  drawRoundedRectPath(ctx, rightX, topY, rightW, contentH, radius);
  ctx.strokeStyle = cg.cardBorderColor || '#eab308';
  ctx.lineWidth = Math.max(2, 4 * scale);
  ctx.stroke();
  ctx.restore();

  drawLocationAndLiveBadges(
    ctx,
    cg,
    vx,
    vy,
    vw,
    vh,
    scale,
    timestamp,
    cg.showBottomBar ? Math.round(92 * scale) : Math.round(28 * scale)
  );
  drawBottomTickerBar(ctx, cg, vx, vy, vw, vh, timestamp, false);
  ctx.restore();
}

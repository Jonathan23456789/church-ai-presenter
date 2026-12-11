import { SLIDE_TRANSITION_LIBRARY } from './slideTransitions';
import type {
  PresentationTheme,
  ProjectorFontFamily,
  ThemePresetId,
  TransitionType,
} from './types';

export interface ThemePresetDefinition {
  id: ThemePresetId;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  swatchColors: [string, string, string];
  theme: PresentationTheme;
}

export const THEME_PRESETS: ThemePresetDefinition[] = [
  {
    id: 'elegant_dark',
    nameAr: 'كحلي ملكي داكن',
    nameEn: 'Elegant Dark',
    descriptionAr: 'خلفية كنسية ليلية مع تباين واضح وتفاصيل ذهبية هادئة',
    descriptionEn: 'Deep midnight sanctuary atmosphere with warm liturgical gold accents',
    swatchColors: ['#101A38', '#192338', '#D6B56D'],
    theme: {
      presetId: 'elegant_dark',
      backgroundImage: '/src/assets/images/sanctuary_midnight_indigo_1796670990283.jpg',
      backgroundColor: '#101A38',
      textColor: '#F8FAFC',
      accentColor: '#D6B56D',
      fontSize: 50,
      fontFamily: 'amiri',
      textAlign: 'center',
      textPosition: 'center',
      textBoxOpacity: 0.22,
      transitionType: 'crossfade',
      fadeDurationMs: 350,
      overlayOpacity: 0.45,
      imageFit: 'contain',
      aspectRatioMode: 'auto',
      showReferenceBar: true,
    },
  },
  {
    id: 'cinematic_worship',
    nameAr: 'عبادة سينمائية ذهبية',
    nameEn: 'Cinematic Worship',
    descriptionAr: 'إضاءة دافئة مع لوح شفاف ناعم خلف الكلمات لأقصى وضوح',
    descriptionEn: 'Warm cathedral illumination with soft backdrop scrim for high readability',
    swatchColors: ['#1A130D', '#3B2B1B', '#F5D076'],
    theme: {
      presetId: 'cinematic_worship',
      backgroundImage: '/src/assets/images/sanctuary_warm_stone_1796670991391.jpg',
      backgroundColor: '#15100B',
      textColor: '#FFFBEB',
      accentColor: '#F5D076',
      fontSize: 52,
      fontFamily: 'amiri',
      textAlign: 'center',
      textPosition: 'center',
      textBoxOpacity: 0.36,
      transitionType: 'fade',
      fadeDurationMs: 450,
      overlayOpacity: 0.52,
      imageFit: 'contain',
      aspectRatioMode: 'auto',
      showReferenceBar: true,
    },
  },
  {
    id: 'minimal_modern',
    nameAr: 'عصري بسيط',
    nameEn: 'Minimal Modern',
    descriptionAr: 'تصميم نقي بدون مشتتات بتركيز كامل على النص والآيات',
    descriptionEn: 'Ultra-clean distraction-free stage typography on deep slate',
    swatchColors: ['#090D14', '#111827', '#E2E8F0'],
    theme: {
      presetId: 'minimal_modern',
      backgroundImage: 'solid',
      backgroundColor: '#090D14',
      textColor: '#FFFFFF',
      accentColor: '#93C5FD',
      fontSize: 50,
      fontFamily: 'cairo',
      textAlign: 'center',
      textPosition: 'center',
      textBoxOpacity: 0,
      transitionType: 'crossfade',
      fadeDurationMs: 250,
      overlayOpacity: 0.2,
      imageFit: 'contain',
      aspectRatioMode: 'auto',
      showReferenceBar: true,
    },
  },
  {
    id: 'nature_spiritual',
    nameAr: 'طبيعة وروحانية',
    nameEn: 'Nature and Spiritual',
    descriptionAr: 'درجات زيتونية دافئة مريحة للعين في اجتماعات الصلاة والتأمل',
    descriptionEn: 'Calm olive parchment tones suited for prayer and scripture meditation',
    swatchColors: ['#101814', '#1E2A22', '#E4C27A'],
    theme: {
      presetId: 'nature_spiritual',
      backgroundImage: '/src/assets/images/sanctuary_olive_parchment_1796670991992.jpg',
      backgroundColor: '#0E1511',
      textColor: '#FAF6ED',
      accentColor: '#E4C27A',
      fontSize: 48,
      fontFamily: 'amiri',
      textAlign: 'center',
      textPosition: 'center',
      textBoxOpacity: 0.28,
      transitionType: 'fade',
      fadeDurationMs: 400,
      overlayOpacity: 0.48,
      imageFit: 'contain',
      aspectRatioMode: 'auto',
      showReferenceBar: true,
    },
  },
  {
    id: 'classic_church',
    nameAr: 'كلاسيكي كنسي',
    nameEn: 'Classic Church',
    descriptionAr: 'وقار كنسي تقليدي بألوان عنابية داكنة وخط عربي وقور',
    descriptionEn: 'Traditional sanctuary palette with deep burgundy warmth and classic serif script',
    swatchColors: ['#180D16', '#2B1726', '#E5B95C'],
    theme: {
      presetId: 'classic_church',
      backgroundImage: 'solid',
      backgroundColor: '#180D16',
      textColor: '#FDF8EF',
      accentColor: '#E5B95C',
      fontSize: 50,
      fontFamily: 'classic-serif',
      textAlign: 'center',
      textPosition: 'center',
      textBoxOpacity: 0.18,
      transitionType: 'fade',
      fadeDurationMs: 350,
      overlayOpacity: 0.35,
      imageFit: 'contain',
      aspectRatioMode: 'auto',
      showReferenceBar: true,
    },
  },
];

export const DEFAULT_PRESENTATION_THEME: PresentationTheme = {
  ...THEME_PRESETS[0].theme,
  transitionDirection: 'auto',
  transitionPreset: 'worship',
  smartMediaTransitions: true,
  randomTransitionMode: false,
  reducedMotion: false,
};

export function getThemePreset(id: ThemePresetId): ThemePresetDefinition {
  return THEME_PRESETS.find((p) => p.id === id) || THEME_PRESETS[0];
}

export function applyThemePreset(
  current: PresentationTheme | undefined,
  presetId: ThemePresetId
): PresentationTheme {
  const preset = getThemePreset(presetId);
  return {
    ...(current || DEFAULT_PRESENTATION_THEME),
    ...preset.theme,
    presetId: preset.id,
    transitionDirection: current?.transitionDirection || 'auto',
    transitionPreset: current?.transitionPreset || 'worship',
    smartMediaTransitions: current?.smartMediaTransitions ?? true,
    randomTransitionMode: current?.randomTransitionMode ?? false,
    reducedMotion: current?.reducedMotion ?? false,
  };
}

export function resolveFontStyle(
  fontFamily: ProjectorFontFamily | undefined,
  direction: 'rtl' | 'ltr' | 'auto'
): string {
  if (fontFamily === 'cairo') {
    return "'Cairo', 'Plus Jakarta Sans', system-ui, sans-serif";
  }
  if (fontFamily === 'jakarta') {
    return "'Plus Jakarta Sans', 'Cairo', system-ui, sans-serif";
  }
  if (fontFamily === 'classic-serif') {
    return direction === 'rtl'
      ? "'Amiri', Georgia, 'Times New Roman', serif"
      : "Georgia, 'Amiri', 'Times New Roman', serif";
  }
  return direction === 'rtl'
    ? "'Amiri', 'Cairo', serif"
    : "'Plus Jakarta Sans', 'Cairo', sans-serif";
}

export const TRANSITION_OPTIONS: Array<{
  id: TransitionType;
  labelAr: string;
  labelEn: string;
}> = SLIDE_TRANSITION_LIBRARY.map((item) => ({
  id: item.id,
  labelAr: item.nameAr,
  labelEn: item.nameEn,
}));

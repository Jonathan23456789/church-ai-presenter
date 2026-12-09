import type {
  PresentationSlide,
  PresentationTheme,
  SlideTransitionOverride,
  TransitionCategory,
  TransitionDirection,
  TransitionPresetId,
  TransitionType,
} from './types';

export const MIN_TRANSITION_DURATION_MS = 150;
export const MAX_TRANSITION_DURATION_MS = 2000;

export const EASE_EXPO_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const EASE_MATERIAL: [number, number, number, number] = [0.4, 0, 0.2, 1];

export type CanonicalTransitionType = Exclude<TransitionType, 'instant' | 'zoom'>;

export interface SlideTransitionDefinition {
  id: CanonicalTransitionType;
  category: TransitionCategory;
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  supportsDirection: boolean;
  defaultDirection: Exclude<TransitionDirection, 'auto'>;
  recommendedDurationMs: number;
  isInstant?: boolean;
  requiresVeil?: 'black' | 'white';
}

export const SLIDE_TRANSITION_LIBRARY: SlideTransitionDefinition[] = [
  // 1. Elegant
  {
    id: 'fade',
    category: 'elegant',
    nameEn: 'Fade',
    nameAr: 'تلاشي ناعم (Fade)',
    descriptionEn: 'Clean, distraction-free opacity fade ideal for scripture readings.',
    descriptionAr: 'تلاشي ناعم وهادئ مثالي لعرض الآيات الكتابية بدون تشتيت.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 350,
  },
  {
    id: 'crossfade',
    category: 'elegant',
    nameEn: 'Crossfade',
    nameAr: 'تلاشي متداخل (Crossfade)',
    descriptionEn: 'Previous slide blends smoothly into the next worship verse or chorus.',
    descriptionAr: 'تداخل انسيابي بين الشريحة السابقة والتالية لمقاطع الترانيم.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 500,
  },
  {
    id: 'dissolve',
    category: 'elegant',
    nameEn: 'Dissolve',
    nameAr: 'ذوبان سينمائي (Dissolve)',
    descriptionEn: 'Soft atmospheric dissolve tailored for photography and special backgrounds.',
    descriptionAr: 'ذوبان سينمائي ناعم مناسب للصور والخلفيات الروحية.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 650,
  },
  {
    id: 'fade-through-black',
    category: 'elegant',
    nameEn: 'Fade Through Black',
    nameAr: 'تلاشي عبر الأسود',
    descriptionEn: 'Gracefully fades out to black before revealing the incoming slide.',
    descriptionAr: 'تلاشي متدرج إلى الأسود ثم إظهار الشريحة الجديدة بهدوء.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 700,
    requiresVeil: 'black',
  },
  {
    id: 'fade-through-white',
    category: 'elegant',
    nameEn: 'Fade Through White',
    nameAr: 'تلاشي عبر الأبيض',
    descriptionEn: 'Luminous transition through soft white between special celebration slides.',
    descriptionAr: 'انتقال مضيء وأنيق عبر الأبيض للشرائح الاحتفالية.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 700,
    requiresVeil: 'white',
  },

  // 2. Motion
  {
    id: 'slide-left',
    category: 'motion',
    nameEn: 'Slide Left',
    nameAr: 'انزلاق لليسار',
    descriptionEn: 'Incoming slide glides smoothly from the right edge.',
    descriptionAr: 'دخول الشريحة الجديدة بانسيابية من اليمين نحو اليسار.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 450,
  },
  {
    id: 'slide-right',
    category: 'motion',
    nameEn: 'Slide Right',
    nameAr: 'انزلاق لليمين',
    descriptionEn: 'Incoming slide glides smoothly from the left edge.',
    descriptionAr: 'دخول الشريحة الجديدة بانسيابية من اليسار نحو اليمين.',
    supportsDirection: false,
    defaultDirection: 'right',
    recommendedDurationMs: 450,
  },
  {
    id: 'slide-up',
    category: 'motion',
    nameEn: 'Slide Up',
    nameAr: 'انزلاق للأعلى',
    descriptionEn: 'Incoming slide rises gently from the bottom edge.',
    descriptionAr: 'صعود الشريحة الجديدة بنعومة من الأسفل إلى الأعلى.',
    supportsDirection: false,
    defaultDirection: 'up',
    recommendedDurationMs: 450,
  },
  {
    id: 'slide-down',
    category: 'motion',
    nameEn: 'Slide Down',
    nameAr: 'انزلاق للأسفل',
    descriptionEn: 'Incoming slide descends smoothly from the top edge.',
    descriptionAr: 'نزول الشريحة الجديدة بهدوء من الأعلى إلى الأسفل.',
    supportsDirection: false,
    defaultDirection: 'down',
    recommendedDurationMs: 450,
  },
  {
    id: 'push',
    category: 'motion',
    nameEn: 'Push',
    nameAr: 'دفع متزامن (Push)',
    descriptionEn: 'New slide seamlessly pushes the outgoing slide off screen.',
    descriptionAr: 'الشريحة الجديدة تدفع الشريحة السابقة بسلاسة خارج الإطار.',
    supportsDirection: true,
    defaultDirection: 'left',
    recommendedDurationMs: 500,
  },
  {
    id: 'reveal',
    category: 'motion',
    nameEn: 'Reveal',
    nameAr: 'كشف تدريجي (Reveal)',
    descriptionEn: 'Unveils the next slide cleanly over the outgoing stage.',
    descriptionAr: 'كشف الشريحة التالية تدريجياً فوق الشريحة الحالية.',
    supportsDirection: true,
    defaultDirection: 'left',
    recommendedDurationMs: 550,
  },

  // 3. Cinematic
  {
    id: 'zoom-in',
    category: 'cinematic',
    nameEn: 'Zoom In',
    nameAr: 'تقريب سينمائي (Zoom In)',
    descriptionEn: 'Subtle forward camera depth as the new slide settles into focus.',
    descriptionAr: 'تقريب بصري هادئ يمنح الشريحة عمقاً سينمائياً.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 550,
  },
  {
    id: 'zoom-out',
    category: 'cinematic',
    nameEn: 'Zoom Out',
    nameAr: 'تبعيد سينمائي (Zoom Out)',
    descriptionEn: 'Refined wide-angle pull back into full composition.',
    descriptionAr: 'تراجع بصري ناعم يكشف الشريحة كاملة بهدوء.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 550,
  },
  {
    id: 'blur',
    category: 'cinematic',
    nameEn: 'Blur Transition',
    nameAr: 'ضبابية ناعمة (Blur)',
    descriptionEn: 'Previous slide softly defocuses as the next slide sharpens cleanly.',
    descriptionAr: 'تلاشي ضبابي ناعم للسابقة بينما تصفو الشريحة التالية بوضوح.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 600,
  },
  {
    id: 'smooth-scale',
    category: 'cinematic',
    nameEn: 'Smooth Scale',
    nameAr: 'تحجيم انسيابي (Smooth Scale)',
    descriptionEn: 'Balanced micro-scale paired with opacity for crisp readability.',
    descriptionAr: 'تدرج حجم طفيف مع شفافية ناعمة لقراءة مريحة ومستقرة.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 450,
  },
  {
    id: 'mask-reveal',
    category: 'cinematic',
    nameEn: 'Mask Reveal',
    nameAr: 'كشف دائري (Mask Reveal)',
    descriptionEn: 'Animated GPU radial mask expanding gently across the canvas.',
    descriptionAr: 'قناع بصري يتمدد بانسيابية من المنتصف لكشف الشريحة.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 650,
  },

  // 4. Special
  {
    id: 'none',
    category: 'special',
    nameEn: 'None (Instant)',
    nameAr: 'فوري (بدون انتقال)',
    descriptionEn: 'Immediate crisp cut with zero animation delay.',
    descriptionAr: 'تبديل فوري مباشر بدون أي تأخير حركي.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 0,
    isInstant: true,
  },
  {
    id: 'morph',
    category: 'special',
    nameEn: 'Morph',
    nameAr: 'تحول مترابط (Morph)',
    descriptionEn: 'Fluidly morphs matching titles, verse blocks, and references between slides.',
    descriptionAr: 'تحول ذكي مترابط بين العناوين ونصوص الشرائح المتوافقة.',
    supportsDirection: false,
    defaultDirection: 'left',
    recommendedDurationMs: 550,
  },
  {
    id: 'flip',
    category: 'special',
    nameEn: '3D Flip',
    nameAr: 'انقلاب ثلاثي الأبعاد (Flip)',
    descriptionEn: 'Subtle perspective card rotation without overshoot or bounce.',
    descriptionAr: 'انقلاب منظور ثلاثي الأبعاد متزن بدون اهتزاز.',
    supportsDirection: true,
    defaultDirection: 'left',
    recommendedDurationMs: 600,
  },
  {
    id: 'wipe',
    category: 'special',
    nameEn: 'Wipe',
    nameAr: 'مسح اتجاهي (Wipe)',
    descriptionEn: 'Smooth directional clip wipe synchronized across the projection stage.',
    descriptionAr: 'مسح خطي ناعم باتجاه قابل للتخصيص عبر شاشة العرض.',
    supportsDirection: true,
    defaultDirection: 'left',
    recommendedDurationMs: 500,
  },
];

export interface TransitionPresetDefinition {
  id: TransitionPresetId;
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  transitionType: CanonicalTransitionType;
  durationMs: number;
  direction: TransitionDirection;
  smartMediaTransitions: boolean;
}

export const TRANSITION_PRESETS: TransitionPresetDefinition[] = [
  {
    id: 'worship',
    nameEn: 'Worship Mode',
    nameAr: 'وضع التسبيح والترانيم',
    descriptionEn: 'Crossfade · 500ms · Gentle organic movement for hymn stanzas',
    descriptionAr: 'تلاشي متداخل · 500ms · حركة روحانية هادئة لكلمات الترانيم',
    transitionType: 'crossfade',
    durationMs: 500,
    direction: 'auto',
    smartMediaTransitions: true,
  },
  {
    id: 'bible',
    nameEn: 'Bible Mode',
    nameAr: 'وضع القراءات الكتابية',
    descriptionEn: 'Fade · 350ms · Clean, distraction-free scripture display',
    descriptionAr: 'تلاشي ناعم · 350ms · عرض صافٍ للآيات بدون أي تشتيت',
    transitionType: 'fade',
    durationMs: 350,
    direction: 'auto',
    smartMediaTransitions: true,
  },
  {
    id: 'presentation',
    nameEn: 'Presentation Mode',
    nameAr: 'وضع العروض التقديمية',
    descriptionEn: 'Smooth Slide · 450ms · Structured deck & announcement pacing',
    descriptionAr: 'انزلاق ناعم · 450ms · إيقاع احترافي لعروض PPTX والإعلانات',
    transitionType: 'slide-left',
    durationMs: 450,
    direction: 'left',
    smartMediaTransitions: true,
  },
  {
    id: 'cinematic',
    nameEn: 'Cinematic Mode',
    nameAr: 'الوضع السينمائي',
    descriptionEn: 'Dissolve · 700ms · Atmospheric depth for special worship visuals',
    descriptionAr: 'ذوبان سينمائي · 700ms · عمق بصري فخم للصور والافتتاحيات',
    transitionType: 'dissolve',
    durationMs: 700,
    direction: 'auto',
    smartMediaTransitions: true,
  },
  {
    id: 'minimal',
    nameEn: 'Minimal Mode',
    nameAr: 'الوضع السريع المختصر',
    descriptionEn: 'Subtle Fade · 200ms · Prioritizes instant readability & response',
    descriptionAr: 'تلاشي سريع · 200ms · يركز على السرعة الفائقة ووضوح القراءة',
    transitionType: 'fade',
    durationMs: 200,
    direction: 'auto',
    smartMediaTransitions: false,
  },
];

export function normalizeTransitionType(type?: TransitionType): CanonicalTransitionType {
  if (!type) return 'crossfade';
  if (type === 'instant') return 'none';
  if (type === 'zoom') return 'zoom-in';
  const found = SLIDE_TRANSITION_LIBRARY.find((t) => t.id === type);
  return found ? found.id : 'crossfade';
}

export function getTransitionDefinition(type?: TransitionType): SlideTransitionDefinition {
  const canonical = normalizeTransitionType(type);
  return (
    SLIDE_TRANSITION_LIBRARY.find((t) => t.id === canonical) ||
    SLIDE_TRANSITION_LIBRARY[1]
  );
}

export function getTransitionPreset(id: TransitionPresetId): TransitionPresetDefinition {
  return TRANSITION_PRESETS.find((p) => p.id === id) || TRANSITION_PRESETS[0];
}

export function clampTransitionDurationMs(
  durationMs: number | undefined,
  type?: TransitionType
): number {
  const canonical = normalizeTransitionType(type);
  if (canonical === 'none') return 0;
  const fallback = getTransitionDefinition(canonical).recommendedDurationMs || 450;
  const raw = typeof durationMs === 'number' && Number.isFinite(durationMs) ? durationMs : fallback;
  return Math.max(MIN_TRANSITION_DURATION_MS, Math.min(MAX_TRANSITION_DURATION_MS, Math.round(raw)));
}

export function applyTransitionPreset(
  current: PresentationTheme,
  presetId: TransitionPresetId
): PresentationTheme {
  const preset = getTransitionPreset(presetId);
  return {
    ...current,
    transitionPreset: preset.id,
    transitionType: preset.transitionType,
    fadeDurationMs: preset.durationMs,
    transitionDirection: preset.direction,
    smartMediaTransitions: preset.smartMediaTransitions,
    randomTransitionMode: false,
  };
}

/**
 * Curated smooth random transition pool (excludes jarring cuts or blinding white flashes).
 */
const RANDOM_POOL_GENERAL: CanonicalTransitionType[] = [
  'crossfade',
  'fade',
  'dissolve',
  'smooth-scale',
  'zoom-in',
  'blur',
  'slide-left',
  'reveal',
];

const RANDOM_POOL_TEXT: CanonicalTransitionType[] = [
  'crossfade',
  'fade',
  'smooth-scale',
  'blur',
  'dissolve',
];

const RANDOM_POOL_MEDIA: CanonicalTransitionType[] = [
  'dissolve',
  'zoom-in',
  'zoom-out',
  'mask-reveal',
  'wipe',
  'smooth-scale',
];

function deterministicHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Intelligent media-specific default transition selector.
 * Keeps worship hymns smooth, Bible distraction-free, images cinematic, and video/audio flash-free.
 */
export function resolveSmartMediaTransitionType(
  itemType: PresentationSlide['itemType'] | undefined,
  fallbackType: CanonicalTransitionType
): CanonicalTransitionType {
  switch (itemType) {
    case 'hymn':
      // Worship hymns favor crossfade, fade, dissolve, smooth-scale, morph
      if (
        fallbackType === 'crossfade' ||
        fallbackType === 'fade' ||
        fallbackType === 'dissolve' ||
        fallbackType === 'smooth-scale' ||
        fallbackType === 'morph'
      ) {
        return fallbackType;
      }
      return 'crossfade';
    case 'bible':
      // Bible verses stay calm and legible
      if (fallbackType === 'none' || fallbackType === 'fade' || fallbackType === 'crossfade') {
        return fallbackType;
      }
      return 'fade';
    case 'image':
      // Images shine with dissolve, zoom-in/out, mask-reveal, or wipe
      if (
        fallbackType === 'dissolve' ||
        fallbackType === 'zoom-in' ||
        fallbackType === 'zoom-out' ||
        fallbackType === 'mask-reveal' ||
        fallbackType === 'wipe'
      ) {
        return fallbackType;
      }
      return 'dissolve';
    case 'video':
      // Video should start cleanly without blinding black/white flashes or 3D distortion
      return 'fade';
    case 'audio':
      // Background/worship audio visuals crossfade without interrupting playback
      return 'crossfade';
    case 'pptx_slide':
      // PowerPoint decks preserve exact slide layout; allow slide, wipe, fade, smooth-scale, push
      if (
        fallbackType === 'slide-left' ||
        fallbackType === 'slide-right' ||
        fallbackType === 'push' ||
        fallbackType === 'wipe' ||
        fallbackType === 'reveal' ||
        fallbackType === 'smooth-scale' ||
        fallbackType === 'fade' ||
        fallbackType === 'none'
      ) {
        return fallbackType;
      }
      return 'smooth-scale';
    default:
      return fallbackType;
  }
}

export interface EffectiveTransitionConfig {
  type: CanonicalTransitionType;
  category: TransitionCategory;
  durationMs: number;
  durationSec: number;
  direction: Exclude<TransitionDirection, 'auto'>;
  easing: [number, number, number, number];
  source: 'reduced-motion' | 'per-slide' | 'random' | 'smart-media' | 'theme';
  reducedMotionApplied: boolean;
  veilColor: '#000000' | '#FFFFFF' | null;
  useMorphLayout: boolean;
}

export function resolveEffectiveTransition(params: {
  slide?: PresentationSlide;
  theme: PresentationTheme;
  systemReducedMotion?: boolean;
  compact?: boolean;
  navigationDelta?: number;
  randomSeed?: string;
}): EffectiveTransitionConfig {
  const {
    slide,
    theme,
    systemReducedMotion = false,
    compact = false,
    navigationDelta = 1,
    randomSeed,
  } = params;

  const isReducedMotion = Boolean(theme.reducedMotion || systemReducedMotion);
  const autoDir: Exclude<TransitionDirection, 'auto'> =
    navigationDelta < 0
      ? slide?.direction === 'rtl'
        ? 'left'
        : 'right'
      : slide?.direction === 'rtl'
      ? 'right'
      : 'left';

  if (isReducedMotion) {
    return {
      type: theme.transitionType === 'none' || theme.transitionType === 'instant' ? 'none' : 'fade',
      category: 'elegant',
      durationMs: theme.transitionType === 'none' || theme.transitionType === 'instant' ? 0 : 150,
      durationSec: theme.transitionType === 'none' || theme.transitionType === 'instant' ? 0 : 0.15,
      direction: autoDir,
      easing: EASE_MATERIAL,
      source: 'reduced-motion',
      reducedMotionApplied: true,
      veilColor: null,
      useMorphLayout: false,
    };
  }

  // Compact operator preview monitors stay snappy (<= 160ms fade)
  if (compact) {
    return {
      type: 'fade',
      category: 'elegant',
      durationMs: 150,
      durationSec: 0.15,
      direction: autoDir,
      easing: EASE_MATERIAL,
      source: 'theme',
      reducedMotionApplied: false,
      veilColor: null,
      useMorphLayout: false,
    };
  }

  const override: SlideTransitionOverride | undefined = slide?.transitionOverride;
  let chosenType: CanonicalTransitionType;
  let rawDurationMs: number | undefined = theme.fadeDurationMs;
  let chosenDirPref: TransitionDirection | undefined = theme.transitionDirection;
  let source: EffectiveTransitionConfig['source'] = 'theme';

  if (override) {
    chosenType = normalizeTransitionType(override.type);
    if (typeof override.durationMs === 'number') {
      rawDurationMs = override.durationMs;
    }
    if (override.direction) {
      chosenDirPref = override.direction;
    }
    source = 'per-slide';
  } else if (theme.randomTransitionMode) {
    const pool =
      slide?.itemType === 'image' || slide?.itemType === 'pptx_slide'
        ? RANDOM_POOL_MEDIA
        : slide?.itemType === 'bible' || slide?.itemType === 'hymn'
        ? RANDOM_POOL_TEXT
        : RANDOM_POOL_GENERAL;
    const hash = deterministicHash(`${randomSeed || slide?.id || 'default'}`);
    chosenType = pool[hash % pool.length];
    source = 'random';
  } else if (theme.smartMediaTransitions) {
    const baseType = normalizeTransitionType(theme.transitionType);
    chosenType = resolveSmartMediaTransitionType(slide?.itemType, baseType);
    source = chosenType !== baseType ? 'smart-media' : 'theme';
  } else {
    chosenType = normalizeTransitionType(theme.transitionType);
    source = 'theme';
  }

  // Flip directional slide-left/right cleanly when going Backward if direction was auto-oriented
  if (navigationDelta < 0 && source !== 'per-slide') {
    if (chosenType === 'slide-left') chosenType = 'slide-right';
    else if (chosenType === 'slide-right') chosenType = 'slide-left';
    else if (chosenType === 'slide-up') chosenType = 'slide-down';
    else if (chosenType === 'slide-down') chosenType = 'slide-up';
  }

  const def = getTransitionDefinition(chosenType);
  const durationMs = clampTransitionDurationMs(rawDurationMs, chosenType);
  const resolvedDirection: Exclude<TransitionDirection, 'auto'> =
    chosenDirPref && chosenDirPref !== 'auto'
      ? chosenDirPref
      : def.supportsDirection
      ? autoDir
      : def.defaultDirection;

  const veilColor =
    chosenType === 'fade-through-black'
      ? '#000000'
      : chosenType === 'fade-through-white'
      ? '#FFFFFF'
      : null;

  return {
    type: chosenType,
    category: def.category,
    durationMs,
    durationSec: durationMs / 1000,
    direction: resolvedDirection,
    easing: def.category === 'motion' || def.category === 'cinematic' ? EASE_EXPO_OUT : EASE_MATERIAL,
    source,
    reducedMotionApplied: false,
    veilColor,
    useMorphLayout: chosenType === 'morph',
  };
}

export interface MotionVariantSpec {
  initial: Record<string, string | number>;
  animate: Record<string, string | number>;
  exit: Record<string, string | number>;
  transition: {
    duration: number;
    ease: [number, number, number, number];
    times?: number[];
  };
  perspective?: number;
  preserveOutgoingDuringEnter?: boolean;
}

function getDirectionalVector(direction: Exclude<TransitionDirection, 'auto'>): {
  xIn: string;
  xOut: string;
  yIn: string;
  yOut: string;
  clipClosed: string;
} {
  switch (direction) {
    case 'right':
      return {
        xIn: '-100%',
        xOut: '100%',
        yIn: '0%',
        yOut: '0%',
        clipClosed: 'inset(0% 100% 0% 0%)',
      };
    case 'up':
      return {
        xIn: '0%',
        xOut: '0%',
        yIn: '100%',
        yOut: '-100%',
        clipClosed: 'inset(100% 0% 0% 0%)',
      };
    case 'down':
      return {
        xIn: '0%',
        xOut: '0%',
        yIn: '-100%',
        yOut: '100%',
        clipClosed: 'inset(0% 0% 100% 0%)',
      };
    case 'left':
    default:
      return {
        xIn: '100%',
        xOut: '-100%',
        yIn: '0%',
        yOut: '0%',
        clipClosed: 'inset(0% 0% 0% 100%)',
      };
  }
}

/**
 * Generates strictly GPU-composited Framer Motion properties (`transform`, `opacity`, `filter`, `clipPath`).
 */
export function getTransitionAnimationSpec(config: EffectiveTransitionConfig): MotionVariantSpec {
  const { type, durationSec, easing, direction } = config;
  const vec = getDirectionalVector(direction);

  if (type === 'none' || durationSec <= 0) {
    return {
      initial: { opacity: 1 },
      animate: { opacity: 1 },
      exit: { opacity: 0 },
      transition: { duration: 0, ease: EASE_MATERIAL },
    };
  }

  switch (type) {
    case 'fade':
      return {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'crossfade':
      return {
        initial: { opacity: 0, scale: 0.992 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 1.006 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'dissolve':
      return {
        initial: { opacity: 0, filter: 'blur(3px)', scale: 0.99 },
        animate: { opacity: 1, filter: 'blur(0px)', scale: 1 },
        exit: { opacity: 0, filter: 'blur(3px)', scale: 1.01 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'fade-through-black':
    case 'fade-through-white':
      // Outgoing disappears neatly at midpoint while stage veil covers the cut, incoming emerges cleanly
      return {
        initial: { opacity: 0 },
        animate: { opacity: [0, 0, 1] as unknown as number },
        exit: { opacity: [1, 0, 0] as unknown as number },
        transition: { duration: durationSec, ease: EASE_MATERIAL, times: [0, 0.5, 1] },
      };

    case 'slide-left':
      return {
        initial: { x: '100%', opacity: 0.9 },
        animate: { x: '0%', opacity: 1 },
        exit: { x: '-28%', opacity: 0 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'slide-right':
      return {
        initial: { x: '-100%', opacity: 0.9 },
        animate: { x: '0%', opacity: 1 },
        exit: { x: '28%', opacity: 0 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'slide-up':
      return {
        initial: { y: '100%', opacity: 0.9 },
        animate: { y: '0%', opacity: 1 },
        exit: { y: '-25%', opacity: 0 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'slide-down':
      return {
        initial: { y: '-100%', opacity: 0.9 },
        animate: { y: '0%', opacity: 1 },
        exit: { y: '25%', opacity: 0 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'push':
      return {
        initial: { x: vec.xIn, y: vec.yIn, opacity: 1 },
        animate: { x: '0%', y: '0%', opacity: 1 },
        exit: { x: vec.xOut, y: vec.yOut, opacity: 1 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'reveal':
      return {
        initial: { clipPath: vec.clipClosed, opacity: 0.95 },
        animate: { clipPath: 'inset(0% 0% 0% 0%)', opacity: 1 },
        exit: { opacity: 0.92, scale: 0.99 },
        transition: { duration: durationSec, ease: easing },
        preserveOutgoingDuringEnter: true,
      };

    case 'zoom-in':
      return {
        initial: { opacity: 0, scale: 0.9 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 1.08 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'zoom-out':
      return {
        initial: { opacity: 0, scale: 1.1 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 0.92 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'blur':
      return {
        initial: { opacity: 0, filter: 'blur(14px)', scale: 1.02 },
        animate: { opacity: 1, filter: 'blur(0px)', scale: 1 },
        exit: { opacity: 0, filter: 'blur(14px)', scale: 0.98 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'smooth-scale':
      return {
        initial: { opacity: 0, scale: 0.96 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 1.03 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'mask-reveal':
      return {
        initial: { clipPath: 'circle(0% at 50% 50%)', opacity: 0.9 },
        animate: { clipPath: 'circle(150% at 50% 50%)', opacity: 1 },
        exit: { opacity: 0.96 },
        transition: { duration: durationSec, ease: easing },
        preserveOutgoingDuringEnter: true,
      };

    case 'morph':
      return {
        initial: { opacity: 0, scale: 0.985 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 1.01 },
        transition: { duration: durationSec, ease: easing },
      };

    case 'flip':
      if (direction === 'up' || direction === 'down') {
        return {
          initial: { opacity: 0, rotateX: direction === 'up' ? -72 : 72, scale: 0.96 },
          animate: { opacity: 1, rotateX: 0, scale: 1 },
          exit: { opacity: 0, rotateX: direction === 'up' ? 72 : -72, scale: 0.96 },
          transition: { duration: durationSec, ease: easing },
          perspective: 1400,
        };
      }
      return {
        initial: { opacity: 0, rotateY: direction === 'right' ? -72 : 72, scale: 0.96 },
        animate: { opacity: 1, rotateY: 0, scale: 1 },
        exit: { opacity: 0, rotateY: direction === 'right' ? 72 : -72, scale: 0.96 },
        transition: { duration: durationSec, ease: easing },
        perspective: 1400,
      };

    case 'wipe':
      return {
        initial: { clipPath: vec.clipClosed, opacity: 1 },
        animate: { clipPath: 'inset(0% 0% 0% 0%)', opacity: 1 },
        exit: { opacity: 0.98 },
        transition: { duration: durationSec, ease: easing },
        preserveOutgoingDuringEnter: true,
      };

    default:
      return {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
        transition: { duration: durationSec, ease: EASE_MATERIAL },
      };
  }
}

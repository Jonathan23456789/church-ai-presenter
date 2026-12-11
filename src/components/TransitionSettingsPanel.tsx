import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Compass,
  Eye,
  Film,
  Layers,
  Play,
  RotateCcw,
  Shuffle,
  Sliders,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  MAX_TRANSITION_DURATION_MS,
  MIN_TRANSITION_DURATION_MS,
  SLIDE_TRANSITION_LIBRARY,
  TRANSITION_PRESETS,
  clampTransitionDurationMs,
  getTransitionAnimationSpec,
  getTransitionDefinition,
  normalizeTransitionType,
  resolveEffectiveTransition,
  type CanonicalTransitionType,
} from '../shared/slideTransitions';
import type {
  PresentationState,
  SlideTransitionOverride,
  TransitionCategory,
  TransitionDirection,
  TransitionPresetId,
  TransitionType,
  UILanguage,
} from '../shared/types';

interface TransitionSettingsPanelProps {
  lang: UILanguage;
  state: PresentationState;
  onUpdateControls: (updates: Record<string, unknown>) => void;
  onSetSlideTransition: (
    scope: 'live' | 'preview',
    slideIndex: number,
    override: SlideTransitionOverride | null
  ) => void;
  onClearAllSlideTransitions: (scope: 'live' | 'preview' | 'all') => void;
}

const SAMPLE_SLIDES = [
  {
    id: 'sample-hymn',
    itemType: 'hymn' as const,
    labelEn: 'Worship Hymn Sample',
    labelAr: 'نموذج ترنيمة',
    title: 'عظيمة هي أعمالك يا رب',
    subtitle: 'القرار · ترنيمة تسبيح',
    body: 'عظيمة هي أعمالك يا رب\nتستحق كل المجد والكرامة إلى الأبد',
    reference: 'مكتبة الترانيم · 1/4',
    direction: 'rtl' as const,
    accent: '#D6B56D',
    bgGrad: 'linear-gradient(135deg, #0D1526 0%, #192642 100%)',
  },
  {
    id: 'sample-bible',
    itemType: 'bible' as const,
    labelEn: 'Bible Verse Sample',
    labelAr: 'نموذج آية كتابية',
    title: 'يوحنا ٣ : ١٦',
    subtitle: 'الكتاب المقدس — فانديك (SVD)',
    body: '«لأَنَّهُ هكَذَا أَحَبَّ اللهُ الْعَالَمَ حَتَّى بَذَلَ ابْنَهُ الْوَحِيدَ، لِكَيْ لاَ يَهْلِكَ كُلُّ مَنْ يُؤْمِنُ بِهِ، بَلْ تَكُونُ لَهُ الْحَيَاةُ الأَبَدِيَّةُ.»',
    reference: 'يوحنا 3:16 · SVD',
    direction: 'rtl' as const,
    accent: '#93C5FD',
    bgGrad: 'linear-gradient(135deg, #0E1722 0%, #1D2D3E 100%)',
  },
  {
    id: 'sample-media',
    itemType: 'image' as const,
    labelEn: 'Image / Announcement Sample',
    labelAr: 'نموذج صورة / إعلان',
    title: 'Sunday Worship Service',
    subtitle: 'Welcome to Our Sanctuary',
    body: 'Join us this Friday at 7:00 PM for Prayer & Praise Night',
    reference: 'Announcements · Slide 1',
    direction: 'ltr' as const,
    accent: '#F5D076',
    bgGrad: 'linear-gradient(135deg, #1E1610 0%, #3A2A1A 100%)',
  },
];

const CATEGORY_TABS: Array<{
  id: 'all' | TransitionCategory;
  nameEn: string;
  nameAr: string;
}> = [
  { id: 'all', nameEn: 'All (20)', nameAr: 'الكل (20)' },
  { id: 'elegant', nameEn: 'Elegant (5)', nameAr: 'أنيق وهادئ (5)' },
  { id: 'motion', nameEn: 'Motion (6)', nameAr: 'حركي (6)' },
  { id: 'cinematic', nameEn: 'Cinematic (5)', nameAr: 'سينمائي (5)' },
  { id: 'special', nameEn: 'Special (4)', nameAr: 'خاص (4)' },
];

const DIRECTION_OPTIONS: Array<{
  id: TransitionDirection;
  nameEn: string;
  nameAr: string;
}> = [
  { id: 'auto', nameEn: 'Auto', nameAr: 'تلقائي' },
  { id: 'left', nameEn: 'Left', nameAr: 'لليسار' },
  { id: 'right', nameEn: 'Right', nameAr: 'لليمين' },
  { id: 'up', nameEn: 'Up', nameAr: 'للأعلى' },
  { id: 'down', nameEn: 'Down', nameAr: 'للأسفل' },
];

export const TransitionSettingsPanel: React.FC<TransitionSettingsPanelProps> = ({
  lang,
  state,
  onUpdateControls,
  onSetSlideTransition,
  onClearAllSlideTransitions,
}) => {
  const [selectedType, setSelectedType] = useState<CanonicalTransitionType>(
    normalizeTransitionType(state.theme.transitionType)
  );
  const [durationMs, setDurationMs] = useState<number>(
    clampTransitionDurationMs(state.theme.fadeDurationMs, state.theme.transitionType)
  );
  const [direction, setDirection] = useState<TransitionDirection>(
    state.theme.transitionDirection || 'auto'
  );
  const [categoryFilter, setCategoryFilter] = useState<'all' | TransitionCategory>('all');
  const [sampleIndex, setSampleIndex] = useState<number>(0);
  const [previewNonce, setPreviewNonce] = useState<number>(0);
  const [hoveredCard, setHoveredCard] = useState<CanonicalTransitionType | null>(null);
  const [slideDeckScope, setSlideDeckScope] = useState<'live' | 'preview'>(
    state.preview && state.preview.slides.length > 0 ? 'preview' : 'live'
  );
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  // Sync draft controls when external theme preset changes
  useEffect(() => {
    setSelectedType(normalizeTransitionType(state.theme.transitionType));
    setDurationMs(clampTransitionDurationMs(state.theme.fadeDurationMs, state.theme.transitionType));
    setDirection(state.theme.transitionDirection || 'auto');
  }, [state.theme.transitionType, state.theme.fadeDurationMs, state.theme.transitionDirection]);

  const showToast = (msg: string) => {
    setStatusFeedback(msg);
    window.setTimeout(() => {
      setStatusFeedback((prev) => (prev === msg ? null : prev));
    }, 2400);
  };

  const triggerPreview = (overrideType?: CanonicalTransitionType, overrideDur?: number) => {
    if (overrideType) {
      setSelectedType(overrideType);
      if (typeof overrideDur === 'number') {
        setDurationMs(overrideDur);
      } else {
        const def = getTransitionDefinition(overrideType);
        if (overrideType === 'none') {
          setDurationMs(0);
        } else if (durationMs === 0) {
          setDurationMs(def.recommendedDurationMs || 450);
        }
      }
    }
    setSampleIndex((i) => (i + 1) % SAMPLE_SLIDES.length);
    setPreviewNonce((n) => n + 1);
  };

  const activeSample = SAMPLE_SLIDES[sampleIndex];
  const previewConfig = useMemo(
    () =>
      resolveEffectiveTransition({
        slide: {
          id: `${activeSample.id}-${previewNonce}`,
          itemType: activeSample.itemType,
          title: activeSample.title,
          subtitle: activeSample.subtitle,
          body: activeSample.body,
          reference: activeSample.reference,
          direction: activeSample.direction,
        },
        theme: {
          ...state.theme,
          transitionType: selectedType,
          fadeDurationMs: durationMs,
          transitionDirection: direction,
          smartMediaTransitions: false, // Preview exact selected transition directly
          randomTransitionMode: false,
        },
        compact: false,
        navigationDelta: 1,
      }),
    [activeSample, previewNonce, state.theme, selectedType, durationMs, direction]
  );

  const previewAnim = useMemo(() => getTransitionAnimationSpec(previewConfig), [previewConfig]);

  const filteredTransitions = useMemo(() => {
    if (categoryFilter === 'all') return SLIDE_TRANSITION_LIBRARY;
    return SLIDE_TRANSITION_LIBRARY.filter((t) => t.category === categoryFilter);
  }, [categoryFilter]);

  const activeDef = getTransitionDefinition(selectedType);
  const deckSlides =
    slideDeckScope === 'preview' && state.preview ? state.preview.slides : state.slides;
  const deckSlideIndex =
    slideDeckScope === 'preview' && state.preview
      ? state.preview.currentSlideIndex
      : state.currentSlideIndex;
  const currentTargetSlide = deckSlides[deckSlideIndex];

  const handleApplyPreset = (presetId: TransitionPresetId) => {
    const preset = TRANSITION_PRESETS.find((p) => p.id === presetId);
    onUpdateControls({ transitionPreset: presetId });
    if (preset) {
      setSelectedType(preset.transitionType);
      setDurationMs(preset.durationMs);
      setDirection(preset.direction);
      triggerPreview(preset.transitionType, preset.durationMs);
      showToast(
        lang === 'ar'
          ? `تم تفعيل ${preset.nameAr}`
          : `Activated ${preset.nameEn}`
      );
    }
  };

  const handleApplyAllSlides = () => {
    const normalizedDuration =
      selectedType === 'none'
        ? 0
        : clampTransitionDurationMs(durationMs, selectedType);
    onUpdateControls({
      theme: {
        transitionType: selectedType,
        fadeDurationMs: normalizedDuration,
        transitionDirection: direction,
        transitionPreset: 'custom',
      },
    });
    showToast(
      lang === 'ar'
        ? `تم تطبيق "${activeDef.nameAr}" على جميع الشرائح`
        : `Applied "${activeDef.nameEn}" globally to all slides`
    );
  };

  const handleApplyCurrentSlide = () => {
    if (!currentTargetSlide) return;
    const normalizedDuration =
      selectedType === 'none'
        ? 0
        : clampTransitionDurationMs(durationMs, selectedType);
    onSetSlideTransition(slideDeckScope, deckSlideIndex, {
      type: selectedType,
      durationMs: normalizedDuration,
      direction,
    });
    showToast(
      lang === 'ar'
        ? `تم تخصيص "${activeDef.nameAr}" للشريحة #${deckSlideIndex + 1}`
        : `Assigned "${activeDef.nameEn}" to Slide #${deckSlideIndex + 1}`
    );
  };

  return (
    <div className="space-y-6" data-testid="transition-settings-panel">
      {/* 1. 5 Intelligent Transition Presets */}
      <section className="studio-surface rounded-2xl p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wand2 className="w-4 h-4 text-[var(--accent-primary)]" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              {lang === 'ar'
                ? 'أوضاع الانتقالات الذكية (5 قوالب احترافية)'
                : 'Intelligent Transition Presets (5 Modes)'}
            </h2>
          </div>
          {statusFeedback && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--semantic-success)]">
              <Check className="w-3.5 h-3.5" />
              {statusFeedback}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {TRANSITION_PRESETS.map((preset) => {
            const isActive = state.theme.transitionPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`transition-preset-${preset.id}`}
                onClick={() => handleApplyPreset(preset.id)}
                className={`p-3.5 rounded-xl border text-start transition-colors flex flex-col justify-between gap-2 ${
                  isActive
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/30'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {lang === 'ar' ? preset.nameAr : preset.nameEn}
                  </span>
                  <span className="text-[11px] font-mono-tabular font-semibold text-[var(--accent-primary)] shrink-0">
                    {preset.durationMs}ms
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                  {lang === 'ar' ? preset.descriptionAr : preset.descriptionEn}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Interactive Preview Stage + Timing/Scope Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Transition Preview Stage (6 cols) */}
        <section className="lg:col-span-6 studio-surface rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {lang === 'ar' ? 'معاينة حية للانتقال قبل التطبيق' : 'Interactive Transition Preview'}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {lang === 'ar' ? activeDef.nameAr : activeDef.nameEn} ·{' '}
                <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                  {selectedType === 'none' ? '0ms' : `${durationMs}ms`}
                </span>
              </p>
            </div>
            <button
              type="button"
              data-testid="preview-transition-btn"
              onClick={() => triggerPreview()}
              className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-lg whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'معاينة الانتقال' : 'Preview Transition'}</span>
            </button>
          </div>

          {/* 16:9 Live Animated Sample Stage — kept high-contrast dark in both Light & Dark UI */}
          <div
            data-testid="transition-preview-stage"
            data-preview-type={previewConfig.type}
            onClick={() => triggerPreview()}
            className="relative aspect-video w-full rounded-xl overflow-hidden border border-[var(--border-strong)] bg-[#0B0D10] cursor-pointer select-none shadow-[var(--shadow-sm)]"
            style={{
              perspective: previewAnim.perspective ? `${previewAnim.perspective}px` : undefined,
            }}
          >
            <AnimatePresence mode={previewConfig.useMorphLayout ? 'popLayout' : 'sync'} initial={false}>
              <motion.div
                key={`${activeSample.id}-${previewNonce}`}
                initial={previewAnim.initial}
                animate={previewAnim.animate}
                exit={previewAnim.exit}
                transition={previewAnim.transition}
                style={{
                  background: activeSample.bgGrad,
                  willChange: 'transform, opacity, filter, clip-path',
                  backfaceVisibility: previewAnim.perspective ? 'hidden' : undefined,
                  transformStyle: previewAnim.perspective ? 'preserve-3d' : undefined,
                }}
                dir={activeSample.direction}
                className="absolute inset-0 w-full h-full flex flex-col justify-between p-5"
              >
                <div className="flex-1 flex flex-col items-center justify-center text-center px-3">
                  <motion.div
                    layout={previewConfig.useMorphLayout ? 'position' : false}
                    layoutId={previewConfig.useMorphLayout ? 'preview-morph-sub' : undefined}
                    className="text-xs font-semibold mb-1.5"
                    style={{ color: activeSample.accent }}
                  >
                    {activeSample.subtitle}
                  </motion.div>
                  <motion.div
                    layout={previewConfig.useMorphLayout ? 'position' : false}
                    layoutId={previewConfig.useMorphLayout ? 'preview-morph-body' : undefined}
                    className="text-base sm:text-lg font-semibold text-slate-100 whitespace-pre-line leading-relaxed max-w-md"
                  >
                    {activeSample.body}
                  </motion.div>
                </div>

                <motion.div
                  layout={previewConfig.useMorphLayout ? 'position' : false}
                  layoutId={previewConfig.useMorphLayout ? 'preview-morph-ref' : undefined}
                  className="pt-2 border-t border-white/15 flex items-center justify-between text-[11px] text-slate-300"
                >
                  <span>{activeSample.reference}</span>
                  <span style={{ color: activeSample.accent }}>
                    {lang === 'ar' ? activeSample.labelAr : activeSample.labelEn}
                  </span>
                </motion.div>
              </motion.div>
            </AnimatePresence>

            {previewConfig.veilColor && previewConfig.durationSec > 0 && previewNonce > 0 && (
              <motion.div
                key={`preview-veil-${previewNonce}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 1, 0] }}
                transition={{
                  duration: previewConfig.durationSec,
                  times: [0, 0.5, 1],
                  ease: 'easeInOut',
                }}
                className="absolute inset-0 z-20 pointer-events-none"
                style={{ backgroundColor: previewConfig.veilColor }}
              />
            )}
          </div>

          <p className="text-xs text-[var(--text-secondary)]">
            {lang === 'ar' ? activeDef.descriptionAr : activeDef.descriptionEn}
          </p>
        </section>

        {/* Right: Precision Controls & Scope Application (6 cols) */}
        <section className="lg:col-span-6 studio-surface rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {lang === 'ar' ? 'إعدادات التوقيت والاتجاه والتطبيق' : 'Timing, Direction & Scope Controls'}
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {lang === 'ar' ? 'الانتقال الافتراضي المختار' : 'Selected Transition'}
              </label>
              <select
                value={selectedType}
                onChange={(e) => {
                  const next = normalizeTransitionType(e.target.value as TransitionType);
                  setSelectedType(next);
                  const def = getTransitionDefinition(next);
                  const nextDur = next === 'none' ? 0 : def.recommendedDurationMs;
                  setDurationMs(nextDur);
                  triggerPreview(next, nextDur);
                }}
                aria-label="Selected transition type"
                className="w-full h-9 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              >
                {SLIDE_TRANSITION_LIBRARY.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {lang === 'ar' ? tr.nameAr : tr.nameEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {lang === 'ar' ? 'اتجاه الحركة' : 'Direction'}
              </label>
              <div className="flex items-center gap-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg p-1 h-9">
                {DIRECTION_OPTIONS.map((dirOpt) => (
                  <button
                    key={dirOpt.id}
                    type="button"
                    data-testid={`transition-dir-${dirOpt.id}`}
                    onClick={() => {
                      setDirection(dirOpt.id);
                      setPreviewNonce((n) => n + 1);
                    }}
                    className={`flex-1 h-full rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                      direction === dirOpt.id
                        ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {lang === 'ar' ? dirOpt.nameAr : dirOpt.nameEn}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Duration Slider 150ms - 2000ms */}
          <div>
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] mb-1.5">
              <span>{lang === 'ar' ? 'مدة الانتقال (150ms – 2000ms)' : 'Transition Duration (150ms – 2000ms)'}</span>
              <span className="font-mono-tabular font-semibold text-[var(--accent-primary)]" data-testid="transition-duration-value">
                {selectedType === 'none' ? (lang === 'ar' ? '0ms (فوري)' : '0ms (Instant)') : `${durationMs}ms`}
              </span>
            </div>
            <input
              type="range"
              data-testid="transition-duration-slider"
              min={MIN_TRANSITION_DURATION_MS}
              max={MAX_TRANSITION_DURATION_MS}
              step={50}
              disabled={selectedType === 'none'}
              value={selectedType === 'none' ? MIN_TRANSITION_DURATION_MS : durationMs}
              onChange={(e) => setDurationMs(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)] disabled:opacity-40"
            />
          </div>

          {/* Intelligent Behaviors & Accessibility */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
            <label className="flex items-start gap-2 p-2.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] cursor-pointer hover:border-[var(--border-strong)] transition-colors">
              <input
                type="checkbox"
                data-testid="toggle-smart-media-transitions"
                checked={state.theme.smartMediaTransitions !== false}
                onChange={(e) =>
                  onUpdateControls({ theme: { smartMediaTransitions: e.target.checked } })
                }
                className="mt-0.5 w-3.5 h-3.5 accent-[var(--accent-primary)]"
              />
              <span className="text-xs text-[var(--text-primary)] leading-snug">
                <span className="font-medium block">
                  {lang === 'ar' ? 'تكيّف ذكي حسب الوسيط' : 'Smart Media Rules'}
                </span>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  {lang === 'ar' ? 'تخصيص ذكي للآيات والترانيم والصور' : 'Auto tune per slide type'}
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2 p-2.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] cursor-pointer hover:border-[var(--border-strong)] transition-colors">
              <input
                type="checkbox"
                data-testid="toggle-random-transitions"
                checked={Boolean(state.theme.randomTransitionMode)}
                onChange={(e) =>
                  onUpdateControls({ theme: { randomTransitionMode: e.target.checked } })
                }
                className="mt-0.5 w-3.5 h-3.5 accent-[var(--accent-primary)]"
              />
              <span className="text-xs text-[var(--text-primary)] leading-snug">
                <span className="font-medium inline-flex items-center gap-1">
                  <Shuffle className="w-3 h-3 text-[var(--accent-primary)]" />
                  {lang === 'ar' ? 'تنقل عشوائي متوازن' : 'Random Mode'}
                </span>
                <span className="text-[11px] text-[var(--text-secondary)] block">
                  {lang === 'ar' ? 'تنويع هادئ بين الشرائح' : 'Smooth curated variety'}
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2 p-2.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] cursor-pointer hover:border-[var(--border-strong)] transition-colors">
              <input
                type="checkbox"
                data-testid="toggle-reduced-motion"
                checked={Boolean(state.theme.reducedMotion)}
                onChange={(e) =>
                  onUpdateControls({ theme: { reducedMotion: e.target.checked } })
                }
                className="mt-0.5 w-3.5 h-3.5 accent-[var(--accent-primary)]"
              />
              <span className="text-xs text-[var(--text-primary)] leading-snug">
                <span className="font-medium block">
                  {lang === 'ar' ? 'تقليل الحركة (Accessibility)' : 'Reduced Motion'}
                </span>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  {lang === 'ar' ? 'تلاشي خفيف لراحة العين' : 'Safe gentle fade only'}
                </span>
              </span>
            </label>
          </div>

          {/* Global vs Individual Slide Apply Actions */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              data-testid="apply-transition-all-btn"
              onClick={handleApplyAllSlides}
              className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs rounded-lg whitespace-nowrap shrink-0"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'تطبيق على جميع الشرائح' : 'Apply to All Slides'}</span>
            </button>

            <button
              type="button"
              data-testid="apply-transition-current-btn"
              disabled={!currentTargetSlide}
              onClick={handleApplyCurrentSlide}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-lg whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
              <span>
                {lang === 'ar'
                  ? `تخصيص للشريحة #${deckSlideIndex + 1}`
                  : `Apply to Slide #${deckSlideIndex + 1}`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => triggerPreview()}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg whitespace-nowrap shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'اختبار' : 'Test'}</span>
            </button>
          </div>
        </section>
      </div>

      {/* 3. Visual Transition Gallery (20 Transitions) */}
      <section className="studio-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {lang === 'ar'
                ? 'معرض الانتقالات الاحترافية (20 انتقالاً مصنفاً)'
                : 'Visual Transition Gallery (20 Transitions)'}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg p-1">
            {CATEGORY_TABS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                data-testid={`transition-cat-${cat.id}`}
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === cat.id
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {lang === 'ar' ? cat.nameAr : cat.nameEn}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {filteredTransitions.map((def) => {
            const isSelected = selectedType === def.id;
            const isGlobalActive = normalizeTransitionType(state.theme.transitionType) === def.id;
            const isHovered = hoveredCard === def.id;
            return (
              <button
                key={def.id}
                type="button"
                data-testid={`transition-card-${def.id}`}
                onMouseEnter={() => setHoveredCard(def.id)}
                onMouseLeave={() => setHoveredCard(null)}
                onClick={() => {
                  const dur = def.id === 'none' ? 0 : def.recommendedDurationMs;
                  setSelectedType(def.id);
                  setDurationMs(dur);
                  setDirection(def.defaultDirection);
                  triggerPreview(def.id, dur);
                }}
                className={`p-3 rounded-xl border text-start transition-colors flex flex-col gap-2.5 ${
                  isSelected
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/30'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                }`}
              >
                {/* Live Mini Visual Motion Thumbnail */}
                <MiniTransitionGlyph
                  type={def.id}
                  active={isSelected || isHovered}
                />

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {lang === 'ar' ? def.nameAr : def.nameEn}
                    </span>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)] shrink-0">
                      {def.recommendedDurationMs}ms
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] line-clamp-2 leading-snug">
                    {lang === 'ar' ? def.descriptionAr : def.descriptionEn}
                  </p>
                  {isGlobalActive && (
                    <div className="text-[11px] font-semibold text-[var(--semantic-success)]">
                      {lang === 'ar' ? 'مفعل حالياً للجميع' : 'Active Global Default'}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Per-Slide Custom Transition Overrides Inspector */}
      <section className="studio-surface rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {lang === 'ar'
                ? 'انتقالات مخصصة لكل شريحة على حدة'
                : 'Per-Slide Custom Transitions'}
            </h3>
          </div>

          <div className="flex items-center gap-2">
            {state.preview && state.preview.slides.length > 0 && (
              <div className="flex items-center bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setSlideDeckScope('live')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    slideDeckScope === 'live'
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {lang === 'ar' ? 'المباشر (Live)' : 'Live Deck'}
                </button>
                <button
                  type="button"
                  onClick={() => setSlideDeckScope('preview')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    slideDeckScope === 'preview'
                      ? 'bg-[var(--semantic-success)] text-white font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {lang === 'ar' ? 'المعاينة (Preview)' : 'Preview Deck'}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => onClearAllSlideTransitions(slideDeckScope)}
              className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{lang === 'ar' ? 'إزالة كل التخصيصات' : 'Reset Slide Overrides'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto">
          {deckSlides.map((s, idx) => {
            const ov = s.transitionOverride;
            const ovDef = ov ? getTransitionDefinition(ov.type) : null;
            return (
              <div
                key={s.id}
                className={`p-3 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                  idx === deckSlideIndex
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]/60'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                    <span className="font-mono-tabular font-semibold text-[var(--accent-primary)] me-1.5">
                      #{idx + 1}
                    </span>
                    {s.label || s.subtitle || s.title}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                    {ovDef
                      ? `${lang === 'ar' ? ovDef.nameAr : ovDef.nameEn}${
                          typeof ov?.durationMs === 'number' ? ` · ${ov.durationMs}ms` : ''
                        }`
                      : lang === 'ar'
                      ? 'يستخدم الإعداد العام'
                      : 'Inherits global setting'}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onSetSlideTransition(slideDeckScope, idx, {
                        type: selectedType,
                        durationMs: selectedType === 'none' ? 0 : durationMs,
                        direction,
                      })
                    }
                    className="studio-btn-secondary px-2 py-1 text-[11px] font-medium rounded"
                  >
                    {lang === 'ar' ? 'تعيين' : 'Assign'}
                  </button>
                  {ov && (
                    <button
                      type="button"
                      onClick={() => onSetSlideTransition(slideDeckScope, idx, null)}
                      title={lang === 'ar' ? 'إزالة التخصيص' : 'Clear override'}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--semantic-danger)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

const MiniTransitionGlyph: React.FC<{
  type: CanonicalTransitionType;
  active: boolean;
}> = ({ type, active }) => {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      setPhase((p) => (p + 1) % 2);
    }, 1150);
    return () => window.clearInterval(timer);
  }, [active]);

  const effective = useMemo(
    () =>
      resolveEffectiveTransition({
        slide: {
          id: `glyph-${type}-${phase}`,
          itemType: 'custom',
          title: 'A',
          body: 'A',
          direction: 'ltr',
        },
        theme: {
          presetId: 'elegant_dark',
          backgroundImage: 'solid',
          backgroundColor: '#111315',
          textColor: '#F2F4F3',
          accentColor: '#34B3A0',
          fontSize: 48,
          fontFamily: 'jakarta',
          textAlign: 'center',
          textPosition: 'center',
          textBoxOpacity: 0,
          transitionType: type,
          fadeDurationMs: type === 'none' ? 0 : 480,
          transitionDirection: 'left',
          smartMediaTransitions: false,
          randomTransitionMode: false,
          reducedMotion: false,
          overlayOpacity: 0.4,
          imageFit: 'contain',
          aspectRatioMode: 'auto',
          showReferenceBar: true,
        },
        compact: false,
        navigationDelta: 1,
      }),
    [type, phase]
  );

  const spec = useMemo(() => getTransitionAnimationSpec(effective), [effective]);
  const motionTag =
    type === 'slide-left' || type === 'push'
      ? 'A ← B'
      : type === 'slide-right'
      ? 'A → B'
      : type === 'slide-up'
      ? 'A ↑ B'
      : type === 'slide-down'
      ? 'A ↓ B'
      : type === 'fade-through-black'
      ? 'A ■ B'
      : type === 'fade-through-white'
      ? 'A □ B'
      : type === 'zoom-in' || type === 'smooth-scale'
      ? 'A ⊕ B'
      : type === 'zoom-out'
      ? 'A ⊖ B'
      : type === 'mask-reveal'
      ? 'A ◉ B'
      : type === 'wipe' || type === 'reveal'
      ? 'A ◧ B'
      : type === 'flip'
      ? 'A ⟲ B'
      : type === 'morph'
      ? 'A ≈ B'
      : type === 'blur'
      ? 'A ◌ B'
      : type === 'none'
      ? 'A | B'
      : 'A ⇄ B';

  return (
    <div
      className="relative h-14 w-full rounded-lg overflow-hidden border border-[var(--border-strong)] bg-[#0B0D10]"
      style={{ perspective: spec.perspective ? `${spec.perspective}px` : undefined }}
    >
      <AnimatePresence mode={effective.useMorphLayout ? 'popLayout' : 'sync'} initial={false}>
        <motion.div
          key={`${type}-${phase}`}
          initial={active ? spec.initial : false}
          animate={spec.animate}
          exit={spec.exit}
          transition={spec.transition}
          style={{
            backfaceVisibility: spec.perspective ? 'hidden' : undefined,
          }}
          className={`absolute inset-0 flex items-center justify-center text-xs font-semibold ${
            phase === 0
              ? 'bg-gradient-to-br from-[#18222B] to-[#0E1318] text-slate-200'
              : 'bg-gradient-to-br from-[#13322D] to-[#0C1C19] text-[#5CE0CC]'
          }`}
        >
          <span className="px-2.5 py-0.5 rounded border border-white/15 bg-black/35 font-mono-tabular text-[11px] tracking-wide">
            {active ? (phase === 0 ? 'Slide A' : 'Slide B') : motionTag}
          </span>
        </motion.div>
      </AnimatePresence>

      {effective.veilColor && active && (
        <motion.div
          key={`mini-veil-${phase}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 1, 0] }}
          transition={{ duration: 0.48, times: [0, 0.5, 1] }}
          className="absolute inset-0 pointer-events-none"
          style={{ backgroundColor: effective.veilColor }}
        />
      )}
    </div>
  );
};

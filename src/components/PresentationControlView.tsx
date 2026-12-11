import React, { useState } from 'react';
import { Eye, FilePlus2, ListPlus, Sparkles } from 'lucide-react';
import { SlideCanvas } from './SlideCanvas';
import { OperatorProjectorToolbar } from './OperatorProjectorToolbar';
import { LiveVideoRemoteStrip } from './LiveVideoRemoteStrip';
import { THEME_PRESETS, TRANSITION_OPTIONS } from '../shared/presentationThemes';
import { useT } from '../i18n';
import type {
  AspectRatioMode,
  ImageFitMode,
  PresentationState,
  ProjectorFontFamily,
  ProjectorTextPosition,
  ServicePlaylistItem,
  TransitionType,
  UILanguage,
} from '../shared/types';

interface PresentationControlViewProps {
  lang: UILanguage;
  state: PresentationState;
  onNext: () => void;
  onPrev: () => void;
  onUpdateControls: (updates: Record<string, unknown>) => void;
  onOpenProjector: () => void;
  onCloseProjector: () => void;
  onFullscreenProjector: () => void;
  onSendPreviewLive: () => void;
  onControlVideo: (cmd: {
    playing?: boolean;
    seekToSec?: number;
    volume?: number;
    muted?: boolean;
    loop?: boolean;
  }) => void;
  onPresentCustom: (slide: { title: string; subtitle?: string; body: string; secondaryBody?: string }) => void;
  onPreviewCustom: (slide: { title: string; subtitle?: string; body: string; secondaryBody?: string }) => void;
  onAddPlaylistCue: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onOpenTransitionGallery?: () => void;
}

const BACKGROUNDS = [
  {
    id: 'midnight',
    labelAr: 'كحلي ليلي هادئ',
    labelEn: 'Midnight Sanctuary',
    url: '/src/assets/images/sanctuary_midnight_indigo_1796670990283.jpg',
  },
  {
    id: 'stone',
    labelAr: 'حجر دافئ وإضاءة',
    labelEn: 'Warm Stone Light',
    url: '/src/assets/images/sanctuary_warm_stone_1796670991391.jpg',
  },
  {
    id: 'olive',
    labelAr: 'داكن زيتوني',
    labelEn: 'Olive Slate',
    url: '/src/assets/images/sanctuary_olive_parchment_1796670991992.jpg',
  },
  {
    id: 'solid',
    labelAr: 'لون داكن صلب',
    labelEn: 'Solid Dark',
    url: 'solid',
  },
];

export const PresentationControlView: React.FC<PresentationControlViewProps> = ({
  lang,
  state,
  onNext,
  onPrev,
  onUpdateControls,
  onOpenProjector,
  onCloseProjector,
  onFullscreenProjector,
  onSendPreviewLive,
  onControlVideo,
  onPresentCustom,
  onPreviewCustom,
  onAddPlaylistCue,
  onOpenTransitionGallery,
}) => {
  const t = useT(lang);
  const [customTitle, setCustomTitle] = useState('');
  const [customSubtitle, setCustomSubtitle] = useState('');
  const [customBody, setCustomBody] = useState('');
  const [customSecondary, setCustomSecondary] = useState('');

  const currentSlide = state.slides[state.currentSlideIndex];

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customBody.trim()) return;
    onPresentCustom({
      title: customTitle.trim() || (lang === 'ar' ? 'شريحة مخصصة' : 'Custom Slide'),
      subtitle: customSubtitle.trim() || undefined,
      body: customBody.trim(),
      secondaryBody: customSecondary.trim() || undefined,
    });
  };

  return (
    <div className="space-y-6">
      <OperatorProjectorToolbar
        lang={lang}
        state={state}
        onOpenProjector={onOpenProjector}
        onCloseProjector={onCloseProjector}
        onFullscreenProjector={onFullscreenProjector}
        onPrev={onPrev}
        onNext={onNext}
        onUpdateControls={onUpdateControls}
        onSendPreviewLive={onSendPreviewLive}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Monitor + 5 Professional Sanctuary Theme Presets (6 cols) */}
        <section className="lg:col-span-6 space-y-5">
          <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-100">{t.nav.presentation}</h2>
                <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                  {t.status.projectors}: {state.connectedProjectors} ·{' '}
                  {state.isBlackScreen
                    ? t.status.blackScreen
                    : state.isFrozen
                    ? lang === 'ar'
                      ? 'الشاشة مجمدة'
                      : 'Frozen'
                    : state.isPresenting
                    ? t.status.live
                    : t.status.paused}
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-slate-400">
                {state.theme.aspectRatioMode === 'auto' ? 'Auto Fill' : state.theme.aspectRatioMode}
              </span>
            </div>

            <div className="aspect-video w-full rounded-lg overflow-hidden border border-[rgba(214,181,109,0.18)] bg-black">
              <SlideCanvas
                slide={currentSlide}
                slideIndex={state.currentSlideIndex}
                theme={state.theme}
                isPresenting={state.isPresenting}
                isBlackScreen={state.isBlackScreen}
                isBlankScreen={state.isBlankScreen}
                videoControl={state.videoControl}
                compact
                isFrozen={state.isFrozen}
              />
            </div>

            {(state.activeItemType === 'video' || state.activeItemType === 'audio') && (
              <LiveVideoRemoteStrip
                lang={lang}
                videoControl={state.videoControl}
                isAudio={state.activeItemType === 'audio'}
                onControl={onControlVideo}
              />
            )}
          </div>

          {/* 5 Built-In Professional Worship Themes */}
          <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#D6B56D]" />
              <h3 className="text-sm font-semibold text-slate-100">
                {lang === 'ar' ? 'قوالب العرض الكنسي الجاهزة (5 ثيمات)' : 'Built-in Sanctuary Themes (5 Presets)'}
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {THEME_PRESETS.map((preset) => {
                const active = state.theme.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`theme-preset-${preset.id}`}
                    onClick={() => onUpdateControls({ themePreset: preset.id })}
                    className={`p-3 rounded-xl border text-start transition-all flex items-start gap-3 ${
                      active
                        ? 'bg-[#D6B56D]/12 border-[#D6B56D] ring-1 ring-[#D6B56D]/40'
                        : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] hover:border-white/25'
                    }`}
                  >
                    <div className="flex flex-col gap-1 shrink-0 pt-0.5">
                      {preset.swatchColors.map((hex, i) => (
                        <span
                          key={i}
                          className="w-4 h-2.5 rounded-sm border border-white/15"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100">
                        {lang === 'ar' ? preset.nameAr : preset.nameEn}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">
                        {lang === 'ar' ? preset.descriptionAr : preset.descriptionEn}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Background, Transitions, Typography, Image Fit, Aspect Ratio (6 cols) */}
        <section className="lg:col-span-6 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-100">
            {lang === 'ar' ? 'تخصيص الخلفية والانتقالات والخطوط' : 'Background, Transitions & Typography'}
          </h3>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {BACKGROUNDS.map((bg) => {
              const active = state.theme.backgroundImage === bg.url;
              return (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => onUpdateControls({ theme: { backgroundImage: bg.url } })}
                  className={`relative aspect-video rounded-lg overflow-hidden border text-start transition-all ${
                    active ? 'border-[#D6B56D] ring-2 ring-[#D6B56D]/40' : 'border-[rgba(214,181,109,0.18)] hover:border-white/30'
                  }`}
                >
                  {bg.url !== 'solid' ? (
                    <img src={bg.url} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full bg-[#101A38]" />
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-black/75 px-2 py-1 text-[10px] text-slate-100 truncate">
                    {lang === 'ar' ? bg.labelAr : bg.labelEn}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs text-slate-400">
                  {lang === 'ar' ? 'نوع الانتقال بين الشرائح' : 'Slide Transition'}
                </label>
                {onOpenTransitionGallery && (
                  <button
                    type="button"
                    onClick={onOpenTransitionGallery}
                    className="text-[11px] font-medium text-[#D6B56D] hover:underline"
                  >
                    {lang === 'ar' ? 'معرض الانتقالات (20)' : 'Gallery (20)'}
                  </button>
                )}
              </div>
              <select
                value={state.theme.transitionType || 'crossfade'}
                onChange={(e) =>
                  onUpdateControls({ theme: { transitionType: e.target.value as TransitionType } })
                }
                aria-label="Slide transition"
                className="w-full h-9 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] px-2.5 text-xs text-slate-200"
              >
                {TRANSITION_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {lang === 'ar' ? opt.labelAr : opt.labelEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ar' ? 'نوع الخط' : 'Font Family'}
              </label>
              <select
                value={state.theme.fontFamily || 'amiri'}
                onChange={(e) =>
                  onUpdateControls({ theme: { fontFamily: e.target.value as ProjectorFontFamily } })
                }
                aria-label="Font family"
                className="w-full h-9 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] px-2.5 text-xs text-slate-200"
              >
                <option value="amiri">{lang === 'ar' ? 'أميري الكنسي (Amiri)' : 'Amiri Classic (Arabic)'}</option>
                <option value="cairo">{lang === 'ar' ? 'كايرو العصري (Cairo)' : 'Cairo Clean Sans'}</option>
                <option value="jakarta">{lang === 'ar' ? 'حديث (Jakarta Sans)' : 'Plus Jakarta Sans'}</option>
                <option value="classic-serif">{lang === 'ar' ? 'كلاسيكي تقليدي' : 'Traditional Serif'}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex justify-between text-xs text-slate-300 mb-1">
                <span>{lang === 'ar' ? 'حجم الخط' : 'Font Size'}</span>
                <span className="font-mono-tabular">{state.theme.fontSize}px</span>
              </div>
              <input
                type="range"
                min={28}
                max={80}
                value={state.theme.fontSize}
                onChange={(e) => onUpdateControls({ theme: { fontSize: Number(e.target.value) } })}
                className="w-full accent-[#D6B56D]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-300 mb-1">
                <span>{lang === 'ar' ? 'مدة الانتقال' : 'Transition Duration'}</span>
                <span className="font-mono-tabular">
                  {state.theme.transitionType === 'none' || state.theme.transitionType === 'instant'
                    ? '0ms'
                    : `${state.theme.fadeDurationMs}ms`}
                </span>
              </div>
              <input
                type="range"
                min={150}
                max={2000}
                step={50}
                disabled={state.theme.transitionType === 'none' || state.theme.transitionType === 'instant'}
                value={
                  state.theme.transitionType === 'none' || state.theme.transitionType === 'instant'
                    ? 150
                    : Math.max(150, Math.min(2000, state.theme.fadeDurationMs || 350))
                }
                onChange={(e) => onUpdateControls({ theme: { fadeDurationMs: Number(e.target.value) } })}
                className="w-full accent-[#D6B56D] disabled:opacity-40"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-300 mb-1">
                <span>{lang === 'ar' ? 'تعتيم الخلفية' : 'Overlay Scrim'}</span>
                <span className="font-mono-tabular">{Math.round((state.theme.overlayOpacity ?? 0.45) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={0.9}
                step={0.05}
                value={state.theme.overlayOpacity ?? 0.45}
                onChange={(e) => onUpdateControls({ theme: { overlayOpacity: Number(e.target.value) } })}
                className="w-full accent-[#D6B56D]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-300 mb-1">
                <span>{lang === 'ar' ? 'لوح شفاف خلف النص' : 'Text Backdrop Plate'}</span>
                <span className="font-mono-tabular">{Math.round((state.theme.textBoxOpacity ?? 0.2) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={0.85}
                step={0.05}
                value={state.theme.textBoxOpacity ?? 0.2}
                onChange={(e) => onUpdateControls({ theme: { textBoxOpacity: Number(e.target.value) } })}
                className="w-full accent-[#D6B56D]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ar' ? 'موقع النص' : 'Text Position'}
              </label>
              <select
                value={state.theme.textPosition || 'center'}
                onChange={(e) =>
                  onUpdateControls({ theme: { textPosition: e.target.value as ProjectorTextPosition } })
                }
                aria-label="Text position"
                className="w-full h-9 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] px-2 text-xs text-slate-200"
              >
                <option value="top">{lang === 'ar' ? 'أعلى' : 'Top'}</option>
                <option value="center">{lang === 'ar' ? 'منتصف' : 'Center'}</option>
                <option value="bottom">{lang === 'ar' ? 'أسفل' : 'Bottom'}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ar' ? 'المحاذاة' : 'Alignment'}
              </label>
              <select
                value={state.theme.textAlign}
                onChange={(e) => onUpdateControls({ theme: { textAlign: e.target.value } })}
                aria-label="Text alignment"
                className="w-full h-9 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] px-2 text-xs text-slate-200"
              >
                <option value="center">{lang === 'ar' ? 'توسيط' : 'Center'}</option>
                <option value="start">{lang === 'ar' ? 'البداية' : 'Start'}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ar' ? 'ملء الصور' : 'Image Fit'}
              </label>
              <select
                value={state.theme.imageFit || 'contain'}
                onChange={(e) =>
                  onUpdateControls({ theme: { imageFit: e.target.value as ImageFitMode } })
                }
                aria-label="Image fit mode"
                className="w-full h-9 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] px-2 text-xs text-slate-200"
              >
                <option value="contain">{lang === 'ar' ? 'احتواء كامل (Contain)' : 'Contain (Full Image)'}</option>
                <option value="cover">{lang === 'ar' ? 'ملء الشاشة (Cover)' : 'Cover (Fill Screen)'}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ar' ? 'نسبة العرض' : 'Aspect Ratio'}
              </label>
              <select
                value={state.theme.aspectRatioMode || 'auto'}
                onChange={(e) =>
                  onUpdateControls({ theme: { aspectRatioMode: e.target.value as AspectRatioMode } })
                }
                aria-label="Projector aspect ratio"
                className="w-full h-9 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] px-2 text-xs text-slate-200"
              >
                <option value="auto">{lang === 'ar' ? 'تلقائي (ملء الشاشة)' : 'Auto Fill'}</option>
                <option value="16:9">16:9</option>
                <option value="16:10">16:10</option>
                <option value="4:3">4:3</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 items-end pt-1">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ar' ? 'لون النص' : 'Text Color'}
              </label>
              <input
                type="color"
                value={state.theme.textColor}
                onChange={(e) => onUpdateControls({ theme: { textColor: e.target.value } })}
                className="w-full h-9 rounded bg-[#101A38] border border-[rgba(214,181,109,0.18)] cursor-pointer"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {lang === 'ar' ? 'لون التمييز' : 'Accent Color'}
              </label>
              <input
                type="color"
                value={state.theme.accentColor}
                onChange={(e) => onUpdateControls({ theme: { accentColor: e.target.value } })}
                className="w-full h-9 rounded bg-[#101A38] border border-[rgba(214,181,109,0.18)] cursor-pointer"
              />
            </div>
            <label className="inline-flex items-center gap-2 h-9 px-3 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={state.theme.showReferenceBar !== false}
                onChange={(e) => onUpdateControls({ theme: { showReferenceBar: e.target.checked } })}
                className="w-3.5 h-3.5 accent-[#D6B56D]"
              />
              <span className="truncate">{lang === 'ar' ? 'شريط المرجع' : 'Ref Bar'}</span>
            </label>
          </div>
        </section>
      </div>

      {/* Custom Slide Creator */}
      <section className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5">
        <div className="flex items-center gap-2 mb-4">
          <FilePlus2 className="w-4 h-4 text-[#D6B56D]" />
          <h3 className="text-sm font-semibold text-slate-100">
            {lang === 'ar' ? 'إنشاء وعرض شريحة مخصصة (إعلان / عنوان عظة / آية مخصصة)' : 'Custom Slide Builder'}
          </h3>
        </div>
        <form onSubmit={handleCustomSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <input
            type="text"
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder={lang === 'ar' ? 'العنوان (مثال: إعلانات الكنيسة)' : 'Slide title'}
            className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
          />
          <input
            type="text"
            value={customSubtitle}
            onChange={(e) => setCustomSubtitle(e.target.value)}
            placeholder={lang === 'ar' ? 'العنوان الفرعي (اختياري)' : 'Subtitle (optional)'}
            className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
          />
          <textarea
            required
            rows={3}
            value={customBody}
            onChange={(e) => setCustomBody(e.target.value)}
            placeholder={lang === 'ar' ? 'النص الرئيسي على شاشة البروجكتور...' : 'Primary display text...'}
            className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
          />
          <textarea
            rows={3}
            value={customSecondary}
            onChange={(e) => setCustomSecondary(e.target.value)}
            placeholder={lang === 'ar' ? 'ترجمة أو نص ثانوي (اختياري)' : 'Secondary / translation text (optional)'}
            className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
          />
          <div className="md:col-span-2 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={!customBody.trim()}
              onClick={() =>
                onAddPlaylistCue({
                  itemType: 'custom',
                  title: customTitle.trim() || (lang === 'ar' ? 'شريحة مخصصة' : 'Custom Slide'),
                  subtitle: customSubtitle.trim() || undefined,
                  customSlide: {
                    title: customTitle.trim() || (lang === 'ar' ? 'شريحة مخصصة' : 'Custom Slide'),
                    subtitle: customSubtitle.trim() || undefined,
                    body: customBody.trim(),
                    secondaryBody: customSecondary.trim() || undefined,
                  },
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:border-[#D6B56D] rounded-lg disabled:opacity-40"
            >
              <ListPlus className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'إضافة للقائمة' : 'Add to Playlist'}</span>
            </button>

            <button
              type="button"
              disabled={!customBody.trim()}
              onClick={() =>
                onPreviewCustom({
                  title: customTitle.trim() || (lang === 'ar' ? 'شريحة مخصصة' : 'Custom Slide'),
                  subtitle: customSubtitle.trim() || undefined,
                  body: customBody.trim(),
                  secondaryBody: customSecondary.trim() || undefined,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-100 hover:border-emerald-400 rounded-lg disabled:opacity-40"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'تحميل للمعاينة' : 'Stage in Preview'}</span>
            </button>

            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400"
            >
              {t.actions.present}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};

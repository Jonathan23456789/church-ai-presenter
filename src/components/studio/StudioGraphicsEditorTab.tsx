// © 2026 Jonathan. All Rights Reserved.
import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  BookOpen,
  Eye,
  EyeOff,
  ListPlus,
  Music,
  Redo2,
  Sparkles,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import type {
  BroadcastGraphicsPreset,
  LowerThirdAnchor,
  LowerThirdAnimation,
  LowerThirdGraphic,
  LowerThirdTemplateStyle,
} from '../../shared/studioTypes';
import type { PresentationState, UILanguage } from '../../shared/types';

interface StudioGraphicsEditorTabProps {
  lang: UILanguage;
  activeGraphic: LowerThirdGraphic;
  queue: LowerThirdGraphic[];
  presets: BroadcastGraphicsPreset[];
  state: PresentationState;
  canUndo: boolean;
  canRedo: boolean;
  canEditGraphics: boolean;
  autoHideRemainingSec: number | null;
  onChangeGraphic: (next: LowerThirdGraphic) => void;
  onShowLive: (graphic?: LowerThirdGraphic) => void;
  onHideLive: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onUpdateQueue: (nextQueue: LowerThirdGraphic[]) => Promise<void>;
  onSavePreset: (name: string, graphic: LowerThirdGraphic) => Promise<void>;
  onDeletePreset: (id: number) => Promise<void>;
}

const TEMPLATE_SWATCHES: Record<
  LowerThirdTemplateStyle,
  {
    en: string;
    ar: string;
    patch: Partial<LowerThirdGraphic>;
  }
> = {
  sanctuary_glass: {
    en: 'Ocean Glass',
    ar: 'زجاجي محيطي',
    patch: {
      templateStyle: 'sanctuary_glass',
      backgroundType: 'gradient',
      backgroundColor: '#12536C',
      gradientColorTo: '#176B87',
      accentColor: '#65D5CB',
      primaryTextColor: '#F7F9FC',
      secondaryTextColor: '#D6EEF2',
      borderColor: '#20B8B0',
      borderWidth: 1,
      borderRadius: 14,
      showAccentBar: true,
    },
  },
  emerald_gold: {
    en: 'Turquoise & Warm Orange',
    ar: 'فيروزي وبرتقالي دافئ',
    patch: {
      templateStyle: 'emerald_gold',
      backgroundType: 'gradient',
      backgroundColor: '#202D3A',
      gradientColorTo: '#176B87',
      accentColor: '#F2A65A',
      primaryTextColor: '#F7F9FC',
      secondaryTextColor: '#DCEFF4',
      borderColor: '#F2A65A',
      borderWidth: 1.5,
      borderRadius: 12,
      showAccentBar: true,
    },
  },
  minimal_bar: {
    en: 'Minimal Bar',
    ar: 'شريط بسيط',
    patch: {
      templateStyle: 'minimal_bar',
      backgroundType: 'solid',
      backgroundColor: '#202D3A',
      gradientColorTo: '#202D3A',
      accentColor: '#20B8B0',
      primaryTextColor: '#F7F9FC',
      secondaryTextColor: '#BDD0DF',
      borderColor: '#364D63',
      borderWidth: 1,
      borderRadius: 8,
      showAccentBar: true,
    },
  },
  editorial_card: {
    en: 'Coastal Light',
    ar: 'نهاري مشرق',
    patch: {
      templateStyle: 'editorial_card',
      backgroundType: 'solid',
      backgroundColor: '#F7F9FC',
      gradientColorTo: '#EDF3F8',
      accentColor: '#176B87',
      primaryTextColor: '#122330',
      secondaryTextColor: '#41596B',
      borderColor: '#B8D4E0',
      borderWidth: 1.5,
      borderRadius: 12,
      showAccentBar: true,
    },
  },
  broadcast_pill: {
    en: 'Broadcast Pill',
    ar: 'شريط بث دائري',
    patch: {
      templateStyle: 'broadcast_pill',
      backgroundType: 'gradient',
      backgroundColor: '#12536C',
      gradientColorTo: '#20B8B0',
      accentColor: '#F2A65A',
      primaryTextColor: '#FFFFFF',
      secondaryTextColor: '#E5F7F6',
      borderColor: '#65D5CB',
      borderWidth: 1,
      borderRadius: 30,
      showAccentBar: false,
    },
  },
  breaking_banner: {
    en: 'Urgent Banner',
    ar: 'تنبيه عاجل',
    patch: {
      templateStyle: 'breaking_banner',
      backgroundType: 'gradient',
      backgroundColor: '#58151C',
      gradientColorTo: '#99222E',
      accentColor: '#F6D37A',
      primaryTextColor: '#FFFFFF',
      secondaryTextColor: '#FCE9EB',
      borderColor: '#F6D37A',
      borderWidth: 1.5,
      borderRadius: 10,
      showAccentBar: true,
    },
  },
};

export const StudioGraphicsEditorTab: React.FC<StudioGraphicsEditorTabProps> = ({
  lang,
  activeGraphic,
  queue,
  presets,
  state,
  canUndo,
  canRedo,
  canEditGraphics,
  autoHideRemainingSec,
  onChangeGraphic,
  onShowLive,
  onHideLive,
  onUndo,
  onRedo,
  onUpdateQueue,
  onSavePreset,
  onDeletePreset,
}) => {
  const isAr = lang === 'ar';
  const [editorSubTab, setEditorSubTab] = useState<'content' | 'design' | 'motion' | 'queue'>('content');
  const [presetName, setPresetName] = useState('');

  const patch = (updates: Partial<LowerThirdGraphic>) => {
    onChangeGraphic({ ...activeGraphic, ...updates });
  };

  const fillFromLiveSlide = (kind: 'bible' | 'hymn' | 'speaker' | 'announcement') => {
    const curSlide = state.slides[state.currentSlideIndex];
    if (kind === 'bible') {
      const refText = curSlide?.reference || state.activeTitle || 'John 3:16';
      const bodyExcerpt = curSlide?.body ? curSlide.body.slice(0, 95) : '';
      patch({
        category: 'scripture',
        badgeText: isAr ? 'الكتاب المقدس' : 'SCRIPTURE',
        primaryText: refText,
        secondaryText: bodyExcerpt,
      });
    } else if (kind === 'hymn') {
      patch({
        category: 'hymn',
        badgeText: isAr ? 'ترنيمة الآن' : 'WORSHIP HYMN',
        primaryText: state.activeTitle || curSlide?.title || (isAr ? 'عجيبة نعمة ربي' : 'Amazing Grace'),
        secondaryText: curSlide?.label || curSlide?.body.split('\n')[0] || '',
      });
    } else if (kind === 'speaker') {
      patch({
        category: 'speaker',
        badgeText: isAr ? 'المتحدث' : 'SPEAKER',
        primaryText: isAr ? 'القس يوحنا مرقس' : 'Pastor John Mark',
        secondaryText: isAr ? 'رسالة الكلمة · خدمة الأحد' : 'Sunday Word & Teaching',
      });
    } else {
      patch({
        category: 'announcement',
        badgeText: isAr ? 'إعلان الكنيسة' : 'CHURCH NOTICE',
        primaryText: isAr ? 'اجتماع الصلاة الأسبوعي' : 'Midweek Prayer Gathering',
        secondaryText: isAr ? 'الخميس الساعة ٧:٠٠ مساءً بالقاعة الرئيسية' : 'Thursday at 7:00 PM in the Sanctuary',
      });
    }
  };

  const handleAddToQueue = async () => {
    const cloned: LowerThirdGraphic = {
      ...activeGraphic,
      id: `lt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: activeGraphic.primaryText || activeGraphic.name,
      visible: false,
    };
    await onUpdateQueue([...queue, cloned]);
  };

  const handleMoveQueue = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= queue.length) return;
    const next = [...queue];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    await onUpdateQueue(next);
  };

  const handleRemoveQueue = async (id: string) => {
    await onUpdateQueue(queue.filter((q) => q.id !== id));
  };

  return (
    <div className="space-y-4">
      {/* Top Action & Quick Populate Bar */}
      <div className="studio-surface rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canEditGraphics}
            data-testid="studio-lt-show-live"
            onClick={() => (activeGraphic.visible ? onHideLive() : onShowLive())}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50 ${
              activeGraphic.visible ? 'bg-[var(--semantic-danger)] text-white' : 'studio-btn-primary'
            }`}
          >
            {activeGraphic.visible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>
              {activeGraphic.visible
                ? isAr
                  ? 'إخفاء الشريط عن البث'
                  : 'Hide Lower Third'
                : isAr
                ? 'عرض على البث المباشر'
                : 'Show Live on Air'}
            </span>
          </button>

          {autoHideRemainingSec !== null && activeGraphic.visible && (
            <span className="text-[11px] font-mono-tabular font-semibold px-2.5 py-1 rounded-lg bg-[var(--semantic-warning)]/15 text-[var(--semantic-warning)]">
              {isAr ? `إخفاء تلقائي: ${autoHideRemainingSec}ث` : `Auto-hide: ${autoHideRemainingSec}s`}
            </span>
          )}

          <button
            type="button"
            disabled={!canUndo || !canEditGraphics}
            onClick={onUndo}
            aria-label={isAr ? 'تراجع' : 'Undo'}
            className="p-2 rounded-xl studio-btn-secondary cursor-pointer disabled:opacity-40"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo || !canEditGraphics}
            onClick={onRedo}
            aria-label={isAr ? 'إعادة' : 'Redo'}
            className="p-2 rounded-xl studio-btn-secondary cursor-pointer disabled:opacity-40"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Smart Churchly Fill Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!canEditGraphics}
            onClick={() => fillFromLiveSlide('bible')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg studio-btn-secondary text-[11px] font-medium whitespace-nowrap cursor-pointer"
          >
            <BookOpen className="w-3 h-3 text-[var(--accent-ink)]" />
            <span>{isAr ? 'من الآية الحالية' : 'From Live Verse'}</span>
          </button>
          <button
            type="button"
            disabled={!canEditGraphics}
            onClick={() => fillFromLiveSlide('hymn')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg studio-btn-secondary text-[11px] font-medium whitespace-nowrap cursor-pointer"
          >
            <Music className="w-3 h-3 text-[var(--accent-ink)]" />
            <span>{isAr ? 'من الترنيمة الحالية' : 'From Live Hymn'}</span>
          </button>
          <button
            type="button"
            disabled={!canEditGraphics}
            onClick={() => fillFromLiveSlide('speaker')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg studio-btn-secondary text-[11px] font-medium whitespace-nowrap cursor-pointer"
          >
            <Type className="w-3 h-3 text-[var(--accent-ink)]" />
            <span>{isAr ? 'متحدث' : 'Speaker'}</span>
          </button>
          <button
            type="button"
            disabled={!canEditGraphics}
            onClick={() => fillFromLiveSlide('announcement')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg studio-btn-secondary text-[11px] font-medium whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-3 h-3 text-[var(--accent-sanctuary)]" />
            <span>{isAr ? 'إعلان' : 'Notice'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Full Lower-Third Editor Controls */}
        <section className="xl:col-span-7 studio-surface rounded-2xl p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-hairline)] pb-3">
            {(
              [
                ['content', isAr ? 'المحتوى والخط' : 'Content & Type'],
                ['design', isAr ? 'التصميم والألوان' : 'Style & Colors'],
                ['motion', isAr ? 'الموضع والحركة' : 'Position & Motion'],
                ['queue', isAr ? `القائمة (${queue.length})` : `Queue (${queue.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setEditorSubTab(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  editorSubTab === id ? 'studio-btn-primary' : 'studio-btn-secondary'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {editorSubTab === 'content' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    {isAr ? 'النص الرئيسي (الاسم / العنوان)' : 'Primary Text (Name / Headline)'}
                  </label>
                  <input
                    type="text"
                    disabled={!canEditGraphics}
                    data-testid="studio-lt-primary-input"
                    value={activeGraphic.primaryText}
                    onChange={(e) => patch({ primaryText: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    {isAr ? 'الشارة الصغيرة (Badge)' : 'Badge Label'}
                  </label>
                  <input
                    type="text"
                    disabled={!canEditGraphics}
                    value={activeGraphic.badgeText}
                    onChange={(e) => patch({ badgeText: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  {isAr ? 'النص الفرعي (الوصف / المرجع)' : 'Secondary Text (Subtitle / Reference)'}
                </label>
                <input
                  type="text"
                  disabled={!canEditGraphics}
                  data-testid="studio-lt-secondary-input"
                  value={activeGraphic.secondaryText}
                  onChange={(e) => patch({ secondaryText: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    {isAr ? 'الخط' : 'Font Family'}
                  </label>
                  <select
                    disabled={!canEditGraphics}
                    value={activeGraphic.fontFamily}
                    onChange={(e) => patch({ fontFamily: e.target.value as LowerThirdGraphic['fontFamily'] })}
                    className="w-full px-2.5 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
                  >
                    <option value="IBM Plex Sans Arabic">IBM Plex Sans Arabic</option>
                    <option value="Amiri">Amiri (Scripture)</option>
                    <option value="Cairo">Cairo</option>
                    <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    {isAr ? 'الاتجاه' : 'Direction'}
                  </label>
                  <select
                    disabled={!canEditGraphics}
                    value={activeGraphic.textDirection}
                    onChange={(e) => patch({ textDirection: e.target.value as LowerThirdGraphic['textDirection'] })}
                    className="w-full px-2.5 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
                  >
                    <option value="auto">{isAr ? 'تلقائي' : 'Auto'}</option>
                    <option value="rtl">RTL (عربي)</option>
                    <option value="ltr">LTR (English)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    {isAr ? `حجم الأساسي (${activeGraphic.primaryFontSize})` : `Primary (${activeGraphic.primaryFontSize}px)`}
                  </label>
                  <input
                    type="range"
                    min={20}
                    max={52}
                    disabled={!canEditGraphics}
                    value={activeGraphic.primaryFontSize}
                    onChange={(e) => patch({ primaryFontSize: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)] mt-2"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    {isAr ? `حجم الفرعي (${activeGraphic.secondaryFontSize})` : `Secondary (${activeGraphic.secondaryFontSize}px)`}
                  </label>
                  <input
                    type="range"
                    min={14}
                    max={34}
                    disabled={!canEditGraphics}
                    value={activeGraphic.secondaryFontSize}
                    onChange={(e) => patch({ secondaryFontSize: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)] mt-2"
                  />
                </div>
              </div>
            </div>
          )}

          {editorSubTab === 'design' && (
            <div className="space-y-3">
              <div>
                <span className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  {isAr ? 'قوالب التصميم السريعة' : 'Visual Style Templates'}
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(Object.keys(TEMPLATE_SWATCHES) as LowerThirdTemplateStyle[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      disabled={!canEditGraphics}
                      onClick={() => patch(TEMPLATE_SWATCHES[key].patch)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold text-start cursor-pointer ${
                        activeGraphic.templateStyle === key ? 'studio-btn-primary' : 'studio-btn-secondary'
                      }`}
                    >
                      {isAr ? TEMPLATE_SWATCHES[key].ar : TEMPLATE_SWATCHES[key].en}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
                <label className="space-y-1 text-[11px]">
                  <span className="block text-[var(--text-secondary)]">{isAr ? 'الخلفية 1' : 'Bg Start'}</span>
                  <input
                    type="color"
                    disabled={!canEditGraphics}
                    value={activeGraphic.backgroundColor}
                    onChange={(e) => patch({ backgroundColor: e.target.value })}
                    className="w-full h-9 rounded-lg cursor-pointer"
                  />
                </label>
                <label className="space-y-1 text-[11px]">
                  <span className="block text-[var(--text-secondary)]">{isAr ? 'الخلفية 2' : 'Bg End'}</span>
                  <input
                    type="color"
                    disabled={!canEditGraphics}
                    value={activeGraphic.gradientColorTo}
                    onChange={(e) => patch({ gradientColorTo: e.target.value })}
                    className="w-full h-9 rounded-lg cursor-pointer"
                  />
                </label>
                <label className="space-y-1 text-[11px]">
                  <span className="block text-[var(--text-secondary)]">{isAr ? 'اللون المميز' : 'Accent'}</span>
                  <input
                    type="color"
                    disabled={!canEditGraphics}
                    value={activeGraphic.accentColor}
                    onChange={(e) => patch({ accentColor: e.target.value })}
                    className="w-full h-9 rounded-lg cursor-pointer"
                  />
                </label>
                <label className="space-y-1 text-[11px]">
                  <span className="block text-[var(--text-secondary)]">{isAr ? 'النص 1' : 'Text 1'}</span>
                  <input
                    type="color"
                    disabled={!canEditGraphics}
                    value={activeGraphic.primaryTextColor}
                    onChange={(e) => patch({ primaryTextColor: e.target.value })}
                    className="w-full h-9 rounded-lg cursor-pointer"
                  />
                </label>
                <label className="space-y-1 text-[11px]">
                  <span className="block text-[var(--text-secondary)]">{isAr ? 'النص 2' : 'Text 2'}</span>
                  <input
                    type="color"
                    disabled={!canEditGraphics}
                    value={activeGraphic.secondaryTextColor}
                    onChange={(e) => patch({ secondaryTextColor: e.target.value })}
                    className="w-full h-9 rounded-lg cursor-pointer"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span>{isAr ? 'الشفافية' : 'Bg Opacity'}</span>
                    <span className="font-mono-tabular">{Math.round(activeGraphic.backgroundOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={activeGraphic.backgroundOpacity}
                    onChange={(e) => patch({ backgroundOpacity: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span>{isAr ? 'الاستدارة' : 'Corner Radius'}</span>
                    <span className="font-mono-tabular">{activeGraphic.borderRadius}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={34}
                    value={activeGraphic.borderRadius}
                    onChange={(e) => patch({ borderRadius: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span>{isAr ? 'العرض الأقصى' : 'Max Width'}</span>
                    <span className="font-mono-tabular">{activeGraphic.maxWidthPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={90}
                    value={activeGraphic.maxWidthPct}
                    onChange={(e) => patch({ maxWidthPct: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              </div>
            </div>
          )}

          {editorSubTab === 'motion' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'موضع الشريط على الشاشة' : 'Screen Anchor Position'}
                </label>
                <select
                  value={activeGraphic.anchor}
                  onChange={(e) => patch({ anchor: e.target.value as LowerThirdAnchor })}
                  className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
                >
                  <option value="bottom-right">{isAr ? 'أسفل اليمين' : 'Bottom Right'}</option>
                  <option value="bottom-center">{isAr ? 'أسفل المنتصف' : 'Bottom Center'}</option>
                  <option value="bottom-left">{isAr ? 'أسفل اليسار' : 'Bottom Left'}</option>
                  <option value="top-right">{isAr ? 'أعلى اليمين' : 'Top Right'}</option>
                  <option value="top-center">{isAr ? 'أعلى المنتصف' : 'Top Center'}</option>
                  <option value="top-left">{isAr ? 'أعلى اليسار' : 'Top Left'}</option>
                  <option value="custom">{isAr ? 'موضع حر (X/Y%)' : 'Custom X/Y%'}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'حركة الدخول' : 'Entrance Animation'}
                </label>
                <select
                  value={activeGraphic.entranceAnimation}
                  onChange={(e) => patch({ entranceAnimation: e.target.value as LowerThirdAnimation })}
                  className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
                >
                  <option value="slide-up">{isAr ? 'انزلاق لأعلى' : 'Slide Up'}</option>
                  <option value="slide-in">{isAr ? 'انزلاق جانبي' : 'Slide In'}</option>
                  <option value="fade">{isAr ? 'تلاشي ناعم' : 'Fade'}</option>
                  <option value="scale">{isAr ? 'تكبير ناعم' : 'Scale Pop'}</option>
                  <option value="wipe">{isAr ? 'مسح أفقي' : 'Wipe Reveal'}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'تأثير مستمر' : 'Continuous Ambient Effect'}
                </label>
                <select
                  value={activeGraphic.continuousEffect}
                  onChange={(e) =>
                    patch({ continuousEffect: e.target.value as LowerThirdGraphic['continuousEffect'] })
                  }
                  className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
                >
                  <option value="none">{isAr ? 'بدون' : 'None'}</option>
                  <option value="subtle-shimmer">{isAr ? 'لمعة خفيفة' : 'Subtle Shimmer'}</option>
                  <option value="pulse-accent">{isAr ? 'نبض شريط التمييز' : 'Pulse Accent Bar'}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'إخفاء تلقائي بعد (ثواني · 0 = يدوي)' : 'Auto-Hide Timer (sec · 0 = manual)'}
                </label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={activeGraphic.autoHideSeconds}
                  onChange={(e) => patch({ autoHideSeconds: Math.max(0, Number(e.target.value || 0)) })}
                  className="w-full px-3 py-2 rounded-xl studio-well text-xs font-mono-tabular text-[var(--text-primary)]"
                />
              </div>

              {activeGraphic.anchor === 'custom' && (
                <>
                  <label className="space-y-1 text-xs">
                    <span>X: {activeGraphic.customXPct}%</span>
                    <input
                      type="range"
                      min={2}
                      max={75}
                      value={activeGraphic.customXPct}
                      onChange={(e) => patch({ customXPct: Number(e.target.value) })}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span>Y: {activeGraphic.customYPct}%</span>
                    <input
                      type="range"
                      min={5}
                      max={88}
                      value={activeGraphic.customYPct}
                      onChange={(e) => patch({ customYPct: Number(e.target.value) })}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                </>
              )}
            </div>
          )}

          {editorSubTab === 'queue' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-secondary)]">
                  {isAr
                    ? 'جهّز قائمة المتحدثين والآيات واعرضها بضغطة واحدة أثناء الخدمة'
                    : 'Stage upcoming speaker & scripture banners for 1-click live display'}
                </span>
                <button
                  type="button"
                  disabled={!canEditGraphics}
                  onClick={handleAddToQueue}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl studio-btn-primary text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  <span>{isAr ? 'أضف للقائمة' : 'Queue Current'}</span>
                </button>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto">
                {queue.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                    {isAr ? 'قائمة الجرافيكس فارغة.' : 'Lower-third cue queue is empty.'}
                  </p>
                ) : (
                  queue.map((item, idx) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl studio-well"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {item.primaryText}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate">
                          {item.secondaryText}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleMoveQueue(idx, -1)}
                          aria-label="Move up"
                          className="p-1 rounded studio-btn-secondary cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveQueue(idx, 1)}
                          aria-label="Move down"
                          className="p-1 rounded studio-btn-secondary cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onShowLive({ ...item, visible: true })}
                          className="px-2.5 py-1 rounded-lg studio-btn-primary text-[11px] font-semibold cursor-pointer"
                        >
                          {isAr ? 'عرض' : 'Show'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveQueue(item.id)}
                          aria-label="Remove from queue"
                          className="p-1 rounded text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </section>

        {/* Right: Live Lower-Third Card Preview & Saved Presets */}
        <section className="xl:col-span-5 studio-surface rounded-2xl p-4 space-y-4">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            {isAr ? 'معاينة الشريط والقوالب المحفوظة' : 'Lower-Third Preview & Presets'}
          </h3>

          {/* Live visual card mockup */}
          <div className="rounded-xl bg-[var(--bg-monitor)] border border-[var(--border-strong)] p-4 min-h-[130px] flex items-end justify-start relative overflow-hidden">
            <div
              dir={activeGraphic.textDirection === 'rtl' ? 'rtl' : activeGraphic.textDirection === 'ltr' ? 'ltr' : 'auto'}
              style={{
                background:
                  activeGraphic.backgroundType === 'gradient'
                    ? `linear-gradient(${activeGraphic.gradientAngle}deg, ${activeGraphic.backgroundColor}, ${activeGraphic.gradientColorTo})`
                    : activeGraphic.backgroundColor,
                opacity: activeGraphic.backgroundOpacity,
                borderColor: activeGraphic.borderColor,
                borderWidth: `${activeGraphic.borderWidth}px`,
                borderStyle: 'solid',
                borderRadius: `${activeGraphic.borderRadius}px`,
              }}
              className="w-full p-3 shadow-lg relative overflow-hidden"
            >
              {activeGraphic.showAccentBar && (
                <div
                  style={{ backgroundColor: activeGraphic.accentColor }}
                  className="absolute inset-y-0 start-0 w-1.5"
                />
              )}
              <div className="ps-2 space-y-0.5">
                {activeGraphic.badgeText && (
                  <span
                    style={{ backgroundColor: activeGraphic.accentColor, color: '#122330' }}
                    className="inline-block text-[10px] font-bold px-2 py-0.5 rounded mb-1"
                  >
                    {activeGraphic.badgeText}
                  </span>
                )}
                <div
                  style={{ color: activeGraphic.primaryTextColor }}
                  className="text-sm font-bold leading-snug"
                >
                  {activeGraphic.primaryText || (isAr ? 'النص الرئيسي' : 'Primary Text')}
                </div>
                {activeGraphic.secondaryText && (
                  <div
                    style={{ color: activeGraphic.secondaryTextColor }}
                    className="text-xs opacity-90"
                  >
                    {activeGraphic.secondaryText}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder={isAr ? 'حفظ كقالب باسم...' : 'Save preset as...'}
              className="flex-1 px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
            />
            <button
              type="button"
              disabled={!canEditGraphics || !presetName.trim()}
              onClick={async () => {
                await onSavePreset(presetName.trim(), activeGraphic);
                setPresetName('');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl studio-btn-primary text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>{isAr ? 'حفظ' : 'Save'}</span>
            </button>
          </div>

          <div className="space-y-2 max-h-56 overflow-y-auto">
            {presets.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl studio-well">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--text-primary)] truncate">{p.name}</div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">
                    {p.graphic.primaryText}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={!canEditGraphics}
                    onClick={() => onChangeGraphic({ ...p.graphic, visible: activeGraphic.visible })}
                    className="px-2.5 py-1 rounded-lg studio-btn-secondary text-[11px] font-semibold cursor-pointer"
                  >
                    {isAr ? 'تحميل' : 'Load'}
                  </button>
                  <button
                    type="button"
                    disabled={!canEditGraphics}
                    onClick={() => onShowLive({ ...p.graphic, visible: true })}
                    className="px-2.5 py-1 rounded-lg studio-btn-primary text-[11px] font-semibold cursor-pointer"
                  >
                    {isAr ? 'عرض' : 'Live'}
                  </button>
                  {!p.is_builtin && canEditGraphics && (
                    <button
                      type="button"
                      onClick={() => onDeletePreset(p.id)}
                      aria-label={`Delete preset ${p.name}`}
                      className="p-1.5 rounded-lg text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/10 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

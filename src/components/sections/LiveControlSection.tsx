import React, { useState } from 'react';
import {
  Edit3,
  LayoutDashboard,
  ListChecks,
  Monitor,
  Palette,
  Save,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { DashboardView } from '../DashboardView';
import { QuickServiceWorkspace } from '../QuickServiceWorkspace';
import { ServicePlannerView } from '../ServicePlannerView';
import { MultiDisplayPanel } from '../MultiDisplayPanel';
import { VoiceAssistantView } from '../VoiceAssistantView';
import { openStageWindow, type DetectedDisplayInfo } from '../../hooks/usePresentationSync';
import { AnimatedModal, AnimatedTabBar, SectionTransition } from '../ui/MotionPrimitives';
import { useToast } from '../ui/ToastProvider';
import type {
  AIMode,
  AgentRoleKey,
  AiRequestStatus,
  BibleTranslationCode,
  BibleVerse,
  DisplayConfig,
  Hymn,
  MediaItem,
  PresentationState,
  ServicePlaylistItem,
  UILanguage,
} from '../../shared/types';

export type LiveSubTab = 'console' | 'servicePlanner' | 'quickService' | 'displays' | 'voice';

interface LiveControlSectionProps {
  lang: UILanguage;
  state: PresentationState;
  subTab: LiveSubTab;
  onChangeSubTab: (tab: LiveSubTab) => void;
  defaultTranslation: BibleTranslationCode;
  aiMode: AIMode;
  aiModel?: string;
  userRole?: AgentRoleKey;
  allowOnlineHymnDiscovery?: boolean;
  autoOnlineHymnFallback?: boolean;
  aiStatus?: AiRequestStatus | null;
  onChangeAIMode: (mode: AIMode) => void;
  onChangeAIModel?: (model: string) => void;
  onChangeUserRole?: (role: AgentRoleKey) => void;
  onToggleOnlineHymnDiscovery?: (val: boolean) => void;
  onNext: () => void;
  onPrev: () => void;
  onGoto: (index: number) => void;
  onUpdateControls: (updates: Record<string, unknown>) => void;
  onConfirmSuggestion: (id: string) => void;
  onDismissSuggestion: (id: string) => void;
  onPresentBibleVerse: (verse: BibleVerse) => void;
  onPreviewBibleVerse: (verse: BibleVerse) => void;
  onPresentHymn: (hymn: Hymn) => void;
  onPreviewHymn: (hymn: Hymn) => void;
  onPresentMedia: (item: MediaItem) => void;
  onPreviewMedia: (item: MediaItem) => void;
  onPresentCustom: (slide: { title: string; subtitle?: string; body: string; secondaryBody?: string }) => void;
  onOpenProjector: (channel?: 'primary' | 'secondary', display?: DetectedDisplayInfo | null) => void;
  onCloseProjector: (channel?: 'primary' | 'secondary' | 'all') => void;
  onFullscreenProjector: (channel?: 'primary' | 'secondary') => void;
  onControlVideo: (cmd: {
    playing?: boolean;
    seekToSec?: number;
    volume?: number;
    muted?: boolean;
    loop?: boolean;
  }) => void;
  onGotoPreview: (index: number) => void;
  onSendPreviewLive: () => void;
  onClearPreview: () => void;
  onAddPlaylistCue: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onActivatePlaylistCue: (cueId: string, target: 'live' | 'preview') => void;
  onMovePlaylistCue: (cueId: string, direction: 'up' | 'down') => void;
  onRemovePlaylistCue: (cueId: string) => void;
  onClearPlaylist: () => void;
  onEditLiveSlide: (slideIndex: number, patch: { title?: string; subtitle?: string; body?: string; secondaryBody?: string }) => void;
  onEditPreviewSlide: (slideIndex: number, patch: { title?: string; subtitle?: string; body?: string; secondaryBody?: string }) => void;
  onUpdateDisplayConfig: (patch: Partial<DisplayConfig>) => void;
  onSendPreviewToSecondary: () => void;
  onControlSecondary: (updates: { isPresenting?: boolean; isBlackScreen?: boolean; delta?: number }) => void;
  onClearSecondary: () => void;
  onJumpToBible: () => void;
  onJumpToHymns: () => void;
  onJumpToThemes: () => void;
  onNavigateAppView?: (
    section: 'live' | 'liveStudio' | 'bibleHymns' | 'presentations' | 'mediaLibrary' | 'settings',
    subTab?: string
  ) => void;
  onRefreshPresentation?: () => void;
}

export const LiveControlSection: React.FC<LiveControlSectionProps> = ({
  lang,
  state,
  subTab,
  onChangeSubTab,
  defaultTranslation,
  aiMode,
  aiModel,
  userRole,
  allowOnlineHymnDiscovery,
  autoOnlineHymnFallback,
  aiStatus,
  onChangeAIMode,
  onChangeAIModel,
  onChangeUserRole,
  onToggleOnlineHymnDiscovery,
  onNext,
  onPrev,
  onGoto,
  onUpdateControls,
  onConfirmSuggestion,
  onDismissSuggestion,
  onPresentBibleVerse,
  onPreviewBibleVerse,
  onPresentHymn,
  onPreviewHymn,
  onPresentMedia,
  onPreviewMedia,
  onPresentCustom,
  onOpenProjector,
  onCloseProjector,
  onFullscreenProjector,
  onControlVideo,
  onGotoPreview,
  onSendPreviewLive,
  onClearPreview,
  onAddPlaylistCue,
  onActivatePlaylistCue,
  onMovePlaylistCue,
  onRemovePlaylistCue,
  onClearPlaylist,
  onEditLiveSlide,
  onEditPreviewSlide,
  onUpdateDisplayConfig,
  onSendPreviewToSecondary,
  onControlSecondary,
  onClearSecondary,
  onJumpToBible,
  onJumpToHymns,
  onJumpToThemes,
  onNavigateAppView,
  onRefreshPresentation,
}) => {
  const { pushToast } = useToast();
  const [editTarget, setEditTarget] = useState<'live' | 'preview' | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftSubtitle, setDraftSubtitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftSecondary, setDraftSecondary] = useState('');

  const liveSlide = state.slides[state.currentSlideIndex];
  const previewSlide = state.preview?.slides[state.preview.currentSlideIndex];

  const openEditor = (target: 'live' | 'preview') => {
    const s = target === 'live' ? liveSlide : previewSlide;
    if (!s) return;
    setEditTarget(target);
    setDraftTitle(s.title || '');
    setDraftSubtitle(s.subtitle || '');
    setDraftBody(s.body || '');
    setDraftSecondary(s.secondaryBody || '');
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editTarget === 'live') {
      onEditLiveSlide(state.currentSlideIndex, {
        title: draftTitle,
        subtitle: draftSubtitle || undefined,
        body: draftBody,
        secondaryBody: draftSecondary || undefined,
      });
      pushToast(lang === 'ar' ? 'تم تحديث نص الشاشة المباشرة' : 'Live slide text updated', 'success');
    } else if (editTarget === 'preview' && state.preview) {
      onEditPreviewSlide(state.preview.currentSlideIndex, {
        title: draftTitle,
        subtitle: draftSubtitle || undefined,
        body: draftBody,
        secondaryBody: draftSecondary || undefined,
      });
      pushToast(lang === 'ar' ? 'تم تحديث نص المعاينة' : 'Preview slide text updated', 'success');
    }
    setEditTarget(null);
  };

  const tabs: Array<{ id: LiveSubTab; label: string; icon: typeof LayoutDashboard; testId: string }> = [
    {
      id: 'console',
      label: lang === 'ar' ? 'لوحة البث المباشر' : 'Live Control',
      icon: LayoutDashboard,
      testId: 'live-subtab-console',
    },
    {
      id: 'servicePlanner',
      label: lang === 'ar' ? 'مخطط الخدمة (Planner)' : 'Service Planner',
      icon: ListChecks,
      testId: 'live-subtab-servicePlanner',
    },
    {
      id: 'quickService',
      label: lang === 'ar' ? 'وضع الخدمة السريع' : 'Quick Service Mode',
      icon: Zap,
      testId: 'live-subtab-quickService',
    },
    {
      id: 'displays',
      label: lang === 'ar' ? 'تعدد الشاشات والبروجكتور' : 'Displays & Outputs',
      icon: Monitor,
      testId: 'live-subtab-displays',
    },
    {
      id: 'voice',
      label: lang === 'ar' ? 'المساعد الذكي للخدمة' : 'AI Service Assistant',
      icon: Sparkles,
      testId: 'live-subtab-voice',
    },
  ];

  return (
    <div className="space-y-5">
      {/* Sub-view Bar + Quick Live/Preview Inline Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AnimatedTabBar
          layoutId="churchly-live-subtabs"
          tabs={tabs}
          activeId={subTab}
          onChange={onChangeSubTab}
        />

        {subTab === 'console' && (
          <div className="flex flex-wrap items-center gap-2">
            {liveSlide &&
              (liveSlide.itemType === 'bible' ||
                liveSlide.itemType === 'hymn' ||
                liveSlide.itemType === 'custom' ||
                liveSlide.itemType === 'audio') && (
                <button
                  type="button"
                  onClick={() => openEditor('live')}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                  <span>{lang === 'ar' ? 'تعديل نص المباشر' : 'Edit Live Text'}</span>
                </button>
              )}

            {previewSlide &&
              (previewSlide.itemType === 'bible' ||
                previewSlide.itemType === 'hymn' ||
                previewSlide.itemType === 'custom' ||
                previewSlide.itemType === 'audio') && (
                <button
                  type="button"
                  onClick={() => openEditor('preview')}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                  <span>{lang === 'ar' ? 'تعديل نص المعاينة' : 'Edit Preview Text'}</span>
                </button>
              )}

            <button
              type="button"
              onClick={onJumpToThemes}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Palette className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
              <span>{lang === 'ar' ? 'الخلفيات والخطوط' : 'Background & Theme'}</span>
            </button>
          </div>
        )}
      </div>

      <SectionTransition transitionKey={subTab}>
        {subTab === 'console' && (
          <DashboardView
            lang={lang}
            state={state}
            defaultTranslation={defaultTranslation}
            onNext={onNext}
            onPrev={onPrev}
            onGoto={onGoto}
            onUpdateControls={onUpdateControls}
            onConfirmSuggestion={onConfirmSuggestion}
            onDismissSuggestion={onDismissSuggestion}
            onPresentBibleVerse={onPresentBibleVerse}
            onPreviewBibleVerse={onPreviewBibleVerse}
            onPresentHymn={onPresentHymn}
            onPreviewHymn={onPreviewHymn}
            onOpenProjector={() => onOpenProjector('primary')}
            onCloseProjector={() => onCloseProjector('all')}
            onFullscreenProjector={() => onFullscreenProjector('primary')}
            onControlVideo={onControlVideo}
            onGotoPreview={onGotoPreview}
            onSendPreviewLive={onSendPreviewLive}
            onClearPreview={onClearPreview}
            onAddPlaylistCue={onAddPlaylistCue}
            onActivatePlaylistCue={onActivatePlaylistCue}
            onMovePlaylistCue={onMovePlaylistCue}
            onRemovePlaylistCue={onRemovePlaylistCue}
            onClearPlaylist={onClearPlaylist}
            onNavigateTab={(target) => {
              if (target === 'bible') onJumpToBible();
              else if (target === 'hymns') onJumpToHymns();
              else if (target === 'voice') onChangeSubTab('voice');
              else if (target === 'presentation') onJumpToThemes();
              else if (target === 'remote') onChangeSubTab('displays');
            }}
          />
        )}

        {subTab === 'servicePlanner' && (
          <ServicePlannerView
            lang={lang}
            onRefreshPresentation={() => onRefreshPresentation?.()}
            onOpenStageDisplay={() => openStageWindow()}
          />
        )}

        {subTab === 'quickService' && (
          <QuickServiceWorkspace
            lang={lang}
            state={state}
            defaultTranslation={defaultTranslation}
            onNext={onNext}
            onPrev={onPrev}
            onGoto={onGoto}
            onGotoPreview={onGotoPreview}
            onSendPreviewLive={onSendPreviewLive}
            onClearPreview={onClearPreview}
            onUpdateControls={onUpdateControls}
            onOpenProjector={() => onOpenProjector('primary')}
            onCloseProjector={() => onCloseProjector('all')}
            onFullscreenProjector={() => onFullscreenProjector('primary')}
            onControlVideo={onControlVideo}
            onPresentVerse={onPresentBibleVerse}
            onPreviewVerse={onPreviewBibleVerse}
            onPresentHymn={onPresentHymn}
            onPreviewHymn={onPreviewHymn}
            onPresentMedia={onPresentMedia}
            onPreviewMedia={onPreviewMedia}
            onPresentCustom={onPresentCustom}
            onAddPlaylistCue={onAddPlaylistCue}
            onActivatePlaylistCue={onActivatePlaylistCue}
            onMovePlaylistCue={onMovePlaylistCue}
            onRemovePlaylistCue={onRemovePlaylistCue}
            onClearPlaylist={onClearPlaylist}
            onEditLiveSlide={onEditLiveSlide}
            onEditPreviewSlide={onEditPreviewSlide}
          />
        )}

        {subTab === 'displays' && (
          <MultiDisplayPanel
            lang={lang}
            state={state}
            onOpenProjector={onOpenProjector}
            onFullscreenProjector={onFullscreenProjector}
            onCloseProjector={onCloseProjector}
            onUpdateDisplayConfig={onUpdateDisplayConfig}
            onSendPreviewToSecondary={onSendPreviewToSecondary}
            onControlSecondary={onControlSecondary}
            onClearSecondary={onClearSecondary}
          />
        )}

        {subTab === 'voice' && (
          <VoiceAssistantView
            lang={lang}
            state={state}
            defaultTranslation={defaultTranslation}
            aiMode={aiMode}
            aiModel={aiModel}
            userRole={userRole}
            allowOnlineHymnDiscovery={allowOnlineHymnDiscovery}
            autoOnlineHymnFallback={autoOnlineHymnFallback}
            aiStatus={aiStatus}
            onUpdateControls={onUpdateControls}
            onConfirmSuggestion={onConfirmSuggestion}
            onDismissSuggestion={onDismissSuggestion}
            onChangeAIMode={onChangeAIMode}
            onChangeAIModel={onChangeAIModel}
            onChangeUserRole={onChangeUserRole}
            onToggleOnlineHymnDiscovery={onToggleOnlineHymnDiscovery}
            onNavigateAppView={onNavigateAppView}
          />
        )}
      </SectionTransition>

      {/* Inline Slide Text Editor Modal */}
      <AnimatedModal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        ariaLabel={
          editTarget === 'live'
            ? lang === 'ar'
              ? 'تعديل نص الشاشة المباشرة'
              : 'Edit Live Slide Text'
            : lang === 'ar'
            ? 'تعديل نص شاشة المعاينة'
            : 'Edit Preview Slide Text'
        }
      >
        <form onSubmit={handleSaveEdit} className="p-5 space-y-3.5">
          <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-hairline)]">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {editTarget === 'live'
                ? lang === 'ar'
                  ? 'تعديل نص الشاشة المباشرة (LIVE)'
                  : 'Edit Live Slide Text'
                : lang === 'ar'
                ? 'تعديل نص شاشة المعاينة (PREVIEW)'
                : 'Edit Preview Slide Text'}
            </h3>
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder={lang === 'ar' ? 'العنوان' : 'Title'}
              className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-2 text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={draftSubtitle}
              onChange={(e) => setDraftSubtitle(e.target.value)}
              placeholder={lang === 'ar' ? 'العنوان الفرعي' : 'Subtitle'}
              className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-2 text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </div>

          <textarea
            rows={4}
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            placeholder={lang === 'ar' ? 'النص المعروض على البروجكتور...' : 'Primary display text...'}
            className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />

          <textarea
            rows={2}
            value={draftSecondary}
            onChange={(e) => setDraftSecondary(e.target.value)}
            placeholder={lang === 'ar' ? 'النص الثانوي / الترجمة (اختياري)' : 'Secondary text (optional)'}
            className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="studio-btn-secondary px-3.5 py-2 text-xs rounded-lg font-medium cursor-pointer"
            >
              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'حفظ وتحديث' : 'Save & Apply'}</span>
            </button>
          </div>
        </form>
      </AnimatedModal>
    </div>
  );
};

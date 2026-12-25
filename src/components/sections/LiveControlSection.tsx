import React, { useState } from 'react';
import { ArrowLeft, Save, X } from 'lucide-react';
import { DashboardView } from '../DashboardView';
import { QuickServiceWorkspace } from '../QuickServiceWorkspace';
import { type DetectedDisplayInfo } from '../../hooks/usePresentationSync';
import { AnimatedModal, SectionTransition } from '../ui/MotionPrimitives';
import { useToast } from '../ui/ToastProvider';
import type {
  BibleTranslationCode,
  BibleVerse,
  Hymn,
  MediaItem,
  PresentationState,
  ServicePlaylistItem,
  UILanguage,
} from '../../shared/types';

export type LiveSubTab = 'console' | 'quickService';

interface LiveControlSectionProps {
  lang: UILanguage;
  state: PresentationState;
  subTab: LiveSubTab;
  onChangeSubTab: (tab: LiveSubTab) => void;
  defaultTranslation: BibleTranslationCode;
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
  onDuplicatePlaylistCue?: (cueId: string) => void;
  onToggleSkipPlaylistCue?: (cueId: string) => void;
  onRemovePlaylistCue: (cueId: string) => void;
  onClearPlaylist: () => void;
  onEditLiveSlide: (slideIndex: number, patch: { title?: string; subtitle?: string; body?: string; secondaryBody?: string }) => void;
  onEditPreviewSlide: (slideIndex: number, patch: { title?: string; subtitle?: string; body?: string; secondaryBody?: string }) => void;
  onJumpToBible?: () => void;
  onJumpToHymns?: () => void;
  onJumpToThemes?: () => void;
  onOpenAiAssistant: () => void;
  onRefreshState?: () => void;
}

export const LiveControlSection: React.FC<LiveControlSectionProps> = ({
  lang,
  state,
  subTab,
  onChangeSubTab,
  defaultTranslation,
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
  onDuplicatePlaylistCue,
  onToggleSkipPlaylistCue,
  onRemovePlaylistCue,
  onClearPlaylist,
  onEditLiveSlide,
  onEditPreviewSlide,
  onOpenAiAssistant,
  onRefreshState,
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

  return (
    <div className="space-y-4">
      {subTab === 'quickService' && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 studio-surface rounded-xl">
          <span className="text-xs font-semibold text-[var(--accent-ink)]">
            {lang === 'ar' ? 'وضع الخدمة السريع نشط' : 'Quick Service Mode Active'}
          </span>
          <button
            type="button"
            onClick={() => onChangeSubTab('console')}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
            <span>{lang === 'ar' ? 'العودة للتحكم المباشر' : 'Back to Direct Control'}</span>
          </button>
        </div>
      )}

      <SectionTransition transitionKey={subTab}>
        {subTab === 'quickService' ? (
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
        ) : (
          <DashboardView
            lang={lang}
            state={state}
            onNext={onNext}
            onPrev={onPrev}
            onGoto={onGoto}
            onUpdateControls={onUpdateControls}
            onConfirmSuggestion={onConfirmSuggestion}
            onDismissSuggestion={onDismissSuggestion}
            onControlVideo={onControlVideo}
            onGotoPreview={onGotoPreview}
            onSendPreviewLive={onSendPreviewLive}
            onClearPreview={onClearPreview}
            onAddPlaylistCue={onAddPlaylistCue}
            onActivatePlaylistCue={onActivatePlaylistCue}
            onMovePlaylistCue={onMovePlaylistCue}
            onDuplicatePlaylistCue={onDuplicatePlaylistCue}
            onToggleSkipPlaylistCue={onToggleSkipPlaylistCue}
            onRemovePlaylistCue={onRemovePlaylistCue}
            onClearPlaylist={onClearPlaylist}
            onOpenEditor={openEditor}
            onOpenAiAssistant={onOpenAiAssistant}
            onOpenProjector={() => onOpenProjector('primary')}
            onRefreshState={onRefreshState}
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

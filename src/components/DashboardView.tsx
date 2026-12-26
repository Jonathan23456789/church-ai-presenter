import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Edit3,
  Eraser,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Monitor,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  SkipForward,
  Snowflake,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { SlideCanvas } from './SlideCanvas';
import { ServicePlaylistPanel } from './ServicePlaylistPanel';
import { LiveVideoRemoteStrip } from './LiveVideoRemoteStrip';
import { AnimatedModal, LiveBeacon, PrevNextPager } from './ui/MotionPrimitives';
import { useSequentialNavigation } from '../hooks/useSequentialNavigation';
import { useToast } from './ui/ToastProvider';
import { studioFetch } from '../utils/studioApi';
import {
  computeServiceTimelineMetrics,
  formatMinutesSeconds,
} from '../shared/servicePlannerUtils';
import type {
  LiveServiceNote,
  PresentationState,
  ServiceCueKind,
  ServicePlaylistItem,
  UILanguage,
} from '../shared/types';

interface DashboardViewProps {
  lang: UILanguage;
  state: PresentationState;
  onNext: () => void;
  onPrev: () => void;
  onGoto: (index: number) => void;
  onUpdateControls: (updates: Record<string, unknown>) => void;
  onConfirmSuggestion: (id: string) => void;
  onDismissSuggestion: (id: string) => void;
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
  onAddPlaylistCue?: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onActivatePlaylistCue: (cueId: string, target: 'live' | 'preview') => void;
  onMovePlaylistCue: (cueId: string, direction: 'up' | 'down') => void;
  onDuplicatePlaylistCue?: (cueId: string) => void;
  onToggleSkipPlaylistCue?: (cueId: string) => void;
  onRemovePlaylistCue: (cueId: string) => void;
  onClearPlaylist: () => void;
  onOpenEditor?: (target: 'live' | 'preview') => void;
  onOpenAiAssistant: () => void;
  onOpenProjector?: () => void;
  onRefreshState?: () => void;
}

const CUE_KIND_LABELS: Record<ServiceCueKind, { ar: string; en: string }> = {
  general: { ar: 'عام', en: 'General' },
  audio: { ar: 'صوت', en: 'Audio' },
  video: { ar: 'فيديو', en: 'Video' },
  speaker: { ar: 'متكلم', en: 'Speaker' },
  lighting: { ar: 'إضاءة', en: 'Lighting' },
  stage: { ar: 'منصة', en: 'Stage' },
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  lang,
  state,
  onNext,
  onPrev,
  onGoto,
  onUpdateControls,
  onConfirmSuggestion,
  onDismissSuggestion,
  onControlVideo,
  onGotoPreview,
  onSendPreviewLive,
  onClearPreview,
  onActivatePlaylistCue,
  onMovePlaylistCue,
  onDuplicatePlaylistCue,
  onToggleSkipPlaylistCue,
  onRemovePlaylistCue,
  onClearPlaylist,
  onOpenEditor,
  onOpenAiAssistant,
  onOpenProjector,
  onRefreshState,
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();

  // Active monitor focus for stepper, chips, and mobile tabbed layout
  const [displayTab, setDisplayTab] = useState<'program' | 'preview'>('program');

  // Explicit contextual output destinations (never auto-publish private Stage items to Connect)
  const [destProjector, setDestProjector] = useState(true);
  const [destStage, setDestStage] = useState(true);
  const [destConnect, setDestConnect] = useState(false);
  const [publishingDest, setPublishingDest] = useState(false);

  // Compact contextual drawers (replace large permanently stacked panels)
  const [activeDrawer, setActiveDrawer] = useState<'cues' | 'handoff' | 'notes' | 'emergency' | null>(null);

  // Cues state (/api/service-flow/cues)
  const [cueTitleDraft, setCueTitleDraft] = useState('');
  const [cueNoteDraft, setCueNoteDraft] = useState('');
  const [cueKindDraft, setCueKindDraft] = useState<ServiceCueKind>('general');

  // Speaker handoff state (/api/service-flow/handoff/trigger)
  const [handoffToDraft, setHandoffToDraft] = useState('');
  const [handoffMsgDraft, setHandoffMsgDraft] = useState('');
  const [handoffBusy, setHandoffBusy] = useState(false);

  // Emergency state (/api/service-flow/emergency/*)
  const [jumpCueId, setJumpCueId] = useState('');
  const [insertTitle, setInsertTitle] = useState('');
  const [insertBody, setInsertBody] = useState('');
  const [insertSpeaker, setInsertSpeaker] = useState('');
  const [blackoutConfirmOpen, setBlackoutConfirmOpen] = useState(false);

  // Private Live Notes state (/api/service-notes)
  const [noteId, setNoteId] = useState<number | undefined>(undefined);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteSaveStatus, setNoteSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [notesHistory, setNotesHistory] = useState<LiveServiceNote[]>([]);
  const [noteSearch, setNoteSearch] = useState('');
  const autoSaveTimerRef = useRef<number | null>(null);
  const skipNextAutosaveRef = useRef(false);

  const currentSlide = state.slides[state.currentSlideIndex];
  const nextProgramSlide = state.slides[state.currentSlideIndex + 1];
  const preview = state.preview;
  const previewSlide = preview?.slides[preview.currentSlideIndex];
  const nextPreviewSlide = preview?.slides[preview.currentSlideIndex + 1];
  const hasPreview = Boolean(preview && preview.slides.length > 0);
  const showingPreview = displayTab === 'preview';

  const activeDeckSlides = showingPreview ? preview?.slides || [] : state.slides;
  const activeDeckIndex = showingPreview ? preview?.currentSlideIndex || 0 : state.currentSlideIndex;
  const canStepPrev = activeDeckSlides.length > 0 && activeDeckIndex > 0;
  const canStepNext = activeDeckSlides.length > 0 && activeDeckIndex < activeDeckSlides.length - 1;

  const activeCues = useMemo(
    () => (state.serviceCues || []).filter((c) => !c.dismissed),
    [state.serviceCues]
  );
  const handoff = state.speakerHandoff;
  const activeCue = useMemo(
    () => (state.servicePlaylist || []).find((c) => c.id === state.activeCueId) || null,
    [state.servicePlaylist, state.activeCueId]
  );
  const nextQueueItem = useMemo(() => {
    const list = state.servicePlaylist || [];
    const idx = activeCue ? list.findIndex((c) => c.id === activeCue.id) : -1;
    return list.find((c, i) => i > idx && !c.skipped) || null;
  }, [state.servicePlaylist, activeCue]);

  const metrics = useMemo(
    () => computeServiceTimelineMetrics(state.serviceTimeline, Date.now()),
    [state.serviceTimeline, activeDrawer]
  );

  const activeServicePlanId = state.stageDisplay?.activeServicePlanId ?? null;
  const activeSegmentId = state.activeCueId || (activeCue ? activeCue.id : 'general');
  const activeSegmentTitle =
    activeCue?.title || state.serviceTimeline?.currentSegmentTitle || state.activeTitle || (isAr ? 'عام' : 'General');

  const handleStepPrev = () => {
    if (showingPreview) {
      if (preview && preview.currentSlideIndex > 0) {
        onGotoPreview(preview.currentSlideIndex - 1);
      }
    } else {
      onPrev();
    }
  };

  const handleStepNext = () => {
    if (showingPreview) {
      if (preview && preview.currentSlideIndex < preview.slides.length - 1) {
        onGotoPreview(preview.currentSlideIndex + 1);
      }
    } else {
      onNext();
    }
  };

  const { swipeHandlers } = useSequentialNavigation({
    enabled: activeDeckSlides.length > 1,
    canPrev: canStepPrev,
    canNext: canStepNext,
    onPrev: handleStepPrev,
    onNext: handleStepNext,
    dir: isAr ? 'rtl' : 'ltr',
  });

  // Broadcast transition triggers: CUT, FADE, AUTO, TAKE
  const activeTransition = state.theme?.transitionType || 'fade';
  const triggerTransition = (mode: 'cut' | 'fade' | 'auto' | 'take') => {
    if (!hasPreview) {
      // Allow operator to toggle transition preset even when no preview is staged
      if (mode === 'cut') {
        onUpdateControls({ theme: { transitionType: 'none' } });
        pushToast(isAr ? 'تم ضبط الانتقال على CUT الفوري' : 'Transition set to instant CUT', 'info');
      } else if (mode === 'fade') {
        onUpdateControls({ theme: { transitionType: 'fade' } });
        pushToast(isAr ? 'تم ضبط الانتقال على FADE التدريجي' : 'Transition set to smooth FADE', 'info');
      } else if (mode === 'auto') {
        onUpdateControls({ theme: { transitionType: 'crossfade' } });
        pushToast(isAr ? 'تم ضبط الانتقال التلقائي AUTO' : 'Transition set to AUTO crossfade', 'info');
      }
      return;
    }
    if (mode === 'cut') {
      onUpdateControls({ theme: { transitionType: 'none' } });
    } else if (mode === 'fade') {
      onUpdateControls({ theme: { transitionType: 'fade' } });
    } else if (mode === 'auto') {
      onUpdateControls({ theme: { transitionType: activeTransition === 'none' ? 'crossfade' : activeTransition } });
    }
    onSendPreviewLive();
    setDisplayTab('program');
  };

  // Explicit contextual publishing to selected destinations only
  const handlePublishToSelected = async () => {
    if (!destProjector && !destStage && !destConnect) {
      pushToast(isAr ? 'اختر وجهة واحدة على الأقل قبل النشر' : 'Select at least one destination', 'error');
      return;
    }
    setPublishingDest(true);
    const done: string[] = [];
    try {
      if (destProjector) {
        if (hasPreview) {
          onSendPreviewLive();
        }
        onUpdateControls({ isPresenting: true, isBlackScreen: false });
        done.push(isAr ? 'البروجكتور' : 'Projector');
      }
      if (destStage) {
        await studioFetch('/api/stage/update', {
          method: 'POST',
          body: JSON.stringify({
            currentTitle: currentSlide?.title || state.activeTitle || '',
            nextTitle: nextQueueItem?.title || nextProgramSlide?.title || '',
          }),
        }).catch(() => {});
        done.push(isAr ? 'المنصة (خاص)' : 'Stage (Private)');
      }
      if (destConnect) {
        const targetSlide = showingPreview && previewSlide ? previewSlide : currentSlide;
        if (targetSlide) {
          await studioFetch('/api/studio/connect/publications', {
            method: 'POST',
            body: JSON.stringify({
              entityType: targetSlide.itemType === 'bible' ? 'scripture' : 'announcement',
              title: targetSlide.title || state.activeTitle || (isAr ? 'محتوى مباشر' : 'Live Share'),
              body: targetSlide.body || '',
              isPublished: true,
            }),
          });
          done.push('Churchly Connect');
        }
      }
      pushToast(
        isAr ? `تم الإرسال إلى: ${done.join(' · ')}` : `Sent to: ${done.join(' · ')}`,
        'success'
      );
      onRefreshState?.();
    } catch (err) {
      pushToast((err as Error).message || (isAr ? 'تعذر إكمال النشر' : 'Publish failed'), 'error');
    } finally {
      setPublishingDest(false);
    }
  };

  // Notes fetching & autosave
  const fetchNotesHistory = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (noteSearch.trim()) params.set('q', noteSearch.trim());
      if (activeServicePlanId) params.set('servicePlanId', String(activeServicePlanId));
      const rows = await studioFetch<LiveServiceNote[]>(`/api/service-notes?${params.toString()}`);
      if (Array.isArray(rows)) {
        setNotesHistory(rows);
      }
    } catch {
      // ignore transient error
    }
  }, [activeServicePlanId, noteSearch]);

  useEffect(() => {
    if (activeDrawer === 'notes') {
      fetchNotesHistory();
    }
  }, [activeDrawer, fetchNotesHistory]);

  const persistNote = useCallback(
    async (text: string, existingId?: number) => {
      if (!text.trim() && !existingId) return;
      setNoteSaveStatus('saving');
      try {
        const saved = await studioFetch<LiveServiceNote>('/api/service-notes', {
          method: 'POST',
          body: JSON.stringify({
            id: existingId,
            service_plan_id: activeServicePlanId,
            segment_id: activeSegmentId,
            segment_title: activeSegmentTitle,
            note_text: text,
            timestamp_sec: metrics.actualElapsedSec,
          }),
        });
        setNoteId(saved.id);
        setNoteSaveStatus('saved');
        fetchNotesHistory();
      } catch {
        setNoteSaveStatus('error');
      }
    },
    [activeSegmentId, activeSegmentTitle, activeServicePlanId, fetchNotesHistory, metrics.actualElapsedSec]
  );

  useEffect(() => {
    if (skipNextAutosaveRef.current) {
      skipNextAutosaveRef.current = false;
      return;
    }
    if (!noteDraft.trim() && !noteId) return;
    setNoteSaveStatus('saving');
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => {
      persistNote(noteDraft, noteId);
    }, 800);
    return () => {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    };
  }, [noteDraft, noteId, persistNote]);

  const handleAddCue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cueTitleDraft.trim()) return;
    try {
      await studioFetch('/api/service-flow/cues', {
        method: 'POST',
        body: JSON.stringify({
          segmentId: activeSegmentId,
          title: cueTitleDraft.trim(),
          note: cueNoteDraft.trim(),
          cueKind: cueKindDraft,
        }),
      });
      setCueTitleDraft('');
      setCueNoteDraft('');
      onRefreshState?.();
      pushToast(isAr ? 'تمت إضافة التذكير الخاص' : 'Private operator cue added', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Failed to add cue', 'error');
    }
  };

  const handleDismissCue = async (cueId: string) => {
    await studioFetch(`/api/service-flow/cues/${cueId}/dismiss`, { method: 'POST' }).catch(() => {});
    onRefreshState?.();
  };

  const handleTriggerHandoff = async () => {
    const targetSpeaker = handoffToDraft.trim() || handoff?.nextSpeaker || '';
    if (!targetSpeaker) {
      pushToast(isAr ? 'أدخل اسم المتكلم القادم أولاً' : 'Enter target speaker name first', 'error');
      return;
    }
    setHandoffBusy(true);
    try {
      await studioFetch('/api/service-flow/handoff/trigger', {
        method: 'POST',
        body: JSON.stringify({
          toSpeaker: targetSpeaker,
          fromSpeaker: handoff?.currentSpeaker || '',
          segmentTitle: handoff?.nextSegmentTitle || activeSegmentTitle,
          message: handoffMsgDraft.trim(),
        }),
      });
      setHandoffMsgDraft('');
      onRefreshState?.();
      pushToast(isAr ? 'تم إرسال التسليم إلى شاشة المنصة فقط' : 'Handoff sent to Stage only', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Handoff trigger failed', 'error');
    } finally {
      setHandoffBusy(false);
    }
  };

  const handleEmergencySkip = async () => {
    try {
      await studioFetch('/api/service-flow/emergency/skip', { method: 'POST' });
      onRefreshState?.();
      pushToast(isAr ? 'تم التخطي للفقرة التالية' : 'Skipped to next cue', 'info');
    } catch (err) {
      pushToast((err as Error).message || (isAr ? 'لا توجد فقرة تالية' : 'No remaining cue'), 'error');
    }
  };

  const handleEmergencyJump = async () => {
    const targetId = jumpCueId || state.servicePlaylist?.[0]?.id;
    if (!targetId) return;
    try {
      await studioFetch('/api/service-flow/emergency/jump', {
        method: 'POST',
        body: JSON.stringify({ cueId: targetId }),
      });
      onRefreshState?.();
      pushToast(isAr ? 'تم الانتقال المباشر للفقرة' : 'Jumped to selected cue', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Jump failed', 'error');
    }
  };

  const handleEmergencyInsert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!insertTitle.trim()) return;
    try {
      await studioFetch('/api/service-flow/emergency/insert', {
        method: 'POST',
        body: JSON.stringify({
          title: insertTitle.trim(),
          body: insertBody.trim() || insertTitle.trim(),
          speakerName: insertSpeaker.trim() || undefined,
        }),
      });
      setInsertTitle('');
      setInsertBody('');
      setInsertSpeaker('');
      onRefreshState?.();
      pushToast(isAr ? 'تم عرض الفقرة الطارئة وحفظ السابقة' : 'Emergency slide live (previous saved)', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Emergency insert failed', 'error');
    }
  };

  const handleEmergencyReturn = async () => {
    try {
      await studioFetch('/api/service-flow/emergency/return', { method: 'POST' });
      onRefreshState?.();
      pushToast(isAr ? 'تمت العودة للفقرة السابقة' : 'Returned to interrupted cue', 'success');
    } catch {
      pushToast(isAr ? 'لا توجد فقرة سابقة للعودة إليها' : 'No interrupted item', 'error');
    }
  };

  const handleConfirmBlackoutStop = async () => {
    try {
      await studioFetch('/api/service-flow/emergency/blackout-stop', {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
      });
      onRefreshState?.();
      pushToast(isAr ? 'تم تفعيل الإظلام والإيقاف الطارئ' : 'Emergency blackout & stop active', 'info');
    } catch (err) {
      pushToast((err as Error).message || 'Blackout failed', 'error');
    } finally {
      setBlackoutConfirmOpen(false);
      setActiveDrawer(null);
    }
  };

  const handleDeleteNote = async (id: number) => {
    await studioFetch(`/api/service-notes/${id}`, { method: 'DELETE' }).catch(() => {});
    if (noteId === id) {
      skipNextAutosaveRef.current = true;
      setNoteId(undefined);
      setNoteDraft('');
      setNoteSaveStatus('idle');
    }
    fetchNotesHistory();
  };

  const editableSlide = showingPreview ? previewSlide : currentSlide;
  const isSlideTextEditable = Boolean(
    editableSlide &&
      (editableSlide.itemType === 'bible' ||
        editableSlide.itemType === 'hymn' ||
        editableSlide.itemType === 'custom' ||
        editableSlide.itemType === 'audio')
  );
  const hasPlaylist = (state.servicePlaylist || []).length > 0;
  const isLiveOnAir = state.isPresenting && !state.isBlackScreen;

  return (
    <div className="space-y-3" data-testid="direct-control-workspace">
      {/* Main Broadcast Console Grid: Zone A (Display + Controls + Context Bar) | Zone B (Service Queue) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        {/* ZONE A: Main Production Display + Transitions + Contextual Stage/Publishing Bar */}
        <div className="lg:col-span-8 flex flex-col gap-3 min-w-0">
          <section className="studio-surface rounded-2xl p-3 sm:p-3.5 flex flex-col gap-3">
            {/* Compact Console Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-2.5 min-w-0">
                <LiveBeacon active={isLiveOnAir} />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold tracking-tight text-[var(--text-primary)] truncate">
                      {showingPreview
                        ? preview?.activeTitle || (isAr ? 'المعاينة (PVW)' : 'Preview (PVW)')
                        : state.activeTitle || (isAr ? 'البث المباشر (PGM)' : 'Program (PGM)')}
                    </span>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] shrink-0">
                      {activeDeckSlides.length > 0 ? `${activeDeckIndex + 1}/${activeDeckSlides.length}` : '0/0'}
                    </span>
                    {state.isBlackScreen && (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--semantic-danger)]">
                        {isAr ? 'مظلم' : 'BLACK'}
                      </span>
                    )}
                    {state.isFrozen && (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-secondary)]">
                        {isAr ? 'مجمد' : 'FROZEN'}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {/* Mobile / Focus Switcher */}
                <div
                  role="tablist"
                  aria-label={isAr ? 'اختيار شاشة التحكم' : 'Select active monitor'}
                  className="inline-flex items-center gap-0.5 p-0.5 rounded-lg studio-well"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={displayTab === 'preview'}
                    data-testid="main-display-tab-preview"
                    onClick={() => setDisplayTab('preview')}
                    className={`inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      displayTab === 'preview'
                        ? 'studio-btn-turquoise'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>PVW</span>
                    {hasPreview && displayTab !== 'preview' && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-turquoise)]" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={displayTab === 'program'}
                    data-testid="main-display-tab-program"
                    onClick={() => setDisplayTab('program')}
                    className={`inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      displayTab === 'program'
                        ? 'bg-[var(--semantic-live-solid)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>PGM</span>
                  </button>
                </div>

                {isSlideTextEditable && onOpenEditor && (
                  <button
                    type="button"
                    onClick={() => onOpenEditor(showingPreview ? 'preview' : 'live')}
                    className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 min-h-[34px] text-[11px] font-medium rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                    <span className="hidden sm:inline">{isAr ? 'تعديل النص' : 'Edit'}</span>
                  </button>
                )}

                {showingPreview && hasPreview && (
                  <button
                    type="button"
                    onClick={onClearPreview}
                    className="studio-btn-secondary px-2.5 min-h-[34px] text-[11px] font-medium rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    {isAr ? 'إفراغ' : 'Clear'}
                  </button>
                )}
              </div>
            </div>

            {/* Dual Broadcast Monitors (PVW + PGM side-by-side on desktop; focused single monitor on mobile) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* PREVIEW (PVW) MONITOR */}
              <div
                data-testid="preview-monitor"
                onClick={() => setDisplayTab('preview')}
                className={`flex flex-col gap-1.5 cursor-pointer min-w-0 ${
                  showingPreview ? 'block' : 'hidden md:flex'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`font-bold tracking-wider uppercase ${
                        showingPreview ? 'text-[var(--accent-secondary)]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {isAr ? 'المعاينة · PVW' : 'PREVIEW · PVW'}
                    </span>
                    <span className="text-[var(--text-muted)] truncate">
                      {preview?.activeTitle || (isAr ? 'فارغة' : 'Empty')}
                    </span>
                  </div>
                  <span className="font-mono-tabular text-[var(--text-muted)] shrink-0">
                    {preview && preview.slides.length > 0
                      ? `${preview.currentSlideIndex + 1}/${preview.slides.length}`
                      : '0/0'}
                  </span>
                </div>

                <div
                  {...(showingPreview ? swipeHandlers : {})}
                  className={`aspect-video w-full rounded-xl overflow-hidden border-2 transition-all flex items-center justify-center touch-pan-y select-none ${
                    previewSlide
                      ? showingPreview
                        ? 'border-[var(--accent-turquoise)] bg-[var(--bg-monitor)] shadow-[var(--glow-turquoise)]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-monitor)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)]'
                  }`}
                >
                  {preview && previewSlide ? (
                    <SlideCanvas
                      slide={previewSlide}
                      slideIndex={preview.currentSlideIndex}
                      theme={state.theme}
                      isPresenting
                      isBlackScreen={false}
                      isBlankScreen={false}
                      compact
                    />
                  ) : (
                    <div className="text-center px-5 space-y-1.5">
                      <Eye className="w-5 h-5 text-[var(--text-muted)] mx-auto" />
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {isAr ? 'اختر فقرة من القائمة للمعاينة قبل البث' : 'Stage a cue from the queue to review'}
                      </p>
                    </div>
                  )}
                </div>

                <div className="text-[11px] text-[var(--text-muted)] truncate px-0.5">
                  {isAr ? 'التالي:' : 'Next:'}{' '}
                  <span className="text-[var(--text-secondary)]">
                    {nextPreviewSlide?.label || nextPreviewSlide?.title || nextQueueItem?.title || '—'}
                  </span>
                </div>
              </div>

              {/* PROGRAM (PGM) MONITOR */}
              <div
                data-testid="live-monitor"
                onClick={() => setDisplayTab('program')}
                className={`flex flex-col gap-1.5 cursor-pointer min-w-0 ${
                  !showingPreview ? 'block' : 'hidden md:flex'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`font-bold tracking-wider uppercase ${
                        isLiveOnAir ? 'text-[var(--semantic-live)]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {isAr ? 'البث المباشر · PGM' : 'PROGRAM · PGM'}
                    </span>
                    <span className="text-[var(--text-muted)] truncate">
                      {state.activeTitle || (isAr ? 'جاهز' : 'Standby')}
                    </span>
                  </div>
                  <span className="font-mono-tabular text-[var(--text-muted)] shrink-0">
                    {state.slides.length > 0 ? `${state.currentSlideIndex + 1}/${state.slides.length}` : '0/0'}
                  </span>
                </div>

                <div
                  {...(!showingPreview ? swipeHandlers : {})}
                  className={`aspect-video w-full rounded-xl overflow-hidden border-2 transition-all flex items-center justify-center touch-pan-y select-none bg-[var(--bg-monitor)] ${
                    isLiveOnAir
                      ? 'border-[var(--semantic-live)] shadow-[0_0_0_1px_rgba(255,112,102,0.28)]'
                      : !showingPreview
                      ? 'border-[var(--accent-primary)]'
                      : 'border-[var(--border-strong)]'
                  }`}
                >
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

                <div className="text-[11px] text-[var(--text-muted)] truncate px-0.5">
                  {isAr ? 'التالي:' : 'Next:'}{' '}
                  <span className="text-[var(--text-secondary)]">
                    {nextProgramSlide?.label || nextProgramSlide?.title || nextQueueItem?.title || '—'}
                  </span>
                </div>
              </div>
            </div>

            {/* Video/Audio Remote Strip (auto shown when media is live) */}
            {(state.activeItemType === 'video' || state.activeItemType === 'audio') && (
              <LiveVideoRemoteStrip
                lang={lang}
                videoControl={state.videoControl}
                isAudio={state.activeItemType === 'audio'}
                onControl={onControlVideo}
              />
            )}

            {/* Essential Broadcast Transition & Output Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-hairline)]">
              {/* Slide Stepper */}
              <PrevNextPager
                lang={lang}
                canPrev={canStepPrev}
                canNext={canStepNext}
                onPrev={handleStepPrev}
                onNext={handleStepNext}
                currentLabel={
                  activeDeckSlides.length > 0 ? `${activeDeckIndex + 1} / ${activeDeckSlides.length}` : '0 / 0'
                }
                prevTestId="display-prev-slide"
                nextTestId="display-next-slide"
              />

              {/* Broadcast Transition Buttons: CUT / AUTO / FADE / TAKE / BLACK */}
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label={isAr ? 'أزرار الانتقال والإخراج' : 'Broadcast transitions'}
              >
                <button
                  type="button"
                  data-testid="transition-cut-btn"
                  onClick={() => triggerTransition('cut')}
                  title={isAr ? 'انتقال فوري (CUT)' : 'Instant Cut'}
                  className={`px-3 min-h-[40px] rounded-lg text-[11px] font-bold tracking-wider border transition-colors cursor-pointer whitespace-nowrap ${
                    activeTransition === 'none'
                      ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)]'
                      : 'studio-btn-secondary'
                  }`}
                >
                  CUT
                </button>
                <button
                  type="button"
                  data-testid="transition-fade-btn"
                  onClick={() => triggerTransition('fade')}
                  title={isAr ? 'تلاشي تدريجي (FADE)' : 'Smooth Fade'}
                  className={`px-3 min-h-[40px] rounded-lg text-[11px] font-bold tracking-wider border transition-colors cursor-pointer whitespace-nowrap ${
                    activeTransition === 'fade'
                      ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)]'
                      : 'studio-btn-secondary'
                  }`}
                >
                  FADE
                </button>
                <button
                  type="button"
                  data-testid="transition-auto-btn"
                  onClick={() => triggerTransition('auto')}
                  title={isAr ? 'انتقال تلقائي (AUTO)' : 'Auto Transition'}
                  className="studio-btn-secondary px-3 min-h-[40px] rounded-lg text-[11px] font-bold tracking-wider cursor-pointer whitespace-nowrap"
                >
                  AUTO
                </button>
                <button
                  type="button"
                  data-testid="direct-go-live-btn"
                  disabled={!hasPreview}
                  onClick={() => triggerTransition('take')}
                  title={isAr ? 'نقل المعاينة إلى البث المباشر (TAKE)' : 'Take Preview to Program'}
                  className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-lg text-[11px] font-bold tracking-wider cursor-pointer whitespace-nowrap disabled:opacity-45"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>TAKE</span>
                </button>
                <button
                  type="button"
                  data-testid="utility-black-screen"
                  title={isAr ? 'تعتيم شاشة الجمهور باللون الأسود فوراً' : 'Cut audience output to black'}
                  onClick={() => onUpdateControls({ isBlackScreen: !state.isBlackScreen })}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[40px] text-[11px] font-bold tracking-wider rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    state.isBlackScreen
                      ? 'bg-[var(--semantic-live-solid)] border-[var(--semantic-live-solid)] text-white'
                      : 'bg-[color-mix(in_srgb,var(--semantic-danger)_10%,var(--bg-surface-subtle))] border-[color-mix(in_srgb,var(--semantic-danger)_38%,var(--border-hairline))] text-[var(--semantic-danger)] hover:bg-[color-mix(in_srgb,var(--semantic-danger)_18%,transparent)]'
                  }`}
                >
                  <Square className="w-3 h-3" />
                  <span>BLACK</span>
                </button>
              </div>
            </div>

            {/* Compact Secondary Output Utilities + Slide Quick-Jump Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  data-testid="utility-clear-text"
                  onClick={() => onUpdateControls({ isBlankScreen: !state.isBlankScreen })}
                  className={`inline-flex items-center gap-1.5 px-2.5 min-h-[34px] text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    state.isBlankScreen
                      ? 'bg-[color-mix(in_srgb,var(--semantic-warning)_16%,transparent)] border-[var(--semantic-warning)] text-[var(--semantic-warning)] font-semibold'
                      : 'studio-btn-secondary'
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>{isAr ? 'مسح النص' : 'Clear Text'}</span>
                </button>
                <button
                  type="button"
                  data-testid="utility-freeze-screen"
                  onClick={() => onUpdateControls({ isFrozen: !state.isFrozen })}
                  className={`inline-flex items-center gap-1.5 px-2.5 min-h-[34px] text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    state.isFrozen
                      ? 'bg-[var(--accent-secondary-tint)] border-[var(--accent-secondary)] text-[var(--accent-secondary)] font-semibold'
                      : 'studio-btn-secondary'
                  }`}
                >
                  <Snowflake className="w-3.5 h-3.5" />
                  <span>{isAr ? (state.isFrozen ? 'إلغاء التجميد' : 'تجميد') : state.isFrozen ? 'Unfreeze' : 'Freeze'}</span>
                </button>
                <button
                  type="button"
                  data-testid="utility-toggle-visibility"
                  onClick={() => onUpdateControls({ isPresenting: !state.isPresenting })}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 min-h-[34px] text-[11px] font-medium rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {state.isPresenting ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{state.isPresenting ? (isAr ? 'إخفاء' : 'Hide') : isAr ? 'إظهار' : 'Show'}</span>
                </button>
              </div>

              {activeDeckSlides.length > 1 && (
                <div className="flex items-center gap-1 overflow-x-auto max-w-full no-scrollbar">
                  {activeDeckSlides.slice(0, 12).map((sl, idx) => {
                    const active = idx === activeDeckIndex;
                    return (
                      <button
                        key={sl.id}
                        type="button"
                        onClick={() => (showingPreview ? onGotoPreview(idx) : onGoto(idx))}
                        className={`px-2.5 min-h-[32px] text-[11px] rounded-md border whitespace-nowrap shrink-0 cursor-pointer transition-colors font-mono-tabular ${
                          active
                            ? showingPreview
                              ? 'bg-[var(--accent-secondary-tint)] border-[var(--accent-secondary)] text-[var(--accent-secondary)] font-semibold'
                              : 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold'
                            : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {sl.label || `#${idx + 1}`}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Compact Contextual Pending AI Confirmation Banner (only rendered when suggestions exist) */}
          {state.pendingSuggestions.length > 0 && (
            <section
              data-testid="pending-ai-banner"
              className="studio-surface rounded-2xl p-3 space-y-2 border-[var(--accent-primary)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent-ink)]">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {isAr
                      ? `${state.pendingSuggestions.length} اقتراح بانتظار موافقتك`
                      : `${state.pendingSuggestions.length} AI suggestion(s) awaiting confirmation`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenAiAssistant}
                  className="text-[11px] font-medium text-[var(--accent-ink)] hover:underline cursor-pointer"
                >
                  {isAr ? 'فتح المساعد' : 'Open Assistant'}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {state.pendingSuggestions.map((sug) => (
                  <div
                    key={sug.id}
                    className="studio-well rounded-xl p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                        {sug.referenceLabel}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">“{sug.transcript}”</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onConfirmSuggestion(sug.id);
                          pushToast(isAr ? 'تم تطبيق الاقتراح' : 'Suggestion applied', 'success');
                        }}
                        className="studio-btn-primary inline-flex items-center gap-1 px-2.5 min-h-[34px] text-[11px] font-semibold rounded-lg cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        <span>{isAr ? 'تأكيد' : 'Apply'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDismissSuggestion(sug.id)}
                        aria-label={isAr ? 'تجاهل' : 'Dismiss'}
                        className="studio-btn-secondary inline-flex items-center justify-center min-w-[34px] min-h-[34px] rounded-lg cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* ZONE C: Compact Contextual Stage & Publishing Destinations Bar */}
          <section
            data-testid="contextual-destinations-bar"
            className="studio-surface rounded-2xl px-3.5 py-3 flex flex-wrap items-center justify-between gap-3"
          >
            {/* Explicit Destination Selection */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-[var(--text-muted)] me-1 whitespace-nowrap">
                {isAr ? 'الوجهات:' : 'Outputs:'}
              </span>

              <button
                type="button"
                data-testid="dest-projector"
                aria-pressed={destProjector}
                onClick={() => setDestProjector((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  destProjector
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)]'
                    : 'studio-btn-secondary'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>{isAr ? 'البروجكتور' : 'Projector'}</span>
              </button>

              <button
                type="button"
                data-testid="dest-stage"
                aria-pressed={destStage}
                onClick={() => setDestStage((v) => !v)}
                title={isAr ? 'شاشة المنصة الخاصة بالفريق — لا تظهر للجمهور' : 'Private Stage view — never shown to audience'}
                className={`inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  destStage
                    ? 'bg-[var(--accent-secondary-tint)] border-[var(--accent-secondary)] text-[var(--accent-secondary)]'
                    : 'studio-btn-secondary'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>{isAr ? 'المنصة (خاص)' : 'Stage · Private'}</span>
              </button>

              <button
                type="button"
                data-testid="dest-connect"
                aria-pressed={destConnect}
                onClick={() => setDestConnect((v) => !v)}
                title={isAr ? 'نشر اختياري صريح إلى Churchly Connect للجمهور' : 'Explicit audience publish to Churchly Connect'}
                className={`inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  destConnect
                    ? 'bg-[color-mix(in_srgb,var(--semantic-live)_12%,transparent)] border-[var(--semantic-live)] text-[var(--semantic-live)]'
                    : 'studio-btn-secondary'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{isAr ? 'Connect' : 'Connect'}</span>
              </button>

              <button
                type="button"
                data-testid="publish-selected-destinations-btn"
                disabled={publishingDest}
                onClick={handlePublishToSelected}
                className="studio-btn-primary inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isAr ? 'إرسال للمحدد' : 'Push Selected'}</span>
              </button>

              {onOpenProjector && (
                <button
                  type="button"
                  onClick={onOpenProjector}
                  title={isAr ? 'فتح نافذة البروجكتور' : 'Open Projector Window'}
                  className="studio-btn-secondary inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-lg cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Compact Contextual Workflow Triggers (preserve all underlying capabilities) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="open-cues-drawer-btn"
                onClick={() => setActiveDrawer('cues')}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg text-[11px] font-medium whitespace-nowrap cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                <span>{isAr ? 'تنبيهات' : 'Cues'}</span>
                {activeCues.length > 0 && (
                  <span className="font-mono-tabular font-bold text-[var(--accent-ink)]">
                    ({activeCues.length})
                  </span>
                )}
              </button>

              <button
                type="button"
                data-testid="open-handoff-drawer-btn"
                onClick={() => setActiveDrawer('handoff')}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg text-[11px] font-medium whitespace-nowrap cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5 text-[var(--accent-secondary)]" />
                <span>{isAr ? 'تسليم المتكلم' : 'Handoff'}</span>
              </button>

              <button
                type="button"
                data-testid="open-notes-drawer-btn"
                onClick={() => setActiveDrawer('notes')}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg text-[11px] font-medium whitespace-nowrap cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>{isAr ? 'ملاحظات' : 'Notes'}</span>
              </button>

              <button
                type="button"
                data-testid="open-emergency-drawer-btn"
                onClick={() => setActiveDrawer('emergency')}
                className="inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg text-[11px] font-semibold border border-[color-mix(in_srgb,var(--semantic-danger)_38%,var(--border-hairline))] bg-[color-mix(in_srgb,var(--semantic-danger)_8%,var(--bg-surface-subtle))] text-[var(--semantic-danger)] hover:bg-[color-mix(in_srgb,var(--semantic-danger)_14%,transparent)] whitespace-nowrap cursor-pointer transition-colors"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>{isAr ? 'طوارئ' : 'Recovery'}</span>
              </button>
            </div>
          </section>
        </div>

        {/* ZONE B: Service / Presentation Queue */}
        <div className="lg:col-span-4 min-w-0">
          <ServicePlaylistPanel
            lang={lang}
            items={state.servicePlaylist || []}
            activeCueId={state.activeCueId}
            onActivateCue={onActivatePlaylistCue}
            onMoveCue={onMovePlaylistCue}
            onDuplicateCue={onDuplicatePlaylistCue}
            onToggleSkipCue={onToggleSkipPlaylistCue}
            onRemoveCue={onRemovePlaylistCue}
            onClearAll={onClearPlaylist}
          />
        </div>
      </div>

      {/* Contextual Modal: Discreet Operator Cues & Reminders */}
      <AnimatedModal
        open={activeDrawer === 'cues'}
        onClose={() => setActiveDrawer(null)}
        ariaLabel={isAr ? 'تنبيهات وتذكيرات المشغل' : 'Operator Cues & Reminders'}
      >
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-hairline)]">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[var(--accent-ink)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'تنبيهات المشغل (خاصة لا تظهر للجمهور)' : 'Operator Transition Cues (Private)'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveDrawer(null)}
              aria-label={isAr ? 'إغلاق' : 'Close'}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleAddCue} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={cueTitleDraft}
                onChange={(e) => setCueTitleDraft(e.target.value)}
                placeholder={isAr ? 'عنوان التنبيه...' : 'Cue title...'}
                className="studio-input sm:col-span-2 rounded-lg px-3 min-h-[38px] text-xs"
              />
              <select
                value={cueKindDraft}
                onChange={(e) => setCueKindDraft(e.target.value as ServiceCueKind)}
                className="studio-input rounded-lg px-2.5 min-h-[38px] text-xs"
              >
                {(Object.keys(CUE_KIND_LABELS) as ServiceCueKind[]).map((k) => (
                  <option key={k} value={k}>
                    {isAr ? CUE_KIND_LABELS[k].ar : CUE_KIND_LABELS[k].en}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={cueNoteDraft}
                onChange={(e) => setCueNoteDraft(e.target.value)}
                placeholder={isAr ? 'ملاحظة قصيرة (اختياري)...' : 'Short operator note (optional)...'}
                className="studio-input flex-1 rounded-lg px-3 min-h-[38px] text-xs"
              />
              <button
                type="submit"
                className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? 'إضافة' : 'Add'}</span>
              </button>
            </div>
          </form>

          <div className="space-y-2 max-h-[260px] overflow-y-auto">
            {activeCues.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                {isAr ? 'لا توجد تنبيهات نشطة حالياً.' : 'No active operator cues.'}
              </p>
            ) : (
              activeCues.map((cue) => (
                <div
                  key={cue.id}
                  className="studio-well rounded-xl p-3 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                      <span>{cue.title}</span>
                      <span className="text-[10px] font-medium text-[var(--accent-ink)]">
                        {isAr ? CUE_KIND_LABELS[cue.cueKind].ar : CUE_KIND_LABELS[cue.cueKind].en}
                      </span>
                    </div>
                    {cue.note && (
                      <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{cue.note}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDismissCue(cue.id)}
                    className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--semantic-danger)] px-2 min-h-[30px] cursor-pointer"
                  >
                    {isAr ? 'إنهاء' : 'Dismiss'}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </AnimatedModal>

      {/* Contextual Modal: Private Stage Speaker Handoff */}
      <AnimatedModal
        open={activeDrawer === 'handoff'}
        onClose={() => setActiveDrawer(null)}
        ariaLabel={isAr ? 'تسليم المتكلم للمنصة' : 'Stage Speaker Handoff'}
      >
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-hairline)]">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[var(--accent-secondary)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'تسليم المتكلم (خاص بشاشة المنصة)' : 'Speaker Handoff (Stage Only)'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveDrawer(null)}
              aria-label={isAr ? 'إغلاق' : 'Close'}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="studio-well rounded-xl p-3">
              <span className="block text-[10px] text-[var(--text-muted)]">
                {isAr ? 'المتكلم الحالي' : 'Current Speaker'}
              </span>
              <span className="font-semibold text-[var(--text-primary)] truncate block mt-0.5">
                {handoff?.currentSpeaker || (isAr ? 'غير محدد' : 'Not set')}
              </span>
            </div>
            <div className="studio-well rounded-xl p-3">
              <span className="block text-[10px] text-[var(--text-muted)]">
                {isAr ? 'المتكلم القادم' : 'Next Speaker'}
              </span>
              <span className="font-semibold text-[var(--accent-ink)] truncate block mt-0.5">
                {handoff?.nextSpeaker || (isAr ? 'غير محدد' : 'Not set')}
              </span>
            </div>
          </div>

          {handoff?.activeHandoff && (
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--semantic-success)]">
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {handoff.activeHandoff.acknowledged
                  ? isAr
                    ? 'تم تأكيد الاستلام من المنصة'
                    : 'Acknowledged on Stage'
                  : isAr
                  ? 'بانتظار تأكيد المنصة'
                  : 'Awaiting Stage acknowledgment'}
              </span>
            </div>
          )}

          <div className="space-y-2.5">
            <input
              type="text"
              data-testid="handoff-speaker-input"
              value={handoffToDraft}
              onChange={(e) => setHandoffToDraft(e.target.value)}
              placeholder={
                handoff?.nextSpeaker
                  ? `${isAr ? 'تسليم إلى:' : 'Handoff to:'} ${handoff.nextSpeaker}`
                  : isAr
                  ? 'اسم المتكلم القادم...'
                  : 'Next speaker name...'
              }
              className="studio-input w-full rounded-lg px-3 min-h-[40px] text-xs"
            />
            <input
              type="text"
              value={handoffMsgDraft}
              onChange={(e) => setHandoffMsgDraft(e.target.value)}
              placeholder={isAr ? 'رسالة خاصة للمنصة (اختياري)...' : 'Private stage message (optional)...'}
              className="studio-input w-full rounded-lg px-3 min-h-[40px] text-xs"
            />
            <div className="flex justify-end">
              <button
                type="button"
                data-testid="trigger-handoff-btn"
                disabled={handoffBusy}
                onClick={handleTriggerHandoff}
                className="studio-btn-primary inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isAr ? 'إرسال تنبيه التسليم للمنصة' : 'Send Stage Handoff'}</span>
              </button>
            </div>
          </div>
        </div>
      </AnimatedModal>

      {/* Contextual Modal: Private Autosaved Live Notes */}
      <AnimatedModal
        open={activeDrawer === 'notes'}
        onClose={() => setActiveDrawer(null)}
        ariaLabel={isAr ? 'ملاحظات الخدمة الخاصة' : 'Private Live Service Notes'}
      >
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-hairline)]">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[var(--accent-ink)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'ملاحظات الخدمة الخاصة (حفظ تلقائي)' : 'Private Live Notes (Autosaved)'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveDrawer(null)}
              aria-label={isAr ? 'إغلاق' : 'Close'}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <textarea
            rows={4}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder={isAr ? 'اكتب ملاحظة تشغيلية خاصة بهذه الفقرة...' : 'Write a private operator note for this segment...'}
            className="studio-input w-full rounded-xl p-3 text-xs"
          />
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span className="truncate">
              {isAr ? 'الفقرة:' : 'Segment:'} {activeSegmentTitle}
            </span>
            <span className="font-mono-tabular">
              {noteSaveStatus === 'saving'
                ? isAr
                  ? 'جاري الحفظ...'
                  : 'Saving...'
                : noteSaveStatus === 'saved'
                ? isAr
                  ? 'محفوظ'
                  : 'Saved'
                : noteSaveStatus === 'error'
                ? isAr
                  ? 'خطأ في الحفظ'
                  : 'Save error'
                : formatMinutesSeconds(metrics.actualElapsedSec)}
            </span>
          </div>

          <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
            <input
              type="text"
              value={noteSearch}
              onChange={(e) => setNoteSearch(e.target.value)}
              placeholder={isAr ? 'بحث في الملاحظات المحفوظة...' : 'Search saved notes...'}
              className="studio-input w-full rounded-lg px-3 min-h-[36px] text-xs"
            />
            <div className="space-y-1.5 max-h-[180px] overflow-y-auto">
              {notesHistory.map((n) => (
                <div key={n.id} className="studio-well rounded-lg p-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                      {n.segment_title || (isAr ? 'ملاحظة' : 'Note')}
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] whitespace-pre-wrap">{n.note_text}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteNote(n.id)}
                    aria-label={isAr ? 'حذف' : 'Delete'}
                    className="p-1 text-[var(--text-muted)] hover:text-[var(--semantic-danger)] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </AnimatedModal>

      {/* Contextual Modal: Emergency Recovery Controls */}
      <AnimatedModal
        open={activeDrawer === 'emergency'}
        onClose={() => setActiveDrawer(null)}
        ariaLabel={isAr ? 'أدوات الطوارئ والاستعادة' : 'Emergency & Recovery Controls'}
      >
        <div className="p-5 space-y-4" data-testid="emergency-control-panel">
          <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-hairline)]">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[var(--semantic-danger)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'أدوات الاستعادة والطوارئ' : 'Recovery & Emergency Controls'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveDrawer(null)}
              aria-label={isAr ? 'إغلاق' : 'Close'}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleEmergencySkip}
              disabled={!hasPlaylist}
              className="studio-btn-secondary inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>{isAr ? 'تخطي الفقرة' : 'Skip Cue'}</span>
            </button>
            <button
              type="button"
              onClick={handleEmergencyReturn}
              disabled={!state.emergencyInterruptedCount}
              className="studio-btn-secondary inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{isAr ? 'عودة للسابقة' : 'Return Previous'}</span>
            </button>
          </div>

          {hasPlaylist && (
            <div className="flex items-center gap-2">
              <select
                value={jumpCueId}
                onChange={(e) => setJumpCueId(e.target.value)}
                className="studio-input flex-1 rounded-lg px-2.5 min-h-[38px] text-xs"
              >
                {(state.servicePlaylist || []).map((c, idx) => (
                  <option key={c.id} value={c.id}>
                    {idx + 1}. {c.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleEmergencyJump}
                className="studio-btn-secondary px-3 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {isAr ? 'انتقال فوري' : 'Jump'}
              </button>
            </div>
          )}

          <form onSubmit={handleEmergencyInsert} className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              {isAr ? 'إدراج شريحة طارئة مؤقتة' : 'Insert Unscheduled Emergency Slide'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={insertTitle}
                onChange={(e) => setInsertTitle(e.target.value)}
                placeholder={isAr ? 'العنوان...' : 'Title...'}
                className="studio-input rounded-lg px-3 min-h-[38px] text-xs"
              />
              <input
                type="text"
                value={insertSpeaker}
                onChange={(e) => setInsertSpeaker(e.target.value)}
                placeholder={isAr ? 'المتكلم (اختياري)' : 'Speaker (optional)'}
                className="studio-input rounded-lg px-3 min-h-[38px] text-xs"
              />
            </div>
            <input
              type="text"
              value={insertBody}
              onChange={(e) => setInsertBody(e.target.value)}
              placeholder={isAr ? 'النص المعروض على الشاشة...' : 'Display text...'}
              className="studio-input w-full rounded-lg px-3 min-h-[38px] text-xs"
            />
            <button
              type="submit"
              className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isAr ? 'عرض فوري وحفظ الحالية' : 'Insert & Save Current'}</span>
            </button>
          </form>

          <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--text-secondary)]">
              {isAr ? 'إظلام الشاشة وإيقاف كل الوسائط فوراً.' : 'Immediately black out screen & stop playback.'}
            </span>
            <button
              type="button"
              onClick={() => setBlackoutConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-lg text-xs font-bold bg-[var(--semantic-live-solid)] text-white hover:opacity-90 cursor-pointer whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{isAr ? 'إيقاف وإظلام' : 'Blackout Stop'}</span>
            </button>
          </div>
        </div>
      </AnimatedModal>

      {/* Explicit Confirmation Modal for Emergency Blackout & Stop */}
      <AnimatedModal
        open={blackoutConfirmOpen}
        onClose={() => setBlackoutConfirmOpen(false)}
        ariaLabel={isAr ? 'تأكيد الإظلام والإيقاف الطارئ' : 'Confirm Emergency Blackout'}
      >
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[var(--semantic-danger)] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'تأكيد الإظلام والإيقاف الطارئ؟' : 'Confirm Emergency Blackout & Stop?'}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {isAr
                  ? 'سيتم تعتيم شاشة الجمهور باللون الأسود فوراً وإيقاف تشغيل الوسائط الجارية.'
                  : 'This immediately turns the audience display black and stops active media playback.'}
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setBlackoutConfirmOpen(false)}
              className="studio-btn-secondary px-3.5 min-h-[38px] rounded-lg text-xs font-medium cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={handleConfirmBlackoutStop}
              className="px-4 min-h-[38px] rounded-lg text-xs font-bold bg-[var(--semantic-live-solid)] text-white cursor-pointer"
            >
              {isAr ? 'تأكيد الإيقاف' : 'Confirm Stop'}
            </button>
          </div>
        </div>
      </AnimatedModal>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  FileText,
  Megaphone,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  SkipForward,
  Trash2,
  Undo2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  computeServiceTimelineMetrics,
  formatMinutesSeconds,
} from '../shared/servicePlannerUtils';
import { AnimatedModal, CollapsiblePanel } from './ui/MotionPrimitives';
import { useToast } from './ui/ToastProvider';
import { studioFetch } from '../utils/studioApi';
import type {
  LiveServiceNote,
  PresentationState,
  ServiceCueKind,
  UILanguage,
} from '../shared/types';

interface ServiceFlowPanelProps {
  lang: UILanguage;
  state: PresentationState;
  onRefreshState: () => void;
}

const CUE_KIND_LABELS: Record<ServiceCueKind, { ar: string; en: string }> = {
  general: { ar: 'عام', en: 'General' },
  audio: { ar: 'صوت', en: 'Audio' },
  video: { ar: 'فيديو', en: 'Video' },
  speaker: { ar: 'متكلم', en: 'Speaker' },
  lighting: { ar: 'إضاءة', en: 'Lighting' },
  stage: { ar: 'منصة', en: 'Stage' },
};

export const ServiceFlowPanel: React.FC<ServiceFlowPanelProps> = ({
  lang,
  state,
  onRefreshState,
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();

  // Live 1s clock for timeline elapsed/remaining calculation
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const timeline = state.serviceTimeline;
  const metrics = useMemo(
    () => computeServiceTimelineMetrics(timeline, nowMs),
    [timeline, nowMs]
  );

  const activeCues = useMemo(
    () => (state.serviceCues || []).filter((c) => !c.dismissed),
    [state.serviceCues]
  );

  const handoff = state.speakerHandoff;
  const activeCue = useMemo(
    () => (state.servicePlaylist || []).find((c) => c.id === state.activeCueId) || null,
    [state.servicePlaylist, state.activeCueId]
  );

  // Cue add form
  const [addingCue, setAddingCue] = useState(false);
  const [cueTitleDraft, setCueTitleDraft] = useState('');
  const [cueNoteDraft, setCueNoteDraft] = useState('');
  const [cueKindDraft, setCueKindDraft] = useState<ServiceCueKind>('general');

  // Speaker handoff state
  const [handoffToDraft, setHandoffToDraft] = useState('');
  const [handoffMsgDraft, setHandoffMsgDraft] = useState('');
  const [handoffBusy, setHandoffBusy] = useState(false);

  // Emergency Service Control state (#5)
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [jumpCueId, setJumpCueId] = useState('');
  const [insertOpen, setInsertOpen] = useState(false);
  const [insertTitle, setInsertTitle] = useState('');
  const [insertBody, setInsertBody] = useState('');
  const [insertSpeaker, setInsertSpeaker] = useState('');
  const [blackoutConfirmOpen, setBlackoutConfirmOpen] = useState(false);

  // Private Live Service Notes (#6)
  const [notesOpen, setNotesOpen] = useState(false);
  const [noteId, setNoteId] = useState<number | undefined>(undefined);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteSaveStatus, setNoteSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [notesHistory, setNotesHistory] = useState<LiveServiceNote[]>([]);
  const [noteSearch, setNoteSearch] = useState('');
  const autoSaveTimerRef = useRef<number | null>(null);
  const skipNextAutosaveRef = useRef(false);

  const activeServicePlanId = state.stageDisplay?.activeServicePlanId ?? null;
  const activeSegmentId = state.activeCueId || (activeCue ? activeCue.id : 'general');
  const activeSegmentTitle =
    activeCue?.title || timeline?.currentSegmentTitle || state.activeTitle || (isAr ? 'عام' : 'General');

  const fetchNotesHistory = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (noteSearch.trim()) params.set('q', noteSearch.trim());
      if (activeServicePlanId) params.set('servicePlanId', String(activeServicePlanId));
      const list = await studioFetch<LiveServiceNote[]>(`/api/service-notes?${params.toString()}`);
      if (Array.isArray(list)) {
        setNotesHistory(list);
      }
    } catch {
      // ignore
    }
  }, [activeServicePlanId, noteSearch]);

  useEffect(() => {
    if (notesOpen) {
      fetchNotesHistory();
    }
  }, [notesOpen, fetchNotesHistory]);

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

  // Debounced autosave for live note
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
      setAddingCue(false);
      onRefreshState();
      pushToast(isAr ? 'تمت إضافة تنبيه التشغيل' : 'Operator cue added', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Failed to add cue', 'error');
    }
  };

  const handleDismissCue = async (cueId: string) => {
    await studioFetch(`/api/service-flow/cues/${cueId}/dismiss`, { method: 'POST' }).catch(() => {});
    onRefreshState();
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
      onRefreshState();
      pushToast(isAr ? 'تم إرسال تنبيه التسليم إلى المنصة' : 'Speaker handoff sent to Stage', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Handoff failed', 'error');
    } finally {
      setHandoffBusy(false);
    }
  };

  const handleEmergencySkip = async () => {
    try {
      await studioFetch('/api/service-flow/emergency/skip', { method: 'POST' });
      onRefreshState();
      pushToast(isAr ? 'تم التخطي للفقرة التالية' : 'Skipped to next active segment', 'info');
    } catch (err) {
      pushToast((err as Error).message || (isAr ? 'لا توجد فقرة تالية متاحة' : 'No remaining segment'), 'error');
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
      onRefreshState();
      pushToast(isAr ? 'تم الانتقال المباشر للفقرة' : 'Jumped to selected segment', 'success');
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
      setInsertOpen(false);
      onRefreshState();
      pushToast(isAr ? 'تم عرض الفقرة الطارئة فوراً' : 'Emergency slide live (original item saved)', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Insert failed', 'error');
    }
  };

  const handleEmergencyReturn = async () => {
    try {
      await studioFetch('/api/service-flow/emergency/return', { method: 'POST' });
      onRefreshState();
      pushToast(isAr ? 'تمت العودة للفقرة الأصلية' : 'Returned to interrupted live item', 'success');
    } catch {
      pushToast(isAr ? 'لا توجد فقرة مقطوعة للعودة إليها' : 'No interrupted item in stack', 'error');
    }
  };

  const handleConfirmBlackoutStop = async () => {
    try {
      await studioFetch('/api/service-flow/emergency/blackout-stop', {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
      });
      onRefreshState();
      pushToast(isAr ? 'تم تفعيل الإظلام والإيقاف الطارئ' : 'Emergency blackout & stop active', 'info');
    } catch (err) {
      pushToast((err as Error).message || 'Blackout failed', 'error');
    } finally {
      setBlackoutConfirmOpen(false);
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

  const hasPlaylist = (state.servicePlaylist || []).length > 0;
  const variancePrefix = metrics.varianceSec > 0 ? '+' : metrics.varianceSec < 0 ? '-' : '';

  return (
    <section className="space-y-4" data-testid="service-flow-panel">
      {/* Row 1: Dynamic Service Timeline + Speaker Handoff */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Dynamic Service Timeline (#2) */}
        <div
          data-testid="service-timeline-card"
          className="lg:col-span-7 studio-surface rounded-2xl p-4 space-y-3 flex flex-col justify-between"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
              <h3 className="text-xs font-bold text-[var(--text-primary)]">
                {isAr ? 'الخط الزمني المباشر للخدمة' : 'Dynamic Service Timeline'}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-tabular">
              <span className="text-[var(--text-secondary)]">
                {isAr ? 'المنقضي:' : 'Elapsed:'}{' '}
                <strong className="text-[var(--text-primary)]">
                  {formatMinutesSeconds(metrics.actualElapsedSec)}
                </strong>
              </span>
              <span className="text-[var(--text-secondary)]">
                {isAr ? 'المخطط:' : 'Planned:'}{' '}
                <strong className="text-[var(--text-primary)]">
                  {formatMinutesSeconds(metrics.totalPlannedSec)}
                </strong>
              </span>
              {metrics.totalPlannedSec > 0 && (
                <span
                  data-testid="timeline-variance-readout"
                  className={`font-semibold ${
                    metrics.varianceSec > 30
                      ? 'text-[var(--semantic-danger)]'
                      : metrics.varianceSec < -15
                      ? 'text-[var(--semantic-success)]'
                      : 'text-[var(--accent-ink)]'
                  }`}
                >
                  {variancePrefix}
                  {formatMinutesSeconds(Math.abs(metrics.varianceSec))}{' '}
                  {metrics.varianceSec > 0
                    ? isAr
                      ? 'تأخير'
                      : 'over'
                    : metrics.varianceSec < 0
                    ? isAr
                      ? 'تقدم'
                      : 'ahead'
                    : isAr
                    ? 'على الموعد'
                    : 'on pace'}
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {isAr ? 'السابقة' : 'Previous'}
              </div>
              <div className="text-xs font-medium text-[var(--text-secondary)] truncate mt-0.5">
                {timeline?.previousSegmentTitle || (isAr ? '—' : '—')}
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-primary)] min-w-0">
              <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--accent-ink)]">
                <span>{isAr ? 'الحالية' : 'Current'}</span>
                {metrics.activeSegmentPlannedSec > 0 && (
                  <span className="font-mono-tabular">
                    {formatMinutesSeconds(metrics.activeSegmentElapsedSec)}/
                    {formatMinutesSeconds(metrics.activeSegmentPlannedSec)}
                  </span>
                )}
              </div>
              <div
                data-testid="timeline-current-title"
                className="text-xs font-bold text-[var(--text-primary)] truncate mt-0.5"
              >
                {timeline?.currentSegmentTitle || state.activeTitle || (isAr ? 'بانتظار البدء' : 'Standby')}
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {isAr ? 'التالية' : 'Up Next'}
              </div>
              <div
                data-testid="timeline-next-title"
                className="text-xs font-medium text-[var(--text-primary)] truncate mt-0.5"
              >
                {timeline?.nextSegmentTitle || (isAr ? 'نهاية البرنامج' : 'End of Flow')}
              </div>
            </div>
          </div>
        </div>

        {/* Speaker Handoff Bar (#4) */}
        <div
          data-testid="speaker-handoff-card"
          className="lg:col-span-5 studio-surface rounded-2xl p-4 space-y-3 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Users className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
              <h3 className="text-xs font-bold text-[var(--text-primary)] truncate">
                {isAr ? 'تسليم المتكلمين (خاص بالمنصة)' : 'Speaker Handoff (Stage Only)'}
              </h3>
            </div>
            {handoff?.activeHandoff && (
              <span
                data-testid="handoff-status-text"
                className={`text-[11px] font-semibold flex items-center gap-1 ${
                  handoff.activeHandoff.acknowledged
                    ? 'text-[var(--semantic-success)]'
                    : 'text-[var(--semantic-warning)]'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                {handoff.activeHandoff.acknowledged
                  ? isAr
                    ? 'تم الاستلام'
                    : 'Acknowledged'
                  : isAr
                  ? 'بانتظار تأكيد المنصة'
                  : 'Awaiting Stage Ack'}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] min-w-0">
              <span className="block text-[10px] text-[var(--text-muted)]">
                {isAr ? 'المتكلم الحالي' : 'Current Speaker'}
              </span>
              <span className="font-semibold text-[var(--text-primary)] truncate block">
                {handoff?.currentSpeaker || (isAr ? 'غير محدد' : 'Not set')}
              </span>
            </div>
            <div className="p-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] min-w-0">
              <span className="block text-[10px] text-[var(--text-muted)]">
                {isAr ? 'المتكلم القادم' : 'Next Speaker'}
              </span>
              <span className="font-semibold text-[var(--accent-ink)] truncate block">
                {handoff?.nextSpeaker || (isAr ? 'غير محدد' : 'Not set')}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              className="flex-1 min-w-[140px] px-3 min-h-[40px] rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
            <button
              type="button"
              data-testid="trigger-handoff-btn"
              disabled={handoffBusy}
              onClick={handleTriggerHandoff}
              className="studio-btn-primary inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isAr ? 'تسليم للمتكلم' : 'Trigger Handoff'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Discreet Operator Cues (#3) */}
      <div
        data-testid="service-cues-bar"
        className="studio-surface rounded-2xl p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
            <h3 className="text-xs font-bold text-[var(--text-primary)]">
              {isAr ? 'تنبيهات وتذكيرات المشغل (لا تظهر للجمهور)' : 'Operator Transition Cues (Private)'}
            </h3>
            <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
              ({activeCues.length})
            </span>
          </div>

          <button
            type="button"
            data-testid="add-cue-toggle-btn"
            onClick={() => setAddingCue((v) => !v)}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'إضافة تذكير' : 'Add Cue Reminder'}</span>
          </button>
        </div>

        {addingCue && (
          <form onSubmit={handleAddCue} className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
            <select
              value={cueKindDraft}
              onChange={(e) => setCueKindDraft(e.target.value as ServiceCueKind)}
              className="sm:col-span-2 px-2.5 min-h-[40px] rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
            >
              {(Object.keys(CUE_KIND_LABELS) as ServiceCueKind[]).map((k) => (
                <option key={k} value={k}>
                  {isAr ? CUE_KIND_LABELS[k].ar : CUE_KIND_LABELS[k].en}
                </option>
              ))}
            </select>
            <input
              type="text"
              data-testid="cue-title-input"
              value={cueTitleDraft}
              onChange={(e) => setCueTitleDraft(e.target.value)}
              placeholder={isAr ? 'عنوان التنبيه (مثلاً: جهّز مايك المذيع)' : 'Cue title (e.g. Ready wireless mic)'}
              className="sm:col-span-4 px-3 min-h-[40px] rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
            />
            <input
              type="text"
              data-testid="cue-note-input"
              value={cueNoteDraft}
              onChange={(e) => setCueNoteDraft(e.target.value)}
              placeholder={isAr ? 'تفاصيل اختيارية...' : 'Optional details...'}
              className="sm:col-span-4 px-3 min-h-[40px] rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
            />
            <button
              type="submit"
              data-testid="cue-submit-btn"
              className="sm:col-span-2 studio-btn-primary px-3 min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer"
            >
              {isAr ? 'حفظ التنبيه' : 'Add Cue'}
            </button>
          </form>
        )}

        {activeCues.length === 0 ? (
          <p className="text-[11px] text-[var(--text-secondary)]">
            {isAr
              ? 'لا توجد تنبيهات نشطة حالياً. تظهر التذكيرات هنا تلقائياً عند الانتقال لفقرات بها ملاحظات تشغيل.'
              : 'No active operator cues. Segment transition notes appear here discreetly without altering live output.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {activeCues.map((cue) => (
              <div
                key={cue.id}
                data-testid={`operator-cue-${cue.id}`}
                className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] flex items-start justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                    <span className="text-[10px] font-mono-tabular uppercase text-[var(--accent-ink)]">
                      [{isAr ? CUE_KIND_LABELS[cue.cueKind]?.ar : CUE_KIND_LABELS[cue.cueKind]?.en}]
                    </span>
                    <span className="truncate">{cue.title}</span>
                  </div>
                  {cue.note && (
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{cue.note}</p>
                  )}
                </div>
                <button
                  type="button"
                  data-testid={`dismiss-cue-${cue.id}`}
                  onClick={() => handleDismissCue(cue.id)}
                  aria-label={isAr ? 'تجاهل التنبيه' : 'Dismiss cue'}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Row 3: Two clean CollapsiblePanels: Emergency Service Control (#5) & Private Live Service Notes (#6) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* Emergency Service Control (#5) */}
        <CollapsiblePanel
          title={isAr ? 'التحكم الطارئ بالخدمة (معزول)' : 'Emergency Service Control'}
          subtitle={
            (state.emergencyInterruptedCount || 0) > 0
              ? isAr
                ? `${state.emergencyInterruptedCount} فقرة معلقة يمكن استعادتها`
                : `${state.emergencyInterruptedCount} interrupted item(s) saved`
              : isAr
              ? 'تخطي، قفز فوري، إدراج إعلان طارئ، أو إظلام مؤكد'
              : 'Skip, Jump, Insert unscheduled item, Return, Confirmed Blackout'
          }
          icon={ShieldAlert}
          open={emergencyOpen}
          onToggle={() => setEmergencyOpen((v) => !v)}
        >
          <div className="space-y-3" data-testid="emergency-control-panel">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="emergency-skip-btn"
                disabled={!hasPlaylist}
                onClick={handleEmergencySkip}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-lg text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>{isAr ? 'تخطي الفقرة الحالية' : 'Skip Segment'}</span>
              </button>

              <button
                type="button"
                data-testid="emergency-insert-toggle"
                onClick={() => setInsertOpen((v) => !v)}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-lg text-xs font-semibold text-[var(--accent-ink)] cursor-pointer"
              >
                <Megaphone className="w-3.5 h-3.5" />
                <span>{isAr ? 'إدراج فقرة طارئة' : 'Insert Emergency Item'}</span>
              </button>

              <button
                type="button"
                data-testid="emergency-return-btn"
                disabled={!(state.emergencyInterruptedCount && state.emergencyInterruptedCount > 0)}
                onClick={handleEmergencyReturn}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-lg text-xs font-semibold text-[var(--semantic-success)] disabled:opacity-40 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>
                  {isAr ? 'عودة للفقرة المقطوعة' : 'Return to Interrupted'}
                  {(state.emergencyInterruptedCount || 0) > 0
                    ? ` (${state.emergencyInterruptedCount})`
                    : ''}
                </span>
              </button>

              <button
                type="button"
                data-testid="emergency-blackout-btn"
                onClick={() => setBlackoutConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-lg bg-[var(--semantic-danger)] text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{isAr ? 'إظلام وإيقاف طارئ' : 'Emergency Blackout'}</span>
              </button>
            </div>

            {hasPlaylist && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
                <select
                  data-testid="emergency-jump-select"
                  value={jumpCueId || state.servicePlaylist[0]?.id || ''}
                  onChange={(e) => setJumpCueId(e.target.value)}
                  className="flex-1 min-w-[160px] px-3 min-h-[40px] rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                >
                  {state.servicePlaylist.map((c, idx) => (
                    <option key={c.id} value={c.id}>
                      {idx + 1}. {c.title} {c.skipped ? (isAr ? '(متخطاة)' : '(Skipped)') : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-testid="emergency-jump-btn"
                  onClick={handleEmergencyJump}
                  className="studio-btn-primary px-3.5 min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer"
                >
                  {isAr ? 'انتقال فوري' : 'Jump Now'}
                </button>
              </div>
            )}

            {insertOpen && (
              <form
                onSubmit={handleEmergencyInsert}
                className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-strong)] space-y-2.5"
              >
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  {isAr
                    ? 'إدراج شريحة طارئة مع حفظ الخطة والفقرة الحالية'
                    : 'Insert Unscheduled Slide (Preserves Service Plan)'}
                </div>
                <input
                  type="text"
                  data-testid="emergency-insert-title"
                  value={insertTitle}
                  onChange={(e) => setInsertTitle(e.target.value)}
                  placeholder={isAr ? 'العنوان (مثلاً: تنبيه هام للسيارات)' : 'Title (e.g. Urgent Announcement)'}
                  className="w-full px-3 min-h-[40px] rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                />
                <textarea
                  rows={2}
                  data-testid="emergency-insert-body"
                  value={insertBody}
                  onChange={(e) => setInsertBody(e.target.value)}
                  placeholder={isAr ? 'نص الشريحة المعروضة...' : 'Slide text shown on projector...'}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                />
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={insertSpeaker}
                    onChange={(e) => setInsertSpeaker(e.target.value)}
                    placeholder={isAr ? 'المتكلم (اختياري)' : 'Speaker label (optional)'}
                    className="flex-1 px-3 min-h-[38px] rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                  />
                  <button
                    type="submit"
                    data-testid="emergency-insert-submit"
                    className="studio-btn-primary px-3.5 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    {isAr ? 'بث طارئ الآن' : 'Present Now'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </CollapsiblePanel>

        {/* Live Service Notes (#6) */}
        <CollapsiblePanel
          title={isAr ? 'ملاحظات الخدمة المباشرة (خاصة بالمشغل)' : 'Live Service Notes (Private)'}
          subtitle={
            noteSaveStatus === 'saving'
              ? isAr
                ? 'جاري الحفظ التلقائي...'
                : 'Saving...'
              : noteSaveStatus === 'saved'
              ? isAr
                ? 'تم الحفظ تلقائياً ✓'
                : 'Saved ✓'
              : noteSaveStatus === 'error'
              ? isAr
                ? 'تعذر الحفظ'
                : 'Save error'
              : isAr
              ? `مرتبطة بالفقرة: ${activeSegmentTitle}`
              : `Attached to: ${activeSegmentTitle}`
          }
          icon={FileText}
          open={notesOpen}
          onToggle={() => setNotesOpen((v) => !v)}
        >
          <div className="space-y-3" data-testid="live-notes-panel">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
              <span>
                {isAr ? 'الفقرة:' : 'Segment:'}{' '}
                <strong className="text-[var(--text-primary)]">{activeSegmentTitle}</strong> ·{' '}
                <span className="font-mono-tabular">{formatMinutesSeconds(metrics.actualElapsedSec)}</span>
              </span>
              <span
                data-testid="live-note-save-status"
                className={`font-semibold ${
                  noteSaveStatus === 'saving'
                    ? 'text-[var(--accent-ink)]'
                    : noteSaveStatus === 'saved'
                    ? 'text-[var(--semantic-success)]'
                    : noteSaveStatus === 'error'
                    ? 'text-[var(--semantic-danger)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {noteSaveStatus === 'saving'
                  ? isAr
                    ? 'جاري الحفظ...'
                    : 'Saving...'
                  : noteSaveStatus === 'saved'
                  ? isAr
                    ? 'تم الحفظ'
                    : 'Saved'
                  : noteSaveStatus === 'error'
                  ? isAr
                    ? 'خطأ في الحفظ'
                    : 'Error'
                  : isAr
                  ? 'جاهز'
                  : 'Ready'}
              </span>
            </div>

            <textarea
              rows={3}
              data-testid="live-note-textarea"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder={
                isAr
                  ? 'دوّن ملاحظة خاصة بالخدمة أو الصوت أو توقيت الفقرة (لا تظهر على البروجكتور أبداً)...'
                  : 'Write private service notes linked to current segment & timestamp (never shown on projector)...'
              }
              className="w-full rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] p-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  skipNextAutosaveRef.current = true;
                  setNoteId(undefined);
                  setNoteDraft('');
                  setNoteSaveStatus('idle');
                }}
                className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg text-[11px] font-medium cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>{isAr ? 'ملاحظة جديدة' : 'New Note'}</span>
              </button>
              <button
                type="button"
                data-testid="live-note-manual-save"
                onClick={() => persistNote(noteDraft, noteId)}
                className="studio-btn-primary inline-flex items-center gap-1 px-3 min-h-[36px] rounded-lg text-xs font-semibold cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{isAr ? 'حفظ الآن' : 'Save Now'}</span>
              </button>
            </div>

            <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'سجل الملاحظات المحفوظة' : 'Saved Notes History'} ({notesHistory.length})
                </span>
                <input
                  type="text"
                  value={noteSearch}
                  onChange={(e) => setNoteSearch(e.target.value)}
                  placeholder={isAr ? 'بحث في الملاحظات...' : 'Search notes...'}
                  className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-primary)]"
                />
              </div>

              <div className="max-h-40 overflow-y-auto space-y-1.5 pe-1">
                {notesHistory.map((item) => (
                  <div
                    key={item.id}
                    className="p-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] flex items-start justify-between gap-2 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        skipNextAutosaveRef.current = true;
                        setNoteId(item.id);
                        setNoteDraft(item.note_text);
                        setNoteSaveStatus('saved');
                      }}
                      className="text-start min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="font-semibold text-[var(--accent-ink)] truncate">
                        {item.segment_title || (isAr ? 'ملاحظة خدمة' : 'Service Note')} ·{' '}
                        <span className="font-mono-tabular">{formatMinutesSeconds(item.timestamp_sec)}</span>
                      </div>
                      <div className="text-[var(--text-primary)] line-clamp-2">{item.note_text}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteNote(item.id)}
                      aria-label={isAr ? 'حذف الملاحظة' : 'Delete note'}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--semantic-danger)] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </CollapsiblePanel>
      </div>

      {/* Explicit Confirmation Modal for Emergency Blackout & Stop (#5) */}
      <AnimatedModal
        open={blackoutConfirmOpen}
        onClose={() => setBlackoutConfirmOpen(false)}
        ariaLabel={isAr ? 'تأكيد الإظلام الطارئ' : 'Confirm Emergency Blackout'}
      >
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[var(--semantic-danger)] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'تأكيد الإظلام وإيقاف العرض الطارئ' : 'Confirm Emergency Blackout & Stop'}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {isAr
                  ? 'سيتم تحويل شاشة الجمهور إلى شاشة سوداء فوراً وإيقاف تشغيل الوسائط والعرض التلقائي مع الحفاظ على خطة الخدمة دون حذف.'
                  : 'Audience output will turn black immediately and media/auto-display will stop. Your prepared service plan remains preserved.'}
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setBlackoutConfirmOpen(false)}
              className="studio-btn-secondary px-3.5 min-h-[40px] rounded-lg text-xs font-medium cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="button"
              data-testid="confirm-emergency-blackout-btn"
              onClick={handleConfirmBlackoutStop}
              className="inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-lg bg-[var(--semantic-danger)] text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isAr ? 'نعم، تفعيل الإظلام الآن' : 'Confirm Blackout & Stop'}</span>
            </button>
          </div>
        </div>
      </AnimatedModal>
    </section>
  );
};

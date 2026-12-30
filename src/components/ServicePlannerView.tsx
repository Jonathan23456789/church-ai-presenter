import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  EyeOff,
  FileText,
  FolderOpen,
  GripVertical,
  Layers,
  ListChecks,
  ListMusic,
  Megaphone,
  Monitor,
  Music,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { openStageWindow } from '../hooks/usePresentationSync';
import { studioFetch } from '../utils/studioApi';
import {
  SERVICE_SECTION_CATALOG,
  calculateTotalDurationSec,
  formatMinutesSeconds,
  getSectionTypeMeta,
  reorderSections,
} from '../shared/servicePlannerUtils';
import { CollapsiblePanel, EDITORIAL_EASE } from './ui/MotionPrimitives';
import { useToast } from './ui/ToastProvider';
import type {
  AnnouncementItem,
  BibleBook,
  BibleTranslationCode,
  Hymn,
  MediaItem,
  ServicePlanSection,
  ServicePlanStatus,
  ServicePlanV2,
  ServicePlaylistItem,
  ServiceCueKind,
  ServiceSectionType,
  UILanguage,
  WorshipSet,
} from '../shared/types';

interface ServicePlannerViewProps {
  lang: UILanguage;
  onRefreshPresentation: () => void;
  onOpenStageDisplay?: () => void;
}

function createEmptyPlan(lang: UILanguage): ServicePlanV2 {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: 0,
    name: lang === 'ar' ? 'خدمة الأحد الجديدة' : 'New Sunday Service',
    theme_topic: '',
    notes: '',
    status: 'draft',
    is_template: false,
    scheduled_date: today,
    total_duration_sec: 900,
    sections: [
      {
        id: `sec-${Date.now()}-1`,
        sectionType: 'opening',
        title: lang === 'ar' ? 'افتتاح وترحيب' : 'Opening & Welcome',
        durationSec: 300,
        notes: '',
      },
      {
        id: `sec-${Date.now()}-2`,
        sectionType: 'hymns',
        title: lang === 'ar' ? 'فقرة الترنيم والتسبيح' : 'Worship & Hymns',
        durationSec: 600,
        notes: '',
      },
    ],
    items: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

export const ServicePlannerView: React.FC<ServicePlannerViewProps> = ({
  lang,
  onRefreshPresentation,
  onOpenStageDisplay,
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();
  const [plans, setPlans] = useState<ServicePlanV2[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<ServicePlanV2>(() => createEmptyPlan(lang));
  const [searchQ, setSearchQ] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'prepared' | 'draft' | 'templates'>('all');
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(true);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [newSectionType, setNewSectionType] = useState<ServiceSectionType>('bible');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [readiness, setReadiness] = useState<{
    planId: number;
    status?: 'READY' | 'READY_WITH_WARNINGS' | 'NEEDS_REVIEW';
    readinessPct: number;
    readyForLive: boolean;
    totalSections: number;
    sectionsWithContent: number;
    preparedItems?: number;
    emptySections: Array<{ id: string; title: string; sectionType: string }>;
    missingMedia: Array<{ sectionTitle: string; title: string; reason: string }>;
    unavailableItems?: Array<{
      sectionId: string;
      sectionTitle: string;
      itemType: string;
      title: string;
      reason: string;
      actionAr: string;
      actionEn: string;
    }>;
    worshipSetsSummary?: Array<{ setId: number; name: string; totalHymns: number; missingHymns: number }>;
    nextActionAr?: string;
    nextActionEn?: string;
  } | null>(null);
  const [checkingReadiness, setCheckingReadiness] = useState(false);

  // Resource linker state
  const [linkingSectionId, setLinkingSectionId] = useState<string | null>(null);
  const [hymnsList, setHymnsList] = useState<Hymn[]>([]);
  const [worshipSetsList, setWorshipSetsList] = useState<WorshipSet[]>([]);
  const [booksList, setBooksList] = useState<BibleBook[]>([]);
  const [mediaList, setMediaList] = useState<MediaItem[]>([]);
  const [announcementsList, setAnnouncementsList] = useState<AnnouncementItem[]>([]);
  const [resourceSearch, setResourceSearch] = useState('');
  const [stageNoteDraft, setStageNoteDraft] = useState('');
  const [stageTimerMin, setStageTimerMin] = useState(15);
  const [stageTimerRunning, setStageTimerRunning] = useState(false);
  const [destProjector, setDestProjector] = useState(true);
  const [destStage, setDestStage] = useState(true);
  const [destConnect, setDestConnect] = useState(false);
  const [biblePicker, setBiblePicker] = useState<{
    translation: BibleTranslationCode;
    bookCode: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
  }>({
    translation: 'SVD',
    bookCode: 'JHN',
    chapter: 3,
    verseStart: 16,
    verseEnd: 17,
  });
  const [biblePickerVerseCount, setBiblePickerVerseCount] = useState<number>(36);

  const autoSaveTimerRef = useRef<number | null>(null);
  const lastLoadedIdRef = useRef<number>(0);

  useEffect(() => {
    if (!linkingSectionId) return;
    fetch(
      `/api/bible/chapter?translation=${biblePicker.translation}&book=${encodeURIComponent(
        biblePicker.bookCode
      )}&chapter=${biblePicker.chapter}`
    )
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        const count = Array.isArray(rows) && rows.length > 0 ? rows.length : 50;
        setBiblePickerVerseCount(count);
        setBiblePicker((prev) => ({
          ...prev,
          verseStart: Math.min(prev.verseStart, count),
          verseEnd: Math.min(Math.max(prev.verseStart, prev.verseEnd), count),
        }));
      })
      .catch(() => {});
  }, [linkingSectionId, biblePicker.translation, biblePicker.bookCode, biblePicker.chapter]);

  useEffect(() => {
    studioFetch<{
      stageDisplay?: {
        operatorNotes?: string;
        stageNote?: string;
        timer?: { running?: boolean; durationSec?: number };
        timerRunning?: boolean;
        timerDurationSec?: number;
      };
    }>('/api/stage/state')
      .then((d) => {
        if (d?.stageDisplay) {
          setStageNoteDraft(d.stageDisplay.operatorNotes ?? d.stageDisplay.stageNote ?? '');
          setStageTimerRunning(Boolean(d.stageDisplay.timer?.running ?? d.stageDisplay.timerRunning));
          const durSec = d.stageDisplay.timer?.durationSec ?? d.stageDisplay.timerDurationSec;
          if (typeof durSec === 'number' && durSec > 0) {
            setStageTimerMin(Math.max(1, Math.round(durSec / 60)));
          }
        }
      })
      .catch(() => {});
  }, []);

  const handleStageTimer = async (action: 'start' | 'pause' | 'reset') => {
    try {
      const durationSec = Math.max(60, stageTimerMin * 60);
      const updated = await studioFetch<{
        stageDisplay?: { timer?: { running?: boolean } };
        timerRunning?: boolean;
      }>('/api/stage/timer', {
        method: 'POST',
        body: JSON.stringify({ action, durationSec, mode: 'countdown' }),
      });
      setStageTimerRunning(Boolean(updated?.stageDisplay?.timer?.running ?? updated?.timerRunning));
      pushToast(
        action === 'start'
          ? isAr
            ? 'تم تشغيل مؤقت المنصة'
            : 'Stage timer started'
          : action === 'pause'
          ? isAr
            ? 'تم إيقاف مؤقت المنصة مؤقتاً'
            : 'Stage timer paused'
          : isAr
          ? 'تمت إعادة ضبط المؤقت'
          : 'Stage timer reset',
        'info'
      );
    } catch {
      pushToast(isAr ? 'تعذر تحديث مؤقت المنصة' : 'Failed to update stage timer', 'error');
    }
  };

  const handlePushStageNote = async () => {
    try {
      await studioFetch('/api/stage/update', {
        method: 'POST',
        body: JSON.stringify({ operatorNotes: stageNoteDraft, stageNote: stageNoteDraft }),
      });
      pushToast(isAr ? 'تم إرسال الملاحظة إلى شاشة المنصة' : 'Stage note sent to Stage Display', 'success');
    } catch {
      pushToast(isAr ? 'تعذر إرسال الملاحظة إلى شاشة المنصة' : 'Failed to update Stage Display note', 'error');
    }
  };

  const loadPlans = useCallback(async () => {
    const params = new URLSearchParams();
    if (searchQ.trim()) params.set('q', searchQ.trim());
    if (filterTab === 'templates') params.set('templatesOnly', 'true');
    else if (filterTab !== 'all') params.set('status', filterTab);
    try {
      const res = await fetch(`/api/service-plans?${params.toString()}`);
      if (res.ok) {
        const list = (await res.json()) as ServicePlanV2[];
        setPlans(list);
      }
    } catch {
      // ignore transient error
    }
  }, [searchQ, filterTab]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const loadLinkResources = useCallback(async () => {
    try {
      const [hRes, wsRes, bRes, mRes, aRes] = await Promise.all([
        fetch('/api/hymns?limit=80'),
        fetch('/api/worship-sets'),
        fetch('/api/bible/books'),
        fetch('/api/media'),
        fetch('/api/announcements'),
      ]);
      if (hRes.ok) {
        const hd = await hRes.json();
        setHymnsList(Array.isArray(hd) ? hd : hd.hymns || []);
      }
      if (wsRes.ok) {
        const wsd = await wsRes.json();
        if (Array.isArray(wsd)) setWorshipSetsList(wsd);
      }
      if (bRes.ok) setBooksList(await bRes.json());
      if (mRes.ok) setMediaList(await mRes.json());
      if (aRes.ok) setAnnouncementsList(await aRes.json());
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (linkingSectionId) {
      loadLinkResources();
    }
  }, [linkingSectionId, loadLinkResources]);

  const totalDurationSec = useMemo(
    () => calculateTotalDurationSec(selectedPlan.sections),
    [selectedPlan.sections]
  );

  // Relocated Service Timeline cumulative schedule (Previous / Current / Up Next + planned marks)
  const timelineSchedule = useMemo(() => {
    let cursor = 0;
    return selectedPlan.sections.map((sec) => {
      const startSec = cursor;
      const dur = sec.skipped ? 0 : Math.max(0, sec.durationSec || 0);
      cursor += dur;
      return { id: sec.id, title: sec.title, startSec, endSec: cursor, durationSec: dur, skipped: Boolean(sec.skipped) };
    });
  }, [selectedPlan.sections]);

  const savePlanToServer = useCallback(
    async (planToSave: ServicePlanV2, silent = false) => {
      if (!planToSave.name.trim()) return null;
      setSaveState('saving');
      try {
        const res = await fetch('/api/service-plans', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: planToSave.id > 0 ? planToSave.id : undefined,
            name: planToSave.name.trim(),
            theme_topic: planToSave.theme_topic,
            notes: planToSave.notes,
            status: planToSave.status,
            is_template: planToSave.is_template,
            scheduled_date: planToSave.scheduled_date,
            sections: planToSave.sections,
          }),
        });
        if (!res.ok) throw new Error('Save failed');
        const saved = (await res.json()) as ServicePlanV2;
        lastLoadedIdRef.current = saved.id;
        setSelectedPlan(saved);
        setSaveState('saved');
        if (!silent) {
          const msg = isAr ? 'تم حفظ خطة الخدمة بنجاح' : 'Service plan saved';
          setStatusMessage(msg);
          pushToast(msg, 'success');
        }
        await loadPlans();
        return saved;
      } catch {
        setSaveState('error');
        return null;
      }
    },
    [isAr, loadPlans, pushToast]
  );

  // Debounced auto-save for existing saved plans
  useEffect(() => {
    if (!autoSaveEnabled || !selectedPlan.id || selectedPlan.id !== lastLoadedIdRef.current) {
      return;
    }
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => {
      savePlanToServer(selectedPlan, true);
    }, 1200);
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [
    autoSaveEnabled,
    selectedPlan.name,
    selectedPlan.theme_topic,
    selectedPlan.notes,
    selectedPlan.status,
    selectedPlan.is_template,
    selectedPlan.scheduled_date,
    selectedPlan.sections,
    selectedPlan.id,
    savePlanToServer,
  ]);

  const handleSelectPlan = (plan: ServicePlanV2) => {
    lastLoadedIdRef.current = plan.id;
    setSelectedPlan(plan);
    setSaveState('idle');
    setStatusMessage(null);
    setLinkingSectionId(null);
    setReadiness(null);
  };

  const handleNewPlan = () => {
    lastLoadedIdRef.current = 0;
    setSelectedPlan(createEmptyPlan(lang));
    setSaveState('idle');
    setStatusMessage(null);
    setLinkingSectionId(null);
    setReadiness(null);
  };

  const handleCheckReadiness = async () => {
    const saved = selectedPlan.id > 0 ? await savePlanToServer(selectedPlan, true) : await savePlanToServer(selectedPlan, true);
    const id = saved?.id || selectedPlan.id;
    if (!id) return;
    setCheckingReadiness(true);
    try {
      const res = await fetch(`/api/service-plans/${id}/readiness`);
      if (res.ok) {
        setReadiness(await res.json());
      } else {
        pushToast(isAr ? 'تعذر فحص جاهزية الخدمة' : 'Could not run readiness check', 'error');
      }
    } catch {
      pushToast(isAr ? 'تعذر الاتصال بفحص الجاهزية' : 'Readiness check failed', 'error');
    } finally {
      setCheckingReadiness(false);
    }
  };

  const updateSections = (nextSections: ServicePlanSection[]) => {
    setSelectedPlan((prev) => ({
      ...prev,
      sections: nextSections,
      total_duration_sec: calculateTotalDurationSec(nextSections),
    }));
  };

  const handleAddSection = (type: ServiceSectionType) => {
    const meta = SERVICE_SECTION_CATALOG.find((c) => c.type === type);
    const next: ServicePlanSection = {
      id: `sec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sectionType: type,
      title: meta ? (isAr ? meta.labelAr : meta.labelEn) : type,
      durationSec: meta?.defaultDurationSec || 300,
      notes: '',
    };
    updateSections([...selectedPlan.sections, next]);
  };

  const handleUpdateSection = (secId: string, patch: Partial<ServicePlanSection>) => {
    updateSections(
      selectedPlan.sections.map((s) => (s.id === secId ? { ...s, ...patch } : s))
    );
  };

  const handleMoveSection = (index: number, delta: -1 | 1) => {
    const to = index + delta;
    if (to < 0 || to >= selectedPlan.sections.length) return;
    updateSections(reorderSections(selectedPlan.sections, index, to));
  };

  const handleRemoveSection = (secId: string) => {
    updateSections(selectedPlan.sections.filter((s) => s.id !== secId));
    if (linkingSectionId === secId) setLinkingSectionId(null);
  };

  const handleDuplicateSection = (index: number) => {
    const src = selectedPlan.sections[index];
    if (!src) return;
    const copy: ServicePlanSection = {
      ...JSON.parse(JSON.stringify(src)),
      id: `sec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `${src.title} (${isAr ? 'نسخة' : 'Copy'})`,
    };
    const next = [...selectedPlan.sections];
    next.splice(index + 1, 0, copy);
    updateSections(next);
  };

  const attachCueToSection = (
    secId: string,
    cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>,
    suggestedTitle?: string
  ) => {
    updateSections(
      selectedPlan.sections.map((s) =>
        s.id === secId
          ? {
              ...s,
              title: suggestedTitle || s.title,
              subtitle: cue.subtitle || s.subtitle,
              cue,
            }
          : s
      )
    );
    setLinkingSectionId(null);
  };

  const attachWorshipSetToSection = (secId: string, ws: WorshipSet) => {
    const available = ws.items.filter((it) => it.is_available !== false);
    if (available.length === 0) {
      pushToast(
        isAr ? 'قائمة التسبيح المختارة لا تحتوي على ترانيم متاحة.' : 'Selected worship set has no available hymns.',
        'warning'
      );
      return;
    }
    const wsSections: ServicePlanSection[] = available.map((it, idx) => ({
      id: `sec-ws-${ws.id}-${it.hymn_id}-${Date.now()}-${idx}`,
      sectionType: 'hymns',
      title: it.hymn_title,
      subtitle: `${ws.name} · #${idx + 1}${it.target_bpm > 0 ? ` · ${it.target_bpm} BPM` : ''}`,
      durationSec: 240,
      cueKind: 'stage',
      cueNote: it.notes || undefined,
      notes: it.notes || undefined,
      worshipSetId: ws.id,
      worshipSetName: ws.name,
      cue: {
        itemType: 'hymn',
        title: it.hymn_title,
        subtitle: `${ws.name} · #${idx + 1}${it.target_bpm > 0 ? ` · ${it.target_bpm} BPM` : ''}`,
        hymnId: it.hymn_id,
        worshipSetId: ws.id,
        worshipSetName: ws.name,
        cueKind: 'stage',
        cueNote: it.notes || undefined,
      },
    }));

    const targetIdx = selectedPlan.sections.findIndex((s) => s.id === secId);
    const cleaned = selectedPlan.sections.filter(
      (s) => s.worshipSetId !== ws.id && s.id !== secId
    );
    const insertAt = targetIdx >= 0 ? Math.min(targetIdx, cleaned.length) : cleaned.length;
    const nextSections = [
      ...cleaned.slice(0, insertAt),
      ...wsSections,
      ...cleaned.slice(insertAt),
    ];
    updateSections(nextSections);
    setLinkingSectionId(null);
    pushToast(
      isAr
        ? `تم إدراج ${wsSections.length} ترنيمة من "${ws.name}" في خطة الخدمة.`
        : `Inserted ${wsSections.length} ordered hymns from "${ws.name}" into plan.`,
      'success'
    );
  };

  const handleLaunchLive = async () => {
    const saved = await savePlanToServer(selectedPlan, true);
    const id = saved?.id || selectedPlan.id;
    if (!id) return;
    const res = await fetch(`/api/service-plans/${id}/launch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presentFirst: true }),
    });
    if (res.ok) {
      const data = await res.json();
      const unavailableCount = Number(data?.playlistReadiness?.unavailableCount || 0);
      if (unavailableCount > 0) {
        const warnMsg = isAr
          ? `تم إطلاق الخدمة مع تنبيه: يوجد ${unavailableCount} عنصر غير متاح (${data.playlistReadiness.summaryAr}).`
          : `Service launched with warning: ${unavailableCount} unavailable item(s) (${data.playlistReadiness.summaryEn}).`;
        setStatusMessage(warnMsg);
        pushToast(warnMsg, 'warning');
      } else {
        const msg = isAr
          ? 'تم إطلاق الخدمة على البث المباشر وتحديث شاشة المنصة وسجل الخدمات'
          : 'Service launched live! Stage Display & Service History updated.';
        setStatusMessage(msg);
        pushToast(msg, 'success');
      }
      onRefreshPresentation();
      loadPlans();
    }
  };

  const handleLoadToPlaylist = async () => {
    const saved = await savePlanToServer(selectedPlan, true);
    const id = saved?.id || selectedPlan.id;
    if (!id) return;
    const res = await fetch(`/api/service-plans/${id}/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ replaceExisting: true }),
    });
    if (res.ok) {
      const data = await res.json();
      const unavailableCount = Number(data?.playlistReadiness?.unavailableCount || 0);
      if (unavailableCount > 0) {
        const warnMsg = isAr
          ? `تم التحميل لقائمة العرض مع وجود ${unavailableCount} عنصر غير متاح — راجع قائمة الخدمة.`
          : `Loaded to playlist with ${unavailableCount} unavailable item(s) — check Service Queue warnings.`;
        setStatusMessage(warnMsg);
        pushToast(warnMsg, 'warning');
      } else {
        const msg = isAr ? 'تم تحميل الفقرات إلى قائمة تشغيل الخدمة' : 'Loaded sections to Live Service Playlist';
        setStatusMessage(msg);
        pushToast(msg, 'success');
      }
      onRefreshPresentation();
    }
  };

  const handleDuplicate = async (asTemplate = false) => {
    const saved = selectedPlan.id > 0 ? selectedPlan : await savePlanToServer(selectedPlan, true);
    if (!saved?.id) return;
    const res = await fetch(`/api/service-plans/${saved.id}/duplicate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asTemplate }),
    });
    if (res.ok) {
      const copy = (await res.json()) as ServicePlanV2;
      lastLoadedIdRef.current = copy.id;
      setSelectedPlan(copy);
      const msg = asTemplate
        ? isAr
          ? 'تم حفظ نسخة كقالب خدمة'
          : 'Saved copy as reusable template'
        : isAr
        ? 'تم نسخ خطة الخدمة'
        : 'Service plan duplicated';
      setStatusMessage(msg);
      pushToast(msg, 'success');
      loadPlans();
    }
  };

  const handleDeletePlan = async (id: number) => {
    await fetch(`/api/service-plans/${id}`, { method: 'DELETE' });
    if (selectedPlan.id === id) {
      handleNewPlan();
    }
    pushToast(isAr ? 'تم حذف خطة الخدمة' : 'Service plan deleted', 'info');
    loadPlans();
  };

  const filteredHymns = useMemo(() => {
    const q = resourceSearch.trim().toLowerCase();
    if (!q) return hymnsList.slice(0, 20);
    return hymnsList
      .filter((h) => `${h.title} ${h.title_ar || ''} ${h.title_en || ''}`.toLowerCase().includes(q))
      .slice(0, 20);
  }, [hymnsList, resourceSearch]);

  const filteredMedia = useMemo(() => {
    const q = resourceSearch.trim().toLowerCase();
    if (!q) return mediaList.slice(0, 20);
    return mediaList.filter((m) => m.title.toLowerCase().includes(q)).slice(0, 20);
  }, [mediaList, resourceSearch]);

  return (
    <div className="space-y-5">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 studio-surface rounded-2xl px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-sm font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
            <span>{isAr ? 'مخطط الخدمة والجدول الزمني' : 'Service Planner & Timeline'}</span>
          </h2>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
            {isAr
              ? 'تجهيز الفقرات، المتكلمين، ملاحظات المنصة، وجهات النشر، والجدول الزمني للخدمة.'
              : 'Prepare items, speakers, private Stage notes, output destinations, and service timeline.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="open-stage-display-btn"
            onClick={() => (onOpenStageDisplay ? onOpenStageDisplay() : openStageWindow())}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer"
          >
            <Monitor className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
            <span>{isAr ? 'فتح شاشة المنصة (/stage)' : 'Open Stage Display'}</span>
          </button>
          <button
            type="button"
            data-testid="planner-new-plan"
            onClick={handleNewPlan}
            className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold text-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'خطة جديدة' : 'New Plan'}</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="px-4 py-3 rounded-xl bg-[color-mix(in_srgb,var(--semantic-success)_12%,transparent)] border border-[color-mix(in_srgb,var(--semantic-success)_40%,transparent)] text-xs font-medium text-[var(--semantic-success)] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Stage Timer & Private Speaker Note Control (collapsible operator tools) */}
      <CollapsiblePanel
        title={isAr ? 'مؤقت المنصة وملاحظات المتكلم الخاصة' : 'Stage Display Timer & Speaker Notes'}
        subtitle={
          stageTimerRunning
            ? isAr
              ? 'المؤقت يعمل الآن على شاشة المنصة'
              : 'Stage timer running'
            : isAr
            ? 'إرسال تنبيهات للمتكلم والتحكم بالعد التنازلي'
            : 'Control countdown timer & send private cues to /stage'
        }
        icon={Clock}
        trailing={
          <span className="font-mono-tabular text-[11px] px-2 py-0.5 rounded bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
            {stageTimerMin}m
          </span>
        }
        testId="planner-stage-controls-panel"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-5 flex flex-wrap items-center gap-2">
            <label className="text-[11px] font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
              <span>{isAr ? 'المدة (دقيقة):' : 'Minutes:'}</span>
              <input
                type="number"
                min={1}
                max={180}
                value={stageTimerMin}
                onChange={(e) => setStageTimerMin(Math.max(1, Number(e.target.value) || 15))}
                className="w-16 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs font-mono-tabular text-[var(--text-primary)]"
              />
            </label>
            {stageTimerRunning ? (
              <button
                type="button"
                data-testid="stage-timer-pause-btn"
                onClick={() => handleStageTimer('pause')}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold min-h-[40px] cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>{isAr ? 'إيقاف مؤقت' : 'Pause'}</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="stage-timer-start-btn"
                onClick={() => handleStageTimer('start')}
                className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold min-h-[40px] cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isAr ? 'بدء المؤقت' : 'Start Timer'}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="stage-timer-reset-btn"
              onClick={() => handleStageTimer('reset')}
              className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs min-h-[40px] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isAr ? 'ضبط' : 'Reset'}</span>
            </button>
          </div>

          <div className="lg:col-span-7 flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              type="text"
              data-testid="stage-note-input"
              value={stageNoteDraft}
              onChange={(e) => setStageNoteDraft(e.target.value)}
              placeholder={isAr ? 'اكتب ملاحظة خاصة تظهر للمتكلم على شاشة المنصة...' : 'Private cue / speaker note for Stage Display...'}
              className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] min-h-[40px]"
            />
            <button
              type="button"
              data-testid="stage-note-send-btn"
              onClick={handlePushStageNote}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold min-h-[40px] whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
              <span>{isAr ? 'إرسال للمنصة' : 'Send to Stage'}</span>
            </button>
          </div>
        </div>
      </CollapsiblePanel>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left Sidebar: Saved Plans & Templates */}
        <aside className="xl:col-span-4 studio-surface rounded-2xl p-4 space-y-3 h-fit">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute top-2.5 start-3 pointer-events-none" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={isAr ? 'بحث في الخطط والقوالب...' : 'Search plans & templates...'}
              className="w-full ps-9 pe-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </div>

          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)]">
            {(['all', 'prepared', 'draft', 'templates'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterTab(tab)}
                className={`py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                  filterTab === tab
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab === 'all'
                  ? isAr
                    ? 'الكل'
                    : 'All'
                  : tab === 'prepared'
                  ? isAr
                    ? 'جاهزة'
                    : 'Ready'
                  : tab === 'draft'
                  ? isAr
                    ? 'مسودة'
                    : 'Draft'
                  : isAr
                  ? 'قوالب'
                  : 'Templates'}
              </button>
            ))}
          </div>

          <div className="space-y-2 max-h-[540px] overflow-y-auto pe-1">
            {plans.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                {isAr ? 'لا توجد خطط خدمة محفوظة بعد' : 'No saved service plans yet'}
              </div>
            ) : (
              plans.map((p) => {
                const active = selectedPlan.id === p.id;
                return (
                  <div
                    key={p.id}
                    onClick={() => handleSelectPlan(p)}
                    className={`cursor-pointer p-3 rounded-xl border transition-colors ${
                      active
                        ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--text-primary)] truncate">{p.name}</div>
                        <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap items-center gap-2 mt-1">
                          {p.scheduled_date && <span className="font-mono-tabular">{p.scheduled_date}</span>}
                          <span className="font-mono-tabular font-semibold text-[var(--accent-ink)]">
                            {formatMinutesSeconds(p.total_duration_sec)}
                          </span>
                          <span>
                            {p.sections.length} {isAr ? 'فقرة' : 'sections'}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                          p.is_template
                            ? 'bg-[var(--accent-tint)] text-[var(--accent-ink)]'
                            : p.status === 'prepared'
                            ? 'bg-[color-mix(in_srgb,var(--semantic-success)_15%,transparent)] text-[var(--semantic-success)]'
                            : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-hairline)]'
                        }`}
                      >
                        {p.is_template ? (isAr ? 'قالب' : 'Template') : p.status}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Studio Editor */}
        <section className="xl:col-span-8 studio-surface rounded-2xl p-5 space-y-5">
          {/* Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6">
              <label htmlFor="planner-plan-title" className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'عنوان خطة الخدمة' : 'Service Plan Title'}
              </label>
              <input
                id="planner-plan-title"
                data-testid="planner-title-input"
                type="text"
                value={selectedPlan.name}
                onChange={(e) => setSelectedPlan((p) => ({ ...p, name: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none text-xs text-[var(--text-primary)]"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="planner-plan-date" className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'تاريخ الخدمة' : 'Service Date'}
              </label>
              <input
                id="planner-plan-date"
                type="date"
                value={selectedPlan.scheduled_date || ''}
                onChange={(e) => setSelectedPlan((p) => ({ ...p, scheduled_date: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none text-xs text-[var(--text-primary)] font-mono-tabular"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="planner-plan-status" className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'الحالة' : 'Status'}
              </label>
              <select
                id="planner-plan-status"
                value={selectedPlan.status}
                onChange={(e) =>
                  setSelectedPlan((p) => ({ ...p, status: e.target.value as ServicePlanStatus }))
                }
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none text-xs text-[var(--text-primary)]"
              >
                <option value="draft">{isAr ? 'مسودة' : 'Draft'}</option>
                <option value="prepared">{isAr ? 'جاهزة للإطلاق' : 'Prepared'}</option>
                <option value="completed">{isAr ? 'مكتملة' : 'Completed'}</option>
              </select>
            </div>

            <div className="sm:col-span-6">
              <label htmlFor="planner-plan-theme" className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'موضوع الخدمة / الشعار' : 'Service Theme / Topic'}
              </label>
              <input
                id="planner-plan-theme"
                type="text"
                value={selectedPlan.theme_topic || ''}
                onChange={(e) => setSelectedPlan((p) => ({ ...p, theme_topic: e.target.value }))}
                placeholder={isAr ? 'مثال: قوة الرجاء في المسيح' : 'e.g. Walking in Faith'}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>
            <div className="sm:col-span-6 flex flex-wrap items-end gap-4 pb-1">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedPlan.is_template}
                  onChange={(e) => setSelectedPlan((p) => ({ ...p, is_template: e.target.checked }))}
                  className="accent-[var(--accent-primary)] rounded cursor-pointer"
                />
                <span>{isAr ? 'حفظ كقالب قابل لإعادة الاستخدام' : 'Reusable Template'}</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSaveEnabled}
                  onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                  className="accent-[var(--accent-primary)] rounded cursor-pointer"
                />
                <span>{isAr ? 'حفظ تلقائي' : 'Auto-save'}</span>
              </label>
              {saveState === 'saving' && (
                <span className="text-[11px] font-medium text-[var(--accent-ink)]">{isAr ? 'جاري الحفظ...' : 'Saving...'}</span>
              )}
              {saveState === 'saved' && (
                <span className="text-[11px] font-medium text-[var(--semantic-success)]">{isAr ? 'تم الحفظ' : 'Saved'}</span>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="planner-plan-notes" className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              {isAr ? 'ملاحظات المتكلم والمنصة (تظهر على شاشة المنصة فقط)' : 'Speaker & Stage Notes (Shown on Stage Display only)'}
            </label>
            <textarea
              id="planner-plan-notes"
              rows={2}
              value={selectedPlan.notes || ''}
              onChange={(e) => setSelectedPlan((p) => ({ ...p, notes: e.target.value }))}
              placeholder={isAr ? 'إرشادات أو انتقالات خاصة لفريق الخدمة...' : 'Transitions, speaker reminders, worship cues...'}
              className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </div>

          {/* Publishing Destinations Selector (Strict Stage vs Audience separation) */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[var(--border-hairline)]">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
              {isAr ? 'وجهات النشر والعرض الافتراضية:' : 'Output Destinations:'}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-pressed={destProjector}
                onClick={() => setDestProjector((v) => !v)}
                className={`px-2.5 min-h-[32px] rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                  destProjector
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)]'
                    : 'studio-btn-secondary'
                }`}
              >
                {isAr ? 'البروجكتور' : 'Projector'}
              </button>
              <button
                type="button"
                aria-pressed={destStage}
                onClick={() => setDestStage((v) => !v)}
                className={`px-2.5 min-h-[32px] rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                  destStage
                    ? 'bg-[var(--accent-secondary-tint)] border-[var(--accent-secondary)] text-[var(--accent-secondary)]'
                    : 'studio-btn-secondary'
                }`}
              >
                {isAr ? 'المنصة (خاص)' : 'Stage · Private'}
              </button>
              <button
                type="button"
                aria-pressed={destConnect}
                onClick={() => setDestConnect((v) => !v)}
                className={`px-2.5 min-h-[32px] rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                  destConnect
                    ? 'bg-[color-mix(in_srgb,var(--semantic-live)_12%,transparent)] border-[var(--semantic-live)] text-[var(--semantic-live)]'
                    : 'studio-btn-secondary'
                }`}
              >
                {isAr ? 'Churchly Connect' : 'Churchly Connect'}
              </button>
            </div>
          </div>

          {/* Relocated Service Timeline Strip */}
          {timelineSchedule.length > 0 && (
            <div
              data-testid="planner-service-timeline"
              className="rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                  <span>{isAr ? 'الخط الزمني للخدمة' : 'Service Timeline'}</span>
                </span>
                <span className="font-mono-tabular font-semibold text-[var(--accent-ink)]">
                  {isAr ? 'الإجمالي المخطط:' : 'Total Planned:'} {formatMinutesSeconds(totalDurationSec)}
                </span>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                {timelineSchedule.map((slot, i) => (
                  <div
                    key={slot.id}
                    className={`shrink-0 px-2.5 py-1.5 rounded-lg border text-[11px] ${
                      slot.skipped
                        ? 'opacity-45 border-[var(--border-hairline)] bg-[var(--bg-surface)] line-through'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
                      {formatMinutesSeconds(slot.startSec)} – {formatMinutesSeconds(slot.endSec)}
                    </div>
                    <div className="font-medium text-[var(--text-primary)] truncate max-w-[140px]">
                      {i + 1}. {slot.title}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-hairline)]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="planner-save-btn"
                onClick={() => savePlanToServer(selectedPlan, false)}
                className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold text-xs cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isAr ? 'حفظ الخطة' : 'Save Plan'}</span>
              </button>

              <button
                type="button"
                data-testid="planner-launch-live-btn"
                onClick={handleLaunchLive}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B6E6A] hover:bg-[#095A57] text-white font-semibold text-xs transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isAr ? 'إطلاق الخدمة مباشرة' : 'Launch Service Live'}</span>
              </button>

              <button
                type="button"
                onClick={handleLoadToPlaylist}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                <span>{isAr ? 'تحميل إلى قائمة العرض' : 'Load to Playlist'}</span>
              </button>

              <button
                type="button"
                data-testid="planner-readiness-check-btn"
                disabled={checkingReadiness}
                onClick={handleCheckReadiness}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                <span>
                  {checkingReadiness
                    ? isAr
                      ? 'جاري الفحص...'
                      : 'Checking...'
                    : isAr
                    ? 'فحص الجاهزية'
                    : 'Readiness Check'}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleDuplicate(false)}
                className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                <span>{isAr ? 'نسخ' : 'Duplicate'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleDuplicate(true)}
                className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer"
              >
                <FileText className="w-3 h-3" />
                <span>{isAr ? 'حفظ كقالب' : 'Save Template'}</span>
              </button>
              {selectedPlan.id > 0 && (
                <>
                  <a
                    href={`/api/service-plans/${selectedPlan.id}/export?format=txt`}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium"
                  >
                    <Download className="w-3 h-3" />
                    <span>TXT</span>
                  </a>
                  <a
                    href={`/api/service-plans/${selectedPlan.id}/export?format=json`}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium"
                  >
                    <Download className="w-3 h-3" />
                    <span>JSON</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => handleDeletePlan(selectedPlan.id)}
                    aria-label="Delete service plan"
                    className="p-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[color-mix(in_srgb,var(--semantic-danger)_40%,transparent)] text-[var(--semantic-danger)] hover:bg-[color-mix(in_srgb,var(--semantic-danger)_12%,transparent)] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {readiness && (
            <div
              data-testid="planner-readiness-report"
              className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1.5 ${
                readiness.readyForLive
                  ? 'bg-[color-mix(in_srgb,var(--semantic-success)_10%,transparent)] border-[color-mix(in_srgb,var(--semantic-success)_35%,transparent)]'
                  : 'bg-[color-mix(in_srgb,var(--semantic-warning)_10%,transparent)] border-[color-mix(in_srgb,var(--semantic-warning)_35%,transparent)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                <span className="text-[var(--text-primary)]">
                  {isAr ? 'جاهزية خطة الخدمة:' : 'Service Readiness:'}{' '}
                  <span className="font-mono-tabular text-[var(--accent-ink)]">{readiness.readinessPct}%</span>{' '}
                  ({readiness.preparedItems ?? readiness.sectionsWithContent}/{readiness.totalSections}{' '}
                  {isAr ? 'جاهز' : 'prepared'})
                </span>
                <span
                  className={
                    readiness.readyForLive ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-warning)]'
                  }
                >
                  {readiness.readyForLive
                    ? isAr
                      ? 'جاهزة للعرض المباشر'
                      : 'Ready for Live'
                    : isAr
                    ? 'تحتاج مراجعة'
                    : 'Needs Review'}
                </span>
              </div>
              {readiness.emptySections.length > 0 && (
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {isAr ? 'فقرات بدون محتوى مرتبط:' : 'Unlinked sections:'}{' '}
                  {readiness.emptySections.map((s) => s.title).join(' · ')}
                </div>
              )}
              {readiness.unavailableItems && readiness.unavailableItems.length > 0 ? (
                <div className="space-y-1 text-[11px] text-[var(--semantic-danger)]">
                  <div className="font-semibold">
                    {isAr ? 'عناصر غير متاحة:' : 'Unavailable items:'}
                  </div>
                  {readiness.unavailableItems.map((item, uIdx) => (
                    <div key={`${item.sectionId}-${uIdx}`}>
                      • {item.title} ({item.reason}) —{' '}
                      <span className="text-[var(--text-secondary)]">
                        {isAr ? item.actionAr : item.actionEn}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                readiness.missingMedia.length > 0 && (
                  <div className="text-[11px] text-[var(--semantic-danger)]">
                    {isAr ? 'وسائط مفقودة:' : 'Missing media:'}{' '}
                    {readiness.missingMedia.map((m) => `${m.title} (${m.reason})`).join(' · ')}
                  </div>
                )
              )}
              {(readiness.nextActionAr || readiness.nextActionEn) && (
                <div className="text-[11px] text-[var(--text-primary)] pt-1 border-t border-[var(--border-hairline)]">
                  <strong>{isAr ? 'الخطوة التالية:' : 'Next Action:'}</strong>{' '}
                  {isAr ? readiness.nextActionAr : readiness.nextActionEn}
                </div>
              )}
            </div>
          )}

          {/* Sections Builder Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-hairline)]">
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold text-[var(--text-primary)]">
                {isAr ? 'فقرات الخدمة' : 'Service Sections'} ({selectedPlan.sections.length})
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs font-mono-tabular font-semibold text-[var(--accent-ink)]">
                {isAr ? 'الإجمالي:' : 'Total:'} {formatMinutesSeconds(totalDurationSec)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label={isAr ? 'نوع الفقرة الجديدة' : 'New section type'}
                value={newSectionType}
                onChange={(e) => setNewSectionType(e.target.value as ServiceSectionType)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
              >
                {SERVICE_SECTION_CATALOG.map((cat) => (
                  <option key={cat.type} value={cat.type}>
                    {isAr ? cat.labelAr : cat.labelEn}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-testid="planner-add-section-btn"
                onClick={() => handleAddSection(newSectionType)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--accent-tint)] border border-[var(--accent-primary)] text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-fg)] transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? 'إضافة فقرة' : 'Add Section'}</span>
              </button>
            </div>
          </div>

          {/* Drag-and-Drop Sections List */}
          <div className="space-y-3">
            {selectedPlan.sections.map((sec, idx) => (
              <div
                key={sec.id}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null && dragIndex !== idx) {
                    updateSections(reorderSections(selectedPlan.sections, dragIndex, idx));
                  }
                  setDragIndex(null);
                }}
                className={`p-3.5 rounded-xl border bg-[var(--bg-surface-subtle)] space-y-2.5 transition-colors ${
                  dragIndex === idx ? 'border-[var(--accent-primary)] opacity-75' : 'border-[var(--border-hairline)]'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="cursor-grab text-[var(--text-muted)]" title={isAr ? 'اسحب لإعادة الترتيب' : 'Drag to reorder'}>
                    <GripVertical className="w-4 h-4" />
                  </span>
                  <span className="text-xs font-mono-tabular font-semibold text-[var(--accent-ink)] w-5">{idx + 1}.</span>

                  <select
                    aria-label={isAr ? `نوع الفقرة ${idx + 1}` : `Section ${idx + 1} type`}
                    value={sec.sectionType}
                    onChange={(e) =>
                      handleUpdateSection(sec.id, { sectionType: e.target.value as ServiceSectionType })
                    }
                    className="px-2 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--accent-ink)]"
                  >
                    {SERVICE_SECTION_CATALOG.map((cat) => (
                      <option key={cat.type} value={cat.type}>
                        {isAr ? cat.labelAr : cat.labelEn}
                      </option>
                    ))}
                  </select>

                  <input
                    aria-label={isAr ? `عنوان الفقرة ${idx + 1}` : `Section ${idx + 1} title`}
                    type="text"
                    value={sec.title}
                    onChange={(e) => handleUpdateSection(sec.id, { title: e.target.value })}
                    className="flex-1 min-w-[160px] px-2.5 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none text-xs text-[var(--text-primary)]"
                  />

                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={180}
                      value={Math.round((sec.durationSec || 0) / 60)}
                      onChange={(e) =>
                        handleUpdateSection(sec.id, {
                          durationSec: Math.max(0, Number(e.target.value) || 0) * 60,
                        })
                      }
                      aria-label="Duration minutes"
                      className="w-14 px-2 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-mono-tabular text-[var(--text-primary)] text-center"
                    />
                    <span className="text-[11px] text-[var(--text-muted)]">{isAr ? 'د' : 'm'}</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveSection(idx, -1)}
                      aria-label="Move section up"
                      className="p-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === selectedPlan.sections.length - 1}
                      onClick={() => handleMoveSection(idx, 1)}
                      aria-label="Move section down"
                      className="p-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setLinkingSectionId((cur) => (cur === sec.id ? null : sec.id))
                      }
                      className={`px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${
                        sec.cue
                          ? 'bg-[color-mix(in_srgb,var(--semantic-success)_12%,transparent)] border-[var(--semantic-success)] text-[var(--semantic-success)]'
                          : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--accent-ink)] hover:border-[var(--accent-primary)]'
                      }`}
                    >
                      {sec.cue
                        ? isAr
                          ? 'مربوط ✓'
                          : 'Linked ✓'
                        : isAr
                        ? 'ربط محتوى'
                        : 'Link Content'}
                    </button>
                    <button
                      type="button"
                      aria-pressed={Boolean(sec.skipped)}
                      onClick={() => handleUpdateSection(sec.id, { skipped: !sec.skipped })}
                      title={sec.skipped ? (isAr ? 'إلغاء التخطي' : 'Include section') : isAr ? 'تخطي الفقرة' : 'Skip section'}
                      aria-label={isAr ? 'تخطي أو تضمين الفقرة' : 'Toggle skip section'}
                      className={`p-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] cursor-pointer ${
                        sec.skipped ? 'text-[var(--semantic-warning)] border-[var(--semantic-warning)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicateSection(idx)}
                      title={isAr ? 'تكرار الفقرة' : 'Duplicate section'}
                      aria-label="Duplicate section"
                      className="p-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveSection(sec.id)}
                      aria-label="Remove section"
                      className="p-1 rounded-md bg-[var(--bg-surface)] border border-[color-mix(in_srgb,var(--semantic-danger)_35%,transparent)] text-[var(--semantic-danger)] hover:bg-[color-mix(in_srgb,var(--semantic-danger)_12%,transparent)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={sec.speakerName || ''}
                    onChange={(e) => handleUpdateSection(sec.id, { speakerName: e.target.value })}
                    placeholder={isAr ? 'اسم المتكلم / القائد...' : 'Speaker / Leader name...'}
                    className="sm:col-span-3 px-2.5 py-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  <input
                    type="text"
                    value={sec.subtitle || ''}
                    onChange={(e) => handleUpdateSection(sec.id, { subtitle: e.target.value })}
                    placeholder={isAr ? 'وصف مختصر...' : 'Subtitle...'}
                    className="sm:col-span-3 px-2.5 py-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  <select
                    value={sec.cueKind || 'general'}
                    onChange={(e) => handleUpdateSection(sec.id, { cueKind: e.target.value as ServiceCueKind })}
                    aria-label="Cue kind"
                    className="sm:col-span-2 px-2 py-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-primary)]"
                  >
                    <option value="general">{isAr ? 'تنبيه: عام' : 'Cue: General'}</option>
                    <option value="audio">{isAr ? 'صوت / مايك' : 'Audio'}</option>
                    <option value="video">{isAr ? 'فيديو' : 'Video'}</option>
                    <option value="speaker">{isAr ? 'متكلم' : 'Speaker'}</option>
                    <option value="lighting">{isAr ? 'إضاءة' : 'Lighting'}</option>
                    <option value="stage">{isAr ? 'منصة' : 'Stage'}</option>
                  </select>
                  <input
                    type="text"
                    value={sec.cueNote || sec.notes || ''}
                    onChange={(e) => handleUpdateSection(sec.id, { cueNote: e.target.value, notes: e.target.value })}
                    placeholder={isAr ? 'تذكير المشغل (cue) أو ملاحظة...' : 'Operator cue reminder / note...'}
                    className="sm:col-span-4 px-2.5 py-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                </div>

                {sec.cue && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[color-mix(in_srgb,var(--semantic-success)_35%,transparent)] text-[11px] text-[var(--semantic-success)] flex items-center justify-between">
                    <span>
                      {getSectionTypeMeta(sec.sectionType, lang)} → {sec.cue.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleUpdateSection(sec.id, { cue: undefined })}
                      className="text-[var(--semantic-danger)] hover:underline cursor-pointer"
                    >
                      {isAr ? 'فك الربط' : 'Unlink'}
                    </button>
                  </div>
                )}

                {/* Inline Content Linker Drawer */}
                <AnimatePresence initial={false}>
                  {linkingSectionId === sec.id && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
                      className="overflow-hidden"
                    >
                      <div className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--accent-primary)] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--accent-ink)]">
                            {isAr ? 'اختر المحتوى المرتبط بهذه الفقرة' : 'Attach Content to Section'}
                          </span>
                          <input
                            type="text"
                            value={resourceSearch}
                            onChange={(e) => setResourceSearch(e.target.value)}
                            placeholder={isAr ? 'تصفية...' : 'Filter...'}
                            className="px-2.5 py-1 rounded-md bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                          />
                        </div>

                        {/* Bible Linker */}
                        <div className="p-2.5 rounded-lg studio-well space-y-2">
                          <div className="text-[11px] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                            <span>{isAr ? 'ربط قراءة كتابية' : 'Attach Scripture Passage'}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={biblePicker.translation}
                              onChange={(e) =>
                                setBiblePicker((b) => ({
                                  ...b,
                                  translation: e.target.value as BibleTranslationCode,
                                }))
                              }
                              className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                            >
                              <option value="SVD">SVD</option>
                              <option value="WEB">WEB</option>
                            </select>
                            <select
                              value={biblePicker.bookCode}
                              onChange={(e) =>
                                setBiblePicker((b) => ({
                                  ...b,
                                  bookCode: e.target.value,
                                  chapter: 1,
                                  verseStart: 1,
                                  verseEnd: 1,
                                }))
                              }
                              aria-label={isAr ? 'اختر السفر' : 'Select Book'}
                              className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                            >
                              {booksList.map((bk) => (
                                <option key={bk.code} value={bk.code}>
                                  {isAr ? bk.name_ar : bk.name_en}
                                </option>
                              ))}
                            </select>
                            <select
                              value={biblePicker.chapter}
                              onChange={(e) =>
                                setBiblePicker((b) => ({
                                  ...b,
                                  chapter: Math.max(1, Number(e.target.value) || 1),
                                  verseStart: 1,
                                  verseEnd: 1,
                                }))
                              }
                              aria-label={isAr ? 'اختر الإصحاح' : 'Select Chapter'}
                              className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-mono-tabular text-[var(--text-primary)]"
                            >
                              {Array.from(
                                {
                                  length: Math.max(
                                    1,
                                    booksList.find((bk) => bk.code === biblePicker.bookCode)?.chapter_count || 1
                                  ),
                                },
                                (_, i) => i + 1
                              ).map((ch) => (
                                <option key={ch} value={ch}>
                                  {isAr ? `إصحاح ${ch}` : `Ch ${ch}`}
                                </option>
                              ))}
                            </select>
                            <select
                              value={biblePicker.verseStart}
                              onChange={(e) => {
                                const vs = Math.max(1, Number(e.target.value) || 1);
                                setBiblePicker((b) => ({
                                  ...b,
                                  verseStart: vs,
                                  verseEnd: Math.max(vs, b.verseEnd),
                                }));
                              }}
                              aria-label={isAr ? 'من آية' : 'From Verse'}
                              className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-mono-tabular text-[var(--text-primary)]"
                            >
                              {Array.from({ length: Math.max(1, biblePickerVerseCount) }, (_, i) => i + 1).map((v) => (
                                <option key={v} value={v}>
                                  {isAr ? `آية ${v}` : `v.${v}`}
                                </option>
                              ))}
                            </select>
                            <span className="text-xs text-[var(--text-muted)]">-</span>
                            <select
                              value={biblePicker.verseEnd}
                              onChange={(e) =>
                                setBiblePicker((b) => ({
                                  ...b,
                                  verseEnd: Math.max(b.verseStart, Number(e.target.value) || b.verseStart),
                                }))
                              }
                              aria-label={isAr ? 'إلى آية' : 'To Verse'}
                              className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-mono-tabular text-[var(--text-primary)]"
                            >
                              {Array.from(
                                { length: Math.max(1, biblePickerVerseCount - biblePicker.verseStart + 1) },
                                (_, i) => biblePicker.verseStart + i
                              ).map((v) => (
                                <option key={v} value={v}>
                                  {isAr ? `آية ${v}` : `v.${v}`}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => {
                                const bk = booksList.find((b) => b.code === biblePicker.bookCode);
                                const label = `${isAr ? bk?.name_ar || biblePicker.bookCode : bk?.name_en || biblePicker.bookCode} ${biblePicker.chapter}:${biblePicker.verseStart}-${biblePicker.verseEnd}`;
                                attachCueToSection(
                                  sec.id,
                                  {
                                    itemType: 'bible',
                                    title: label,
                                    subtitle: biblePicker.translation,
                                    bibleRef: { ...biblePicker, groupSize: 1 },
                                  },
                                  label
                                );
                              }}
                              className="studio-btn-primary px-2.5 py-1 rounded font-semibold text-xs cursor-pointer"
                            >
                              {isAr ? 'ربط' : 'Attach'}
                            </button>
                          </div>
                        </div>

                        {/* Saved Worship Sets Quick Import */}
                        {worshipSetsList.length > 0 && (
                          <div className="p-2.5 rounded-lg studio-well space-y-2">
                            <div className="text-[11px] font-semibold text-[var(--accent-ink)] flex items-center gap-1.5">
                              <ListMusic className="w-3.5 h-3.5" />
                              <span>{isAr ? 'استيراد قائمة تسبيح محفوظة (بالترتيب)' : 'Attach Saved Worship Set (Ordered)'}</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {worshipSetsList.map((ws) => (
                                <button
                                  key={ws.id}
                                  type="button"
                                  data-testid={`planner-attach-worship-set-${ws.id}`}
                                  onClick={() => attachWorshipSetToSection(sec.id, ws)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] text-[11px] text-[var(--text-primary)] cursor-pointer flex items-center gap-1.5"
                                >
                                  <span className="font-semibold">{ws.name}</span>
                                  <span className="text-[var(--text-muted)] font-mono-tabular">
                                    ({ws.items.filter((i) => i.is_available !== false).length})
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Hymns + Media + Announcements Quick Picks */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
                          <div className="p-2 rounded-lg studio-well space-y-1 max-h-36 overflow-y-auto">
                            <div className="text-[11px] font-semibold text-[var(--accent-ink)] flex items-center gap-1">
                              <Music className="w-3 h-3" />
                              <span>{isAr ? 'الترانيم' : 'Hymns'}</span>
                            </div>
                            {filteredHymns.map((h) => (
                              <button
                                key={h.id}
                                type="button"
                                onClick={() =>
                                  attachCueToSection(
                                    sec.id,
                                    { itemType: 'hymn', title: h.title, subtitle: h.category, hymnId: h.id },
                                    h.title
                                  )
                                }
                                className="w-full text-start px-2 py-1 rounded hover:bg-[var(--bg-surface-hover)] text-[11px] text-[var(--text-primary)] truncate cursor-pointer"
                              >
                                {h.title}
                              </button>
                            ))}
                          </div>

                          <div className="p-2 rounded-lg studio-well space-y-1 max-h-36 overflow-y-auto">
                            <div className="text-[11px] font-semibold text-[var(--accent-ink)] flex items-center gap-1">
                              <FolderOpen className="w-3 h-3" />
                              <span>{isAr ? 'الوسائط / PDF / PPTX' : 'Media / PDF / PPTX'}</span>
                            </div>
                            {filteredMedia.map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() =>
                                  attachCueToSection(
                                    sec.id,
                                    {
                                      itemType:
                                        m.media_type === 'presentation' ? 'pptx' : (m.media_type as ServicePlaylistItem['itemType']),
                                      title: m.title,
                                      subtitle: m.media_type,
                                      mediaId: m.id,
                                    },
                                    m.title
                                  )
                                }
                                className="w-full text-start px-2 py-1 rounded hover:bg-[var(--bg-surface-hover)] text-[11px] text-[var(--text-primary)] truncate cursor-pointer"
                              >
                                [{m.media_type}] {m.title}
                              </button>
                            ))}
                          </div>

                          <div className="p-2 rounded-lg studio-well space-y-1 max-h-36 overflow-y-auto">
                            <div className="text-[11px] font-semibold text-[var(--accent-ink)] flex items-center gap-1">
                              <Megaphone className="w-3 h-3" />
                              <span>{isAr ? 'الإعلانات' : 'Announcements'}</span>
                            </div>
                            {announcementsList.map((a) => (
                              <button
                                key={a.id}
                                type="button"
                                onClick={() =>
                                  attachCueToSection(
                                    sec.id,
                                    {
                                      itemType: 'announcement',
                                      title: a.title,
                                      subtitle: a.event_date,
                                      announcementId: a.id,
                                      customSlide: {
                                        title: a.title,
                                        body: a.body,
                                        imageUrl: a.image_url,
                                        announcementLayout: a.layout_preset,
                                        announcementDate: a.event_date,
                                      },
                                    },
                                    a.title
                                  )
                                }
                                className="w-full text-start px-2 py-1 rounded hover:bg-[var(--bg-surface-hover)] text-[11px] text-[var(--text-primary)] truncate cursor-pointer"
                              >
                                {a.title}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

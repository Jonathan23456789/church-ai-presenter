import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarCheck,
  CheckCircle2,
  ExternalLink,
  ListMusic,
  ListPlus,
  Music2,
  Play,
  Plus,
  Radio,
  Save,
  Trash2,
} from 'lucide-react';
import { openStageWindow } from '../../hooks/usePresentationSync';
import type { Hymn, PresentationState, ServicePlanV2, UILanguage, WorshipSet } from '../../shared/types';
import { useToast } from '../ui/ToastProvider';

interface WorshipSetBuilderPanelProps {
  lang: UILanguage;
  allHymns: Hymn[];
  state: PresentationState;
  onRefreshPresentation?: () => void;
}

interface DraftSetItem {
  hymnId: number;
  title: string;
  targetBpm: number;
  notes: string;
  hasChordSheet?: boolean;
  isAvailable?: boolean;
}

export const WorshipSetBuilderPanel: React.FC<WorshipSetBuilderPanelProps> = ({
  lang,
  allHymns,
  state,
  onRefreshPresentation,
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();

  const [sets, setSets] = useState<WorshipSet[]>([]);
  const [servicePlans, setServicePlans] = useState<ServicePlanV2[]>([]);
  const [selectedSetId, setSelectedSetId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  // Create new set
  const [newSetName, setNewSetName] = useState('');
  const [newSetNotes, setNewSetNotes] = useState('');

  // Editable draft for selected set
  const [draftName, setDraftName] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [draftServicePlanId, setDraftServicePlanId] = useState<string>('');
  const [draftItems, setDraftItems] = useState<DraftSetItem[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingToPlan, setSyncingToPlan] = useState(false);

  // Add item form
  const [addHymnId, setAddHymnId] = useState<string>('');
  const [addTargetBpm, setAddTargetBpm] = useState<string>('');
  const [addNotes, setAddNotes] = useState<string>('');

  // Explicit confirmation before queueing worship set into active Service Playlist
  const [confirmQueueOpen, setConfirmQueueOpen] = useState(false);
  const [queuing, setQueuing] = useState(false);

  const hymnMap = useMemo(() => {
    const m = new Map<number, Hymn>();
    allHymns.forEach((h) => m.set(h.id, h));
    return m;
  }, [allHymns]);

  useEffect(() => {
    if (allHymns.length > 0 && !addHymnId) {
      setAddHymnId(String(allHymns[0].id));
    }
  }, [allHymns, addHymnId]);

  const loadSets = async (preserveId?: number | null) => {
    setLoading(true);
    try {
      const res = await fetch('/api/worship-sets');
      if (res.ok) {
        const list = (await res.json()) as WorshipSet[];
        setSets(list);
        const target = preserveId ?? selectedSetId;
        if (target && list.some((s) => s.id === target)) {
          setSelectedSetId(target);
        } else if (list.length > 0) {
          setSelectedSetId(list[0].id);
        } else {
          setSelectedSetId(null);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSets();
    fetch('/api/service-plans')
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        if (Array.isArray(list)) setServicePlans(list);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedSet = useMemo(
    () => sets.find((s) => s.id === selectedSetId) || null,
    [sets, selectedSetId]
  );

  useEffect(() => {
    if (!selectedSet) {
      setDraftName('');
      setDraftNotes('');
      setDraftServicePlanId('');
      setDraftItems([]);
      setDirty(false);
      return;
    }
    setDraftName(selectedSet.name);
    setDraftNotes(selectedSet.notes || '');
    setDraftServicePlanId(selectedSet.service_plan_id ? String(selectedSet.service_plan_id) : '');
    setDraftItems(
      selectedSet.items.map((it) => ({
        hymnId: it.hymn_id,
        title: it.hymn_title,
        targetBpm: it.target_bpm || it.chord_bpm || 0,
        notes: it.notes || '',
        hasChordSheet: it.has_chord_sheet,
        isAvailable: it.is_available !== false,
      }))
    );
    setDirty(false);
    setConfirmQueueOpen(false);
  }, [selectedSet]);

  const handleCreateSet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSetName.trim()) return;
    const res = await fetch('/api/worship-sets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newSetName.trim(),
        notes: newSetNotes.trim(),
        items: [],
      }),
    });
    if (res.ok) {
      const created = (await res.json()) as WorshipSet;
      setNewSetName('');
      setNewSetNotes('');
      await loadSets(created.id);
      pushToast(isAr ? 'تم إنشاء قائمة الترنيم.' : 'Worship set created.', 'success');
    }
  };

  const handleAddItem = () => {
    const hymn = hymnMap.get(Number(addHymnId));
    if (!hymn) return;
    const bpmVal = addTargetBpm.trim() ? Math.max(0, Math.min(300, Number(addTargetBpm))) : 0;
    setDraftItems((prev) => [
      ...prev,
      {
        hymnId: hymn.id,
        title: hymn.title,
        targetBpm: Number.isFinite(bpmVal) ? bpmVal : 0,
        notes: addNotes.trim(),
      },
    ]);
    setAddTargetBpm('');
    setAddNotes('');
    setDirty(true);
  };

  const handleMoveItem = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= draftItems.length) return;
    const next = [...draftItems];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setDraftItems(next);
    setDirty(true);
  };

  const handleRemoveItem = (idx: number) => {
    setDraftItems((prev) => prev.filter((_, i) => i !== idx));
    setDirty(true);
  };

  const persistCurrentSet = async (): Promise<WorshipSet | null> => {
    if (!selectedSet) return null;
    setSaving(true);
    try {
      const res = await fetch(`/api/worship-sets/${selectedSet.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: draftName.trim() || selectedSet.name,
          notes: draftNotes.trim(),
          servicePlanId: draftServicePlanId ? Number(draftServicePlanId) : null,
          items: draftItems.map((it) => ({
            hymnId: it.hymnId,
            targetBpm: it.targetBpm,
            notes: it.notes,
          })),
        }),
      });
      if (!res.ok) return null;
      const saved = (await res.json()) as WorshipSet;
      setDirty(false);
      await loadSets(saved.id);
      return saved;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSet = async (e: React.FormEvent) => {
    e.preventDefault();
    const saved = await persistCurrentSet();
    if (saved) {
      pushToast(isAr ? 'تم حفظ قائمة الترنيم.' : 'Worship set saved.', 'success');
    }
  };

  const handleDeleteSet = async (id: number) => {
    const res = await fetch(`/api/worship-sets/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await loadSets(null);
      onRefreshPresentation?.();
      pushToast(isAr ? 'تم حذف قائمة الترنيم.' : 'Worship set deleted.', 'info');
    }
  };

  const handleActivateForMusicianStage = async (startIndex = 0, presentLive = true) => {
    if (!selectedSet) return;
    if (dirty) {
      await persistCurrentSet();
    }
    const res = await fetch(`/api/worship-sets/${selectedSet.id}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startIndex, presentHymnLive: presentLive }),
    });
    if (res.ok) {
      onRefreshPresentation?.();
      pushToast(
        isAr
          ? `تم تفعيل "${selectedSet.name}" على شاشة الموسيقيين.`
          : `Activated "${selectedSet.name}" on Musician Stage.`,
        'success'
      );
    }
  };

  const handleConfirmedQueueToService = async (replaceIfQueued = false) => {
    if (!selectedSet || queuing) return;
    if (dirty) {
      await persistCurrentSet();
    }
    setQueuing(true);
    try {
      const res = await fetch(`/api/worship-sets/${selectedSet.id}/queue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true, replaceIfQueued }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast(data.error || 'Failed to queue worship set', 'error');
        return;
      }
      setConfirmQueueOpen(false);
      onRefreshPresentation?.();
      if (data.duplicatePrevented) {
        pushToast(
          isAr
            ? 'قائمة الترانيم هذه مضافة بالفعل في قائمة الخدمة دون تكرار.'
            : 'Worship set is already queued in Service Playlist (duplicate prevented).',
          'info'
        );
      } else {
        pushToast(
          isAr
            ? `تمت إضافة ${data.addedCount} ترنيمة إلى قائمة الاجتماع المباشرة.`
            : `Queued ${data.addedCount} hymns into Service Playlist.`,
          'success'
        );
      }
    } finally {
      setQueuing(false);
    }
  };

  const handleSyncToServicePlan = async () => {
    if (!selectedSet || !draftServicePlanId || syncingToPlan) return;
    if (dirty) {
      await persistCurrentSet();
    }
    setSyncingToPlan(true);
    try {
      const res = await fetch(`/api/worship-sets/${selectedSet.id}/attach-to-plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ servicePlanId: Number(draftServicePlanId), mode: 'replace_worship' }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast(data.error || 'Failed to attach worship set to plan', 'error');
        return;
      }
      await loadSets(selectedSet.id);
      pushToast(
        isAr
          ? `تم ربط ومزامنة ${data.addedSections} ترنيمة مع خطة "${data.plan?.name || ''}".`
          : `Synced ${data.addedSections} hymns into plan "${data.plan?.name || ''}".`,
        'success'
      );
    } finally {
      setSyncingToPlan(false);
    }
  };

  const activeSetId = state.musicianStage?.activeWorshipSetId ?? null;
  const activeItemIdx = state.musicianStage?.currentItemIndex ?? 0;

  const inputClass =
    'w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]';

  return (
    <div data-testid="worship-set-builder-panel" className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Saved Sets */}
      <aside className="lg:col-span-5 studio-surface rounded-2xl p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ListMusic className="w-4 h-4 text-[var(--accent-ink)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isAr ? 'بناء قوائم التسبيح' : 'Worship Set Builder'}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => openStageWindow({ mode: 'musician' })}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold studio-btn-secondary rounded-lg cursor-pointer"
          >
            <ExternalLink className="w-3 h-3" />
            <span>{isAr ? 'شاشة الموسيقيين' : 'Musician Stage'}</span>
          </button>
        </div>

        <form onSubmit={handleCreateSet} className="p-3 studio-well rounded-xl space-y-2">
          <input
            type="text"
            required
            value={newSetName}
            onChange={(e) => setNewSetName(e.target.value)}
            placeholder={isAr ? 'اسم فقرة التسبيح (مثل: تسبيح صباح الأحد)...' : 'New worship set title...'}
            data-testid="new-worship-set-name"
            className={inputClass}
          />
          <div className="flex gap-2">
            <input
              type="text"
              value={newSetNotes}
              onChange={(e) => setNewSetNotes(e.target.value)}
              placeholder={isAr ? 'ملاحظات عامة للفريق' : 'Set notes (optional)'}
              className={inputClass}
            />
            <button
              type="submit"
              disabled={!newSetName.trim()}
              data-testid="create-worship-set-btn"
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold studio-btn-primary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isAr ? 'إنشاء' : 'Create'}</span>
            </button>
          </div>
        </form>

        {loading ? (
          <div className="text-xs text-[var(--text-muted)] py-6 text-center">
            {isAr ? 'جاري التحميل...' : 'Loading worship sets...'}
          </div>
        ) : sets.length === 0 ? (
          <div className="text-xs text-[var(--text-secondary)] py-6 text-center">
            {isAr
              ? 'لا توجد قوائم تسبيح محفوظة بعد. أنشئ قائمة مرتبة لاستخدامها في الخدمات وشاشة الموسيقيين.'
              : 'No saved worship sets yet. Create an ordered set for services and Musician Stage.'}
          </div>
        ) : (
          <div className="space-y-2 max-h-[380px] overflow-y-auto">
            {sets.map((ws) => {
              const isSelected = ws.id === selectedSet?.id;
              const isLiveSet = activeSetId === ws.id;
              return (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => setSelectedSetId(ws.id)}
                  data-testid={`worship-set-card-${ws.id}`}
                  className={`w-full text-start p-3 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]/50'
                      : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">{ws.name}</span>
                    {isLiveSet && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--semantic-success)]/15 text-[var(--semantic-success)] text-[10px] font-bold">
                        <Radio className="w-3 h-3" />
                        <span>{isAr ? 'نشط' : 'ON STAGE'}</span>
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    {ws.items.length} {isAr ? 'ترنيمة' : 'hymns'}
                    {ws.notes ? ` · ${ws.notes}` : ''}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </aside>

      {/* Right: Set Editor & Actions */}
      <section className="lg:col-span-7 studio-surface rounded-2xl p-5 space-y-4">
        {!selectedSet ? (
          <div className="text-sm text-[var(--text-secondary)] py-12 text-center">
            {isAr ? 'اختر قائمة تسبيح لإضافة الترانيم وترتيبها.' : 'Select a worship set to add and order hymns.'}
          </div>
        ) : (
          <form onSubmit={handleSaveSet} className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
              <div className="flex-1 min-w-[200px] space-y-2">
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => {
                    setDraftName(e.target.value);
                    setDirty(true);
                  }}
                  className={`${inputClass} font-bold text-sm`}
                />
                <input
                  type="text"
                  value={draftNotes}
                  onChange={(e) => {
                    setDraftNotes(e.target.value);
                    setDirty(true);
                  }}
                  placeholder={isAr ? 'ملاحظات للموسيقيين...' : 'Musician cues / flow notes...'}
                  className={inputClass}
                />
                {servicePlans.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={isAr ? 'ربط بخطة الخدمة' : 'Link to Service Plan'}
                      value={draftServicePlanId}
                      onChange={(e) => {
                        setDraftServicePlanId(e.target.value);
                        setDirty(true);
                      }}
                      data-testid="worship-set-service-plan-select"
                      className="flex-1 min-w-[180px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-1.5 text-xs text-[var(--text-primary)]"
                    >
                      <option value="">
                        {isAr ? '— غير مربوطة بخطة خدمة —' : '— Not linked to a Service Plan —'}
                      </option>
                      {servicePlans.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.name} {pl.scheduled_date ? `(${pl.scheduled_date})` : ''}
                        </option>
                      ))}
                    </select>
                    {draftServicePlanId && draftItems.length > 0 && (
                      <button
                        type="button"
                        disabled={syncingToPlan}
                        onClick={handleSyncToServicePlan}
                        data-testid="worship-set-sync-plan-btn"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold studio-btn-secondary rounded-xl whitespace-nowrap cursor-pointer disabled:opacity-45"
                      >
                        <CalendarCheck className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                        <span>{syncingToPlan ? '...' : isAr ? 'مزامنة مع الخطة' : 'Sync to Plan'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="submit"
                  disabled={saving || !dirty}
                  data-testid="save-worship-set-btn"
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold studio-btn-secondary rounded-xl disabled:opacity-45 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? '...' : isAr ? 'حفظ' : 'Save'}</span>
                </button>
                <button
                  type="button"
                  disabled={draftItems.length === 0}
                  onClick={() => handleActivateForMusicianStage(0, true)}
                  data-testid="activate-worship-set-btn"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold studio-btn-primary rounded-xl disabled:opacity-45 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تشغيل على المنصة' : 'Activate Stage'}</span>
                </button>
                <button
                  type="button"
                  disabled={draftItems.length === 0}
                  onClick={() => setConfirmQueueOpen((prev) => !prev)}
                  data-testid="queue-worship-set-btn"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium studio-btn-secondary rounded-xl disabled:opacity-45 cursor-pointer"
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إدراج في الخدمة' : 'Queue to Service'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSet(selectedSet.id)}
                  aria-label="Delete worship set"
                  className="p-2 studio-btn-secondary hover:text-[var(--semantic-danger)] rounded-xl cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Explicit Operator Confirmation Box before queuing into live Service Playlist */}
            {confirmQueueOpen && (
              <div
                data-testid="confirm-queue-worship-set-box"
                className="p-3.5 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-primary)]/40 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="text-xs text-[var(--text-primary)]">
                  {isAr
                    ? `تأكيد إضافة جميع الترانيم (${draftItems.length}) إلى قائمة سير الخدمة المباشرة؟`
                    : `Confirm queuing all ${draftItems.length} hymns into the active Service Playlist?`}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmQueueOpen(false)}
                    className="px-3 py-1.5 text-xs studio-btn-secondary rounded-lg cursor-pointer"
                  >
                    {isAr ? 'إلغاء' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    disabled={queuing}
                    onClick={() => handleConfirmedQueueToService(true)}
                    className="px-3 py-1.5 text-xs font-medium studio-btn-secondary rounded-lg cursor-pointer disabled:opacity-45"
                  >
                    {isAr ? 'تحديث إن وُجدت' : 'Replace if Queued'}
                  </button>
                  <button
                    type="button"
                    disabled={queuing}
                    onClick={() => handleConfirmedQueueToService(false)}
                    data-testid="confirm-queue-worship-set-submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold studio-btn-primary rounded-lg cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{queuing ? '...' : isAr ? 'تأكيد الإضافة' : 'Confirm Queue'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Add Hymn to Set */}
            <div className="p-3 studio-well rounded-xl grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
              <div className="md:col-span-5">
                <select
                  value={addHymnId}
                  onChange={(e) => setAddHymnId(e.target.value)}
                  data-testid="worship-set-add-hymn-select"
                  className={inputClass}
                >
                  {allHymns.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={addTargetBpm}
                  onChange={(e) => setAddTargetBpm(e.target.value)}
                  placeholder="BPM"
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-3">
                <input
                  type="text"
                  value={addNotes}
                  onChange={(e) => setAddNotes(e.target.value)}
                  placeholder={isAr ? 'ملاحظة للموسيقيين' : 'Notes (opt.)'}
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="button"
                  disabled={!addHymnId}
                  onClick={handleAddItem}
                  data-testid="worship-set-add-item-btn"
                  className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold studio-btn-primary rounded-xl cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إضافة' : 'Add'}</span>
                </button>
              </div>
            </div>

            {/* Ordered Items */}
            {draftItems.length === 0 ? (
              <div className="text-xs text-[var(--text-muted)] py-8 text-center">
                {isAr ? 'أضف ترانيم لبناء تسلسل فقرة التسبيح.' : 'Add hymns above to build your worship set.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pe-1">
                {draftItems.map((it, idx) => {
                  const isCurrentOnStage = activeSetId === selectedSet.id && activeItemIdx === idx;
                  const isNextOnStage = activeSetId === selectedSet.id && activeItemIdx + 1 === idx;
                  return (
                    <div
                      key={`${it.hymnId}-${idx}`}
                      className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                        isCurrentOnStage
                          ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                          : isNextOnStage
                          ? 'bg-[var(--bg-surface)] border-[var(--semantic-warning)]/60'
                          : 'studio-well'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="text-xs font-mono-tabular font-bold text-[var(--accent-ink)]">
                          #{idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                              {it.title}
                            </span>
                            {isCurrentOnStage && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--semantic-success)]/20 text-[var(--semantic-success)]">
                                {isAr ? 'الحالية' : 'CURRENT'}
                              </span>
                            )}
                            {isNextOnStage && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--semantic-warning)]/20 text-[var(--semantic-warning)]">
                                {isAr ? 'التالية' : 'NEXT'}
                              </span>
                            )}
                            {it.hasChordSheet && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--accent-ink)]">
                                <Music2 className="w-2.5 h-2.5" />
                                <span>Chords</span>
                              </span>
                            )}
                            {it.isAvailable === false && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--semantic-danger)]/15 text-[var(--semantic-danger)]">
                                <AlertTriangle className="w-2.5 h-2.5" />
                                <span>{isAr ? 'غير متوفرة' : 'Unavailable'}</span>
                              </span>
                            )}
                          </div>
                          {it.notes && (
                            <div className="text-[11px] text-[var(--text-muted)] truncate">{it.notes}</div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="number"
                          min={0}
                          max={300}
                          value={it.targetBpm || ''}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(300, Number(e.target.value || 0)));
                            setDraftItems((prev) =>
                              prev.map((row, rIdx) => (rIdx === idx ? { ...row, targetBpm: val } : row))
                            );
                            setDirty(true);
                          }}
                          placeholder="BPM"
                          aria-label={`Target BPM for ${it.title}`}
                          className="w-16 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2 py-1 text-[11px] font-mono-tabular text-[var(--text-primary)]"
                        />
                        <button
                          type="button"
                          onClick={() => handleActivateForMusicianStage(idx, true)}
                          title={isAr ? 'بدء من هذه الترنيمة' : 'Start stage here'}
                          className="p-1.5 studio-btn-secondary rounded-lg cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveItem(idx, -1)}
                          aria-label="Move item up"
                          className="p-1.5 studio-btn-secondary rounded-lg disabled:opacity-35 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draftItems.length - 1}
                          onClick={() => handleMoveItem(idx, 1)}
                          aria-label="Move item down"
                          className="p-1.5 studio-btn-secondary rounded-lg disabled:opacity-35 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(idx)}
                          aria-label="Remove item"
                          className="p-1.5 studio-btn-secondary hover:text-[var(--semantic-danger)] rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </form>
        )}
      </section>
    </div>
  );
};

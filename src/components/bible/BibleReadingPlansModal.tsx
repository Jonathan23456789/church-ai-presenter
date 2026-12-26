import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Circle,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useBibleBooks } from '../../hooks/useBibleBooks';
import type { BibleReadingCadence, BibleReadingPlan, UILanguage } from '../../shared/types';

interface BibleReadingPlansViewProps {
  lang: UILanguage;
  onOpenPassageInReader: (bookCode: string, chapter: number, verseStart?: number) => void;
  defaultBookCode?: string;
  defaultChapter?: number;
}

type PlanBuilderMode = 'chapters' | 'verseRange' | 'fullBook' | 'custom';

interface DraftEntry {
  id: string;
  book_code: string;
  chapter_start: number;
  chapter_end: number;
  verse_start: number;
  verse_end: number;
  title_en: string;
  title_ar: string;
}

export const BibleReadingPlansView: React.FC<BibleReadingPlansViewProps> = ({
  lang,
  onOpenPassageInReader,
  defaultBookCode = 'JHN',
  defaultChapter = 1,
}) => {
  const isAr = lang === 'ar';
  const books = useBibleBooks();
  const [plans, setPlans] = useState<BibleReadingPlan[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<BibleReadingPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  // Add / Edit Plan panel state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [objectives, setObjectives] = useState('');
  const [cadence, setCadence] = useState<BibleReadingCadence>('daily');
  const [builderMode, setBuilderMode] = useState<PlanBuilderMode>('chapters');

  const [pickBook, setPickBook] = useState(defaultBookCode);
  const [pickChapterStart, setPickChapterStart] = useState(defaultChapter);
  const [pickChapterEnd, setPickChapterEnd] = useState(Math.max(defaultChapter, 3));
  const [pickVerseStart, setPickVerseStart] = useState(1);
  const [pickVerseEnd, setPickVerseEnd] = useState(10);
  const [customEntries, setCustomEntries] = useState<DraftEntry[]>([]);

  const flash = (text: string, isError = false) => {
    setNotice({ text, isError });
    window.setTimeout(() => setNotice(null), 4000);
  };

  const selectedBookMeta = books.find((b) => b.code === pickBook) || books[0];
  const maxChapters = selectedBookMeta?.chapter_count || 50;

  const loadPlans = useCallback(async (preferPlanId?: number) => {
    setLoading(true);
    try {
      const res = await fetch('/api/bible/reading-plans');
      if (res.ok) {
        const list = (await res.json()) as BibleReadingPlan[];
        const rows = Array.isArray(list) ? list : [];
        setPlans(rows);
        const targetId =
          preferPlanId && rows.some((p) => p.id === preferPlanId)
            ? preferPlanId
            : selectedPlan && rows.some((p) => p.id === selectedPlan.id)
            ? selectedPlan.id
            : rows[0]?.id;
        if (targetId) {
          const detailRes = await fetch(`/api/bible/reading-plans/${targetId}`);
          if (detailRes.ok) {
            setSelectedPlan((await detailRes.json()) as BibleReadingPlan);
          }
        } else {
          setSelectedPlan(null);
        }
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [selectedPlan]);

  useEffect(() => {
    void loadPlans();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectPlan = async (planId: number) => {
    const res = await fetch(`/api/bible/reading-plans/${planId}`);
    if (res.ok) {
      setSelectedPlan((await res.json()) as BibleReadingPlan);
    }
  };

  const handleToggleEntry = async (entryId: number, currentCompleted: boolean) => {
    const res = await fetch(`/api/bible/reading-plans/entries/${entryId}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ completed: !currentCompleted }),
    });
    if (res.ok) {
      const payload = (await res.json()) as { plan: BibleReadingPlan | null };
      if (payload.plan) {
        setSelectedPlan(payload.plan);
        setPlans((prev) =>
          prev.map((p) => (p.id === payload.plan!.id ? { ...p, ...payload.plan! } : p))
        );
      }
    }
  };

  const resetBuilder = () => {
    setEditingPlanId(null);
    setTitle('');
    setDescription('');
    setObjectives('');
    setCadence('daily');
    setBuilderMode('chapters');
    setPickBook(defaultBookCode);
    setPickChapterStart(1);
    setPickChapterEnd(Math.min(3, books.find((b) => b.code === defaultBookCode)?.chapter_count || 3));
    setPickVerseStart(1);
    setPickVerseEnd(10);
    setCustomEntries([]);
  };

  const openNewPlan = () => {
    resetBuilder();
    setBuilderOpen(true);
  };

  const openEditPlan = (plan: BibleReadingPlan) => {
    setEditingPlanId(plan.id);
    setTitle(isAr ? plan.title_ar : plan.title_en);
    setDescription(isAr ? plan.description_ar : plan.description_en);
    setObjectives(isAr ? plan.objectives_ar || '' : plan.objectives_en || '');
    setCadence(plan.cadence);
    setBuilderMode('custom');
    setCustomEntries(
      (plan.entries || []).map((e) => ({
        id: `ed-${e.id}`,
        book_code: e.book_code,
        chapter_start: e.chapter_start,
        chapter_end: e.chapter_end,
        verse_start: e.verse_start,
        verse_end: e.verse_end,
        title_en: e.title_en,
        title_ar: e.title_ar,
      }))
    );
    setBuilderOpen(true);
  };

  const addDraftCustomPassage = () => {
    const bk = books.find((b) => b.code === pickBook);
    const chS = Math.max(1, Math.min(maxChapters, pickChapterStart));
    const vS = Math.max(1, pickVerseStart);
    const vE = Math.max(vS, pickVerseEnd);
    const labelEn = `${bk?.name_en || pickBook} ${chS}:${vS}-${vE}`;
    const labelAr = `${bk?.name_ar || pickBook} ${chS}:${vS}-${vE}`;
    setCustomEntries((prev) => [
      ...prev,
      {
        id: `ce-${Date.now()}-${prev.length}`,
        book_code: pickBook,
        chapter_start: chS,
        chapter_end: chS,
        verse_start: vS,
        verse_end: vE,
        title_en: labelEn,
        title_ar: labelAr,
      },
    ]);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      flash(isAr ? 'يرجى إدخال عنوان الخطة.' : 'Please enter a plan title.', true);
      return;
    }

    const bk = books.find((b) => b.code === pickBook);
    const bkNameEn = bk?.name_en || pickBook;
    const bkNameAr = bk?.name_ar || pickBook;
    const bkMaxCh = bk?.chapter_count || 1;

    let entriesPayload: Array<{
      title_ar: string;
      title_en: string;
      book_code: string;
      chapter_start: number;
      verse_start: number;
      chapter_end: number;
      verse_end: number;
    }> = [];

    if (builderMode === 'fullBook') {
      for (let ch = 1; ch <= bkMaxCh; ch += 1) {
        entriesPayload.push({
          title_ar: `${bkNameAr} ${ch}`,
          title_en: `${bkNameEn} ${ch}`,
          book_code: pickBook,
          chapter_start: ch,
          verse_start: 1,
          chapter_end: ch,
          verse_end: 999,
        });
      }
    } else if (builderMode === 'chapters') {
      const start = Math.max(1, Math.min(bkMaxCh, pickChapterStart));
      const end = Math.max(start, Math.min(bkMaxCh, pickChapterEnd));
      for (let ch = start; ch <= end; ch += 1) {
        entriesPayload.push({
          title_ar: `${bkNameAr} ${ch}`,
          title_en: `${bkNameEn} ${ch}`,
          book_code: pickBook,
          chapter_start: ch,
          verse_start: 1,
          chapter_end: ch,
          verse_end: 999,
        });
      }
    } else if (builderMode === 'verseRange') {
      const ch = Math.max(1, Math.min(bkMaxCh, pickChapterStart));
      const vs = Math.max(1, pickVerseStart);
      const ve = Math.max(vs, pickVerseEnd);
      entriesPayload.push({
        title_ar: `${bkNameAr} ${ch}:${vs}${ve > vs ? `-${ve}` : ''}`,
        title_en: `${bkNameEn} ${ch}:${vs}${ve > vs ? `-${ve}` : ''}`,
        book_code: pickBook,
        chapter_start: ch,
        verse_start: vs,
        chapter_end: ch,
        verse_end: ve,
      });
    } else {
      entriesPayload = customEntries.map((ce) => ({
        title_ar: ce.title_ar,
        title_en: ce.title_en,
        book_code: ce.book_code,
        chapter_start: ce.chapter_start,
        verse_start: ce.verse_start,
        chapter_end: ce.chapter_end,
        verse_end: ce.verse_end,
      }));
    }

    if (entriesPayload.length === 0) {
      flash(
        isAr ? 'أضف قراءة واحدة على الأقل إلى الخطة.' : 'Add at least one passage reading to the plan.',
        true
      );
      return;
    }

    setSaving(true);
    try {
      const url = editingPlanId
        ? `/api/bible/reading-plans/${editingPlanId}`
        : '/api/bible/reading-plans';
      const res = await fetch(url, {
        method: editingPlanId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title_ar: title.trim(),
          title_en: title.trim(),
          description_ar: description.trim(),
          description_en: description.trim(),
          objectives_ar: objectives.trim(),
          objectives_en: objectives.trim(),
          cadence,
          entries: entriesPayload,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save plan');
      }
      const saved = (await res.json()) as BibleReadingPlan;
      setBuilderOpen(false);
      resetBuilder();
      await loadPlans(saved.id);
      flash(
        editingPlanId
          ? isAr ? 'تم تحديث خطة القراءة.' : 'Reading plan updated.'
          : isAr ? 'تم إنشاء خطة القراءة الجديدة.' : 'Reading plan created.'
      );
    } catch (err) {
      flash((err as Error).message || 'Save failed', true);
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePlan = async (planId: number) => {
    try {
      const res = await fetch(`/api/bible/reading-plans/${planId}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Delete failed');
      }
      setConfirmDeleteId(null);
      await loadPlans();
      flash(isAr ? 'تم حذف الخطة المخصصة.' : 'Custom reading plan deleted.');
    } catch (err) {
      flash((err as Error).message || 'Delete failed', true);
    }
  };

  const cadenceLabel = (c: BibleReadingPlan['cadence']) => {
    if (c === 'daily') return isAr ? 'يومي' : 'Daily';
    if (c === 'weekly') return isAr ? 'أسبوعي' : 'Weekly';
    return isAr ? 'شهري' : 'Monthly';
  };

  return (
    <div className="space-y-4" data-testid="bible-reading-plans-view">
      {notice && (
        <div
          data-testid="plan-notice"
          className={`px-4 py-2.5 rounded-xl text-xs font-medium border ${
            notice.isError
              ? 'bg-[var(--semantic-danger)]/10 border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)]'
              : 'bg-[var(--accent-tint)] border-[var(--accent-primary)]/35 text-[var(--accent-ink)]'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Compact + Add Plan / Edit Plan Builder */}
      {builderOpen && (
        <form
          onSubmit={handleSavePlan}
          data-testid="plan-builder-form"
          className="studio-surface rounded-2xl p-5 border border-[var(--accent-primary)]/35 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {editingPlanId
                ? isAr ? 'تعديل خطة القراءة' : 'Edit Reading Plan'
                : isAr ? 'إضافة خطة قراءة جديدة' : 'Create Bible Reading Plan'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setBuilderOpen(false);
                resetBuilder();
              }}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label={isAr ? 'إغلاق' : 'Close'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <label className="md:col-span-2 space-y-1">
              <span className="font-semibold text-[var(--text-secondary)]">
                {isAr ? 'عنوان الخطة *' : 'Plan Title *'}
              </span>
              <input
                type="text"
                required
                data-testid="plan-title-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isAr ? 'مثال: دراسة إنجيل مرقس في أسبوع' : 'e.g., Gospel of Mark Overview'}
                className="w-full studio-input rounded-lg px-3 py-2"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[var(--text-secondary)]">
                {isAr ? 'الجدول الزمني' : 'Schedule / Cadence'}
              </span>
              <select
                data-testid="plan-cadence-select"
                value={cadence}
                onChange={(e) => setCadence(e.target.value as BibleReadingCadence)}
                className="w-full studio-input rounded-lg px-3 py-2"
              >
                <option value="daily">{isAr ? 'يومي' : 'Daily'}</option>
                <option value="weekly">{isAr ? 'أسبوعي' : 'Weekly'}</option>
                <option value="monthly">{isAr ? 'شهري' : 'Monthly'}</option>
              </select>
            </label>

            <label className="md:col-span-2 space-y-1">
              <span className="font-semibold text-[var(--text-secondary)]">
                {isAr ? 'وصف مختصر (اختياري)' : 'Description (optional)'}
              </span>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={isAr ? 'ملخص هدف خطة القراءة...' : 'Short overview for personal or group study...'}
                className="w-full studio-input rounded-lg px-3 py-2"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold text-[var(--text-secondary)]">
                {isAr ? 'أهداف الدراسة (اختياري)' : 'Objectives (optional)'}
              </span>
              <input
                type="text"
                value={objectives}
                onChange={(e) => setObjectives(e.target.value)}
                placeholder={isAr ? 'مثال: التأمل والتطبيق' : 'e.g., Reflection & sermon prep'}
                className="w-full studio-input rounded-lg px-3 py-2"
              />
            </label>
          </div>

          {/* Passage Selection Mode */}
          <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)] text-xs">
            <div className="flex flex-wrap items-center gap-1 p-1 studio-well rounded-xl w-fit">
              {(
                [
                  ['chapters', isAr ? 'إصحاح أو أكثر' : 'Chapter(s)'],
                  ['verseRange', isAr ? 'نطاق آيات' : 'Verse Range'],
                  ['fullBook', isAr ? 'سفر كامل' : 'Complete Book'],
                  ['custom', isAr ? 'مجموعة مقاطع' : 'Custom Passages'],
                ] as Array<[PlanBuilderMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`plan-mode-${mode}`}
                  onClick={() => setBuilderMode(mode)}
                  className={`px-3 py-1.5 rounded-lg font-semibold whitespace-nowrap cursor-pointer ${
                    builderMode === mode
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-end gap-2.5">
              <label className="space-y-1 min-w-[160px] flex-1 max-w-[240px]">
                <span className="font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'السفر' : 'Book'}
                </span>
                <select
                  data-testid="plan-book-select"
                  value={pickBook}
                  onChange={(e) => {
                    const nextCode = e.target.value;
                    setPickBook(nextCode);
                    setPickChapterStart(1);
                    setPickChapterEnd(Math.min(3, books.find((b) => b.code === nextCode)?.chapter_count || 1));
                  }}
                  className="w-full studio-input rounded-lg px-2.5 py-2"
                >
                  {books.map((b) => (
                    <option key={b.code} value={b.code}>
                      {isAr ? `${b.name_ar} (${b.chapter_count})` : `${b.name_en} (${b.chapter_count})`}
                    </option>
                  ))}
                </select>
              </label>

              {builderMode !== 'fullBook' && (
                <label className="space-y-1 w-24">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    {builderMode === 'chapters' ? (isAr ? 'من إصحاح' : 'From Ch') : (isAr ? 'الإصحاح' : 'Chapter')}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={maxChapters}
                    data-testid="plan-ch-start"
                    value={pickChapterStart}
                    onChange={(e) => setPickChapterStart(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full studio-input rounded-lg px-2.5 py-2 font-mono-tabular"
                  />
                </label>
              )}

              {builderMode === 'chapters' && (
                <label className="space-y-1 w-24">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'إلى إصحاح' : 'To Ch'}
                  </span>
                  <input
                    type="number"
                    min={pickChapterStart}
                    max={maxChapters}
                    data-testid="plan-ch-end"
                    value={pickChapterEnd}
                    onChange={(e) => setPickChapterEnd(Math.max(pickChapterStart, Number(e.target.value) || pickChapterStart))}
                    className="w-full studio-input rounded-lg px-2.5 py-2 font-mono-tabular"
                  />
                </label>
              )}

              {(builderMode === 'verseRange' || builderMode === 'custom') && (
                <>
                  <label className="space-y-1 w-20">
                    <span className="font-semibold text-[var(--text-secondary)]">{isAr ? 'من آية' : 'From v'}</span>
                    <input
                      type="number"
                      min={1}
                      value={pickVerseStart}
                      onChange={(e) => setPickVerseStart(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full studio-input rounded-lg px-2.5 py-2 font-mono-tabular"
                    />
                  </label>
                  <label className="space-y-1 w-20">
                    <span className="font-semibold text-[var(--text-secondary)]">{isAr ? 'إلى آية' : 'To v'}</span>
                    <input
                      type="number"
                      min={pickVerseStart}
                      value={pickVerseEnd}
                      onChange={(e) => setPickVerseEnd(Math.max(pickVerseStart, Number(e.target.value) || pickVerseStart))}
                      className="w-full studio-input rounded-lg px-2.5 py-2 font-mono-tabular"
                    />
                  </label>
                </>
              )}

              {builderMode === 'custom' && (
                <button
                  type="button"
                  data-testid="plan-add-custom-passage-btn"
                  onClick={addDraftCustomPassage}
                  className="studio-btn-secondary inline-flex items-center gap-1 px-3 py-2 rounded-lg font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إضافة مقطع' : 'Add Passage'}</span>
                </button>
              )}

              {builderMode === 'fullBook' && (
                <div className="text-[11px] text-[var(--text-secondary)] pb-2 font-mono-tabular">
                  {isAr
                    ? `سيتم إنشاء ${maxChapters} قراءة (إصحاح ١ إلى ${maxChapters}).`
                    : `Generates ${maxChapters} readings (Chapters 1–${maxChapters}).`}
                </div>
              )}
            </div>

            {builderMode === 'custom' && customEntries.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {customEntries.map((ce) => (
                  <span
                    key={ce.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-primary)]"
                  >
                    <span>{isAr ? ce.title_ar : ce.title_en}</span>
                    <button
                      type="button"
                      onClick={() => setCustomEntries((prev) => prev.filter((x) => x.id !== ce.id))}
                      className="text-[var(--text-muted)] hover:text-[var(--semantic-danger)] cursor-pointer"
                      aria-label="Remove passage"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => {
                setBuilderOpen(false);
                resetBuilder();
              }}
              className="studio-btn-secondary px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              data-testid="plan-save-btn"
              disabled={saving}
              className="studio-btn-primary px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving
                ? isAr ? 'جاري الحفظ...' : 'Saving...'
                : editingPlanId
                ? isAr ? 'حفظ التعديلات' : 'Save Changes'
                : isAr ? 'إنشاء الخطة' : 'Create Plan'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Plans List */}
        <aside className="lg:col-span-4 studio-surface rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Calendar className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
              <h3 className="text-sm font-bold text-[var(--text-primary)] truncate">
                {isAr ? 'خطط القراءة' : 'Bible Plans'}
              </h3>
            </div>
            <button
              type="button"
              data-testid="plan-add-btn"
              onClick={openNewPlan}
              className="studio-btn-primary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isAr ? 'إضافة خطة' : 'Add Plan'}</span>
            </button>
          </div>

          {loading && plans.length === 0 ? (
            <div className="text-xs text-[var(--text-muted)] py-6 text-center">
              {isAr ? 'جاري التحميل...' : 'Loading plans...'}
            </div>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pe-1">
              {plans.map((plan) => {
                const active = selectedPlan?.id === plan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    data-testid={`plan-list-item-${plan.id}`}
                    onClick={() => void handleSelectPlan(plan.id)}
                    className={`w-full text-start p-3 rounded-xl border transition-colors space-y-1.5 cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]/45'
                        : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                        {isAr ? plan.title_ar : plan.title_en}
                      </span>
                      <span className="text-[11px] font-medium text-[var(--text-muted)] shrink-0">
                        {cadenceLabel(plan.cadence)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent-primary)] transition-all"
                        style={{ width: `${plan.percent_complete}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                      <span>
                        {plan.completed_days}/{plan.total_days} {isAr ? 'مكتمل' : 'done'}
                      </span>
                      <span>{plan.percent_complete}%</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Active Plan Entries */}
        <section className="lg:col-span-8 studio-surface rounded-2xl p-5 space-y-4">
          {!selectedPlan ? (
            <div className="text-sm text-[var(--text-secondary)] py-8 text-center">
              {isAr ? 'اختر خطة قراءة أو أنشئ خطة جديدة.' : 'Select a reading plan or click + Add Plan to create one.'}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    {isAr ? selectedPlan.title_ar : selectedPlan.title_en}
                  </h3>
                  {(selectedPlan.description_ar || selectedPlan.description_en) && (
                    <p className="text-xs text-[var(--text-secondary)]">
                      {isAr ? selectedPlan.description_ar : selectedPlan.description_en}
                    </p>
                  )}
                  {(selectedPlan.objectives_ar || selectedPlan.objectives_en) && (
                    <p className="text-xs text-[var(--accent-ink)]">
                      <strong>{isAr ? 'الهدف:' : 'Objective:'}</strong>{' '}
                      {isAr ? selectedPlan.objectives_ar : selectedPlan.objectives_en}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-bold text-[var(--accent-ink)] font-mono-tabular">
                    {selectedPlan.percent_complete}% ({selectedPlan.completed_days}/{selectedPlan.total_days})
                  </span>
                  {selectedPlan.is_custom && (
                    <>
                      <button
                        type="button"
                        data-testid="plan-edit-btn"
                        onClick={() => openEditPlan(selectedPlan)}
                        className="studio-btn-secondary p-1.5 rounded-lg cursor-pointer"
                        title={isAr ? 'تعديل الخطة' : 'Edit plan'}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteId === selectedPlan.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            data-testid="plan-delete-confirm-btn"
                            onClick={() => void handleDeletePlan(selectedPlan.id)}
                            className="px-2 py-1 rounded-lg bg-[var(--semantic-danger)] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            {isAr ? 'تأكيد الحذف' : 'Delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="studio-btn-secondary px-2 py-1 rounded-lg text-[11px] cursor-pointer"
                          >
                            {isAr ? 'إلغاء' : 'Cancel'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          data-testid="plan-delete-btn"
                          onClick={() => setConfirmDeleteId(selectedPlan.id)}
                          className="studio-btn-secondary p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--semantic-danger)] cursor-pointer"
                          title={isAr ? 'حذف الخطة' : 'Delete plan'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="space-y-2 max-h-[500px] overflow-y-auto pe-1">
                {(selectedPlan.entries || []).map((entry) => (
                  <div
                    key={entry.id}
                    className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 transition-colors ${
                      entry.completed
                        ? 'bg-[var(--semantic-success)]/10 border-[var(--semantic-success)]/30'
                        : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)]'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`plan-entry-toggle-${entry.id}`}
                      onClick={() => void handleToggleEntry(entry.id, entry.completed)}
                      className="flex items-center gap-2.5 text-start flex-1 min-w-[200px] cursor-pointer"
                    >
                      {entry.completed ? (
                        <CheckCircle2 className="w-5 h-5 text-[var(--semantic-success)] shrink-0" />
                      ) : (
                        <Circle className="w-5 h-5 text-[var(--text-muted)] shrink-0" />
                      )}
                      <div>
                        <div className="text-xs font-bold text-[var(--text-primary)]">
                          {isAr ? `اليوم ${entry.day_number}` : `Day ${entry.day_number}`} ·{' '}
                          {isAr ? entry.title_ar : entry.title_en}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                          {(isAr ? entry.book_name_ar : entry.book_name_en) || entry.book_code}{' '}
                          {entry.chapter_start}
                          {entry.verse_start > 1 || entry.verse_end < 999
                            ? `:${entry.verse_start}${entry.verse_end > entry.verse_start && entry.verse_end < 999 ? `-${entry.verse_end}` : ''}`
                            : ''}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      data-testid={`plan-entry-open-${entry.day_number}`}
                      onClick={() =>
                        onOpenPassageInReader(entry.book_code, entry.chapter_start, entry.verse_start)
                      }
                      className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>{isAr ? 'فتح في القارئ' : 'Read'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};

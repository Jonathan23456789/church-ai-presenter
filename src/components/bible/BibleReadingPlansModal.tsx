import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Calendar, CheckCircle2, Circle, Sparkles } from 'lucide-react';
import type { BibleReadingPlan, UILanguage } from '../../shared/types';

interface BibleReadingPlansViewProps {
  lang: UILanguage;
  onOpenPassageInReader: (bookCode: string, chapter: number, verseStart?: number) => void;
}

export const BibleReadingPlansView: React.FC<BibleReadingPlansViewProps> = ({
  lang,
  onOpenPassageInReader,
}) => {
  const isAr = lang === 'ar';
  const [plans, setPlans] = useState<BibleReadingPlan[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<BibleReadingPlan | null>(null);
  const [loading, setLoading] = useState(false);

  const loadPlans = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/bible/reading-plans');
      if (res.ok) {
        const list = (await res.json()) as BibleReadingPlan[];
        setPlans(Array.isArray(list) ? list : []);
        if (Array.isArray(list) && list.length > 0 && !selectedPlan) {
          const detailRes = await fetch(`/api/bible/reading-plans/${list[0].id}`);
          if (detailRes.ok) {
            setSelectedPlan((await detailRes.json()) as BibleReadingPlan);
          }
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
  }, [loadPlans]);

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

  const cadenceLabel = (cadence: BibleReadingPlan['cadence']) => {
    if (cadence === 'daily') return isAr ? 'يومي' : 'Daily';
    if (cadence === 'weekly') return isAr ? 'أسبوعي' : 'Weekly';
    return isAr ? 'شهري' : 'Monthly';
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5" data-testid="bible-reading-plans-view">
      {/* Plans List */}
      <aside className="lg:col-span-4 studio-surface rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-[var(--accent-ink)]" />
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            {isAr ? 'خطط القراءة الكتابية' : 'Bible Reading Plans'}
          </h3>
        </div>
        <p className="text-[11px] text-[var(--text-secondary)]">
          {isAr
            ? 'قراءة ومتابعة شخصية مستقلة عن شاشة العرض الرئيسية.'
            : 'Personal and group study tracker — completely separate from /present.'}
        </p>

        {loading && plans.length === 0 ? (
          <div className="text-xs text-[var(--text-muted)] py-6 text-center">
            {isAr ? 'جاري التحميل...' : 'Loading plans...'}
          </div>
        ) : (
          <div className="space-y-2">
            {plans.map((plan) => {
              const active = selectedPlan?.id === plan.id;
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => void handleSelectPlan(plan.id)}
                  className={`w-full text-start p-3 rounded-xl border transition-colors space-y-1.5 cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]/40'
                      : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      {isAr ? plan.title_ar : plan.title_en}
                    </span>
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--accent-ink)]">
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
            {isAr ? 'اختر خطة قراءة من القائمة.' : 'Select a reading plan to view daily readings.'}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  {isAr ? selectedPlan.title_ar : selectedPlan.title_en}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  {isAr ? selectedPlan.description_ar : selectedPlan.description_en}
                </p>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-[var(--accent-tint)] text-xs font-bold text-[var(--accent-ink)] font-mono-tabular">
                {selectedPlan.percent_complete}% ({selectedPlan.completed_days}/{selectedPlan.total_days})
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
                        {entry.verse_start > 1 ? `:${entry.verse_start}` : ''}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onOpenPassageInReader(entry.book_code, entry.chapter_start, entry.verse_start)
                    }
                    className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>{isAr ? 'فتح في القارئ' : 'Read Chapter'}</span>
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
};

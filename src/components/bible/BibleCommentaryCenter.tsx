// © 2026 Jonathan. All Rights Reserved.
// Commentary, Interpretation Methods & Theological Traditions Center:
// - Progressive-disclosure Ocean Luxury layout (zero-pill static metadata, no thick left bars, flat hierarchy)
// - Clearly separates Scripture vs commentary, direct quotes vs attributed summaries, and missing sources honestly
import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Compass,
  GitCompare,
  Landmark,
  ScrollText,
  Scale,
} from 'lucide-react';
import type {
  BibleCommentaryEntry,
  BibleResearchBundle,
  BibleResearchEntry,
  UILanguage,
} from '../../shared/types';

interface BibleCommentaryCenterProps {
  lang: UILanguage;
  bookCode: string;
  bookLabel: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  onNavigatePassage: (bookCode: string, chapter: number, verse?: number, pushHistory?: boolean) => void;
}

type ResearchTab = 'methods' | 'traditions' | 'patristic' | 'background' | 'differences';

export const BibleCommentaryCenter: React.FC<BibleCommentaryCenterProps> = ({
  lang,
  bookCode,
  bookLabel,
  chapter,
  verseStart,
  verseEnd,
  onNavigatePassage,
}) => {
  const isAr = lang === 'ar';
  const [tab, setTab] = useState<ResearchTab>('methods');
  const [bundle, setBundle] = useState<BibleResearchBundle | null>(null);
  const [classicCommentaries, setClassicCommentaries] = useState<BibleCommentaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedMethodSlug, setExpandedMethodSlug] = useState<string | null>(null);
  const [expandedTraditionSlug, setExpandedTraditionSlug] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({
      book: bookCode,
      chapter: String(chapter),
      verseStart: String(Math.max(1, verseStart || 1)),
      verseEnd: String(Math.max(verseStart || 1, verseEnd || verseStart || 1)),
    });
    Promise.all([
      fetch(`/api/bible/research/passage?${params.toString()}`).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/bible/commentaries?book=${encodeURIComponent(bookCode)}&chapter=${chapter}`).then((r) =>
        r.ok ? r.json() : []
      ),
    ])
      .then(([resBundle, commRows]) => {
        if (!active) return;
        setBundle(resBundle as BibleResearchBundle | null);
        setClassicCommentaries(Array.isArray(commRows) ? (commRows as BibleCommentaryEntry[]) : []);
      })
      .catch(() => {
        if (!active) return;
        setBundle(null);
        setClassicCommentaries([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bookCode, chapter, verseStart, verseEnd]);

  const entries = bundle?.entries || [];
  const patristicEntries = entries.filter((e) => e.is_patristic || e.category === 'patristic');
  const backgroundEntries = entries.filter((e) => e.category === 'historical' || e.category === 'linguistic');
  const differenceEntries = entries.filter((e) => e.category === 'difference');

  const passageRangeLabel =
    verseEnd > verseStart ? `${bookLabel} ${chapter}:${verseStart}-${verseEnd}` : `${bookLabel} ${chapter}:${verseStart}`;

  const renderKindText = (kind: BibleResearchEntry['entry_kind']) => {
    if (kind === 'direct_quote') return isAr ? 'اقتباس مباشر' : 'Direct Quote';
    if (kind === 'summary') return isAr ? 'ملخص منسوب' : 'Attributed Summary';
    return isAr ? 'بيانات منهجية' : 'Metadata Note';
  };

  const renderEntryItem = (entry: BibleResearchEntry) => (
    <article
      key={entry.id}
      data-testid={`research-entry-${entry.id}`}
      className="py-4 border-b border-[var(--border-hairline)] last:border-b-0 space-y-2"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold text-[var(--text-primary)]">
          {isAr ? entry.title_ar : entry.title_en}
        </h4>
        <span className="text-[11px] font-medium text-[var(--text-muted)]">
          {renderKindText(entry.entry_kind)}
          {entry.era ? ` · ${entry.era}` : ''}
        </span>
      </div>

      <p dir="auto" className="text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-line">
        {isAr ? entry.body_ar : entry.body_en}
      </p>

      {(entry.observations_ar || entry.observations_en) && (
        <p className="text-xs text-[var(--text-secondary)]">
          <strong className="text-[var(--text-primary)]">
            {isAr ? 'ملاحظات: ' : 'Observations: '}
          </strong>
          {isAr ? entry.observations_ar : entry.observations_en}
        </p>
      )}

      {(entry.limitations_ar || entry.limitations_en) && (
        <p className="text-xs text-[var(--text-secondary)]">
          <strong className="text-[var(--text-primary)]">
            {isAr ? 'حدود المنهج/النص: ' : 'Limitations: '}
          </strong>
          {isAr ? entry.limitations_ar : entry.limitations_en}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] pt-0.5">
        <span>
          {entry.author}
          {entry.work_title ? ` — ${entry.work_title}` : ''}
          {entry.source_name ? ` · ${entry.source_name}` : ''}
        </span>
        {entry.supporting_refs.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {entry.supporting_refs.map((ref, idx) => (
              <button
                key={`${entry.id}-ref-${idx}`}
                type="button"
                onClick={() => onNavigatePassage(ref.book_code, ref.chapter, ref.verse_start, true)}
                className="text-[var(--accent-ink)] font-semibold hover:underline cursor-pointer"
              >
                {isAr ? ref.label_ar || `${ref.book_code} ${ref.chapter}:${ref.verse_start}` : ref.label_en || `${ref.book_code} ${ref.chapter}:${ref.verse_start}`}
              </button>
            ))}
          </div>
        )}
      </div>
    </article>
  );

  const tabs: Array<{ id: ResearchTab; label: string; count?: number; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'methods', label: isAr ? 'مناهج التفسير' : 'Interpretation Methods', count: bundle?.methods.length || 9, icon: Compass },
    { id: 'traditions', label: isAr ? 'التقليد والطوائف' : 'Traditions', count: bundle?.traditions.length || 11, icon: Landmark },
    { id: 'patristic', label: isAr ? 'آباء الكنيسة' : 'Church Fathers', count: patristicEntries.length, icon: ScrollText },
    { id: 'background', label: isAr ? 'الخلفية والتفاسير' : 'Background & Classic', count: backgroundEntries.length + classicCommentaries.length, icon: BookOpen },
    { id: 'differences', label: isAr ? 'أوجه الاختلاف' : 'Key Differences', count: differenceEntries.length, icon: Scale },
  ];

  return (
    <div data-testid="bible-commentary-center" className="studio-surface rounded-2xl p-5 space-y-5">
      {/* Header & Honest Coverage Note */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
            <GitCompare className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>
              {isAr ? 'التفاسير ومناهج البحث اللاهوتي' : 'Commentaries & Interpretation Center'} — {passageRangeLabel}
            </span>
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'محتوى تفسيري منسوب ومفصول بوضوح عن النص الكتابي. جميع الاقتباسات والملخصات الآبائية موثقة بمصدرها.'
              : 'Attributed commentary & research clearly separated from verbatim Scripture. All quotes and summaries carry explicit source labels.'}
          </p>
        </div>

        {bundle && (
          <div
            data-testid="research-coverage-status"
            className="text-xs font-medium text-[var(--text-secondary)]"
          >
            {bundle.coverageStatus === 'curated'
              ? isAr ? 'تغطية محلية موثقة' : 'Curated local research'
              : bundle.coverageStatus === 'limited'
              ? isAr ? 'تغطية محدودة' : 'Limited local entries'
              : isAr ? 'لا توجد ملاحظات تفصيلية لهذا الإصحاح بعد' : 'No curated chapter entries yet'}
          </div>
        )}
      </div>

      {/* Single-line horizontal sub-tabs (wrap gracefully on narrow mobile) */}
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-1 sm:overflow-x-auto pb-1 border-b border-[var(--border-hairline)]">
        {tabs.map((tItem) => {
          const Icon = tItem.icon;
          const active = tab === tItem.id;
          return (
            <button
              key={tItem.id}
              type="button"
              data-testid={`commentary-tab-${tItem.id}`}
              onClick={() => setTab(tItem.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tItem.label}</span>
              {typeof tItem.count === 'number' && (
                <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">({tItem.count})</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Honest missing-source notice when unseeded */}
      {!loading && bundle && bundle.coverageStatus === 'none' && tab !== 'methods' && tab !== 'traditions' && (
        <div
          data-testid="research-missing-source-state"
          className="flex items-start gap-2.5 py-3 text-xs text-[var(--text-secondary)]"
        >
          <AlertCircle className="w-4 h-4 text-[var(--accent-sanctuary)] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[var(--text-primary)]">
              {isAr ? bundle.coverageNoteAr : bundle.coverageNoteEn}
            </p>
            <p>
              {isAr
                ? 'يمكنك تصفح مناهج التفسير (٩) أو التقاليد المسيحية (١١) أو فتح النص في المقارنة، أو استخدام مساعد الدراسة المحلي.'
                : 'You can still explore all 9 Interpretation Methods, 11 Theological Traditions, classic commentaries below if available, or switch to a curated passage (e.g., GEN 1, PSA 23, JHN 1, JHN 3, ROM 8, 1CO 13, REV 21).'}
            </p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-10 text-center text-sm text-[var(--text-secondary)]">
          {isAr ? 'جاري تحميل المصادر والمراجع...' : 'Loading research sources...'}
        </div>
      ) : tab === 'methods' ? (
        <div className="divide-y divide-[var(--border-hairline)]" data-testid="commentary-methods-list">
          {(bundle?.methods || []).map((method) => {
            const linkedEntries = entries.filter((e) => e.method_slug === method.slug);
            const open = expandedMethodSlug === method.slug;
            return (
              <div key={method.slug} className="py-3.5 space-y-2">
                <button
                  type="button"
                  onClick={() => setExpandedMethodSlug(open ? null : method.slug)}
                  className="w-full flex items-center justify-between gap-3 text-start cursor-pointer"
                >
                  <div>
                    <div className="text-sm font-bold text-[var(--text-primary)]">
                      {isAr ? method.name_ar : method.name_en}
                      {linkedEntries.length > 0 && (
                        <span className="ms-2 text-[11px] font-medium text-[var(--accent-ink)]">
                          · {linkedEntries.length} {isAr ? 'مدخل لهذا النص' : 'entry for passage'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {isAr ? method.summary_ar : method.summary_en}
                    </p>
                  </div>
                  {open ? (
                    <ChevronUp className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                  )}
                </button>

                {open && (
                  <div className="pt-2 space-y-2 text-xs text-[var(--text-secondary)]">
                    <p>
                      <strong className="text-[var(--text-primary)]">
                        {isAr ? 'آلية التطبيق: ' : 'Approach: '}
                      </strong>
                      {isAr ? method.approach_ar : method.approach_en}
                    </p>
                    <p>
                      <strong className="text-[var(--text-primary)]">
                        {isAr ? 'أبرز الملاحظات: ' : 'Key Observations: '}
                      </strong>
                      {isAr ? method.observations_ar : method.observations_en}
                    </p>
                    <p>
                      <strong className="text-[var(--text-primary)]">
                        {isAr ? 'الحدود والضوابط: ' : 'Limitations: '}
                      </strong>
                      {isAr ? method.limitations_ar : method.limitations_en}
                    </p>
                    {linkedEntries.length > 0 && (
                      <div className="pt-2 border-t border-[var(--border-hairline)]">
                        {linkedEntries.map(renderEntryItem)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : tab === 'traditions' ? (
        <div className="divide-y divide-[var(--border-hairline)]" data-testid="commentary-traditions-list">
          {(bundle?.traditions || []).map((trad) => {
            const linkedEntries = entries.filter((e) => e.tradition_slug === trad.slug);
            const open = expandedTraditionSlug === trad.slug;
            return (
              <div key={trad.slug} className="py-3.5 space-y-2">
                <button
                  type="button"
                  onClick={() => setExpandedTraditionSlug(open ? null : trad.slug)}
                  className="w-full flex items-center justify-between gap-3 text-start cursor-pointer"
                >
                  <div>
                    <div className="text-sm font-bold text-[var(--text-primary)]">
                      {isAr ? trad.name_ar : trad.name_en}
                      <span className="ms-2 text-[11px] font-normal text-[var(--text-muted)]">
                        {trad.group_kind}
                      </span>
                      {linkedEntries.length > 0 && (
                        <span className="ms-2 text-[11px] font-medium text-[var(--accent-ink)]">
                          · {linkedEntries.length}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {isAr ? trad.emphasis_ar : trad.emphasis_en}
                    </p>
                  </div>
                  {open ? (
                    <ChevronUp className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                  )}
                </button>

                {open && (
                  <div className="pt-2 space-y-2 text-xs text-[var(--text-secondary)]">
                    <p>
                      <strong className="text-[var(--text-primary)]">
                        {isAr ? 'التنوع داخل التقليد: ' : 'Intra-Tradition Diversity: '}
                      </strong>
                      {isAr ? trad.diversity_note_ar : trad.diversity_note_en}
                    </p>
                    <p>
                      <strong className="text-[var(--text-primary)]">
                        {isAr ? 'السياق التاريخي: ' : 'Historical Context: '}
                      </strong>
                      {isAr ? trad.context_ar : trad.context_en}
                    </p>
                    {linkedEntries.length > 0 && (
                      <div className="pt-2 border-t border-[var(--border-hairline)]">
                        {linkedEntries.map(renderEntryItem)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : tab === 'patristic' ? (
        <div data-testid="commentary-patristic-list">
          {patristicEntries.length === 0 ? (
            <p className="py-6 text-xs text-[var(--text-secondary)]">
              {isAr
                ? 'لا توجد أقوال أو ملخصات آبائية موثقة محلياً لهذا الإصحاح حالياً.'
                : 'No locally verified patristic summaries or quotes are seeded for this chapter yet.'}
            </p>
          ) : (
            <div>{patristicEntries.map(renderEntryItem)}</div>
          )}
        </div>
      ) : tab === 'background' ? (
        <div className="space-y-5" data-testid="commentary-background-list">
          {backgroundEntries.length > 0 && (
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] pb-2 border-b border-[var(--border-hairline)]">
                {isAr ? 'السياق التاريخي والثقافي واللغوي' : 'Historical, Cultural & Linguistic Context'}
              </h4>
              <div>{backgroundEntries.map(renderEntryItem)}</div>
            </div>
          )}

          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] pb-2 border-b border-[var(--border-hairline)]">
              {isAr ? 'التفاسير الكلاسيكية (ملكية عامة)' : 'Classic Public-Domain Commentaries'}
            </h4>
            {classicCommentaries.length === 0 ? (
              <p className="py-4 text-xs text-[var(--text-secondary)]">
                {isAr
                  ? 'لا توجد مقتطفات تفسير كلاسيكية مسجلة لهذا الإصحاح في القاعدة المحلية.'
                  : 'No classic commentary excerpts stored locally for this chapter.'}
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {classicCommentaries.map((c) => (
                  <article key={c.id} className="py-4 space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h5 className="text-sm font-bold text-[var(--text-primary)]">{c.title}</h5>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {c.author} · {c.source_name}
                      </span>
                    </div>
                    <p dir={c.language === 'ar' ? 'rtl' : 'ltr'} className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-line">
                      {c.commentary_text}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div data-testid="commentary-differences-list">
          {differenceEntries.length === 0 ? (
            <p className="py-6 text-xs text-[var(--text-secondary)]">
              {isAr
                ? 'لا توجد مقارنات اختلاف تفسيرية موثقة محلياً لهذا الإصحاح حالياً.'
                : 'No curated interpretive-difference notes are seeded for this chapter yet.'}
            </p>
          ) : (
            <div>{differenceEntries.map(renderEntryItem)}</div>
          )}
        </div>
      )}
    </div>
  );
};

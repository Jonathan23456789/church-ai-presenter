// © 2026 Jonathan. All Rights Reserved.
// Verified Bible Study Assistant:
// - 100% Offline Local Engine by default; Cloud Gemini ONLY on explicit opt-in & when Strict Offline Mode is off
// - Optional Interpretation Method & Theological Tradition context selectors
// - Follow-up conversation awareness with compact history
// - Strictly separates Verbatim Scripture from Context, Explanation, Interpretive Perspectives, Cross-Refs, and Sources
// - One-click handoff to Reading Plans & Study Sessions
import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarPlus,
  Cloud,
  GitBranch,
  HardDrive,
  NotebookPen,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { studioFetch } from '../../utils/studioApi';
import type {
  BibleInterpretationMethod,
  BibleStudyAssistantResult,
  BibleTheologicalTradition,
  BibleTranslationCode,
  BibleVerse,
  UILanguage,
} from '../../shared/types';

interface BibleStudyAssistantPanelProps {
  lang: UILanguage;
  translation: BibleTranslationCode;
  bookCode: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  onNavigatePassage: (bookCode: string, chapter: number, verse?: number, pushHistory?: boolean) => void;
  onPresentVerses?: (verses: BibleVerse[], translation: BibleTranslationCode, groupSize: number) => void;
  onPreviewVerses?: (verses: BibleVerse[], translation: BibleTranslationCode, groupSize: number) => void;
  onSaveInsight?: (result: BibleStudyAssistantResult) => void;
  onCreatePlanFromPassage?: (bookCode: string, chapter: number, verseStart: number, verseEnd: number) => void;
  onSaveToSession?: (title: string, notes: string) => void;
}

interface FollowUpTurn {
  query: string;
  summary: string;
}

export const BibleStudyAssistantPanel: React.FC<BibleStudyAssistantPanelProps> = ({
  lang,
  translation,
  bookCode,
  chapter,
  verseStart,
  verseEnd,
  onNavigatePassage,
  onPresentVerses,
  onPreviewVerses,
  onSaveInsight,
  onCreatePlanFromPassage,
  onSaveToSession,
}) => {
  const isAr = lang === 'ar';
  const [query, setQuery] = useState('');
  const [providerMode, setProviderMode] = useState<'local' | 'gemini'>('local');
  const [explicitCloudOptIn, setExplicitCloudOptIn] = useState(false);
  const [methods, setMethods] = useState<BibleInterpretationMethod[]>([]);
  const [traditions, setTraditions] = useState<BibleTheologicalTradition[]>([]);
  const [methodSlug, setMethodSlug] = useState<string>('');
  const [traditionSlug, setTraditionSlug] = useState<string>('');
  const [history, setHistory] = useState<FollowUpTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [result, setResult] = useState<BibleStudyAssistantResult | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/bible/research/methods').then((r) => (r.ok ? r.json() : [])),
      fetch('/api/bible/research/traditions').then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([mRows, tRows]) => {
        if (!active) return;
        setMethods(Array.isArray(mRows) ? (mRows as BibleInterpretationMethod[]) : []);
        setTraditions(Array.isArray(tRows) ? (tRows as BibleTheologicalTradition[]) : []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const quickPrompts = isAr
    ? [
        'اشرح السياق التاريخي واللاهوتي لهذا النص',
        'قارن التفسير الآبائي بالتفسير اللغوي التاريخي',
        'ما هي المواضيع الرئيسية والشواهد المرتبطة؟',
        'تطبيق عملي للخدمة والعظة من هذا المقطع',
      ]
    : [
        'Explain the historical context & themes of this passage',
        'Compare patristic and historical-linguistic readings',
        'Show key theological themes and verified cross-references',
        'Practical sermon & congregation application points',
      ];

  const selectedMethodObj = methods.find((m) => m.slug === methodSlug);
  const selectedTraditionObj = traditions.find((t) => t.slug === traditionSlug);

  const runAnalysis = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean) return;

    if (providerMode === 'gemini' && !explicitCloudOptIn) {
      setErrorText(
        isAr
          ? 'يرجى تأكيد الموافقة الصريحة على الاتصال السحابي قبل استخدام Gemini، أو العودة للمحرك المحلي المجاني دون إنترنت.'
          : 'Confirm explicit Cloud Opt-In before calling Gemini, or keep Offline Local Engine selected.'
      );
      return;
    }

    const conversationSummary = history
      .slice(-3)
      .map((h) => `Q: ${h.query}\nA: ${h.summary.slice(0, 180)}`)
      .join('\n---\n');

    setLoading(true);
    setErrorText(null);
    try {
      const res = await studioFetch<BibleStudyAssistantResult>('/api/bible/study-assistant', {
        method: 'POST',
        body: JSON.stringify({
          query: clean,
          bookCode,
          chapter,
          verseStart,
          verseEnd,
          translation,
          lang,
          providerMode,
          explicitCloudOptIn: providerMode === 'gemini' ? explicitCloudOptIn : false,
          methodSlug: methodSlug || undefined,
          traditionSlug: traditionSlug || undefined,
          conversationSummary: conversationSummary || undefined,
        }),
      });
      setResult(res);
      setHistory((prev) => [
        ...prev.slice(-4),
        { query: clean, summary: res.aiAnalysis.summary },
      ]);
    } catch (err) {
      setErrorText((err as Error).message || 'Unable to analyze passage.');
    } finally {
      setLoading(false);
    }
  };

  const passageRangeLabel = `${bookCode} ${chapter}:${verseStart}${verseEnd > verseStart ? `-${verseEnd}` : ''}`;

  return (
    <section
      data-testid="bible-study-assistant-panel"
      className="studio-surface rounded-2xl p-5 space-y-4 border border-[var(--border-hairline)]"
    >
      {/* Header + Provider Selector */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'مساعد الدراسة الكتابية الموثق' : 'Verified Bible Study Assistant'}</span>
          </h3>
          <p className="text-xs text-[var(--text-secondary)]" data-testid="bible-ai-context-bar">
            {passageRangeLabel} · {translation}
            {selectedMethodObj ? ` · ${isAr ? selectedMethodObj.name_ar : selectedMethodObj.name_en}` : ''}
            {selectedTraditionObj ? ` · ${isAr ? selectedTraditionObj.name_ar : selectedTraditionObj.name_en}` : ''}
          </p>
        </div>

        {/* Strict Offline-Default Engine Toggle */}
        <div className="flex flex-col items-end gap-1.5">
          <div className="inline-flex items-center gap-1 p-1 studio-well rounded-xl">
            <button
              type="button"
              data-testid="ai-provider-local-btn"
              onClick={() => {
                setProviderMode('local');
                setExplicitCloudOptIn(false);
                setErrorText(null);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                providerMode === 'local'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>{isAr ? 'محلي بدون إنترنت (افتراضي)' : 'Offline Local (Default)'}</span>
            </button>
            <button
              type="button"
              data-testid="ai-provider-gemini-btn"
              onClick={() => setProviderMode('gemini')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                providerMode === 'gemini'
                  ? 'bg-[var(--accent-secondary)] text-white'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>{isAr ? 'Gemini سحابي (اختياري)' : 'Cloud Gemini (Opt-In)'}</span>
            </button>
          </div>

          {providerMode === 'gemini' && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                data-testid="ai-explicit-cloud-optin-checkbox"
                checked={explicitCloudOptIn}
                onChange={(e) => setExplicitCloudOptIn(e.target.checked)}
                className="accent-[var(--accent-primary)]"
              />
              <span>
                {isAr
                  ? 'أوافق صراحةً على إرسال هذا الشاهد إلى Gemini عبر الشبكة'
                  : 'Explicitly opt in to send this passage query to Cloud Gemini'}
              </span>
            </label>
          )}
        </div>
      </div>

      {/* Optional Interpretation Method & Theological Tradition Context Selectors */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        <label className="space-y-1">
          <span className="font-medium text-[var(--text-secondary)]">
            {isAr ? 'منهج التفسير (اختياري)' : 'Interpretation Method (optional)'}
          </span>
          <select
            data-testid="bible-ai-method-select"
            value={methodSlug}
            onChange={(e) => setMethodSlug(e.target.value)}
            className="w-full studio-input rounded-lg px-2.5 py-1.5"
          >
            <option value="">{isAr ? 'جميع المناهج المتاحة' : 'All available methods'}</option>
            {methods.map((m) => (
              <option key={m.slug} value={m.slug}>
                {isAr ? m.name_ar : m.name_en}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-medium text-[var(--text-secondary)]">
            {isAr ? 'التقليد اللاهوتي / الطائفة (اختياري)' : 'Theological Tradition (optional)'}
          </span>
          <select
            data-testid="bible-ai-tradition-select"
            value={traditionSlug}
            onChange={(e) => setTraditionSlug(e.target.value)}
            className="w-full studio-input rounded-lg px-2.5 py-1.5"
          >
            <option value="">{isAr ? 'مقارنة متعددة التقاليد' : 'Multi-tradition overview'}</option>
            {traditions.map((tr) => (
              <option key={tr.slug} value={tr.slug}>
                {isAr ? tr.name_ar : tr.name_en}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Quick Prompts */}
      <div className="flex flex-wrap gap-1.5">
        {quickPrompts.map((qp, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => {
              setQuery(qp);
              void runAnalysis(qp);
            }}
            className="studio-btn-secondary px-2.5 py-1.5 rounded-lg text-xs cursor-pointer hover:border-[var(--accent-primary)]"
          >
            {qp}
          </button>
        ))}
      </div>

      {/* Prompt Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runAnalysis(query);
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          dir="auto"
          data-testid="bible-ai-query-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            isAr
              ? 'اسأل عن معنى الآية، السياق التاريخي، المناهج التفسيرية، أو تابع سؤالك السابق...'
              : 'Ask about passage meaning, historical context, interpretive lenses, or follow up...'
          }
          className="flex-1 studio-input rounded-xl px-3.5 py-2.5 text-sm"
        />
        <button
          type="submit"
          data-testid="bible-ai-submit-btn"
          disabled={loading || !query.trim()}
          className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold disabled:opacity-50 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{loading ? (isAr ? 'جاري التحليل...' : 'Analyzing...') : isAr ? 'تحليل' : 'Study'}</span>
        </button>
      </form>

      {/* Follow-up turn awareness chips */}
      {history.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
          <span>{isAr ? 'المتابعة السابقة:' : 'Previous turns:'}</span>
          {history.map((h, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setQuery(h.query)}
              className="text-[var(--accent-ink)] hover:underline truncate max-w-[200px] cursor-pointer"
            >
              {h.query}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setHistory([])}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] underline cursor-pointer ms-auto"
          >
            {isAr ? 'مسح السياق' : 'Reset context'}
          </button>
        </div>
      )}

      {errorText && (
        <div
          data-testid="bible-ai-error-banner"
          className="px-3.5 py-2.5 rounded-xl bg-[var(--semantic-danger)]/12 border border-[var(--semantic-danger)]/35 text-xs text-[var(--semantic-danger)] flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorText}</span>
        </div>
      )}

      {/* Results Area: Strictly Separated Verbatim Scripture vs Research/Analysis */}
      {result && (
        <div className="space-y-4 pt-2" data-testid="bible-ai-result-container">
          {/* 1. VERBATIM SCRIPTURE BLOCK */}
          <div
            data-testid="bible-ai-verbatim-scripture-card"
            className="rounded-xl p-4 bg-[var(--accent-tint)] border border-[var(--accent-primary)]/40 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--semantic-success)]">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {isAr
                    ? `النص الكتابي الموثق (${result.passageReference} · ${result.translation})`
                    : `VERBATIM SCRIPTURE (${result.passageReference} · ${result.translation})`}
                </span>
              </span>
              <div className="flex items-center gap-1.5">
                {onPreviewVerses && result.scripturePassages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPreviewVerses(result.scripturePassages, result.translation, 1)}
                    className="studio-btn-secondary px-2.5 py-1 rounded-lg text-[11px] cursor-pointer"
                  >
                    {isAr ? 'معاينة الآيات' : 'Preview Verses'}
                  </button>
                )}
                {onPresentVerses && result.scripturePassages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPresentVerses(result.scripturePassages, result.translation, 1)}
                    className="studio-btn-primary px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                  >
                    {isAr ? 'عرض الآيات' : 'Present Verses'}
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              {result.scripturePassages.map((v) => (
                <p
                  key={`${v.book_code}-${v.chapter}-${v.verse}`}
                  dir={result.translation === 'SVD' ? 'rtl' : 'ltr'}
                  className={`text-[var(--text-primary)] leading-relaxed ${
                    result.translation === 'SVD' ? 'font-scripture-ar text-base' : 'text-sm'
                  }`}
                >
                  <strong className="text-[var(--accent-ink)] me-1.5 font-mono-tabular">
                    {v.chapter}:{v.verse}
                  </strong>
                  {v.text}
                </p>
              ))}
            </div>
          </div>

          {/* 2. STUDY ANALYSIS BLOCK (Explicitly Separated from Scripture) */}
          <div
            data-testid="bible-ai-analysis-card"
            className="rounded-xl p-4 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--accent-secondary)]">
                <BookOpen className="w-3.5 h-3.5" />
                <span>
                  {isAr
                    ? 'تحليل دراسي مساعد — ليس نصاً كتابياً'
                    : 'STUDY ANALYSIS — NOT SCRIPTURE'}
                </span>
              </span>
              <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                {result.providerUsed === 'gemini'
                  ? isAr ? 'المصدر: Cloud Gemini' : 'Engine: Cloud Gemini'
                  : isAr ? 'المصدر: محرك محلي بدون إنترنت' : 'Engine: Offline Local'}
              </span>
            </div>

            {/* Explanation */}
            <div className="space-y-1">
              <div className="text-xs font-bold text-[var(--text-primary)]">
                {isAr ? 'الشرح والخلاصة:' : 'Explanation & Summary'}
              </div>
              <p dir="auto" className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-line">
                {result.aiAnalysis.summary}
              </p>
            </div>

            {result.aiAnalysis.themes.length > 0 && (
              <div className="text-xs text-[var(--text-secondary)]">
                <strong className="text-[var(--text-primary)]">{isAr ? 'المحاور الرئيسية: ' : 'Themes: '}</strong>
                {result.aiAnalysis.themes.join(' · ')}
              </div>
            )}

            {/* Historical Context */}
            {result.aiAnalysis.historicalContext && (
              <div className="space-y-1 pt-2 border-t border-[var(--border-hairline)]">
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  {isAr ? 'السياق التاريخي والتفسيري' : 'Context & Historical Background'}
                </div>
                <p dir="auto" className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {result.aiAnalysis.historicalContext}
                </p>
              </div>
            )}

            {/* Interpretive Perspectives */}
            {Array.isArray(result.aiAnalysis.interpretivePerspectives) &&
              result.aiAnalysis.interpretivePerspectives.length > 0 && (
                <div
                  data-testid="bible-ai-perspectives-section"
                  className="space-y-2 pt-2 border-t border-[var(--border-hairline)]"
                >
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    {isAr ? 'وجهات النظر التفسيرية والآبائية' : 'Interpretive Perspectives'}
                  </div>
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {result.aiAnalysis.interpretivePerspectives.map((p, idx) => (
                      <div key={idx} className="py-2.5 space-y-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                          <span className="font-semibold text-[var(--text-primary)]">{p.label}</span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {p.kind === 'direct_quote'
                              ? isAr ? 'اقتباس مباشر' : 'Direct Quote'
                              : isAr ? 'ملخص منسوب' : 'Summary'}{' '}
                            · {p.author}
                          </span>
                        </div>
                        <p dir="auto" className="text-xs text-[var(--text-secondary)] leading-relaxed">
                          {p.text}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {/* Verified Cross-References */}
            {result.aiAnalysis.verifiedCrossRefs.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
                <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                  <span>
                    {isAr ? 'شواهد متحققة مرتبطة' : 'Verified Cross-References'}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {result.aiAnalysis.verifiedCrossRefs.map((ref, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-1"
                    >
                      <button
                        type="button"
                        onClick={() => onNavigatePassage(ref.bookCode, ref.chapter, ref.verseStart, true)}
                        className="text-xs font-bold text-[var(--accent-ink)] hover:underline cursor-pointer"
                      >
                        {(isAr ? ref.bookNameAr : ref.bookNameEn) || ref.bookCode} {ref.chapter}:
                        {ref.verseStart}
                        {ref.verseEnd > ref.verseStart ? `-${ref.verseEnd}` : ''}
                      </button>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {isAr ? ref.noteAr : ref.noteEn}
                      </p>
                      {ref.previewText && (
                        <p className="text-[11px] text-[var(--text-muted)] italic line-clamp-2">
                          {ref.previewText}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Sources & Attribution */}
            {Array.isArray(result.aiAnalysis.sources) && result.aiAnalysis.sources.length > 0 && (
              <div className="space-y-1 pt-2 border-t border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)]">
                <div className="font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'المصادر المنسوبة:' : 'Sources & Attribution:'}
                </div>
                <ul className="space-y-0.5 list-disc list-inside">
                  {result.aiAnalysis.sources.map((src, idx) => (
                    <li key={idx}>
                      {src.author}
                      {src.workTitle ? ` — ${src.workTitle}` : ''} ({src.sourceName}, {src.license})
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Disclaimer & Workflow Handoffs */}
            <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <span>{isAr ? result.aiAnalysis.disclaimerAr : result.aiAnalysis.disclaimerEn}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {onCreatePlanFromPassage && (
                  <button
                    type="button"
                    data-testid="bible-ai-create-plan-btn"
                    onClick={() => onCreatePlanFromPassage(bookCode, chapter, verseStart, verseEnd)}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[var(--accent-ink)] cursor-pointer"
                  >
                    <CalendarPlus className="w-3 h-3" />
                    <span>{isAr ? 'إنشاء خطة قراءة' : 'Create Plan'}</span>
                  </button>
                )}
                {onSaveToSession && (
                  <button
                    type="button"
                    data-testid="bible-ai-send-session-btn"
                    onClick={() =>
                      onSaveToSession(
                        `${isAr ? 'دراسة' : 'Study'}: ${result.passageReference}`,
                        `${result.aiAnalysis.summary}\n\n${result.aiAnalysis.historicalContext || ''}`.trim()
                      )
                    }
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[var(--accent-ink)] cursor-pointer"
                  >
                    <NotebookPen className="w-3 h-3" />
                    <span>{isAr ? 'حفظ في جلسة دراسة' : 'Save to Session'}</span>
                  </button>
                )}
                {onSaveInsight && (
                  <button
                    type="button"
                    data-testid="bible-ai-save-insight-btn"
                    onClick={() => onSaveInsight(result)}
                    className="studio-btn-secondary px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[var(--accent-ink)] cursor-pointer"
                  >
                    {isAr ? 'حفظ الملاحظة' : 'Save Insight'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

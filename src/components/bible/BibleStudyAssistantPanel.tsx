// © 2026 Jonathan. All Rights Reserved.
// Phase 3 Verified AI Bible Study Assistant:
// - 100% Offline Local Engine by default; Cloud Gemini ONLY on explicit opt-in & when Strict Offline Mode is off
// - Strictly separates Verbatim Scripture (verified SQLite verses) from AI Study Analysis
// - Zero hallucinated references: every cross-reference is SQLite-verified and clickable
import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Cloud,
  GitBranch,
  HardDrive,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { studioFetch } from '../../utils/studioApi';
import type {
  BibleStudyAssistantResult,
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
}) => {
  const isAr = lang === 'ar';
  const [query, setQuery] = useState('');
  const [providerMode, setProviderMode] = useState<'local' | 'gemini'>('local');
  const [explicitCloudOptIn, setExplicitCloudOptIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [result, setResult] = useState<BibleStudyAssistantResult | null>(null);

  const quickPrompts = isAr
    ? [
        'اشرح السياق التاريخي واللاهوتي لهذا النص',
        'ما هي المواضيع الرئيسية والشواهد المرتبطة؟',
        'تطبيق عملي للخدمة والعظة من هذا المقطع',
      ]
    : [
        'Explain the historical context & themes of this passage',
        'Show key theological themes and verified cross-references',
        'Practical sermon & congregation application points',
      ];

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
        }),
      });
      setResult(res);
    } catch (err) {
      setErrorText((err as Error).message || 'Unable to analyze passage.');
    } finally {
      setLoading(false);
    }
  };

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
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? `الشاهد الحالي: ${bookCode} ${chapter}:${verseStart}${verseEnd > verseStart ? `-${verseEnd}` : ''} (${translation}) — جميع الشواهد متحققة من قاعدة البيانات المحلية.`
              : `Passage: ${bookCode} ${chapter}:${verseStart}${verseEnd > verseStart ? `-${verseEnd}` : ''} (${translation}) — every Scripture reference is verified against SQLite.`}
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
              ? 'اسأل عن معنى الآية، السياق التاريخي، الموضوعات، أو الشواهد المرتبطة...'
              : 'Ask about passage meaning, historical background, themes, or cross-references...'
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

      {errorText && (
        <div
          data-testid="bible-ai-error-banner"
          className="px-3.5 py-2.5 rounded-xl bg-[var(--semantic-danger)]/12 border border-[var(--semantic-danger)]/35 text-xs text-[var(--semantic-danger)] flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorText}</span>
        </div>
      )}

      {/* Results Area: Strictly Separated Verbatim Scripture vs AI Analysis */}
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

          {/* 2. AI STUDY ANALYSIS BLOCK (Explicitly Separated from Scripture) */}
          <div
            data-testid="bible-ai-analysis-card"
            className="rounded-xl p-4 bg-[var(--bg-surface-subtle)] border-s-4 border-[var(--accent-secondary)] space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--accent-secondary)]">
                <BookOpen className="w-3 h-3" />
                <span>
                  {isAr
                    ? 'تحليل دراسي مساعد — ليس نصاً كتابياً'
                    : 'AI STUDY ANALYSIS — NOT SCRIPTURE'}
                </span>
              </span>
              <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                {result.providerUsed === 'gemini'
                  ? isAr ? 'المصدر: Cloud Gemini' : 'Engine: Cloud Gemini'
                  : isAr ? 'المصدر: محرك محلي بدون إنترنت' : 'Engine: Offline Local'}
              </span>
            </div>

            <p dir="auto" className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-line">
              {result.aiAnalysis.summary}
            </p>

            {result.aiAnalysis.themes.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {result.aiAnalysis.themes.map((theme, idx) => (
                  <span
                    key={idx}
                    className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--accent-ink)]"
                  >
                    {theme}
                  </span>
                ))}
              </div>
            )}

            {result.aiAnalysis.historicalContext && (
              <div className="text-xs text-[var(--text-secondary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-3 space-y-1">
                <div className="font-bold text-[var(--text-primary)]">
                  {isAr ? 'السياق التاريخي والتفسيري:' : 'Historical & Interpretive Context:'}
                </div>
                <p dir="auto" className="leading-relaxed">
                  {result.aiAnalysis.historicalContext}
                </p>
              </div>
            )}

            {/* Verified Cross-References */}
            {result.aiAnalysis.verifiedCrossRefs.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                  <span>
                    {isAr ? 'شواهد متحققة مرتبطة:' : 'Verified Cross-References:'}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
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

            <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <span>{isAr ? result.aiAnalysis.disclaimerAr : result.aiAnalysis.disclaimerEn}</span>
              {onSaveInsight && (
                <button
                  type="button"
                  data-testid="bible-ai-save-insight-btn"
                  onClick={() => onSaveInsight(result)}
                  className="studio-btn-secondary px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[var(--accent-ink)] cursor-pointer"
                >
                  {isAr ? 'حفظ في جلسة الدراسة' : 'Save to Study Session'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

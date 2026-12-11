import React from 'react';
import { useT } from '../i18n';
import type { AIMode, BibleTranslationCode, UILanguage } from '../shared/types';

interface SettingsViewProps {
  lang: UILanguage;
  defaultTranslation: BibleTranslationCode;
  aiMode: AIMode;
  autoDisplayAI: boolean;
  storeTranscripts: boolean;
  onChangeLang: (lang: UILanguage) => void;
  onChangeTranslation: (tr: BibleTranslationCode) => void;
  onChangeAIMode: (mode: AIMode) => void;
  onToggleAutoDisplay: (val: boolean) => void;
  onToggleStoreTranscripts: (val: boolean) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  lang,
  defaultTranslation,
  aiMode,
  autoDisplayAI,
  storeTranscripts,
  onChangeLang,
  onChangeTranslation,
  onChangeAIMode,
  onToggleAutoDisplay,
  onToggleStoreTranscripts,
}) => {
  const t = useT(lang);

  return (
    <div className="max-w-3xl space-y-5">
      <div className="studio-surface rounded-2xl p-6 space-y-5">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">{t.nav.settings}</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {lang === 'ar' ? 'لغة الواجهة' : 'Interface Language'}
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onChangeLang('ar')}
                className={`flex-1 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  lang === 'ar'
                    ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                العربية (RTL)
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('en')}
                className={`flex-1 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  lang === 'en'
                    ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                English (LTR)
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {lang === 'ar' ? 'الترجمة الافتراضية للكتاب المقدس' : 'Default Bible Translation'}
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onChangeTranslation('SVD')}
                className={`flex-1 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  defaultTranslation === 'SVD'
                    ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                SVD (عربي)
              </button>
              <button
                type="button"
                onClick={() => onChangeTranslation('WEB')}
                className={`flex-1 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  defaultTranslation === 'WEB'
                    ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                WEB (English)
              </button>
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            {lang === 'ar' ? 'وضع الذكاء الاصطناعي الصوتي' : 'AI Voice Intent Mode'}
          </label>
          <select
            value={aiMode}
            onChange={(e) => onChangeAIMode(e.target.value as AIMode)}
            className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          >
            <option value="hybrid">
              {lang === 'ar' ? 'هجين: Gemini السحابي + محلي أوفلاين' : 'Hybrid (Gemini + Offline Fallback)'}
            </option>
            <option value="offline">
              {lang === 'ar' ? 'محلي أوفلاين فقط (بدون إنترنت)' : 'Offline Local Engine Only'}
            </option>
            <option value="gemini">{lang === 'ar' ? 'Gemini السحابي فقط' : 'Gemini Cloud Only'}</option>
          </select>
        </div>

        <div className="space-y-3 pt-3 border-t border-[var(--border-hairline)]">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={autoDisplayAI}
              onChange={(e) => onToggleAutoDisplay(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[var(--accent-primary)] cursor-pointer"
            />
            <div>
              <div className="text-sm font-medium text-[var(--text-primary)]">
                {lang === 'ar' ? 'تفعيل العرض التلقائي للمراجع الواضحة' : 'Auto-display explicit Bible references'}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {lang === 'ar'
                  ? 'مغلق افتراضياً حتى لا تتغير الشاشة أثناء الوعظ دون موافقة المشغل.'
                  : 'Off by default so sermons are never interrupted without operator confirmation.'}
              </div>
            </div>
          </label>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={storeTranscripts}
              onChange={(e) => onToggleStoreTranscripts(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[var(--accent-primary)] cursor-pointer"
            />
            <div>
              <div className="text-sm font-medium text-[var(--text-primary)]">
                {lang === 'ar' ? 'حفظ نصوص الميكروفون في سجل الذكاء الاصطناعي' : 'Store spoken transcripts in AI action history'}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {lang === 'ar'
                  ? 'مغلق افتراضياً لحماية خصوصية الاجتماعات الكنسية.'
                  : 'Off by default for church privacy.'}
              </div>
            </div>
          </label>
        </div>
      </div>
    </div>
  );
};

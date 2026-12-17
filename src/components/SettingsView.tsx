import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Cpu, Globe, Loader2, Shield, WifiOff, XCircle } from 'lucide-react';
import { useT } from '../i18n';
import type {
  AIMode,
  AgentRoleKey,
  AiProviderDescriptor,
  BibleTranslationCode,
  UILanguage,
} from '../shared/types';

interface SettingsViewProps {
  lang: UILanguage;
  defaultTranslation: BibleTranslationCode;
  aiMode: AIMode;
  aiModel?: string;
  userRole?: AgentRoleKey;
  allowOnlineHymnDiscovery?: boolean;
  autoOnlineHymnFallback?: boolean;
  autoDisplayAI: boolean;
  storeTranscripts: boolean;
  onChangeLang: (lang: UILanguage) => void;
  onChangeTranslation: (tr: BibleTranslationCode) => void;
  onChangeAIMode: (mode: AIMode) => void;
  onChangeAIModel?: (model: string) => void;
  onChangeUserRole?: (role: AgentRoleKey) => void;
  onToggleOnlineHymnDiscovery?: (val: boolean) => void;
  onToggleAutoOnlineHymnFallback?: (val: boolean) => void;
  onToggleAutoDisplay: (val: boolean) => void;
  onToggleStoreTranscripts: (val: boolean) => void;
}

const ROLE_OPTIONS: Array<{ id: AgentRoleKey; labelAr: string; labelEn: string; descAr: string; descEn: string }> = [
  { id: 'director', labelAr: 'مدير البث (كامل الصلاحيات)', labelEn: 'Director (Full Access)', descAr: 'تحكم كامل بالشاشات والخطط والاستوديو والإعدادات', descEn: 'Full control across live displays, plans, studio, and settings' },
  { id: 'operator', labelAr: 'مشغل الخدمة', labelEn: 'Service Operator', descAr: 'تشغيل العرض والشرائح والترانيم والكتاب المقدس', descEn: 'Operate live slides, Bible, hymns, and playlists' },
  { id: 'graphics', labelAr: 'مسؤول الجرافيك والترجمة', labelEn: 'Graphics & Lower-Thirds', descAr: 'تعديل الخلفيات والشرائط السفلية والقوالب بدون حذف', descEn: 'Manage lower-thirds, themes, and templates safely' },
  { id: 'viewer', labelAr: 'مشاهد (قراءة فقط)', labelEn: 'Viewer (Read-Only)', descAr: 'بحث وقراءة التقارير والذاكرة فقط بدون تغيير الشاشة', descEn: 'Read-only searches, analytics, and memory access' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  lang,
  defaultTranslation,
  aiMode,
  aiModel = '',
  userRole = 'director',
  allowOnlineHymnDiscovery = false,
  autoOnlineHymnFallback = false,
  autoDisplayAI,
  storeTranscripts,
  onChangeLang,
  onChangeTranslation,
  onChangeAIMode,
  onChangeAIModel,
  onChangeUserRole,
  onToggleOnlineHymnDiscovery,
  onToggleAutoOnlineHymnFallback,
  onToggleAutoDisplay,
  onToggleStoreTranscripts,
}) => {
  const t = useT(lang);
  const isAr = lang === 'ar';
  const [providers, setProviders] = useState<AiProviderDescriptor[]>([]);
  const [testingProvider, setTestingProvider] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; detail: string; latencyMs?: number } | null>(null);

  const loadProviderStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/providers/status');
      if (res.ok) {
        const data = (await res.json()) as { providers?: AiProviderDescriptor[] };
        if (Array.isArray(data.providers)) setProviders(data.providers);
      }
    } catch {
      // ignore if offline
    }
  }, []);

  useEffect(() => {
    loadProviderStatus();
  }, [loadProviderStatus]);

  const activeProvider = providers.find((p) => p.id === aiMode) || providers[0];
  const models = activeProvider?.models || [];
  const effectiveModel = aiModel && models.some((m) => m.id === aiModel) ? aiModel : activeProvider?.defaultModel || '';

  const handleTestConnection = async () => {
    setTestingProvider(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/ai/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId: aiMode === 'hybrid' ? 'offline' : aiMode, modelId: effectiveModel }),
      });
      const json = await res.json();
      setTestResult({
        ok: Boolean(json.ok),
        detail: isAr ? json.detailAr || json.error || '' : json.detailEn || json.error || '',
        latencyMs: typeof json.latencyMs === 'number' ? json.latencyMs : undefined,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        detail: (err as Error).message || (isAr ? 'تعذر الوصول للخادم' : 'Unable to reach server'),
      });
    } finally {
      setTestingProvider(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-5">
      <div className="studio-surface rounded-2xl p-6 space-y-5">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">{t.nav.settings}</h2>

        {/* Language & Default Bible Translation */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {isAr ? 'لغة الواجهة' : 'Interface Language'}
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
              {isAr ? 'الترجمة الافتراضية للكتاب المقدس' : 'Default Bible Translation'}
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

        {/* Independent AI Mode & Provider Selection (Zero Hybrid Mode, Zero Client API Key Inputs) */}
        <div className="pt-4 border-t border-[var(--border-hairline)] space-y-3.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <Cpu className="w-4 h-4 text-[var(--accent-ink)]" />
                <span>{isAr ? 'محرك الذكاء الاصطناعي المستقل' : 'Independent AI Engine'}</span>
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {isAr
                  ? 'المحرك المحلي يعمل كخيار افتراضي بنسبة 100% بدون إنترنت، ولا يحدث أي تحويل تلقائي أو صامت بين المحلي والسحابي.'
                  : 'Churchly Offline AI is default (zero internet). Cloud providers run strictly when explicitly selected with zero silent switching.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {isAr ? 'المزود النشط' : 'Active AI Engine'}
              </label>
              <select
                data-testid="settings-ai-mode-select"
                value={aiMode === 'hybrid' ? 'offline' : aiMode}
                onChange={(e) => {
                  const next = e.target.value as AIMode;
                  onChangeAIMode(next);
                  setTestResult(null);
                  const found = providers.find((p) => p.id === next);
                  if (found?.defaultModel && onChangeAIModel) {
                    onChangeAIModel(found.defaultModel);
                  }
                }}
                className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              >
                {providers.length > 0 ? (
                  providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {isAr ? p.nameAr : p.nameEn}
                      {!p.isOffline && !p.configured ? (isAr ? ' (غير مُعد بالخادم)' : ' (Not configured)') : ''}
                    </option>
                  ))
                ) : (
                  <>
                    <option value="offline">
                      {isAr ? 'محرك تشيرشلي المحلي (الافتراضي · 100% بدون إنترنت)' : 'Churchly Offline AI (Default · 100% Local)'}
                    </option>
                    <option value="gemini">Google Gemini (Server Secrets)</option>
                    <option value="openai">OpenAI GPT (Server Secrets)</option>
                    <option value="anthropic">Anthropic Claude (Server Secrets)</option>
                    <option value="copilot">Microsoft Copilot / Azure OpenAI</option>
                  </>
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {isAr ? 'النموذج المحدد' : 'Selected Model'}
              </label>
              <select
                data-testid="settings-ai-model-select"
                value={effectiveModel}
                onChange={(e) => onChangeAIModel?.(e.target.value)}
                disabled={models.length <= 1}
                className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] disabled:opacity-75"
              >
                {models.length > 0 ? (
                  models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))
                ) : (
                  <option value="churchly-local-nlu-v2">Churchly Local NLU v2</option>
                )}
              </select>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5 min-w-0">
              <div className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                {aiMode === 'offline' || aiMode === 'hybrid' ? (
                  <WifiOff className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
                ) : activeProvider?.configured ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-[var(--semantic-warning)] shrink-0" />
                )}
                <span>
                  {aiMode === 'offline' || aiMode === 'hybrid'
                    ? isAr
                      ? 'الوضع المحلي النشط · صفر اتصال خارجي'
                      : 'Local Offline Mode · Zero External Network'
                    : activeProvider?.configured
                    ? isAr
                      ? `مُعد عبر متغيرات الخادم (${activeProvider.envVarHint})`
                      : `Configured via Server Secrets (${activeProvider.envVarHint})`
                    : isAr
                    ? `يتطلب ضبط ${activeProvider?.envVarHint || 'Secrets'} في إعدادات الخادم (Settings > Secrets)`
                    : `Configure ${activeProvider?.envVarHint || 'server credentials'} in Settings > Secrets`}
                </span>
              </div>
              {testResult && (
                <div
                  className={`text-[11px] ${
                    testResult.ok ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-danger)]'
                  }`}
                >
                  {testResult.detail}
                  {typeof testResult.latencyMs === 'number' && testResult.latencyMs > 0
                    ? ` · ${testResult.latencyMs}ms`
                    : ''}
                </div>
              )}
            </div>

            <button
              type="button"
              data-testid="settings-test-ai-btn"
              onClick={handleTestConnection}
              disabled={testingProvider}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer shrink-0"
            >
              {testingProvider && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isAr ? 'اختبار الاتصال الحي' : 'Test Connection'}</span>
            </button>
          </div>
        </div>

        {/* Role-Based Access Control (RBAC) */}
        <div className="pt-4 border-t border-[var(--border-hairline)] space-y-2.5">
          <label className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'دور وصلاحية المشغل (RBAC)' : 'Operator Role (RBAC)'}</span>
          </label>
          <select
            data-testid="settings-role-select"
            value={userRole}
            onChange={(e) => onChangeUserRole?.(e.target.value as AgentRoleKey)}
            className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          >
            {ROLE_OPTIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {isAr ? `${r.labelAr} — ${r.descAr}` : `${r.labelEn} — ${r.descEn}`}
              </option>
            ))}
          </select>
        </div>

        {/* Independent Online Hymn Discovery Controls */}
        <div className="pt-4 border-t border-[var(--border-hairline)] space-y-3">
          <div className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Globe className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'اكتشاف الترانيم المفقودة عبر الإنترنت (منفصل عن محرك الذكاء)' : 'Online Hymn Discovery (Independent of AI Mode)'}</span>
          </div>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              data-testid="settings-online-hymns-toggle"
              checked={allowOnlineHymnDiscovery}
              onChange={(e) => onToggleOnlineHymnDiscovery?.(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[var(--accent-primary)] cursor-pointer"
            />
            <div>
              <div className="text-sm font-medium text-[var(--text-primary)]">
                {isAr ? 'تفعيل البحث عن الترانيم عبر الإنترنت عند الطلب' : 'Allow searching Christian hymn sources online when requested'}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {isAr
                  ? 'يبحث في المكتبة المحلية أولاً، ولا يغيّر محرك الذكاء الاصطناعي المحلي أبداً.'
                  : 'Always searches local SQLite first. Enabling online hymn search never switches your AI engine.'}
              </div>
            </div>
          </label>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={autoOnlineHymnFallback}
              onChange={(e) => onToggleAutoOnlineHymnFallback?.(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[var(--accent-primary)] cursor-pointer"
            />
            <div>
              <div className="text-sm font-medium text-[var(--text-primary)]">
                {isAr ? 'تنفيذ البحث الأونلاين تلقائياً عند عدم وجود الترنيمة محلياً' : 'Automatically search online when no local hymn match exists'}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {isAr
                  ? 'مغلق افتراضياً — يعرض المساعد سؤال تأكيد قبل الاتصال بالإنترنت.'
                  : 'Off by default — assistant asks before searching online.'}
              </div>
            </div>
          </label>
        </div>

        {/* Live Safety & Transcript Privacy */}
        <div className="space-y-3 pt-4 border-t border-[var(--border-hairline)]">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={autoDisplayAI}
              onChange={(e) => onToggleAutoDisplay(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[var(--accent-primary)] cursor-pointer"
            />
            <div>
              <div className="text-sm font-medium text-[var(--text-primary)]">
                {isAr ? 'تفعيل العرض التلقائي للمراجع الواضحة' : 'Auto-display explicit Bible references'}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {isAr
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
                {isAr ? 'حفظ سجل أوامر الذكاء الاصطناعي في SQLite' : 'Store assistant prompts in local SQLite history'}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {isAr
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

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Globe,
  HardDrive,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
  WifiOff,
  XCircle,
} from 'lucide-react';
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

interface LocalEngineModelDto {
  id: string;
  name: string;
  format: 'gguf' | 'onnx';
  filePath: string;
  sizeBytes: number;
  sha256: string;
  runtimeType: 'llama_cpp' | 'ollama' | 'onnx';
  quantization: string;
  contextLength: number;
  status: 'registered' | 'loading' | 'ready' | 'unloaded' | 'error';
  smokeTestPassed: boolean;
  lastLatencyMs: number;
  lastError: string;
  isActive: boolean;
}

interface LocalEngineStatusDto {
  deterministicNluReady: boolean;
  localLlmReady: boolean;
  localLlmState: 'verified_ready' | 'no_verified_llm';
  activeModel: LocalEngineModelDto | null;
  models: LocalEngineModelDto[];
  hardware: {
    platform: string;
    arch: string;
    cpuCores: number;
    totalRamMb: number;
    freeRamMb: number;
    hasSufficientRamFor3B: boolean;
    hasSufficientRamFor7B: boolean;
    runtimes: {
      llamaCliAvailable: boolean;
      llamaServerAvailable: boolean;
      ollamaBinaryAvailable: boolean;
      ollamaLoopbackReachable: boolean;
      ollamaLoopbackModels: string[];
      nodeSqliteReady: boolean;
      translationOnnxWeightsReady: boolean;
    };
  };
  inferenceConfig: {
    contextSize: number;
    maxTokens: number;
    temperature: number;
    timeoutMs: number;
  };
  policy: {
    strictOfflineActive: boolean;
    blockedCount: number;
    allowedCount: number;
    lastBlockedAt: string | null;
    recentLogs: Array<{
      id: number;
      category: string;
      targetUrl: string;
      source: string;
      allowed: boolean;
      reason: string;
      createdAt: string;
    }>;
  };
}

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

  // Local AI Engine & Model Manager state
  const [localStatus, setLocalStatus] = useState<LocalEngineStatusDto | null>(null);
  const [loadingLocalStatus, setLoadingLocalStatus] = useState(false);
  const [modelActionBusyId, setModelActionBusyId] = useState<string | null>(null);
  const [localModelFeedback, setLocalModelFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [showRegisterModelForm, setShowRegisterModelForm] = useState(false);
  const [regRuntimeType, setRegRuntimeType] = useState<'llama_cpp' | 'ollama'>('llama_cpp');
  const [regName, setRegName] = useState('');
  const [regPathOrTag, setRegPathOrTag] = useState('');
  const [regSha256, setRegSha256] = useState('');
  const [regContextLen, setRegContextLen] = useState(2048);
  const [registeringModel, setRegisteringModel] = useState(false);
  const [ctxSizeDraft, setCtxSizeDraft] = useState(2048);
  const [maxTokensDraft, setMaxTokensDraft] = useState(384);
  const [tempDraft, setTempDraft] = useState(0.25);
  const [timeoutDraft, setTimeoutDraft] = useState(20000);
  const [savingInferenceCfg, setSavingInferenceCfg] = useState(false);
  const [showAdvancedLocal, setShowAdvancedLocal] = useState(false);

  const loadLocalEngineStatus = useCallback(async (probeOllama = false) => {
    setLoadingLocalStatus(true);
    try {
      const res = await fetch(`/api/ai/local-engine/status?probeOllama=${probeOllama ? 'true' : 'false'}`);
      if (res.ok) {
        const data = (await res.json()) as LocalEngineStatusDto;
        setLocalStatus(data);
        if (data.inferenceConfig) {
          setCtxSizeDraft(data.inferenceConfig.contextSize);
          setMaxTokensDraft(data.inferenceConfig.maxTokens);
          setTempDraft(data.inferenceConfig.temperature);
          setTimeoutDraft(data.inferenceConfig.timeoutMs);
        }
      }
    } catch {
      // ignore
    } finally {
      setLoadingLocalStatus(false);
    }
  }, []);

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
    loadLocalEngineStatus(false);
  }, [loadProviderStatus, loadLocalEngineStatus]);

  const handleRegisterModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim() || !regPathOrTag.trim()) return;
    setRegisteringModel(true);
    setLocalModelFeedback(null);
    try {
      const payload =
        regRuntimeType === 'ollama'
          ? {
              name: regName.trim(),
              runtimeType: 'ollama',
              ollamaTag: regPathOrTag.trim(),
              contextLength: regContextLen,
            }
          : {
              name: regName.trim(),
              runtimeType: 'llama_cpp',
              filePath: regPathOrTag.trim(),
              expectedSha256: regSha256.trim() || undefined,
              contextLength: regContextLen,
            };
      const res = await fetch('/api/ai/local-engine/models/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json.ok) {
        setLocalModelFeedback({
          ok: true,
          text: isAr ? 'تم تسجيل النموذج. اضغط «فحص وتشغيل» للتحقق الفعلي.' : 'Model registered. Click Verify & Load to run a real smoke test.',
        });
        setRegName('');
        setRegPathOrTag('');
        setRegSha256('');
        setShowRegisterModelForm(false);
      } else {
        setLocalModelFeedback({
          ok: false,
          text: isAr ? json.errorAr || json.errorEn : json.errorEn || 'Registration failed',
        });
      }
      await loadLocalEngineStatus(false);
      await loadProviderStatus();
    } finally {
      setRegisteringModel(false);
    }
  };

  const handleModelAction = async (modelId: string, action: 'verify' | 'load' | 'unload' | 'delete') => {
    setModelActionBusyId(modelId);
    setLocalModelFeedback(null);
    try {
      if (action === 'delete') {
        await fetch(`/api/ai/local-engine/models/${encodeURIComponent(modelId)}`, { method: 'DELETE' });
        setLocalModelFeedback({ ok: true, text: isAr ? 'تمت إزالة سجل النموذج.' : 'Model entry removed.' });
      } else {
        const res = await fetch(`/api/ai/local-engine/models/${encodeURIComponent(modelId)}/${action}`, {
          method: 'POST',
        });
        const json = await res.json();
        setLocalModelFeedback({
          ok: Boolean(json.ok),
          text: json.ok
            ? isAr
              ? action === 'unload'
                ? 'تم إيقاف تحميل النموذج.'
                : 'اجتاز النموذج اختبار التشغيل الفعلي وهو جاهز.'
              : action === 'unload'
              ? 'Model unloaded.'
              : 'Model passed real inference smoke test and is verified ready.'
            : isAr
            ? json.errorAr || json.errorEn || 'تعذر تنفيذ العملية.'
            : json.errorEn || 'Operation failed.',
        });
      }
      await loadLocalEngineStatus(false);
      await loadProviderStatus();
    } finally {
      setModelActionBusyId(null);
    }
  };

  const handleSaveInferenceConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingInferenceCfg(true);
    try {
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          local_ai_context_size: String(ctxSizeDraft),
          local_ai_max_tokens: String(maxTokensDraft),
          local_ai_temperature: String(tempDraft),
          local_ai_timeout_ms: String(timeoutDraft),
        }),
      });
      setLocalModelFeedback({
        ok: true,
        text: isAr ? 'تم حفظ إعدادات الاستدلال المحلي.' : 'Local inference parameters saved.',
      });
      await loadLocalEngineStatus(false);
    } finally {
      setSavingInferenceCfg(false);
    }
  };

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
              <label htmlFor="settings-ai-mode-select" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {isAr ? 'المزود النشط' : 'Active AI Engine'}
              </label>
              <select
                id="settings-ai-mode-select"
                data-testid="settings-ai-mode-select"
                aria-label={isAr ? 'المزود النشط' : 'Active AI Engine'}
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
              <label htmlFor="settings-ai-model-select" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {isAr ? 'النموذج المحدد' : 'Selected Model'}
              </label>
              <select
                id="settings-ai-model-select"
                data-testid="settings-ai-model-select"
                aria-label={isAr ? 'النموذج المحدد' : 'Selected Model'}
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

          {/* Local AI Engine, Hardware & Model Verification Manager */}
          <div
            data-testid="settings-local-engine-panel"
            className="p-4 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] space-y-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h4 className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                  <span>{isAr ? 'مدير المحرك المحلي ونماذج GGUF / Ollama' : 'Local AI Engine & Models Manager'}</span>
                </h4>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {localStatus?.localLlmReady && localStatus.activeModel
                    ? isAr
                      ? `النموذج التوليدي النشط: ${localStatus.activeModel.name}`
                      : `Active verified local LLM: ${localStatus.activeModel.name}`
                    : isAr
                    ? 'محرك الفهم العربي/الإنجليزي وSQLite جاهزان محلياً — لا يوجد نموذج GGUF أو Ollama مُثبت حالياً.'
                    : 'Deterministic Arabic/English NLU + SQLite Ready · No verified local GGUF/Ollama LLM installed.'}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="settings-refresh-local-engine-btn"
                  onClick={() => loadLocalEngineStatus(true)}
                  disabled={loadingLocalStatus}
                  className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingLocalStatus ? 'animate-spin' : ''}`} />
                  <span>{isAr ? 'فحص الجهاز' : 'Scan Device'}</span>
                </button>
                <button
                  type="button"
                  data-testid="settings-toggle-register-model-btn"
                  onClick={() => setShowRegisterModelForm((v) => !v)}
                  className="studio-btn-primary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>{isAr ? 'تسجيل نموذج محلي' : 'Register Local Model'}</span>
                </button>
              </div>
            </div>

            {localStatus?.hardware && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                  <div className="text-[var(--text-muted)]">{isAr ? 'المعالج والذاكرة' : 'CPU & RAM'}</div>
                  <div className="font-semibold text-[var(--text-primary)] font-mono-tabular">
                    {localStatus.hardware.cpuCores} cores · {localStatus.hardware.freeRamMb}/{localStatus.hardware.totalRamMb} MB
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                  <div className="text-[var(--text-muted)]">llama.cpp CLI</div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    {localStatus.hardware.runtimes.llamaCliAvailable
                      ? isAr ? 'متاح' : 'Detected'
                      : isAr ? 'غير مُثبت' : 'Not installed'}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                  <div className="text-[var(--text-muted)]">Ollama (127.0.0.1)</div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    {localStatus.hardware.runtimes.ollamaLoopbackReachable
                      ? `${localStatus.hardware.runtimes.ollamaLoopbackModels.length} models`
                      : localStatus.hardware.runtimes.ollamaBinaryAvailable
                      ? isAr ? 'مُثبت (متوقف)' : 'Installed (stopped)'
                      : isAr ? 'غير مُثبت' : 'Not installed'}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                  <div className="text-[var(--text-muted)]">{isAr ? 'حظر الشبكة الأوفلاين' : 'Offline Policy'}</div>
                  <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1">
                    <ShieldAlert className="w-3 h-3 text-[var(--semantic-success)]" />
                    <span>
                      {localStatus.policy.blockedCount} {isAr ? 'محظور' : 'blocked'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {localModelFeedback && (
              <div
                className={`p-2.5 rounded-xl text-xs border ${
                  localModelFeedback.ok
                    ? 'bg-[color-mix(in_srgb,var(--semantic-success)_10%,transparent)] border-[color-mix(in_srgb,var(--semantic-success)_35%,transparent)] text-[var(--text-primary)]'
                    : 'bg-[color-mix(in_srgb,var(--semantic-danger)_10%,transparent)] border-[color-mix(in_srgb,var(--semantic-danger)_35%,transparent)] text-[var(--text-primary)]'
                }`}
              >
                {localModelFeedback.text}
              </div>
            )}

            {showRegisterModelForm && (
              <form
                onSubmit={handleRegisterModel}
                data-testid="settings-register-model-form"
                className="p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-2.5 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-[var(--text-muted)]">{isAr ? 'نوع المحرك المحلي' : 'Local Runtime'}</span>
                    <select
                      value={regRuntimeType}
                      onChange={(e) => setRegRuntimeType(e.target.value as 'llama_cpp' | 'ollama')}
                      className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    >
                      <option value="llama_cpp">GGUF File (data/models via llama.cpp)</option>
                      <option value="ollama">Local Ollama Loopback Tag</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[var(--text-muted)]">{isAr ? 'اسم النموذج' : 'Model Display Name'}</span>
                    <input
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="e.g. Qwen2.5-3B-Instruct Q4_K_M"
                      className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {regRuntimeType === 'ollama'
                        ? isAr ? 'وسم Ollama المحلي (مثلاً qwen2.5:3b)' : 'Local Ollama Tag (e.g. qwen2.5:3b)'
                        : isAr ? 'مسار الملف داخل data/models (مثلاً model.gguf)' : 'Relative filename inside data/models (e.g. model.gguf)'}
                    </span>
                    <input
                      type="text"
                      required
                      value={regPathOrTag}
                      onChange={(e) => setRegPathOrTag(e.target.value)}
                      placeholder={regRuntimeType === 'ollama' ? 'qwen2.5:3b' : 'qwen2.5-3b-instruct-q4_k_m.gguf'}
                      className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </label>
                  {regRuntimeType === 'llama_cpp' && (
                    <label className="space-y-1">
                      <span className="text-[11px] text-[var(--text-muted)]">SHA-256 ({isAr ? 'اختياري' : 'Optional'})</span>
                      <input
                        type="text"
                        value={regSha256}
                        onChange={(e) => setRegSha256(e.target.value)}
                        placeholder="Expected 64-char hex checksum"
                        className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                      />
                    </label>
                  )}
                  <label className="space-y-1">
                    <span className="text-[11px] text-[var(--text-muted)]">{isAr ? 'حجم السياق' : 'Context Length'}</span>
                    <input
                      type="number"
                      min={512}
                      max={32768}
                      value={regContextLen}
                      onChange={(e) => setRegContextLen(Number(e.target.value) || 2048)}
                      className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </label>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowRegisterModelForm(false)}
                    className="studio-btn-secondary px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                  >
                    {isAr ? 'إلغاء' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={registeringModel}
                    className="studio-btn-primary px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    {registeringModel ? (isAr ? 'جاري الفحص...' : 'Checking...') : isAr ? 'تسجيل وفحص التوقيع' : 'Register & Verify Integrity'}
                  </button>
                </div>
              </form>
            )}

            {/* Registered Models List */}
            {localStatus?.models && localStatus.models.length > 0 && (
              <div className="space-y-2">
                {localStatus.models.map((m) => (
                  <div
                    key={m.id}
                    data-testid={`local-model-row-${m.id}`}
                    className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                        <span>{m.name}</span>
                        <span className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                          ({m.runtimeType} · {m.status}
                          {m.isActive ? ' · ACTIVE' : ''})
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {m.filePath}
                        {m.sha256 ? ` · SHA256:${m.sha256.slice(0, 10)}...` : ''}
                      </div>
                      {m.lastError && <div className="text-[11px] text-[var(--semantic-danger)]">{m.lastError}</div>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={modelActionBusyId === m.id}
                        onClick={() => handleModelAction(m.id, m.isActive ? 'unload' : 'load')}
                        className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>{m.isActive ? (isAr ? 'إيقاف' : 'Unload') : isAr ? 'فحص وتشغيل' : 'Verify & Load'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={modelActionBusyId === m.id}
                        onClick={() => handleModelAction(m.id, 'delete')}
                        className="p-1.5 text-[var(--semantic-danger)] hover:bg-[var(--bg-surface-subtle)] rounded-lg cursor-pointer"
                        aria-label="Remove local model"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Collapsible Advanced Inference Tuning & Offline Network Policy Audit */}
            <div className="pt-1 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                data-testid="settings-toggle-advanced-local-btn"
                onClick={() => setShowAdvancedLocal((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--accent-ink)] hover:underline cursor-pointer py-1"
              >
                {showAdvancedLocal ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                <span>
                  {isAr
                    ? 'الإعدادات المتقدمة وسجل سياسة الشبكة المحلية'
                    : 'Advanced Tuning & Offline Network Policy Audit'}
                </span>
              </button>

              {showAdvancedLocal && (
                <div className="mt-2.5 space-y-3">
                  <form onSubmit={handleSaveInferenceConfig} className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end text-[11px]">
                    <label className="space-y-1">
                      <span className="text-[var(--text-muted)]">Context</span>
                      <input
                        type="number"
                        min={512}
                        max={32768}
                        value={ctxSizeDraft}
                        onChange={(e) => setCtxSizeDraft(Number(e.target.value) || 2048)}
                        className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2 py-1 text-xs text-[var(--text-primary)]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[var(--text-muted)]">Max Tokens</span>
                      <input
                        type="number"
                        min={32}
                        max={4096}
                        value={maxTokensDraft}
                        onChange={(e) => setMaxTokensDraft(Number(e.target.value) || 384)}
                        className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2 py-1 text-xs text-[var(--text-primary)]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[var(--text-muted)]">Temp</span>
                      <input
                        type="number"
                        step="0.05"
                        min={0}
                        max={1.5}
                        value={tempDraft}
                        onChange={(e) => setTempDraft(Number(e.target.value) || 0)}
                        className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2 py-1 text-xs text-[var(--text-primary)]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[var(--text-muted)]">Timeout (ms)</span>
                      <input
                        type="number"
                        min={1000}
                        max={120000}
                        value={timeoutDraft}
                        onChange={(e) => setTimeoutDraft(Number(e.target.value) || 20000)}
                        className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2 py-1 text-xs text-[var(--text-primary)]"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={savingInferenceCfg}
                      className="studio-btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                    >
                      {savingInferenceCfg ? '...' : isAr ? 'حفظ الإعدادات' : 'Save Tuning'}
                    </button>
                  </form>

                  {localStatus?.policy && (
                    <div
                      data-testid="settings-policy-audit-box"
                      className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-1.5 text-[11px]"
                    >
                      <div className="font-semibold text-[var(--text-primary)] flex items-center justify-between gap-2">
                        <span>{isAr ? 'سجل سياسة العزل الأوفلاين' : 'Offline Network Isolation Log'}</span>
                        <span className="font-mono-tabular text-[var(--text-muted)]">
                          {localStatus.policy.blockedCount} blocked · {localStatus.policy.allowedCount} allowed
                        </span>
                      </div>
                      {localStatus.policy.recentLogs.length === 0 ? (
                        <div className="text-[var(--text-muted)]">
                          {isAr ? 'لم يتم رصد أي محاولة اتصال خارجية.' : 'No outbound network policy events recorded.'}
                        </div>
                      ) : (
                        <div className="max-h-32 overflow-y-auto space-y-1">
                          {localStatus.policy.recentLogs.slice(0, 6).map((log) => (
                            <div key={log.id} className="text-[10px] font-mono-tabular text-[var(--text-secondary)] truncate">
                              [{log.allowed ? 'ALLOWED' : 'BLOCKED'}] {log.category} · {log.source} · {log.targetUrl}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Role-Based Access Control (RBAC) */}
        <div className="pt-4 border-t border-[var(--border-hairline)] space-y-2.5">
          <label htmlFor="settings-role-select" className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'دور وصلاحية المشغل (RBAC)' : 'Operator Role (RBAC)'}</span>
          </label>
          <select
            id="settings-role-select"
            data-testid="settings-role-select"
            aria-label={isAr ? 'دور وصلاحية المشغل (RBAC)' : 'Operator Role (RBAC)'}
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

import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  HardDrive,
  Mic,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  deleteLocalModelPack,
  importLocalModelPack,
  listLocalModels,
  setActiveModelId,
} from '../../agent/offlineModelManager';
import {
  downloadWhisperModel,
  removeLocalWhisperModel,
} from '../../agent/offlineSttEngine';
import {
  saveVoiceConfig,
  speakQueuedResponse,
  type AudioInputDeviceInfo,
  type VoiceCapabilities,
  type VoiceSynthesisConfig,
} from '../../agent/voiceEngine';
import {
  prewarmWhisperOfflineRuntime,
  saveVoiceSttSettings,
  WHISPER_MULTILINGUAL_MODELS,
} from '../../agent/voiceSttConfig';
import type {
  DeviceAiCapabilities,
  SttDownloadProgress,
  SttLanguageOption,
  VoiceSttSettings,
  WhisperModelId,
} from '../../shared/agentTypes';
import type { UILanguage } from '../../shared/types';

interface AgentModelsVoicePanelProps {
  lang: UILanguage;
  caps: DeviceAiCapabilities | null;
  sttSettings: VoiceSttSettings;
  whisperCacheMap: Record<
    string,
    { installed: boolean; bundledLocally?: boolean; filesCount: number; approxBytes: number }
  >;
  voiceCfg: VoiceSynthesisConfig;
  voiceCaps: VoiceCapabilities;
  audioDevices: AudioInputDeviceInfo[];
  selectedMicId: string;
  onSelectMic: (deviceId: string) => void;
  onChangeSttSettings: (next: VoiceSttSettings) => void;
  onChangeVoiceCfg: (next: VoiceSynthesisConfig) => void;
  onRefreshModels: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const AgentModelsVoicePanel: React.FC<AgentModelsVoicePanelProps> = ({
  lang,
  caps,
  sttSettings,
  whisperCacheMap,
  voiceCfg,
  voiceCaps,
  audioDevices,
  selectedMicId,
  onSelectMic,
  onChangeSttSettings,
  onChangeVoiceCfg,
  onRefreshModels,
  onNotify,
}) => {
  const isAr = lang === 'ar';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busyModelId, setBusyModelId] = useState<string | null>(null);
  const [dlProgress, setDlProgress] = useState<SttDownloadProgress | null>(null);
  const [prewarming, setPrewarming] = useState(false);
  const [prewarmStatus, setPrewarmStatus] = useState<string | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const localModels = listLocalModels(caps);

  const handleLoadOrDownloadWhisper = async (modelId: WhisperModelId) => {
    setBusyModelId(modelId);
    setDlProgress(null);
    try {
      const res = await downloadWhisperModel(modelId, (p) => setDlProgress(p));
      await onRefreshModels();
      onNotify(
        isAr
          ? `تم تجهيز نموذج الصوت (${res.backend.toUpperCase()})`
          : `Speech model ready (${res.backend.toUpperCase()})`,
        'success'
      );
    } catch (err: any) {
      onNotify(err?.message || (isAr ? 'تعذر تجهيز النموذج المحلي' : 'Failed to prepare local model'), 'error');
    } finally {
      setBusyModelId(null);
      setDlProgress(null);
    }
  };

  const handleRemoveWhisper = async (modelId: WhisperModelId) => {
    setBusyModelId(modelId);
    try {
      await removeLocalWhisperModel(modelId);
      await onRefreshModels();
      onNotify(
        isAr ? 'تم مسح الملفات المؤقتة لهذا النموذج' : `Cleared cached weights for ${modelId}`,
        'info'
      );
    } finally {
      setBusyModelId(null);
    }
  };

  const handlePrewarmRuntime = async () => {
    setPrewarming(true);
    setPrewarmStatus(isAr ? 'جاري حفظ ملفات الاستماع محلياً...' : 'Saving offline speech files...');
    try {
      const res = await prewarmWhisperOfflineRuntime('Xenova/whisper-tiny', (done, total) => {
        setPrewarmStatus(`${done}/${total}`);
      });
      await onRefreshModels();
      const msg =
        res.errors.length === 0
          ? isAr
            ? `جاهز للعمل بدون إنترنت (${res.cachedCount}/${res.totalCount} ملف محفوظ).`
            : `Offline speech files ready (${res.cachedCount}/${res.totalCount} saved).`
          : isAr
          ? `اكتمل مع ${res.errors.length} ملاحظات (${res.cachedCount}/${res.totalCount}).`
          : `Completed with ${res.errors.length} note(s) (${res.cachedCount}/${res.totalCount}).`;
      setPrewarmStatus(msg);
      onNotify(msg, res.errors.length === 0 ? 'success' : 'error');
    } finally {
      setPrewarming(false);
    }
  };

  const handleImportPack = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const entry = await importLocalModelPack(file);
      setActiveModelId(entry.id);
      await onRefreshModels();
      onNotify(
        isAr ? `تمت إضافة الحزمة المحلية: ${entry.name}` : `Imported local pack: ${entry.name}`,
        'success'
      );
    } catch (err: any) {
      onNotify(err?.message || 'Import failed', 'error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleTestSpeech = () => {
    const sample = isAr
      ? 'أهلاً بك في تشيرشلي. جاهز لمساعدتك في اجتماع النهاردة.'
      : 'Welcome to Churchly. Your local service companion is ready.';
    const res = speakQueuedResponse(sample, lang, { ...voiceCfg, enabled: true, muted: false });
    if (!res.spoken) {
      onNotify(
        isAr
          ? 'الجهاز الحالي لا يحتوي على صوت عربي مثبت. على ويندوز: افتح الإعدادات ← الوقت واللغة ← الكلام وأضف العربية (مصر).'
          : 'No Arabic speech voice installed on this device yet. On Windows: Settings -> Time & language -> Speech -> Add Arabic (Egypt).',
        'info'
      );
    }
  };

  return (
    <div className="space-y-4">
      {/* Everyday Voice & Microphone Preferences */}
      <section className="p-4 studio-well rounded-2xl space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Mic className="w-4 h-4 text-[var(--accent-ink)]" />
              <span>{isAr ? 'الاستماع والميكروفون' : 'Listening & Microphone'}</span>
            </h4>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {isAr
                ? 'صوتك بيتحول لكلام على جهازك مباشرة بدون إرساله لأي موقع.'
                : 'Your voice is transcribed locally on your device — never sent online.'}
            </p>
          </div>
          <button
            type="button"
            disabled={prewarming}
            data-testid="prewarm-offline-runtime-btn"
            onClick={handlePrewarmRuntime}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl cursor-pointer min-h-[40px]"
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>
              {prewarming
                ? isAr
                  ? 'جاري الحفظ...'
                  : 'Saving...'
                : isAr
                ? 'تجهيز للعمل بدون نت'
                : 'Save for Offline'}
            </span>
          </button>
        </div>

        {prewarmStatus && (
          <div className="text-xs font-mono-tabular text-[var(--accent-ink)] px-3 py-2 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-hairline)]">
            {prewarmStatus}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              {isAr ? 'الميكروفون المستخدم' : 'Microphone'}
            </span>
            <select
              value={selectedMicId}
              onChange={(e) => onSelectMic(e.target.value)}
              className="w-full min-h-[40px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">{isAr ? 'ميكروفون الجهاز الافتراضي' : 'Device Default Microphone'}</option>
              {audioDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              {isAr ? 'لغة الكلام' : 'Spoken Language'}
            </span>
            <select
              value={sttSettings.language}
              onChange={(e) => {
                const next = { ...sttSettings, language: e.target.value as SttLanguageOption };
                saveVoiceSttSettings(next);
                onChangeSttSettings(next);
              }}
              className="w-full min-h-[40px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="ar">{isAr ? 'العربية / اللهجة المصرية' : 'Arabic / Egyptian'}</option>
              <option value="en">English</option>
              <option value="auto">{isAr ? 'اكتشاف تلقائي' : 'Auto Detect'}</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] cursor-pointer min-h-[42px]">
            <input
              type="checkbox"
              checked={sttSettings.autoSend}
              onChange={(e) => {
                const next = { ...sttSettings, autoSend: e.target.checked };
                saveVoiceSttSettings(next);
                onChangeSttSettings(next);
              }}
              className="w-4 h-4 accent-[var(--accent-primary)] rounded"
            />
            <span>{isAr ? 'إرسال تلقائي بعد انتهاء الكلام' : 'Send automatically after listening'}</span>
          </label>
          <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] cursor-pointer min-h-[42px]">
            <input
              type="checkbox"
              checked={sttSettings.egyptianArabicPriority}
              onChange={(e) => {
                const next = { ...sttSettings, egyptianArabicPriority: e.target.checked };
                saveVoiceSttSettings(next);
                onChangeSttSettings(next);
              }}
              className="w-4 h-4 accent-[var(--accent-primary)] rounded"
            />
            <span>{isAr ? 'أولوية فهم اللهجة المصرية' : 'Prefer Egyptian Arabic'}</span>
          </label>
        </div>

        {/* Speech Accuracy Options (Whisper Models in plain language) */}
        <div className="space-y-2 pt-1">
          <div className="text-xs font-medium text-[var(--text-secondary)]">
            {isAr ? 'مستوى دقة الاستماع الأوفلاين' : 'Offline Listening Quality'}
          </div>
          {WHISPER_MULTILINGUAL_MODELS.map((m) => {
            const cache = whisperCacheMap[m.id];
            const isSelected = sttSettings.modelId === m.id;
            const isBusy = busyModelId === m.id;
            const friendlyLabel =
              m.id === 'Xenova/whisper-tiny'
                ? isAr
                  ? 'سريع وخفيف (مناسب لكل الأجهزة)'
                  : 'Fast & Compact (Recommended)'
                : m.id === 'Xenova/whisper-base'
                ? isAr
                  ? 'دقة متوازنة للأسماء والآيات'
                  : 'Balanced Accuracy'
                : isAr
                ? 'أعلى دقة للهجة المصرية'
                : 'Highest Accuracy';
            return (
              <div
                key={m.id}
                className={`p-3 rounded-xl border space-y-2 ${
                  isSelected
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]/60'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                      <span>{friendlyLabel}</span>
                      {cache?.bundledLocally && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--semantic-success)] font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {isAr ? 'جاهز على الجهاز' : 'Ready on device'}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {isAr ? m.descriptionAr : m.descriptionEn}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...sttSettings, modelId: m.id };
                        saveVoiceSttSettings(next);
                        onChangeSttSettings(next);
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer min-h-[36px] ${
                        isSelected ? 'studio-btn-primary' : 'studio-btn-secondary'
                      }`}
                    >
                      {isSelected ? (isAr ? 'مُختار' : 'Active') : isAr ? 'اختيار' : 'Use'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleLoadOrDownloadWhisper(m.id)}
                      className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg cursor-pointer min-h-[36px]"
                      title={cache?.installed ? 'Warm up speech model' : 'Download to device'}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {isBusy
                          ? '...'
                          : cache?.bundledLocally
                          ? isAr
                            ? 'تجهيز'
                            : 'Prepare'
                          : cache?.installed
                          ? isAr
                            ? 'تجهيز'
                            : 'Load'
                          : `${m.approxDownloadMb}MB`}
                      </span>
                    </button>
                    {cache?.installed && !cache?.bundledLocally && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRemoveWhisper(m.id)}
                        className="p-2 text-[var(--semantic-danger)] hover:bg-[var(--bg-surface-hover)] rounded-lg cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
                        aria-label="Delete model cache"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                {isBusy && dlProgress && (
                  <div className="text-[11px] font-mono-tabular text-[var(--accent-ink)]">
                    {dlProgress.statusLabel} {dlProgress.file ? `· ${dlProgress.file}` : ''}{' '}
                    {dlProgress.progress !== null ? `(${dlProgress.progress}%)` : ''}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Spoken Reply Preferences */}
      <section className="p-4 studio-well rounded-2xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            {voiceCfg.muted || !voiceCfg.enabled ? (
              <VolumeX className="w-4 h-4 text-[var(--text-muted)]" />
            ) : (
              <Volume2 className="w-4 h-4 text-[var(--accent-ink)]" />
            )}
            <span>{isAr ? 'الرد الصوتي للمساعد' : 'Spoken Replies'}</span>
          </div>
          <button
            type="button"
            onClick={handleTestSpeech}
            className="studio-btn-secondary px-3 py-1.5 text-xs font-medium rounded-xl cursor-pointer min-h-[38px]"
          >
            {isAr ? 'اختبار الصوت' : 'Test Voice'}
          </button>
        </div>

        <label className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs cursor-pointer">
          <span className="text-[var(--text-primary)] font-medium">
            {isAr ? 'تشغيل النطق التلقائي للردود' : 'Speak replies aloud automatically'}
          </span>
          <input
            type="checkbox"
            checked={voiceCfg.enabled && !voiceCfg.muted}
            onChange={(e) => {
              const next = { ...voiceCfg, enabled: e.target.checked, muted: !e.target.checked };
              saveVoiceConfig(next);
              onChangeVoiceCfg(next);
            }}
            className="w-4 h-4 accent-[var(--accent-primary)] rounded"
          />
        </label>

        {voiceCaps.arabicVoices.length === 0 && (
          <p className="text-xs text-[var(--semantic-warning)] bg-[var(--bg-surface)] p-3 rounded-xl border border-[var(--border-hairline)] leading-relaxed">
            {isAr
              ? 'ملاحظة: الجهاز الحالي لا يحتوي على صوت عربي مثبت للنطق. على Windows 10/11: افتح الإعدادات ← الوقت واللغة ← الكلام وأضف حزمة العربية (مصر) لتفعيل نطق Microsoft Hoda محلياً.'
              : 'Note: No native Arabic voice is installed on this OS yet. On Windows 10/11, install Arabic (Egypt) in Settings -> Time & language -> Speech to enable offline Arabic replies.'}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              {isAr ? 'الصوت المختار' : 'Voice'}
            </span>
            <select
              value={voiceCfg.voiceURI}
              onChange={(e) => {
                const next = { ...voiceCfg, voiceURI: e.target.value };
                saveVoiceConfig(next);
                onChangeVoiceCfg(next);
              }}
              className="w-full min-h-[40px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">{isAr ? 'اختيار تلقائي حسب اللغة' : 'Auto by Language'}</option>
              {voiceCaps.allVoices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
              {isAr ? `سرعة النطق (${voiceCfg.rate.toFixed(1)}x)` : `Speech Rate (${voiceCfg.rate.toFixed(1)}x)`}
            </span>
            <div className="h-[40px] flex items-center px-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
              <input
                type="range"
                min={0.7}
                max={1.4}
                step={0.1}
                value={voiceCfg.rate}
                onChange={(e) => {
                  const next = { ...voiceCfg, rate: Number(e.target.value) };
                  saveVoiceConfig(next);
                  onChangeVoiceCfg(next);
                }}
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>
          </label>
        </div>
      </section>

      {/* Progressive Disclosure: Technical Diagnostics & Custom Model Packs */}
      <section className="studio-well rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowDiagnostics((v) => !v)}
          className="w-full p-3.5 flex items-center justify-between gap-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer min-h-[44px]"
        >
          <span className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'التفاصيل التقنية وتشخيص الجهاز' : 'Technical Diagnostics & Custom Packs'}</span>
          </span>
          {showDiagnostics ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showDiagnostics && (
          <div className="px-4 pb-4 pt-1 space-y-3 border-t border-[var(--border-hairline)]">
            <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[var(--text-muted)]">
              <span>{caps?.online ? 'Network: Online' : 'Network: Offline'}</span>
              <span>
                AR Voices: {voiceCaps.arabicVoices.length} · EN Voices: {voiceCaps.englishVoices.length}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                <div className="text-[var(--text-muted)]">WebAssembly / SIMD</div>
                <div className="font-semibold text-[var(--text-primary)] font-mono-tabular">
                  {caps?.wasmSupported ? (caps.wasmSimdSupported ? 'WASM + SIMD Ready' : 'WASM Ready') : 'Unsupported'}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                <div className="text-[var(--text-muted)]">WebGPU</div>
                <div className="font-semibold text-[var(--text-primary)] truncate">
                  {caps?.webGpuSupported ? caps.webGpuAdapterName || 'Enabled' : isAr ? 'غير متاح (WASM نشط)' : 'Unavailable (WASM active)'}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                <div className="text-[var(--text-muted)]">{isAr ? 'مساحة التخزين' : 'Browser Storage'}</div>
                <div className="font-semibold text-[var(--text-primary)] font-mono-tabular">
                  {caps?.storageQuotaMb ? `${caps.storageUsedMb ?? 0} / ${caps.storageQuotaMb} MB` : 'IndexedDB Ready'}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                <div className="text-[var(--text-muted)]">{isAr ? 'الحزم المسجلة' : 'Local Engines'}</div>
                <div className="font-semibold text-[var(--text-primary)] font-mono-tabular">
                  {localModels.length}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-xs font-medium text-[var(--text-primary)]">
                {isAr ? 'حزم النماذج والقواميس المحلية' : 'Local Engines & Custom Packs'}
              </span>
              <label className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-xl cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{isAr ? 'استيراد حزمة' : 'Import Pack'}</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.bin,.onnx,.txt"
                  onChange={handleImportPack}
                  className="hidden"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              {localModels.map((m) => (
                <div
                  key={m.id}
                  className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--text-primary)] truncate">{m.name}</div>
                    <div className="text-[var(--text-muted)] truncate">
                      {isAr ? m.descriptionAr : m.descriptionEn}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 font-mono-tabular">
                    <span className="text-[var(--text-muted)]">{m.status}</span>
                    {m.kind === 'local_lexicon_pack' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteLocalModelPack(m.id);
                          await onRefreshModels();
                        }}
                        className="p-1 text-[var(--semantic-danger)] cursor-pointer"
                        aria-label="Delete pack"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};


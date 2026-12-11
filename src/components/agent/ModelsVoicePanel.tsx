// © 2026 Jonathan. All Rights Reserved.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  FileAudio,
  HardDrive,
  Loader2,
  Mic,
  MicOff,
  Play,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { analyzeIntentInWorker } from '../../agent/nluWorkerClient';
import {
  deleteLocalModelPack,
  getActiveModelId,
  importLocalModelPack,
  inspectDeviceAiCapabilities,
  listLocalModels,
  setActiveModelId,
} from '../../agent/offlineModelManager';
import {
  cancelActiveSttJob,
  downloadWhisperModel,
  isModelLoadedInWorker,
  loadInstalledWhisperModel,
  removeLocalWhisperModel,
  transcribeBlobOffline,
} from '../../agent/offlineSttEngine';
import {
  getVoiceCapabilities,
  speakOfflineResponse,
  startLocalMicCapture,
  stopSpeakingResponse,
  type MicCaptureController,
  type VoiceCapabilities,
  type VoiceSynthesisConfig,
} from '../../agent/voiceEngine';
import {
  getSttStatusDescriptor,
  inspectWhisperCacheForModel,
  WHISPER_MULTILINGUAL_MODELS,
} from '../../agent/voiceSttConfig';
import type {
  DeviceAiCapabilities,
  LocalModelEntry,
  SttDownloadProgress,
  SttEngineStatus,
  SttLanguageOption,
  VoiceSttSettings,
  WhisperModelId,
} from '../../shared/agentTypes';
import type { UILanguage } from '../../shared/types';

interface ModelsVoicePanelProps {
  lang: UILanguage;
  voiceConfig: VoiceSynthesisConfig;
  onChangeVoiceConfig: (next: VoiceSynthesisConfig) => void;
  sttSettings: VoiceSttSettings;
  onChangeSttSettings: (next: VoiceSttSettings) => void;
  onSttStatusChanged?: (status: SttEngineStatus) => void;
  onUseRecognizedText?: (text: string, autoSendNow: boolean) => void;
  onModelChanged: (modelName: string) => void;
}

export const ModelsVoicePanel: React.FC<ModelsVoicePanelProps> = ({
  lang,
  voiceConfig,
  onChangeVoiceConfig,
  sttSettings,
  onChangeSttSettings,
  onSttStatusChanged,
  onUseRecognizedText,
  onModelChanged,
}) => {
  const isAr = lang === 'ar';
  const [caps, setCaps] = useState<DeviceAiCapabilities | null>(null);
  const [models, setModels] = useState<LocalModelEntry[]>([]);
  const [activeId, setActiveId] = useState<string>(getActiveModelId());
  const [voiceCaps, setVoiceCaps] = useState<VoiceCapabilities>(() => getVoiceCapabilities());
  const [packMsg, setPackMsg] = useState('');

  // Offline Whisper STT manager states
  const [sttStatus, setSttStatus] = useState<SttEngineStatus>('model_not_installed');
  const [whisperCacheMap, setWhisperCacheMap] = useState<
    Record<string, { installed: boolean; filesCount: number; approxBytes: number }>
  >({});
  const [downloadProgress, setDownloadProgress] = useState<SttDownloadProgress | null>(null);
  const [sttError, setSttError] = useState('');
  const [sttNotice, setSttNotice] = useState('');
  const [isLoadedInMemory, setIsLoadedInMemory] = useState(false);

  // Microphone Test + Recognition Test states
  const [micTestActive, setMicTestActive] = useState(false);
  const [micTestLevel, setMicTestLevel] = useState(0);
  const [testAudio, setTestAudio] = useState<{ blob: Blob; url: string; durationSec: number } | null>(null);
  const [testTranscript, setTestTranscript] = useState<{
    rawText: string;
    nluKind: string;
    backendUsed: string;
    processingMs: number;
  } | null>(null);
  const [runningRecognitionTest, setRunningRecognitionTest] = useState(false);
  const micTestRef = useRef<MicCaptureController | null>(null);
  const sttStatusRef = useRef<SttEngineStatus>('model_not_installed');

  const updateSttStatus = useCallback(
    (next: SttEngineStatus) => {
      sttStatusRef.current = next;
      setSttStatus(next);
      onSttStatusChanged?.(next);
    },
    [onSttStatusChanged]
  );

  const refreshAll = useCallback(async () => {
    const c = await inspectDeviceAiCapabilities();
    setCaps(c);
    setModels(listLocalModels(c));
    setActiveId(getActiveModelId());
    setVoiceCaps(getVoiceCapabilities());

    const cacheEntries: Record<string, { installed: boolean; filesCount: number; approxBytes: number }> = {};
    for (const wm of WHISPER_MULTILINGUAL_MODELS) {
      cacheEntries[wm.id] = await inspectWhisperCacheForModel(wm.id);
    }
    setWhisperCacheMap(cacheEntries);
    setIsLoadedInMemory(isModelLoadedInWorker(sttSettings.modelId));

    if (!c.wasmSupported || !c.webWorkerSupported) {
      updateSttStatus('unsupported');
    } else {
      const prev = sttStatusRef.current;
      if (prev !== 'downloading' && prev !== 'loading' && prev !== 'transcribing') {
        const selectedInstalled = cacheEntries[sttSettings.modelId]?.installed;
        updateSttStatus(selectedInstalled ? 'ready' : 'model_not_installed');
      }
    }
  }, [sttSettings.modelId, updateSttStatus]);

  useEffect(() => {
    const url = testAudio?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [testAudio?.url]);

  useEffect(() => {
    refreshAll();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const onVoices = () => setVoiceCaps(getVoiceCapabilities());
      window.speechSynthesis.addEventListener?.('voiceschanged', onVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
        micTestRef.current?.cancel();
      };
    }
    return () => {
      micTestRef.current?.cancel();
    };
  }, [refreshAll]);

  const handleImportPack = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const entry = await importLocalModelPack(file);
    setPackMsg(
      isAr ? `تم استيراد الحزمة "${entry.name}" وحفظها في IndexedDB.` : `Imported "${entry.name}" into IndexedDB.`
    );
    await refreshAll();
    e.target.value = '';
  };

  const handleSelectModel = (model: LocalModelEntry) => {
    if (model.status === 'unsupported' || model.status === 'available') return;
    setActiveModelId(model.id);
    setActiveId(model.id);
    setModels(listLocalModels(caps));
    onModelChanged(model.name);
  };

  const handleDeletePack = async (id: string) => {
    await deleteLocalModelPack(id);
    await refreshAll();
    onModelChanged('Churchly Local NLU + Semantic SQLite Engine');
  };

  const handleDownloadWhisper = async (modelId: WhisperModelId) => {
    setSttError('');
    setSttNotice('');
    setDownloadProgress({
      modelId,
      progress: null,
      statusLabel: isAr ? 'بدء تحميل ملفات النموذج...' : 'Starting model download...',
    });
    updateSttStatus('downloading');
    try {
      const res = await downloadWhisperModel(modelId, (prog) => {
        setDownloadProgress(prog);
      });
      setDownloadProgress(null);
      setIsLoadedInMemory(true);
      updateSttStatus('ready');
      setSttNotice(
        isAr
          ? `تم تحميل وتخزين نموذج "${modelId}" محلياً (${res.backend.toUpperCase()}). يعمل الآن 100% أوفلاين!`
          : `Downloaded & cached "${modelId}" locally (${res.backend.toUpperCase()}). Ready 100% offline!`
      );
      await refreshAll();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setDownloadProgress(null);
      if (msg.includes('CANCELLED_BY_USER')) {
        updateSttStatus('model_not_installed');
        setSttNotice(isAr ? 'تم إلغاء التحميل.' : 'Model download cancelled.');
      } else {
        updateSttStatus('failed');
        setSttError(
          isAr
            ? `تعذر تحميل نموذج الكلام المحلي: ${msg}`
            : `Failed to download local speech model: ${msg}`
        );
      }
    }
  };

  const handleLoadWhisper = async (modelId: WhisperModelId) => {
    setSttError('');
    setSttNotice('');
    updateSttStatus('loading');
    try {
      const res = await loadInstalledWhisperModel(modelId, (prog) => setDownloadProgress(prog));
      setDownloadProgress(null);
      setIsLoadedInMemory(true);
      updateSttStatus('ready');
      setSttNotice(
        isAr
          ? `تم تحميل النموذج في الذاكرة المحلية (${res.backend.toUpperCase()}) وجاهز للتفريغ الفوري.`
          : `Loaded local speech model in ${res.backend.toUpperCase()} worker memory.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setDownloadProgress(null);
      updateSttStatus('failed');
      setSttError(msg);
    }
  };

  const handleDeleteWhisper = async (modelId: WhisperModelId) => {
    setSttError('');
    setSttNotice('');
    await removeLocalWhisperModel(modelId);
    setIsLoadedInMemory(false);
    updateSttStatus('model_not_installed');
    setSttNotice(
      isAr ? `تم حذف ملفات النموذج "${modelId}" من التخزين المحلي.` : `Deleted cached model "${modelId}".`
    );
    await refreshAll();
  };

  const runRecognitionOnBlob = async (blob: Blob) => {
    setSttError('');
    setTestTranscript(null);
    setRunningRecognitionTest(true);
    updateSttStatus('transcribing');
    try {
      const res = await transcribeBlobOffline({
        blob,
        modelId: sttSettings.modelId,
        language: sttSettings.language,
      });
      const nlu = await analyzeIntentInWorker(res.rawText);
      setTestTranscript({
        rawText: res.rawText,
        nluKind: nlu.parsed.kind,
        backendUsed: res.backendUsed,
        processingMs: res.processingMs,
      });
      updateSttStatus('completed');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      updateSttStatus('failed');
      setSttError(msg);
    } finally {
      setRunningRecognitionTest(false);
    }
  };

  const handleToggleMicTest = async () => {
    if (micTestActive) {
      micTestRef.current?.stop();
      micTestRef.current = null;
      setMicTestActive(false);
      setMicTestLevel(0);
      return;
    }
    setSttError('');
    const ctrl = await startLocalMicCapture({
      onLevel: (lvl) => setMicTestLevel(lvl),
      onRecordedBlob: (blob, durationSec) => {
        const url = URL.createObjectURL(blob);
        setTestAudio({ blob, url, durationSec });
      },
      onError: (msgAr, msgEn) => {
        setMicTestActive(false);
        setSttError(isAr ? msgAr : msgEn);
      },
    });
    if (ctrl) {
      micTestRef.current = ctrl;
      setMicTestActive(true);
    }
  };

  const handleTestAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setTestAudio({ blob: file, url, durationSec: 0 });
    e.target.value = '';
    if (whisperCacheMap[sttSettings.modelId]?.installed) {
      await runRecognitionOnBlob(file);
    }
  };

  const stDesc = getSttStatusDescriptor(sttStatus, isAr);

  return (
    <div className="space-y-5" data-testid="agent-v2-models-voice-panel">
      {/* SECTION A: OFFLINE WHISPER SPEECH-TO-TEXT & AUTO-SEND ENGINE */}
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Mic className="w-4 h-4 text-[#D6B56D]" />
            <div>
              <h3 className="text-sm font-bold text-[#F8F7F2]">
                {isAr
                  ? 'محرك التعرف الصوتي المحلي 100% أوفلاين (Whisper Browser STT)'
                  : '100% Offline Browser Speech-to-Text Engine (Whisper)'}
              </h3>
              <p className="text-[11px] text-[#AAB4C9]">
                {isAr
                  ? 'تحويل الكلام العربي والمصري والإنجليزي إلى نص داخل المتصفح عبر WebGPU/WASM بدون رفع الصوت لأي خادم.'
                  : 'Transcribes Egyptian Arabic, MSA, and English directly in your browser via WebGPU/WASM with zero audio uploads.'}
              </p>
            </div>
          </div>

          <span
            data-testid="panel-stt-status-badge"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold ${
              stDesc.tone === 'success'
                ? 'bg-[#38B982]/15 text-[#38B982] border border-[#38B982]/35'
                : stDesc.tone === 'gold'
                ? 'bg-[#D6B56D]/20 text-[#D6B56D] border border-[#D6B56D]/40'
                : stDesc.tone === 'error'
                ? 'bg-[#E36B70]/15 text-[#E36B70] border border-[#E36B70]/40'
                : 'bg-[#101A38] text-[#AAB4C9] border border-[rgba(214,181,109,0.2)]'
            }`}
          >
            {(sttStatus === 'downloading' || sttStatus === 'loading' || sttStatus === 'transcribing') && (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            )}
            <span>
              [{stDesc.code}] {stDesc.label}
            </span>
          </span>
        </div>

        {/* Voice Engine Settings Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {/* Offline STT ON/OFF */}
          <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3 flex items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-[#F8F7F2]">
                {isAr ? 'التعرف الصوتي أوفلاين' : 'Offline Speech Recognition'}
              </div>
              <div className="text-[10px] text-[#8994AA]">
                {isAr ? 'تفريغ الميكروفون محلياً' : 'Local browser STT'}
              </div>
            </div>
            <button
              type="button"
              data-testid="stt-setting-enabled-btn"
              onClick={() => onChangeSttSettings({ ...sttSettings, enabled: !sttSettings.enabled })}
              className={`px-3 py-1 rounded font-bold text-[11px] ${
                sttSettings.enabled ? 'bg-[#38B982] text-slate-950' : 'bg-[#1C2B50] text-[#AAB4C9]'
              }`}
            >
              {sttSettings.enabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Auto-Send ON/OFF */}
          <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3 flex items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-[#F8F7F2]">
                {isAr ? 'الإرسال التلقائي بعد التعرف على الصوت' : 'Auto Send After Voice Recognition'}
              </div>
              <div className="text-[10px] text-[#8994AA]">
                {isAr ? 'تشغيل المساعد فوراً عند النجاح' : 'Submit to AI Agent when ready'}
              </div>
            </div>
            <button
              type="button"
              data-testid="stt-setting-autosend-btn"
              onClick={() => onChangeSttSettings({ ...sttSettings, autoSend: !sttSettings.autoSend })}
              className={`px-3 py-1 rounded font-bold text-[11px] ${
                sttSettings.autoSend ? 'bg-[#D6B56D] text-slate-950' : 'bg-[#1C2B50] text-[#AAB4C9]'
              }`}
            >
              {sttSettings.autoSend ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Language Selection */}
          <label className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3 flex flex-col justify-between gap-1.5">
            <span className="font-semibold text-[#F8F7F2]">
              {isAr ? 'لغة التعرف الصوتي' : 'Recognition Language'}
            </span>
            <select
              data-testid="stt-setting-language-select"
              value={sttSettings.language}
              onChange={(e) =>
                onChangeSttSettings({
                  ...sttSettings,
                  language: e.target.value as SttLanguageOption,
                })
              }
              className="bg-[#141F3D] border border-[rgba(214,181,109,0.2)] rounded px-2 py-1 text-xs text-[#F8F7F2]"
            >
              <option value="ar">{isAr ? 'العربية (مصر / فصحى)' : 'Arabic (Egyptian / MSA)'}</option>
              <option value="en">{isAr ? 'الإنجليزية (English)' : 'English'}</option>
              <option value="auto">{isAr ? 'تلقائي (عربي + إنجليزي)' : 'Auto-detect (AR + EN)'}</option>
            </select>
          </label>

          {/* Egyptian Arabic Priority */}
          <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3 flex items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-[#F8F7F2]">
                {isAr ? 'أولوية اللهجة المصرية' : 'Egyptian Arabic Priority'}
              </div>
              <div className="text-[10px] text-[#8994AA]">
                {isAr ? 'مصحح الأسفار والأرقام العامية' : 'Egyptian NLU + spoken numbers'}
              </div>
            </div>
            <button
              type="button"
              data-testid="stt-setting-egyptian-btn"
              onClick={() =>
                onChangeSttSettings({
                  ...sttSettings,
                  egyptianArabicPriority: !sttSettings.egyptianArabicPriority,
                })
              }
              className={`px-3 py-1 rounded font-bold text-[11px] ${
                sttSettings.egyptianArabicPriority ? 'bg-[#38B982] text-slate-950' : 'bg-[#1C2B50] text-[#AAB4C9]'
              }`}
            >
              {sttSettings.egyptianArabicPriority ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {/* Multilingual Whisper Model Selector & Cache Manager */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#D6B56D]">
              {isAr
                ? 'اختيار وتثبيت نموذج Whisper متعدد اللغات (يتم حفظه في Cache API للاستخدام أوفلاين):'
                : 'Select & Install Multilingual Whisper Model (persisted in browser Cache API for offline use):'}
            </span>
            <span className="text-[10px] text-[#8994AA]">
              {isLoadedInMemory
                ? isAr
                  ? 'الحالة في الذاكرة: محمل وجاهز'
                  : 'Worker Memory: Loaded'
                : isAr
                ? 'الحالة في الذاكرة: غير محمل بعد'
                : 'Worker Memory: Standby'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {WHISPER_MULTILINGUAL_MODELS.map((wm) => {
              const selected = sttSettings.modelId === wm.id;
              const cacheInfo = whisperCacheMap[wm.id];
              const installed = Boolean(cacheInfo?.installed);
              const isDownloadingThis = downloadProgress?.modelId === wm.id;

              return (
                <div
                  key={wm.id}
                  data-testid={`whisper-model-card-${wm.id}`}
                  className={`bg-[#101A38] border rounded-lg p-3.5 space-y-2.5 flex flex-col justify-between ${
                    selected ? 'border-[#D6B56D]' : 'border-[rgba(214,181,109,0.16)]'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onChangeSttSettings({ ...sttSettings, modelId: wm.id })}
                        className="text-start font-bold text-xs text-[#F8F7F2] hover:text-[#D6B56D]"
                      >
                        {wm.name}
                      </button>
                      <span className="text-[10px] font-mono-tabular text-[#8994AA]">~{wm.approxDownloadMb} MB</span>
                    </div>
                    <p className="text-[11px] text-[#AAB4C9] leading-relaxed">
                      {isAr ? wm.descriptionAr : wm.descriptionEn}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span
                        className={`px-1.5 py-0.5 rounded font-semibold ${
                          installed ? 'bg-[#38B982]/15 text-[#38B982]' : 'bg-[#1C2B50] text-[#8994AA]'
                        }`}
                      >
                        {installed
                          ? isAr
                            ? `مثبت (${cacheInfo?.filesCount || 0} ملفات)`
                            : `Installed (${cacheInfo?.filesCount || 0} files)`
                          : isAr
                          ? 'غير مثبت'
                          : 'Not installed'}
                      </span>
                      {selected && (
                        <span className="px-1.5 py-0.5 rounded bg-[#D6B56D]/20 text-[#D6B56D] font-semibold">
                          {isAr ? 'المختار' : 'Selected'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {!selected && (
                      <button
                        type="button"
                        onClick={() => onChangeSttSettings({ ...sttSettings, modelId: wm.id })}
                        className="px-2.5 py-1.5 rounded bg-[#1C2B50] hover:bg-[#253866] text-[#F8F7F2] text-[11px] font-medium"
                      >
                        {isAr ? 'تحديد' : 'Select'}
                      </button>
                    )}

                    {!installed && (
                      <button
                        type="button"
                        data-testid={`download-whisper-${wm.id}`}
                        disabled={sttStatus === 'downloading' || sttStatus === 'unsupported'}
                        onClick={() => {
                          onChangeSttSettings({ ...sttSettings, modelId: wm.id });
                          void handleDownloadWhisper(wm.id);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#D6B56D] hover:bg-[#B8954E] text-slate-950 font-bold text-[11px] disabled:opacity-45"
                      >
                        <Download className="w-3 h-3" />
                        <span>{isDownloadingThis ? (isAr ? 'جاري التحميل...' : 'Downloading...') : isAr ? 'تحميل النموذج' : 'Download Model'}</span>
                      </button>
                    )}

                    {installed && (
                      <>
                        <button
                          type="button"
                          data-testid={`load-whisper-${wm.id}`}
                          disabled={sttStatus === 'loading'}
                          onClick={() => {
                            onChangeSttSettings({ ...sttSettings, modelId: wm.id });
                            void handleLoadWhisper(wm.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#38B982] text-slate-950 font-bold text-[11px] disabled:opacity-45"
                        >
                          <Play className="w-3 h-3" />
                          <span>{isAr ? 'تجهيز في الذاكرة' : 'Load Model'}</span>
                        </button>
                        <button
                          type="button"
                          data-testid={`delete-whisper-${wm.id}`}
                          onClick={() => void handleDeleteWhisper(wm.id)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded bg-[#E36B70]/15 hover:bg-[#E36B70]/25 text-[#E36B70] text-[11px] font-semibold"
                          title={isAr ? 'حذف النموذج من الكاش' : 'Delete cached model'}
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{isAr ? 'حذف' : 'Delete'}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Real Download Progress Bar */}
        {downloadProgress && (
          <div
            data-testid="whisper-download-progress"
            className="bg-[#101A38] border border-[#D6B56D]/40 rounded-lg p-3 space-y-2 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#D6B56D] font-semibold">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>
                  {downloadProgress.modelId}: {downloadProgress.file || downloadProgress.statusLabel}
                </span>
              </div>
              <div className="flex items-center gap-3">
                {downloadProgress.progress !== null && (
                  <span className="font-mono-tabular font-bold text-[#F8F7F2]">
                    {downloadProgress.progress}%
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    cancelActiveSttJob('CANCELLED_BY_USER');
                    setDownloadProgress(null);
                  }}
                  className="px-2 py-0.5 rounded bg-[#E36B70]/20 text-[#E36B70] text-[11px] font-semibold"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            </div>
            {downloadProgress.progress !== null && (
              <div className="h-2 bg-[#1C2B50] rounded overflow-hidden">
                <div
                  className="h-full bg-[#D6B56D] transition-all duration-150"
                  style={{ width: `${downloadProgress.progress}%` }}
                />
              </div>
            )}
          </div>
        )}

        {sttError && (
          <div className="flex items-center gap-2 bg-[#E36B70]/15 border border-[#E36B70]/40 text-[#E36B70] rounded-lg px-3 py-2 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{sttError}</span>
          </div>
        )}

        {sttNotice && (
          <div className="flex items-center gap-2 bg-[#38B982]/15 border border-[#38B982]/40 text-[#38B982] rounded-lg px-3 py-2 text-xs">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{sttNotice}</span>
          </div>
        )}

        {/* Microphone Test & Local Recognition Test */}
        <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3.5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[#F8F7F2]">
              {isAr ? 'اختبار الميكروفون والتفريغ الصوتي المحلي:' : 'Microphone Test & Local Recognition Test:'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="panel-mic-test-btn"
                onClick={handleToggleMicTest}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold ${
                  micTestActive ? 'bg-[#E36B70] text-slate-950' : 'bg-[#1C2B50] hover:bg-[#253866] text-[#F8F7F2]'
                }`}
              >
                {micTestActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-[#D6B56D]" />}
                <span>
                  {micTestActive
                    ? isAr
                      ? 'إيقاف اختبار المايك'
                      : 'Stop Mic Test'
                    : isAr
                    ? 'اختبار الميكروفون'
                    : 'Microphone Test'}
                </span>
              </button>

              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C2B50] hover:bg-[#253866] text-[#D6B56D] font-semibold cursor-pointer">
                <FileAudio className="w-3.5 h-3.5" />
                <span>{isAr ? 'اختبار ملف صوتي (.wav/.webm)' : 'Test Audio File'}</span>
                <input
                  type="file"
                  accept="audio/*"
                  data-testid="panel-test-audio-file-input"
                  onChange={handleTestAudioFileUpload}
                  className="hidden"
                />
              </label>

              {testAudio && (
                <button
                  type="button"
                  data-testid="panel-run-recognition-test-btn"
                  disabled={runningRecognitionTest || !whisperCacheMap[sttSettings.modelId]?.installed}
                  onClick={() => void runRecognitionOnBlob(testAudio.blob)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D6B56D] hover:bg-[#B8954E] text-slate-950 font-bold disabled:opacity-45"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    {runningRecognitionTest
                      ? isAr
                        ? 'جاري الاختبار...'
                        : 'Testing...'
                      : isAr
                      ? 'اختبار التعرف الصوتي'
                      : 'Recognition Test'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {micTestActive && (
            <div className="flex items-center gap-3">
              <span className="text-[11px] text-[#D6B56D]">{isAr ? 'مستوى الصوت:' : 'Mic Level:'}</span>
              <div className="flex-1 h-2 bg-[#141F3D] rounded overflow-hidden">
                <div
                  className="h-full bg-[#38B982] transition-all duration-75"
                  style={{ width: `${Math.round(micTestLevel * 100)}%` }}
                />
              </div>
            </div>
          )}

          {testAudio && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-[#AAB4C9]">
                {testAudio.durationSec > 0
                  ? isAr
                    ? `عينة اختبار جاهزة (${testAudio.durationSec} ث)`
                    : `Test sample ready (${testAudio.durationSec}s)`
                  : isAr
                  ? 'تم تحميل ملف صوتي للاختبار المحلي'
                  : 'Local audio test file loaded'}
              </span>
              <audio key={testAudio.url} controls src={testAudio.url} className="h-7 max-w-xs" />
            </div>
          )}

          {testTranscript && (
            <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.2)] rounded-lg p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-[#38B982]">
                  {isAr ? 'نتيجة التعرف الصوتي أوفلاين:' : 'Offline Recognition Output:'}
                </span>
                <span className="font-mono text-[#8994AA]">
                  {testTranscript.backendUsed.toUpperCase()} · {testTranscript.processingMs}ms · {testTranscript.nluKind}
                </span>
              </div>
              <p dir="auto" className="text-xs text-[#F8F7F2]">
                {testTranscript.rawText || (isAr ? '(لم يتم اكتشاف كلام)' : '(no speech detected)')}
              </p>
              {testTranscript.rawText && onUseRecognizedText && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onUseRecognizedText(testTranscript.rawText, false)}
                    className="px-3 py-1 rounded bg-[#1C2B50] text-[#F8F7F2] text-[11px] font-medium"
                  >
                    {isAr ? 'إدراج في الصندوق' : 'Insert in Workspace'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUseRecognizedText(testTranscript.rawText, true)}
                    className="px-3 py-1 rounded bg-[#D6B56D] text-slate-950 text-[11px] font-bold"
                  >
                    {isAr ? 'إرسال للمساعد الآن' : 'Send to AI Now'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* SECTION B: EXISTING HARDWARE DIAGNOSTICS + NLU PACKS + TTS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Hardware & Offline Model Packs */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-[#D6B56D]" />
                <h3 className="text-sm font-bold text-[#F8F7F2]">
                  {isAr ? 'فحص قدرات الجهاز والذكاء المحلي' : 'Real Device Capability & Offline Model Manager'}
                </h3>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C2B50] hover:bg-[#253866] border border-[rgba(214,181,109,0.22)] text-xs font-medium text-[#D6B56D] cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{isAr ? 'استيراد حزمة محلية' : 'Import Local Pack'}</span>
                <input type="file" accept=".json,.onnx,.bin" onChange={handleImportPack} className="hidden" />
              </label>
            </div>

            {caps && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-2.5">
                  <div className="text-[10px] text-[#8994AA]">WebGPU</div>
                  <div className={`font-semibold mt-0.5 ${caps.webGpuSupported ? 'text-[#38B982]' : 'text-[#AAB4C9]'}`}>
                    {caps.webGpuSupported ? (isAr ? 'متاح' : 'Available') : isAr ? 'غير متاح' : 'Unavailable'}
                  </div>
                </div>
                <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-2.5">
                  <div className="text-[10px] text-[#8994AA]">WASM + SIMD + Worker</div>
                  <div className="font-semibold text-[#38B982] mt-0.5">
                    {caps.wasmSupported && caps.webWorkerSupported
                      ? caps.wasmSimdSupported
                        ? isAr
                          ? 'جاهز (SIMD)'
                          : 'Ready (SIMD)'
                        : isAr
                        ? 'جاهز'
                        : 'Ready'
                      : 'Partial'}
                  </div>
                </div>
                <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-2.5">
                  <div className="text-[10px] text-[#8994AA]">{isAr ? 'التخزين المحلي' : 'Storage Quota'}</div>
                  <div className="font-mono-tabular font-semibold text-[#F8F7F2] mt-0.5">
                    {caps.storageQuotaMb ? `${caps.storageQuotaMb} MB` : 'IndexedDB'}
                  </div>
                </div>
                <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-2.5">
                  <div className="text-[10px] text-[#8994AA]">{isAr ? 'ذاكرة الجهاز / COOP' : 'RAM / Isolation'}</div>
                  <div className="font-mono-tabular font-semibold text-[#F8F7F2] mt-0.5">
                    {caps.deviceMemoryGb ? `${caps.deviceMemoryGb} GB` : 'N/A'} ·{' '}
                    {caps.crossOriginIsolated ? 'MT' : '1T'}
                  </div>
                </div>
              </div>
            )}

            {packMsg && (
              <div className="text-xs text-[#38B982] bg-[#38B982]/10 border border-[#38B982]/30 rounded-lg px-3 py-2">
                {packMsg}
              </div>
            )}

            <div className="space-y-2.5">
              {models.map((m) => {
                const isActive = activeId === m.id;
                const usable = m.status === 'active' || m.status === 'installed';
                const sizeMb = Math.max(0.1, Math.round((m.sizeBytes / (1024 * 1024)) * 10) / 10);
                return (
                  <div
                    key={m.id}
                    className={`bg-[#101A38] border rounded-lg p-3.5 space-y-1.5 ${
                      isActive ? 'border-[#D6B56D]' : 'border-[rgba(214,181,109,0.16)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <HardDrive className="w-3.5 h-3.5 text-[#D6B56D]" />
                        <span className="text-xs font-bold text-[#F8F7F2]">{m.name}</span>
                        <span className="text-[10px] font-mono-tabular text-[#8994AA]">{sizeMb} MB</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#38B982]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{isAr ? 'نشط الآن' : 'Active'}</span>
                          </span>
                        ) : usable ? (
                          <button
                            type="button"
                            onClick={() => handleSelectModel(m)}
                            className="px-2.5 py-1 rounded bg-[#D6B56D] text-slate-950 text-[11px] font-semibold"
                          >
                            {isAr ? 'تفعيل' : 'Load'}
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#8994AA]">
                            {m.status === 'unsupported'
                              ? isAr
                                ? 'يتطلب WebGPU'
                                : 'Requires WebGPU'
                              : isAr
                              ? 'متاح في قسم Whisper أعلاه'
                              : 'Managed in Whisper section above'}
                          </span>
                        )}
                        {m.id.startsWith('pack_') && (
                          <button
                            type="button"
                            onClick={() => handleDeletePack(m.id)}
                            className="p-1 text-[#E36B70] hover:bg-[#E36B70]/15 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] text-[#AAB4C9]">{isAr ? m.descriptionAr : m.descriptionEn}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Honest Two-Way Voice Output Configuration */}
        <div className="lg:col-span-5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[#D6B56D]" />
            <h3 className="text-sm font-bold text-[#F8F7F2]">
              {isAr ? 'إعدادات النطق الصوتي (TTS الأوفلاين)' : 'Two-Way Offline Voice Output (TTS)'}
            </h3>
          </div>

          <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3 space-y-1.5 text-[11px] text-[#AAB4C9]">
            <div className="flex items-center gap-1.5 font-semibold text-[#F8F7F2]">
              <Mic className="w-3.5 h-3.5 text-[#D6B56D]" />
              <span>{isAr ? 'حالة الإدخال والإخراج الصوتي على هذا الجهاز' : 'Local Voice Hardware Status'}</span>
            </div>
            <p>
              {voiceCaps.arabicVoices.length > 0
                ? isAr
                  ? `يوجد ${voiceCaps.arabicVoices.length} صوت عربي محلي مثبت في النظام للنطق.`
                  : `${voiceCaps.arabicVoices.length} Arabic OS SpeechSynthesis voice(s) detected.`
                : isAr
                ? 'ملاحظة صادقة: المتصفح/النظام الحالي لا يحتوي على صوت نطق عربي (ar-EG) مثبت محلياً. سيتم إظهار الرد نصياً دائماً.'
                : 'Honest note: No local Arabic (ar-EG) SpeechSynthesis voice is installed in this OS/browser. Text replies always display immediately.'}
            </p>
            <p className="text-[#8994AA]">
              {isAr
                ? 'التعرف الصوتي والإخراج الصوتي يبقيان محليين 100% ولا يتم إرسال الصوت لأي خادم سحابي.'
                : 'Both speech recognition and TTS stay 100% local and never send audio to cloud servers.'}
            </p>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3">
              <span className="text-[#F8F7F2] font-medium">
                {isAr ? 'نطق ردود المساعد صوتياً (TTS)' : 'Speak Assistant Responses (TTS)'}
              </span>
              <button
                type="button"
                onClick={() => onChangeVoiceConfig({ ...voiceConfig, enabled: !voiceConfig.enabled })}
                className={`px-3 py-1 rounded font-semibold ${
                  voiceConfig.enabled ? 'bg-[#38B982] text-slate-950' : 'bg-[#1C2B50] text-[#AAB4C9]'
                }`}
              >
                {voiceConfig.enabled ? (isAr ? 'مُفعّل' : 'Enabled') : isAr ? 'مُعطل' : 'Disabled'}
              </button>
            </div>

            <div className="flex items-center justify-between bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3">
              <span className="text-[#F8F7F2] font-medium">{isAr ? 'كتم الصوت' : 'Mute Voice Output'}</span>
              <button
                type="button"
                onClick={() => onChangeVoiceConfig({ ...voiceConfig, muted: !voiceConfig.muted })}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#1C2B50] text-[#F8F7F2]"
              >
                {voiceConfig.muted ? <VolumeX className="w-3.5 h-3.5 text-[#E36B70]" /> : <Volume2 className="w-3.5 h-3.5 text-[#D6B56D]" />}
                <span>{voiceConfig.muted ? (isAr ? 'مكتوم' : 'Muted') : isAr ? 'مسموع' : 'Unmuted'}</span>
              </button>
            </div>

            <label className="block space-y-1">
              <span className="text-[#AAB4C9]">{isAr ? 'اختيار صوت النطق المثبت:' : 'System TTS Voice:'}</span>
              <select
                value={voiceConfig.voiceURI}
                onChange={(e) => onChangeVoiceConfig({ ...voiceConfig, voiceURI: e.target.value })}
                className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-xs text-[#F8F7F2]"
              >
                <option value="">{isAr ? 'اختيار تلقائي حسب اللغة' : 'Auto-select by language'}</option>
                {voiceCaps.allVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[#AAB4C9]">
                <span>{isAr ? 'السرعة' : 'Rate'}</span>
                <span className="font-mono-tabular">{voiceConfig.rate.toFixed(1)}x</span>
              </div>
              <input
                type="range"
                min="0.6"
                max="1.5"
                step="0.1"
                value={voiceConfig.rate}
                onChange={(e) => onChangeVoiceConfig({ ...voiceConfig, rate: Number(e.target.value) })}
                className="w-full accent-[#D6B56D]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[#AAB4C9]">
                <span>{isAr ? 'مستوى الصوت' : 'Volume'}</span>
                <span className="font-mono-tabular">{Math.round(voiceConfig.volume * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.1"
                value={voiceConfig.volume}
                onChange={(e) => onChangeVoiceConfig({ ...voiceConfig, volume: Number(e.target.value) })}
                className="w-full accent-[#D6B56D]"
              />
            </label>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  speakOfflineResponse(
                    isAr ? 'مساعد تشيرشلي المحلي جاهز للخدمة' : 'Churchly offline assistant is ready.',
                    lang,
                    voiceConfig
                  )
                }
                className="flex-1 py-2 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs"
              >
                {isAr ? 'اختبار النطق' : 'Test Voice'}
              </button>
              <button
                type="button"
                onClick={stopSpeakingResponse}
                className="px-4 py-2 rounded-lg bg-[#1C2B50] text-[#F8F7F2] text-xs font-medium"
              >
                {isAr ? 'إيقاف الصوت' : 'Stop'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

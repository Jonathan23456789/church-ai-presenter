import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Send,
  Check,
  X,
  ShieldCheck,
  AudioLines,
  Loader2,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useT } from '../i18n';
import { transcribeBlobOffline } from '../agent/offlineSttEngine';
import { loadVoiceSttSettings } from '../agent/voiceSttConfig';
import { EDITORIAL_EASE, LiveBeacon } from './ui/MotionPrimitives';
import { useToast } from './ui/ToastProvider';
import type {
  AIMode,
  AiRequestStatus,
  BibleTranslationCode,
  PresentationState,
  UILanguage,
  VoiceAnalysisResponse,
} from '../shared/types';

interface VoiceAssistantViewProps {
  lang: UILanguage;
  state: PresentationState;
  defaultTranslation: BibleTranslationCode;
  aiMode: AIMode;
  aiStatus?: AiRequestStatus | null;
  onUpdateControls: (updates: Record<string, unknown>) => void;
  onConfirmSuggestion: (id: string) => void;
  onDismissSuggestion: (id: string) => void;
  onChangeAIMode: (mode: AIMode) => void;
}

interface UiBilingualError {
  messageAr: string;
  messageEn: string;
  statusCode?: number;
  code?: string;
  retryable?: boolean;
  attempts?: number;
}

interface SpeechRecEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

interface SpeechRecInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecEvent) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const EGYPTIAN_PRESETS = [
  {
    label: 'وعظ (لا يقاطع الشاشة)',
    text: 'لأن الله هكذا أحب العالم حتى بذل ابنه الوحيد لكي لا يهلك كل من يؤمن به',
  },
  {
    label: 'طلب مرجع كتابي (يوحنا 3:16)',
    text: 'افتحوا إنجيل يوحنا الإصحاح الثالث والعدد السادس عشر',
  },
  {
    label: 'طلب ترنيمة بالاسم',
    text: 'اعرض ترنيمة عجيبة نعمة ربي',
  },
  {
    label: 'بحث في كلمات الترانيم',
    text: 'ابحث عن ترنيمة فيها كلمة يسوع',
  },
  {
    label: 'الانتقال لمقطع محدد',
    text: 'اعرض المقطع الثاني',
  },
  {
    label: 'أمر مباشر (الآية التالية)',
    text: 'الآية التالية',
  },
  {
    label: 'بحث شامل: ليك وحدك',
    text: 'هات ترنيمة ليك وحدك',
  },
  {
    label: 'بحث شامل: Amazing Grace',
    text: 'Find the hymn that starts with Amazing Grace',
  },
  {
    label: 'اعرض النتيجة الأولى',
    text: 'اعرض النتيجة الأولى',
  },
  {
    label: 'احفظ الترنيمة في مكتبتي',
    text: 'احفظ الترنيمة في مكتبتي',
  },
  {
    label: 'حديث عام',
    text: 'مساء الخير يا إخوة وأهلاً بكم في اجتماع النهاردة',
  },
];

function toFriendlyUiError(payload: unknown, rawFallback?: string): UiBilingualError {
  const obj = (payload && typeof payload === 'object' ? payload : {}) as {
    errorAr?: string;
    messageAr?: string;
    errorEn?: string;
    messageEn?: string;
    error?: string;
    httpStatus?: number;
    statusCode?: number;
    code?: string;
    retryable?: boolean;
    attempts?: number;
  };

  if (obj.errorAr && obj.errorEn) {
    return {
      messageAr: obj.errorAr,
      messageEn: obj.errorEn,
      statusCode: obj.httpStatus || obj.statusCode,
      code: obj.code,
      retryable: obj.retryable,
      attempts: obj.attempts,
    };
  }
  if (obj.messageAr && obj.messageEn) {
    return {
      messageAr: obj.messageAr,
      messageEn: obj.messageEn,
      statusCode: obj.httpStatus || obj.statusCode,
      code: obj.code,
      retryable: obj.retryable,
      attempts: obj.attempts,
    };
  }

  const raw = String(obj.error || rawFallback || '');
  if (/503|UNAVAILABLE|overloaded/i.test(raw)) {
    return {
      messageAr:
        'خدمة الذكاء الاصطناعي (Gemini) مزدحمة أو غير متاحة مؤقتاً. تم الحفاظ على إدخالك وحالة العرض — يرجى المحاولة بعد قليل أو التبديل إلى الوضع المحلي.',
      messageEn:
        'Gemini AI service is temporarily unavailable or overloaded (HTTP 503). Your input and slide state are preserved — please retry shortly or switch to Offline mode.',
      statusCode: 503,
      code: 'UNAVAILABLE',
      retryable: true,
    };
  }
  if (/429|RESOURCE_EXHAUSTED|rate/i.test(raw)) {
    return {
      messageAr:
        'تم تجاوز حد الطلبات المسموح لخدمة Gemini مؤقتاً. انتظر بضع ثوانٍ ثم أعد المحاولة.',
      messageEn:
        'Gemini AI rate limit reached temporarily (HTTP 429). Please wait a few seconds and retry.',
      statusCode: 429,
      code: 'RESOURCE_EXHAUSTED',
      retryable: true,
    };
  }
  if (/504|DEADLINE_EXCEEDED|timeout/i.test(raw)) {
    return {
      messageAr: 'انتهت مهلة الاتصال بخدمة Gemini AI. يرجى التحقق من الإنترنت وإعادة المحاولة.',
      messageEn: 'Gemini AI request timed out (HTTP 504). Please check your connection and retry.',
      statusCode: 504,
      code: 'DEADLINE_EXCEEDED',
      retryable: true,
    };
  }
  if (/500|INTERNAL/i.test(raw)) {
    return {
      messageAr: 'حدث خطأ مؤقت في خادم Gemini AI. تم الحفاظ على جميع مدخلاتك — يرجى إعادة المحاولة.',
      messageEn: 'Temporary Gemini AI server error (HTTP 500). Your input and state are preserved — please retry.',
      statusCode: 500,
      code: 'INTERNAL',
      retryable: true,
    };
  }

  // Strip raw JSON if any slipped through
  const looksLikeJson = raw.trim().startsWith('{') || raw.includes('"error"');
  if (looksLikeJson || !raw.trim()) {
    return {
      messageAr:
        'تعذر الاتصال بخدمة الذكاء الاصطناعي حالياً. تم الحفاظ على النص وحالة العرض دون تغيير.',
      messageEn:
        'Unable to reach the AI service right now. Your input and presentation state remain preserved.',
      statusCode: obj.httpStatus || obj.statusCode,
      retryable: true,
    };
  }

  return {
    messageAr:
      'تعذر إتمام الطلب عبر خدمة الذكاء الاصطناعي. تم الحفاظ على مدخلاتك وحالة العرض كما هي.',
    messageEn: raw,
    statusCode: obj.httpStatus || obj.statusCode,
    retryable: true,
  };
}

export const VoiceAssistantView: React.FC<VoiceAssistantViewProps> = ({
  lang,
  state,
  defaultTranslation,
  aiMode,
  aiStatus,
  onUpdateControls,
  onConfirmSuggestion,
  onDismissSuggestion,
  onChangeAIMode,
}) => {
  const t = useT(lang);
  const { pushToast } = useToast();
  const [speechLang, setSpeechLang] = useState<'ar-EG' | 'en-US'>('ar-EG');
  const [testText, setTestText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [activeRequests, setActiveRequests] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [requestStartedAt, setRequestStartedAt] = useState<string>('');
  const [lastUtteranceSubmitted, setLastUtteranceSubmitted] = useState<string>('');
  const [lastResponse, setLastResponse] = useState<VoiceAnalysisResponse | null>(null);
  const [errorInfo, setErrorInfo] = useState<UiBilingualError | null>(null);
  const [history, setHistory] = useState<
    Array<{
      id: number;
      transcript: string;
      intent: string;
      confidence: number;
      action_taken: string;
      reference: string;
      status: string;
      created_at: string;
    }>
  >([]);

  const recognitionRef = useRef<SpeechRecInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const listeningRef = useRef(false);
  const queueTailRef = useRef<Promise<void>>(Promise.resolve());

  const analyzing = activeRequests > 0;

  const loadHistory = async () => {
    try {
      const res = await fetch('/api/history/ai');
      if (res.ok) setHistory(await res.json());
    } catch {
      // ignore transient history fetch error
    }
  };

  useEffect(() => {
    loadHistory();
  }, [state.pendingSuggestions.length, state.lastTranscript]);

  const enqueueClientTask = (task: () => Promise<void>) => {
    setActiveRequests((n) => n + 1);
    const next = queueTailRef.current.then(task, task).finally(() => {
      setActiveRequests((n) => Math.max(0, n - 1));
    });
    queueTailRef.current = next.catch(() => {});
    return next;
  };

  const sendUtterance = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setLastUtteranceSubmitted(trimmed);
    setErrorInfo(null);

    return enqueueClientTask(async () => {
      setRequestStartedAt(new Date().toISOString());
      try {
        const res = await fetch('/api/ai/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript: trimmed,
            translation: defaultTranslation,
            aiMode,
          }),
        });
        let data: Record<string, unknown> = {};
        try {
          data = await res.json();
        } catch {
          data = {};
        }
        if (!res.ok) {
          setErrorInfo(toFriendlyUiError({ ...data, statusCode: res.status }, res.statusText));
        } else {
          setLastResponse(data as unknown as VoiceAnalysisResponse);
          loadHistory();
        }
      } catch (err) {
        setErrorInfo(toFriendlyUiError(null, (err as Error).message));
      }
    });
  };

  const stopListening = () => {
    listeningRef.current = false;
    onUpdateControls({ isMicListening: false });
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach((tr) => tr.stop());
      mediaRecorderRef.current = null;
    }
    setInterimText('');
  };

  const startListening = async () => {
    setErrorInfo(null);
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance;
      webkitSpeechRecognition?: new () => SpeechRecInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (SpeechRec) {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = speechLang;

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          if (item.isFinal) {
            const finalText = item[0].transcript.trim();
            if (finalText) sendUtterance(finalText);
          } else {
            interim += item[0].transcript;
          }
        }
        setInterimText(interim);
      };

      rec.onerror = (ev) => {
        if (ev.error !== 'no-speech') {
          setErrorInfo({
            messageAr: `تعذر التقاط الصوت من الميكروفون (${ev.error}).`,
            messageEn: `Microphone / Speech recognition error: ${ev.error}`,
            retryable: true,
          });
        }
      };

      rec.onend = () => {
        if (listeningRef.current) {
          try {
            rec.start();
          } catch {
            stopListening();
          }
        }
      };

      listeningRef.current = true;
      recognitionRef.current = rec;
      rec.start();
      onUpdateControls({ isMicListening: true });
      return;
    }

    // Local offline Whisper STT transcription via MediaRecorder
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      listeningRef.current = true;
      onUpdateControls({ isMicListening: true });

      const audioChunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunks.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const audioBlob = new Blob(audioChunks, { type: recorder.mimeType || 'audio/webm' });
        if (audioBlob.size < 500) {
          setTranscribing(false);
          return;
        }
        enqueueClientTask(async () => {
          setTranscribing(true);
          setRequestStartedAt(new Date().toISOString());
          try {
            const settings = loadVoiceSttSettings();
            const sttRes = await transcribeBlobOffline({
              blob: audioBlob,
              modelId: settings.modelId || 'Xenova/whisper-tiny',
              language: speechLang === 'en-US' ? 'en' : 'ar',
            });
            const transcript = (sttRes.rawText || '').trim();
            if (transcript) {
              setTranscribing(false);
              const analyzeRes = await fetch('/api/ai/analyze', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  transcript,
                  translation: defaultTranslation,
                  aiMode,
                }),
              });
              const analyzeData = await analyzeRes.json().catch(() => ({}));
              if (!analyzeRes.ok) {
                setErrorInfo(
                  toFriendlyUiError(
                    { ...analyzeData, statusCode: analyzeRes.status },
                    analyzeRes.statusText
                  )
                );
              } else {
                setLastResponse(analyzeData as VoiceAnalysisResponse);
                loadHistory();
              }
            } else {
              setTranscribing(false);
            }
          } catch (err) {
            setErrorInfo(toFriendlyUiError(null, (err as Error).message));
            setTranscribing(false);
          } finally {
            setTranscribing(false);
          }
        });
      };

      recorder.start();
    } catch (err) {
      setErrorInfo({
        messageAr: 'تعذر الوصول إلى الميكروفون. تحقق من أذونات المتصفح.',
        messageEn: (err as Error).message || 'Unable to access microphone',
        retryable: false,
      });
      stopListening();
    }
  };

  useEffect(() => {
    return () => {
      if (listeningRef.current) stopListening();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentAiStatus =
    aiStatus && requestStartedAt && aiStatus.timestamp >= requestStartedAt ? aiStatus : null;

  return (
    <div className="space-y-5">
      {/* Mic & Context Controls */}
      <div className="studio-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">{t.voice.title}</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
              <span>{t.voice.privacyNote}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={speechLang}
              onChange={(e) => setSpeechLang(e.target.value as 'ar-EG' | 'en-US')}
              aria-label="Speech Recognition Language"
              className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] cursor-pointer"
            >
              <option value="ar-EG">العربية المصرية (ar-EG)</option>
              <option value="en-US">English (en-US)</option>
            </select>

            <select
              value={aiMode}
              onChange={(e) => onChangeAIMode(e.target.value as AIMode)}
              aria-label={t.voice.engineLabel}
              className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] cursor-pointer"
            >
              <option value="hybrid">{lang === 'ar' ? 'هجين (Gemini + محلي)' : 'Hybrid (Gemini + Offline)'}</option>
              <option value="offline">{lang === 'ar' ? 'محلي بدون إنترنت (Offline)' : 'Offline Local Engine'}</option>
              <option value="gemini">{lang === 'ar' ? 'سحابي (Gemini AI)' : 'Gemini Cloud Only'}</option>
            </select>

            <button
              type="button"
              onClick={state.isMicListening ? stopListening : startListening}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                state.isMicListening
                  ? 'bg-[color-mix(in_srgb,var(--semantic-danger)_14%,transparent)] border border-[var(--semantic-danger)] text-[var(--semantic-danger)] hover:bg-[color-mix(in_srgb,var(--semantic-danger)_20%,transparent)]'
                  : 'studio-btn-primary'
              }`}
            >
              {state.isMicListening ? <LiveBeacon active /> : <Mic className="w-4 h-4" />}
              {state.isMicListening && <MicOff className="w-4 h-4" />}
              <span>{state.isMicListening ? t.actions.stopMic : t.actions.startMic}</span>
            </button>
          </div>
        </div>

        {/* Auto-display safeguard toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-hairline)]">
          <label className="inline-flex items-center gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={state.autoDisplayAI}
              onChange={(e) => onUpdateControls({ autoDisplayAI: e.target.checked })}
              className="w-4 h-4 accent-[var(--accent-primary)] rounded cursor-pointer"
            />
            <span>{t.voice.autoDisplayLabel}</span>
          </label>
          {interimText && (
            <div className="inline-flex items-center gap-2 text-xs font-medium text-[var(--accent-primary)]">
              <AudioLines className="w-3.5 h-3.5" />
              <span>{interimText}</span>
            </div>
          )}
        </div>
      </div>

      {/* Utterance Context Analyzer & Egyptian Arabic Presets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 studio-surface rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">{t.voice.testPromptLabel}</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendUtterance(testText);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
              placeholder={t.voice.testPlaceholder}
              aria-label={t.voice.testPromptLabel}
              className="flex-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <button
              type="submit"
              disabled={!testText.trim()}
              className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {analyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>
                {analyzing
                  ? lang === 'ar'
                    ? activeRequests > 1
                      ? `في الانتظار (${activeRequests})`
                      : 'جاري التحليل...'
                    : activeRequests > 1
                    ? `Queued (${activeRequests})`
                    : 'Analyzing...'
                  : t.voice.analyzeBtn}
              </span>
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {EGYPTIAN_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setTestText(preset.text);
                  sendUtterance(preset.text);
                }}
                className="px-3 py-1.5 text-xs font-medium bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-lg transition-colors cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* Live Loading & Retry / Queue / Fallback Status */}
          <AnimatePresence>
            {(analyzing || transcribing) && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: EDITORIAL_EASE }}
                role="status"
                aria-live="polite"
                className="p-3.5 bg-[color-mix(in_srgb,var(--semantic-warning)_12%,transparent)] border border-[color-mix(in_srgb,var(--semantic-warning)_40%,transparent)] rounded-xl flex items-start gap-3"
              >
                <Loader2 className="w-4 h-4 text-[var(--semantic-warning)] animate-spin shrink-0 mt-0.5" />
                <div className="flex-1 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[var(--semantic-warning)]">
                    <span>
                      {currentAiStatus
                        ? lang === 'ar'
                          ? currentAiStatus.messageAr
                          : currentAiStatus.messageEn
                        : transcribing
                        ? lang === 'ar'
                          ? 'جاري تحويل الصوت إلى نص...'
                          : 'Transcribing audio...'
                        : lang === 'ar'
                        ? 'جاري تحليل السياق...'
                        : 'Analyzing utterance context...'}
                    </span>
                    {currentAiStatus && currentAiStatus.attempt > 0 && (
                      <span className="font-mono-tabular text-[11px] opacity-90">
                        {currentAiStatus.attempt}/{currentAiStatus.maxAttempts} · {currentAiStatus.model}
                      </span>
                    )}
                  </div>
                  {currentAiStatus && (
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {lang === 'ar' ? currentAiStatus.messageEn : currentAiStatus.messageAr}
                    </p>
                  )}
                  {activeRequests > 1 && (
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {lang === 'ar'
                        ? `يوجد ${activeRequests - 1} طلب إضافي في قائمة الانتظار لتجنب الضغط على الخدمة.`
                        : `${activeRequests - 1} additional request(s) queued to prevent API overload.`}
                    </p>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Friendly Bilingual Arabic & English Error Display */}
          {errorInfo && (
            <div
              role="alert"
              className="p-4 bg-[color-mix(in_srgb,var(--semantic-danger)_10%,transparent)] border border-[color-mix(in_srgb,var(--semantic-danger)_38%,transparent)] rounded-xl space-y-2.5"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[var(--semantic-danger)] shrink-0 mt-0.5" />
                <div className="flex-1 space-y-1.5 text-xs">
                  <div className="font-semibold text-[var(--semantic-danger)] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {lang === 'ar'
                        ? 'تعذر الاتصال بخدمة Gemini AI مؤقتاً'
                        : 'Gemini AI Service Temporarily Unavailable'}
                    </span>
                    {errorInfo.statusCode && (
                      <span className="font-mono-tabular text-[11px] opacity-85">
                        HTTP {errorInfo.statusCode}
                        {errorInfo.attempts ? ` · ${errorInfo.attempts} attempts` : ''}
                      </span>
                    )}
                  </div>
                  <p dir="rtl" className="text-[var(--text-primary)] leading-relaxed text-start">
                    {errorInfo.messageAr}
                  </p>
                  <p dir="ltr" className="text-[var(--text-secondary)] leading-relaxed text-start">
                    {errorInfo.messageEn}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {(lastUtteranceSubmitted || testText.trim()) && (
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={() => sendUtterance(testText.trim() || lastUtteranceSubmitted)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[color-mix(in_srgb,var(--semantic-danger)_16%,transparent)] hover:bg-[color-mix(in_srgb,var(--semantic-danger)_24%,transparent)] border border-[color-mix(in_srgb,var(--semantic-danger)_45%,transparent)] text-[var(--semantic-danger)] rounded-lg transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'إعادة المحاولة' : 'Retry Request'}</span>
                  </button>
                )}
                {aiMode === 'gemini' && (
                  <button
                    type="button"
                    onClick={() => onChangeAIMode('offline')}
                    className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
                  >
                    <span>
                      {lang === 'ar'
                        ? 'التبديل إلى المحرك المحلي (Offline)'
                        : 'Switch to Offline Engine'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Hybrid Degraded Warning (if Gemini exhausted retries + fallback and fell back to Offline Engine) */}
          {lastResponse?.geminiWarning && (
            <div className="p-3.5 bg-[color-mix(in_srgb,var(--semantic-warning)_12%,transparent)] border border-[color-mix(in_srgb,var(--semantic-warning)_38%,transparent)] rounded-xl space-y-1 text-xs">
              <div className="font-semibold text-[var(--semantic-warning)] flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {lang === 'ar'
                    ? 'تم التحويل تلقائياً إلى المحرك المحلي بعد تعذر Gemini'
                    : 'Used Offline Local Engine after Gemini remained unavailable'}
                </span>
              </div>
              <p dir="rtl" className="text-[var(--text-primary)] text-start">
                {lastResponse.geminiWarning.messageAr}
              </p>
              <p dir="ltr" className="text-[var(--text-secondary)] text-start">
                {lastResponse.geminiWarning.messageEn}
              </p>
            </div>
          )}

          {lastResponse && (
            <div className="p-4 studio-well rounded-xl space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[var(--accent-primary)]">
                  {lastResponse.intent} · {lastResponse.command}
                </span>
                <span className="font-mono-tabular text-[var(--text-muted)]">
                  {Math.round(lastResponse.confidence * 100)}% · {lastResponse.engineUsed}
                  {lastResponse.modelUsed
                    ? ` (${lastResponse.modelUsed}${lastResponse.fallbackUsed ? ' fallback' : ''})`
                    : ''}
                </span>
              </div>
              <p className="text-xs text-[var(--text-primary)]">{lastResponse.reason}</p>
              <div className="text-xs text-[var(--text-secondary)]">
                {lastResponse.autoExecuted
                  ? lang === 'ar'
                    ? 'تم التنفيذ على الشاشة'
                    : 'Executed on presentation screen'
                  : lastResponse.suggestion
                  ? lang === 'ar'
                    ? 'تمت إضافته لقائمة انتظار التأكيد'
                    : 'Added to confirmation queue'
                  : lang === 'ar'
                  ? 'لم يتم تغيير الشاشة (تم تجاهله بأمان)'
                  : 'Screen unchanged (safely held)'}
              </div>
            </div>
          )}
        </section>

        {/* Pending Confirmations */}
        <section className="lg:col-span-5 studio-surface rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">{t.dashboard.pendingApprovals}</h3>
          {state.pendingSuggestions.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">{t.dashboard.noPending}</p>
          ) : (
            <div className="space-y-3 max-h-[340px] overflow-y-auto pe-1">
              {state.pendingSuggestions.map((sug) => (
                <div
                  key={sug.id}
                  className="p-3.5 studio-well rounded-xl space-y-2"
                >
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="text-[var(--accent-primary)] font-semibold truncate">{sug.referenceLabel}</span>
                    <span className="font-mono-tabular text-[var(--text-muted)] shrink-0">
                      {sug.intent} · {Math.round(sug.confidence * 100)}%
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">{sug.reason}</p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onConfirmSuggestion(sug.id);
                        pushToast(lang === 'ar' ? 'تم عرض الاقتراح على الشاشة' : 'Suggestion confirmed', 'success');
                      }}
                      className="studio-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{t.actions.confirm}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismissSuggestion(sug.id)}
                      className="studio-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{t.actions.dismiss}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Action History Table */}
      <section className="studio-surface rounded-2xl p-5">
        <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-3">{t.voice.actionHistory}</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <th className="py-2 px-3 text-start font-medium">{lang === 'ar' ? 'التصنيف' : 'Intent'}</th>
                <th className="py-2 px-3 text-start font-medium">{lang === 'ar' ? 'الثقة' : 'Confidence'}</th>
                <th className="py-2 px-3 text-start font-medium">{lang === 'ar' ? 'الإجراء' : 'Action'}</th>
                <th className="py-2 px-3 text-start font-medium">{lang === 'ar' ? 'المرجع' : 'Reference'}</th>
                <th className="py-2 px-3 text-start font-medium">{lang === 'ar' ? 'النص' : 'Transcript'}</th>
              </tr>
            </thead>
            <tbody>
              {history.slice(0, 15).map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] transition-colors"
                >
                  <td className="py-2.5 px-3 font-semibold text-[var(--accent-primary)]">{row.intent}</td>
                  <td className="py-2.5 px-3 font-mono-tabular">{Math.round(row.confidence * 100)}%</td>
                  <td className="py-2.5 px-3 text-[var(--text-primary)]">{row.action_taken}</td>
                  <td className="py-2.5 px-3">{row.reference || '—'}</td>
                  <td className="py-2.5 px-3 text-[var(--text-muted)] max-w-md truncate">{row.transcript}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

// © 2026 Jonathan. All Rights Reserved.

export interface VoiceSynthesisConfig {
  enabled: boolean;
  muted: boolean;
  rate: number;
  volume: number;
  voiceURI: string;
}

export interface VoiceCapabilities {
  speechSynthesisSupported: boolean;
  arabicVoices: SpeechSynthesisVoice[];
  englishVoices: SpeechSynthesisVoice[];
  allVoices: SpeechSynthesisVoice[];
  mediaRecorderSupported: boolean;
  browserDictationApiPresent: boolean;
}

const VOICE_CFG_KEY = 'churchly_agent_v2_voice_cfg';

export function loadVoiceConfig(): VoiceSynthesisConfig {
  try {
    const raw = localStorage.getItem(VOICE_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<VoiceSynthesisConfig>;
      return {
        enabled: parsed.enabled !== false,
        muted: Boolean(parsed.muted),
        rate: typeof parsed.rate === 'number' ? Math.max(0.6, Math.min(1.5, parsed.rate)) : 1.0,
        volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : 0.9,
        voiceURI: parsed.voiceURI || '',
      };
    }
  } catch {
    // ignore
  }
  return {
    enabled: true,
    muted: false,
    rate: 1.0,
    volume: 0.9,
    voiceURI: '',
  };
}

export function saveVoiceConfig(cfg: VoiceSynthesisConfig): void {
  try {
    localStorage.setItem(VOICE_CFG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export function getVoiceCapabilities(): VoiceCapabilities {
  const synthSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const allVoices = synthSupported ? window.speechSynthesis.getVoices() || [] : [];
  const arabicVoices = allVoices.filter((v) => /^ar\b/i.test(v.lang));
  const englishVoices = allVoices.filter((v) => /^en\b/i.test(v.lang));
  const browserDictationApiPresent =
    typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  return {
    speechSynthesisSupported: synthSupported,
    arabicVoices,
    englishVoices,
    allVoices,
    mediaRecorderSupported: typeof MediaRecorder !== 'undefined',
    browserDictationApiPresent,
  };
}

export function subscribeVoicesChanged(listener: () => void): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return () => {};
  }
  const synth = window.speechSynthesis;
  const handler = () => listener();
  if (typeof synth.addEventListener === 'function') {
    synth.addEventListener('voiceschanged', handler);
    return () => synth.removeEventListener('voiceschanged', handler);
  }
  const prev = synth.onvoiceschanged;
  synth.onvoiceschanged = handler;
  return () => {
    if (synth.onvoiceschanged === handler) {
      synth.onvoiceschanged = prev || null;
    }
  };
}

export function playSubtleChime(type: 'ready' | 'done' | 'error' = 'done'): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const baseFreq = type === 'error' ? 280 : type === 'ready' ? 520 : 640;
    const endFreq = type === 'error' ? 220 : type === 'ready' ? 660 : 780;
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.12);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 240);
  } catch {
    // ignore Web Audio block errors
  }
}

export function formatTextForArabicSpeech(raw: string, lang: 'ar' | 'en' = 'ar'): string {
  let out = raw
    .replace(/\*\*/g, '')
    .replace(/[`#*_•]/g, '')
    .replace(/[«»"]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (lang === 'ar') {
    // Expand scripture citations like "3:16-18" or "23:1" into clear spoken Arabic
    out = out
      .replace(/(\d+)\s*:\s*(\d+)\s*-\s*(\d+)/g, 'إصحاح $1 من عدد $2 إلى $3')
      .replace(/(\d+)\s*:\s*(\d+)/g, 'إصحاح $1 عدد $2')
      .replace(/\bSVD\b/gi, 'فان دايك')
      .replace(/\bWEB\b/gi, 'الترجمة الإنجليزية')
      .replace(/\bPPTX\b/gi, 'عرض باوربوينت')
      .replace(/\s*\|\s*/g, ' ، ')
      .replace(/\s*·\s*/g, ' ، ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return out;
}

function cleanSpeechText(raw: string, lang: 'ar' | 'en'): string {
  return formatTextForArabicSpeech(raw, lang);
}

interface QueuedSpeechItem {
  text: string;
  lang: 'ar' | 'en';
  cfg: VoiceSynthesisConfig;
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (reason: string) => void;
  };
}

export type SpeechPlaybackState = 'idle' | 'speaking' | 'paused';

const speechQueue: QueuedSpeechItem[] = [];
let isQueueActive = false;
let isSpeechPaused = false;

export function getSpeechQueueLength(): number {
  return speechQueue.length;
}

export function getSpeechPlaybackState(): SpeechPlaybackState {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    if (isSpeechPaused || window.speechSynthesis.paused) return 'paused';
    if (isQueueActive || window.speechSynthesis.speaking) return 'speaking';
  }
  return 'idle';
}

function pickVoiceForLang(
  voices: SpeechSynthesisVoice[],
  lang: 'ar' | 'en',
  preferredVoiceURI?: string
): { voice: SpeechSynthesisVoice | null; hasNativeLangVoice: boolean } {
  if (preferredVoiceURI) {
    const exact = voices.find((v) => v.voiceURI === preferredVoiceURI);
    if (exact) {
      return {
        voice: exact,
        hasNativeLangVoice: lang === 'ar' ? /^ar\b/i.test(exact.lang) : /^en\b/i.test(exact.lang),
      };
    }
  }
  if (lang === 'ar') {
    const arVoice =
      voices.find((v) => /^ar-EG/i.test(v.lang)) ||
      voices.find((v) => /^ar-(SA|LB|JO|AE)/i.test(v.lang)) ||
      voices.find((v) => /^ar\b/i.test(v.lang)) ||
      null;
    return { voice: arVoice, hasNativeLangVoice: Boolean(arVoice) };
  }
  const enVoice =
    voices.find((v) => /^en-US/i.test(v.lang)) ||
    voices.find((v) => /^en\b/i.test(v.lang)) ||
    null;
  return { voice: enVoice, hasNativeLangVoice: Boolean(enVoice) };
}

function drainSpeechQueue(): void {
  if (isQueueActive || speechQueue.length === 0) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    speechQueue.length = 0;
    return;
  }

  const next = speechQueue.shift()!;
  const voices = window.speechSynthesis.getVoices() || [];
  const { voice, hasNativeLangVoice } = pickVoiceForLang(voices, next.lang, next.cfg.voiceURI);

  if (next.lang === 'ar' && !hasNativeLangVoice && !next.cfg.voiceURI) {
    next.callbacks?.onError?.('No local Arabic voice installed in this OS/browser.');
    drainSpeechQueue();
    return;
  }

  try {
    isQueueActive = true;
    isSpeechPaused = false;
    const utter = new SpeechSynthesisUtterance(next.text);
    utter.rate = next.cfg.rate;
    utter.volume = next.cfg.volume;
    utter.lang = next.lang === 'ar' ? 'ar-EG' : 'en-US';
    if (voice) utter.voice = voice;

    utter.onstart = () => {
      isSpeechPaused = false;
      next.callbacks?.onStart?.();
    };
    utter.onpause = () => {
      isSpeechPaused = true;
    };
    utter.onresume = () => {
      isSpeechPaused = false;
    };
    utter.onend = () => {
      isQueueActive = false;
      isSpeechPaused = false;
      next.callbacks?.onEnd?.();
      drainSpeechQueue();
    };
    utter.onerror = () => {
      isQueueActive = false;
      isSpeechPaused = false;
      next.callbacks?.onError?.('OS speech engine could not speak this utterance.');
      drainSpeechQueue();
    };
    window.speechSynthesis.speak(utter);
  } catch (err: any) {
    isQueueActive = false;
    isSpeechPaused = false;
    next.callbacks?.onError?.(err?.message || 'Speech synthesis error');
    drainSpeechQueue();
  }
}

export function speakOfflineResponse(
  text: string,
  lang: 'ar' | 'en',
  cfg: VoiceSynthesisConfig,
  callbacks?: { onStart?: () => void; onEnd?: () => void; onError?: (reason: string) => void }
): boolean {
  const res = speakQueuedResponse(text, lang, cfg, { interrupt: true, ...callbacks });
  return res.spoken;
}

export function speakQueuedResponse(
  text: string,
  lang: 'ar' | 'en',
  cfg: VoiceSynthesisConfig,
  opts?: {
    interrupt?: boolean;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (reason: string) => void;
  }
): { spoken: boolean; queued: boolean; hasNativeVoice: boolean; reason?: string } {
  const cleanText = cleanSpeechText(text, lang);
  if (!cfg.enabled || cfg.muted || !cleanText) {
    return { spoken: false, queued: false, hasNativeVoice: false, reason: 'muted_or_empty' };
  }
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    opts?.onError?.('SpeechSynthesis API is not supported in this browser.');
    return {
      spoken: false,
      queued: false,
      hasNativeVoice: false,
      reason: 'speech_synthesis_unsupported',
    };
  }

  try {
    if (opts?.interrupt !== false) {
      speechQueue.length = 0;
      isQueueActive = false;
      isSpeechPaused = false;
      window.speechSynthesis.cancel();
    }

    const voices = window.speechSynthesis.getVoices() || [];
    const { hasNativeLangVoice } = pickVoiceForLang(voices, lang, cfg.voiceURI);

    if (lang === 'ar' && !hasNativeLangVoice && !cfg.voiceURI) {
      opts?.onError?.('No local Arabic voice installed in this OS/browser.');
      return {
        spoken: false,
        queued: false,
        hasNativeVoice: false,
        reason: 'missing_arabic_os_voice',
      };
    }

    const wasBusy = isQueueActive || speechQueue.length > 0;
    speechQueue.push({
      text: cleanText,
      lang,
      cfg,
      callbacks: {
        onStart: opts?.onStart,
        onEnd: opts?.onEnd,
        onError: opts?.onError,
      },
    });
    drainSpeechQueue();

    return {
      spoken: true,
      queued: wasBusy,
      hasNativeVoice: hasNativeLangVoice,
    };
  } catch (err: any) {
    opts?.onError?.(err?.message || 'Speech synthesis error');
    return {
      spoken: false,
      queued: false,
      hasNativeVoice: false,
      reason: err?.message || 'speech_error',
    };
  }
}

export function pauseSpeakingResponse(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
      window.speechSynthesis.pause();
      isSpeechPaused = true;
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function resumeSpeakingResponse(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    if (window.speechSynthesis.paused || isSpeechPaused) {
      window.speechSynthesis.resume();
      isSpeechPaused = false;
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function stopSpeakingResponse(): void {
  speechQueue.length = 0;
  isQueueActive = false;
  isSpeechPaused = false;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export interface AudioInputDeviceInfo {
  deviceId: string;
  label: string;
}

export async function listAudioInputDevices(): Promise<AudioInputDeviceInfo[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'audioinput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Microphone ${idx + 1}`,
      }));
  } catch {
    return [];
  }
}

export interface MicCaptureController {
  stop: () => void;
  cancel: () => void;
}

function pickSupportedRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  return candidates.find((mime) => {
    try {
      return MediaRecorder.isTypeSupported(mime);
    } catch {
      return false;
    }
  });
}

/**
 * Starts real local microphone audio capture + Web Audio level metering.
 * Never falls back to any cloud STT service.
 */
export async function startLocalMicCapture(handlers: {
  deviceId?: string;
  onLevel: (level: number) => void;
  onRecordedBlob?: (blob: Blob, durationSec: number) => void;
  onCancelled?: () => void;
  onError: (msgAr: string, msgEn: string) => void;
}): Promise<MicCaptureController | null> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    handlers.onError(
      'المتصفح الحالي لا يدعم الوصول للميكروفون محلياً.',
      'Browser MediaDevices microphone API is unavailable.'
    );
    return null;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(handlers.deviceId ? { deviceId: { exact: handlers.deviceId } } : {}),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = AudioCtx ? new AudioCtx() : null;
    let rafId = 0;
    let stopped = false;
    let cancelled = false;

    if (ctx) {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (stopped) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        handlers.onLevel(Math.min(1, rms * 4));
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }

    const chunks: BlobPart[] = [];
    const startedAt = Date.now();
    const preferredMime = pickSupportedRecorderMimeType();
    const recorder =
      typeof MediaRecorder !== 'undefined'
        ? preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream)
        : null;

    if (recorder) {
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        if (cancelled) {
          handlers.onCancelled?.();
          return;
        }
        const mimeType = recorder.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(chunks, { type: mimeType });
        const dur = Math.round(((Date.now() - startedAt) / 1000) * 10) / 10;
        if (blob.size === 0) {
          handlers.onError(
            'التسجيل فارغ — لم يتم التقاط بيانات صوتية من الميكروفون.',
            'Empty recording — no audio data captured from microphone.'
          );
          return;
        }
        handlers.onRecordedBlob?.(blob, dur);
      };
      recorder.start(250);
    } else {
      handlers.onError(
        'المتصفح لا يدعم واجهة MediaRecorder لتسجيل الصوت محلياً.',
        'MediaRecorder API is not supported in this browser.'
      );
      stream.getTracks().forEach((t) => t.stop());
      if (ctx) ctx.close().catch(() => {});
      return null;
    }

    const cleanup = (isCancel: boolean) => {
      if (stopped) return;
      stopped = true;
      cancelled = isCancel;
      if (rafId) cancelAnimationFrame(rafId);
      handlers.onLevel(0);
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      stream.getTracks().forEach((t) => t.stop());
      if (ctx) {
        ctx.close().catch(() => {});
      }
    };

    return {
      stop: () => cleanup(false),
      cancel: () => cleanup(true),
    };
  } catch (err: any) {
    handlers.onError(
      `تعذر فتح الميكروفون (${err?.name || 'PermissionDenied'}). يمكنك كتابة الأمر أو لصق النص مباشرة.`,
      `Microphone access unavailable (${err?.name || 'PermissionDenied'}). You can type or edit your command directly.`
    );
    return null;
  }
}


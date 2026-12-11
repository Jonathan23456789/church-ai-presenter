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

export function speakOfflineResponse(
  text: string,
  lang: 'ar' | 'en',
  cfg: VoiceSynthesisConfig,
  callbacks?: { onStart?: () => void; onEnd?: () => void; onError?: (reason: string) => void }
): boolean {
  if (!cfg.enabled || cfg.muted || !text.trim()) return false;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    callbacks?.onError?.('SpeechSynthesis API is not supported in this browser.');
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const cleanText = text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.rate = cfg.rate;
    utter.volume = cfg.volume;
    utter.lang = lang === 'ar' ? 'ar-EG' : 'en-US';

    const voices = window.speechSynthesis.getVoices() || [];
    if (cfg.voiceURI) {
      const chosen = voices.find((v) => v.voiceURI === cfg.voiceURI);
      if (chosen) utter.voice = chosen;
    } else if (lang === 'ar') {
      const arVoice = voices.find((v) => /^ar-EG/i.test(v.lang)) || voices.find((v) => /^ar\b/i.test(v.lang));
      if (arVoice) utter.voice = arVoice;
    } else {
      const enVoice = voices.find((v) => /^en\b/i.test(v.lang));
      if (enVoice) utter.voice = enVoice;
    }

    utter.onstart = () => callbacks?.onStart?.();
    utter.onend = () => callbacks?.onEnd?.();
    utter.onerror = () => callbacks?.onError?.('OS speech engine could not speak this utterance.');
    window.speechSynthesis.speak(utter);
    return true;
  } catch (err: any) {
    callbacks?.onError?.(err?.message || 'Speech synthesis error');
    return false;
  }
}

export function stopSpeakingResponse(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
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


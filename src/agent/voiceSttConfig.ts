// © 2026 Jonathan. All Rights Reserved.
import type {
  SttEngineStatus,
  VoicePipelinePhase,
  VoiceSttSettings,
  WhisperModelCatalogItem,
  WhisperModelId,
} from '../shared/agentTypes';

const STT_SETTINGS_KEY = 'churchly_agent_v2_stt_settings';
const STT_INSTALLED_META_KEY = 'churchly_agent_v2_stt_installed_meta';
export const TRANSFORMERS_CACHE_NAME = 'transformers-cache';

export const WHISPER_MULTILINGUAL_MODELS: WhisperModelCatalogItem[] = [
  {
    id: 'Xenova/whisper-tiny',
    name: 'Whisper Tiny (Multilingual)',
    approxDownloadMb: 43,
    multilingual: true,
    arabicSupport: 'good',
    descriptionAr: 'مُضمّن محلياً (~43 MB). يدعم العربية والإنجليزية محلياً بالكامل بدون إنترنت.',
    descriptionEn: 'Pre-bundled locally (~43 MB). Multilingual Arabic + English, 100% offline WASM/WebGPU.',
  },
  {
    id: 'Xenova/whisper-base',
    name: 'Whisper Base (Multilingual)',
    approxDownloadMb: 145,
    multilingual: true,
    arabicSupport: 'better',
    descriptionAr: 'توازن ممتاز (~145 MB) — دقة أعلى في اللهجة المصرية وآيات الكتاب المقدس والترانيم.',
    descriptionEn: 'Balanced (~145 MB) — stronger accuracy on Egyptian Arabic dialects, Bible names, and hymns.',
  },
  {
    id: 'Xenova/whisper-small',
    name: 'Whisper Small (Multilingual)',
    approxDownloadMb: 480,
    multilingual: true,
    arabicSupport: 'best',
    descriptionAr: 'أعلى دقة للعربية (~480 MB) — يُنصح به للأجهزة المزودة بـ WebGPU أو ذاكرة 8GB+.',
    descriptionEn: 'Highest Arabic accuracy (~480 MB) — recommended with WebGPU or 8GB+ RAM.',
  },
];

export const DEFAULT_VOICE_STT_SETTINGS: VoiceSttSettings = {
  enabled: true,
  autoSend: false,
  language: 'ar',
  egyptianArabicPriority: true,
  modelId: 'Xenova/whisper-tiny',
};

export interface InstalledWhisperMeta {
  modelId: WhisperModelId;
  installedAt: string;
  backendPreferred: 'webgpu' | 'wasm';
  cachedFilesCount: number;
  cachedBytesApprox?: number;
}

export function isValidWhisperModelId(id: string): id is WhisperModelId {
  return WHISPER_MULTILINGUAL_MODELS.some((m) => m.id === id);
}

export function loadVoiceSttSettings(): VoiceSttSettings {
  try {
    const raw = localStorage.getItem(STT_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_VOICE_STT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<VoiceSttSettings>;
    return {
      enabled: parsed.enabled !== false,
      autoSend: Boolean(parsed.autoSend),
      language: parsed.language === 'en' || parsed.language === 'auto' ? parsed.language : 'ar',
      egyptianArabicPriority: parsed.egyptianArabicPriority !== false,
      modelId: parsed.modelId && isValidWhisperModelId(parsed.modelId)
        ? parsed.modelId
        : DEFAULT_VOICE_STT_SETTINGS.modelId,
    };
  } catch {
    return { ...DEFAULT_VOICE_STT_SETTINGS };
  }
}

export function saveVoiceSttSettings(settings: VoiceSttSettings): void {
  try {
    localStorage.setItem(STT_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadInstalledWhisperRegistry(): Record<string, InstalledWhisperMeta> {
  try {
    const raw = localStorage.getItem(STT_INSTALLED_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, InstalledWhisperMeta>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveInstalledWhisperMeta(meta: InstalledWhisperMeta): void {
  try {
    const all = loadInstalledWhisperRegistry();
    all[meta.modelId] = meta;
    localStorage.setItem(STT_INSTALLED_META_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

export function removeInstalledWhisperMeta(modelId: WhisperModelId): void {
  try {
    const all = loadInstalledWhisperRegistry();
    delete all[modelId];
    localStorage.setItem(STT_INSTALLED_META_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

export async function inspectBundledWhisperModel(
  modelId: WhisperModelId
): Promise<{ bundled: boolean; filesCount: number; approxBytes: number }> {
  const manifestUrl = `/models/${modelId}/manifest.json`;

  const parseManifest = (manifest: { files?: Array<{ file: string; size: number }> }) => {
    const files = Array.isArray(manifest.files) ? manifest.files : [];
    const hasEncoder = files.some((f) => f.file.includes('encoder_model_quantized.onnx'));
    const hasDecoder = files.some(
      (f) => f.file.includes('decoder_model_merged_quantized.onnx') || f.file.includes('decoder_model_quantized.onnx')
    );
    const approxBytes = files.reduce((acc, f) => acc + (Number(f.size) || 0), 0);
    return {
      bundled: hasEncoder && hasDecoder,
      filesCount: files.length,
      approxBytes,
    };
  };

  // 1) Check Cache API first (works 100% offline with zero network fetch)
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(TRANSFORMERS_CACHE_NAME);
      const cachedResp = await cache.match(manifestUrl);
      if (cachedResp && cachedResp.ok) {
        const manifest = (await cachedResp.json()) as { files?: Array<{ file: string; size: number }> };
        return parseManifest(manifest);
      }
    } catch {
      // ignore cache errors
    }
  }

  // Only tiny is pre-bundled in public/models/; avoid 404/offline network errors for base/small or offline state
  if (
    modelId !== 'Xenova/whisper-tiny' ||
    typeof fetch === 'undefined' ||
    typeof window === 'undefined' ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return { bundled: false, filesCount: 0, approxBytes: 0 };
  }

  try {
    const res = await fetch(manifestUrl, { cache: 'no-store' });
    if (!res.ok) return { bundled: false, filesCount: 0, approxBytes: 0 };
    const manifest = (await res.json()) as { files?: Array<{ file: string; size: number }> };
    return parseManifest(manifest);
  } catch {
    return { bundled: false, filesCount: 0, approxBytes: 0 };
  }
}

export async function prewarmWhisperOfflineRuntime(
  modelId: WhisperModelId = 'Xenova/whisper-tiny',
  onProgress?: (done: number, total: number, currentFile: string) => void
): Promise<{ cachedCount: number; totalCount: number; alreadyCachedCount: number; errors: string[] }> {
  if (typeof caches === 'undefined' || typeof fetch === 'undefined') {
    return { cachedCount: 0, totalCount: 0, alreadyCachedCount: 0, errors: ['Cache API unavailable'] };
  }
  const urls: string[] = [
    '/vendor/transformers/transformers.min.js',
    '/vendor/transformers/ort-wasm-simd-threaded.jsep.mjs',
    '/vendor/transformers/ort-wasm-simd-threaded.jsep.wasm',
  ];
  try {
    const manifestUrl = `/models/${modelId}/manifest.json`;
    const mRes = await fetch(manifestUrl);
    if (mRes.ok) {
      urls.push(manifestUrl);
      const data = (await mRes.json()) as { files?: Array<{ file: string }> };
      for (const f of data.files || []) {
        urls.push(`/models/${modelId}/${f.file}`);
      }
    }
  } catch {
    // ignore manifest error
  }

  const cache = await caches.open(TRANSFORMERS_CACHE_NAME);
  let cachedCount = 0;
  let alreadyCachedCount = 0;
  const errors: string[] = [];

  for (let i = 0; i < urls.length; i++) {
    const u = urls[i];
    onProgress?.(i, urls.length, u);
    try {
      const existing = await cache.match(u);
      if (existing) {
        alreadyCachedCount++;
        cachedCount++;
        continue;
      }
      const resp = await fetch(u);
      if (resp.ok) {
        await cache.put(u, resp.clone());
        cachedCount++;
      } else {
        errors.push(`${u} -> HTTP ${resp.status}`);
      }
    } catch (err: any) {
      errors.push(`${u} -> ${err?.message || 'fetch error'}`);
    }
  }
  onProgress?.(urls.length, urls.length, 'done');
  return { cachedCount, totalCount: urls.length, alreadyCachedCount, errors };
}

/**
 * Inspects browser Cache API ('transformers-cache') AND pre-bundled /models/ assets
 * to verify whether real ONNX weights exist locally for a modelId.
 */
export async function inspectWhisperCacheForModel(
  modelId: WhisperModelId
): Promise<{ installed: boolean; bundledLocally?: boolean; filesCount: number; onnxFilesCount: number; approxBytes: number }> {
  const bundledInfo = await inspectBundledWhisperModel(modelId);
  if (bundledInfo.bundled) {
    return {
      installed: true,
      bundledLocally: true,
      filesCount: bundledInfo.filesCount,
      onnxFilesCount: 2,
      approxBytes: bundledInfo.approxBytes,
    };
  }

  if (typeof caches === 'undefined') {
    const reg = loadInstalledWhisperRegistry();
    return {
      installed: Boolean(reg[modelId]),
      filesCount: reg[modelId]?.cachedFilesCount || 0,
      onnxFilesCount: reg[modelId] ? 1 : 0,
      approxBytes: reg[modelId]?.cachedBytesApprox || 0,
    };
  }

  try {
    const cache = await caches.open(TRANSFORMERS_CACHE_NAME);
    const keys = await cache.keys();
    const matched = keys.filter((req) => req.url.includes(modelId));
    const onnxMatched = matched.filter((req) => /\.onnx(\b|$)/i.test(req.url));
    let approxBytes = 0;

    for (const req of matched.slice(0, 20)) {
      const resp = await cache.match(req);
      const lenHeader = resp?.headers.get('content-length');
      if (lenHeader) {
        const n = Number(lenHeader);
        if (Number.isFinite(n)) approxBytes += n;
      }
    }

    // Require at least tokenizer/config + ONNX weights (or recorded registry + cached entries)
    const reg = loadInstalledWhisperRegistry();
    const installed = onnxMatched.length >= 1 || (matched.length >= 3 && Boolean(reg[modelId]));
    return {
      installed,
      filesCount: matched.length,
      onnxFilesCount: onnxMatched.length,
      approxBytes,
    };
  } catch {
    return { installed: false, filesCount: 0, onnxFilesCount: 0, approxBytes: 0 };
  }
}

/**
 * Deletes cached Whisper model weights for the given modelId from Cache API and metadata registry.
 */
export async function deleteWhisperModelFromCache(modelId: WhisperModelId): Promise<number> {
  removeInstalledWhisperMeta(modelId);
  if (typeof caches === 'undefined') return 0;
  try {
    const cache = await caches.open(TRANSFORMERS_CACHE_NAME);
    const keys = await cache.keys();
    let deleted = 0;
    for (const req of keys) {
      if (req.url.includes(modelId)) {
        const ok = await cache.delete(req);
        if (ok) deleted++;
      }
    }
    return deleted;
  } catch {
    return 0;
  }
}

export function getSttStatusDescriptor(
  status: SttEngineStatus,
  isAr: boolean
): { code: 'A' | 'B' | 'C' | 'D' | 'E' | 'F'; label: string; tone: 'neutral' | 'gold' | 'success' | 'error' } {
  switch (status) {
    case 'model_not_installed':
      return {
        code: 'A',
        label: isAr ? 'النموذج غير مثبت محلياً' : 'Model not installed',
        tone: 'neutral',
      };
    case 'downloading':
      return {
        code: 'B',
        label: isAr ? 'جاري تحميل النموذج للتخزين المحلي...' : 'Model downloading...',
        tone: 'gold',
      };
    case 'loading':
      return {
        code: 'B',
        label: isAr ? 'جاري تجهيز نموذج الكلام المحلي...' : 'Loading local speech model...',
        tone: 'gold',
      };
    case 'ready':
      return {
        code: 'C',
        label: isAr ? 'النموذج جاهز (100% أوفلاين)' : 'Model ready (100% offline)',
        tone: 'success',
      };
    case 'transcribing':
      return {
        code: 'D',
        label: isAr ? 'جاري التفريغ الصوتي محلياً...' : 'Offline transcription running...',
        tone: 'gold',
      };
    case 'completed':
      return {
        code: 'E',
        label: isAr ? 'اكتمل التعرف الصوتي المحلي' : 'Offline transcription completed',
        tone: 'success',
      };
    case 'unsupported':
      return {
        code: 'F',
        label: isAr ? 'المتصفح لا يدعم WebAssembly / Worker' : 'Unsupported browser',
        tone: 'error',
      };
    case 'failed':
    default:
      return {
        code: 'F',
        label: isAr ? 'تعذر التعرف على الصوت' : 'Recognition failed',
        tone: 'error',
      };
  }
}

export function getVoicePhaseLabel(phase: VoicePipelinePhase, isAr: boolean): string {
  const labels: Record<VoicePipelinePhase, { ar: string; en: string }> = {
    idle: { ar: 'جاهز للأمر الصوتي الأوفلاين', en: 'Ready for offline voice command' },
    recording: { ar: 'جاري التسجيل...', en: 'Recording...' },
    recording_completed: { ar: 'اكتمل التسجيل.', en: 'Recording completed.' },
    loading_model: { ar: 'جاري تحميل نموذج الكلام المحلي...', en: 'Loading local speech model...' },
    transcribing: { ar: 'جاري التفريغ الصوتي محلياً...', en: 'Transcribing locally...' },
    understanding: { ar: 'جاري فهم العربية...', en: 'Understanding Arabic...' },
    preparing: { ar: 'جاري تجهيز الرسالة...', en: 'Preparing message...' },
    sending: { ar: 'جاري الإرسال للمساعد...', en: 'Sending to AI Agent...' },
    ai_processing: { ar: 'جاري تنفيذ الذكاء الاصطناعي...', en: 'AI processing...' },
    completed: { ar: 'اكتمل.', en: 'Completed.' },
    failed: { ar: 'فشل التعرف الصوتي.', en: 'Recognition failed.' },
  };
  return isAr ? labels[phase].ar : labels[phase].en;
}

/**
 * Validates whether Auto-Send should fire automatically after transcription completes.
 */
export function shouldAutoSendTranscript(
  settings: Pick<VoiceSttSettings, 'enabled' | 'autoSend'>,
  transcript: string,
  opts: { cancelled?: boolean; isAlreadySubmitting?: boolean } = {}
): boolean {
  if (!settings.enabled || !settings.autoSend) return false;
  if (opts.cancelled || opts.isAlreadySubmitting) return false;
  return transcript.trim().length > 0;
}

export function selectPreferredSttBackend(caps: {
  webGpuSupported: boolean;
  wasmSupported: boolean;
  wasmSimdSupported?: boolean;
}): 'webgpu' | 'wasm' | null {
  if (caps.webGpuSupported) return 'webgpu';
  if (caps.wasmSupported) return 'wasm';
  return null;
}

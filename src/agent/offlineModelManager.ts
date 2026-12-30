// © 2026 Jonathan. All Rights Reserved.
import type {
  DeviceAiCapabilities,
  LocalModelEntry,
  MarianAssetVerificationResult,
  MarianModelId,
  OfflineTranslationReadinessSnapshot,
} from '../shared/agentTypes';

const PACKS_STORAGE_KEY = 'churchly_agent_v2_custom_model_packs';
const ACTIVE_MODEL_KEY = 'churchly_agent_v2_active_model';

const PACK_DB_NAME = 'churchly_agent_models_v2';
const PACK_STORE = 'model_blobs';

function openPackDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(PACK_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PACK_STORE)) {
          db.createObjectStore(PACK_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function detectWasmSimdSupport(): boolean {
  if (typeof WebAssembly !== 'object' || typeof WebAssembly.validate !== 'function') return false;
  try {
    // Minimal valid WASM module containing a single v128.const (opcode 0xfd 0x0c) instruction
    const simdProbe = new Uint8Array([
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
      0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b,
      0x03, 0x02, 0x01, 0x00,
      0x0a, 0x16, 0x01, 0x14, 0x00,
      0xfd, 0x0c,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x0b,
    ]);
    return WebAssembly.validate(simdProbe);
  } catch {
    return false;
  }
}

export async function inspectDeviceAiCapabilities(): Promise<DeviceAiCapabilities> {
  const wasmSupported = typeof WebAssembly === 'object';
  const wasmSimdSupported = detectWasmSimdSupport();
  let webGpuSupported = false;
  let webGpuAdapterName: string | null = null;

  if (typeof navigator !== 'undefined' && 'gpu' in navigator && (navigator as any).gpu) {
    try {
      const adapter = await (navigator as any).gpu.requestAdapter();
      if (adapter) {
        webGpuSupported = true;
        webGpuAdapterName = adapter.info?.description || adapter.info?.architecture || 'WebGPU Adapter Ready';
      }
    } catch {
      webGpuSupported = false;
    }
  }

  let storageQuotaMb: number | null = null;
  let storageUsedMb: number | null = null;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number') storageQuotaMb = Math.round(est.quota / (1024 * 1024));
      if (typeof est.usage === 'number') storageUsedMb = Math.round((est.usage / (1024 * 1024)) * 10) / 10;
    } catch {
      // ignore
    }
  }

  const voices =
    typeof window !== 'undefined' && 'speechSynthesis' in window
      ? window.speechSynthesis.getVoices() || []
      : [];
  const arabicTtsVoicesCount = voices.filter((v) => /^ar\b/i.test(v.lang)).length;
  const englishTtsVoicesCount = voices.filter((v) => /^en\b/i.test(v.lang)).length;
  const rawDevMem = typeof navigator !== 'undefined' ? (navigator as any).deviceMemory : undefined;

  return {
    webGpuSupported,
    webGpuAdapterName,
    wasmSupported,
    wasmSimdSupported,
    crossOriginIsolated: typeof globalThis !== 'undefined' ? Boolean((globalThis as any).crossOriginIsolated) : false,
    deviceMemoryGb: typeof rawDevMem === 'number' ? rawDevMem : null,
    cacheApiSupported: typeof caches !== 'undefined',
    webWorkerSupported: typeof Worker !== 'undefined',
    indexedDbSupported: typeof indexedDB !== 'undefined',
    opfsSupported: typeof navigator !== 'undefined' && Boolean(navigator.storage?.getDirectory),
    speechSynthesisSupported: typeof window !== 'undefined' && 'speechSynthesis' in window,
    arabicTtsVoicesCount,
    englishTtsVoicesCount,
    speechRecognitionBrowserApi:
      typeof window !== 'undefined' &&
      Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition),
    mediaRecorderSupported: typeof MediaRecorder !== 'undefined',
    storageQuotaMb,
    storageUsedMb,
    online: typeof navigator !== 'undefined' ? navigator.onLine : false,
  };
}

interface ModelManifestFile {
  file: string;
  size?: number;
}

interface ModelManifest {
  model?: string;
  files?: ModelManifestFile[];
}

function isHtmlContentType(contentType: string | null): boolean {
  return /\btext\/html\b/i.test(String(contentType || ''));
}

function formatBytesMb(bytes: number): string {
  return `${Math.max(0.1, Math.round((bytes / (1024 * 1024)) * 10) / 10)} MB`;
}

/**
 * Verifies every manifest-declared file (especially ONNX weight files) for a local MarianMT
 * model without downloading large weights. Guards against SPA HTML fallback responses.
 */
export async function verifyMarianModelAssets(
  modelId: MarianModelId,
  options?: {
    fetchImpl?: typeof fetch;
    basePath?: string;
    loadFailed?: boolean;
  }
): Promise<MarianAssetVerificationResult> {
  const checkedAt = new Date().toISOString();
  const fetchImpl = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  const basePath = (options?.basePath || '/models').replace(/\/+$/, '');

  if (!fetchImpl) {
    return {
      modelId,
      state: 'NOT_VERIFIED',
      manifestFound: false,
      presentFiles: [],
      missingFiles: [],
      missingWeightFiles: [],
      expectedTotalBytes: 0,
      missingBytes: 0,
      checkedAt,
      messageAr: `تعذر التحقق من ملفات النموذج المحلي (${modelId}) في هذه البيئة.`,
      messageEn: `Unable to verify local model assets (${modelId}) in this runtime environment.`,
    };
  }

  let manifest: ModelManifest | null = null;
  try {
    const manifestRes = await fetchImpl(`${basePath}/${modelId}/manifest.json`, {
      method: 'GET',
      cache: 'no-store',
    });
    if (!manifestRes.ok || isHtmlContentType(manifestRes.headers?.get?.('content-type') ?? null)) {
      return {
        modelId,
        state: 'NEURAL_ASSETS_MISSING',
        manifestFound: false,
        presentFiles: [],
        missingFiles: ['manifest.json'],
        missingWeightFiles: [],
        expectedTotalBytes: 0,
        missingBytes: 0,
        checkedAt,
        messageAr: `ملف تعريف النموذج (manifest.json) مفقود لـ ${modelId}. الترجمة النصية المرجعية للكتاب المقدس والترانيم فقط متاحة أوفلاين.`,
        messageEn: `Model manifest (manifest.json) is missing for ${modelId}. Only grounded Scripture/hymn lookup is available offline.`,
      };
    }
    const parsed = (await manifestRes.json()) as ModelManifest;
    if (!parsed || !Array.isArray(parsed.files) || parsed.files.length === 0) {
      return {
        modelId,
        state: 'NOT_VERIFIED',
        manifestFound: true,
        presentFiles: [],
        missingFiles: [],
        missingWeightFiles: [],
        expectedTotalBytes: 0,
        missingBytes: 0,
        checkedAt,
        messageAr: `ملف manifest.json للنموذج ${modelId} لا يحتوي على قائمة ملفات صالحة.`,
        messageEn: `manifest.json for ${modelId} does not list any verifiable model files.`,
      };
    }
    manifest = parsed;
  } catch {
    return {
      modelId,
      state: 'NOT_VERIFIED',
      manifestFound: false,
      presentFiles: [],
      missingFiles: [],
      missingWeightFiles: [],
      expectedTotalBytes: 0,
      missingBytes: 0,
      checkedAt,
      messageAr: `تعذر قراءة ملف manifest.json للنموذج ${modelId}. لم يتم التحقق من الملفات محلياً.`,
      messageEn: `Could not read manifest.json for ${modelId}. Local neural assets are not verified.`,
    };
  }

  const presentFiles: string[] = [];
  const missingFiles: string[] = [];
  let expectedTotalBytes = 0;
  let missingBytes = 0;
  let hadUnverifiableError = false;

  for (const entry of manifest.files || []) {
    const rel = String(entry.file || '').replace(/^\/+/, '');
    if (!rel) continue;
    const expectedSize = Number.isFinite(entry.size) && Number(entry.size) > 0 ? Number(entry.size) : 0;
    expectedTotalBytes += expectedSize;

    const url = `${basePath}/${modelId}/${rel}`;
    try {
      let res = await fetchImpl(url, { method: 'HEAD', cache: 'no-store' });
      if (res.status === 405) {
        res = await fetchImpl(url, {
          method: 'GET',
          headers: { Range: 'bytes=0-0' },
          cache: 'no-store',
        });
      }
      const contentType = res.headers?.get?.('content-type') ?? null;
      const contentLengthHeader = res.headers?.get?.('content-length');
      const contentRangeHeader = res.headers?.get?.('content-range');
      const isHtmlFallback = !rel.toLowerCase().endsWith('.html') && isHtmlContentType(contentType);

      let reportedBytes: number | null = null;
      if (contentRangeHeader) {
        const m = contentRangeHeader.match(/\/(\d+)$/);
        if (m) reportedBytes = Number(m[1]);
      } else if (contentLengthHeader !== null && contentLengthHeader !== undefined && contentLengthHeader !== '') {
        const n = Number(contentLengthHeader);
        if (Number.isFinite(n)) reportedBytes = n;
      }

      const okStatus = res.status === 200 || res.status === 206;
      const nonEmpty = reportedBytes === null ? okStatus : reportedBytes > 0;

      if (okStatus && !isHtmlFallback && nonEmpty) {
        presentFiles.push(rel);
      } else {
        missingFiles.push(rel);
        missingBytes += expectedSize;
      }
    } catch {
      hadUnverifiableError = true;
    }
  }

  const missingWeightFiles = missingFiles.filter((f) => /\.onnx$/i.test(f));

  if (missingFiles.length > 0) {
    const sizeHint = missingBytes > 0 ? ` (~${formatBytesMb(missingBytes)})` : '';
    const detailList = (missingWeightFiles.length > 0 ? missingWeightFiles : missingFiles).join(', ');
    return {
      modelId,
      state: 'NEURAL_ASSETS_MISSING',
      manifestFound: true,
      presentFiles,
      missingFiles,
      missingWeightFiles,
      expectedTotalBytes,
      missingBytes,
      checkedAt,
      messageAr: `ملفات الأوزان العصبية مفقودة${sizeHint}: ${detailList}. يلزم توفير ملفات ONNX المحلية لتفعيل الترجمة الحرة أوفلاين، بينما تعمل ترجمة الكتاب المقدس والترانيم المرجعية الآن.`,
      messageEn: `Neural model files are missing${sizeHint}: ${detailList}. Local ONNX weight files are required for free-text offline translation; grounded Bible/hymn lookup remains ready.`,
    };
  }

  if (hadUnverifiableError) {
    return {
      modelId,
      state: 'NOT_VERIFIED',
      manifestFound: true,
      presentFiles,
      missingFiles,
      missingWeightFiles,
      expectedTotalBytes,
      missingBytes,
      checkedAt,
      messageAr: `تعذر إكمال التحقق من جميع ملفات النموذج ${modelId}.`,
      messageEn: `Could not finish verifying all files for ${modelId}.`,
    };
  }

  if (options?.loadFailed) {
    return {
      modelId,
      state: 'MODEL_LOAD_FAILED',
      manifestFound: true,
      presentFiles,
      missingFiles,
      missingWeightFiles,
      expectedTotalBytes,
      missingBytes,
      checkedAt,
      messageAr: `ملفات النموذج ${modelId} موجودة على القرص، لكن فشل تحميل المحرك المحلي (WASM Worker).`,
      messageEn: `Model files for ${modelId} exist on disk, but the local WASM worker failed to load the model.`,
    };
  }

  return {
    modelId,
    state: 'NEURAL_READY',
    manifestFound: true,
    presentFiles,
    missingFiles: [],
    missingWeightFiles: [],
    expectedTotalBytes,
    missingBytes: 0,
    checkedAt,
    messageAr: `النموذج العصبي المحلي ${modelId} مكتمل وجاهز للعمل أوفلاين.`,
    messageEn: `Local neural model ${modelId} is complete and ready for offline translation.`,
  };
}

export async function evaluateOfflineTranslationReadiness(options?: {
  fetchImpl?: typeof fetch;
  basePath?: string;
  groundedAvailable?: boolean;
  loadFailures?: Partial<Record<MarianModelId, boolean>>;
}): Promise<OfflineTranslationReadinessSnapshot> {
  const checkedAt = new Date().toISOString();
  const groundedAvailable = options?.groundedAvailable !== false;

  const [arEn, enAr] = await Promise.all([
    verifyMarianModelAssets('Xenova/opus-mt-ar-en', {
      fetchImpl: options?.fetchImpl,
      basePath: options?.basePath,
      loadFailed: Boolean(options?.loadFailures?.['Xenova/opus-mt-ar-en']),
    }),
    verifyMarianModelAssets('Xenova/opus-mt-en-ar', {
      fetchImpl: options?.fetchImpl,
      basePath: options?.basePath,
      loadFailed: Boolean(options?.loadFailures?.['Xenova/opus-mt-en-ar']),
    }),
  ]);

  const models: Record<MarianModelId, MarianAssetVerificationResult> = {
    'Xenova/opus-mt-ar-en': arEn,
    'Xenova/opus-mt-en-ar': enAr,
  };

  const results = [arEn, enAr];
  const missingSummaryFiles = Array.from(
    new Set(
      results.flatMap((r) =>
        (r.missingWeightFiles.length > 0 ? r.missingWeightFiles : r.missingFiles).map(
          (f) => `${r.modelId}/${f}`
        )
      )
    )
  );

  let state: OfflineTranslationReadinessSnapshot['state'];
  let messageAr: string;
  let messageEn: string;

  if (arEn.state === 'NEURAL_READY' && enAr.state === 'NEURAL_READY') {
    state = 'NEURAL_READY';
    messageAr = 'الترجمة العصبية المحلية (عربي ↔ إنجليزي) مكتملة وجاهزة أوفلاين بالكامل، بالإضافة إلى الربط المرجعي بالكتاب المقدس والترانيم.';
    messageEn = 'Offline neural translation (AR ↔ EN) is verified and ready, alongside grounded Bible and hymn lookup.';
  } else if (results.some((r) => r.state === 'MODEL_LOAD_FAILED')) {
    state = 'MODEL_LOAD_FAILED';
    messageAr = groundedAvailable
      ? 'ملفات النماذج موجودة لكن فشل تحميل المحرك العصبي المحلي. الترجمة المرجعية للكتاب المقدس (SVD ↔ WEB) والترانيم لا تزال متاحة أوفلاين.'
      : 'فشل تحميل محرك الترجمة العصبية المحلي.';
    messageEn = groundedAvailable
      ? 'Model files are present but the local neural worker failed to initialize. Grounded Bible (SVD ↔ WEB) and hymn lookup remain available offline.'
      : 'The local neural translation worker failed to initialize.';
  } else if (results.some((r) => r.state === 'NEURAL_ASSETS_MISSING')) {
    state = 'NEURAL_ASSETS_MISSING';
    const totalMissingBytes = arEn.missingBytes + enAr.missingBytes;
    const sizeNote = totalMissingBytes > 0 ? ` (~${formatBytesMb(totalMissingBytes)})` : '';
    messageAr = groundedAvailable
      ? `ترجمة الكتاب المقدس (SVD ↔ WEB) والترانيم تعمل أوفلاين. أما الترجمة النصية الحرة فتفتقد ملفات الأوزان العصبية ONNX${sizeNote}؛ لا يتم تحميلها تلقائياً ولا يتم التحويل للسحابة دون موافقتك.`
      : `ملفات الأوزان العصبية ONNX للترجمة المحلية مفقودة${sizeNote}. يلزم إضافتها محلياً أو تفعيل خيار السحابة صراحةً.`;
    messageEn = groundedAvailable
      ? `Grounded Bible (SVD ↔ WEB) and bilingual hymn translation work offline. Free-text neural translation is missing local ONNX weight files${sizeNote}; models are never auto-downloaded and cloud fallback is never used silently.`
      : `Local ONNX neural translation weights are missing${sizeNote}. Provide local ONNX assets or explicitly opt in to cloud translation.`;
  } else if (results.every((r) => r.state === 'NOT_VERIFIED')) {
    state = groundedAvailable ? 'GROUNDED_READY' : 'NOT_VERIFIED';
    messageAr = groundedAvailable
      ? 'الترجمة المرجعية (SVD ↔ WEB والترانيم) جاهزة أوفلاين؛ لم يتم التحقق بعد من ملفات النماذج العصبية ONNX.'
      : 'لم يتم التحقق من جاهزية ملفات الترجمة المحلية بعد.';
    messageEn = groundedAvailable
      ? 'Grounded Scripture (SVD ↔ WEB) and hymn translation are ready offline; neural ONNX assets are not yet verified.'
      : 'Local offline translation assets have not been verified yet.';
  } else {
    state = 'NOT_VERIFIED';
    messageAr = 'حالة الترجمة المحلية غير مؤكدة بالكامل حالياً.';
    messageEn = 'Offline translation readiness is not fully verified.';
  }

  return {
    state,
    groundedAvailable,
    models,
    missingSummaryFiles,
    messageAr,
    messageEn,
    cloudOptInRequired: true,
    checkedAt,
  };
}

export const BUILTIN_LOCAL_MODELS: LocalModelEntry[] = [
  {
    id: 'churchly-nlu-sqlite-v2',
    name: 'Churchly Local NLU + Semantic SQLite Engine',
    kind: 'builtin_nlu',
    status: 'active',
    sizeBytes: Math.round(2.4 * 1024 * 1024),
    descriptionAr:
      'محرك محلي مدمج يعمل فوراً 100% أوفلاين بدون إنترنت — يدعم اللهجة المصرية، تصحيح الأخطاء الإملائية، البحث الدلالي، وربط الكتاب المقدس والترانيم (SVD ↔ WEB).',
    descriptionEn:
      'Built-in 100% offline engine active immediately — Egyptian Arabic dialect NLU, typo-tolerant fuzzy book matcher, BM25/TF-IDF search, and parallel Scripture/hymn grounding (SVD ↔ WEB).',
  },
  {
    id: 'marian-mt-ar-en-pack',
    name: 'MarianMT Bidirectional Offline Translation (AR ↔ EN)',
    kind: 'whisper_wasm',
    status: 'available',
    sizeBytes: Math.round(231.9 * 1024 * 1024),
    descriptionAr:
      'حزمة اختيارية للترجمة العصبية الحرة أوفلاين (/models/Xenova/opus-mt-ar-en و opus-mt-en-ar). تتطلب التحقق من وجود ملفات الأوزان (.onnx) على القرص — بينما يعمل الربط المرجعي للكتاب المقدس والترانيم بشكل مستقل.',
    descriptionEn:
      'Optional free-text offline neural translation pack (/models/Xenova/opus-mt-ar-en & opus-mt-en-ar). Requires verified local .onnx weight files on disk; parallel Scripture & hymn grounding works independently.',
  },
  {
    id: 'webgpu-local-llm-slot',
    name: 'Local WebGPU Hardware Accelerator Slot',
    kind: 'webgpu_llm',
    status: 'unsupported',
    sizeBytes: 900 * 1024 * 1024,
    descriptionAr:
      'متاح تلقائياً على الأجهزة المزودة بـ WebGPU لتسريع النماذج المحلية عبر كرت الشاشة، أو يعتمد على WASM SIMD المدمج.',
    descriptionEn:
      'Automatically activates GPU acceleration when WebGPU is available; falls back seamlessly to bundled WASM SIMD.',
  },
];

export function listLocalModels(
  caps: DeviceAiCapabilities | null,
  readiness?: OfflineTranslationReadinessSnapshot | null
): LocalModelEntry[] {
  const activeId = getActiveModelId();
  let customPacks: LocalModelEntry[] = [];
  try {
    const raw = localStorage.getItem(PACKS_STORAGE_KEY);
    if (raw) customPacks = JSON.parse(raw) as LocalModelEntry[];
  } catch {
    customPacks = [];
  }

  const builtins: LocalModelEntry[] = BUILTIN_LOCAL_MODELS.map((m) => {
    if (m.id === 'webgpu-local-llm-slot' && caps) {
      return {
        ...m,
        status: caps.webGpuSupported ? 'available' : 'unsupported',
      };
    }
    if (m.id === 'marian-mt-ar-en-pack') {
      if (readiness?.state === 'NEURAL_READY') {
        return {
          ...m,
          status: m.id === activeId ? 'active' : 'installed',
          notes: readiness.messageEn,
        };
      }
      if (readiness) {
        return {
          ...m,
          status: 'available',
          notes: readiness.messageEn,
        };
      }
      return { ...m, status: 'available' };
    }
    if (m.id === activeId) {
      return { ...m, status: 'active' };
    }
    return m;
  });

  return [
    ...builtins,
    ...customPacks.map((p) => (p.id === activeId ? { ...p, status: 'active' as const } : p)),
  ];
}

export function getActiveModelId(): string {
  try {
    return localStorage.getItem(ACTIVE_MODEL_KEY) || 'churchly-nlu-sqlite-v2';
  } catch {
    return 'churchly-nlu-sqlite-v2';
  }
}

export function setActiveModelId(modelId: string): void {
  try {
    localStorage.setItem(ACTIVE_MODEL_KEY, modelId);
  } catch {
    // ignore
  }
}

export async function importLocalModelPack(file: File): Promise<LocalModelEntry> {
  const buf = await file.arrayBuffer();
  const id = `pack_${Date.now()}`;
  const sizeMb = Math.max(0.01, Math.round((buf.byteLength / (1024 * 1024)) * 100) / 100);
  const entry: LocalModelEntry = {
    id,
    name: file.name,
    kind: 'local_lexicon_pack',
    status: 'installed',
    sizeBytes: buf.byteLength,
    descriptionAr: `حزمة محلية مستوردة (${sizeMb} MB) مخزنة في IndexedDB للاستخدام أوفلاين.`,
    descriptionEn: `Imported local pack (${sizeMb} MB) persisted in IndexedDB for offline use.`,
    installedAt: new Date().toISOString(),
  };

  const db = await openPackDb();
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(PACK_STORE, 'readwrite');
      tx.objectStore(PACK_STORE).put(buf, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  let existing: LocalModelEntry[] = [];
  try {
    const raw = localStorage.getItem(PACKS_STORAGE_KEY);
    if (raw) existing = JSON.parse(raw);
  } catch {
    existing = [];
  }
  localStorage.setItem(PACKS_STORAGE_KEY, JSON.stringify([...existing, entry]));
  return entry;
}

export async function deleteLocalModelPack(packId: string): Promise<void> {
  const db = await openPackDb();
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(PACK_STORE, 'readwrite');
      tx.objectStore(PACK_STORE).delete(packId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
  let existing: LocalModelEntry[] = [];
  try {
    const raw = localStorage.getItem(PACKS_STORAGE_KEY);
    if (raw) existing = JSON.parse(raw);
  } catch {
    existing = [];
  }
  localStorage.setItem(PACKS_STORAGE_KEY, JSON.stringify(existing.filter((p) => p.id !== packId)));
  if (getActiveModelId() === packId) {
    setActiveModelId('churchly-nlu-sqlite-v2');
  }
}

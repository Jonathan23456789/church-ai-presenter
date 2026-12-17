// © 2026 Jonathan. All Rights Reserved.
import type { DeviceAiCapabilities, LocalModelEntry } from '../shared/agentTypes';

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

export const BUILTIN_LOCAL_MODELS: LocalModelEntry[] = [
  {
    id: 'churchly-nlu-sqlite-v2',
    name: 'Churchly Local NLU + Semantic SQLite Engine',
    kind: 'builtin_nlu',
    status: 'active',
    sizeBytes: Math.round(2.4 * 1024 * 1024),
    descriptionAr:
      'محرك محلي مدمج يعمل فوراً 100% أوفلاين بدون إنترنت — يدعم اللهجة المصرية، تصحيح الأخطاء الإملائية، البحث الدلالي في الكتاب المقدس والترانيم والـ PPTX.',
    descriptionEn:
      'Built-in 100% offline engine active immediately — Egyptian Arabic dialect NLU, typo-tolerant fuzzy book matcher, BM25/TF-IDF search across Bible, Hymns, Media & PPTX.',
  },
  {
    id: 'marian-mt-ar-en-pack',
    name: 'MarianMT Bidirectional Offline Translation (AR ↔ EN)',
    kind: 'whisper_wasm',
    status: 'installed',
    sizeBytes: Math.round(231.9 * 1024 * 1024),
    descriptionAr:
      'نماذج ترجمة عصبية محلية مُضمّنة (/models/Xenova/opus-mt-ar-en و opus-mt-en-ar) مع ربط مباشر بترجمات الكتاب المقدس (SVD ↔ WEB) والترانيم ثنائية اللغة.',
    descriptionEn:
      'Pre-bundled offline neural translation (/models/Xenova/opus-mt-ar-en & opus-mt-en-ar) paired with SQLite parallel Scripture (SVD ↔ WEB) & bilingual hymn grounding.',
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

export function listLocalModels(caps: DeviceAiCapabilities | null): LocalModelEntry[] {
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

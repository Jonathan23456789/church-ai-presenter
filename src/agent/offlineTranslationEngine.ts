// © 2026 Jonathan. All Rights Reserved.
import type {
  LocalTranslationResult,
  MarianModelId,
  TranslationDirection,
  TranslationEngineStatus,
} from '../shared/agentTypes';
import {
  applyChurchGlossaryPostFix,
  detectTranslationDirection,
  getMarianModelForDirection,
  normalizeEgyptianToMsaForMt,
  splitIntoTranslationChunks,
} from '../shared/churchTranslationLexicon';

interface TranslationWorkerJob {
  resolve: (data: any) => void;
  reject: (err: Error) => void;
  onPartialResult?: (partialText: string, chunkIndex: number, totalChunks: number) => void;
  onStatus?: (status: TranslationEngineStatus, detail?: string) => void;
}

let translationWorker: Worker | null = null;
const activeTranslationJobs = new Map<string, TranslationWorkerJob>();
const loadedTranslationModels = new Set<MarianModelId>();
let translationRequestSeq = 0;

function ensureTranslationWorker(): Worker {
  if (typeof Worker === 'undefined') {
    throw new Error('UNSUPPORTED_WORKER: Web Workers are unavailable in this browser.');
  }
  if (translationWorker) return translationWorker;

  const w = new Worker(new URL('./translationWorker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (ev: MessageEvent<any>) => {
    const msg = ev.data;
    if (!msg?.id) return;
    const job = activeTranslationJobs.get(msg.id);
    if (!job) return;

    if (msg.type === 'progress') {
      job.onStatus?.('loading', msg.info?.file ? String(msg.info.file) : undefined);
      return;
    }

    if (msg.type === 'chunk') {
      job.onPartialResult?.(String(msg.partialText || ''), Number(msg.index || 0), Number(msg.total || 1));
      return;
    }

    activeTranslationJobs.delete(msg.id);
    if (msg.ok) {
      if (msg.modelId) loadedTranslationModels.add(msg.modelId as MarianModelId);
      job.resolve(msg);
    } else {
      job.reject(new Error(msg.error || 'Local translation worker failed'));
    }
  };

  w.onerror = (ev: ErrorEvent) => {
    const err = new Error(ev.message || 'Translation worker crashed unexpectedly');
    for (const [id, job] of activeTranslationJobs.entries()) {
      activeTranslationJobs.delete(id);
      job.reject(err);
    }
    translationWorker = null;
    loadedTranslationModels.clear();
  };

  translationWorker = w;
  return w;
}

export function cancelActiveTranslationJob(reason = 'CANCELLED_BY_USER'): void {
  translationRequestSeq += 1;
  if (translationWorker) {
    try {
      translationWorker.terminate();
    } catch {
      // ignore
    }
    translationWorker = null;
  }
  loadedTranslationModels.clear();
  for (const [id, job] of activeTranslationJobs.entries()) {
    activeTranslationJobs.delete(id);
    job.reject(new Error(reason));
  }
}

export function isTranslationModelLoaded(direction: TranslationDirection): boolean {
  return loadedTranslationModels.has(getMarianModelForDirection(direction));
}

export async function warmUpTranslationModel(direction: TranslationDirection = 'ar-en'): Promise<boolean> {
  try {
    const modelId = getMarianModelForDirection(direction);
    if (loadedTranslationModels.has(modelId)) return true;
    const w = ensureTranslationWorker();
    const id = `tr_warm_${Date.now()}`;
    await new Promise<void>((resolve, reject) => {
      activeTranslationJobs.set(id, { resolve, reject });
      w.postMessage({ id, type: 'load', modelId });
    });
    return true;
  } catch {
    return false;
  }
}

interface GroundingResponse {
  matched: boolean;
  source?: 'bible' | 'hymn';
  reference?: string;
  translatedText?: string;
}

async function tryLookupLocalGrounding(
  text: string,
  targetLang: 'ar' | 'en'
): Promise<GroundingResponse | null> {
  if (typeof fetch === 'undefined') return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 2000) : null;
  try {
    const res = await fetch('/api/agent/v2/translate-grounding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, targetLang }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      matched?: boolean;
      grounded?: boolean;
      source?: string | null;
      reference?: string | null;
      referenceLabel?: string | null;
      translatedText?: string | null;
    };
    const isMatched = Boolean(data?.matched || data?.grounded);
    if (!isMatched || !data.translatedText) return null;
    return {
      matched: true,
      source: data.source === 'sqlite_hymn' || data.source === 'hymn' ? 'hymn' : 'bible',
      reference: data.reference ?? data.referenceLabel ?? undefined,
      translatedText: data.translatedText,
    };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Translates text 100% locally:
 * 1) Checks local SQLite Scripture (SVD <-> WEB) and Bilingual Hymns first for exact canonical wording.
 * 2) Otherwise streams sentence chunks through bundled MarianMT ONNX Web Worker (`opus-mt-ar-en` / `opus-mt-en-ar`)
 *    with Egyptian->MSA smoothing and Biblical glossary post-fixes.
 */
export async function translateTextLocally(params: {
  text: string;
  targetLang?: 'ar' | 'en';
  allowGrounding?: boolean;
  onStatus?: (status: TranslationEngineStatus, detail?: string) => void;
  onPartialResult?: (partialText: string, chunkIndex: number, totalChunks: number) => void;
}): Promise<LocalTranslationResult> {
  const raw = (params.text || '').trim();
  if (!raw) {
    return {
      sourceText: '',
      translatedText: '',
      direction: 'ar-en',
      modelId: 'Xenova/opus-mt-ar-en',
      groundedSource: null,
      durationMs: 0,
      chunkCount: 0,
      warnings: [],
    };
  }

  const startedAt = performance.now();
  const mySeq = ++translationRequestSeq;
  const direction = detectTranslationDirection(raw, params.targetLang);
  const targetLang: 'ar' | 'en' = direction === 'ar-en' ? 'en' : 'ar';
  const modelId = getMarianModelForDirection(direction);

  // 1) Local SQLite Bible / Bilingual Hymn Grounding
  if (params.allowGrounding !== false) {
    const grounded = await tryLookupLocalGrounding(raw, targetLang);
    if (mySeq !== translationRequestSeq) {
      throw new Error('CANCELLED_BY_NEWER_JOB');
    }
    if (grounded?.matched && grounded.translatedText) {
      params.onPartialResult?.(grounded.translatedText, 0, 1);
      params.onStatus?.('ready');
      return {
        sourceText: raw,
        translatedText: grounded.translatedText,
        direction,
        modelId: 'sqlite-grounding',
        groundedSource: grounded.source || 'bible',
        groundedReference: grounded.reference,
        durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
        chunkCount: 1,
        warnings: [],
      };
    }
  }

  // 2) Neural MarianMT local inference via Web Worker
  const preparedInput = direction === 'ar-en' ? normalizeEgyptianToMsaForMt(raw) : raw;
  const chunks = splitIntoTranslationChunks(preparedInput);

  if (!loadedTranslationModels.has(modelId)) {
    params.onStatus?.('loading');
  } else {
    params.onStatus?.('translating');
  }

  const worker = ensureTranslationWorker();
  const jobId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const res = await new Promise<{ translatedText: string; durationMs: number }>((resolve, reject) => {
    activeTranslationJobs.set(jobId, {
      resolve,
      reject,
      onStatus: params.onStatus,
      onPartialResult: (partial, idx, total) => {
        params.onStatus?.('translating');
        const polishedPartial = applyChurchGlossaryPostFix(partial, direction);
        params.onPartialResult?.(polishedPartial, idx, total);
      },
    });
    worker.postMessage({
      id: jobId,
      type: 'translate',
      modelId,
      chunks,
    });
  });

  if (mySeq !== translationRequestSeq) {
    throw new Error('CANCELLED_BY_NEWER_JOB');
  }

  const finalTranslated = applyChurchGlossaryPostFix(res.translatedText || '', direction);
  params.onStatus?.('ready');

  return {
    sourceText: raw,
    translatedText: finalTranslated,
    direction,
    modelId,
    groundedSource: null,
    durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
    chunkCount: chunks.length,
    warnings: [],
  };
}

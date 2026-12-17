// © 2026 Jonathan. All Rights Reserved.
import type { MarianModelId } from '../shared/agentTypes';

const LOCAL_TRANSFORMERS_PATH = '/vendor/transformers/transformers.min.js';

let activePipeline: any = null;
let loadedModelId: MarianModelId | null = null;
let workerQueue: Promise<void> = Promise.resolve();

async function getTransformers() {
  const origin = typeof self !== 'undefined' && self.location ? self.location.origin : '';
  const localUrl = origin ? `${origin}${LOCAL_TRANSFORMERS_PATH}` : LOCAL_TRANSFORMERS_PATH;
  return await import(/* @vite-ignore */ localUrl);
}

function configureEnv(env: any): void {
  const origin = typeof self !== 'undefined' && self.location ? self.location.origin : '';
  env.allowLocalModels = true;
  env.allowRemoteModels = false;
  env.useBrowserCache = true;
  env.useWasmCache = true;
  env.localModelPath = origin ? `${origin}/models/` : '/models/';
  if (env.backends?.onnx?.wasm) {
    env.backends.onnx.wasm.wasmPaths = origin ? `${origin}/vendor/transformers/` : '/vendor/transformers/';
    env.backends.onnx.wasm.numThreads =
      typeof self !== 'undefined' && (self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated
        ? 4
        : 1;
    env.backends.onnx.wasm.proxy = false;
  }
}

async function ensureTranslationPipeline(id: string, modelId: MarianModelId) {
  if (activePipeline && loadedModelId === modelId) {
    return activePipeline;
  }
  if (activePipeline) {
    try {
      await activePipeline.dispose();
    } catch {
      // ignore disposal error
    }
    activePipeline = null;
    loadedModelId = null;
  }

  const { pipeline, env } = await getTransformers();
  configureEnv(env);

  const onProgress = (info: Record<string, unknown>) => {
    self.postMessage({ id, type: 'progress', modelId, info });
  };

  const pipe = await pipeline('translation', modelId, {
    device: 'wasm',
    dtype: 'q8',
    local_files_only: true,
    progress_callback: onProgress as unknown as (data: unknown) => void,
  });

  activePipeline = pipe;
  loadedModelId = modelId;
  return pipe;
}

async function handleMessage(msg: {
  id: string;
  type: 'load' | 'translate' | 'dispose';
  modelId?: MarianModelId;
  chunks?: string[];
}) {
  const { id, type } = msg;
  try {
    if (type === 'dispose') {
      if (activePipeline) {
        await activePipeline.dispose().catch(() => {});
        activePipeline = null;
        loadedModelId = null;
      }
      self.postMessage({ id, type: 'result', ok: true });
      return;
    }

    const modelId: MarianModelId = msg.modelId || 'Xenova/opus-mt-ar-en';

    if (type === 'load') {
      await ensureTranslationPipeline(id, modelId);
      self.postMessage({ id, type: 'result', ok: true, modelId });
      return;
    }

    if (type === 'translate') {
      const chunks = Array.isArray(msg.chunks) ? msg.chunks : [];
      if (chunks.length === 0) {
        self.postMessage({ id, type: 'result', ok: true, modelId, translatedText: '', durationMs: 0 });
        return;
      }

      const startedAt = performance.now();
      const pipe = await ensureTranslationPipeline(id, modelId);
      const translatedChunks: string[] = [];

      for (let i = 0; i < chunks.length; i++) {
        const chunkText = chunks[i];
        const out = await pipe(chunkText, {
          max_new_tokens: 180,
          num_beams: 2,
          repetition_penalty: 1.1,
        });
        const first = Array.isArray(out) ? out[0] : out;
        const piece = String(first?.translation_text || '').trim();
        translatedChunks.push(piece);
        self.postMessage({
          id,
          type: 'chunk',
          index: i,
          total: chunks.length,
          partialText: translatedChunks.filter(Boolean).join(' '),
        });
      }

      self.postMessage({
        id,
        type: 'result',
        ok: true,
        modelId,
        translatedText: translatedChunks.filter(Boolean).join(' '),
        durationMs: Math.round(performance.now() - startedAt),
      });
      return;
    }
  } catch (err: unknown) {
    self.postMessage({
      id,
      type: 'result',
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

self.onmessage = (ev: MessageEvent) => {
  const msg = ev.data;
  workerQueue = workerQueue.then(() => handleMessage(msg)).catch(() => {});
};

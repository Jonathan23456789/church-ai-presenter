// © 2026 Jonathan. All Rights Reserved.
import type { SttLanguageOption, WhisperModelId } from '../shared/agentTypes';

const LOCAL_TRANSFORMERS_PATH = '/vendor/transformers/transformers.min.js';
const TRANSFORMERS_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.3.3';

type AutomaticSpeechRecognitionPipeline = any;

let activePipeline: any = null;
let loadedModelId: WhisperModelId | null = null;
let loadedBackend: 'webgpu' | 'wasm' | null = null;

async function getTransformers(allowRemote = false) {
  const origin = typeof self !== 'undefined' && self.location ? self.location.origin : '';
  const localUrl = origin ? `${origin}${LOCAL_TRANSFORMERS_PATH}` : LOCAL_TRANSFORMERS_PATH;
  try {
    return await import(/* @vite-ignore */ localUrl);
  } catch (localErr) {
    const reason = localErr instanceof Error ? localErr.message : String(localErr);
    if (!allowRemote) {
      throw new Error(
        `LOCAL_RUNTIME_MISSING: Offline Transformers runtime (${LOCAL_TRANSFORMERS_PATH}) failed to load (${reason}).`
      );
    }
    try {
      return await import(/* @vite-ignore */ TRANSFORMERS_CDN);
    } catch {
      throw localErr;
    }
  }
}

function configureTransformersEnv(env: any, allowRemote: boolean): void {
  const origin = typeof self !== 'undefined' && self.location ? self.location.origin : '';
  env.allowLocalModels = true;
  env.allowRemoteModels = allowRemote;
  env.useBrowserCache = true;
  env.useWasmCache = true;
  env.localModelPath = origin ? `${origin}/models/` : '/models/';

  if (env.backends?.onnx?.wasm) {
    env.backends.onnx.wasm.wasmPaths = origin ? `${origin}/vendor/transformers/` : '/vendor/transformers/';
    // Only use multi-threaded WASM when Cross-Origin Isolation (SharedArrayBuffer) is active
    env.backends.onnx.wasm.numThreads =
      typeof self !== 'undefined' && (self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated
        ? 4
        : 1;
    env.backends.onnx.wasm.proxy = false;
  }
}

async function resolveWorkerBackend(preferred: 'webgpu' | 'wasm'): Promise<'webgpu' | 'wasm'> {
  if (preferred === 'webgpu' && typeof navigator !== 'undefined' && 'gpu' in navigator) {
    try {
      const adapter = await (navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu?.requestAdapter();
      if (adapter) return 'webgpu';
    } catch {
      // fall through to wasm
    }
  }
  return 'wasm';
}

async function ensureAsrPipeline(params: {
  id: string;
  modelId: WhisperModelId;
  preferredBackend: 'webgpu' | 'wasm';
  allowRemote: boolean;
}): Promise<{ pipe: AutomaticSpeechRecognitionPipeline; backend: 'webgpu' | 'wasm' }> {
  const { id, modelId, preferredBackend, allowRemote } = params;
  const targetBackend = await resolveWorkerBackend(preferredBackend);

  if (activePipeline && loadedModelId === modelId && loadedBackend === targetBackend) {
    return { pipe: activePipeline, backend: targetBackend };
  }

  // Dispose any prior pipeline cleanly to free WASM/WebGPU memory
  if (activePipeline) {
    try {
      await activePipeline.dispose();
    } catch {
      // ignore disposal errors
    }
    activePipeline = null;
    loadedModelId = null;
    loadedBackend = null;
  }

  const { pipeline, env } = await getTransformers(allowRemote);
  configureTransformersEnv(env, allowRemote);

  const onProgress = (info: Record<string, unknown>) => {
    self.postMessage({
      id,
      type: 'progress',
      info,
    });
  };

  const tryLoad = async (device: 'webgpu' | 'wasm') => {
    const dtype = device === 'webgpu' ? 'fp32' : 'q8';
    try {
      return await pipeline('automatic-speech-recognition', modelId, {
        device,
        dtype,
        local_files_only: !allowRemote,
        progress_callback: onProgress as unknown as (data: unknown) => void,
      });
    } catch (firstErr) {
      // Retry without explicit dtype in case model repository uses default ONNX naming
      if (dtype !== undefined) {
        return await pipeline('automatic-speech-recognition', modelId, {
          device,
          local_files_only: !allowRemote,
          progress_callback: onProgress as unknown as (data: unknown) => void,
        });
      }
      throw firstErr;
    }
  };

  try {
    const pipe = await tryLoad(targetBackend);
    activePipeline = pipe;
    loadedModelId = modelId;
    loadedBackend = targetBackend;
    return { pipe, backend: targetBackend };
  } catch (err) {
    // If WebGPU failed during initialization, transparently fall back to WASM
    if (targetBackend === 'webgpu') {
      const pipe = await tryLoad('wasm');
      activePipeline = pipe;
      loadedModelId = modelId;
      loadedBackend = 'wasm';
      return { pipe, backend: 'wasm' };
    }
    throw err;
  }
}

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data as {
    id: string;
    type: 'download' | 'load' | 'transcribe' | 'dispose';
    modelId?: WhisperModelId;
    preferredBackend?: 'webgpu' | 'wasm';
    audio?: Float32Array;
    sampleRate?: number;
    language?: SttLanguageOption;
    allowRemote?: boolean;
  };

  const { id, type } = msg;

  try {
    if (type === 'dispose') {
      if (activePipeline) {
        await activePipeline.dispose().catch(() => {});
        activePipeline = null;
        loadedModelId = null;
        loadedBackend = null;
      }
      self.postMessage({ id, type: 'result', ok: true });
      return;
    }

    if (type === 'download') {
      const modelId = msg.modelId || 'Xenova/whisper-tiny';
      const { backend } = await ensureAsrPipeline({
        id,
        modelId,
        preferredBackend: msg.preferredBackend || 'wasm',
        allowRemote: true,
      });
      self.postMessage({ id, type: 'result', ok: true, modelId, backend });
      return;
    }

    if (type === 'load') {
      const modelId = msg.modelId || 'Xenova/whisper-tiny';
      const { backend } = await ensureAsrPipeline({
        id,
        modelId,
        preferredBackend: msg.preferredBackend || 'wasm',
        allowRemote: Boolean(msg.allowRemote),
      });
      self.postMessage({ id, type: 'result', ok: true, modelId, backend });
      return;
    }

    if (type === 'transcribe') {
      const modelId = msg.modelId || 'Xenova/whisper-tiny';
      const audio = msg.audio;
      if (!audio || audio.length === 0) {
        throw new Error('EMPTY_AUDIO: No PCM audio samples provided to worker.');
      }

      const startedAt = performance.now();
      const { pipe, backend } = await ensureAsrPipeline({
        id,
        modelId,
        preferredBackend: msg.preferredBackend || 'wasm',
        // Strict offline default: do not reach network during transcription unless explicitly requested
        allowRemote: Boolean(msg.allowRemote),
      });

      const whisperLang =
        msg.language === 'ar' ? 'arabic' : msg.language === 'en' ? 'english' : undefined;

      const output = await pipe(audio, {
        ...(whisperLang ? { language: whisperLang } : {}),
        task: 'transcribe',
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: true,
      });

      const single = Array.isArray(output) ? output[0] : output;
      const rawText = (single?.text || '').trim();
      const chunks = Array.isArray(single?.chunks)
        ? single.chunks.map((c: { text?: string; timestamp?: [number, number] | null }) => ({
            text: (c?.text || '').trim(),
            timestamp: c?.timestamp ?? null,
          }))
        : undefined;

      self.postMessage({
        id,
        type: 'result',
        ok: true,
        modelId,
        backend,
        rawText,
        chunks,
        processingMs: Math.round(performance.now() - startedAt),
      });
      return;
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({
      id,
      type: 'result',
      ok: false,
      error: message,
    });
  }
};

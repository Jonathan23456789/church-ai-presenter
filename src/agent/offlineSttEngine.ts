// © 2026 Jonathan. All Rights Reserved.
import type {
  DeviceAiCapabilities,
  SttDownloadProgress,
  SttLanguageOption,
  SttTranscriptionResult,
  WhisperModelId,
} from '../shared/agentTypes';
import { decodeAudioBlobTo16kMono } from './audioDecoder';
import { inspectDeviceAiCapabilities } from './offlineModelManager';
import {
  deleteWhisperModelFromCache,
  inspectWhisperCacheForModel,
  saveInstalledWhisperMeta,
  selectPreferredSttBackend,
} from './voiceSttConfig';

interface PendingWorkerJob {
  resolve: (data: WorkerResultMessage) => void;
  reject: (err: Error) => void;
  onProgress?: (progress: SttDownloadProgress) => void;
  modelId: WhisperModelId;
}

interface WorkerResultMessage {
  id: string;
  type: 'result' | 'progress';
  ok?: boolean;
  error?: string;
  modelId?: WhisperModelId;
  backend?: 'webgpu' | 'wasm';
  rawText?: string;
  chunks?: Array<{ text: string; timestamp: [number, number] | null }>;
  processingMs?: number;
  info?: {
    status?: string;
    file?: string;
    progress?: number;
    loaded?: number;
    total?: number;
  };
}

let sttWorker: Worker | null = null;
const activeJobs = new Map<string, PendingWorkerJob>();
let currentTranscriptionJobId: string | null = null;
let loadedModelInWorker: WhisperModelId | null = null;

function ensureWorker(): Worker {
  if (typeof Worker === 'undefined') {
    throw new Error('UNSUPPORTED_WORKER: Web Workers are unavailable in this browser.');
  }
  if (sttWorker) return sttWorker;

  const w = new Worker(new URL('./sttWorker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (ev: MessageEvent<WorkerResultMessage>) => {
    const msg = ev.data;
    if (!msg?.id) return;
    const job = activeJobs.get(msg.id);
    if (!job) return;

    if (msg.type === 'progress' && msg.info) {
      const info = msg.info;
      const pct =
        typeof info.progress === 'number' && Number.isFinite(info.progress)
          ? Math.min(100, Math.max(0, Math.round(info.progress)))
          : null;
      if (typeof job.onProgress === 'function') {
        job.onProgress({
          modelId: job.modelId,
          file: info.file,
          progress: pct,
          loadedBytes: info.loaded,
          totalBytes: info.total,
          statusLabel: info.status || 'loading',
        });
      }
      return;
    }

    activeJobs.delete(msg.id);
    if (msg.ok) {
      job.resolve(msg);
    } else {
      job.reject(new Error(msg.error || 'Whisper worker failed'));
    }
  };

  w.onerror = (ev: ErrorEvent) => {
    const err = new Error(ev.message || 'STT Worker crashed unexpectedly');
    for (const [id, job] of activeJobs.entries()) {
      activeJobs.delete(id);
      job.reject(err);
    }
    sttWorker = null;
    loadedModelInWorker = null;
  };

  sttWorker = w;
  return w;
}

export function isModelLoadedInWorker(modelId: WhisperModelId): boolean {
  return sttWorker !== null && loadedModelInWorker === modelId;
}

/**
 * Terminates the active STT worker to immediately cancel any running inference or download.
 */
export function cancelActiveSttJob(reason = 'CANCELLED_BY_USER'): void {
  if (sttWorker) {
    try {
      sttWorker.terminate();
    } catch {
      // ignore
    }
    sttWorker = null;
  }
  loadedModelInWorker = null;
  currentTranscriptionJobId = null;

  for (const [id, job] of activeJobs.entries()) {
    activeJobs.delete(id);
    job.reject(new Error(reason));
  }
}

export function hasActiveTranscription(): boolean {
  return currentTranscriptionJobId !== null;
}

async function resolveDeviceBackend(capsArg?: DeviceAiCapabilities): Promise<'webgpu' | 'wasm'> {
  const caps = capsArg || (await inspectDeviceAiCapabilities());
  const backend = selectPreferredSttBackend(caps);
  if (!backend) {
    throw new Error('UNSUPPORTED_DEVICE: Neither WebGPU nor WebAssembly is supported in this browser.');
  }
  return backend;
}

/**
 * Explicitly downloads a multilingual Whisper model into browser Cache API storage.
 * Requires user initiation and network only during this explicit download action.
 */
export async function downloadWhisperModel(
  modelId: WhisperModelId,
  onProgress?: (progress: SttDownloadProgress) => void
): Promise<{ modelId: WhisperModelId; backend: 'webgpu' | 'wasm'; filesCount: number }> {
  const existing = await inspectWhisperCacheForModel(modelId);
  const backend = await resolveDeviceBackend();
  const worker = ensureWorker();
  const jobId = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const useLocalOnly = Boolean(existing.bundledLocally);
  const result = await new Promise<WorkerResultMessage>((resolve, reject) => {
    activeJobs.set(jobId, { resolve, reject, onProgress, modelId });
    worker.postMessage({
      id: jobId,
      type: useLocalOnly ? 'load' : 'download',
      modelId,
      preferredBackend: backend,
      allowRemote: !useLocalOnly,
    });
  });

  loadedModelInWorker = modelId;
  const cacheInfo = await inspectWhisperCacheForModel(modelId);
  saveInstalledWhisperMeta({
    modelId,
    installedAt: new Date().toISOString(),
    backendPreferred: result.backend || backend,
    cachedFilesCount: cacheInfo.filesCount,
    cachedBytesApprox: cacheInfo.approxBytes || undefined,
  });

  return {
    modelId,
    backend: result.backend || backend,
    filesCount: cacheInfo.filesCount,
  };
}

/**
 * Loads an already-installed Whisper model strictly offline (local_files_only = true).
 */
export async function loadInstalledWhisperModel(
  modelId: WhisperModelId,
  onProgress?: (progress: SttDownloadProgress) => void
): Promise<{ modelId: WhisperModelId; backend: 'webgpu' | 'wasm' }> {
  const cacheInfo = await inspectWhisperCacheForModel(modelId);
  if (!cacheInfo.installed) {
    throw new Error('MODEL_NOT_INSTALLED: Please download this local Whisper model first.');
  }
  const backend = await resolveDeviceBackend();
  const worker = ensureWorker();
  const jobId = `load_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const res = await new Promise<WorkerResultMessage>((resolve, reject) => {
    activeJobs.set(jobId, { resolve, reject, onProgress, modelId });
    worker.postMessage({
      id: jobId,
      type: 'load',
      modelId,
      preferredBackend: backend,
      allowRemote: false,
    });
  });

  loadedModelInWorker = modelId;
  return {
    modelId,
    backend: res.backend || backend,
  };
}

/**
 * Deletes cached model files for the given Whisper model and disposes worker session if active.
 */
export async function removeLocalWhisperModel(modelId: WhisperModelId): Promise<number> {
  if (loadedModelInWorker === modelId && sttWorker) {
    const jobId = `disp_${Date.now()}`;
    await new Promise<void>((resolve) => {
      activeJobs.set(jobId, {
        resolve: () => resolve(),
        reject: () => resolve(),
        modelId,
      });
      sttWorker?.postMessage({ id: jobId, type: 'dispose' });
      setTimeout(resolve, 400);
    });
    loadedModelInWorker = null;
  }
  return deleteWhisperModelFromCache(modelId);
}

/**
 * Decodes recorded Blob to 16kHz mono PCM and transcribes 100% locally in Web Worker.
 * Never uploads audio or invokes any cloud STT API.
 */
export async function transcribeBlobOffline(params: {
  blob: Blob;
  modelId: WhisperModelId;
  language: SttLanguageOption;
  onPhase?: (phase: 'decoding' | 'loading_model' | 'transcribing') => void;
  onProgress?: (progress: SttDownloadProgress) => void;
}): Promise<SttTranscriptionResult & { warnings: string[] }> {
  const { blob, modelId, language, onPhase, onProgress } = params;

  const cacheInfo = await inspectWhisperCacheForModel(modelId);
  if (!cacheInfo.installed) {
    throw new Error('MODEL_NOT_INSTALLED: Download the offline Whisper model in Models & Voice first.');
  }

  onPhase?.('decoding');
  const decoded = await decodeAudioBlobTo16kMono(blob);

  if (!loadedModelInWorker || loadedModelInWorker !== modelId) {
    onPhase?.('loading_model');
  }

  const backend = await resolveDeviceBackend();
  const worker = ensureWorker();
  const jobId = `stt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  currentTranscriptionJobId = jobId;

  onPhase?.('transcribing');

  try {
    // Copy PCM buffer so caller's decoded object stays safe and transfer ownership cleanly
    const transferablePcm = new Float32Array(decoded.pcm16k);
    const res = await new Promise<WorkerResultMessage>((resolve, reject) => {
      activeJobs.set(jobId, { resolve, reject, onProgress, modelId });
      worker.postMessage(
        {
          id: jobId,
          type: 'transcribe',
          modelId,
          preferredBackend: backend,
          audio: transferablePcm,
          sampleRate: decoded.sampleRate,
          language,
          allowRemote: false,
        },
        [transferablePcm.buffer]
      );
    });

    loadedModelInWorker = modelId;
    return {
      rawText: res.rawText || '',
      languageUsed: language,
      modelId,
      backendUsed: res.backend || backend,
      durationSec: decoded.durationSec,
      processingMs: res.processingMs || 0,
      chunks: res.chunks,
      warnings: decoded.warnings,
    };
  } finally {
    if (currentTranscriptionJobId === jobId) {
      currentTranscriptionJobId = null;
    }
  }
}

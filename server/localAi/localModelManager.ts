// © 2026 Jonathan. All Rights Reserved.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDb } from '../db';
import {
  getLocalInferenceConfig,
  runLocalInference,
  type LocalModelRecord,
  type LocalRuntimeType,
} from './localInferenceEngine';

export interface HardwareCapabilityReport {
  platform: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  totalRamMb: number;
  freeRamMb: number;
  hasSufficientRamFor3B: boolean;
  hasSufficientRamFor7B: boolean;
  runtimes: {
    llamaCliAvailable: boolean;
    llamaServerAvailable: boolean;
    ollamaBinaryAvailable: boolean;
    ollamaLoopbackReachable: boolean;
    ollamaLoopbackModels: string[];
    nodeSqliteReady: boolean;
    translationOnnxWeightsReady: boolean;
    translationManifestOnlyCount: number;
  };
}

export interface GgufHeaderInspection {
  valid: boolean;
  version: number;
  tensorCount: number;
  kvCount: number;
  error?: string;
}

const ALLOWED_MODEL_ROOTS = [
  path.resolve(process.cwd(), 'data', 'models'),
  path.resolve(process.cwd(), 'public', 'models'),
];

const inFlightModelOps = new Map<string, Promise<unknown>>();

function withModelLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightModelOps.get(key);
  if (existing) {
    return existing.then(fn, fn);
  }
  const p = fn().finally(() => {
    if (inFlightModelOps.get(key) === p) {
      inFlightModelOps.delete(key);
    }
  });
  inFlightModelOps.set(key, p);
  return p;
}

export function ensureModelDirectories(): void {
  fs.mkdirSync(ALLOWED_MODEL_ROOTS[0], { recursive: true });
}

export function resolveSafeModelPath(rawPath: string): { ok: true; resolvedPath: string } | { ok: false; error: string } {
  const cleaned = String(rawPath || '').trim();
  if (!cleaned) {
    return { ok: false, error: 'Model file path is required.' };
  }
  if (cleaned.includes('\0')) {
    return { ok: false, error: 'Invalid null byte in model path.' };
  }

  ensureModelDirectories();
  const candidate = path.isAbsolute(cleaned)
    ? path.resolve(cleaned)
    : path.resolve(ALLOWED_MODEL_ROOTS[0], cleaned);

  const isWithinAllowedRoot = (target: string) =>
    ALLOWED_MODEL_ROOTS.some((root) => {
      const normRoot = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
      return target === root || target.startsWith(normRoot);
    });

  if (!isWithinAllowedRoot(candidate)) {
    return {
      ok: false,
      error: `Security violation: model path must reside inside ${ALLOWED_MODEL_ROOTS[0]} or ${ALLOWED_MODEL_ROOTS[1]}.`,
    };
  }

  if (fs.existsSync(candidate)) {
    try {
      const real = fs.realpathSync(candidate);
      if (!isWithinAllowedRoot(real)) {
        return { ok: false, error: 'Security violation: symlink target escapes allowed model directories.' };
      }
      return { ok: true, resolvedPath: real };
    } catch {
      return { ok: false, error: 'Unable to resolve real model path.' };
    }
  }

  return { ok: true, resolvedPath: candidate };
}

export function inspectGgufHeader(filePath: string): GgufHeaderInspection {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      return { valid: false, version: 0, tensorCount: 0, kvCount: 0, error: 'Target path is not a regular file.' };
    }
    if (stat.size < 24) {
      return {
        valid: false,
        version: 0,
        tensorCount: 0,
        kvCount: 0,
        error: `GGUF file too small (${stat.size} bytes; expected >= 24 byte header).`,
      };
    }

    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(24);
      const bytesRead = fs.readSync(fd, buf, 0, 24, 0);
      if (bytesRead < 24) {
        return { valid: false, version: 0, tensorCount: 0, kvCount: 0, error: 'Truncated GGUF header.' };
      }
      const magic = buf.subarray(0, 4).toString('ascii');
      if (magic !== 'GGUF') {
        return {
          valid: false,
          version: 0,
          tensorCount: 0,
          kvCount: 0,
          error: `Invalid GGUF magic header ("${magic.replace(/[^\x20-\x7E]/g, '?')}" instead of "GGUF").`,
        };
      }
      const version = buf.readUInt32LE(4);
      if (version < 1 || version > 3) {
        return {
          valid: false,
          version,
          tensorCount: 0,
          kvCount: 0,
          error: `Unsupported GGUF format version: ${version}.`,
        };
      }
      const tensorCount = Number(buf.readBigUInt64LE(8));
      const kvCount = Number(buf.readBigUInt64LE(16));
      return { valid: true, version, tensorCount, kvCount };
    } finally {
      fs.closeSync(fd);
    }
  } catch (err) {
    return { valid: false, version: 0, tensorCount: 0, kvCount: 0, error: (err as Error).message };
  }
}

export function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function probeBinary(bin: string): Promise<boolean> {
  const probeCmd = process.platform === 'win32' ? 'where.exe' : 'which';
  return new Promise((resolve) => {
    execFile(probeCmd, [bin], { timeout: 1500 }, (err, stdout) => {
      resolve(!err && Boolean(String(stdout || '').trim()));
    });
  });
}

async function probeLoopbackOllamaTags(ollamaHost: string): Promise<{ reachable: boolean; models: string[] }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 900);
    const resp = await fetch(`${ollamaHost}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return { reachable: false, models: [] };
    const data = (await resp.json()) as { models?: Array<{ name?: string }> };
    const models = Array.isArray(data.models) ? data.models.map((m) => String(m.name || '')).filter(Boolean) : [];
    return { reachable: true, models };
  } catch {
    return { reachable: false, models: [] };
  }
}

function inspectBundledOnnxTranslationWeights(): { weightsReady: boolean; manifestOnlyCount: number } {
  const xenovaDir = path.resolve(process.cwd(), 'public', 'models', 'Xenova');
  if (!fs.existsSync(xenovaDir)) {
    return { weightsReady: false, manifestOnlyCount: 0 };
  }
  let weightsReady = false;
  let manifestOnlyCount = 0;
  try {
    for (const dir of fs.readdirSync(xenovaDir)) {
      const full = path.join(xenovaDir, dir);
      if (!fs.statSync(full).isDirectory()) continue;
      let onnxCount = 0;
      const walk = (d: string) => {
        for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, entry.name);
          if (entry.isDirectory()) walk(p);
          else if (entry.name.endsWith('.onnx') && fs.statSync(p).size > 1024 * 1024) onnxCount += 1;
        }
      };
      walk(full);
      if (onnxCount >= 2) weightsReady = true;
      else if (fs.existsSync(path.join(full, 'manifest.json'))) manifestOnlyCount += 1;
    }
  } catch {
    // ignore scan errors
  }
  return { weightsReady, manifestOnlyCount };
}

export async function detectHardwareAndRuntimes(options?: { probeOllama?: boolean }): Promise<HardwareCapabilityReport> {
  const cpus = os.cpus();
  const totalRamMb = Math.round(os.totalmem() / (1024 * 1024));
  const freeRamMb = Math.round(os.freemem() / (1024 * 1024));
  const cfg = getLocalInferenceConfig();

  const [llamaCliAvailable, llamaServerAvailable, ollamaBinaryAvailable, ollamaProbe] = await Promise.all([
    probeBinary(cfg.llamaCliPath),
    probeBinary('llama-server'),
    probeBinary('ollama'),
    options?.probeOllama !== false ? probeLoopbackOllamaTags(cfg.ollamaHost) : Promise.resolve({ reachable: false, models: [] }),
  ]);

  const onnxStats = inspectBundledOnnxTranslationWeights();

  return {
    platform: os.platform(),
    arch: os.arch(),
    cpuModel: cpus[0]?.model || 'Unknown CPU',
    cpuCores: cpus.length,
    totalRamMb,
    freeRamMb,
    hasSufficientRamFor3B: freeRamMb >= 2400 || totalRamMb >= 3800,
    hasSufficientRamFor7B: freeRamMb >= 4800 || totalRamMb >= 7500,
    runtimes: {
      llamaCliAvailable,
      llamaServerAvailable,
      ollamaBinaryAvailable,
      ollamaLoopbackReachable: ollamaProbe.reachable,
      ollamaLoopbackModels: ollamaProbe.models,
      nodeSqliteReady: true,
      translationOnnxWeightsReady: onnxStats.weightsReady,
      translationManifestOnlyCount: onnxStats.manifestOnlyCount,
    },
  };
}

function mapModelRow(row: Record<string, unknown>): LocalModelRecord {
  let metadata: Record<string, unknown> = {};
  try {
    metadata = JSON.parse(String(row.metadata_json || '{}'));
  } catch {
    metadata = {};
  }
  return {
    id: String(row.id),
    name: String(row.name),
    format: String(row.format || 'gguf') as 'gguf' | 'onnx',
    filePath: String(row.file_path || ''),
    sizeBytes: Number(row.size_bytes || 0),
    sha256: String(row.sha256 || ''),
    runtimeType: String(row.runtime_type || 'llama_cpp') as LocalRuntimeType,
    quantization: String(row.quantization || ''),
    contextLength: Number(row.context_length || 2048),
    status: String(row.status || 'registered') as LocalModelRecord['status'],
    verifiedAt: row.verified_at ? String(row.verified_at) : null,
    smokeTestPassed: Boolean(Number(row.smoke_test_passed || 0)),
    lastLatencyMs: Number(row.last_latency_ms || 0),
    lastError: String(row.last_error || ''),
    isActive: Boolean(Number(row.is_active || 0)),
    metadata,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export function listLocalModels(): LocalModelRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM local_ai_models ORDER BY is_active DESC, updated_at DESC').all() as Array<
    Record<string, unknown>
  >;
  return rows.map(mapModelRow);
}

export function getLocalModelById(modelId: string): LocalModelRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM local_ai_models WHERE id = ?').get(modelId) as
    | Record<string, unknown>
    | undefined;
  return row ? mapModelRow(row) : null;
}

export function getActiveVerifiedLocalLlm(): LocalModelRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM local_ai_models WHERE is_active = 1 AND status = 'ready' AND smoke_test_passed = 1 LIMIT 1")
    .get() as Record<string, unknown> | undefined;
  return row ? mapModelRow(row) : null;
}

export async function registerLocalModel(input: {
  name: string;
  filePath?: string;
  runtimeType?: LocalRuntimeType;
  quantization?: string;
  contextLength?: number;
  expectedSha256?: string;
  ollamaTag?: string;
}): Promise<{ ok: boolean; model?: LocalModelRecord; errorAr?: string; errorEn?: string }> {
  const name = String(input.name || '').trim().slice(0, 120);
  if (!name) {
    return { ok: false, errorAr: 'اسم النموذج مطلوب.', errorEn: 'Model name is required.' };
  }

  const runtimeType: LocalRuntimeType =
    input.runtimeType === 'ollama' || input.runtimeType === 'onnx' ? input.runtimeType : 'llama_cpp';

  let resolvedPath = '';
  let sizeBytes = 0;
  let sha256 = '';
  let metadata: Record<string, unknown> = {};

  if (runtimeType === 'ollama') {
    const tag = String(input.ollamaTag || name).trim();
    if (!tag || /[^a-zA-Z0-9._:\-/]/.test(tag)) {
      return { ok: false, errorAr: 'وسم نموذج Ollama غير صالح.', errorEn: 'Invalid Ollama model tag.' };
    }
    resolvedPath = `ollama://${tag}`;
    metadata = { ollamaTag: tag };
  } else {
    const pathCheck = resolveSafeModelPath(input.filePath || '');
    if (!pathCheck.ok) {
      return { ok: false, errorAr: pathCheck.error, errorEn: pathCheck.error };
    }
    resolvedPath = pathCheck.resolvedPath;
    if (!fs.existsSync(resolvedPath)) {
      return {
        ok: false,
        errorAr: `ملف النموذج غير موجود على القرص: ${resolvedPath}`,
        errorEn: `Model file not found on disk: ${resolvedPath}`,
      };
    }

    const stat = fs.statSync(resolvedPath);
    sizeBytes = stat.size;

    if (runtimeType === 'llama_cpp') {
      const gguf = inspectGgufHeader(resolvedPath);
      if (!gguf.valid) {
        return {
          ok: false,
          errorAr: `فشل التحقق من ملف GGUF: ${gguf.error}`,
          errorEn: `GGUF validation failed: ${gguf.error}`,
        };
      }
      metadata = { ggufVersion: gguf.version, tensorCount: gguf.tensorCount, kvCount: gguf.kvCount };
    }

    sha256 = await computeFileSha256(resolvedPath);
    const expected = String(input.expectedSha256 || '').trim().toLowerCase();
    if (expected && expected !== sha256.toLowerCase()) {
      return {
        ok: false,
        errorAr: 'فشل مطابقة بصمة SHA-256 للملف المحلي.',
        errorEn: `SHA-256 checksum mismatch: expected ${expected}, got ${sha256}.`,
      };
    }
  }

  const db = getDb();
  const id = `local_llm_${crypto.randomBytes(5).toString('hex')}`;
  const ctx = Math.max(512, Math.min(32768, Number(input.contextLength || 2048)));
  const quant = String(input.quantization || '').trim().slice(0, 32);

  // IMPORTANT: Status starts as 'registered' — NEVER 'ready' until verifyAndSmokeTestModel passes real inference!
  db.prepare(
    `INSERT INTO local_ai_models
      (id, name, format, file_path, size_bytes, sha256, runtime_type, quantization, context_length, status, smoke_test_passed, is_active, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'registered', 0, 0, ?)`
  ).run(
    id,
    name,
    runtimeType === 'onnx' ? 'onnx' : 'gguf',
    resolvedPath,
    sizeBytes,
    sha256,
    runtimeType,
    quant,
    ctx,
    JSON.stringify(metadata)
  );

  return { ok: true, model: getLocalModelById(id)! };
}

/**
 * Validates integrity (file + GGUF magic header + SHA-256 checksum + RAM) AND runs
 * a genuine minimal local inference smoke test. Only marks model as 'ready' if real inference succeeds.
 */
export async function verifyAndSmokeTestModel(modelId: string): Promise<{
  ok: boolean;
  model: LocalModelRecord | null;
  errorAr: string;
  errorEn: string;
}> {
  return withModelLock(modelId, async () => {
    const db = getDb();
    const model = getLocalModelById(modelId);
    if (!model) {
      return { ok: false, model: null, errorAr: 'النموذج غير مسجل.', errorEn: 'Local model not found.' };
    }

    const markError = (errAr: string, errEn: string, latencyMs = 0) => {
      db.prepare(
        `UPDATE local_ai_models
         SET status = 'error', smoke_test_passed = 0, is_active = 0, last_error = ?, last_latency_ms = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(errEn.slice(0, 400), latencyMs, modelId);
      return { ok: false, model: getLocalModelById(modelId), errorAr: errAr, errorEn: errEn };
    };

    db.prepare("UPDATE local_ai_models SET status = 'loading', last_error = '', updated_at = datetime('now') WHERE id = ?").run(
      modelId
    );

    if (model.runtimeType === 'llama_cpp') {
      const pathCheck = resolveSafeModelPath(model.filePath);
      if (!pathCheck.ok || !fs.existsSync(model.filePath)) {
        return markError(
          'ملف النموذج مفقود أو خارج مجلد النماذج المسموح.',
          pathCheck.ok ? 'Model file missing on disk.' : pathCheck.error
        );
      }

      const gguf = inspectGgufHeader(model.filePath);
      if (!gguf.valid) {
        return markError(`ملف GGUF تالف: ${gguf.error}`, `Corrupt GGUF file: ${gguf.error}`);
      }

      const actualSha = await computeFileSha256(model.filePath);
      if (model.sha256 && actualSha.toLowerCase() !== model.sha256.toLowerCase()) {
        return markError(
          'تغيرت بصمة SHA-256 للملف — يُشتبه في تلف أو تعديل الملف.',
          `SHA-256 integrity mismatch (${actualSha} !== ${model.sha256}).`
        );
      }

      const freeMb = Math.round(os.freemem() / (1024 * 1024));
      const sizeMb = Math.round(model.sizeBytes / (1024 * 1024));
      if (sizeMb > 0 && freeMb < Math.max(256, Math.round(sizeMb * 1.15))) {
        return markError(
          `الذاكرة المتاحة (${freeMb} MB) غير كافية لتحميل النموذج (${sizeMb} MB).`,
          `Insufficient free RAM (${freeMb} MB) to load ${sizeMb} MB model safely.`
        );
      }
    }

    // Real inference smoke test (NO mock passes!)
    const smoke = await runLocalInference({
      model,
      prompt: 'Reply with OK.',
      config: { maxTokens: 16, temperature: 0, timeoutMs: 12000 },
    });

    if (!smoke.ok) {
      return markError(smoke.errorAr, smoke.errorEn, smoke.latencyMs);
    }

    db.prepare(
      `UPDATE local_ai_models
       SET status = 'ready', smoke_test_passed = 1, verified_at = datetime('now'),
           last_latency_ms = ?, last_error = '', updated_at = datetime('now')
       WHERE id = ?`
    ).run(smoke.latencyMs, modelId);

    return { ok: true, model: getLocalModelById(modelId), errorAr: '', errorEn: '' };
  });
}

export async function loadLocalModel(modelId: string): Promise<{
  ok: boolean;
  model: LocalModelRecord | null;
  errorAr: string;
  errorEn: string;
}> {
  const verifyRes = await verifyAndSmokeTestModel(modelId);
  if (!verifyRes.ok || !verifyRes.model) {
    return verifyRes;
  }
  const db = getDb();
  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare("UPDATE local_ai_models SET is_active = 0 WHERE id != ? AND is_active = 1").run(modelId);
    db.prepare("UPDATE local_ai_models SET is_active = 1, status = 'ready', updated_at = datetime('now') WHERE id = ?").run(
      modelId
    );
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  return { ok: true, model: getLocalModelById(modelId), errorAr: '', errorEn: '' };
}

export function unloadLocalModel(modelId: string): LocalModelRecord | null {
  const db = getDb();
  db.prepare(
    "UPDATE local_ai_models SET is_active = 0, status = CASE WHEN status = 'ready' THEN 'unloaded' ELSE status END, updated_at = datetime('now') WHERE id = ?"
  ).run(modelId);
  return getLocalModelById(modelId);
}

export function deleteLocalModel(modelId: string): void {
  getDb().prepare('DELETE FROM local_ai_models WHERE id = ?').run(modelId);
}

export async function getLocalModelStatusSummary(options?: { probeOllama?: boolean }) {
  const [hardware, models, activeVerifiedLlm] = [
    await detectHardwareAndRuntimes(options),
    listLocalModels(),
    getActiveVerifiedLocalLlm(),
  ];

  const cfg = getLocalInferenceConfig();
  return {
    deterministicNluReady: true,
    localLlmReady: Boolean(activeVerifiedLlm),
    localLlmState: activeVerifiedLlm ? ('verified_ready' as const) : ('no_verified_llm' as const),
    activeModel: activeVerifiedLlm,
    models,
    hardware,
    inferenceConfig: cfg,
    allowedModelDirs: ALLOWED_MODEL_ROOTS,
  };
}

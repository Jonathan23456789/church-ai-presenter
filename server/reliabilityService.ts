// © 2026 Jonathan. All Rights Reserved.
// Stage 10: System Diagnostics, Structured Error Logging, Backup Verification,
// Plugin Registry, Safe Migration Ledger, and OpenAPI 3.1 Documentation Spec.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDb, getDbPath } from './db';
import { getLiveTranscriptionCapabilities } from './contentIntelligenceService';
import { getLocalModelStatusSummary } from './localAi/localModelManager';
import { getReferenceDbStatus } from './referenceDb';
import { detectFfmpeg, runStudioPreflight } from './studioBroadcastEngine';
import { evaluateCloudSqlHealth, isCloudSqlActive } from '../src/db/cloudPersistence';
import type {
  LiveTranscriptionCapabilities,
  PluginManifestRecord,
  StructuredErrorEntry,
  SystemHealthDiagnostics,
} from '../src/shared/productionOsTypes';

let schemaReadyFor: string | null = null;
let lastLoopLagMs = 0;

// Measure lightweight event-loop lag periodically without leaking timers on tests
export function sampleEventLoopLag(): Promise<number> {
  return new Promise((resolve) => {
    const start = process.hrtime.bigint();
    setImmediate(() => {
      const lag = Number(process.hrtime.bigint() - start) / 1_000_000;
      lastLoopLagMs = Number(lag.toFixed(2));
      resolve(lastLoopLagMs);
    });
  });
}

export function ensureReliabilitySchema(): void {
  const db = getDb();
  const dbKey = String((db as unknown as { location?: string }).location || 'default');
  if (schemaReadyFor === dbKey) {
    try {
      db.prepare('SELECT 1 FROM system_error_logs LIMIT 1').get();
      return;
    } catch {
      // re-ensure
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS system_error_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL DEFAULT (datetime('now')),
      level TEXT NOT NULL DEFAULT 'error',
      module TEXT NOT NULL DEFAULT 'server',
      code TEXT NOT NULL DEFAULT 'ERR_GENERAL',
      message TEXT NOT NULL,
      meta_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS schema_migrations_ledger (
      id TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now')),
      checksum TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS churchly_plugins (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      version TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      capabilities_json TEXT NOT NULL DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'installed',
      installed_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Record core idempotent migration marker
  const checksum = crypto.createHash('sha256').update('production_os_v1_schema').digest('hex').slice(0, 16);
  db.prepare(
    `INSERT OR IGNORE INTO schema_migrations_ledger (id, description, checksum)
     VALUES (?, ?, ?)`
  ).run('2026-12-22_production_os_v1', 'Production OS stages 2-10 additive idempotent tables', checksum);

  schemaReadyFor = dbKey;
}

export function logStructuredError(entry: {
  level?: StructuredErrorEntry['level'];
  module: string;
  code: string;
  message: string;
  meta?: Record<string, unknown>;
}): void {
  try {
    ensureReliabilitySchema();
    const db = getDb();
    db.prepare(
      `INSERT INTO system_error_logs (level, module, code, message, meta_json)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      entry.level || 'error',
      String(entry.module || 'server').slice(0, 64),
      String(entry.code || 'ERR').slice(0, 64),
      String(entry.message || '').slice(0, 600),
      JSON.stringify(entry.meta || {}).slice(0, 1000)
    );
    // Keep ring buffer bounded to latest 500 entries so DB never balloons
    db.exec(
      `DELETE FROM system_error_logs WHERE id NOT IN (SELECT id FROM system_error_logs ORDER BY id DESC LIMIT 500)`
    );
  } catch {
    // never crash server on logging failure
  }
}

export function listStructuredErrors(limit = 50): StructuredErrorEntry[] {
  ensureReliabilitySchema();
  const safeLimit = Math.min(200, Math.max(1, Number(limit || 50)));
  const rows = getDb()
    .prepare('SELECT id, ts, level, module, code, message, meta_json FROM system_error_logs ORDER BY id DESC LIMIT ?')
    .all(safeLimit) as Array<{
    id: number;
    ts: string;
    level: StructuredErrorEntry['level'];
    module: string;
    code: string;
    message: string;
    meta_json: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    ts: r.ts,
    level: r.level,
    module: r.module,
    code: r.code,
    message: r.message,
    metaJson: r.meta_json,
  }));
}

export function listSchemaMigrations(): Array<{ id: string; description: string; applied_at: string; checksum: string }> {
  ensureReliabilitySchema();
  return getDb()
    .prepare('SELECT id, description, applied_at, checksum FROM schema_migrations_ledger ORDER BY applied_at DESC')
    .all() as Array<{ id: string; description: string; applied_at: string; checksum: string }>;
}

export async function getSystemHealthDiagnostics(wsBroadcastClients = 0): Promise<SystemHealthDiagnostics> {
  ensureReliabilitySchema();
  const lagMs = await sampleEventLoopLag();
  const mem = process.memoryUsage();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedPct = Math.round(((totalMem - freeMem) / Math.max(1, totalMem)) * 100);

  const db = getDb();
  let integrity = 'unknown';
  let tableCount = 0;
  let journalMode = 'unknown';
  try {
    const qc = db.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
    integrity = qc?.quick_check || 'unknown';
    tableCount = (db.prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type='table'").get() as { c: number }).c;
    const jm = db.prepare('PRAGMA journal_mode').get() as { journal_mode?: string } | undefined;
    journalMode = jm?.journal_mode || 'unknown';
  } catch {
    integrity = 'error';
  }

  let dbSizeBytes = 0;
  try {
    const dbPath = getDbPath();
    if (fs.existsSync(dbPath)) dbSizeBytes = fs.statSync(dbPath).size;
  } catch {
    // ignore
  }

  let diskFreeMb = 0;
  let diskTotalMb = 0;
  try {
    const sfs = fs.statfsSync(process.cwd());
    diskFreeMb = Math.round((Number(sfs.bavail) * Number(sfs.bsize)) / (1024 * 1024));
    diskTotalMb = Math.round((Number(sfs.blocks) * Number(sfs.bsize)) / (1024 * 1024));
  } catch {
    // ignore
  }

  const backupDir = path.resolve(process.cwd(), 'data', 'backups');
  let backupCount = 0;
  try {
    if (fs.existsSync(backupDir)) {
      backupCount = fs.readdirSync(backupDir).filter((f) => {
        const lower = f.toLowerCase();
        return (
          lower.endsWith('.db') ||
          lower.endsWith('.sqlite') ||
          lower.endsWith('.sqlite.bak') ||
          lower.endsWith('.zip') ||
          lower.endsWith('.json') ||
          lower.endsWith('.bak')
        );
      }).length;
    }
  } catch {
    // ignore
  }

  const recentErrorCount = (
    db.prepare("SELECT COUNT(*) as c FROM system_error_logs WHERE level IN ('error','critical')").get() as { c: number }
  ).c;

  const ff = detectFfmpeg();
  const status: SystemHealthDiagnostics['status'] =
    integrity !== 'ok' ? 'error' : !ff.available || diskFreeMb < 200 || usedPct > 94 ? 'degraded' : 'healthy';

  return {
    status,
    timestamp: new Date().toISOString(),
    uptimeSec: Math.round(process.uptime()),
    nodeVersion: process.version,
    platform: `${process.platform}-${process.arch}`,
    cpuCount: os.cpus().length,
    loadAvg1m: Number((os.loadavg()[0] || 0).toFixed(2)),
    memory: {
      rssMb: Math.round(mem.rss / (1024 * 1024)),
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      heapTotalMb: Math.round(mem.heapTotal / (1024 * 1024)),
      systemTotalMb: Math.round(totalMem / (1024 * 1024)),
      systemFreeMb: Math.round(freeMem / (1024 * 1024)),
      usedPct,
    },
    eventLoopLagMs: lagMs,
    database: {
      integrity,
      tableCount,
      sizeBytes: dbSizeBytes,
      journalMode,
    },
    disk: {
      freeMb: diskFreeMb,
      totalMb: diskTotalMb,
    },
    ffmpeg: {
      available: ff.available,
      version: ff.version,
    },
    wsClients: {
      broadcastClients: wsBroadcastClients,
    },
    gpuTelemetry: {
      available: false,
      note: 'Hardware GPU telemetry (NVENC/VAAPI) is unavailable in headless container environments.',
    },
    backupCount,
    recentErrorCount,
  };
}

// --- Plugin Registry (Safe Manifest Validation, Zero Arbitrary Code Execution) ---

const ALLOWED_PLUGIN_CAPS = new Set([
  'presentation:read',
  'graphics:preset',
  'hymns:search',
  'bible:read',
  'studio:overlay',
  'webhooks:notify',
  'analytics:read',
]);

export function listPlugins(): PluginManifestRecord[] {
  ensureReliabilitySchema();
  const rows = getDb()
    .prepare('SELECT * FROM churchly_plugins ORDER BY installed_at DESC')
    .all() as Array<{
    id: string;
    name: string;
    version: string;
    author: string;
    description: string;
    capabilities_json: string;
    enabled: number;
    status: PluginManifestRecord['status'];
    installed_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    version: r.version,
    author: r.author,
    description: r.description,
    capabilities: JSON.parse(r.capabilities_json || '[]'),
    enabled: Boolean(r.enabled),
    status: r.status,
    installedAt: r.installed_at,
    updatedAt: r.updated_at,
  }));
}

export function registerPluginManifest(manifest: {
  id: string;
  name: string;
  version: string;
  author?: string;
  description?: string;
  capabilities?: string[];
}): PluginManifestRecord {
  ensureReliabilitySchema();
  const id = String(manifest.id || '').trim();
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/i.test(id)) {
    throw new Error('Plugin ID must be 3–64 chars (letters, numbers, dot, dash, underscore).');
  }
  const name = String(manifest.name || '').trim().slice(0, 100);
  const version = String(manifest.version || '').trim().slice(0, 24);
  if (!name || !/^\d+\.\d+\.\d+/.test(version)) {
    throw new Error('Plugin requires a valid name and semver version (e.g. 1.0.0).');
  }

  const rawCaps = Array.isArray(manifest.capabilities) ? manifest.capabilities : [];
  const invalidCaps = rawCaps.filter((c) => !ALLOWED_PLUGIN_CAPS.has(String(c)));
  if (invalidCaps.length > 0) {
    throw new Error(`Unsupported or unsafe plugin capabilities: ${invalidCaps.join(', ')}`);
  }

  getDb()
    .prepare(
      `INSERT INTO churchly_plugins (id, name, version, author, description, capabilities_json, enabled, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'installed', datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         version = excluded.version,
         author = excluded.author,
         description = excluded.description,
         capabilities_json = excluded.capabilities_json,
         updated_at = datetime('now')`
    )
    .run(
      id,
      name,
      version,
      String(manifest.author || '').trim().slice(0, 80),
      String(manifest.description || '').trim().slice(0, 400),
      JSON.stringify(rawCaps)
    );
  return listPlugins().find((p) => p.id === id)!;
}

export function setPluginEnabled(id: string, enabled: boolean): PluginManifestRecord {
  ensureReliabilitySchema();
  const existing = listPlugins().find((p) => p.id === id);
  if (!existing) throw new Error('Plugin not found');
  getDb()
    .prepare("UPDATE churchly_plugins SET enabled = ?, status = ?, updated_at = datetime('now') WHERE id = ?")
    .run(enabled ? 1 : 0, enabled ? 'enabled' : 'disabled', id);
  return listPlugins().find((p) => p.id === id)!;
}

export function deletePlugin(id: string): boolean {
  ensureReliabilitySchema();
  const res = getDb().prepare('DELETE FROM churchly_plugins WHERE id = ?').run(id);
  return Number(res.changes || 0) > 0;
}

// --- OpenAPI 3.1 REST Integration Reference ---

export function buildChurchlyOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Churchly Production OS API',
      version: '2.0.0',
      description:
        'Official documented REST API for live church presentation, smart directing, graphics layers, multi-display zones, cameras/PTZ, streaming telemetry, smart audio DSP, Bible & hymn intelligence, isolated simulation mode, and system diagnostics.',
    },
    servers: [{ url: '/api', description: 'Local Churchly Server' }],
    paths: {
      '/health': { get: { summary: 'Basic server liveness check' } },
      '/system/health': { get: { summary: 'Full CPU/RAM/Event-Loop/DB/FFmpeg/Disk diagnostics' } },
      '/system/errors': { get: { summary: 'Structured server error log ring buffer' } },
      '/system/migrations': { get: { summary: 'Applied idempotent database migration ledger' } },
      '/plugins': {
        get: { summary: 'List registered Churchly plugins' },
        post: { summary: 'Register validated plugin manifest (sandboxed capabilities)' },
      },
      '/production/directing': {
        get: { summary: 'Get smart directing state and production scenarios' },
        patch: { summary: 'Update directing mode (manual/semi_auto/auto) and guardrails' },
      },
      '/production/directing/suggest': { post: { summary: 'Generate context-aware scene/camera/transition suggestion' } },
      '/production/graphics/compositions': {
        get: { summary: 'List layered graphics compositions & LED wall presets' },
        post: { summary: 'Create or update a preview-first graphics composition' },
      },
      '/production/displays/layouts': {
        get: { summary: 'List multi-display zone layouts and endpoint heartbeats' },
        post: { summary: 'Save a multi-display zone layout preset' },
      },
      '/production/cameras': { get: { summary: 'List camera profiles, PTZ configuration, color & delay settings' } },
      '/production/cameras/{id}': { patch: { summary: 'Update camera PTZ/color/delay profile' } },
      '/production/cameras/{id}/ptz/recall': { post: { summary: 'Recall PTZ preset with honest hardware detection' } },
      '/production/audio/smart-dsp': {
        get: { summary: 'Get Smart Audio DSP & Bus Routing configuration' },
        put: { summary: 'Update Smart Audio DSP & Bus Routing settings' },
      },
      '/studio/preflight': { get: { summary: 'Run RTMP/FFmpeg broadcast preflight checks' } },
      '/studio/sessions/{id}/report': { get: { summary: 'Generate post-stream analytics & stability report' } },
      '/content-ai/hymn-structure': { post: { summary: 'Detect Verse/Chorus/Bridge structure from hymn lyrics' } },
      '/content-ai/verse-hymns': { post: { summary: 'Find thematically linked hymns for a verse or topic' } },
      '/content-ai/scripture-slides': { post: { summary: 'Generate exact-text Scripture slide draft preserving attribution' } },
      '/content-ai/correct-reference': { post: { summary: 'Suggest typo correction for a Bible reference' } },
      '/simulation/state': { get: { summary: 'Get isolated Simulation Mode sandbox state' } },
      '/simulation/toggle': { post: { summary: 'Toggle isolated Simulation Mode (zero live output impact)' } },
      '/simulation/drill': { post: { summary: 'Run isolated scene/transition/audio/display/stream recovery drill' } },
      '/simulation/readiness': { post: { summary: 'Generate comprehensive pre-service readiness report' } },
      '/ai/orchestrate': { post: { summary: 'Run AI assistant planning/execution (offline-first with RBAC)' } },
      '/agent/v2/capabilities': { get: { summary: 'Inspect registered AI tool capabilities' } },
    },
  };
}

export type PreflightStatus =
  | 'READY'
  | 'READY_WITH_LIMITATIONS'
  | 'NOT_AVAILABLE'
  | 'NOT_VERIFIED'
  | 'DEGRADED'
  | 'ERROR';

export interface PreflightSubsystemReport {
  id: string;
  nameAr: string;
  nameEn: string;
  status: PreflightStatus;
  installed: boolean;
  configured: boolean;
  reachable: boolean;
  operational: boolean;
  tested: boolean;
  evidenceSource: 'direct' | 'inferred' | 'unavailable';
  guidanceAr: string;
  guidanceEn: string;
}

export interface BackupVerificationSummary {
  totalFiles: number;
  verifiedCount: number;
  unverifiedCount: number;
  corruptCount: number;
  verifiedReferenceBackupPresent: boolean;
  noteAr: string;
  noteEn: string;
}

export interface SystemPreflightReport {
  timestamp: string;
  overallStatus: PreflightStatus;
  subsystems: PreflightSubsystemReport[];
  summaryAr: string;
  summaryEn: string;
  diagnostics?: SystemHealthDiagnostics;
}

export interface PreflightDependencyOverrides {
  health?: SystemHealthDiagnostics;
  referenceDb?: {
    ok: boolean;
    enabled: boolean;
    mode: string;
    checksumVerified: boolean;
    error?: string | null;
  };
  localAi?: {
    deterministicNluReady: boolean;
    localLlmReady: boolean;
    models: Array<{ status?: string }>;
  };
  audioMixer?: {
    engineInstalled: boolean;
    deviceVerified: boolean;
    deviceReachable: boolean;
    deviceError?: boolean;
  };
  mediaHealth?: {
    missingFilesCount: number;
    unavailable?: boolean;
    truncated?: boolean;
    scannedCount?: number;
  };
  backups?: BackupVerificationSummary;
  streaming?: {
    ffmpegAvailable: boolean;
    enabledDestinations: number;
    hasConfigErrors: boolean;
    networkVerified?: boolean;
  };
  cloudSql?: {
    active: boolean;
    healthy?: boolean;
    canonicalComplete?: boolean;
    configured?: boolean;
  };
  objectStorage?: {
    configured: boolean;
    reachable?: boolean;
  };
  connect?: {
    available: boolean;
    publicationsCount?: number;
    publicReachable?: boolean;
  };
  multiRoom?: {
    available: boolean;
    roomsCount?: number;
    verifiedHeartbeat?: boolean;
    recentHeartbeatCount?: number;
  };
  asr?: Pick<LiveTranscriptionCapabilities, 'honestStatusAr' | 'honestStatusEn'> & {
    available?: boolean;
    configured?: boolean;
    serverEngine?: LiveTranscriptionCapabilities['serverEngine'];
    offlineReady?: boolean;
  };
}

export function inspectBackupsReadOnly(options?: {
  backupDir?: string;
  manifestPath?: string;
}): BackupVerificationSummary & { structurallyValidCount?: number } {
  const backupDir = options?.backupDir
    ? path.resolve(options.backupDir)
    : path.resolve(process.cwd(), 'data', 'backups');
  if (!fs.existsSync(backupDir)) {
    return {
      totalFiles: 0,
      verifiedCount: 0,
      unverifiedCount: 0,
      corruptCount: 0,
      structurallyValidCount: 0,
      verifiedReferenceBackupPresent: false,
      noteAr: 'مجلد النسخ الاحتياطي غير موجود حالياً.',
      noteEn: 'No backups directory found on disk.',
    };
  }

  let expectedSourceSha: string | null = null;
  try {
    const manifestPath = options?.manifestPath
      ? path.resolve(options.manifestPath)
      : path.resolve(process.cwd(), 'data', 'reference', 'churchly_reference.manifest.json');
    if (fs.existsSync(manifestPath)) {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { source_db_sha256?: string };
      if (typeof parsed.source_db_sha256 === 'string' && /^[0-9a-f]{64}$/i.test(parsed.source_db_sha256)) {
        expectedSourceSha = parsed.source_db_sha256.toLowerCase();
      }
    }
  } catch {
    expectedSourceSha = null;
  }

  let entries: string[] = [];
  try {
    entries = fs.readdirSync(backupDir).filter((f) => {
      const lower = f.toLowerCase();
      return (
        lower.endsWith('.db') ||
        lower.endsWith('.sqlite') ||
        lower.endsWith('.sqlite.bak') ||
        lower.endsWith('.zip') ||
        lower.endsWith('.json') ||
        lower.endsWith('.bak')
      );
    });
  } catch {
    return {
      totalFiles: 0,
      verifiedCount: 0,
      unverifiedCount: 0,
      corruptCount: 0,
      structurallyValidCount: 0,
      verifiedReferenceBackupPresent: false,
      noteAr: 'تعذر قراءة مجلد النسخ الاحتياطي.',
      noteEn: 'Unable to read backups directory.',
    };
  }

  let verifiedCount = 0;
  let unverifiedCount = 0;
  let structurallyValidCount = 0;
  let corruptCount = 0;
  let verifiedReferenceBackupPresent = false;

  for (const name of entries) {
    const full = path.join(backupDir, name);
    try {
      const stat = fs.statSync(full);
      if (!stat.isFile() || stat.size === 0) {
        corruptCount += 1;
        continue;
      }
      if (name === 'churchly_full_verified_2026-12-28.sqlite' && expectedSourceSha) {
        const digest = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex').toLowerCase();
        if (digest === expectedSourceSha) {
          verifiedCount += 1;
          verifiedReferenceBackupPresent = true;
        } else {
          corruptCount += 1;
        }
      } else if (name.toLowerCase().endsWith('.json')) {
        try {
          const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object' && ('format' in parsed || 'tables' in parsed || 'data' in parsed)) {
            // Structurally valid JSON snapshot only — NEVER counted as checksum-verified without a trusted expected hash.
            structurallyValidCount += 1;
            unverifiedCount += 1;
          } else {
            corruptCount += 1;
          }
        } catch {
          corruptCount += 1;
        }
      } else {
        // Presence alone does not prove checksum validity or restorability.
        unverifiedCount += 1;
      }
    } catch {
      corruptCount += 1;
    }
  }

  if (entries.length === 0) {
    return {
      totalFiles: 0,
      verifiedCount: 0,
      unverifiedCount: 0,
      corruptCount: 0,
      structurallyValidCount: 0,
      verifiedReferenceBackupPresent: false,
      noteAr: 'لم يتم العثور على أي نسخ احتياطية على القرص.',
      noteEn: 'No backup files found on disk.',
    };
  }

  if (corruptCount > 0) {
    return {
      totalFiles: entries.length,
      verifiedCount,
      unverifiedCount,
      corruptCount,
      structurallyValidCount,
      verifiedReferenceBackupPresent,
      noteAr: `تم رصد ${corruptCount} ملف نسخ احتياطي تالف أو فشل التحقق من بصمته.`,
      noteEn: `${corruptCount} backup file(s) failed integrity or checksum validation.`,
    };
  }

  if (verifiedCount > 0) {
    return {
      totalFiles: entries.length,
      verifiedCount,
      unverifiedCount,
      corruptCount: 0,
      structurallyValidCount,
      verifiedReferenceBackupPresent,
      noteAr: `تم التحقق من سلامة وبصمة ${verifiedCount} نسخة احتياطية (${structurallyValidCount} صالحة بنيوياً فقط، ${unverifiedCount} غير محققة بالبصمة).`,
      noteEn: `${verifiedCount} backup snapshot(s) checksum-verified (${structurallyValidCount} structurally valid JSON only, ${unverifiedCount} unverified).`,
    };
  }

  return {
    totalFiles: entries.length,
    verifiedCount: 0,
    unverifiedCount,
    corruptCount: 0,
    structurallyValidCount,
    verifiedReferenceBackupPresent: false,
    noteAr:
      structurallyValidCount > 0
        ? `تم العثور على ${structurallyValidCount} نسخة JSON صالحة بنيوياً لكن بدون تحقق بصمة موثوق (${unverifiedCount} غير محققة إجمالاً).`
        : `تم العثور على ${unverifiedCount} ملف نسخ احتياطي لكنها غير محققة بالبصمة بعد.`,
    noteEn:
      structurallyValidCount > 0
        ? `${structurallyValidCount} JSON backup(s) are structurally valid only without trusted checksum verification (${unverifiedCount} total unverified).`
        : `${unverifiedCount} backup file(s) found but not checksum-verified.`,
  };
}

function safeTableCount(tableName: string): number | null {
  try {
    const db = getDb();
    const exists = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(tableName);
    if (!exists) return null;
    const row = db.prepare(`SELECT COUNT(*) AS c FROM "${tableName}"`).get() as { c: number } | undefined;
    return Number(row?.c ?? 0);
  } catch {
    return null;
  }
}

function buildPreflightSummaries(overallStatus: PreflightStatus, subsystems: PreflightSubsystemReport[]) {
  const errorNamesAr = subsystems.filter((s) => s.status === 'ERROR').map((s) => s.nameAr);
  const errorNamesEn = subsystems.filter((s) => s.status === 'ERROR').map((s) => s.nameEn);
  const degradedNamesAr = subsystems.filter((s) => s.status === 'DEGRADED').map((s) => s.nameAr);
  const degradedNamesEn = subsystems.filter((s) => s.status === 'DEGRADED').map((s) => s.nameEn);

  switch (overallStatus) {
    case 'ERROR':
      return {
        summaryAr: `تم رصد أخطاء حرجة في: ${errorNamesAr.join('، ')}. لا يُعد النظام جاهزاً بالكامل قبل معالجتها.`,
        summaryEn: `Critical errors detected in: ${errorNamesEn.join(', ')}. System is not ready until resolved.`,
      };
    case 'DEGRADED':
      return {
        summaryAr: `بعض الأنظمة تعمل بكفاءة متراجعة: ${degradedNamesAr.join('، ')}. راجع التوجيهات أدناه.`,
        summaryEn: `Degraded subsystems detected: ${degradedNamesEn.join(', ')}. Review guidance below.`,
      };
    case 'READY_WITH_LIMITATIONS':
      return {
        summaryAr: 'النظام المحلي الأساسي متاح مع وجود محددات موثقة في بعض المزايا الاختيارية.',
        summaryEn: 'Core local system is operational with documented limitations in optional features.',
      };
    case 'NOT_VERIFIED':
      return {
        summaryAr: 'النظام متاح جزئياً لكن هناك أنظمة فرعية لم يتم التحقق منها فعلياً بعد.',
        summaryEn: 'One or more subsystems have not been verified yet.',
      };
    case 'NOT_AVAILABLE':
      return {
        summaryAr: 'بعض الأنظمة الفرعية المطلوبة أو الاختيارية غير متاحة في هذه البيئة.',
        summaryEn: 'One or more subsystems are not available in this environment.',
      };
    case 'READY':
      return {
        summaryAr: 'جميع الأنظمة الفرعية التي تم فحصها نجحت في التحقق وجاهزة للعمل.',
        summaryEn: 'All checked subsystems passed verification and are ready for operation.',
      };
  }
}

export async function getSystemPreflightReport(
  options?: {
    existingHealth?: SystemHealthDiagnostics;
    deps?: PreflightDependencyOverrides;
  }
): Promise<SystemPreflightReport> {
  const deps = options?.deps;
  const health = deps?.health ?? options?.existingHealth ?? (await getSystemHealthDiagnostics());
  const dbOk = health.database.integrity === 'ok';
  const diskFreeMb = health.disk.freeMb;

  // 1. Reference Bible Database
  let refStatus: NonNullable<PreflightDependencyOverrides['referenceDb']>;
  if (deps?.referenceDb) {
    refStatus = deps.referenceDb;
  } else {
    try {
      const r = getReferenceDbStatus();
      refStatus = {
        ok: r.ok,
        enabled: r.enabled,
        mode: r.mode,
        checksumVerified: r.checksumVerified,
        error: r.error,
      };
    } catch {
      refStatus = { ok: false, enabled: true, mode: 'error', checksumVerified: false, error: 'Reference DB check failed' };
    }
  }

  let refReport: PreflightSubsystemReport;
  if (!refStatus.ok) {
    refReport = {
      id: 'reference_bible_db',
      nameAr: 'قاعدة البيانات المرجعية للكتاب المقدس والترانيم',
      nameEn: 'Reference Bible & Hymn Database',
      status: 'ERROR',
      installed: false,
      configured: refStatus.enabled,
      reachable: false,
      operational: false,
      tested: true,
      evidenceSource: 'direct',
      guidanceAr: 'قاعدة البيانات المرجعية مفقودة أو لم تجتز التحقق من البصمة. لا يتم اعتبار النظام المرجعي جاهزاً من ملف Manifest وحده.',
      guidanceEn: 'Reference database is missing or failed integrity/checksum verification. Manifest presence alone is insufficient.',
    };
  } else if (refStatus.mode === 'custom_test_db' || refStatus.mode === 'legacy_rollback') {
    refReport = {
      id: 'reference_bible_db',
      nameAr: 'قاعدة البيانات المرجعية للكتاب المقدس والترانيم',
      nameEn: 'Reference Bible & Hymn Database',
      status: 'NOT_VERIFIED',
      installed: true,
      configured: refStatus.enabled,
      reachable: true,
      operational: true,
      tested: false,
      evidenceSource: 'inferred',
      guidanceAr: 'يعمل التطبيق حالياً في وضع قاعدة اختبار أو رجوع تقليدي دون بصمة قاعدة مرجعية محققة.',
      guidanceEn: 'Running with a custom test DB or legacy rollback rather than a checksum-verified reference database.',
    };
  } else if (refStatus.checksumVerified) {
    refReport = {
      id: 'reference_bible_db',
      nameAr: 'قاعدة البيانات المرجعية للكتاب المقدس والترانيم',
      nameEn: 'Reference Bible & Hymn Database',
      status: 'READY',
      installed: true,
      configured: true,
      reachable: true,
      operational: true,
      tested: true,
      evidenceSource: 'direct',
      guidanceAr: 'تم التحقق من سلامة وبصمة قاعدة البيانات المرجعية للكتاب المقدس وفهارس FTS5.',
      guidanceEn: 'Reference Bible database integrity, checksum, and FTS5 indexes verified.',
    };
  } else {
    refReport = {
      id: 'reference_bible_db',
      nameAr: 'قاعدة البيانات المرجعية للكتاب المقدس والترانيم',
      nameEn: 'Reference Bible & Hymn Database',
      status: 'NOT_VERIFIED',
      installed: true,
      configured: true,
      reachable: true,
      operational: true,
      tested: false,
      evidenceSource: 'inferred',
      guidanceAr: 'قاعدة البيانات المرجعية متاحة لكن لم يتم التحقق من بصمتها.',
      guidanceEn: 'Reference database is accessible but checksum verification is incomplete.',
    };
  }

  // 2. Local AI
  let localAiSummary: NonNullable<PreflightDependencyOverrides['localAi']>;
  if (deps?.localAi) {
    localAiSummary = deps.localAi;
  } else {
    try {
      const s = await getLocalModelStatusSummary({ probeOllama: false });
      localAiSummary = {
        deterministicNluReady: s.deterministicNluReady,
        localLlmReady: s.localLlmReady,
        models: s.models,
      };
    } catch {
      localAiSummary = { deterministicNluReady: false, localLlmReady: false, models: [] };
    }
  }
  const hasLocalModelLoadFailure = localAiSummary.models.some((m) =>
    /error|failed|corrupt/i.test(String(m.status || ''))
  );
  const localAiReport: PreflightSubsystemReport = hasLocalModelLoadFailure
    ? {
        id: 'local_ai',
        nameAr: 'محرك الذكاء المحلي أوفلاين',
        nameEn: 'Local AI & Offline NLU Engine',
        status: 'DEGRADED',
        installed: true,
        configured: localAiSummary.deterministicNluReady,
        reachable: localAiSummary.deterministicNluReady,
        operational: localAiSummary.deterministicNluReady,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr: 'فشل تحميل نموذج ذكاء محلي مسجل؛ يظل البحث الحتمي أوفلاين متاحاً فقط.',
        guidanceEn: 'A registered local AI model failed to load; only deterministic offline NLU remains available.',
      }
    : localAiSummary.localLlmReady
    ? {
        id: 'local_ai',
        nameAr: 'محرك الذكاء المحلي أوفلاين',
        nameEn: 'Local AI & Offline NLU Engine',
        status: 'READY',
        installed: true,
        configured: true,
        reachable: true,
        operational: true,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr: 'الفهم المحلي الحتمي ونموذج ذكاء محلي محقق جاهزان للعمل دون إنترنت.',
        guidanceEn: 'Deterministic offline NLU and a verified local generative model are ready.',
      }
    : localAiSummary.deterministicNluReady
    ? {
        id: 'local_ai',
        nameAr: 'محرك الذكاء المحلي أوفلاين',
        nameEn: 'Local AI & Offline NLU Engine',
        status: 'READY_WITH_LIMITATIONS',
        installed: true,
        configured: true,
        reachable: true,
        operational: true,
        tested: false,
        evidenceSource: 'direct',
        guidanceAr: 'الفهم المحلي الحتمي يعمل أوفلاين، لكن لا يوجد نموذج ذكاء توليدي محلي محقق حالياً.',
        guidanceEn: 'Deterministic offline NLU is ready, but no verified local generative LLM is installed.',
      }
    : {
        id: 'local_ai',
        nameAr: 'محرك الذكاء المحلي أوفلاين',
        nameEn: 'Local AI & Offline NLU Engine',
        status: 'ERROR',
        installed: false,
        configured: false,
        reachable: false,
        operational: false,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr: 'تعذر فحص أو تهيئة محرك الذكاء المحلي.',
        guidanceEn: 'Local AI subsystem could not be initialized or inspected.',
      };

  // 3. Audio Mixer — never claim hardware device readiness without direct evidence
  const audio = deps?.audioMixer ?? { engineInstalled: true, deviceVerified: false, deviceReachable: false, deviceError: false };
  const audioReport: PreflightSubsystemReport = audio.deviceError
    ? {
        id: 'audio_mixer',
        nameAr: 'مكسر الصوت الرقمي والأجهزة الصوتية',
        nameEn: 'Digital Audio Mixer & Audio Devices',
        status: 'ERROR',
        installed: audio.engineInstalled,
        configured: audio.engineInstalled,
        reachable: false,
        operational: false,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr: 'تعذر الوصول إلى مسار الجهاز الصوتي أو تم رصد خطأ في التهيئة.',
        guidanceEn: 'Audio device path error detected during verification.',
      }
    : audio.deviceVerified && audio.deviceReachable
    ? {
        id: 'audio_mixer',
        nameAr: 'مكسر الصوت الرقمي والأجهزة الصوتية',
        nameEn: 'Digital Audio Mixer & Audio Devices',
        status: 'READY',
        installed: true,
        configured: true,
        reachable: true,
        operational: true,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr: 'محرك المكسر البرمجي ومسار الصوت تم التحقق منهما.',
        guidanceEn: 'Software mixer engine and audio device path verified.',
      }
    : {
        id: 'audio_mixer',
        nameAr: 'مكسر الصوت الرقمي والأجهزة الصوتية',
        nameEn: 'Digital Audio Mixer & Audio Devices',
        status: 'NOT_VERIFIED',
        installed: audio.engineInstalled,
        configured: audio.engineInstalled,
        reachable: false,
        operational: audio.engineInstalled,
        tested: false,
        evidenceSource: 'inferred',
        guidanceAr: 'محرك المكسر البرمجي متاح داخل المتصفح، لكن جاهزية أجهزة الصوت الفعلية غير محققة من الخادم.',
        guidanceEn: 'Software mixer engine is available in the browser, but hardware audio devices are not verified by the server.',
      };

  // 4. Media Storage (disk + missing media files, capped at 500 with explicit truncation reporting)
  let missingMediaCount = 0;
  let mediaHealthUnavailable = false;
  let mediaScanTruncated = false;
  let mediaScannedCount = 0;
  if (deps?.mediaHealth) {
    missingMediaCount = deps.mediaHealth.missingFilesCount;
    mediaHealthUnavailable = Boolean(deps.mediaHealth.unavailable);
    mediaScanTruncated = Boolean(deps.mediaHealth.truncated);
    mediaScannedCount = deps.mediaHealth.scannedCount ?? 0;
  } else {
    try {
      const db = getDb();
      const hasMediaTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'media_items'").get();
      if (hasMediaTable) {
        const rows = db
          .prepare("SELECT storage_path FROM media_items WHERE storage_status = 'local' AND storage_path IS NOT NULL LIMIT 501")
          .all() as Array<{ storage_path: string }>;
        if (rows.length > 500) {
          mediaScanTruncated = true;
        }
        const scanRows = rows.slice(0, 500);
        mediaScannedCount = scanRows.length;
        for (const row of scanRows) {
          const full = path.isAbsolute(row.storage_path)
            ? row.storage_path
            : path.resolve(process.cwd(), row.storage_path);
          if (!fs.existsSync(full)) missingMediaCount += 1;
        }
      }
    } catch {
      mediaHealthUnavailable = true;
    }
  }
  const mediaReport: PreflightSubsystemReport =
    diskFreeMb < 100
      ? {
          id: 'media_storage',
          nameAr: 'تخزين مركز الوسائط والملفات',
          nameEn: 'Media Center Storage & Files',
          status: 'ERROR',
          installed: true,
          configured: true,
          reachable: true,
          operational: false,
          tested: true,
          evidenceSource: 'direct',
          guidanceAr: 'المساحة الحرة على القرص حرجة (< 100 ميجابايت).',
          guidanceEn: 'Disk free space is critically low (< 100 MB).',
        }
      : mediaHealthUnavailable
      ? {
          id: 'media_storage',
          nameAr: 'تخزين مركز الوسائط والملفات',
          nameEn: 'Media Center Storage & Files',
          status: 'NOT_VERIFIED',
          installed: true,
          configured: true,
          reachable: true,
          operational: diskFreeMb >= 250,
          tested: false,
          evidenceSource: 'inferred',
          guidanceAr: 'تم فحص مساحة القرص لكن تعذر التحقق من سلامة جميع ملفات الوسائط المحلية.',
          guidanceEn: 'Disk space was checked, but local media file integrity could not be verified.',
        }
      : diskFreeMb < 250 || missingMediaCount > 0
      ? {
          id: 'media_storage',
          nameAr: 'تخزين مركز الوسائط والملفات',
          nameEn: 'Media Center Storage & Files',
          status: 'DEGRADED',
          installed: true,
          configured: true,
          reachable: true,
          operational: diskFreeMb >= 100,
          tested: !mediaScanTruncated,
          evidenceSource: 'direct',
          guidanceAr:
            missingMediaCount > 0
              ? `تم رصد ${missingMediaCount} ملف وسائط محلي مفقود على القرص${mediaScanTruncated ? ` (فحص جزئي لأول ${mediaScannedCount || 500} ملف فقط)` : ''}.`
              : 'المساحة الحرة على القرص منخفضة (< 250 ميجابايت).',
          guidanceEn:
            missingMediaCount > 0
              ? `${missingMediaCount} referenced local media file(s) are missing on disk${mediaScanTruncated ? ` (partial scan: first ${mediaScannedCount || 500} files only)` : ''}.`
              : 'Disk free space is low (< 250 MB).',
        }
      : mediaScanTruncated
      ? {
          id: 'media_storage',
          nameAr: 'تخزين مركز الوسائط والملفات',
          nameEn: 'Media Center Storage & Files',
          status: 'READY_WITH_LIMITATIONS',
          installed: true,
          configured: true,
          reachable: true,
          operational: true,
          tested: false,
          evidenceSource: 'direct',
          guidanceAr: `مساحة القرص كافية ولم تُرصد ملفات مفقودة ضمن فحص جزئي مقتطع لأول ${mediaScannedCount || 500} ملف وسائط فقط.`,
          guidanceEn: `Sufficient disk space; no missing files in partial truncated scan (first ${mediaScannedCount || 500} local media files checked only).`,
        }
      : {
          id: 'media_storage',
          nameAr: 'تخزين مركز الوسائط والملفات',
          nameEn: 'Media Center Storage & Files',
          status: 'READY',
          installed: true,
          configured: true,
          reachable: true,
          operational: true,
          tested: true,
          evidenceSource: 'direct',
          guidanceAr: 'مساحة القرص كافية وجميع ملفات الوسائط المحلية المفحوصة موجودة.',
          guidanceEn: 'Sufficient disk space and no missing local media files detected.',
        };

  // 5. Backups & Snapshots (checksum-verified only)
  const backupInfo = deps?.backups ?? inspectBackupsReadOnly();
  const backupReport: PreflightSubsystemReport =
    backupInfo.corruptCount > 0
      ? {
          id: 'backups_snapshots',
          nameAr: 'النسخ الاحتياطي واللقطات الآمنة',
          nameEn: 'Backups & Recovery Snapshots',
          status: 'ERROR',
          installed: true,
          configured: true,
          reachable: true,
          operational: false,
          tested: true,
          evidenceSource: 'direct',
          guidanceAr: backupInfo.noteAr,
          guidanceEn: backupInfo.noteEn,
        }
      : backupInfo.verifiedCount > 0
      ? {
          id: 'backups_snapshots',
          nameAr: 'النسخ الاحتياطي واللقطات الآمنة',
          nameEn: 'Backups & Recovery Snapshots',
          status: 'READY',
          installed: true,
          configured: true,
          reachable: true,
          operational: true,
          tested: true,
          evidenceSource: 'direct',
          guidanceAr: backupInfo.noteAr,
          guidanceEn: backupInfo.noteEn,
        }
      : backupInfo.unverifiedCount > 0
      ? {
          id: 'backups_snapshots',
          nameAr: 'النسخ الاحتياطي واللقطات الآمنة',
          nameEn: 'Backups & Recovery Snapshots',
          status: 'NOT_VERIFIED',
          installed: true,
          configured: true,
          reachable: true,
          operational: false,
          tested: false,
          evidenceSource: 'direct',
          guidanceAr: backupInfo.noteAr,
          guidanceEn: backupInfo.noteEn,
        }
      : {
          id: 'backups_snapshots',
          nameAr: 'النسخ الاحتياطي واللقطات الآمنة',
          nameEn: 'Backups & Recovery Snapshots',
          status: 'NOT_AVAILABLE',
          installed: true,
          configured: false,
          reachable: false,
          operational: false,
          tested: true,
          evidenceSource: 'direct',
          guidanceAr: backupInfo.noteAr,
          guidanceEn: backupInfo.noteEn,
        };

  // 6. Streaming engine (uses real runStudioPreflight)
  let streamInfo: NonNullable<PreflightDependencyOverrides['streaming']>;
  if (deps?.streaming) {
    streamInfo = deps.streaming;
  } else {
    try {
      const sp = runStudioPreflight();
      streamInfo = {
        ffmpegAvailable: sp.ffmpegAvailable,
        enabledDestinations: sp.enabledDestinations,
        hasConfigErrors: sp.issues.some((i) => i.severity === 'error' && i.code !== 'NO_DESTINATIONS' && i.code !== 'FFMPEG_MISSING'),
        networkVerified: false,
      };
    } catch {
      streamInfo = { ffmpegAvailable: health.ffmpeg.available, enabledDestinations: 0, hasConfigErrors: false, networkVerified: false };
    }
  }
  const streamingReport: PreflightSubsystemReport = !streamInfo.ffmpegAvailable
    ? {
        id: 'streaming_engine',
        nameAr: 'محرك البث والتسجيل (FFmpeg)',
        nameEn: 'Streaming & Recording Engine (FFmpeg)',
        status: 'NOT_AVAILABLE',
        installed: false,
        configured: streamInfo.enabledDestinations > 0,
        reachable: false,
        operational: false,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr: 'أداة FFmpeg غير مثبتة في هذه البيئة؛ البث عبر RTMP غير متاح.',
        guidanceEn: 'FFmpeg is not installed in this environment; RTMP streaming is unavailable.',
      }
    : streamInfo.hasConfigErrors
    ? {
        id: 'streaming_engine',
        nameAr: 'محرك البث والتسجيل (FFmpeg)',
        nameEn: 'Streaming & Recording Engine (FFmpeg)',
        status: 'DEGRADED',
        installed: true,
        configured: false,
        reachable: false,
        operational: false,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr: 'توجد أخطاء في إعدادات منصات البث المفعلة (مفتاح البث أو الرابط).',
        guidanceEn: 'Enabled streaming destinations have configuration errors (missing key or invalid URL).',
      }
    : streamInfo.enabledDestinations === 0
    ? {
        id: 'streaming_engine',
        nameAr: 'محرك البث والتسجيل (FFmpeg)',
        nameEn: 'Streaming & Recording Engine (FFmpeg)',
        status: 'READY_WITH_LIMITATIONS',
        installed: true,
        configured: false,
        reachable: false,
        operational: false,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr: 'محرك FFmpeg متاح لكن لا توجد وجهة بث مفعلة. لم يتم تشغيل أي جلسة بث.',
        guidanceEn: 'FFmpeg is installed, but no streaming destination is configured. No live stream is active.',
      }
    : streamInfo.networkVerified
    ? {
        id: 'streaming_engine',
        nameAr: 'محرك البث والتسجيل (FFmpeg)',
        nameEn: 'Streaming & Recording Engine (FFmpeg)',
        status: 'READY',
        installed: true,
        configured: true,
        reachable: true,
        operational: true,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr: 'محرك FFmpeg وإعدادات البث والاتصال بالوجهة تم التحقق منها.',
        guidanceEn: 'FFmpeg, destination configuration, and network reachability verified.',
      }
    : {
        id: 'streaming_engine',
        nameAr: 'محرك البث والتسجيل (FFmpeg)',
        nameEn: 'Streaming & Recording Engine (FFmpeg)',
        status: 'NOT_VERIFIED',
        installed: true,
        configured: true,
        reachable: false,
        operational: false,
        tested: false,
        evidenceSource: 'inferred',
        guidanceAr: 'محرك FFmpeg والوجهة مهيآن، لكن لم يتم التحقق من الوصول الشبكي الفعلي لوجهة البث.',
        guidanceEn: 'FFmpeg and destination are configured, but live RTMP network reachability has not been verified.',
      };

  // 7. Cloud SQL (optional external DB) + capture objectStorage telemetry if available
  let cloudSqlInfo: NonNullable<PreflightDependencyOverrides['cloudSql']>;
  let probedObjectStorage: { configured: boolean; reachable?: boolean } | null = null;
  if (deps?.cloudSql) {
    cloudSqlInfo = deps.cloudSql;
  } else {
    const active = isCloudSqlActive();
    if (!active) {
      cloudSqlInfo = { active: false, configured: false };
    } else {
      try {
        const ch = await evaluateCloudSqlHealth();
        cloudSqlInfo = {
          active: true,
          configured: true,
          canonicalComplete: Boolean(ch.canonicalComplete),
          healthy: Boolean(ch.connected && ch.canonicalComplete && !ch.error),
        };
        if (ch.objectStorage) {
          const objConfigured = Boolean(process.env.GCS_BUCKET || process.env.OBJECT_STORAGE_BUCKET || ch.objectStorage.gcsBucketReachable);
          probedObjectStorage = {
            configured: objConfigured,
            reachable: Boolean(ch.objectStorage.gcsBucketReachable),
          };
        }
      } catch {
        cloudSqlInfo = { active: true, configured: true, canonicalComplete: false, healthy: false };
      }
    }
  }
  const cloudSqlHealthy = Boolean(cloudSqlInfo.healthy && cloudSqlInfo.canonicalComplete !== false);
  const cloudSqlReport: PreflightSubsystemReport = !cloudSqlInfo.active
    ? {
        id: 'cloud_sql',
        nameAr: 'قاعدة البيانات السحابية (Cloud SQL اختيارية)',
        nameEn: 'Cloud SQL (Optional)',
        status: 'NOT_AVAILABLE',
        installed: false,
        configured: Boolean(cloudSqlInfo.configured),
        reachable: false,
        operational: false,
        tested: false,
        evidenceSource: 'direct',
        guidanceAr: 'غير مفعلة حالياً؛ يعتمد النظام على SQLite المحلي دون تأثير على التشغيل أوفلاين.',
        guidanceEn: 'Not active; offline local SQLite remains the primary database.',
      }
    : cloudSqlHealthy
    ? {
        id: 'cloud_sql',
        nameAr: 'قاعدة البيانات السحابية (Cloud SQL اختيارية)',
        nameEn: 'Cloud SQL (Optional)',
        status: 'READY',
        installed: true,
        configured: true,
        reachable: true,
        operational: true,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr: 'اتصال Cloud SQL نشط واجتاز فحص الجاهزية والمخطط الأساسي.',
        guidanceEn: 'Cloud SQL connection is active, healthy, and canonically complete.',
      }
    : {
        id: 'cloud_sql',
        nameAr: 'قاعدة البيانات السحابية (Cloud SQL اختيارية)',
        nameEn: 'Cloud SQL (Optional)',
        status: 'DEGRADED',
        installed: true,
        configured: true,
        reachable: Boolean(cloudSqlInfo.healthy && cloudSqlInfo.canonicalComplete === false),
        operational: false,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr:
          cloudSqlInfo.canonicalComplete === false
            ? 'اتصال Cloud SQL متاح لكن المخطط الأساسي غير مكتمل.'
            : 'اتصال Cloud SQL مهيأ لكن تعذر التحقق من جاهزيته.',
        guidanceEn:
          cloudSqlInfo.canonicalComplete === false
            ? 'Cloud SQL is connected, but the canonical database schema is incomplete.'
            : 'Cloud SQL is configured but failed its health probe.',
      };

  // 8. Object Storage (reuses cloud health probe telemetry when available)
  const objConfiguredEnv = Boolean(process.env.GCS_BUCKET || process.env.OBJECT_STORAGE_BUCKET);
  const objStorage = deps?.objectStorage ?? probedObjectStorage ?? { configured: objConfiguredEnv };
  const objReachabilityVerified = typeof objStorage.reachable === 'boolean';
  const objectStorageReport: PreflightSubsystemReport = !objStorage.configured
    ? {
        id: 'object_storage',
        nameAr: 'التخزين السحابي للملفات (اختياري)',
        nameEn: 'Object Storage (Optional)',
        status: 'NOT_AVAILABLE',
        installed: false,
        configured: false,
        reachable: false,
        operational: false,
        tested: false,
        evidenceSource: 'direct',
        guidanceAr: 'لم يتم إعداد تخزين سحابي خارجي؛ تُحفظ الوسائط محلياً.',
        guidanceEn: 'No external object storage configured; media is stored locally.',
      }
    : objStorage.reachable === true
    ? {
        id: 'object_storage',
        nameAr: 'التخزين السحابي للملفات (اختياري)',
        nameEn: 'Object Storage (Optional)',
        status: 'READY',
        installed: true,
        configured: true,
        reachable: true,
        operational: true,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr: 'التخزين السحابي مهيأ ويمكن الوصول إليه.',
        guidanceEn: 'Object storage is configured and reachable.',
      }
    : {
        id: 'object_storage',
        nameAr: 'التخزين السحابي للملفات (اختياري)',
        nameEn: 'Object Storage (Optional)',
        status: 'NOT_VERIFIED',
        installed: true,
        configured: true,
        reachable: false,
        operational: false,
        tested: false,
        evidenceSource: objReachabilityVerified ? 'direct' : 'unavailable',
        guidanceAr: 'التخزين السحابي مهيأ لكن لم يتم التحقق من الاتصال به في هذه البيئة.',
        guidanceEn: 'Object storage is configured, but reachability could not be verified in this environment.',
      };

  // 9. Churchly Connect
  const connectInfo = deps?.connect ?? (() => {
    const count = safeTableCount('connect_publications');
    return count === null ? { available: false } : { available: true, publicationsCount: count, publicReachable: false };
  })();
  const connectReport: PreflightSubsystemReport = !connectInfo.available
    ? {
        id: 'churchly_connect',
        nameAr: 'بوابة Churchly Connect',
        nameEn: 'Churchly Connect',
        status: 'NOT_AVAILABLE',
        installed: false,
        configured: false,
        reachable: false,
        operational: false,
        tested: false,
        evidenceSource: 'direct',
        guidanceAr: 'مخطط بيانات Churchly Connect غير متاح حالياً.',
        guidanceEn: 'Churchly Connect schema is not available in the active database.',
      }
    : {
        id: 'churchly_connect',
        nameAr: 'بوابة Churchly Connect',
        nameEn: 'Churchly Connect',
        status: connectInfo.publicReachable ? 'READY' : 'READY_WITH_LIMITATIONS',
        installed: true,
        configured: true,
        reachable: Boolean(connectInfo.publicReachable),
        operational: true,
        tested: false,
        evidenceSource: 'direct',
        guidanceAr: `بيانات Connect متاحة محلياً (${connectInfo.publicationsCount ?? 0} منشور). وصول الشبكة العامة غير محقق.`,
        guidanceEn: `Connect data is locally available (${connectInfo.publicationsCount ?? 0} publication(s)). Public reachability is not verified.`,
      };

  // 10. Multi-Room sync (inspects real room heartbeat timestamps when available)
  const multiRoomInfo = deps?.multiRoom ?? (() => {
    const count = safeTableCount('church_rooms');
    if (count === null) return { available: false };
    let recentHeartbeatCount = 0;
    try {
      const rows = getDb()
        .prepare("SELECT last_seen_at FROM church_rooms WHERE last_seen_at IS NOT NULL")
        .all() as Array<{ last_seen_at: string }>;
      const nowMs = Date.now();
      for (const r of rows) {
        const ts = Date.parse(String(r.last_seen_at).replace(' ', 'T') + (String(r.last_seen_at).includes('Z') ? '' : 'Z'));
        if (Number.isFinite(ts) && nowMs - ts <= 120_000) {
          recentHeartbeatCount += 1;
        }
      }
    } catch {
      recentHeartbeatCount = 0;
    }
    return {
      available: true,
      roomsCount: count,
      recentHeartbeatCount,
      verifiedHeartbeat: recentHeartbeatCount > 0,
    };
  })();
  const multiRoomReport: PreflightSubsystemReport = !multiRoomInfo.available
    ? {
        id: 'multi_room_sync',
        nameAr: 'مزامنة الغرف والقاعات المتعددة',
        nameEn: 'Multi-Room Synchronization',
        status: 'NOT_AVAILABLE',
        installed: false,
        configured: false,
        reachable: false,
        operational: false,
        tested: false,
        evidenceSource: 'direct',
        guidanceAr: 'جدول الغرف غير متاح في قاعدة البيانات النشطة.',
        guidanceEn: 'Church rooms table is not available in the active database.',
      }
    : multiRoomInfo.verifiedHeartbeat
    ? {
        id: 'multi_room_sync',
        nameAr: 'مزامنة الغرف والقاعات المتعددة',
        nameEn: 'Multi-Room Synchronization',
        status: 'READY',
        installed: true,
        configured: true,
        reachable: true,
        operational: true,
        tested: true,
        evidenceSource: 'direct',
        guidanceAr: `مزامنة الغرف نشطة ومحققة بنبض حديث (${multiRoomInfo.recentHeartbeatCount ?? 1} من ${multiRoomInfo.roomsCount ?? 0} غرفة).`,
        guidanceEn: `Multi-room sync is active with recent heartbeat evidence (${multiRoomInfo.recentHeartbeatCount ?? 1}/${multiRoomInfo.roomsCount ?? 0} room(s)).`,
      }
    : {
        id: 'multi_room_sync',
        nameAr: 'مزامنة الغرف والقاعات المتعددة',
        nameEn: 'Multi-Room Synchronization',
        status: 'NOT_VERIFIED',
        installed: true,
        configured: true,
        reachable: false,
        operational: true,
        tested: false,
        evidenceSource: 'unavailable',
        guidanceAr: `سجل الغرف متاح (${multiRoomInfo.roomsCount ?? 0} غرفة) بعزل خادمي مفعّل، لكن لا يوجد نبض حديث من شاشات الغرف.`,
        guidanceEn: `Room registry is available (${multiRoomInfo.roomsCount ?? 0} room(s)) with server-side isolation, but no recent display heartbeats were observed.`,
      };

  // 11. ASR & Transcription (honestly reports NOT_AVAILABLE when no server provider is configured)
  const asrInfo = deps?.asr ?? (() => {
    try {
      const cap = getLiveTranscriptionCapabilities();
      const configured = cap.serverEngine !== 'none' && Boolean(cap.geminiKeyConfigured);
      return {
        available: configured,
        configured,
        serverEngine: cap.serverEngine,
        offlineReady: false,
        honestStatusAr: cap.honestStatusAr,
        honestStatusEn: cap.honestStatusEn,
      };
    } catch {
      return {
        available: false,
        configured: false,
        serverEngine: 'none' as const,
        offlineReady: false,
        honestStatusAr: 'تعذر قراءة قدرات التفريغ الصوتي.',
        honestStatusEn: 'Unable to inspect transcription capabilities.',
      };
    }
  })();
  const asrConfigured = asrInfo.configured ?? Boolean(asrInfo.serverEngine && asrInfo.serverEngine !== 'none');
  const asrReport: PreflightSubsystemReport = !asrInfo.available || !asrConfigured
    ? {
        id: 'asr_transcription',
        nameAr: 'التفريغ الصوتي والترجمة الفورية',
        nameEn: 'ASR & Live Transcription',
        status: 'NOT_AVAILABLE',
        installed: false,
        configured: false,
        reachable: false,
        operational: false,
        tested: false,
        evidenceSource: 'direct',
        guidanceAr: asrInfo.honestStatusAr,
        guidanceEn: asrInfo.honestStatusEn,
      }
    : {
        id: 'asr_transcription',
        nameAr: 'التفريغ الصوتي والترجمة الفورية',
        nameEn: 'ASR & Live Transcription',
        status: asrInfo.offlineReady ? 'READY' : 'READY_WITH_LIMITATIONS',
        installed: true,
        configured: true,
        reachable: false,
        operational: Boolean(asrInfo.offlineReady),
        tested: false,
        evidenceSource: 'direct',
        guidanceAr: asrInfo.honestStatusAr,
        guidanceEn: asrInfo.honestStatusEn,
      };

  const subsystems: PreflightSubsystemReport[] = [
    {
      id: 'sqlite_db',
      nameAr: 'قاعدة بيانات SQLite المحلية',
      nameEn: 'Local SQLite Database',
      status: dbOk ? 'READY' : 'ERROR',
      installed: true,
      configured: true,
      reachable: dbOk,
      operational: dbOk,
      tested: true,
      evidenceSource: 'direct',
      guidanceAr: dbOk ? 'قاعدة البيانات اجتازت فحص السلامة السريع.' : 'فحص سلامة قاعدة البيانات المحلية أظهر خطأ.',
      guidanceEn: dbOk ? 'SQLite database quick integrity check passed.' : 'Local SQLite integrity check failed.',
    },
    refReport,
    localAiReport,
    audioReport,
    mediaReport,
    backupReport,
    streamingReport,
    cloudSqlReport,
    objectStorageReport,
    connectReport,
    multiRoomReport,
    asrReport,
  ];

  // Overall status: required local failures escalate to ERROR/DEGRADED; optional cloud NOT_AVAILABLE alone does not break offline Churchly.
  const optionalIds = new Set(['cloud_sql', 'object_storage', 'streaming_engine', 'backups_snapshots', 'asr_transcription']);
  const hasError = subsystems.some((s) => s.status === 'ERROR');
  const hasDegraded = subsystems.some((s) => s.status === 'DEGRADED');
  const hasRequiredUnavailable = subsystems.some((s) => s.status === 'NOT_AVAILABLE' && !optionalIds.has(s.id));
  const hasNotVerified = subsystems.some((s) => s.status === 'NOT_VERIFIED');
  const hasLimitations = subsystems.some((s) => s.status === 'READY_WITH_LIMITATIONS' || (s.status === 'NOT_AVAILABLE' && optionalIds.has(s.id)));

  const overallStatus: PreflightStatus = hasError
    ? 'ERROR'
    : hasDegraded
    ? 'DEGRADED'
    : hasRequiredUnavailable
    ? 'NOT_AVAILABLE'
    : hasNotVerified
    ? 'NOT_VERIFIED'
    : hasLimitations
    ? 'READY_WITH_LIMITATIONS'
    : 'READY';

  const { summaryAr, summaryEn } = buildPreflightSummaries(overallStatus, subsystems);

  return {
    timestamp: new Date().toISOString(),
    overallStatus,
    subsystems,
    summaryAr,
    summaryEn,
    diagnostics: health,
  };
}

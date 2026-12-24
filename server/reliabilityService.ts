// © 2026 Jonathan. All Rights Reserved.
// Stage 10: System Diagnostics, Structured Error Logging, Backup Verification,
// Plugin Registry, Safe Migration Ledger, and OpenAPI 3.1 Documentation Spec.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDb, getDbPath } from './db';
import { detectFfmpeg } from './studioBroadcastEngine';
import type {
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
    integrity = qc?.quick_check || 'ok';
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
      backupCount = fs.readdirSync(backupDir).filter((f) => f.endsWith('.db') || f.endsWith('.zip')).length;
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

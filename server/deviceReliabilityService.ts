// © 2026 Jonathan. All Rights Reserved.
// Group 8 (#46-#49, #52) — Display Calibration, Display Profiles, Hardware Device Profiles,
// Offline Content Synchronization Manifest, Enhanced Performance Metrics;
// plus Group 7 (#43-#44) — Enhanced Notes Library Search & Organization.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDatabaseBootProtectionState, getDb, getDbPath } from './db';

let schemaFor: string | null = null;

export interface DisplayCalibrationConfig {
  marginPct: number; // 0..15 safe area
  scalePct: number; // 75..125
  offsetX: number; // -100..100 px
  offsetY: number; // -100..100 px
  brightness: number; // 70..130
  contrast: number; // 70..130
  showTestPattern: boolean;
}

export const DEFAULT_CALIBRATION: DisplayCalibrationConfig = {
  marginPct: 4,
  scalePct: 100,
  offsetX: 0,
  offsetY: 0,
  brightness: 100,
  contrast: 100,
  showTestPattern: false,
};

export interface DisplayProfileRecord {
  id: number;
  name: string;
  mode: 'mirror' | 'independent';
  calibration: DisplayCalibrationConfig;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface HardwareDeviceProfileRecord {
  id: number;
  name: string;
  device_kind: 'audio_input' | 'audio_output' | 'camera' | 'display';
  device_label: string;
  settings_json: string;
  is_default: number;
  created_at: string;
}

export function ensureDeviceReliabilitySchema(): void {
  const db = getDb();
  const key = String((db as unknown as { location?: string }).location || 'default');
  if (schemaFor === key) {
    try {
      db.prepare('SELECT 1 FROM display_profiles LIMIT 1').get();
      return;
    } catch {
      // re-ensure
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS display_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'mirror',
      calibration_json TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hardware_device_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      device_kind TEXT NOT NULL, -- audio_input | audio_output | camera | display
      device_label TEXT NOT NULL DEFAULT '',
      settings_json TEXT NOT NULL DEFAULT '{}',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Non-destructive additive columns for Notes Library Search & Organization (#43, #44)
  try {
    const cols = new Set(
      (db.prepare('PRAGMA table_info(live_service_notes)').all() as Array<{ name: string }>).map((c) => c.name)
    );
    if (!cols.has('category')) {
      db.exec("ALTER TABLE live_service_notes ADD COLUMN category TEXT NOT NULL DEFAULT 'general';");
    }
    if (!cols.has('tags_json')) {
      db.exec("ALTER TABLE live_service_notes ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';");
    }
    if (!cols.has('is_pinned')) {
      db.exec('ALTER TABLE live_service_notes ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;');
    }
  } catch {
    // ignore if table not ready yet
  }

  schemaFor = key;
}

const clamp = (n: number, min: number, max: number, fallback: number) =>
  Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;

function sanitizeCalibration(raw: Partial<DisplayCalibrationConfig> | undefined): DisplayCalibrationConfig {
  return {
    marginPct: clamp(Number(raw?.marginPct ?? DEFAULT_CALIBRATION.marginPct), 0, 15, 4),
    scalePct: clamp(Number(raw?.scalePct ?? DEFAULT_CALIBRATION.scalePct), 75, 125, 100),
    offsetX: clamp(Number(raw?.offsetX ?? DEFAULT_CALIBRATION.offsetX), -100, 100, 0),
    offsetY: clamp(Number(raw?.offsetY ?? DEFAULT_CALIBRATION.offsetY), -100, 100, 0),
    brightness: clamp(Number(raw?.brightness ?? DEFAULT_CALIBRATION.brightness), 70, 130, 100),
    contrast: clamp(Number(raw?.contrast ?? DEFAULT_CALIBRATION.contrast), 70, 130, 100),
    showTestPattern: Boolean(raw?.showTestPattern),
  };
}

// --- #46 Multi-Display Calibration ---
export function getDisplayCalibration(): DisplayCalibrationConfig {
  ensureDeviceReliabilitySchema();
  const row = getDb()
    .prepare("SELECT value FROM app_settings WHERE key = 'display_calibration_json'")
    .get() as { value: string } | undefined;
  if (!row?.value) return { ...DEFAULT_CALIBRATION };
  try {
    return sanitizeCalibration(JSON.parse(row.value));
  } catch {
    return { ...DEFAULT_CALIBRATION };
  }
}

export function saveDisplayCalibration(patch: Partial<DisplayCalibrationConfig>): DisplayCalibrationConfig {
  ensureDeviceReliabilitySchema();
  const merged = sanitizeCalibration({ ...getDisplayCalibration(), ...patch });
  getDb()
    .prepare(
      `INSERT INTO app_settings (key, value)
       VALUES ('display_calibration_json', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run(JSON.stringify(merged));
  return merged;
}

// --- #47 Display Profiles ---
export function listDisplayProfiles(): DisplayProfileRecord[] {
  ensureDeviceReliabilitySchema();
  const rows = getDb()
    .prepare('SELECT * FROM display_profiles ORDER BY id DESC LIMIT 50')
    .all() as Array<{
    id: number;
    name: string;
    mode: 'mirror' | 'independent';
    calibration_json: string;
    notes: string;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    mode: r.mode,
    calibration: sanitizeCalibration(JSON.parse(r.calibration_json || '{}')),
    notes: r.notes,
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

export function createDisplayProfile(input: {
  name: string;
  mode?: 'mirror' | 'independent';
  calibration?: Partial<DisplayCalibrationConfig>;
  notes?: string;
}): DisplayProfileRecord {
  ensureDeviceReliabilitySchema();
  const name = String(input.name || '').trim().slice(0, 80);
  if (!name) throw new Error('Profile name is required');
  const mode = input.mode === 'independent' ? 'independent' : 'mirror';
  const cal = sanitizeCalibration(input.calibration || getDisplayCalibration());
  const res = getDb()
    .prepare(
      `INSERT INTO display_profiles (name, mode, calibration_json, notes)
       VALUES (?, ?, ?, ?)`
    )
    .run(name, mode, JSON.stringify(cal), String(input.notes || '').slice(0, 200));
  return listDisplayProfiles().find((p) => p.id === Number(res.lastInsertRowid))!;
}

export function updateDisplayProfile(
  id: number,
  input: {
    name?: string;
    mode?: 'mirror' | 'independent';
    calibration?: Partial<DisplayCalibrationConfig>;
    notes?: string;
  }
): DisplayProfileRecord | null {
  ensureDeviceReliabilitySchema();
  const existing = listDisplayProfiles().find((p) => p.id === id);
  if (!existing) return null;
  const name = input.name !== undefined ? String(input.name).trim().slice(0, 80) : existing.name;
  if (!name) throw new Error('Profile name is required');
  const mode = input.mode === 'independent' ? 'independent' : input.mode === 'mirror' ? 'mirror' : existing.mode;
  const cal = sanitizeCalibration(input.calibration ? { ...existing.calibration, ...input.calibration } : existing.calibration);
  const notes = input.notes !== undefined ? String(input.notes).slice(0, 200) : existing.notes;
  getDb()
    .prepare(
      `UPDATE display_profiles SET name = ?, mode = ?, calibration_json = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`
    )
    .run(name, mode, JSON.stringify(cal), notes, id);
  return listDisplayProfiles().find((p) => p.id === id) || null;
}

export function deleteDisplayProfile(id: number): boolean {
  ensureDeviceReliabilitySchema();
  const res = getDb().prepare('DELETE FROM display_profiles WHERE id = ?').run(id);
  return Number(res.changes || 0) > 0;
}

// --- #48 Hardware Device Profiles ---
export function listHardwareDeviceProfiles(): HardwareDeviceProfileRecord[] {
  ensureDeviceReliabilitySchema();
  return getDb()
    .prepare('SELECT * FROM hardware_device_profiles ORDER BY device_kind ASC, is_default DESC, id DESC LIMIT 100')
    .all() as unknown as HardwareDeviceProfileRecord[];
}

export function createHardwareDeviceProfile(input: {
  name: string;
  deviceKind: 'audio_input' | 'audio_output' | 'camera' | 'display';
  deviceLabel?: string;
  settings?: Record<string, unknown>;
  isDefault?: boolean;
}): HardwareDeviceProfileRecord {
  ensureDeviceReliabilitySchema();
  const name = String(input.name || '').trim().slice(0, 80);
  if (!name) throw new Error('Device profile name is required');
  if (!['audio_input', 'audio_output', 'camera', 'display'].includes(input.deviceKind)) {
    throw new Error('Invalid device kind');
  }
  const db = getDb();
  if (input.isDefault) {
    db.prepare('UPDATE hardware_device_profiles SET is_default = 0 WHERE device_kind = ?').run(input.deviceKind);
  }
  const res = db
    .prepare(
      `INSERT INTO hardware_device_profiles (name, device_kind, device_label, settings_json, is_default)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(
      name,
      input.deviceKind,
      String(input.deviceLabel || '').slice(0, 140),
      JSON.stringify(input.settings || {}),
      input.isDefault ? 1 : 0
    );
  return db
    .prepare('SELECT * FROM hardware_device_profiles WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as unknown as HardwareDeviceProfileRecord;
}

export function updateHardwareDeviceProfile(
  id: number,
  input: {
    name?: string;
    deviceKind?: 'audio_input' | 'audio_output' | 'camera' | 'display';
    deviceLabel?: string;
    settings?: Record<string, unknown>;
    isDefault?: boolean;
  }
): HardwareDeviceProfileRecord | null {
  ensureDeviceReliabilitySchema();
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM hardware_device_profiles WHERE id = ?')
    .get(id) as HardwareDeviceProfileRecord | undefined;
  if (!existing) return null;
  const name = input.name !== undefined ? String(input.name).trim().slice(0, 80) : existing.name;
  if (!name) throw new Error('Device profile name is required');
  const deviceKind =
    input.deviceKind && ['audio_input', 'audio_output', 'camera', 'display'].includes(input.deviceKind)
      ? input.deviceKind
      : existing.device_kind;
  const deviceLabel = input.deviceLabel !== undefined ? String(input.deviceLabel).slice(0, 140) : existing.device_label;
  const settingsJson = input.settings !== undefined ? JSON.stringify(input.settings || {}) : existing.settings_json;
  const isDefault = input.isDefault !== undefined ? (input.isDefault ? 1 : 0) : existing.is_default;
  if (isDefault) {
    db.prepare('UPDATE hardware_device_profiles SET is_default = 0 WHERE device_kind = ?').run(deviceKind);
  }
  db.prepare(
    `UPDATE hardware_device_profiles SET name = ?, device_kind = ?, device_label = ?, settings_json = ?, is_default = ? WHERE id = ?`
  ).run(name, deviceKind, deviceLabel, settingsJson, isDefault, id);
  return db
    .prepare('SELECT * FROM hardware_device_profiles WHERE id = ?')
    .get(id) as unknown as HardwareDeviceProfileRecord;
}

export function deleteHardwareDeviceProfile(id: number): boolean {
  ensureDeviceReliabilitySchema();
  const res = getDb().prepare('DELETE FROM hardware_device_profiles WHERE id = ?').run(id);
  return Number(res.changes || 0) > 0;
}

// --- #49 Offline Content Synchronization Manifest ---
export function buildOfflineSyncManifest() {
  const db = getDb();
  const dbPath = getDbPath();
  const t0 = performance.now();
  const books = (db.prepare('SELECT COUNT(*) as c FROM books').get() as { c: number }).c;
  const verses = (db.prepare('SELECT COUNT(*) as c FROM verses').get() as { c: number }).c;
  const hymns = (db.prepare('SELECT COUNT(*) as c FROM hymns').get() as { c: number }).c;
  const media = (db.prepare('SELECT COUNT(*) as c FROM media_items').get() as { c: number }).c;
  const plans = (db.prepare('SELECT COUNT(*) as c FROM service_plans').get() as { c: number }).c;
  let qc = (db.prepare('PRAGMA quick_check(1)').get() as { quick_check?: string })?.quick_check || 'unknown';
  try {
    db.exec("INSERT INTO hymns_fts(hymns_fts) VALUES('integrity-check');");
  } catch (ftsErr) {
    const ftsMsg = (ftsErr as Error).message || 'fts5 integrity-check failed';
    if (qc === 'ok') {
      qc = ftsMsg;
    }
  }
  const queryLatencyMs = Number((performance.now() - t0).toFixed(2));

  const dbSizeBytes = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
  const manifestDigest = crypto
    .createHash('sha256')
    .update(`${books}:${verses}:${hymns}:${media}:${plans}:${dbSizeBytes}`)
    .digest('hex')
    .slice(0, 24);

  const backupsDir = path.resolve(process.cwd(), 'data', 'backups');
  const backupFiles = fs.existsSync(backupsDir)
    ? fs.readdirSync(backupsDir).filter((f) => f.endsWith('.db')).length
    : 0;

  return {
    offlineReady: books === 66 && verses >= 62000 && hymns >= 20 && qc === 'ok',
    generatedAt: new Date().toISOString(),
    manifestChecksum: manifestDigest,
    databaseIntegrity: qc,
    databaseSizeBytes: dbSizeBytes,
    queryLatencyMs,
    localBackupsCount: backupFiles,
    inventory: {
      books,
      verses,
      hymns,
      mediaItems: media,
      servicePlans: plans,
    },
    assets: {
      bibleSourceZipsPresent: fs.existsSync(path.resolve(process.cwd(), 'data', 'bible', 'sources', 'arb-vd_vpl.zip')),
      hymnsJsonPresent: fs.existsSync(path.resolve(process.cwd(), 'data', 'hymns', 'public_domain_hymns.json')),
      audioTracksDirPresent: fs.existsSync(path.resolve(process.cwd(), 'data', 'hymns', 'audio')),
    },
    bootProtection: getDatabaseBootProtectionState(),
  };
}

// --- #52 Extended Real Performance Telemetry & History ---
interface ApiMetricSample {
  durationMs: number;
  statusCode: number;
  ts: number;
}

export interface PerfHistoryPoint {
  timestamp: string;
  rssMb: number;
  heapUsedMb: number;
  cpuPercent: number | null;
  eventLoopLagMs: number;
  dbPingMs: number;
  apiAvgMs: number | null;
}

const API_METRIC_MAX = 120;
const PERF_HISTORY_MAX = 20;
const apiMetricRing: ApiMetricSample[] = [];
const perfHistoryRing: PerfHistoryPoint[] = [];

let lastCpuUsageSnapshot = process.cpuUsage();
let lastCpuMeasuredAtMs = performance.now();
let lastCpuPercent: number | null = null;
let latestEventLoopLagMs = 0;

// Unref'd lightweight event-loop drift sampler (never keeps CLI/test processes alive)
let expectedTickAt = performance.now() + 500;
const lagTimer = setInterval(() => {
  const now = performance.now();
  latestEventLoopLagMs = Math.max(0, Number((now - expectedTickAt).toFixed(2)));
  expectedTickAt = now + 500;
}, 500);
if (typeof lagTimer.unref === 'function') {
  lagTimer.unref();
}

export function recordApiRequestMetric(durationMs: number, statusCode: number): void {
  if (!Number.isFinite(durationMs) || durationMs < 0) return;
  apiMetricRing.push({
    durationMs: Number(durationMs.toFixed(2)),
    statusCode: Number(statusCode || 200),
    ts: Date.now(),
  });
  if (apiMetricRing.length > API_METRIC_MAX) {
    apiMetricRing.shift();
  }
}

export function getPerformanceMetricsSnapshot() {
  const db = getDb();
  const t0 = performance.now();
  db.prepare('SELECT COUNT(*) as c FROM books').get();
  const dbPingMs = Number((performance.now() - t0).toFixed(2));
  const mem = process.memoryUsage();
  const cpuCount = Math.max(1, os.cpus().length);

  const nowMs = performance.now();
  const elapsedWallMs = nowMs - lastCpuMeasuredAtMs;
  if (elapsedWallMs >= 100) {
    const delta = process.cpuUsage(lastCpuUsageSnapshot);
    const totalCpuMs = (delta.user + delta.system) / 1000;
    lastCpuPercent = Math.min(100, Math.max(0, Number(((totalCpuMs / (elapsedWallMs * cpuCount)) * 100).toFixed(1))));
    lastCpuUsageSnapshot = process.cpuUsage();
    lastCpuMeasuredAtMs = nowMs;
  }

  const recentSamples = apiMetricRing.slice(-API_METRIC_MAX);
  let avgLatencyMs: number | null = null;
  let p95LatencyMs: number | null = null;
  let errorRatePct = 0;
  if (recentSamples.length > 0) {
    const sorted = recentSamples.map((s) => s.durationMs).sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    avgLatencyMs = Number((sum / sorted.length).toFixed(2));
    const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    p95LatencyMs = Number(sorted[p95Idx].toFixed(2));
    const errCount = recentSamples.filter((s) => s.statusCode >= 500).length;
    errorRatePct = Number(((errCount / recentSamples.length) * 100).toFixed(1));
  }

  const totalMemMb = Number((os.totalmem() / 1024 / 1024).toFixed(0));
  const freeMemMb = Number((os.freemem() / 1024 / 1024).toFixed(0));
  const rssMb = Number((mem.rss / 1024 / 1024).toFixed(1));
  const heapUsedMb = Number((mem.heapUsed / 1024 / 1024).toFixed(1));
  const timestamp = new Date().toISOString();

  perfHistoryRing.push({
    timestamp,
    rssMb,
    heapUsedMb,
    cpuPercent: lastCpuPercent,
    eventLoopLagMs: latestEventLoopLagMs,
    dbPingMs,
    apiAvgMs: avgLatencyMs,
  });
  if (perfHistoryRing.length > PERF_HISTORY_MAX) {
    perfHistoryRing.shift();
  }

  return {
    uptimeSec: Math.round(process.uptime()),
    rssMb,
    heapUsedMb,
    heapTotalMb: Number((mem.heapTotal / 1024 / 1024).toFixed(1)),
    freeMemMb,
    totalMemMb,
    cpuCount,
    cpuPercent: lastCpuPercent,
    eventLoopLagMs: latestEventLoopLagMs,
    loadAvg1m: Number(os.loadavg()[0].toFixed(2)),
    dbPingMs,
    apiStats: {
      sampleCount: recentSamples.length,
      avgLatencyMs,
      p95LatencyMs,
      errorRatePct,
    },
    history: [...perfHistoryRing],
    timestamp,
  };
}

// --- #6, #43, #44 Enhanced Notes Library Search & Organization ---
export interface EnhancedNoteRow {
  id: number;
  service_plan_id: number | null;
  segment_id: string;
  segment_title: string;
  note_text: string;
  category: string;
  tags: string[];
  is_pinned: boolean;
  timestamp_sec: number;
  created_at: string;
  updated_at: string;
}

export function searchNotesLibrary(filters?: { q?: string; category?: string; pinnedOnly?: boolean }): EnhancedNoteRow[] {
  ensureDeviceReliabilitySchema();
  const db = getDb();
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (filters?.category && filters.category !== 'all') {
    clauses.push('category = ?');
    params.push(filters.category);
  }
  if (filters?.pinnedOnly) {
    clauses.push('is_pinned = 1');
  }
  if (filters?.q && filters.q.trim()) {
    const like = `%${filters.q.trim()}%`;
    clauses.push('(segment_title LIKE ? OR note_text LIKE ? OR tags_json LIKE ? OR category LIKE ?)');
    params.push(like, like, like, like);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT id, service_plan_id, segment_id, segment_title, note_text, category, tags_json, is_pinned, timestamp_sec, created_at, updated_at
       FROM live_service_notes ${where}
       ORDER BY is_pinned DESC, updated_at DESC, id DESC LIMIT 150`
    )
    .all(...params) as Array<{
    id: number;
    service_plan_id: number | null;
    segment_id: string;
    segment_title: string;
    note_text: string;
    category: string;
    tags_json: string;
    is_pinned: number;
    timestamp_sec: number;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((r) => {
    let tags: string[] = [];
    try {
      const p = JSON.parse(r.tags_json || '[]');
      tags = Array.isArray(p) ? p.map(String) : [];
    } catch {
      tags = [];
    }
    return {
      id: r.id,
      service_plan_id: r.service_plan_id,
      segment_id: r.segment_id,
      segment_title: r.segment_title,
      note_text: r.note_text,
      category: r.category || 'general',
      tags,
      is_pinned: Boolean(r.is_pinned),
      timestamp_sec: r.timestamp_sec,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  });
}

export function saveEnhancedNote(input: {
  id?: number;
  title?: string;
  noteText: string;
  category?: string;
  tags?: string[];
  isPinned?: boolean;
}): EnhancedNoteRow {
  ensureDeviceReliabilitySchema();
  const db = getDb();
  const noteText = String(input.noteText || '').trim();
  if (!noteText) throw new Error('Note text is required');
  const title = String(input.title || '').trim().slice(0, 140);
  const category = String(input.category || 'general').trim().slice(0, 40) || 'general';
  const tags = Array.isArray(input.tags)
    ? input.tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean).slice(0, 12)
    : [];
  const pinned = input.isPinned ? 1 : 0;

  if (input.id && input.id > 0) {
    db.prepare(
      `UPDATE live_service_notes
       SET segment_title = ?, note_text = ?, category = ?, tags_json = ?, is_pinned = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(title, noteText, category, JSON.stringify(tags), pinned, input.id);
    return searchNotesLibrary().find((n) => n.id === input.id)!;
  }

  const res = db
    .prepare(
      `INSERT INTO live_service_notes (segment_title, note_text, category, tags_json, is_pinned)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(title, noteText, category, JSON.stringify(tags), pinned);
  return searchNotesLibrary().find((n) => n.id === Number(res.lastInsertRowid))!;
}

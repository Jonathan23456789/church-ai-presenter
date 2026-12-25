// © 2026 Jonathan. All Rights Reserved.
// Phase 2 Service: Connect & Stage Unification, Scoped QR Access Tokens,
// Stage Private Publications, Unified Notes Visibility, Speaker Handoff Delivery Tracking,
// Audience Interaction Responses, Connect Identity Sessions, and Audit Logs.
//
// SECURITY INVARIANTS:
// - Uses the SINGLE authoritative SQLite database via getDb() (no second DB).
// - QR access tokens and Connect session tokens are generated with crypto.randomBytes(24+),
//   and ONLY SHA-256 hashes are stored in SQLite (never plaintext secrets).
// - Token comparisons use crypto.timingSafeEqual where applicable.
// - Stage publications and private notes NEVER leak to public/audience Connect feeds.
// - Additive, non-destructive schema migrations only; existing live_service_notes rows
//   are preserved verbatim and default to visibility='private_service'.

import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { getDb } from './db';
import { evictSocketsByQrTokenId, getSetting } from './presentationState';
import { ensureCongregationSchema } from './congregationService';
import type {
  DeliveryStatus,
  LiveServiceNote,
  NoteVisibility,
  QrAccessType,
} from '../src/shared/types';

export const QR_ACCESS_TYPES: readonly QrAccessType[] = [
  'connect_audience',
  'stage_worship',
  'stage_speaker',
] as const;

export const NOTE_VISIBILITIES: readonly NoteVisibility[] = [
  'private_service',
  'worship_leader',
  'speaker',
  'stage_general',
  'public_approved',
] as const;

export interface QrAccessTypeMeta {
  accessType: QrAccessType;
  labelEn: string;
  labelAr: string;
  audienceEn: string;
  audienceAr: string;
  roleScope: 'audience' | 'worship_leader' | 'speaker';
  targetPath: string;
  visibilityScope: 'public_connect' | 'private_stage';
  defaultTtlHours: number;
}

export const QR_ACCESS_META: Record<QrAccessType, QrAccessTypeMeta> = {
  connect_audience: {
    accessType: 'connect_audience',
    labelEn: 'Churchly Connect',
    labelAr: 'تطبيق تشيرشلي كونكت',
    audienceEn: 'Congregation & attendees — public service feed, scriptures, announcements, and Q&A',
    audienceAr: 'الشعب والحضور — البث العام، الآيات، الإعلانات، والأسئلة',
    roleScope: 'audience',
    targetPath: '/connect',
    visibilityScope: 'public_connect',
    defaultTtlHours: 24,
  },
  stage_worship: {
    accessType: 'stage_worship',
    labelEn: 'Stage — Worship Leader',
    labelAr: 'المنصة — قائد الترنيم والخدام',
    audienceEn: 'Worship leaders & musicians — private cues, chord/lyric view, and service notes',
    audienceAr: 'قائد الترنيم والخدام — التنبيهات الخاصة، كلمات الترانيم، وملاحظات الخدمة',
    roleScope: 'worship_leader',
    targetPath: '/stage?mode=musician',
    visibilityScope: 'private_stage',
    defaultTtlHours: 12,
  },
  stage_speaker: {
    accessType: 'stage_speaker',
    labelEn: 'Stage — Presenter & Speaker',
    labelAr: 'المنصة — الواعظ والمتكلم',
    audienceEn: 'Presenters & speakers — private timer, next slide, speaker handoff, and stage messages',
    audienceAr: 'الوعاظ والمتكلمين — المؤقت الخاص، الشريحة التالية، تسليم المنصة، والرسائل الخاصة',
    roleScope: 'speaker',
    targetPath: '/stage',
    visibilityScope: 'private_stage',
    defaultTtlHours: 12,
  },
};

const DEFAULT_EXPIRY_HOURS: Record<QrAccessType, number> = {
  connect_audience: 24,
  stage_worship: 12,
  stage_speaker: 12,
};

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(String(raw || '')).digest('hex');
}

function generateOpaqueToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function safeCleanText(input: unknown, maxLen: number): string {
  return String(input ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

// ============================================================================
// NON-DESTRUCTIVE ADDITIVE SCHEMA MIGRATIONS
// ============================================================================

let phase2SchemaReady = false;

export function ensurePhase2Schema(): void {
  const db = getDb();
  if (phase2SchemaReady) {
    try {
      db.prepare('SELECT 1 FROM qr_access_tokens LIMIT 1').get();
      db.prepare('SELECT 1 FROM stage_publications LIMIT 1').get();
      db.prepare('SELECT 1 FROM phase2_audit_logs LIMIT 1').get();
      db.prepare('SELECT response_text FROM congregation_questions LIMIT 1').get();
      return;
    } catch {
      phase2SchemaReady = false;
    }
  }
  ensureCongregationSchema();

  db.exec(`
    CREATE TABLE IF NOT EXISTS qr_access_tokens (
      id TEXT PRIMARY KEY,
      access_type TEXT NOT NULL CHECK(access_type IN ('connect_audience','stage_worship','stage_speaker')),
      token_hash TEXT NOT NULL UNIQUE,
      token_prefix TEXT NOT NULL DEFAULT '',
      room_slug TEXT NOT NULL DEFAULT 'main-sanctuary',
      role_scope TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_used_at TEXT,
      use_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_qr_tokens_type_active
      ON qr_access_tokens(access_type, revoked_at, expires_at);

    CREATE TABLE IF NOT EXISTS stage_publications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL DEFAULT 'stage_note',
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      speaker_name TEXT NOT NULL DEFAULT '',
      target_role TEXT NOT NULL DEFAULT 'all_stage' CHECK(target_role IN ('all_stage','worship_leader','speaker')),
      visibility TEXT NOT NULL DEFAULT 'private_stage' CHECK(visibility = 'private_stage'),
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','unpublished')),
      delivery_status TEXT NOT NULL DEFAULT 'draft' CHECK(delivery_status IN ('draft','published','received','pending','failed')),
      published_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_stage_pub_status_role
      ON stage_publications(status, target_role, updated_at DESC);

    CREATE TABLE IF NOT EXISTS speaker_handoff_messages (
      id TEXT PRIMARY KEY,
      from_speaker TEXT NOT NULL DEFAULT '',
      to_speaker TEXT NOT NULL,
      segment_title TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      service_context TEXT NOT NULL DEFAULT '',
      delivery_status TEXT NOT NULL DEFAULT 'published' CHECK(delivery_status IN ('draft','published','received','pending','failed')),
      acknowledged_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_handoff_msgs_created
      ON speaker_handoff_messages(created_at DESC);

    CREATE TABLE IF NOT EXISTS connect_identity_sessions (
      id TEXT PRIMARY KEY,
      device_key TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      preferred_lang TEXT NOT NULL DEFAULT 'ar',
      notifications_consent INTEGER NOT NULL DEFAULT 0,
      role TEXT NOT NULL DEFAULT 'audience' CHECK(role = 'audience'),
      token_hash TEXT NOT NULL UNIQUE,
      qr_token_id TEXT,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_connect_id_sessions_active
      ON connect_identity_sessions(revoked_at, expires_at);

    CREATE TABLE IF NOT EXISTS phase2_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_role TEXT NOT NULL DEFAULT 'operator',
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL DEFAULT '',
      destination TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ok',
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_phase2_audit_created
      ON phase2_audit_logs(created_at DESC);
  `);

  // Guarded additive columns on existing tables (100% preserves every existing row!)
  ensureColumn(db, 'live_service_notes', 'visibility', "TEXT NOT NULL DEFAULT 'private_service'");
  ensureColumn(db, 'live_service_notes', 'category', "TEXT NOT NULL DEFAULT 'general'");
  ensureColumn(db, 'live_service_notes', 'service_section_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'live_service_notes', 'updated_by_role', "TEXT NOT NULL DEFAULT 'operator'");

  // Ensure congregation_questions has operator response & delivery state columns without touching existing data
  ensureColumn(db, 'congregation_questions', 'response_text', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'congregation_questions', 'delivery_status', "TEXT NOT NULL DEFAULT 'received'");
  ensureColumn(db, 'congregation_questions', 'responded_at', 'TEXT');
  ensureColumn(db, 'congregation_questions', 'idempotency_key', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'congregation_questions', 'connect_session_id', "TEXT NOT NULL DEFAULT ''");

  // Keep a small runtime cache for live raw token URLs (never stored plaintext in SQLite!)
  phase2SchemaReady = true;
}

function ensureColumn(db: ReturnType<typeof getDb>, table: string, column: string, defSql: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (cols.length === 0) return; // Table not created yet
  if (cols.some((c) => c.name === column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${defSql}`);
}

// ============================================================================
// AUDIT LOGGING
// ============================================================================

export function logPhase2Audit(entry: {
  actorRole?: string;
  action: string;
  targetType: string;
  targetId?: string | number;
  destination?: string;
  status?: string;
  details?: Record<string, unknown>;
}): void {
  try {
    ensurePhase2Schema();
    const db = getDb();
    db.prepare(
      `INSERT INTO phase2_audit_logs (actor_role, action, target_type, target_id, destination, status, details_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      safeCleanText(entry.actorRole || 'operator', 40),
      safeCleanText(entry.action, 80),
      safeCleanText(entry.targetType, 60),
      safeCleanText(entry.targetId ?? '', 80),
      safeCleanText(entry.destination || '', 40),
      safeCleanText(entry.status || 'ok', 24),
      JSON.stringify(entry.details || {})
    );
  } catch {
    // Non-fatal audit write failure should never break primary workflow
  }
}

export function listPhase2AuditLogs(limit = 60) {
  ensurePhase2Schema();
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit || 60)));
  const rows = getDb()
    .prepare(
      `SELECT id, actor_role, action, target_type, target_id, destination, status, details_json, created_at
       FROM phase2_audit_logs
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(safeLimit) as Array<{
    id: number;
    actor_role: string;
    action: string;
    target_type: string;
    target_id: string;
    destination: string;
    status: string;
    details_json: string;
    created_at: string;
  }>;
  return rows.map((r) => {
    let details: Record<string, unknown> = {};
    try {
      details = JSON.parse(r.details_json || '{}');
    } catch {
      details = {};
    }
    return { ...r, details };
  });
}

// ============================================================================
// SCOPED QR ACCESS TOKENS (ONLY HASHES IN SQLITE, VOLATILE RAW URL CACHE IN MEMORY)
// ============================================================================

interface ActiveRawTokenCache {
  tokenId: string;
  rawToken: string;
}

const activeRawTokenMemory = new Map<string, ActiveRawTokenCache>();

function buildQrTargetUrl(baseUrl: string, accessType: QrAccessType, rawToken: string, roomSlug: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const meta = QR_ACCESS_META[accessType];
  const sep = meta.targetPath.includes('?') ? '&' : '?';
  const roomPart = roomSlug && roomSlug !== 'main-sanctuary' ? `&room=${encodeURIComponent(roomSlug)}` : '';
  return `${cleanBase}${meta.targetPath}${sep}qr=${encodeURIComponent(rawToken)}${roomPart}`;
}

async function renderQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 380,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#143129', // Luxury Emerald dark module
      light: '#FAF8F4', // Soft Ivory quiet zone
    },
  });
}

export interface QrAccessTokenRow {
  id: string;
  access_type: QrAccessType;
  token_hash: string;
  token_prefix: string;
  room_slug: string;
  role_scope: string;
  label: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
  last_used_at: string | null;
  use_count: number;
}

export function issueQrAccessToken(params: {
  accessType: QrAccessType;
  roomSlug?: string;
  label?: string;
  ttlHours?: number;
  actorRole?: string;
}): { row: QrAccessTokenRow; rawToken: string } {
  ensurePhase2Schema();
  const db = getDb();
  const meta = QR_ACCESS_META[params.accessType];
  if (!meta) throw new Error('Invalid QR access type');

  const roomSlug = safeCleanText(params.roomSlug || 'main-sanctuary', 48).toLowerCase() || 'main-sanctuary';
  const ttlHours = Math.max(1, Math.min(168, Number(params.ttlHours || DEFAULT_EXPIRY_HOURS[params.accessType])));
  const id = `qr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const tokenPrefix = rawToken.slice(0, 6);
  const expiresAt = new Date(Date.now() + ttlHours * 3600_000).toISOString();

  const toRevoke = db
    .prepare(
      `SELECT id FROM qr_access_tokens
       WHERE access_type = ? AND room_slug = ? AND revoked_at IS NULL`
    )
    .all(params.accessType, roomSlug) as Array<{ id: string }>;

  db.exec('BEGIN IMMEDIATE');
  try {
    // Revoke previous active tokens of this exact type & room
    db.prepare(
      `UPDATE qr_access_tokens
       SET revoked_at = datetime('now')
       WHERE access_type = ? AND room_slug = ? AND revoked_at IS NULL`
    ).run(params.accessType, roomSlug);

    db.prepare(
      `INSERT INTO qr_access_tokens (id, access_type, token_hash, token_prefix, room_slug, role_scope, label, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.accessType,
      tokenHash,
      tokenPrefix,
      roomSlug,
      meta.roleScope,
      safeCleanText(params.label || meta.labelEn, 80),
      expiresAt
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  for (const prev of toRevoke) {
    evictSocketsByQrTokenId(prev.id, 'QR token rotated');
  }

  activeRawTokenMemory.set(`${params.accessType}:${roomSlug}`, { tokenId: id, rawToken });

  logPhase2Audit({
    actorRole: params.actorRole || 'operator',
    action: 'qr_token_issued',
    targetType: 'qr_access_token',
    targetId: id,
    destination: params.accessType,
    status: 'ok',
    details: { roomSlug, roleScope: meta.roleScope, expiresAt },
  });

  const row = db.prepare('SELECT * FROM qr_access_tokens WHERE id = ?').get(id) as unknown as QrAccessTokenRow;
  return { row, rawToken };
}

export function revokeQrAccessToken(tokenId: string, actorRole = 'operator'): boolean {
  ensurePhase2Schema();
  const db = getDb();
  const existing = db.prepare('SELECT id, access_type, room_slug FROM qr_access_tokens WHERE id = ?').get(tokenId) as
    | { id: string; access_type: QrAccessType; room_slug: string }
    | undefined;
  if (!existing) return false;
  const res = db
    .prepare("UPDATE qr_access_tokens SET revoked_at = datetime('now') WHERE id = ? AND revoked_at IS NULL")
    .run(tokenId);
  const cacheKey = `${existing.access_type}:${existing.room_slug}`;
  if (activeRawTokenMemory.get(cacheKey)?.tokenId === tokenId) {
    activeRawTokenMemory.delete(cacheKey);
  }
  evictSocketsByQrTokenId(tokenId, 'QR token revoked');
  logPhase2Audit({
    actorRole,
    action: 'qr_token_revoked',
    targetType: 'qr_access_token',
    targetId: tokenId,
    destination: existing.access_type,
    status: 'ok',
  });
  return Number(res.changes || 0) > 0;
}

export function isQrTokenIdStillActive(tokenId: string): {
  valid: boolean;
  reason?: 'not_found' | 'revoked' | 'expired';
  accessType?: QrAccessType;
} {
  if (!tokenId) return { valid: false, reason: 'not_found' };
  ensurePhase2Schema();
  const row = getDb()
    .prepare('SELECT access_type, expires_at, revoked_at FROM qr_access_tokens WHERE id = ? LIMIT 1')
    .get(tokenId) as
    | { access_type: QrAccessType; expires_at: string; revoked_at: string | null }
    | undefined;
  if (!row) return { valid: false, reason: 'not_found' };
  if (row.revoked_at) return { valid: false, reason: 'revoked' };
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return { valid: false, reason: 'expired' };
  }
  return { valid: true, accessType: row.access_type };
}

export function validateQrAccessToken(
  rawToken: string | undefined,
  allowedTypes?: readonly QrAccessType[],
  options?: { trackUse?: boolean }
): {
  valid: boolean;
  reason?: 'missing' | 'not_found' | 'revoked' | 'expired' | 'scope_mismatch';
  token?: Omit<QrAccessTokenRow, 'token_hash'>;
} {
  ensurePhase2Schema();
  const clean = String(rawToken || '').trim();
  if (!clean || clean.length < 16) {
    return { valid: false, reason: 'missing' };
  }
  const db = getDb();
  const hash = hashToken(clean);
  const row = db.prepare('SELECT * FROM qr_access_tokens WHERE token_hash = ?').get(hash) as unknown as
    | QrAccessTokenRow
    | undefined;

  if (!row) return { valid: false, reason: 'not_found' };
  if (row.revoked_at) return { valid: false, reason: 'revoked' };
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return { valid: false, reason: 'expired' };
  }
  if (allowedTypes && allowedTypes.length > 0 && !allowedTypes.includes(row.access_type)) {
    return { valid: false, reason: 'scope_mismatch' };
  }

  if (options?.trackUse !== false) {
    db.prepare(
      "UPDATE qr_access_tokens SET last_used_at = datetime('now'), use_count = use_count + 1 WHERE id = ?"
    ).run(row.id);
    row.use_count = (row.use_count || 0) + 1;
    row.last_used_at = new Date().toISOString();
  }

  const { token_hash: _hash, ...safe } = row;
  return { valid: true, token: safe };
}

export async function getOrCreateActiveQrPayload(
  baseUrl: string,
  accessType: QrAccessType,
  roomSlug = 'main-sanctuary'
) {
  ensurePhase2Schema();
  const db = getDb();
  const meta = QR_ACCESS_META[accessType];
  const cleanRoom = safeCleanText(roomSlug || 'main-sanctuary', 48).toLowerCase() || 'main-sanctuary';
  const cacheKey = `${accessType}:${cleanRoom}`;

  let row = db
    .prepare(
      `SELECT * FROM qr_access_tokens
       WHERE access_type = ? AND room_slug = ? AND revoked_at IS NULL AND datetime(expires_at) > datetime('now')
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(accessType, cleanRoom) as unknown as QrAccessTokenRow | undefined;

  let cached = activeRawTokenMemory.get(cacheKey);

  // Rotate cleanly if missing, expired, or volatile server restart lost the raw token (DB never stores plaintext)
  if (!row || !cached || cached.tokenId !== row.id) {
    const issued = issueQrAccessToken({
      accessType,
      roomSlug: cleanRoom,
      label: meta.labelEn,
      actorRole: 'system',
    });
    row = issued.row;
    cached = { tokenId: row.id, rawToken: issued.rawToken };
  }

  const url = buildQrTargetUrl(baseUrl, accessType, cached.rawToken, cleanRoom);
  const qrDataUrl = await renderQrDataUrl(url);

  return {
    ...meta,
    tokenId: row.id,
    tokenPrefix: row.token_prefix,
    roomSlug: row.room_slug,
    url,
    qrDataUrl,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    useCount: row.use_count,
    status: 'active' as const,
  };
}

export async function listAllQrAccessPayloads(
  baseUrl: string,
  roomSlug = 'main-sanctuary',
  connectedCounts?: Record<string, number>
) {
  const items = await Promise.all(
    QR_ACCESS_TYPES.map(async (accessType) => {
      const payload = await getOrCreateActiveQrPayload(baseUrl, accessType, roomSlug);
      const countKey =
        accessType === 'connect_audience'
          ? 'audience'
          : accessType === 'stage_worship'
          ? 'stage'
          : 'stage';
      return {
        ...payload,
        connectedClients: Number(connectedCounts?.[countKey] || 0),
      };
    })
  );
  return items;
}

export async function getActiveQrRawTokenPayload(
  baseUrl: string,
  accessType: QrAccessType,
  roomSlug = 'main-sanctuary'
) {
  return getOrCreateActiveQrPayload(baseUrl, accessType, roomSlug);
}

/** Test-only helper to force expire a QR token in DB. */
export function expireQrTokenForTest(tokenId: string): boolean {
  ensurePhase2Schema();
  const res = getDb()
    .prepare("UPDATE qr_access_tokens SET expires_at = datetime('now', '-1 hour') WHERE id = ?")
    .run(tokenId);
  return Number(res.changes || 0) > 0;
}

// ============================================================================
// STAGE PUBLICATIONS (STRICTLY PRIVATE — NEVER EXPOSED TO PUBLIC CONNECT)
// ============================================================================

export interface StagePublicationRow {
  id: number;
  entity_type: string;
  title: string;
  summary: string;
  body: string;
  speaker_name: string;
  target_role: 'all_stage' | 'worship_leader' | 'speaker';
  visibility: 'private_stage';
  status: 'draft' | 'published' | 'unpublished';
  delivery_status: DeliveryStatus;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export function listStagePublications(filters?: {
  status?: string;
  roleScope?: 'all_stage' | 'worship_leader' | 'speaker';
}): StagePublicationRow[] {
  ensurePhase2Schema();
  const db = getDb();
  const clauses: string[] = [];
  const params: Array<string> = [];

  if (filters?.status && ['draft', 'published', 'unpublished'].includes(filters.status)) {
    clauses.push('status = ?');
    params.push(filters.status);
  }
  if (filters?.roleScope === 'worship_leader') {
    clauses.push("target_role IN ('all_stage','worship_leader')");
  } else if (filters?.roleScope === 'speaker') {
    clauses.push("target_role IN ('all_stage','speaker')");
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return db
    .prepare(`SELECT * FROM stage_publications ${where} ORDER BY updated_at DESC, id DESC LIMIT 100`)
    .all(...params) as unknown as StagePublicationRow[];
}

export function createStagePublication(input: {
  entityType?: string;
  title: string;
  summary?: string;
  body?: string;
  speakerName?: string;
  targetRole?: 'all_stage' | 'worship_leader' | 'speaker';
  status?: 'draft' | 'published' | 'unpublished';
}): StagePublicationRow {
  ensurePhase2Schema();
  const title = safeCleanText(input.title, 180);
  if (!title) throw new Error('Stage publication title is required');
  const targetRole =
    input.targetRole === 'worship_leader' || input.targetRole === 'speaker'
      ? input.targetRole
      : 'all_stage';
  const status =
    input.status === 'published' || input.status === 'unpublished' ? input.status : 'draft';
  const deliveryStatus: DeliveryStatus = status === 'published' ? 'published' : 'draft';
  const publishedAt = status === 'published' ? new Date().toISOString() : null;

  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO stage_publications
       (entity_type, title, summary, body, speaker_name, target_role, visibility, status, delivery_status, published_at)
       VALUES (?, ?, ?, ?, ?, ?, 'private_stage', ?, ?, ?)`
    )
    .run(
      safeCleanText(input.entityType || 'stage_note', 40),
      title,
      safeCleanText(input.summary || '', 320),
      safeCleanText(input.body || '', 4000),
      safeCleanText(input.speakerName || '', 100),
      targetRole,
      status,
      deliveryStatus,
      publishedAt
    );

  const row = db
    .prepare('SELECT * FROM stage_publications WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as unknown as StagePublicationRow;

  logPhase2Audit({
    action: 'stage_publication_created',
    targetType: 'stage_publication',
    targetId: row.id,
    destination: 'stage_private',
    status: row.status,
    details: { targetRole: row.target_role, title: row.title },
  });
  return row;
}

export function updateStagePublication(
  id: number,
  patch: Partial<{
    title: string;
    summary: string;
    body: string;
    speakerName: string;
    targetRole: 'all_stage' | 'worship_leader' | 'speaker';
    status: 'draft' | 'published' | 'unpublished';
    deliveryStatus: DeliveryStatus;
  }>
): StagePublicationRow | null {
  ensurePhase2Schema();
  const db = getDb();
  const existing = db.prepare('SELECT * FROM stage_publications WHERE id = ?').get(id) as unknown as
    | StagePublicationRow
    | undefined;
  if (!existing) return null;

  const title = patch.title !== undefined ? safeCleanText(patch.title, 180) : existing.title;
  if (!title) throw new Error('Title cannot be empty');
  const summary = patch.summary !== undefined ? safeCleanText(patch.summary, 320) : existing.summary;
  const body = patch.body !== undefined ? safeCleanText(patch.body, 4000) : existing.body;
  const speakerName =
    patch.speakerName !== undefined ? safeCleanText(patch.speakerName, 100) : existing.speaker_name;
  const targetRole =
    patch.targetRole === 'all_stage' ||
    patch.targetRole === 'worship_leader' ||
    patch.targetRole === 'speaker'
      ? patch.targetRole
      : existing.target_role;
  const status =
    patch.status === 'draft' || patch.status === 'published' || patch.status === 'unpublished'
      ? patch.status
      : existing.status;
  const deliveryStatus: DeliveryStatus =
    patch.deliveryStatus && ['draft', 'published', 'received', 'pending', 'failed'].includes(patch.deliveryStatus)
      ? patch.deliveryStatus
      : status === 'published'
      ? 'published'
      : 'draft';
  const publishedAt =
    status === 'published' ? existing.published_at || new Date().toISOString() : existing.published_at;

  db.prepare(
    `UPDATE stage_publications
     SET title = ?, summary = ?, body = ?, speaker_name = ?, target_role = ?,
         visibility = 'private_stage', status = ?, delivery_status = ?, published_at = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(title, summary, body, speakerName, targetRole, status, deliveryStatus, publishedAt, id);

  logPhase2Audit({
    action: status === 'published' ? 'stage_publication_published' : status === 'unpublished' ? 'stage_publication_unpublished' : 'stage_publication_updated',
    targetType: 'stage_publication',
    targetId: id,
    destination: 'stage_private',
    status,
    details: { targetRole },
  });

  return db.prepare('SELECT * FROM stage_publications WHERE id = ?').get(id) as unknown as StagePublicationRow;
}

export function deleteStagePublication(id: number): boolean {
  ensurePhase2Schema();
  const res = getDb().prepare('DELETE FROM stage_publications WHERE id = ?').run(id);
  const ok = Number(res.changes || 0) > 0;
  if (ok) {
    logPhase2Audit({
      action: 'stage_publication_deleted',
      targetType: 'stage_publication',
      targetId: id,
      destination: 'stage_private',
      status: 'deleted',
    });
  }
  return ok;
}

// ============================================================================
// UNIFIED NOTES WITH EXPLICIT VISIBILITY (NO AUTOMATIC PUBLIC PROMOTION)
// ============================================================================

export function listUnifiedNotes(filters?: {
  visibility?: NoteVisibility | 'all' | 'stage_only';
  servicePlanId?: number;
  q?: string;
  roleScope?: 'operator' | 'worship_leader' | 'speaker' | 'audience';
}): LiveServiceNote[] {
  ensurePhase2Schema();
  const db = getDb();
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  // Hard server-side visibility isolation by caller role
  if (filters?.roleScope === 'audience') {
    clauses.push("visibility = 'public_approved'");
  } else if (filters?.roleScope === 'worship_leader') {
    clauses.push("visibility IN ('worship_leader','stage_general','public_approved')");
  } else if (filters?.roleScope === 'speaker') {
    clauses.push("visibility IN ('speaker','stage_general','public_approved')");
  } else if (filters?.visibility === 'stage_only') {
    clauses.push("visibility IN ('worship_leader','speaker','stage_general')");
  } else if (
    filters?.visibility &&
    filters.visibility !== 'all' &&
    NOTE_VISIBILITIES.includes(filters.visibility)
  ) {
    clauses.push('visibility = ?');
    params.push(filters.visibility);
  }

  if (filters?.servicePlanId && filters.servicePlanId > 0) {
    clauses.push('service_plan_id = ?');
    params.push(filters.servicePlanId);
  }
  if (filters?.q && filters.q.trim()) {
    const like = `%${filters.q.trim()}%`;
    clauses.push('(note_text LIKE ? OR segment_title LIKE ?)');
    params.push(like, like);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return db
    .prepare(
      `SELECT id, service_plan_id, segment_id, segment_title, note_text, timestamp_sec,
              COALESCE(visibility, 'private_service') AS visibility,
              COALESCE(category, 'general') AS category,
              COALESCE(service_section_id, '') AS service_section_id,
              COALESCE(updated_by_role, 'operator') AS updated_by_role,
              created_at, updated_at
       FROM live_service_notes
       ${where}
       ORDER BY updated_at DESC, id DESC
       LIMIT 150`
    )
    .all(...params) as unknown as LiveServiceNote[];
}

export function saveUnifiedNote(input: {
  id?: number;
  service_plan_id?: number | null;
  segment_id?: string;
  segment_title?: string;
  service_section_id?: string;
  note_text: string;
  timestamp_sec?: number;
  visibility?: NoteVisibility;
  category?: string;
  actorRole?: string;
}): LiveServiceNote {
  ensurePhase2Schema();
  const db = getDb();
  const noteText = safeCleanText(input.note_text, 4000);
  if (!noteText) throw new Error('Note text is required');
  // Strict default: ALWAYS private_service unless explicitly set by operator
  const visibility: NoteVisibility =
    input.visibility && NOTE_VISIBILITIES.includes(input.visibility)
      ? input.visibility
      : 'private_service';
  const servicePlanId =
    typeof input.service_plan_id === 'number' && input.service_plan_id > 0
      ? input.service_plan_id
      : null;
  const segmentId = safeCleanText(input.segment_id || '', 80);
  const segmentTitle = safeCleanText(input.segment_title || '', 160);
  const serviceSectionId = safeCleanText(input.service_section_id || segmentId, 80);
  const category = safeCleanText(input.category || 'general', 40);
  const timestampSec = Math.max(0, Math.round(Number(input.timestamp_sec) || 0));
  const actorRole = safeCleanText(input.actorRole || 'operator', 40);

  if (input.id && input.id > 0) {
    const existing = db.prepare('SELECT id FROM live_service_notes WHERE id = ?').get(input.id);
    if (existing) {
      db.prepare(
        `UPDATE live_service_notes
         SET service_plan_id = ?, segment_id = ?, segment_title = ?, service_section_id = ?,
             note_text = ?, timestamp_sec = ?, visibility = ?, category = ?, updated_by_role = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        servicePlanId,
        segmentId,
        segmentTitle,
        serviceSectionId,
        noteText,
        timestampSec,
        visibility,
        category,
        actorRole,
        input.id
      );
      logPhase2Audit({
        actorRole,
        action: 'note_updated',
        targetType: 'live_service_note',
        targetId: input.id,
        destination: visibility,
        status: 'ok',
      });
      return db
        .prepare('SELECT * FROM live_service_notes WHERE id = ?')
        .get(input.id) as unknown as LiveServiceNote;
    }
  }

  const info = db
    .prepare(
      `INSERT INTO live_service_notes
       (service_plan_id, segment_id, segment_title, service_section_id, note_text, timestamp_sec, visibility, category, updated_by_role)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      servicePlanId,
      segmentId,
      segmentTitle,
      serviceSectionId,
      noteText,
      timestampSec,
      visibility,
      category,
      actorRole
    );

  const created = db
    .prepare('SELECT * FROM live_service_notes WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as LiveServiceNote;

  logPhase2Audit({
    actorRole,
    action: 'note_created',
    targetType: 'live_service_note',
    targetId: created.id,
    destination: visibility,
    status: 'ok',
  });
  return created;
}

// ============================================================================
// SPEAKER HANDOFF MESSAGES (INTEGRATED INTO STAGE WORKFLOW)
// ============================================================================

export interface SpeakerHandoffMessageRow {
  id: string;
  from_speaker: string;
  to_speaker: string;
  segment_title: string;
  message: string;
  service_context: string;
  delivery_status: DeliveryStatus;
  acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
}

export function listSpeakerHandoffMessages(limit = 30): SpeakerHandoffMessageRow[] {
  ensurePhase2Schema();
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit || 30)));
  return getDb()
    .prepare('SELECT * FROM speaker_handoff_messages ORDER BY created_at DESC LIMIT ?')
    .all(safeLimit) as unknown as SpeakerHandoffMessageRow[];
}

export function recordSpeakerHandoffMessage(input: {
  id?: string;
  fromSpeaker?: string;
  toSpeaker: string;
  segmentTitle?: string;
  message?: string;
  serviceContext?: string;
  deliveryStatus?: DeliveryStatus;
}): SpeakerHandoffMessageRow {
  ensurePhase2Schema();
  const id = input.id || `hoffmsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const toSpeaker = safeCleanText(input.toSpeaker, 100);
  if (!toSpeaker) throw new Error('Next speaker name is required');
  const deliveryStatus: DeliveryStatus =
    input.deliveryStatus && ['draft', 'published', 'received', 'pending', 'failed'].includes(input.deliveryStatus)
      ? input.deliveryStatus
      : 'published';

  getDb()
    .prepare(
      `INSERT INTO speaker_handoff_messages
       (id, from_speaker, to_speaker, segment_title, message, service_context, delivery_status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      safeCleanText(input.fromSpeaker || '', 100),
      toSpeaker,
      safeCleanText(input.segmentTitle || '', 160),
      safeCleanText(input.message || '', 1000),
      safeCleanText(input.serviceContext || '', 160),
      deliveryStatus
    );

  logPhase2Audit({
    action: 'speaker_handoff_dispatched',
    targetType: 'speaker_handoff',
    targetId: id,
    destination: 'stage_speaker',
    status: deliveryStatus,
    details: { toSpeaker },
  });

  return getDb()
    .prepare('SELECT * FROM speaker_handoff_messages WHERE id = ?')
    .get(id) as unknown as SpeakerHandoffMessageRow;
}

export function markLatestHandoffReceived(): SpeakerHandoffMessageRow | null {
  ensurePhase2Schema();
  const db = getDb();
  const latest = db
    .prepare("SELECT * FROM speaker_handoff_messages WHERE delivery_status IN ('published','pending') ORDER BY created_at DESC LIMIT 1")
    .get() as unknown as SpeakerHandoffMessageRow | undefined;
  if (!latest) return null;
  db.prepare(
    "UPDATE speaker_handoff_messages SET delivery_status = 'received', acknowledged_at = datetime('now'), updated_at = datetime('now') WHERE id = ?"
  ).run(latest.id);
  logPhase2Audit({
    actorRole: 'speaker',
    action: 'speaker_handoff_acknowledged',
    targetType: 'speaker_handoff',
    targetId: latest.id,
    destination: 'stage_speaker',
    status: 'received',
  });
  return db
    .prepare('SELECT * FROM speaker_handoff_messages WHERE id = ?')
    .get(latest.id) as unknown as SpeakerHandoffMessageRow;
}

// ============================================================================
// AUDIENCE INTERACTIONS & OPERATOR RESPONSES (USES EXISTING congregation_questions)
// ============================================================================

export interface InteractionRow {
  id: number;
  author_label: string;
  question_text: string;
  status: 'pending' | 'approved' | 'answered' | 'dismissed';
  response_text: string;
  delivery_status: DeliveryStatus;
  responded_at: string | null;
  created_at: string;
}

export function listAudienceInteractions(status?: string): InteractionRow[] {
  ensurePhase2Schema();
  const db = getDb();
  if (status && ['pending', 'approved', 'answered', 'dismissed'].includes(status)) {
    return db
      .prepare(
        `SELECT id, author_label, question_text, status,
                COALESCE(response_text, '') AS response_text,
                COALESCE(delivery_status, 'received') AS delivery_status,
                responded_at, created_at
         FROM congregation_questions
         WHERE status = ?
         ORDER BY id DESC LIMIT 100`
      )
      .all(status) as unknown as InteractionRow[];
  }
  return db
    .prepare(
      `SELECT id, author_label, question_text, status,
              COALESCE(response_text, '') AS response_text,
              COALESCE(delivery_status, 'received') AS delivery_status,
              responded_at, created_at
       FROM congregation_questions
       ORDER BY id DESC LIMIT 100`
    )
    .all() as unknown as InteractionRow[];
}

export function listPublicPublishedResponses(): InteractionRow[] {
  ensurePhase2Schema();
  return getDb()
    .prepare(
      `SELECT id, author_label, question_text, status,
              COALESCE(response_text, '') AS response_text,
              COALESCE(delivery_status, 'published') AS delivery_status,
              responded_at, created_at
       FROM congregation_questions
       WHERE status IN ('approved','answered') AND delivery_status = 'published'
       ORDER BY COALESCE(responded_at, created_at) DESC
       LIMIT 30`
    )
    .all() as unknown as InteractionRow[];
}

export function submitAudienceInteractionIdempotent(input: {
  authorLabel?: string;
  questionText: string;
  idempotencyKey?: string;
  connectSessionId?: string;
}): { row: InteractionRow; duplicate: boolean } {
  ensurePhase2Schema();
  const questionText = safeCleanText(input.questionText, 400);
  if (!questionText) throw new Error('Question text is required');
  const authorLabel = safeCleanText(input.authorLabel || '', 60) || 'Guest';
  const idemKey = safeCleanText(input.idempotencyKey || '', 80);
  const db = getDb();

  if (idemKey) {
    const dup = db
      .prepare(
        `SELECT id, author_label, question_text, status,
                COALESCE(response_text, '') AS response_text,
                COALESCE(delivery_status, 'received') AS delivery_status,
                responded_at, created_at
         FROM congregation_questions
         WHERE idempotency_key = ? LIMIT 1`
      )
      .get(idemKey) as unknown as InteractionRow | undefined;
    if (dup) {
      return { row: dup, duplicate: true };
    }
  }

  const res = db
    .prepare(
      `INSERT INTO congregation_questions
       (author_label, question_text, status, response_text, delivery_status, idempotency_key, connect_session_id)
       VALUES (?, ?, 'pending', '', 'received', ?, ?)`
    )
    .run(authorLabel, questionText, idemKey, safeCleanText(input.connectSessionId || '', 64));

  const row = db
    .prepare(
      `SELECT id, author_label, question_text, status,
              COALESCE(response_text, '') AS response_text,
              COALESCE(delivery_status, 'received') AS delivery_status,
              responded_at, created_at
       FROM congregation_questions WHERE id = ?`
    )
    .get(Number(res.lastInsertRowid)) as unknown as InteractionRow;

  logPhase2Audit({
    actorRole: 'audience',
    action: 'audience_question_received',
    targetType: 'congregation_question',
    targetId: row.id,
    destination: 'connect_audience',
    status: 'received',
  });
  return { row, duplicate: false };
}

export function respondToAudienceInteraction(
  id: number,
  input: {
    responseText?: string;
    status?: 'pending' | 'approved' | 'answered' | 'dismissed';
    publishToConnect?: boolean;
  }
): InteractionRow | null {
  ensurePhase2Schema();
  const db = getDb();
  const existing = db.prepare('SELECT id, status, response_text, delivery_status FROM congregation_questions WHERE id = ?').get(id) as
    | { id: number; status: string; response_text: string; delivery_status: DeliveryStatus }
    | undefined;
  if (!existing) return null;

  const responseText =
    input.responseText !== undefined ? safeCleanText(input.responseText, 800) : existing.response_text || '';
  const status =
    input.status && ['pending', 'approved', 'answered', 'dismissed'].includes(input.status)
      ? input.status
      : responseText
      ? 'answered'
      : (existing.status as 'pending' | 'approved' | 'answered' | 'dismissed');
  const deliveryStatus: DeliveryStatus =
    input.publishToConnect === true
      ? 'published'
      : status === 'dismissed'
      ? 'draft'
      : existing.delivery_status || 'received';

  db.prepare(
    `UPDATE congregation_questions
     SET response_text = ?, status = ?, delivery_status = ?, responded_at = datetime('now')
     WHERE id = ?`
  ).run(responseText, status, deliveryStatus, id);

  logPhase2Audit({
    action: deliveryStatus === 'published' ? 'interaction_response_published' : 'interaction_moderated',
    targetType: 'congregation_question',
    targetId: id,
    destination: deliveryStatus === 'published' ? 'connect_audience' : 'operator',
    status: deliveryStatus,
  });

  return db
    .prepare(
      `SELECT id, author_label, question_text, status,
              COALESCE(response_text, '') AS response_text,
              COALESCE(delivery_status, 'received') AS delivery_status,
              responded_at, created_at
       FROM congregation_questions WHERE id = ?`
    )
    .get(id) as unknown as InteractionRow;
}

export function deleteAudienceInteraction(id: number): boolean {
  ensurePhase2Schema();
  const res = getDb().prepare('DELETE FROM congregation_questions WHERE id = ?').run(id);
  return Number(res.changes || 0) > 0;
}

// ============================================================================
// STANDALONE CONNECT IDENTITY SESSIONS (SEPARATE FROM STUDIO — AUDIENCE ONLY)
// ============================================================================

export function createConnectIdentitySession(input: {
  deviceKey: string;
  displayName?: string;
  preferredLang?: 'ar' | 'en';
  notificationsConsent?: boolean;
  qrToken?: string;
}) {
  ensurePhase2Schema();
  const deviceKey = safeCleanText(input.deviceKey, 80);
  if (!deviceKey || deviceKey.length < 8) {
    throw new Error('Valid deviceKey is required');
  }
  const displayName = safeCleanText(input.displayName || '', 60);
  const preferredLang = input.preferredLang === 'en' ? 'en' : 'ar';
  const consent = Boolean(input.notificationsConsent) ? 1 : 0;

  let qrTokenId: string | null = null;
  if (input.qrToken) {
    const check = validateQrAccessToken(input.qrToken, ['connect_audience'], { trackUse: true });
    if (!check.valid) {
      throw new Error(`Invalid Connect QR token (${check.reason || 'invalid'})`);
    }
    qrTokenId = check.token?.id || null;
  }

  const id = `cid_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const rawSessionToken = generateOpaqueToken();
  const tokenHash = hashToken(rawSessionToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();

  getDb()
    .prepare(
      `INSERT INTO connect_identity_sessions
       (id, device_key, display_name, preferred_lang, notifications_consent, role, token_hash, qr_token_id, expires_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, 'audience', ?, ?, ?, datetime('now'))`
    )
    .run(id, deviceKey, displayName, preferredLang, consent, tokenHash, qrTokenId, expiresAt);

  return {
    sessionId: id,
    sessionToken: rawSessionToken,
    role: 'audience' as const,
    displayName,
    preferredLang,
    notificationsConsent: Boolean(consent),
    expiresAt,
    accountProviderStatus: 'local_device_session' as const,
    externalAuthRequiredNote:
      'Optional full church-member accounts require configuring an external identity provider (e.g. Firebase Auth or OAuth).',
  };
}

export function validateConnectIdentityToken(rawToken: string | undefined) {
  ensurePhase2Schema();
  const clean = String(rawToken || '').trim();
  if (!clean || clean.length < 16) return null;
  const hash = hashToken(clean);
  const row = getDb()
    .prepare(
      `SELECT id, device_key, display_name, preferred_lang, notifications_consent, role, qr_token_id, expires_at, revoked_at
       FROM connect_identity_sessions
       WHERE token_hash = ? LIMIT 1`
    )
    .get(hash) as
    | {
        id: string;
        device_key: string;
        display_name: string;
        preferred_lang: string;
        notifications_consent: number;
        role: 'audience';
        qr_token_id: string | null;
        expires_at: string;
        revoked_at: string | null;
      }
    | undefined;
  if (!row || row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  return row;
}

export function revokeConnectIdentityToken(rawToken: string | undefined): boolean {
  ensurePhase2Schema();
  const clean = String(rawToken || '').trim();
  if (!clean) return false;
  const hash = hashToken(clean);
  const res = getDb()
    .prepare("UPDATE connect_identity_sessions SET revoked_at = datetime('now') WHERE token_hash = ? AND revoked_at IS NULL")
    .run(hash);
  return Number(res.changes || 0) > 0;
}

export function getPhase2SyncSummary() {
  ensurePhase2Schema();
  const db = getDb();
  const activeTokens = (
    db
      .prepare(
        "SELECT COUNT(*) AS c FROM qr_access_tokens WHERE revoked_at IS NULL AND datetime(expires_at) > datetime('now')"
      )
      .get() as { c: number }
  ).c;
  const publishedStage = (
    db.prepare("SELECT COUNT(*) AS c FROM stage_publications WHERE status = 'published'").get() as { c: number }
  ).c;
  const publishedConnect = (
    db.prepare('SELECT COUNT(*) AS c FROM connect_publications WHERE is_published = 1').get() as { c: number }
  ).c;
  const pendingQuestions = (
    db.prepare("SELECT COUNT(*) AS c FROM congregation_questions WHERE status = 'pending'").get() as { c: number }
  ).c;
  const activeConnectSessions = (
    db
      .prepare(
        "SELECT COUNT(*) AS c FROM connect_identity_sessions WHERE revoked_at IS NULL AND datetime(expires_at) > datetime('now')"
      )
      .get() as { c: number }
  ).c;

  return {
    churchName: getSetting('church_name', 'Churchly Sanctuary'),
    activeTokens,
    publishedStage,
    publishedConnect,
    pendingQuestions,
    activeConnectSessions,
    serverTime: new Date().toISOString(),
  };
}

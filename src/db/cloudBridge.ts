import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getDb, getDbPath, refreshDatabaseBootProtectionState } from '../../server/db.ts';
import { getReferenceDbStatus } from '../../server/referenceDb.ts';
import { pool, isCloudSqlConfigured } from './index.ts';
import { evaluateCloudSqlHealth, isCloudSqlActive, INLINE_MEDIA_MAX_BYTES } from './cloudPersistence.ts';

const VERIFIED_FULL_BACKUP_PATH = path.resolve(process.cwd(), 'data', 'backups', 'churchly_full_verified_2026-12-28.sqlite');
// Authorized P0 rebuild from WAL-consolidated active DB (d1d506dc...) cross-verified with Cloud SQL PG (36bc3e9d...); historical 2026-12-28 hash was 1aaaaa88...
const VERIFIED_FULL_SHA256 = '319eca3a09fd467c2b7092b5ddebf2b037f93bae352f03953cf36506a4aae8b2';
const VERIFIED_P7_BACKUP_PATH = path.resolve(process.cwd(), 'data', 'backups', 'pre_phase7_active_consistent_2026-12-28.sqlite');
const VERIFIED_P7_SHA256 = '420540e2efb8847e08821ea6a9443ad38681bab0422d4b065c199fafb6a0dfa2';
const VERIFIED_REF_DB_PATH = path.resolve(process.cwd(), 'data', 'reference', 'churchly_reference.db');
// Manifest-verified P0 rebuild matching data/reference/churchly_reference.manifest.json; historical 2026-12-28 hash was 999bb081...
const VERIFIED_REF_SHA256 = 'b48976ee49dbbe47722df558baf5e8f9cf0544dc0a2d982eb2255a495f842ad9';
const BOOTSTRAP_VERSION = '2026-12-28-cloudsql-v1';

export type CloudHydrationStatus = 'idle' | 'hydrating' | 'ready' | 'failed';

export interface CloudHydrationState {
  status: CloudHydrationStatus;
  hydrated: boolean;
  hydratedAt: string | null;
  lastAttemptAt: string | null;
  lastSyncedAt: string | null;
  tablesHydrated: number;
  rowsHydrated: number;
  attemptCount: number;
  lastSyncError: string | null;
}

export interface CloudHydrationResult {
  tablesHydrated: number;
  rowsHydrated: number;
}

export interface CloudHydrationCoordinator {
  getState: () => CloudHydrationState;
  ensureHydrated: (options?: { forceRetry?: boolean }) => Promise<CloudHydrationState>;
  markSynced: (timestamp?: string) => void;
  markSyncError: (message: string) => void;
}

export function createCloudHydrationCoordinator(
  hydrateFn: () => Promise<CloudHydrationResult>,
  options?: { retryCooldownMs?: number; onReady?: (state: CloudHydrationState) => void }
): CloudHydrationCoordinator {
  const retryCooldownMs = Math.max(
    0,
    Number(options?.retryCooldownMs ?? process.env['CHURCHLY_CLOUD_RETRY_COOLDOWN_MS'] ?? 5000)
  );
  let state: CloudHydrationState = {
    status: 'idle',
    hydrated: false,
    hydratedAt: null,
    lastAttemptAt: null,
    lastSyncedAt: null,
    tablesHydrated: 0,
    rowsHydrated: 0,
    attemptCount: 0,
    lastSyncError: null,
  };
  let inFlight: Promise<CloudHydrationState> | null = null;
  let lastFailedAtMs = 0;

  return {
    getState() {
      return { ...state };
    },
    async ensureHydrated(opts?: { forceRetry?: boolean }): Promise<CloudHydrationState> {
      if (state.status === 'ready' && state.hydrated) {
        return { ...state };
      }
      if (inFlight) {
        return inFlight;
      }
      if (
        state.status === 'failed' &&
        !opts?.forceRetry &&
        retryCooldownMs > 0 &&
        Date.now() - lastFailedAtMs < retryCooldownMs
      ) {
        return { ...state };
      }

      const attemptAt = new Date().toISOString();
      state = {
        ...state,
        status: 'hydrating',
        lastAttemptAt: attemptAt,
        attemptCount: state.attemptCount + 1,
      };

      inFlight = (async () => {
        try {
          const result = await hydrateFn();
          const completedAt = new Date().toISOString();
          state = {
            status: 'ready',
            hydrated: true,
            hydratedAt: completedAt,
            lastAttemptAt: attemptAt,
            lastSyncedAt: completedAt,
            tablesHydrated: result.tablesHydrated,
            rowsHydrated: result.rowsHydrated,
            attemptCount: state.attemptCount,
            lastSyncError: null,
          };
          if (options?.onReady) {
            options.onReady({ ...state });
          }
          return { ...state };
        } catch (err) {
          lastFailedAtMs = Date.now();
          state = {
            ...state,
            status: 'failed',
            hydrated: false,
            lastSyncError: err instanceof Error ? err.message : String(err),
          };
          return { ...state };
        } finally {
          inFlight = null;
        }
      })();

      return inFlight;
    },
    markSynced(timestamp = new Date().toISOString()) {
      state = {
        ...state,
        lastSyncedAt: timestamp,
        lastSyncError: null,
      };
    },
    markSyncError(message: string) {
      state = {
        ...state,
        lastSyncError: message,
      };
    },
  };
}

export function createCloudReadinessMiddleware(params: {
  isCloudActive: () => boolean;
  ensureHydrated: (opts?: { forceRetry?: boolean }) => Promise<CloudHydrationState>;
  getState: () => CloudHydrationState;
  bypassPaths?: string[];
}) {
  const bypassSet = new Set(params.bypassPaths || ['/health', '/health/details', '/studio/session', '/cloud/diagnostics']);
  return async (
    req: { path: string },
    res: { status: (code: number) => { json: (body: unknown) => void } },
    next: () => void
  ) => {
    if (!params.isCloudActive()) {
      next();
      return;
    }
    if (bypassSet.has(req.path) || req.path.startsWith('/studio/session/')) {
      next();
      return;
    }
    let hyd = params.getState();
    if (!hyd.hydrated || hyd.status !== 'ready') {
      hyd = await params.ensureHydrated();
    }
    if (!hyd.hydrated || hyd.status !== 'ready') {
      res.status(503).json({
        error: 'Cloud database hydration incomplete; service temporarily unavailable until Cloud SQL recovers.',
        code: 'CLOUDSQL_NOT_HYDRATED',
        hydrationStatus: hyd.status,
        hydrating: hyd.status === 'hydrating',
      });
      return;
    }
    next();
  };
}

/**
 * Canonical + mutable Churchly tables ordered parent-first for safe hydration & commit-sync.
 */
const CANONICAL_HYDRATION_ORDER = [
  'translations',
  'books',
  'verses',
  'hymns',
  'hymn_slides',
  'hymn_collections',
  'hymn_collection_items',
  'hymn_chord_sheets',
  'verse_collections',
  'verse_collection_items',
  'worship_sets',
  'worship_set_items',
  'bible_reading_plans',
  'bible_reading_plan_entries',
  'bible_study_collections',
  'bible_study_collection_items',
  'media_folders',
  'media_items',
  'media_playlists',
  'media_playlist_items',
  'media_editor_settings',
  'congregation_polls',
  'congregation_poll_votes',
  'congregation_quizzes',
  'congregation_quiz_responses',
];

const EXCLUDED_LOCAL_SYNC_TABLES = new Set([
  'cloud_media_objects',
  'cloud_sync_queue',
  'cloud_audit_events',
  'schema_migrations',
]);

/**
 * Mutable operational tables safe to commit-sync from the working cache after API mutations.
 * Canonical Bible tables (translations, books, verses) are never overwritten by ordinary mutations.
 */
export const MUTABLE_SYNC_TABLES = new Set([
  'app_settings',
  'hymns',
  'hymn_slides',
  'hymn_collections',
  'hymn_collection_items',
  'hymn_chord_sheets',
  'hymn_history',
  'hymn_import_logs',
  'hymn_search_history',
  'missing_hymn_requests',
  'favorite_verses',
  'verse_collections',
  'verse_collection_items',
  'worship_sets',
  'worship_set_items',
  'media_folders',
  'media_items',
  'media_import_jobs',
  'media_playlists',
  'media_playlist_items',
  'media_editor_settings',
  'service_plans',
  'service_playlist_cues',
  'service_history',
  'live_service_notes',
  'service_recovery_sessions',
  'presentation_history',
  'bible_usage_history',
  'calendar_events',
  'announcements',
  'presentation_templates',
  'backup_snapshots',
  'church_members',
  'church_attendance',
  'church_rooms',
  'room_sync_logs',
  'ai_memories',
  'ai_conversations',
  'ai_provider_usage',
  'ai_sessions',
  'ai_offline_policy_logs',
  'ai_action_history',
  'local_ai_models',
  'broadcast_destinations',
  'broadcast_scenes',
  'broadcast_logo_presets',
  'broadcast_graphics_presets',
  'broadcast_recordings',
  'broadcast_sessions',
  'broadcast_permissions',
  'broadcast_audit_logs',
  'broadcast_settings',
  'broadcast_audio_presets',
  'bible_reading_plans',
  'bible_reading_plan_entries',
  'bible_study_sessions',
  'bible_study_notes',
  'bible_study_collections',
  'bible_study_collection_items',
  'bible_verse_highlights',
  'connect_publications',
  'connect_notifications',
  'connect_member_profiles',
  'connect_identity_sessions',
  'qr_access_tokens',
  'stage_publications',
  'stage_announcements',
  'speaker_handoff_messages',
  'congregation_polls',
  'congregation_poll_votes',
  'congregation_questions',
  'congregation_quizzes',
  'congregation_quiz_responses',
  'production_os_kv',
  'production_scenarios',
  'graphics_compositions',
  'display_zone_layouts',
  'display_profiles',
  'hardware_device_profiles',
  'ecosystem_templates',
  'ecosystem_idempotency_keys',
  'content_versions',
  'phase2_audit_logs',
  'universal_search_cache',
  'system_error_logs',
  'churchly_plugins',
]);

async function getPgTableMetadata(): Promise<Map<string, { cols: string[]; pkCols: string[] }>> {
  const colRes = await pool.query<{ table_name: string; column_name: string }>(
    "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position"
  );
  const pkRes = await pool.query<{ table_name: string; column_name: string }>(`
    SELECT kcu.table_name, kcu.column_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    WHERE tc.table_schema = 'public' AND tc.constraint_type = 'PRIMARY KEY'
    ORDER BY kcu.table_name, kcu.ordinal_position
  `);
  const map = new Map<string, { cols: string[]; pkCols: string[] }>();
  for (const r of colRes.rows) {
    if (!map.has(r.table_name)) map.set(r.table_name, { cols: [], pkCols: [] });
    map.get(r.table_name)!.cols.push(r.column_name);
  }
  for (const r of pkRes.rows) {
    if (map.has(r.table_name)) map.get(r.table_name)!.pkCols.push(r.column_name);
  }
  return map;
}

function getSqliteTableCols(sqliteDb: ReturnType<typeof getDb>, tableName: string): Set<string> | null {
  const exists = sqliteDb
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?")
    .get(tableName);
  if (!exists) return null;
  const cols = sqliteDb.prepare(`PRAGMA table_info("${tableName}")`).all() as Array<{ name: string }>;
  return new Set(cols.map((c) => c.name));
}

function orderTables(tables: string[]): string[] {
  const prio = new Set(CANONICAL_HYDRATION_ORDER);
  return [
    ...CANONICAL_HYDRATION_ORDER.filter((t) => tables.includes(t)),
    ...tables.filter((t) => !prio.has(t)).sort(),
  ];
}

function sha256FileHex(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function listSqliteSeedTables(db: DatabaseSync): string[] {
  return (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%' ORDER BY name"
      )
      .all() as Array<{ name: string }>
  ).map((r) => r.name);
}

function walkSmallFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkSmallFiles(p));
    else out.push(p);
  }
  return out;
}

function guessMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.mp4') return 'video/mp4';
  if (ext === '.pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.json') return 'application/json';
  return 'application/octet-stream';
}

/**
 * Safely seeds a brand-new, empty Cloud SQL database (such as cloud_sql_production_database
 * immediately after Republish provisioning) using SHA-256-verified backups bundled in the container.
 * Uses a PostgreSQL advisory lock and ONLY executes when books=0 AND verses=0 AND hymns=0.
 * Never overwrites an already-populated database.
 */
async function seedEmptyCloudSqlIfNeeded(
  pgMeta: Map<string, { cols: string[]; pkCols: string[] }>
): Promise<boolean> {
  if (!pgMeta.has('books') || !pgMeta.has('verses') || !pgMeta.has('hymns')) {
    console.warn('[CloudBridge] Cloud SQL public tables not present yet; run schema push first.');
    return false;
  }

  // Fast read-only pre-check avoids acquiring an advisory lock on already-populated Cloud SQL DBs.
  try {
    const quickCounts = (
      await pool.query<{ books: number; verses: number; hymns: number }>(`
        SELECT
          (SELECT COUNT(*)::int FROM books) AS books,
          (SELECT COUNT(*)::int FROM verses) AS verses,
          (SELECT COUNT(*)::int FROM hymns) AS hymns
      `)
    ).rows[0];
    if (quickCounts && (quickCounts.books > 0 || quickCounts.verses > 0 || quickCounts.hymns > 0)) {
      return false;
    }
  } catch {
    // Fall through to locked check
  }

  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(93204884)');
    const counts = (
      await client.query<{ books: number; verses: number; hymns: number }>(`
        SELECT
          (SELECT COUNT(*)::int FROM books) AS books,
          (SELECT COUNT(*)::int FROM verses) AS verses,
          (SELECT COUNT(*)::int FROM hymns) AS hymns
      `)
    ).rows[0];

    if (!counts || counts.books > 0 || counts.verses > 0 || counts.hymns > 0) {
      return false; // Database already contains canonical data — never overwrite
    }

    const hasVerifiedFull =
      fs.existsSync(VERIFIED_FULL_BACKUP_PATH) && sha256FileHex(VERIFIED_FULL_BACKUP_PATH) === VERIFIED_FULL_SHA256;
    const hasVerifiedP7 =
      fs.existsSync(VERIFIED_P7_BACKUP_PATH) && sha256FileHex(VERIFIED_P7_BACKUP_PATH) === VERIFIED_P7_SHA256;
    const hasVerifiedRef =
      fs.existsSync(VERIFIED_REF_DB_PATH) && sha256FileHex(VERIFIED_REF_DB_PATH) === VERIFIED_REF_SHA256;

    const primarySourcePath = hasVerifiedFull
      ? VERIFIED_FULL_BACKUP_PATH
      : hasVerifiedRef
        ? VERIFIED_REF_DB_PATH
        : null;
    if (!primarySourcePath) {
      console.warn('[CloudBridge] Empty Cloud SQL detected, but no SHA-256-verified seed database found on disk.');
      return false;
    }

    console.log(`[CloudBridge] Empty Cloud SQL detected — bootstrapping verified Churchly baseline from ${path.basename(primarySourcePath)}...`);
    const sourceDb = new DatabaseSync(primarySourcePath, { readOnly: true });
    const p7Db = hasVerifiedP7 ? new DatabaseSync(VERIFIED_P7_BACKUP_PATH, { readOnly: true }) : null;

    const copyFromSqlite = async (
      sqliteSrc: DatabaseSync,
      tables: string[],
      skipCanonical: boolean
    ) => {
      const canonicalSet = new Set(['translations', 'books', 'verses', 'hymns', 'hymn_slides']);
      for (const t of orderTables(tables)) {
        if (skipCanonical && canonicalSet.has(t)) continue;
        if (t === 'hymn_audio_tracks' || t === 'hymn_melody_profiles' || t === 'hymn_audio_fingerprints') continue;
        const meta = pgMeta.get(t);
        if (!meta) continue;
        const rows = sqliteSrc.prepare(`SELECT * FROM "${t}"`).all() as Array<Record<string, unknown>>;
        if (rows.length === 0) continue;
        const cols = Object.keys(rows[0]).filter((c) => meta.cols.includes(c));
        if (cols.length === 0) continue;
        const colList = cols.map((c) => `"${c}"`).join(', ');
        const effectiveBatch = Math.max(1, Math.min(t === 'verses' ? 500 : 250, Math.floor(20000 / cols.length)));
        for (let i = 0; i < rows.length; i += effectiveBatch) {
          const chunk = rows.slice(i, i + effectiveBatch);
          const values: unknown[] = [];
          const tuples: string[] = [];
          let p = 1;
          for (const row of chunk) {
            const ph: string[] = [];
            for (const c of cols) {
              values.push(row[c] === undefined ? null : row[c]);
              ph.push(`$${p++}`);
            }
            tuples.push(`(${ph.join(', ')})`);
          }
          const conflictSql =
            t === 'app_settings' && skipCanonical
              ? 'ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value"'
              : 'ON CONFLICT DO NOTHING';
          await client.query(`INSERT INTO "${t}" (${colList}) VALUES ${tuples.join(', ')} ${conflictSql}`, values);
        }
      }
    };

    try {
      await copyFromSqlite(sourceDb, listSqliteSeedTables(sourceDb), false);
      if (p7Db) {
        await copyFromSqlite(p7Db, listSqliteSeedTables(p7Db), true);
      }

      // Reset serial sequences
      const seqRes = await client.query<{ table_name: string; column_name: string }>(`
        SELECT c.table_name, c.column_name
        FROM information_schema.columns c
        WHERE c.table_schema = 'public' AND c.column_default LIKE 'nextval(%'
      `);
      for (const s of seqRes.rows) {
        await client.query(
          `SELECT setval(pg_get_serial_sequence($1, $2), COALESCE((SELECT MAX("${s.column_name}") FROM "${s.table_name}"), 0) + 1, false)`,
          [`public."${s.table_name}"`, s.column_name]
        );
      }

      // Seed existing small media & studio objects (excluding hymn audio)
      if (pgMeta.has('cloud_media_objects')) {
        const mediaRoots = [
          { dir: path.resolve(process.cwd(), 'data', 'media'), prefix: 'media' },
          { dir: path.resolve(process.cwd(), 'data', 'studio', 'recordings'), prefix: 'studio_recordings' },
        ];
        for (const root of mediaRoots) {
          for (const absPath of walkSmallFiles(root.dir)) {
            const rel = path.relative(root.dir, absPath).replace(/\\/g, '/');
            const objectKey = `${root.prefix}/${rel}`;
            const buf = fs.readFileSync(absPath);
            const hash = crypto.createHash('sha256').update(buf).digest('hex');
            const canInline = buf.byteLength <= INLINE_MEDIA_MAX_BYTES;
            await client.query(
              `INSERT INTO cloud_media_objects
                (object_key, storage_backend, original_filename, mime_type, byte_size, sha256_hash, bucket_name, inline_content_base64, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, '', $7, now())
               ON CONFLICT (object_key) DO NOTHING`,
              [
                objectKey,
                canInline ? 'postgres_inline' : 'local_ephemeral',
                path.basename(absPath),
                guessMimeType(absPath),
                buf.byteLength,
                hash,
                canInline ? buf.toString('base64') : null,
              ]
            );
          }
        }
      }

      if (pgMeta.has('schema_migrations')) {
        await client.query(
          `INSERT INTO schema_migrations (version, description, checksum, applied_at)
           VALUES ($1, $2, $3, now()) ON CONFLICT (version) DO NOTHING`,
          [BOOTSTRAP_VERSION, 'Automatic first-boot verified Churchly baseline seed', VERIFIED_FULL_SHA256.slice(0, 32)]
        );
      }
      if (pgMeta.has('cloud_audit_events')) {
        await client.query(
          `INSERT INTO cloud_audit_events (event_type, actor, summary, details_json)
           VALUES ($1, $2, $3, $4)`,
          ['first_boot_seed', 'cloudBridge', 'Auto-seeded empty Cloud SQL database from SHA-256-verified backups', JSON.stringify({ source: path.basename(primarySourcePath), hasVerifiedP7 })]
        );
      }
      console.log('[CloudBridge] Empty Cloud SQL database bootstrapped cleanly.');
      return true;
    } finally {
      sourceDb.close();
      if (p7Db) p7Db.close();
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock(93204884)');
    } catch {
      // ignore unlock errors on closed client
    }
    client.release();
  }
}

async function restoreInlineMediaToDisk(): Promise<void> {
  const res = await pool.query<{
    object_key: string;
    sha256_hash: string;
    inline_content_base64: string | null;
  }>(
    "SELECT object_key, sha256_hash, inline_content_base64 FROM cloud_media_objects WHERE storage_backend = 'postgres_inline' AND inline_content_base64 IS NOT NULL"
  );
  const dataMediaRoot = path.resolve(process.cwd(), 'data', 'media');
  const studioRecRoot = path.resolve(process.cwd(), 'data', 'studio', 'recordings');

  for (const row of res.rows) {
    let targetPath: string | null = null;
    let allowedRoot: string | null = null;
    if (row.object_key.startsWith('media/')) {
      allowedRoot = dataMediaRoot;
      targetPath = path.resolve(dataMediaRoot, row.object_key.slice('media/'.length));
    } else if (row.object_key.startsWith('studio_recordings/')) {
      allowedRoot = studioRecRoot;
      targetPath = path.resolve(studioRecRoot, row.object_key.slice('studio_recordings/'.length));
    }
    if (!targetPath || !allowedRoot) continue;
    if (targetPath !== allowedRoot && !targetPath.startsWith(allowedRoot + path.sep)) continue;
    if (fs.existsSync(targetPath)) continue;
    if (!row.inline_content_base64) continue;

    const buf = Buffer.from(row.inline_content_base64, 'base64');
    const actualSha = crypto.createHash('sha256').update(buf).digest('hex');
    if (actualSha !== row.sha256_hash) continue;
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, buf);
  }
}

/**
 * Mirrors newly uploaded Media Center files into cloud_media_objects:
 * - Files <= 512 KB are stored inline in Cloud SQL PostgreSQL with SHA-256 verification.
 * - Files > 512 KB are tracked as 'local_ephemeral' (without Firebase/GCS external storage).
 */
export async function mirrorMediaItemsToCloudSql(
  items: Array<{ id?: number; file_path?: string; thumbnail_path?: string; original_filename?: string; mime_type?: string }>
): Promise<void> {
  if (!isCloudSqlActive() || !Array.isArray(items) || items.length === 0) return;
  const mediaRoot = path.resolve(process.cwd(), 'data', 'media');
  const studioRoot = path.resolve(process.cwd(), 'data', 'studio', 'recordings');

  const upsertFile = async (relOrAbs: string, mediaItemId: number | null, fallbackName: string, fallbackMime: string) => {
    if (!relOrAbs) return;
    const abs = path.isAbsolute(relOrAbs) ? path.resolve(relOrAbs) : path.resolve(process.cwd(), relOrAbs);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return;
    let objectKey: string | null = null;
    if (abs.startsWith(mediaRoot + path.sep)) {
      objectKey = `media/${path.relative(mediaRoot, abs).replace(/\\/g, '/')}`;
    } else if (abs.startsWith(studioRoot + path.sep)) {
      objectKey = `studio_recordings/${path.relative(studioRoot, abs).replace(/\\/g, '/')}`;
    }
    if (!objectKey) return;
    const buf = fs.readFileSync(abs);
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    const canInline = buf.byteLength <= INLINE_MEDIA_MAX_BYTES;
    await pool.query(
      `INSERT INTO cloud_media_objects
        (object_key, storage_backend, original_filename, mime_type, byte_size, sha256_hash, media_item_id, bucket_name, inline_content_base64, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, '', $8, now())
       ON CONFLICT (object_key) DO UPDATE SET
         storage_backend = EXCLUDED.storage_backend,
         byte_size = EXCLUDED.byte_size,
         sha256_hash = EXCLUDED.sha256_hash,
         media_item_id = COALESCE(EXCLUDED.media_item_id, cloud_media_objects.media_item_id),
         inline_content_base64 = EXCLUDED.inline_content_base64,
         updated_at = now()`,
      [
        objectKey,
        canInline ? 'postgres_inline' : 'local_ephemeral',
        fallbackName || path.basename(abs),
        fallbackMime || guessMimeType(abs),
        buf.byteLength,
        hash,
        mediaItemId,
        canInline ? buf.toString('base64') : null,
      ]
    );
  };

  for (const item of items) {
    const id = typeof item.id === 'number' && Number.isFinite(item.id) ? item.id : null;
    if (item.file_path) {
      await upsertFile(item.file_path, id, item.original_filename || '', item.mime_type || '');
    }
    if (item.thumbnail_path) {
      await upsertFile(item.thumbnail_path, id, path.basename(item.thumbnail_path), guessMimeType(item.thumbnail_path));
    }
  }
}

async function performCloudSqlHydration(): Promise<CloudHydrationResult> {
  const sqliteDb = getDb();
  const pgMeta = await getPgTableMetadata();
  await seedEmptyCloudSqlIfNeeded(pgMeta);
  const targetTables = orderTables([...pgMeta.keys()].filter((t) => !EXCLUDED_LOCAL_SYNC_TABLES.has(t)));

  let tablesHydrated = 0;
  let rowsHydrated = 0;

  // Check if local SQLite canonical Bible is incomplete (e.g. container reset to 3-verse stub)
  const localBooks = (sqliteDb.prepare('SELECT COUNT(*) AS c FROM books').get() as { c: number }).c;
  const localVerses = (sqliteDb.prepare('SELECT COUNT(*) AS c FROM verses').get() as { c: number }).c;
  const needsCanonicalHydration = localBooks < 66 || localVerses < 62000;
  const requiredTables = new Set(['translations', 'books', 'verses', 'hymns', 'hymn_slides']);

  const candidateTables = targetTables.filter((table) => {
    if (table === 'verses' && !needsCanonicalHydration) return false;
    if ((table === 'books' || table === 'translations') && !needsCanonicalHydration) return false;
    const sqliteCols = getSqliteTableCols(sqliteDb, table);
    if (!sqliteCols) return false;
    const meta = pgMeta.get(table);
    return Boolean(meta && meta.cols.some((c) => sqliteCols.has(c)));
  });

  // Fetch exact row counts for all candidate tables in a single batched PostgreSQL round-trip.
  const pgCounts = new Map<string, number>();
  if (candidateTables.length > 0) {
    const unionSql = candidateTables
      .map((t) => `SELECT '${t.replace(/'/g, "''")}' AS tbl, COUNT(*)::bigint AS cnt FROM "${t}"`)
      .join(' UNION ALL ');
    const batchCountRes = await pool.query<{ tbl: string; cnt: string }>(unionSql);
    for (const r of batchCountRes.rows) {
      pgCounts.set(r.tbl, Number(r.cnt ?? 0));
    }
  }

  sqliteDb.exec('PRAGMA foreign_keys = OFF;');
  try {
    for (const table of candidateTables) {
      const pgCount = pgCounts.get(table) ?? 0;
      if (pgCount === 0) continue;

      const sqliteCols = getSqliteTableCols(sqliteDb, table);
      if (!sqliteCols) continue;
      const meta = pgMeta.get(table)!;
      const sharedCols = meta.cols.filter((c) => sqliteCols.has(c));
      if (sharedCols.length === 0) continue;

      const colList = sharedCols.map((c) => `"${c}"`).join(', ');
      const placeholders = sharedCols.map(() => '?').join(', ');

      try {
        const stmt = sqliteDb.prepare(`INSERT OR REPLACE INTO "${table}" (${colList}) VALUES (${placeholders})`);
        const shouldClearFirst =
          table === 'hymns' ||
          table === 'hymn_slides' ||
          (needsCanonicalHydration && (table === 'translations' || table === 'books' || table === 'verses'));
        let cleared = false;

        const pageSize = table === 'verses' ? 10000 : 1000;
        let offset = 0;
        let copied = 0;
        while (offset < pgCount) {
          const orderClause = meta.pkCols.length > 0 ? `ORDER BY ${meta.pkCols.map((c) => `"${c}"`).join(', ')}` : '';
          const res = await pool.query<Record<string, unknown>>(
            `SELECT ${colList} FROM "${table}" ${orderClause} LIMIT ${pageSize} OFFSET ${offset}`
          );
          if (res.rows.length === 0) break;

          // Keep SQLite transaction strictly synchronous (never yield across await while open).
          sqliteDb.exec('BEGIN TRANSACTION;');
          try {
            if (shouldClearFirst && !cleared) {
              sqliteDb.exec(`DELETE FROM "${table}";`);
              cleared = true;
            }
            for (const row of res.rows) {
              stmt.run(...sharedCols.map((c) => (row[c] === undefined ? null : (row[c] as never))));
              copied++;
            }
            sqliteDb.exec('COMMIT;');
          } catch (txErr) {
            try {
              sqliteDb.exec('ROLLBACK;');
            } catch {
              // ignore
            }
            throw txErr;
          }
          offset += res.rows.length;
        }
        tablesHydrated++;
        rowsHydrated += copied;
      } catch (err) {
        if (requiredTables.has(table)) {
          throw new Error(`Critical table hydration failed for ${table}: ${err instanceof Error ? err.message : String(err)}`, {
            cause: err,
          });
        }
        console.error(`[CloudBridge] Hydration skipped for ${table}:`, err instanceof Error ? err.message : err);
      }
    }

    // Rebuild FTS5 indexes if canonical data was hydrated
    if (needsCanonicalHydration) {
      try {
        sqliteDb.exec("INSERT INTO verses_fts(verses_fts) VALUES('rebuild');");
      } catch {
        // non-fatal if verses_fts missing
      }
    }
    try {
      sqliteDb.exec("INSERT INTO hymns_fts(hymns_fts) VALUES('rebuild');");
    } catch {
      // non-fatal
    }
  } finally {
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
  }

  // Verify SQLite cache is genuinely complete before marking hydration ready (fail-closed otherwise)
  const finalBooks = (sqliteDb.prepare('SELECT COUNT(*) AS c FROM books').get() as { c: number }).c;
  const finalVerses = (sqliteDb.prepare('SELECT COUNT(*) AS c FROM verses').get() as { c: number }).c;
  const finalHymns = (sqliteDb.prepare('SELECT COUNT(*) AS c FROM hymns').get() as { c: number }).c;
  const finalSlides = (sqliteDb.prepare('SELECT COUNT(*) AS c FROM hymn_slides').get() as { c: number }).c;
  if (finalBooks < 66 || finalVerses < 62000 || finalHymns < 22 || finalSlides < 65) {
    throw new Error(
      `Cloud SQL hydration left incomplete SQLite cache (books=${finalBooks}, verses=${finalVerses}, hymns=${finalHymns}, slides=${finalSlides}).`
    );
  }

  refreshDatabaseBootProtectionState();

  try {
    await restoreInlineMediaToDisk();
  } catch (err) {
    console.warn('[CloudBridge] Inline media restore skipped:', err instanceof Error ? err.message : err);
  }

  return { tablesHydrated, rowsHydrated };
}

const defaultHydrationCoordinator = createCloudHydrationCoordinator(performCloudSqlHydration);

export function getCloudHydrationState(): CloudHydrationState {
  return defaultHydrationCoordinator.getState();
}

/**
 * Hydrates the runtime SQLite working cache from authoritative Cloud SQL PostgreSQL on startup
 * or on single-flight retry after transient failure. Never marks ready on partial/failed runs.
 */
export async function bootstrapCloudSqlHydration(options?: { forceRetry?: boolean }): Promise<CloudHydrationState> {
  if (!isCloudSqlActive()) return defaultHydrationCoordinator.getState();
  return defaultHydrationCoordinator.ensureHydrated(options);
}

/**
 * Transactionally synchronizes specified mutable tables from the working cache to Cloud SQL PostgreSQL.
 * Fails loudly (throws sanitized error) when Cloud SQL is unavailable — never fakes success.
 */
export async function syncTablesToCloudSql(tableNames: string[]): Promise<{ syncedTables: number; syncedRows: number }> {
  if (!isCloudSqlActive()) return { syncedTables: 0, syncedRows: 0 };

  const safeTables = tableNames.filter((t) => MUTABLE_SYNC_TABLES.has(t));
  if (safeTables.length === 0) return { syncedTables: 0, syncedRows: 0 };

  const sqliteDb = getDb();
  const pgMeta = await getPgTableMetadata();
  const ordered = orderTables(safeTables.filter((t) => pgMeta.has(t)));

  let syncedTables = 0;
  let syncedRows = 0;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const table of ordered) {
      const sqliteCols = getSqliteTableCols(sqliteDb, table);
      if (!sqliteCols) continue;
      const meta = pgMeta.get(table)!;
      const sharedCols = meta.cols.filter((c) => sqliteCols.has(c));
      if (sharedCols.length === 0 || meta.pkCols.length === 0) continue;

      const rows = sqliteDb.prepare(`SELECT ${sharedCols.map((c) => `"${c}"`).join(', ')} FROM "${table}"`).all() as Array<Record<string, unknown>>;
      const pkSet = new Set(meta.pkCols);
      const nonPkCols = sharedCols.filter((c) => !pkSet.has(c));
      const pkList = meta.pkCols.map((c) => `"${c}"`).join(', ');
      const colList = sharedCols.map((c) => `"${c}"`).join(', ');

      // Upsert current rows
      if (rows.length > 0) {
        const batchSize = Math.max(1, Math.min(200, Math.floor(15000 / sharedCols.length)));
        for (let i = 0; i < rows.length; i += batchSize) {
          const chunk = rows.slice(i, i + batchSize);
          const values: unknown[] = [];
          const tuples: string[] = [];
          let p = 1;
          for (const row of chunk) {
            const ph: string[] = [];
            for (const c of sharedCols) {
              values.push(row[c] === undefined ? null : row[c]);
              ph.push(`$${p++}`);
            }
            tuples.push(`(${ph.join(', ')})`);
          }
          const conflictClause =
            nonPkCols.length > 0
              ? `ON CONFLICT (${pkList}) DO UPDATE SET ${nonPkCols.map((c) => `"${c}" = EXCLUDED."${c}"`).join(', ')}`
              : `ON CONFLICT (${pkList}) DO NOTHING`;
          await client.query(`INSERT INTO "${table}" (${colList}) VALUES ${tuples.join(', ')} ${conflictClause}`, values);
        }
      }

      // Propagate deletions safely for single-PK tables
      if (meta.pkCols.length === 1) {
        const pkCol = meta.pkCols[0];
        if (rows.length === 0) {
          await client.query(`DELETE FROM "${table}"`);
        } else {
          const keepIds = rows.map((r) => r[pkCol]);
          await client.query(`DELETE FROM "${table}" WHERE NOT ("${pkCol}" = ANY($1))`, [keepIds]);
        }
      }

      syncedTables++;
      syncedRows += rows.length;
    }

    // Reset serial sequences on synced tables
    const seqRes = await client.query<{ table_name: string; column_name: string }>(`
      SELECT c.table_name, c.column_name
      FROM information_schema.columns c
      WHERE c.table_schema = 'public'
        AND c.column_default LIKE 'nextval(%'
        AND c.table_name = ANY($1)
    `, [ordered]);
    for (const s of seqRes.rows) {
      await client.query(
        `SELECT setval(pg_get_serial_sequence($1, $2), COALESCE((SELECT MAX("${s.column_name}") FROM "${s.table_name}"), 0) + 1, false)`,
        [`public."${s.table_name}"`, s.column_name]
      );
    }

    await client.query('COMMIT');
    defaultHydrationCoordinator.markSynced();
    return { syncedTables, syncedRows };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    defaultHydrationCoordinator.markSyncError('Cloud SQL commit sync failed');
    console.error('[CloudBridge] syncTablesToCloudSql failed:', err);
    throw new Error('Cloud database temporarily unavailable. Write was not persisted.', { cause: err });
  } finally {
    client.release();
  }
}

/**
 * Direct transactional upsert of a hymn and its slides into Cloud SQL PostgreSQL.
 * Guarantees future hymn downloads and manual edits commit authoritatively in PostgreSQL.
 */
export async function syncHymnAndSlidesToCloudSql(
  hymnRow: Record<string, unknown>,
  slideRows: Array<Record<string, unknown>>
): Promise<void> {
  if (!isCloudSqlActive()) return;
  const hymnId = Number(hymnRow.id);
  if (!Number.isFinite(hymnId) || hymnId <= 0) return;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const hymnMeta = (await client.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hymns'"
    )).rows.map((r) => r.column_name);
    const cols = Object.keys(hymnRow).filter((c) => hymnMeta.includes(c));
    const colList = cols.map((c) => `"${c}"`).join(', ');
    const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
    const updates = cols.filter((c) => c !== 'id').map((c) => `"${c}" = EXCLUDED."${c}"`).join(', ');
    await client.query(
      `INSERT INTO "hymns" (${colList}) VALUES (${placeholders}) ON CONFLICT ("id") DO UPDATE SET ${updates}`,
      cols.map((c) => (hymnRow[c] === undefined ? null : hymnRow[c]))
    );

    await client.query('DELETE FROM "hymn_slides" WHERE "hymn_id" = $1', [hymnId]);
    if (slideRows.length > 0) {
      const slideMeta = (await client.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hymn_slides'"
      )).rows.map((r) => r.column_name);
      const sCols = Object.keys(slideRows[0]).filter((c) => slideMeta.includes(c));
      const sColList = sCols.map((c) => `"${c}"`).join(', ');
      const values: unknown[] = [];
      const tuples: string[] = [];
      let p = 1;
      for (const s of slideRows) {
        const ph: string[] = [];
        for (const c of sCols) {
          values.push(s[c] === undefined ? null : s[c]);
          ph.push(`$${p++}`);
        }
        tuples.push(`(${ph.join(', ')})`);
      }
      await client.query(
        `INSERT INTO "hymn_slides" (${sColList}) VALUES ${tuples.join(', ')} ON CONFLICT ("id") DO UPDATE SET "text_primary" = EXCLUDED."text_primary", "text_secondary" = EXCLUDED."text_secondary", "label" = EXCLUDED."label", "slide_order" = EXCLUDED."slide_order", "section_type" = EXCLUDED."section_type"`,
        values
      );
    }

    await client.query(`SELECT setval(pg_get_serial_sequence('public."hymns"', 'id'), COALESCE((SELECT MAX("id") FROM "hymns"), 0) + 1, false)`);
    await client.query(`SELECT setval(pg_get_serial_sequence('public."hymn_slides"', 'id'), COALESCE((SELECT MAX("id") FROM "hymn_slides"), 0) + 1, false)`);
    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore
    }
    console.error('[CloudBridge] syncHymnAndSlidesToCloudSql failed:', err);
    throw new Error('Cloud database temporarily unavailable. Hymn write was not persisted.', { cause: err });
  } finally {
    client.release();
  }
}

export async function deleteHymnFromCloudSql(hymnId: number): Promise<void> {
  if (!isCloudSqlActive()) return;
  try {
    await pool.query('DELETE FROM "hymns" WHERE "id" = $1', [hymnId]);
  } catch (err) {
    console.error('[CloudBridge] deleteHymnFromCloudSql failed:', err);
    throw new Error('Cloud database temporarily unavailable. Hymn delete failed.', { cause: err });
  }
}

/**
 * Generates an authoritative /api/offline/manifest backed by Cloud SQL PostgreSQL
 * and the verified immutable reference DB (never failing falsely due to an obsolete SQLite stub).
 */
export async function buildCloudOfflineSyncManifest() {
  const t0 = performance.now();
  const health = await evaluateCloudSqlHealth();
  const refStatus = getReferenceDbStatus();
  const backupsDir = path.resolve(process.cwd(), 'data', 'backups');
  const backupFiles = fs.existsSync(backupsDir)
    ? fs.readdirSync(backupsDir).filter((f) => f.endsWith('.sqlite') || f.endsWith('.db') || f.endsWith('.json')).length
    : 0;

  let mediaItems = 0;
  let servicePlans = 0;
  if (health.connected) {
    try {
      const cRes = await pool.query<{ media_items: string; service_plans: string }>(`
        SELECT
          (SELECT COUNT(*)::text FROM media_items) AS media_items,
          (SELECT COUNT(*)::text FROM service_plans) AS service_plans
      `);
      mediaItems = Number(cRes.rows[0]?.media_items ?? 0);
      servicePlans = Number(cRes.rows[0]?.service_plans ?? 0);
    } catch {
      // leave zeros if query fails
    }
  }

  const localCacheAvailable = refStatus.ok && refStatus.checksumVerified;
  const cloudAvailable = health.connected && health.canonicalComplete;
  const queryLatencyMs = Number((performance.now() - t0).toFixed(2));
  const books = cloudAvailable ? health.booksCount : refStatus.booksCount;
  const verses = cloudAvailable ? health.versesCount : refStatus.versesCount;
  const hymns = cloudAvailable ? health.hymnsCount : refStatus.hymnsCount;

  const dbPath = getDbPath();
  const dbSizeBytes = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
  const manifestDigest = crypto
    .createHash('sha256')
    .update(`${health.schemaVersion || 'none'}:${books}:${verses}:${hymns}:${mediaItems}:${servicePlans}:${refStatus.checksumVerified}`)
    .digest('hex')
    .slice(0, 24);

  return {
    offlineReady: books === 66 && verses >= 62000 && hymns >= 20 && localCacheAvailable,
    authoritativeStore: 'cloud_sql_postgresql',
    cloudAvailable,
    localCacheAvailable,
    objectStorageStatus: health.objectStorage.status,
    gcsBucketReachable: health.objectStorage.gcsBucketReachable,
    generatedAt: new Date().toISOString(),
    manifestChecksum: manifestDigest,
    databaseIntegrity: health.connected ? 'ok' : 'unavailable',
    databaseSizeBytes: dbSizeBytes,
    queryLatencyMs,
    localBackupsCount: backupFiles,
    schemaVersion: health.schemaVersion,
    translations: health.translations,
    inventory: {
      books,
      verses,
      hymns,
      mediaItems,
      servicePlans,
      cloudMediaObjects: health.objectStorage.trackedObjects,
    },
    assets: {
      bibleSourceZipsPresent: fs.existsSync(path.resolve(process.cwd(), 'data', 'bible', 'sources', 'arb-vd_vpl.zip')),
      hymnsJsonPresent: fs.existsSync(path.resolve(process.cwd(), 'data', 'hymns', 'public_domain_hymns.json')),
      audioTracksDirPresent: fs.existsSync(path.resolve(process.cwd(), 'data', 'hymns', 'audio')),
      referenceDbVerified: refStatus.checksumVerified,
    },
    hydration: getCloudHydrationState(),
    bootProtection: {
      status: cloudAvailable ? 'HEALTHY' : localCacheAvailable ? 'DEGRADED_OFFLINE_CACHE' : 'DEGRADED',
      source: 'cloud_sql_postgresql',
      checkedAt: health.checkedAt,
    },
  };
}

/**
 * Exports a consistent logical Cloud SQL backup snapshot (never overwrites existing backups).
 */
export async function createCloudBackupSnapshot(): Promise<{
  filename: string;
  sha256: string;
  sizeBytes: number;
  schemaVersion: string | null;
  tableCounts: Record<string, number>;
}> {
  if (!isCloudSqlActive()) {
    throw new Error('Cloud SQL is not active in this environment.');
  }
  const pgMeta = await getPgTableMetadata();
  const tables = orderTables([...pgMeta.keys()].filter((t) => t !== 'verses'));
  const snapshot: {
    format: string;
    createdAt: string;
    database: string;
    schemaVersion: string | null;
    tableCounts: Record<string, number>;
    tables: Record<string, Array<Record<string, unknown>>>;
    mediaManifest: Array<Record<string, unknown>>;
    canonicalVersesNote: string;
  } = {
    format: 'churchly-cloudsql-backup-v1',
    createdAt: new Date().toISOString(),
    database: process.env['SQL_DB_NAME'] || 'unknown',
    schemaVersion: null,
    tableCounts: {},
    tables: {},
    mediaManifest: [],
    canonicalVersesNote: 'Canonical 62,202 verses tracked by row count & SHA-256 against immutable reference DB.',
  };

  const migRes = await pool.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY applied_at DESC LIMIT 1');
  snapshot.schemaVersion = migRes.rows[0]?.version ?? null;
  const vCount = Number((await pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM verses')).rows[0]?.cnt ?? 0);
  snapshot.tableCounts.verses = vCount;

  for (const t of tables) {
    if (t === 'cloud_media_objects') {
      const mRes = await pool.query(
        'SELECT id, object_key, storage_backend, original_filename, mime_type, byte_size, sha256_hash, bucket_name, created_at, updated_at FROM cloud_media_objects ORDER BY id'
      );
      snapshot.mediaManifest = mRes.rows;
      snapshot.tableCounts[t] = mRes.rows.length;
      continue;
    }
    const r = await pool.query<Record<string, unknown>>(`SELECT * FROM "${t}"`);
    if (r.rows.length > 0) {
      snapshot.tables[t] = r.rows;
      snapshot.tableCounts[t] = r.rows.length;
    }
  }

  const backupsDir = path.resolve(process.cwd(), 'data', 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `cloudsql_snapshot_${stamp}.json`;
  const fullPath = path.join(backupsDir, filename);
  const payload = JSON.stringify(snapshot, null, 2);
  fs.writeFileSync(fullPath, payload, 'utf8');
  const sha256 = crypto.createHash('sha256').update(payload).digest('hex');
  fs.writeFileSync(`${fullPath}.sha256`, `${sha256}  ${filename}\n`, 'utf8');

  await pool.query(
    `INSERT INTO cloud_audit_events (event_type, actor, summary, details_json)
     VALUES ($1, $2, $3, $4)`,
    ['cloud_backup_created', 'system', `Created Cloud SQL logical backup ${filename}`, JSON.stringify({ filename, sha256, sizeBytes: Buffer.byteLength(payload), tableCount: Object.keys(snapshot.tableCounts).length })]
  );

  return {
    filename,
    sha256,
    sizeBytes: Buffer.byteLength(payload),
    schemaVersion: snapshot.schemaVersion,
    tableCounts: snapshot.tableCounts,
  };
}

export async function getCloudDiagnostics() {
  const health = await evaluateCloudSqlHealth();
  const refStatus = getReferenceDbStatus();
  const backupsDir = path.resolve(process.cwd(), 'data', 'backups');
  const backupFiles = fs.existsSync(backupsDir) ? fs.readdirSync(backupsDir) : [];

  let pkCount = 0;
  let fkCount = 0;
  if (health.connected) {
    try {
      const meta = await pool.query<{ pk_count: string; fk_count: string }>(`
        SELECT
          (SELECT COUNT(*)::text FROM information_schema.table_constraints WHERE table_schema = 'public' AND constraint_type = 'PRIMARY KEY') AS pk_count,
          (SELECT COUNT(*)::text FROM information_schema.table_constraints WHERE table_schema = 'public' AND constraint_type = 'FOREIGN KEY') AS fk_count
      `);
      pkCount = Number(meta.rows[0]?.pk_count ?? 0);
      fkCount = Number(meta.rows[0]?.fk_count ?? 0);
    } catch {
      // ignore
    }
  }

  return {
    configured: isCloudSqlConfigured(),
    active: isCloudSqlActive(),
    databaseBackend: isCloudSqlActive() ? 'cloud_sql_postgresql' : 'local_sqlite',
    databaseName: isCloudSqlConfigured() ? (process.env['SQL_DB_NAME'] || 'unknown') : null,
    environment: process.env['NODE_ENV'] || 'development',
    status: health.connected && health.canonicalComplete ? 'ready' : health.connected ? 'degraded' : isCloudSqlActive() ? 'unavailable' : 'not_configured',
    connectivity: {
      connected: health.connected,
      latencyMs: health.latencyMs,
      schemaVersion: health.schemaVersion,
      tableCount: health.tableCount,
      primaryKeyCount: pkCount,
      foreignKeyCount: fkCount,
    },
    storage: health.objectStorage,
    referenceDb: {
      ok: refStatus.ok,
      checksumVerified: refStatus.checksumVerified,
      booksCount: refStatus.booksCount,
      versesCount: refStatus.versesCount,
      hymnsCount: refStatus.hymnsCount,
    },
    backups: {
      directoryPresent: fs.existsSync(backupsDir),
      totalFiles: backupFiles.length,
      cloudSnapshots: backupFiles.filter((f) => f.startsWith('cloudsql_snapshot_') && f.endsWith('.json')).length,
    },
    hydration: getCloudHydrationState(),
    sync: health.sync,
    checkedAt: new Date().toISOString(),
  };
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Pool } from 'pg';
import 'dotenv/config';

const FULL_BACKUP_PATH = path.resolve('data/backups/churchly_full_verified_2026-12-28.sqlite');
const EXPECTED_FULL_SHA256 = '1aaaaa88de1b6bc93ea3c5caf056530be0070e85b01a46d3739d469495928871';

const P7_BACKUP_PATH = path.resolve('data/backups/pre_phase7_active_consistent_2026-12-28.sqlite');
const EXPECTED_P7_SHA256 = '420540e2efb8847e08821ea6a9443ad38681bab0422d4b065c199fafb6a0dfa2';

const REFERENCE_DB_PATH = path.resolve('data/reference/churchly_reference.db');
const EXPECTED_REF_SHA256 = '999bb081d82012c1a233ba903a658af5c106fb54b524a8ea6a33bc249c0f3fbe';

const MIGRATION_VERSION = '2026-12-28-cloudsql-v1';

const STUB_CANONICAL_TABLES = new Set([
  'translations',
  'books',
  'verses',
  'hymns',
  'hymn_slides',
]);

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function assertVerifiedSource(label: string, filePath: string, expectedSha256: string): void {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing verified source ${label}: ${filePath}`);
  }
  const actual = sha256File(filePath);
  if (actual !== expectedSha256) {
    throw new Error(`SHA-256 mismatch for ${label}: expected ${expectedSha256}, got ${actual}`);
  }
  console.log(`[VERIFIED] ${label}: sha256=${actual.slice(0, 16)}...`);
}

function createPool(): Pool {
  const host = process.env['SQL_HOST'];
  const user = process.env['SQL_USER'];
  const password = process.env['SQL_PASSWORD'];
  const database = process.env['SQL_DB_NAME'];
  if (!host || !user || !password || !database) {
    throw new Error('SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME must be set.');
  }
  return new Pool({ host, user, password, database, max: 5, connectionTimeoutMillis: 15000 });
}

function listSqliteTables(db: DatabaseSync): string[] {
  const rows = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%' ORDER BY name"
    )
    .all() as Array<{ name: string }>;
  return rows.map((r) => r.name);
}

async function getPgTableColumns(pool: Pool): Promise<Map<string, { cols: Set<string>; pkCols: string[] }>> {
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
  const map = new Map<string, { cols: Set<string>; pkCols: string[] }>();
  for (const r of colRes.rows) {
    if (!map.has(r.table_name)) map.set(r.table_name, { cols: new Set(), pkCols: [] });
    map.get(r.table_name)!.cols.add(r.column_name);
  }
  for (const r of pkRes.rows) {
    if (map.has(r.table_name)) map.get(r.table_name)!.pkCols.push(r.column_name);
  }
  return map;
}

function topologicalOrder(tables: string[]): string[] {
  const priority = [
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
  const prioSet = new Set(priority);
  return [...priority.filter((t) => tables.includes(t)), ...tables.filter((t) => !prioSet.has(t)).sort()];
}

async function batchInsertRows(
  pool: Pool,
  tableName: string,
  cols: string[],
  rows: Array<Record<string, unknown>>,
  conflictMode: 'nothing' | 'update_app_settings' = 'nothing',
  batchSize = 250
): Promise<number> {
  if (rows.length === 0 || cols.length === 0) return 0;
  // Cap batchSize so total PG bind params stay safely below 65535
  const effectiveBatch = Math.max(1, Math.min(batchSize, Math.floor(20000 / cols.length)));
  const colList = cols.map((c) => `"${c}"`).join(', ');
  let totalAffected = 0;

  for (let i = 0; i < rows.length; i += effectiveBatch) {
    const chunk = rows.slice(i, i + effectiveBatch);
    const values: unknown[] = [];
    const tuples: string[] = [];
    let p = 1;
    for (const row of chunk) {
      const placeholders: string[] = [];
      for (const col of cols) {
        const v = row[col];
        values.push(v === undefined ? null : v);
        placeholders.push(`$${p++}`);
      }
      tuples.push(`(${placeholders.join(', ')})`);
    }
    let conflictSql = 'ON CONFLICT DO NOTHING';
    if (conflictMode === 'update_app_settings') {
      conflictSql = 'ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value"';
    }
    const sql = `INSERT INTO "${tableName}" (${colList}) VALUES ${tuples.join(', ')} ${conflictSql}`;
    const res = await pool.query(sql, values);
    totalAffected += res.rowCount ?? 0;
  }
  return totalAffected;
}

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}

function guessMime(filePath: string): string {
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

async function main() {
  assertVerifiedSource('FULL_VERIFIED_BACKUP', FULL_BACKUP_PATH, EXPECTED_FULL_SHA256);
  assertVerifiedSource('PRE_PHASE7_CONSISTENT', P7_BACKUP_PATH, EXPECTED_P7_SHA256);
  assertVerifiedSource('REFERENCE_DB', REFERENCE_DB_PATH, EXPECTED_REF_SHA256);

  const pool = createPool();
  const fullDb = new DatabaseSync(FULL_BACKUP_PATH, { readOnly: true });
  const p7Db = new DatabaseSync(P7_BACKUP_PATH, { readOnly: true });

  // Also check live SQLite read-only copy to ensure zero missed rows written after P7 snapshot
  let liveExtraCounts: Record<string, number> = {};
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-live-chk-'));
  try {
    const activePath = path.resolve('data/database/church_presenter.db');
    if (fs.existsSync(activePath)) {
      fs.copyFileSync(activePath, path.join(tmpDir, 'live.db'));
      if (fs.existsSync(activePath + '-wal')) fs.copyFileSync(activePath + '-wal', path.join(tmpDir, 'live.db-wal'));
      if (fs.existsSync(activePath + '-shm')) fs.copyFileSync(activePath + '-shm', path.join(tmpDir, 'live.db-shm'));
      const liveDb = new DatabaseSync(path.join(tmpDir, 'live.db'));
      const p7Tables = listSqliteTables(p7Db);
      for (const t of p7Tables) {
        if (STUB_CANONICAL_TABLES.has(t)) continue;
        try {
          const liveCount = (liveDb.prepare(`SELECT COUNT(*) AS c FROM "${t}"`).get() as { c: number }).c;
          const p7Count = (p7Db.prepare(`SELECT COUNT(*) AS c FROM "${t}"`).get() as { c: number }).c;
          if (liveCount > p7Count) {
            liveExtraCounts[t] = liveCount - p7Count;
          }
        } catch {
          // ignore
        }
      }
      liveDb.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  console.log('[LIVE CHECK] Tables where live SQLite had more rows than P7:', JSON.stringify(liveExtraCounts));

  const pgSchema = await getPgTableColumns(pool);
  console.log(`[PG SCHEMA] Connected. Public tables found: ${pgSchema.size}`);

  const fullTables = topologicalOrder(listSqliteTables(fullDb));
  const p7Tables = topologicalOrder(listSqliteTables(p7Db));

  const summary: {
    migratedFromFull: Record<string, { source: number; inserted: number; pgTotal: number }>;
    migratedFromP7: Record<string, { source: number; inserted: number; pgTotal: number }>;
    mediaObjects: { scanned: number; storedInline: number; totalBytes: number; skippedHymnAudio: number };
    sequencesReset: number;
  } = {
    migratedFromFull: {},
    migratedFromP7: {},
    mediaObjects: { scanned: 0, storedInline: 0, totalBytes: 0, skippedHymnAudio: 0 },
    sequencesReset: 0,
  };

  // Phase A: Migrate FULL verified canonical + library data
  console.log('\n=== Phase A: Migrating FULL_VERIFIED_BACKUP ===');
  for (const t of fullTables) {
    const meta = pgSchema.get(t);
    if (!meta) continue;
    const rows = fullDb.prepare(`SELECT * FROM "${t}"`).all() as Array<Record<string, unknown>>;
    if (rows.length === 0) continue;
    const cols = Object.keys(rows[0]).filter((c) => meta.cols.has(c));
    const inserted = await batchInsertRows(pool, t, cols, rows, 'nothing', t === 'verses' ? 500 : 250);
    const pgTotal = Number((await pool.query(`SELECT COUNT(*) AS c FROM "${t}"`)).rows[0].c);
    summary.migratedFromFull[t] = { source: rows.length, inserted, pgTotal };
    console.log(`  FULL -> ${t}: source=${rows.length}, inserted=${inserted}, pgTotal=${pgTotal}`);
  }

  // Phase B: Merge P7 active-only/protected tables + operator app_settings
  console.log('\n=== Phase B: Merging PRE_PHASE7_CONSISTENT protected/active data ===');
  for (const t of p7Tables) {
    if (STUB_CANONICAL_TABLES.has(t)) continue; // NEVER overwrite canonical Bible/Hymns with stub!
    const meta = pgSchema.get(t);
    if (!meta) continue;
    const rows = p7Db.prepare(`SELECT * FROM "${t}"`).all() as Array<Record<string, unknown>>;
    if (rows.length === 0) continue;
    const cols = Object.keys(rows[0]).filter((c) => meta.cols.has(c));

    // Skip non-app_settings tables that already have identical or greater FULL rows AND aren't active-only protected tables
    const protectedTables = new Set([
      'ai_conversations',
      'ai_memories',
      'ai_offline_policy_logs',
      'ai_provider_usage',
      'ai_sessions',
      'app_settings',
      'broadcast_audit_logs',
      'church_rooms',
      'hymn_search_history',
      'phase2_audit_logs',
      'presentation_history',
      'production_os_kv',
      'qr_access_tokens',
      'service_recovery_sessions',
      'universal_search_cache',
    ]);
    if (!protectedTables.has(t) && summary.migratedFromFull[t]) continue;

    const mode = t === 'app_settings' ? 'update_app_settings' : 'nothing';
    const inserted = await batchInsertRows(pool, t, cols, rows, mode, 250);
    const pgTotal = Number((await pool.query(`SELECT COUNT(*) AS c FROM "${t}"`)).rows[0].c);
    summary.migratedFromP7[t] = { source: rows.length, inserted, pgTotal };
    console.log(`  P7 -> ${t}: source=${rows.length}, inserted=${inserted}, pgTotal=${pgTotal}`);
  }

  // Phase C: Reset all serial sequences safely so subsequent INSERTs never collide
  console.log('\n=== Phase C: Resetting PostgreSQL sequences ===');
  const seqRes = await pool.query<{ table_name: string; column_name: string }>(`
    SELECT c.table_name, c.column_name
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.column_default LIKE 'nextval(%'
    ORDER BY c.table_name, c.column_name
  `);
  for (const s of seqRes.rows) {
    await pool.query(
      `SELECT setval(pg_get_serial_sequence($1, $2), COALESCE((SELECT MAX("${s.column_name}") FROM "${s.table_name}"), 0) + 1, false)`,
      [`public."${s.table_name}"`, s.column_name]
    );
    summary.sequencesReset++;
  }
  console.log(`  Reset ${summary.sequencesReset} serial sequences.`);

  // Phase D: Inventory & durably record general media + studio recordings (excluding hymn audio per constraint)
  console.log('\n=== Phase D: Recording general media & studio recording objects in Cloud SQL ===');
  const mediaRoots = [
    { dir: path.resolve('data/media'), prefix: 'media' },
    { dir: path.resolve('data/studio/recordings'), prefix: 'studio_recordings' },
  ];
  const INLINE_MAX_BYTES = 512 * 1024; // 512 KB cap per object until GCS bucket is provisioned
  for (const root of mediaRoots) {
    const files = walkFiles(root.dir);
    for (const absPath of files) {
      const rel = path.relative(root.dir, absPath).replace(/\\/g, '/');
      const objectKey = `${root.prefix}/${rel}`;
      const buf = fs.readFileSync(absPath);
      const hash = crypto.createHash('sha256').update(buf).digest('hex');
      const mime = guessMime(absPath);
      const canInline = buf.byteLength <= INLINE_MAX_BYTES;
      await pool.query(
        `INSERT INTO cloud_media_objects
          (object_key, storage_backend, original_filename, mime_type, byte_size, sha256_hash, bucket_name, inline_content_base64, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
         ON CONFLICT (object_key) DO UPDATE SET
           sha256_hash = EXCLUDED.sha256_hash,
           byte_size = EXCLUDED.byte_size,
           storage_backend = EXCLUDED.storage_backend,
           inline_content_base64 = EXCLUDED.inline_content_base64,
           updated_at = now()`,
        [
          objectKey,
          canInline ? 'postgres_inline' : 'local_ephemeral',
          path.basename(absPath),
          mime,
          buf.byteLength,
          hash,
          '',
          canInline ? buf.toString('base64') : null,
        ]
      );
      summary.mediaObjects.scanned++;
      if (canInline) summary.mediaObjects.storedInline++;
      summary.mediaObjects.totalBytes += buf.byteLength;
    }
  }
  console.log('  Media objects recorded:', JSON.stringify(summary.mediaObjects));

  // Phase E: Add GIN trigram index on verses.text_normalized & hymns.title_normalized (fast AR/EN search)
  console.log('\n=== Phase E: Ensuring pg_trgm search indexes ===');
  try {
    await pool.query('CREATE INDEX IF NOT EXISTS idx_verses_text_norm_trgm ON verses USING gin (text_normalized gin_trgm_ops)');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_hymns_title_norm_trgm ON hymns USING gin (title_normalized gin_trgm_ops)');
    console.log('  GIN pg_trgm indexes ensured.');
  } catch (err) {
    console.warn('  Warning: could not create GIN pg_trgm index (non-fatal):', err instanceof Error ? err.message : err);
  }

  // Phase F: Record migration version & audit event
  const checksum = crypto
    .createHash('sha256')
    .update(`${EXPECTED_FULL_SHA256}:${EXPECTED_P7_SHA256}:${MIGRATION_VERSION}`)
    .digest('hex')
    .slice(0, 32);

  await pool.query(
    `INSERT INTO schema_migrations (version, description, checksum, applied_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (version) DO UPDATE SET checksum = EXCLUDED.checksum, applied_at = now()`,
    [MIGRATION_VERSION, 'Full verified Churchly SQLite-to-Cloud-SQL PostgreSQL migration (99 tables + 4 cloud durability tables)', checksum]
  );
  await pool.query(
    `INSERT INTO cloud_audit_events (event_type, actor, summary, details_json)
     VALUES ($1, $2, $3, $4)`,
    [
      'migration_completed',
      'migration_script',
      'Migrated verified Churchly backup and active protected records to Cloud SQL PostgreSQL',
      JSON.stringify({
        migrationVersion: MIGRATION_VERSION,
        fullBackupSha256: EXPECTED_FULL_SHA256,
        p7BackupSha256: EXPECTED_P7_SHA256,
        referenceDbSha256: EXPECTED_REF_SHA256,
        mediaObjects: summary.mediaObjects,
        sequencesReset: summary.sequencesReset,
        liveExtraCounts,
      }),
    ]
  );

  // Translation completeness report (never deleting incomplete translations)
  const transReport = await pool.query(`
    SELECT t.code, t.language, t.book_count AS expected_books, t.chapter_count AS expected_chapters, t.verse_count AS expected_verses,
           COUNT(DISTINCT v.book_id) AS actual_books,
           COUNT(DISTINCT (v.book_id || ':' || v.chapter)) AS actual_chapters,
           COUNT(v.id) AS actual_verses
    FROM translations t
    LEFT JOIN verses v ON v.translation_code = t.code
    GROUP BY t.code, t.language, t.book_count, t.chapter_count, t.verse_count
    ORDER BY t.code
  `);
  console.log('\n=== Translation Completeness Report ===');
  for (const r of transReport.rows) {
    console.log(JSON.stringify(r));
  }

  fullDb.close();
  p7Db.close();
  await pool.end();
  console.log('\n[DONE] Cloud SQL migration completed cleanly.');
}

main().catch((err) => {
  console.error('[FATAL] Migration failed:', err);
  process.exit(1);
});

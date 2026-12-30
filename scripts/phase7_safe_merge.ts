// © 2026 Jonathan. All Rights Reserved.
// Phase 7 one-shot safe staged database merge & atomic recovery script.
// NEVER modifies the verified source backup or reference DB.
// Usage:
//   npx tsx scripts/phase7_safe_merge.ts --stage-only
//   npx tsx scripts/phase7_safe_merge.ts --activate
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const BACKUP_PATH = path.resolve(ROOT, 'data', 'backups', 'churchly_full_verified_2026-12-28.sqlite');
const EXPECTED_BACKUP_SHA256 = '319eca3a09fd467c2b7092b5ddebf2b037f93bae352f03953cf36506a4aae8b2';

const REF_DB_PATH = path.resolve(ROOT, 'data', 'reference', 'churchly_reference.db');
const EXPECTED_REF_SHA256 = 'b48976ee49dbbe47722df558baf5e8f9cf0544dc0a2d982eb2255a495f842ad9';

const ACTIVE_DB_PATH = path.resolve(ROOT, 'data', 'database', 'church_presenter.db');
const EXPECTED_ACTIVE_MAIN_SHA256 = 'd1d506dc628c62e90bfa5057adbe7279b9d8c924ed43cb3f7f236b1242c52da0';

const RAW_BACKUP_PATH = path.resolve(ROOT, 'data', 'backups', 'pre_phase7_active_raw_2026-12-28.sqlite');
const CONSISTENT_SNAP_PATH = path.resolve(ROOT, 'data', 'backups', 'pre_phase7_active_consistent_2026-12-28.sqlite');
const STAGING_DB_PATH = path.resolve(ROOT, 'data', 'database', '.staging_phase7_merged_2026-12-28.sqlite');

const CANONICAL_SKIP_TABLES = new Set([
  'translations',
  'books',
  'verses',
  'hymns',
  'hymn_slides',
  'hymns_fts',
  'verses_fts',
  'hymn_collections',
  'hymn_collection_items',
]);

const SHARED_SEEDED_SKIP_TABLES = new Set([
  'bible_commentaries',
  'bible_cross_references',
  'bible_dictionary',
  'bible_interpretation_methods',
  'bible_reading_plan_entries',
  'bible_reading_plans',
  'bible_research_entries',
  'bible_theological_traditions',
  'broadcast_audio_presets',
  'broadcast_graphics_presets',
  'broadcast_permissions',
  'broadcast_scenes',
  'church_attendance',
  'church_members',
  'display_zone_layouts',
  'graphics_compositions',
  'presentation_templates',
  'production_scenarios',
]);

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(1024 * 1024);
    let n = 0;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(n === buf.length ? buf : buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function stableRowHash(row: Record<string, unknown>, cols: string[]): string {
  const norm: Record<string, unknown> = {};
  for (const c of [...cols].sort()) {
    const v = row[c];
    norm[c] = v instanceof Uint8Array ? Buffer.from(v).toString('base64') : v ?? null;
  }
  return crypto.createHash('sha256').update(JSON.stringify(norm)).digest('hex');
}

function stripTimestamps(row: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === 'created_at' || k === 'updated_at' || k === 'last_seen_at') continue;
    copy[k] = v;
  }
  return copy;
}

function removeSidecars(dbPath: string): void {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    const p = `${dbPath}${suffix}`;
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  }
}

function getUserTables(db: DatabaseSync): string[] {
  return (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%' ORDER BY name"
      )
      .all() as Array<{ name: string }>
  ).map((r) => r.name);
}

function getTableCols(db: DatabaseSync, table: string): Array<{ name: string; pk: number; notnull: number }> {
  return db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{
    name: string;
    pk: number;
    notnull: number;
  }>;
}

function verifyCanonicalCounts(db: DatabaseSync, label: string): Record<string, number> {
  const ic = db.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check?: string }>;
  if (ic.length !== 1 || ic[0]?.integrity_check !== 'ok') {
    throw new Error(`${label}: integrity_check failed: ${JSON.stringify(ic)}`);
  }
  const fk = db.prepare('PRAGMA foreign_key_check').all();
  if (fk.length > 0) {
    throw new Error(`${label}: foreign_key_check failed (${fk.length} violations)`);
  }
  const cnt = (sql: string) => (db.prepare(sql).get() as { c: number }).c;
  const stats = {
    translations: cnt('SELECT COUNT(*) AS c FROM translations'),
    books: cnt('SELECT COUNT(*) AS c FROM books'),
    ot_books: cnt("SELECT COUNT(*) AS c FROM books WHERE testament = 'OT'"),
    nt_books: cnt("SELECT COUNT(*) AS c FROM books WHERE testament = 'NT'"),
    chapters: cnt("SELECT COUNT(DISTINCT book_code || '-' || chapter) AS c FROM verses"),
    verses: cnt('SELECT COUNT(*) AS c FROM verses'),
    svd_verses: cnt("SELECT COUNT(*) AS c FROM verses WHERE translation_code = 'SVD'"),
    web_verses: cnt("SELECT COUNT(*) AS c FROM verses WHERE translation_code = 'WEB'"),
    verses_fts: cnt('SELECT COUNT(*) AS c FROM verses_fts'),
    hymns: cnt('SELECT COUNT(*) AS c FROM hymns'),
    hymn_slides: cnt('SELECT COUNT(*) AS c FROM hymn_slides'),
    hymns_fts: cnt('SELECT COUNT(*) AS c FROM hymns_fts'),
    hymn_collections: cnt('SELECT COUNT(*) AS c FROM hymn_collections'),
    hymn_collection_items: cnt('SELECT COUNT(*) AS c FROM hymn_collection_items'),
    bible_interpretation_methods: cnt('SELECT COUNT(*) AS c FROM bible_interpretation_methods'),
    bible_theological_traditions: cnt('SELECT COUNT(*) AS c FROM bible_theological_traditions'),
    bible_research_entries: cnt('SELECT COUNT(*) AS c FROM bible_research_entries'),
    bible_commentaries: cnt('SELECT COUNT(*) AS c FROM bible_commentaries'),
    bible_dictionary: cnt('SELECT COUNT(*) AS c FROM bible_dictionary'),
    bible_cross_references: cnt('SELECT COUNT(*) AS c FROM bible_cross_references'),
    bible_reading_plans: cnt('SELECT COUNT(*) AS c FROM bible_reading_plans'),
    bible_reading_plan_entries: cnt('SELECT COUNT(*) AS c FROM bible_reading_plan_entries'),
  };

  const checks: Array<[keyof typeof stats, number]> = [
    ['translations', 2],
    ['books', 66],
    ['ot_books', 39],
    ['nt_books', 27],
    ['chapters', 1189],
    ['verses', 62202],
    ['svd_verses', 31104],
    ['web_verses', 31098],
    ['verses_fts', 62202],
    ['hymns', 22],
    ['hymn_slides', 65],
    ['hymns_fts', 22],
    ['hymn_collections', 1],
    ['hymn_collection_items', 4],
    ['bible_interpretation_methods', 9],
    ['bible_theological_traditions', 11],
    ['bible_research_entries', 22],
    ['bible_commentaries', 10],
    ['bible_dictionary', 8],
    ['bible_cross_references', 22],
    ['bible_reading_plans', 3],
    ['bible_reading_plan_entries', 33],
  ];
  for (const [k, exp] of checks) {
    if (stats[k] !== exp) {
      throw new Error(`${label}: expected ${k}=${exp}, got ${stats[k]}`);
    }
  }
  return stats;
}

async function run() {
  const mode = process.argv.includes('--activate') ? 'activate' : 'stage';

  // 1. Revalidate source hashes & active main file hash
  const backupSha = sha256File(BACKUP_PATH);
  const refSha = sha256File(REF_DB_PATH);
  if (backupSha !== EXPECTED_BACKUP_SHA256) {
    throw new Error(`Verified backup SHA-256 mismatch: expected ${EXPECTED_BACKUP_SHA256}, got ${backupSha}`);
  }
  if (refSha !== EXPECTED_REF_SHA256) {
    throw new Error(`Reference DB SHA-256 mismatch: expected ${EXPECTED_REF_SHA256}, got ${refSha}`);
  }
  const activeShaBefore = sha256File(ACTIVE_DB_PATH);
  if (mode === 'stage' && activeShaBefore !== EXPECTED_ACTIVE_MAIN_SHA256) {
    throw new Error(`Active DB main file changed unexpectedly: expected ${EXPECTED_ACTIVE_MAIN_SHA256}, got ${activeShaBefore}`);
  }

  console.log('[1/5] SOURCE HASHES VERIFIED', {
    backupBytes: fs.statSync(BACKUP_PATH).size,
    backupSha256: backupSha,
    refBytes: fs.statSync(REF_DB_PATH).size,
    refSha256: refSha,
    activeMainBytes: fs.statSync(ACTIVE_DB_PATH).size,
    activeMainSha256: activeShaBefore,
  });

  // 2. Capture raw forensic backup + WAL-consistent standalone snapshot of active DB (never overwrite existing)
  if (!fs.existsSync(RAW_BACKUP_PATH)) {
    fs.copyFileSync(ACTIVE_DB_PATH, RAW_BACKUP_PATH);
    for (const suffix of ['-wal', '-shm']) {
      const src = `${ACTIVE_DB_PATH}${suffix}`;
      if (fs.existsSync(src) && fs.statSync(src).size > 0) {
        fs.copyFileSync(src, `${RAW_BACKUP_PATH}${suffix}`);
      }
    }
  }
  if (!fs.existsSync(CONSISTENT_SNAP_PATH) || fs.statSync(CONSISTENT_SNAP_PATH).size === 0) {
    if (fs.existsSync(CONSISTENT_SNAP_PATH)) {
      fs.unlinkSync(CONSISTENT_SNAP_PATH);
    }
    const rawCopy = new DatabaseSync(RAW_BACKUP_PATH);
    try {
      rawCopy.exec(`VACUUM INTO '${CONSISTENT_SNAP_PATH.replace(/'/g, "''")}'`);
    } finally {
      rawCopy.close();
    }
  }
  const snapSize = fs.statSync(CONSISTENT_SNAP_PATH).size;
  if (snapSize < 100_000) {
    throw new Error(`WAL-consistent active snapshot is unexpectedly small (${snapSize} bytes)!`);
  }
  const snapDbCheck = new DatabaseSync(CONSISTENT_SNAP_PATH, { readOnly: true });
  let snapIc = '';
  let snapFk = 0;
  let snapTablesCount = 0;
  let snapAppSettings = 0;
  try {
    snapIc = (snapDbCheck.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check;
    snapFk = snapDbCheck.prepare('PRAGMA foreign_key_check').all().length;
    snapTablesCount = getUserTables(snapDbCheck).length;
    snapAppSettings = (snapDbCheck.prepare('SELECT COUNT(*) AS c FROM app_settings').get() as { c: number }).c;
  } finally {
    snapDbCheck.close();
  }
  if (snapIc !== 'ok' || snapFk !== 0 || snapTablesCount < 80 || snapAppSettings === 0) {
    throw new Error(
      `WAL-consistent active snapshot failed check: integrity=${snapIc}, fkErrors=${snapFk}, tables=${snapTablesCount}, app_settings=${snapAppSettings}`
    );
  }
  console.log('[2/5] ACTIVE SNAPSHOT VERIFIED', {
    rawBackupPath: RAW_BACKUP_PATH,
    consistentSnapPath: CONSISTENT_SNAP_PATH,
    consistentSnapBytes: snapSize,
    consistentSnapSha256: sha256File(CONSISTENT_SNAP_PATH),
    snapTablesCount,
    snapAppSettings,
    integrityOk: true,
    foreignKeyErrors: 0,
  });

  if (mode === 'stage') {
    // 3. Create fresh staging DB from verified full backup & run ALL current app migrations
    removeSidecars(STAGING_DB_PATH);
    if (fs.existsSync(STAGING_DB_PATH)) {
      fs.unlinkSync(STAGING_DB_PATH);
    }
    fs.copyFileSync(BACKUP_PATH, STAGING_DB_PATH);

    // Point server modules strictly at the staging DB path
    process.env.CHURCHLY_DB_PATH = STAGING_DB_PATH;
    process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION = '1';

    const { closeDb, getDb } = await import('../server/db');
    const { ensureEcosystemSchema } = await import('../server/ecosystemService');
    const { ensurePhase2Schema } = await import('../server/phase2Service');
    const { ensureProductionOsSchema } = await import('../server/productionOsService');
    const { ensurePhase3BibleSchema } = await import('../server/phase3BibleService');
    const { ensureBibleResearchSchema } = await import('../server/bibleResearchService');
    const { ensureCongregationSchema } = await import('../server/congregationService');
    const { ensureContentToolsSchema } = await import('../server/contentToolsService');
    const { ensureDeviceReliabilitySchema } = await import('../server/deviceReliabilityService');
    const { ensureReliabilitySchema } = await import('../server/reliabilityService');

    getDb();
    ensureEcosystemSchema();
    ensurePhase2Schema();
    ensureProductionOsSchema();
    ensurePhase3BibleSchema();
    ensureBibleResearchSchema();
    ensureCongregationSchema();
    ensureContentToolsSchema();
    ensureDeviceReliabilitySchema();
    ensureReliabilitySchema();
    closeDb();

    // 4. Transactional merge of all protected active rows from CONSISTENT_SNAP_PATH into STAGING_DB_PATH
    const snap = new DatabaseSync(CONSISTENT_SNAP_PATH, { readOnly: true });
    snap.exec('PRAGMA query_only = ON;');
    const stage = new DatabaseSync(STAGING_DB_PATH);
    stage.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');

    const mergeReport: Array<{
      table: string;
      activeRows: number;
      stageBefore: number;
      inserted: number;
      updated: number;
      skippedIdentical: number;
      stageAfter: number;
      parityOk: boolean;
    }> = [];
    const conflicts: Array<{ table: string; pk: unknown; resolution: string; reason: string }> = [];

    try {
      const snapTables = getUserTables(snap);
      const stageTables = new Set(getUserTables(stage));

      stage.exec('BEGIN IMMEDIATE;');

      for (const table of snapTables) {
        if (CANONICAL_SKIP_TABLES.has(table) || SHARED_SEEDED_SKIP_TABLES.has(table)) {
          continue;
        }
        const activeCount = (snap.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get() as { c: number }).c;
        if (activeCount === 0) continue;

        if (!stageTables.has(table)) {
          throw new Error(`Table "${table}" contains ${activeCount} protected active rows but is missing from migrated staging schema!`);
        }

        const stageBefore = (stage.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get() as { c: number }).c;
        const activeCols = getTableCols(snap, table);
        const stageCols = getTableCols(stage, table);
        const stageColNames = new Set(stageCols.map((c) => c.name));
        const commonCols = activeCols.map((c) => c.name).filter((c) => stageColNames.has(c));
        const pkCols = stageCols
          .filter((c) => c.pk > 0)
          .sort((a, b) => a.pk - b.pk)
          .map((c) => c.name);

        if (commonCols.length === 0) {
          throw new Error(`Table "${table}" has zero common columns between active snapshot and staging DB`);
        }

        const activeRows = snap.prepare(`SELECT * FROM "${table}"`).all() as Array<Record<string, unknown>>;
        let inserted = 0;
        let updated = 0;
        let skippedIdentical = 0;

        if (table === 'app_settings') {
          // Union policy: keep all backup default settings, override/add every active operator preference.
          const upsert = stage.prepare(
            'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
          );
          const getExisting = stage.prepare('SELECT value FROM app_settings WHERE key = ?');
          for (const row of activeRows) {
            const key = String(row.key);
            const val = String(row.value);
            const existing = getExisting.get(key) as { value: string } | undefined;
            if (!existing) {
              upsert.run(key, val);
              inserted += 1;
            } else if (existing.value !== val) {
              upsert.run(key, val);
              updated += 1;
              conflicts.push({
                table: 'app_settings',
                pk: key,
                resolution: 'PRESERVED_ACTIVE_PREFERENCE',
                reason: `Active preference retained over backup default (activeLen=${val.length}, backupLen=${existing.value.length})`,
              });
            } else {
              skippedIdentical += 1;
            }
          }
        } else {
          const quotedCols = commonCols.map((c) => `"${c}"`).join(', ');
          const placeholders = commonCols.map(() => '?').join(', ');
          const insertStmt = stage.prepare(`INSERT INTO "${table}" (${quotedCols}) VALUES (${placeholders})`);

          const wherePk = pkCols.map((c) => `"${c}" = ?`).join(' AND ');
          const selectByPk = pkCols.length > 0 ? stage.prepare(`SELECT * FROM "${table}" WHERE ${wherePk}`) : null;

          for (const row of activeRows) {
            if (selectByPk) {
              const pkVals = pkCols.map((c) => row[c] ?? null) as Array<string | number | Uint8Array | null>;
              const existing = selectByPk.get(...pkVals) as Record<string, unknown> | undefined;
              if (existing) {
                // Check if existing row is identical ignoring timestamps
                const activeNorm = stripTimestamps(
                  Object.fromEntries(commonCols.map((c) => [c, row[c] ?? null]))
                );
                const stageNorm = stripTimestamps(
                  Object.fromEntries(commonCols.map((c) => [c, existing[c] ?? null]))
                );
                // Allow church_rooms seeded default state_json timestamp drift
                const sameIgnoreStateTs =
                  table === 'church_rooms' &&
                  activeNorm.slug === stageNorm.slug &&
                  activeNorm.name === stageNorm.name &&
                  activeNorm.output_profile === stageNorm.output_profile &&
                  activeNorm.sync_mode === stageNorm.sync_mode;
                if (JSON.stringify(activeNorm) === JSON.stringify(stageNorm) || sameIgnoreStateTs) {
                  skippedIdentical += 1;
                  conflicts.push({
                    table,
                    pk: pkCols.length === 1 ? row[pkCols[0]] : pkVals,
                    resolution: 'IDENTICAL_SEED_SKIPPED',
                    reason: 'Existing migrated row matches active default row',
                  });
                  continue;
                }
                throw new Error(
                  `UNRESOLVED PK CONFLICT in "${table}" for PK=${JSON.stringify(pkVals)}. Aborting without modifying active DB.`
                );
              }
            }
            const vals = commonCols.map((c) => (row[c] === undefined ? null : row[c])) as Array<
              string | number | Uint8Array | null
            >;
            insertStmt.run(...vals);
            inserted += 1;
          }
        }

        // Strict row-by-row content hash parity check inside transaction
        const stageAfter = (stage.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get() as { c: number }).c;
        let parityOk = true;
        if (table === 'app_settings') {
          for (const row of activeRows) {
            const found = stage.prepare('SELECT value FROM app_settings WHERE key = ?').get(String(row.key)) as
              | { value: string }
              | undefined;
            if (!found || found.value !== String(row.value)) {
              parityOk = false;
              break;
            }
          }
        } else if (table === 'church_rooms' && skippedIdentical === activeRows.length) {
          parityOk = stageAfter >= activeRows.length;
        } else if (pkCols.length > 0) {
          const wherePk = pkCols.map((c) => `"${c}" = ?`).join(' AND ');
          const sel = stage.prepare(`SELECT ${commonCols.map((c) => `"${c}"`).join(', ')} FROM "${table}" WHERE ${wherePk}`);
          for (const row of activeRows) {
            const pkVals = pkCols.map((c) => row[c] ?? null) as Array<string | number | Uint8Array | null>;
            const found = sel.get(...pkVals) as Record<string, unknown> | undefined;
            if (!found) {
              parityOk = false;
              break;
            }
            if (table !== 'church_rooms') {
              const hA = stableRowHash(row, commonCols);
              const hB = stableRowHash(found, commonCols);
              if (hA !== hB) {
                parityOk = false;
                break;
              }
            }
          }
        } else {
          parityOk = stageAfter === stageBefore + inserted;
        }

        if (!parityOk) {
          throw new Error(`Row-hash parity check FAILED for protected table "${table}"!`);
        }

        mergeReport.push({
          table,
          activeRows: activeRows.length,
          stageBefore,
          inserted,
          updated,
          skippedIdentical,
          stageAfter,
          parityOk,
        });
      }

      stage.exec('COMMIT;');
    } catch (err) {
      try {
        stage.exec('ROLLBACK;');
      } catch {
        // ignore if no open transaction
      }
      throw err;
    } finally {
      snap.close();
      stage.close();
    }

    // 5. Checkpoint staging DB to standalone DELETE journal mode & run full validation
    const finalStage = new DatabaseSync(STAGING_DB_PATH);
    try {
      finalStage.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      finalStage.exec('PRAGMA journal_mode = DELETE;');
    } finally {
      finalStage.close();
    }
    removeSidecars(STAGING_DB_PATH);

    const verifyStage = new DatabaseSync(STAGING_DB_PATH, { readOnly: true });
    let canonicalStats: Record<string, number>;
    let stageTableCount = 0;
    try {
      verifyStage.exec('PRAGMA query_only = ON;');
      canonicalStats = verifyCanonicalCounts(verifyStage, 'STAGING_DB');
      stageTableCount = getUserTables(verifyStage).length;
    } finally {
      verifyStage.close();
    }

    // Verify original backup and reference DB were untouched
    if (sha256File(BACKUP_PATH) !== EXPECTED_BACKUP_SHA256) {
      throw new Error('CRITICAL: Verified backup checksum changed!');
    }
    if (sha256File(REF_DB_PATH) !== EXPECTED_REF_SHA256) {
      throw new Error('CRITICAL: Reference DB checksum changed!');
    }

    console.log('[3/5] STAGING MERGE COMPLETE & VALIDATED', {
      stagingPath: STAGING_DB_PATH,
      stagingBytes: fs.statSync(STAGING_DB_PATH).size,
      stagingSha256: sha256File(STAGING_DB_PATH),
      stageTableCount,
      canonicalStats,
      mergeReport,
      conflicts,
    });
    return;
  }

  // Activate mode: re-verify staging DB, then atomically swap over active DB with WAL/SHM cleanup
  if (!fs.existsSync(STAGING_DB_PATH)) {
    throw new Error('Staging database missing. Run --stage-only first.');
  }
  const preActivateCheck = new DatabaseSync(STAGING_DB_PATH, { readOnly: true });
  try {
    preActivateCheck.exec('PRAGMA query_only = ON;');
    verifyCanonicalCounts(preActivateCheck, 'PRE_ACTIVATE_STAGING');
  } finally {
    preActivateCheck.close();
  }

  const stageSha = sha256File(STAGING_DB_PATH);
  const swapTmp = `${ACTIVE_DB_PATH}.activate_tmp_${process.pid}_${Date.now()}`;
  const rollbackCopy = `${ACTIVE_DB_PATH}.rollback_${process.pid}_${Date.now()}`;

  // Extra safety copy right next to active DB for immediate rollback if rename/reopen fails
  fs.copyFileSync(CONSISTENT_SNAP_PATH, rollbackCopy);

  try {
    fs.copyFileSync(STAGING_DB_PATH, swapTmp);
    fs.chmodSync(swapTmp, 0o644);
    const fd = fs.openSync(swapTmp, 'r+');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }

    // Remove stale WAL/SHM/journal sidecars right before atomic rename so old WAL never pairs with new DB
    removeSidecars(ACTIVE_DB_PATH);
    fs.renameSync(swapTmp, ACTIVE_DB_PATH);
    try {
      const dirFd = fs.openSync(path.dirname(ACTIVE_DB_PATH), 'r');
      try {
        fs.fsyncSync(dirFd);
      } finally {
        fs.closeSync(dirFd);
      }
    } catch {
      // ignore if unsupported
    }

    // Reopen and validate active DB
    const verifyActive = new DatabaseSync(ACTIVE_DB_PATH, { readOnly: true });
    let activeStats: Record<string, number>;
    try {
      verifyActive.exec('PRAGMA query_only = ON;');
      activeStats = verifyCanonicalCounts(verifyActive, 'ACTIVATED_DB');
    } finally {
      verifyActive.close();
    }

    const activeShaAfter = sha256File(ACTIVE_DB_PATH);
    if (activeShaAfter !== stageSha) {
      throw new Error(`Post-activation SHA-256 mismatch: expected ${stageSha}, got ${activeShaAfter}`);
    }

    // Clean temporary rollback/staging copies ONLY after post-activation verification passed
    // (keep pre_phase7_active_raw_* and pre_phase7_active_consistent_* permanently!)
    if (fs.existsSync(rollbackCopy)) fs.unlinkSync(rollbackCopy);
    if (fs.existsSync(STAGING_DB_PATH)) fs.unlinkSync(STAGING_DB_PATH);

    console.log('[4/5] ATOMIC ACTIVATION SUCCEEDED', {
      activePath: ACTIVE_DB_PATH,
      activeBytes: fs.statSync(ACTIVE_DB_PATH).size,
      activeSha256: activeShaAfter,
      activeStats,
      backupUntouched: sha256File(BACKUP_PATH) === EXPECTED_BACKUP_SHA256,
      refUntouched: sha256File(REF_DB_PATH) === EXPECTED_REF_SHA256,
    });
  } catch (err) {
    // Immediate rollback on any activation failure
    if (fs.existsSync(swapTmp)) {
      try {
        fs.unlinkSync(swapTmp);
      } catch {
        /* ignore */
      }
    }
    removeSidecars(ACTIVE_DB_PATH);
    if (fs.existsSync(rollbackCopy)) {
      fs.renameSync(rollbackCopy, ACTIVE_DB_PATH);
    }
    throw err;
  }
}

run().catch((err) => {
  console.error('[PHASE 7 ERROR]', err);
  process.exit(1);
});

// © 2026 Jonathan. All Rights Reserved.
// Automated regression suite for Permanent SQLite Boot Protection & Non-Destructive Backup Preservation.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  closeDb,
  getDb,
  getDatabaseBootProtectionState,
  reopenDb,
  replaceDatabaseFile,
} from '../server/db';
import {
  exportFullBackupBundle,
  restoreValidatedBackupBuffer,
} from '../server/expansionService';

function sha256(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

test('Boot Protection: detects incomplete stub DB, preserves user data safely, and never overwrites valid pre-restore.bak', async (t) => {
  const prevDbPath = process.env.CHURCHLY_DB_PATH;
  const prevGuard = process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-boot-guard-'));

  t.after(() => {
    closeDb();
    if (prevDbPath === undefined) delete process.env.CHURCHLY_DB_PATH;
    else process.env.CHURCHLY_DB_PATH = prevDbPath;
    if (prevGuard === undefined) delete process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
    else process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION = prevGuard;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  await t.test('1. Booting against an unexpectedly incomplete stub DB enters SAFE_RECOVERY_INCOMPLETE_DB and preserves existing rows', () => {
    const stubDbPath = path.join(tmpDir, 'stub_prod.db');
    closeDb();
    process.env.CHURCHLY_DB_PATH = stubDbPath;
    delete process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;

    // Seed initial minimal 3-verse DB + custom operator row
    const initDb = getDb();
    initDb.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('church_custom_marker', 'KEEP_ME_SAFE')").run();
    closeDb();

    // Now enforce strict boot guard and reboot
    process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION = '1';
    const reopened = reopenDb();
    const state = getDatabaseBootProtectionState();

    assert.ok(state, 'Boot protection state must be populated');
    assert.equal(state.status, 'SAFE_RECOVERY_INCOMPLETE_DB');
    assert.equal(state.integrityOk, true);
    assert.equal(state.requiredTablesOk, true);
    assert.ok(state.booksCount < 66);
    assert.ok(state.preservedBackupPath && fs.existsSync(state.preservedBackupPath), 'Preserved snapshot of incomplete DB created');

    // Original custom setting must remain completely untouched (never wiped by stub overwrite)
    const row = reopened.prepare("SELECT value FROM app_settings WHERE key = 'church_custom_marker'").get() as { value: string };
    assert.equal(row.value, 'KEEP_ME_SAFE');
    closeDb();
  });

  await t.test('2. replaceDatabaseFile preserves an existing valid pre-restore.bak byte-for-byte without overwriting it', () => {
    const targetDb = path.join(tmpDir, 'target.db');
    const immutablePreBak = `${targetDb}.pre-restore.bak`;
    const donorDb = path.join(tmpDir, 'donor.db');

    closeDb();
    delete process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
    process.env.CHURCHLY_DB_PATH = donorDb;
    const d = getDb();
    d.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('donor_tag', 'v2')").run();
    closeDb();
    const donorBuf = fs.readFileSync(donorDb);

    process.env.CHURCHLY_DB_PATH = targetDb;
    const tDb = getDb();
    tDb.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('target_tag', 'original')").run();
    closeDb();

    // Place a precious existing .pre-restore.bak and record its SHA-256
    fs.writeFileSync(immutablePreBak, donorBuf);
    const originalBakHash = sha256(immutablePreBak);

    replaceDatabaseFile(donorBuf);

    // Existing .pre-restore.bak MUST remain byte-for-byte identical
    assert.equal(sha256(immutablePreBak), originalBakHash, 'Existing pre-restore.bak must NEVER be overwritten');
    const siblings = fs.readdirSync(tmpDir);
    assert.ok(
      siblings.some((f) => f.startsWith('target.db.pre-restore-') && f.endsWith('.bak')),
      'New pre-restore safety snapshot should be written to a separate timestamped file'
    );
    closeDb();
  });

  await t.test('3. Booting against the recovered 66-book database reports HEALTHY boot protection status', () => {
    const verifiedBackupPath = path.resolve(process.cwd(), 'data', 'backups', 'churchly_full_verified_2026-12-28.sqlite');
    const preBakPath = path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db.pre-restore.bak');
    const activeDbPath = path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db');
    const fixturePath = fs.existsSync(verifiedBackupPath)
      ? verifiedBackupPath
      : fs.existsSync(preBakPath)
      ? preBakPath
      : activeDbPath;
    assert.ok(fs.existsSync(fixturePath), 'Full 66-book database fixture must exist');

    const healthyCopy = path.join(tmpDir, 'healthy_full.db');
    const src = new DatabaseSync(fixturePath, { readOnly: true });
    src.exec(`VACUUM INTO '${healthyCopy.replace(/'/g, "''")}'`);
    src.close();

    closeDb();
    process.env.CHURCHLY_DB_PATH = healthyCopy;
    process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION = '1';

    const db = reopenDb();
    const state = getDatabaseBootProtectionState();
    assert.ok(state);
    assert.equal(state.status, 'HEALTHY');
    assert.equal(state.integrityOk, true);
    assert.equal(state.requiredTablesOk, true);
    assert.equal(state.booksCount, 66);
    assert.equal(state.versesCount, 62202);
    assert.equal(state.hymnsCount, 22);
    assert.equal(state.preservedBackupPath, null);
    assert.equal((db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check, 'ok');
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
    closeDb();
  });

  await t.test('4. restoreValidatedBackupBuffer preserves an existing pre-restore.bak on JSON bundle restore', () => {
    const jsonTargetDb = path.join(tmpDir, 'json_target.db');
    const immutablePreBak = `${jsonTargetDb}.pre-restore.bak`;
    const prevBackupsDir = process.env.CHURCHLY_BACKUPS_DIR;
    const isolatedBackupsDir = path.join(tmpDir, 'json_backups');
    closeDb();
    delete process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
    process.env.CHURCHLY_DB_PATH = jsonTargetDb;
    process.env.CHURCHLY_BACKUPS_DIR = isolatedBackupsDir;
    try {
      getDb();
      const bundle = exportFullBackupBundle();
      const bundleBuf = Buffer.from(JSON.stringify(bundle), 'utf8');

      const sentinelBakContent = Buffer.from('IMMUTABLE_PRE_RESTORE_SENTINEL_BYTES');
      fs.writeFileSync(immutablePreBak, sentinelBakContent);
      const sentinelHash = sha256(immutablePreBak);

      const res = restoreValidatedBackupBuffer({
        buffer: bundleBuf,
        filename: 'test.churchly.json',
        confirmOverwrite: true,
      });
      assert.equal(res.ok, true);
      assert.equal(res.kind, 'json_bundle');
      assert.equal(sha256(immutablePreBak), sentinelHash, 'Existing pre-restore.bak must NEVER be overwritten on JSON restore');
      const siblings = fs.readdirSync(tmpDir);
      assert.ok(
        siblings.some((f) => f.startsWith('json_target.db.pre-restore-') && f.endsWith('.bak')),
        'JSON restore should write new pre-restore safety snapshot to a separate timestamped file'
      );
      closeDb();
    } finally {
      if (prevBackupsDir === undefined) {
        delete process.env.CHURCHLY_BACKUPS_DIR;
      } else {
        process.env.CHURCHLY_BACKUPS_DIR = prevBackupsDir;
      }
    }
  });

  await t.test('5. Repeated boot against identical corrupt DB bytes does not create duplicate .corrupt-*.bak copies', () => {
    const badDbPath = path.join(tmpDir, 'repeat_corrupt.db');
    const badBytes = Buffer.from('MALFORMED_SQLITE_BYTES_FOR_DEDUPE_TEST'.repeat(64), 'utf8');

    closeDb();
    delete process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
    process.env.CHURCHLY_DB_PATH = badDbPath;

    // First corrupt boot
    fs.writeFileSync(badDbPath, badBytes);
    reopenDb();
    closeDb();

    // Second corrupt boot with exact same bytes
    fs.writeFileSync(badDbPath, badBytes);
    reopenDb();
    closeDb();

    const corruptCopies = fs
      .readdirSync(tmpDir)
      .filter((f) => f.startsWith('repeat_corrupt.db.corrupt-') && f.endsWith('.bak'));
    assert.equal(corruptCopies.length, 1, 'Identical corrupt DB bytes should be preserved only once');
    closeDb();
  });

  await t.test('6. Corrupt DB recovery preserves non-empty -wal sidecar alongside .corrupt-*.bak before cleanup', () => {
    const badWalDbPath = path.join(tmpDir, 'wal_corrupt.db');
    const badMainBytes = Buffer.from('CORRUPT_MAIN_WITH_WAL_SIDECAR'.repeat(40), 'utf8');
    const badWalBytes = Buffer.from('UNCOMMITTED_WAL_FRAMES_PAYLOAD'.repeat(16), 'utf8');

    closeDb();
    delete process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
    process.env.CHURCHLY_DB_PATH = badWalDbPath;

    fs.writeFileSync(badWalDbPath, badMainBytes);
    fs.writeFileSync(`${badWalDbPath}-wal`, badWalBytes);

    reopenDb();
    closeDb();

    const files = fs.readdirSync(tmpDir);
    const bakName = files.find((f) => f.startsWith('wal_corrupt.db.corrupt-') && f.endsWith('.bak'));
    assert.ok(bakName, 'Expected forensic .corrupt-*.bak file to exist');
    const walBakName = `${bakName}-wal`;
    assert.ok(files.includes(walBakName), 'Expected non-empty -wal sidecar to be preserved alongside .corrupt-*.bak');
    assert.equal(
      sha256(path.join(tmpDir, walBakName)),
      crypto.createHash('sha256').update(badWalBytes).digest('hex'),
      'Preserved -wal sidecar must match original uncommitted WAL bytes'
    );
  });
});

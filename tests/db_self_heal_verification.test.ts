import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { closeDb, getDb, getDbPath, reopenDb, replaceDatabaseFile } from '../server/db';

test('Database Self-Healing & Restore Verification against real server/db.ts', async (t) => {
  const prevEnvPath = process.env.CHURCHLY_DB_PATH;
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-db-verify-'));

  t.after(() => {
    closeDb();
    if (prevEnvPath === undefined) {
      delete process.env.CHURCHLY_DB_PATH;
    } else {
      process.env.CHURCHLY_DB_PATH = prevEnvPath;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  await t.test('Scenario 1: Missing DB triggers pure-TS self-heal with SVD translation & full schema', () => {
    const dbFile = path.join(tmpRoot, 's1_fresh.db');
    closeDb();
    process.env.CHURCHLY_DB_PATH = dbFile;

    const db = getDb();
    assert.strictEqual(path.resolve(getDbPath()), path.resolve(dbFile));
    const tr = db.prepare("SELECT code FROM translations WHERE code = 'SVD'").get() as { code: string } | undefined;
    const john = db.prepare("SELECT code FROM books WHERE code = 'JHN'").get() as { code: string } | undefined;
    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>
    ).map((r) => r.name);

    assert.strictEqual(tr?.code, 'SVD');
    assert.strictEqual(john?.code, 'JHN');
    for (const required of ['verses', 'verses_fts', 'favorite_verses', 'hymns', 'hymn_slides', 'service_plans', 'broadcast_permissions', 'ai_memories']) {
      assert.ok(tables.includes(required), `Missing required table ${required}`);
    }
    closeDb();
  });

  await t.test('Scenario 2: Existing healthy DB preserves custom operational records across reopenDb()', () => {
    const dbFile = path.join(tmpRoot, 's2_preserve.db');
    closeDb();
    process.env.CHURCHLY_DB_PATH = dbFile;

    const db1 = getDb();
    db1.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('church_name', 'St. Mark Church')").run();
    db1.prepare("INSERT INTO church_members (name, role) VALUES ('Custom Member X', 'servant')").run();

    const db2 = reopenDb();
    const setting = db2.prepare("SELECT value FROM app_settings WHERE key = 'church_name'").get() as { value: string };
    const member = db2.prepare("SELECT name FROM church_members WHERE name = 'Custom Member X'").get() as { name: string };
    assert.strictEqual(setting.value, 'St. Mark Church');
    assert.strictEqual(member.name, 'Custom Member X');
    closeDb();
  });

  await t.test('Scenario 3: Corrupt / truncated non-empty DB creates forensic backup before self-heal', () => {
    const dbFile = path.join(tmpRoot, 's3_corrupt.db');
    closeDb();
    process.env.CHURCHLY_DB_PATH = dbFile;
    fs.writeFileSync(dbFile, Buffer.alloc(512, 0xaa));

    const db = getDb();
    const hasBooks = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='books'").get();
    assert.ok(hasBooks, 'Recovered DB should contain books table');

    const files = fs.readdirSync(tmpRoot);
    assert.ok(
      files.some((f) => f.startsWith('s3_corrupt.db.corrupt-') && f.endsWith('.bak')),
      'Corrupt DB file should be backed up before self-heal'
    );
    closeDb();
  });

  await t.test('Scenario 4: Idempotent repeated reopenDb() does not duplicate built-in templates or roles', () => {
    const dbFile = path.join(tmpRoot, 's4_idem.db');
    closeDb();
    process.env.CHURCHLY_DB_PATH = dbFile;

    getDb();
    reopenDb();
    const db = reopenDb();
    const tplCount = (db.prepare('SELECT COUNT(*) AS c FROM presentation_templates').get() as { c: number }).c;
    const roleCount = (db.prepare('SELECT COUNT(*) AS c FROM broadcast_permissions').get() as { c: number }).c;
    assert.strictEqual(tplCount, 8);
    assert.strictEqual(roleCount, 4);
    closeDb();
  });

  await t.test('Scenario 5: replaceDatabaseFile rejects invalid/corrupt uploads without touching active DB', () => {
    const dbFile = path.join(tmpRoot, 's5_restore_guard.db');
    closeDb();
    process.env.CHURCHLY_DB_PATH = dbFile;

    const db = getDb();
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('guard_marker', 'keep_me')").run();

    // Fake header followed by zero bytes
    const fakeSqlite = Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(2048, 0)]);
    assert.throws(() => replaceDatabaseFile(fakeSqlite), /file is not a database|missing required/i);

    // Valid empty SQLite DB without Churchly 'books' table
    const bareDbPath = path.join(tmpRoot, 'bare.db');
    const bare = new DatabaseSync(bareDbPath);
    bare.exec('CREATE TABLE foo (id INTEGER PRIMARY KEY); INSERT INTO foo VALUES (1);');
    bare.close();
    const bareBuf = fs.readFileSync(bareDbPath);
    assert.throws(() => replaceDatabaseFile(bareBuf), /missing required/i);

    const active = getDb();
    const marker = active.prepare("SELECT value FROM app_settings WHERE key = 'guard_marker'").get() as { value: string };
    assert.strictEqual(marker.value, 'keep_me');
    closeDb();
  });

  await t.test('Scenario 6: replaceDatabaseFile cleanly swaps valid SQLite DB with Windows-safe handle close', () => {
    const dbFile = path.join(tmpRoot, 's6_target.db');
    const donorFile = path.join(tmpRoot, 's6_donor.db');

    closeDb();
    process.env.CHURCHLY_DB_PATH = donorFile;
    const donor = getDb();
    donor.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('restored_marker', 'from_donor')").run();
    closeDb();
    const donorBuf = fs.readFileSync(donorFile);

    process.env.CHURCHLY_DB_PATH = dbFile;
    const target = getDb();
    target.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('restored_marker', 'old_target')").run();

    replaceDatabaseFile(donorBuf);
    const after = getDb();
    const row = after.prepare("SELECT value FROM app_settings WHERE key = 'restored_marker'").get() as { value: string };
    assert.strictEqual(row.value, 'from_donor');
    assert.ok(fs.existsSync(`${dbFile}.pre-restore.bak`), 'Pre-restore backup created');
    closeDb();
  });

  await t.test('Scenario 7: Exclusive lock contention does not wipe or overwrite existing DB', () => {
    const dbFile = path.join(tmpRoot, 's7_locked.db');
    closeDb();
    process.env.CHURCHLY_DB_PATH = dbFile;
    const seed = getDb();
    seed.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('lock_marker', 'untouched')").run();
    closeDb();

    const locker = new DatabaseSync(dbFile);
    locker.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE;');
    try {
      assert.throws(() => getDb(), /locked|busy/i);
    } finally {
      locker.exec('COMMIT;');
      locker.close();
    }

    const reopened = getDb();
    const row = reopened.prepare("SELECT value FROM app_settings WHERE key = 'lock_marker'").get() as { value: string };
    assert.strictEqual(row.value, 'untouched');
    closeDb();
  });
});

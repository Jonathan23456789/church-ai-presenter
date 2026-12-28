// © 2026 Jonathan. All Rights Reserved.
// Phase 2 regression tests: safe DB recovery order, WAL/SHM cleanup, quarantine dedup/cap,
// strict reference manifest enforcement, and production startup configuration.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { restoreDatabaseFromPackage } from '../server/db';
import {
  closeReferenceDb,
  getReferenceDb,
  ReferenceDatabaseError,
} from '../server/referenceDb';

const VERIFIED_BACKUP = path.resolve(
  process.cwd(),
  'data',
  'backups',
  'churchly_full_verified_2026-12-28.sqlite'
);
const REF_DB = path.resolve(process.cwd(), 'data', 'reference', 'churchly_reference.db');
const REF_MANIFEST = path.resolve(
  process.cwd(),
  'data',
  'reference',
  'churchly_reference.manifest.json'
);

function sha256(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function makeTmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Phase 2 Recovery 1: recovers corrupt DB from valid .sqlite backup and clears stale WAL/SHM', (t) => {
  const tmp = makeTmpDir('churchly-p2-bak-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const backupsDir = path.join(tmp, 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const bakCopy = path.join(backupsDir, 'churchly_full_verified_2026-12-28.sqlite');
  fs.copyFileSync(VERIFIED_BACKUP, bakCopy);

  const targetDb = path.join(tmp, 'active.db');
  fs.writeFileSync(targetDb, Buffer.from('corrupt-bytes-not-sqlite'));
  fs.writeFileSync(`${targetDb}-wal`, Buffer.from('stale-wal-bytes'));
  fs.writeFileSync(`${targetDb}-shm`, Buffer.from('stale-shm-bytes'));

  const ok = restoreDatabaseFromPackage(targetDb, {
    treatAsProduction: true,
    backupsDir,
    refDbPath: path.join(tmp, 'missing_ref.db'),
    packageZipPath: path.join(tmp, 'missing.zip'),
    bibleScriptPath: path.join(tmp, 'missing.py'),
  });
  assert.equal(ok, true);
  assert.equal(sha256(targetDb), sha256(VERIFIED_BACKUP));
  assert.equal(fs.existsSync(`${targetDb}-wal`), false, 'stale WAL must be cleared');
  assert.equal(fs.existsSync(`${targetDb}-shm`), false, 'stale SHM must be cleared');
  const db = new DatabaseSync(targetDb, { readOnly: true });
  try {
    assert.equal((db.prepare('SELECT COUNT(*) AS c FROM books').get() as { c: number }).c, 66);
    assert.equal((db.prepare('SELECT COUNT(*) AS c FROM verses').get() as { c: number }).c, 62202);
    assert.equal((db.prepare('SELECT COUNT(*) AS c FROM hymns').get() as { c: number }).c, 22);
    assert.equal((db.prepare('SELECT COUNT(*) AS c FROM bible_commentaries').get() as { c: number }).c, 10);
  } finally {
    db.close();
  }
});

test('Phase 2 Recovery 2: recovers corrupt DB from verified reference DB when no backup exists', (t) => {
  const tmp = makeTmpDir('churchly-p2-ref-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const targetDb = path.join(tmp, 'active.db');
  fs.writeFileSync(targetDb, Buffer.from('truncated-bad-db'));

  const ok = restoreDatabaseFromPackage(targetDb, {
    treatAsProduction: true,
    backupsDir: path.join(tmp, 'empty_backups'),
    refDbPath: REF_DB,
    refManifestPath: REF_MANIFEST,
    packageZipPath: path.join(tmp, 'missing.zip'),
    bibleScriptPath: path.join(tmp, 'missing.py'),
  });
  assert.equal(ok, true);
  assert.equal(sha256(targetDb), sha256(REF_DB));
  // Verify restored DB is writable (0o644) rather than 0o444
  const mode = fs.statSync(targetDb).mode & 0o200;
  assert.ok(mode !== 0, 'restored active DB must be owner-writable');
});

test('Phase 2 Recovery 3: refuses corrupt/incomplete candidates and manifest mismatch with no stub fallback', (t) => {
  const tmp = makeTmpDir('churchly-p2-reject-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const backupsDir = path.join(tmp, 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  // Write a fake >1MB non-SQLite backup
  fs.writeFileSync(path.join(backupsDir, 'bad.sqlite'), Buffer.alloc(1_200_000, 0x42));
  // Write a valid manifest with a wrong checksum for the reference DB
  const badManifest = path.join(tmp, 'bad.manifest.json');
  fs.writeFileSync(
    badManifest,
    JSON.stringify({
      reference_db_bytes: fs.statSync(REF_DB).size,
      reference_db_sha256: '0'.repeat(64),
    })
  );

  const targetDb = path.join(tmp, 'active.db');
  const ok = restoreDatabaseFromPackage(targetDb, {
    treatAsProduction: true,
    backupsDir,
    refDbPath: REF_DB,
    refManifestPath: badManifest,
    packageZipPath: path.join(tmp, 'missing.zip'),
    bibleScriptPath: path.join(tmp, 'missing.py'),
  });
  assert.equal(ok, false);
  assert.equal(fs.existsSync(targetDb), false, 'must NEVER create a stub DB on failure');
});

test('Phase 2 Recovery 4: deduplicates identical invalid snapshots and caps repeated quarantine copies', (t) => {
  const tmp = makeTmpDir('churchly-p2-quar-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const targetDb = path.join(tmp, 'active.db');
  const invalidPayload = Buffer.from('repeat-corrupt-header-1234567890');
  fs.writeFileSync(targetDb, invalidPayload);

  // Trigger 5 recovery attempts with distinct WAL payloads for the exact same invalid main DB
  for (let i = 0; i < 5; i += 1) {
    fs.writeFileSync(`${targetDb}-wal`, Buffer.from(`wal-variant-${i}`));
    restoreDatabaseFromPackage(targetDb, {
      treatAsProduction: true,
      backupsDir: path.join(tmp, 'none'),
      refDbPath: path.join(tmp, 'none.db'),
      packageZipPath: path.join(tmp, 'none.zip'),
      bibleScriptPath: path.join(tmp, 'none.py'),
    });
  }
  const corruptFiles = fs
    .readdirSync(tmp)
    .filter((f) => f.startsWith('active.db.corrupt-') && f.endsWith('.bak'));
  assert.equal(corruptFiles.length, 3, 'quarantine copies for the same invalid main DB hash must be capped at 3');
});

test('Phase 2 Reference Strict Manifest: throws ReferenceDatabaseError if manifest is missing in strict mode', (t) => {
  const tmp = makeTmpDir('churchly-p2-man-');
  t.after(() => {
    closeReferenceDb();
    delete process.env.CHURCHLY_REFERENCE_DB_PATH;
    delete process.env.CHURCHLY_REFERENCE_MANIFEST_PATH;
    delete process.env.CHURCHLY_STRICT_REFERENCE_DB;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  process.env.CHURCHLY_REFERENCE_DB_PATH = REF_DB;
  process.env.CHURCHLY_REFERENCE_MANIFEST_PATH = path.join(tmp, 'missing.manifest.json');
  process.env.CHURCHLY_STRICT_REFERENCE_DB = '1';
  closeReferenceDb();

  assert.throws(
    () => getReferenceDb(),
    (err: unknown) => err instanceof ReferenceDatabaseError && /manifest is missing/i.test((err as Error).message)
  );
});

test('Phase 2 Production Startup Config: tsx in dependencies and server.ts respects process.env.PORT in production', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  };
  assert.ok(pkg.dependencies.tsx, 'tsx must be in production dependencies');
  assert.equal(pkg.devDependencies.tsx, undefined, 'tsx should not remain duplicated in devDependencies');
  assert.match(pkg.scripts.start, /NODE_ENV=production\s+tsx\s+server\.ts/);

  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.match(
    serverSrc,
    /process\.env\.NODE_ENV === 'production'\s*\?\s*Number\(process\.env\.PORT\) \|\| 3000\s*:\s*3000/,
    'server.ts must use Number(process.env.PORT) || 3000 in production'
  );
});

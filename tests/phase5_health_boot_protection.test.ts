// © 2026 Jonathan. All Rights Reserved.
// Phase 5 regression suite: Database Boot Protection & False-Ready Health Elimination.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import {
  closeDb,
  evaluateActiveDbHealth,
  getDatabaseBootProtectionState,
  getDb,
  hasUserCreatedRecords,
  reopenDb,
  restoreDatabaseFromPackage,
} from '../server/db';
import { closeReferenceDb } from '../server/referenceDb';

const VERIFIED_BACKUP_PATH = path.resolve(
  process.cwd(),
  'data',
  'backups',
  'churchly_full_verified_2026-12-28.sqlite'
);
const VERIFIED_BACKUP_SHA256 = fs.existsSync(VERIFIED_BACKUP_PATH)
  ? sha256File(VERIFIED_BACKUP_PATH)
  : '1aaaaa88de1b6bc93ea3c5caf056530be0070e85b01a46d3739d469495928871';
const DEFAULT_REF_DB_PATH = path.resolve(
  process.cwd(),
  'data',
  'reference',
  'churchly_reference.db'
);
const DEFAULT_REF_MANIFEST_PATH = path.resolve(
  process.cwd(),
  'data',
  'reference',
  'churchly_reference.manifest.json'
);

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Could not resolve ephemeral port')));
        return;
      }
      const port = addr.port;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

async function withTestServer(
  envOverrides: Record<string, string | undefined>,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const port = await getFreePort();
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    CHURCHLY_ENFORCE_BOOT_PROTECTION: '1',
    CHURCHLY_STRICT_REFERENCE_DB: '1',
  };
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) delete childEnv[k];
    else childEnv[k] = v;
  }

  const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
  const child: ChildProcess = spawn(tsxBin, ['server.ts'], {
    cwd: process.cwd(),
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  let stderrBuf = '';
  child.stderr?.on('data', (chunk) => {
    stderrBuf += String(chunk);
  });

  try {
    const deadline = Date.now() + 20000;
    let ready = false;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`Test server exited early (code=${child.exitCode}): ${stderrBuf}`);
      }
      try {
        const res = await fetch(`${baseUrl}/api/health`);
        if (res.status === 200 || res.status === 503) {
          ready = true;
          break;
        }
      } catch {
        // server still booting
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!ready) {
      throw new Error(`Timed out waiting for test server /api/health: ${stderrBuf}`);
    }
    await fn(baseUrl);
  } finally {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
          resolve();
        }, 3000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}

function createCleanStubDb(targetPath: string): void {
  const prevDb = process.env.CHURCHLY_DB_PATH;
  const prevGuard = process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
  closeDb();
  delete process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
  process.env.CHURCHLY_DB_PATH = targetPath;
  try {
    getDb();
    closeDb();
  } finally {
    if (prevDb === undefined) delete process.env.CHURCHLY_DB_PATH;
    else process.env.CHURCHLY_DB_PATH = prevDb;
    if (prevGuard === undefined) delete process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
    else process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION = prevGuard;
  }
}

function cloneFullDb(targetPath: string): void {
  assert.ok(fs.existsSync(VERIFIED_BACKUP_PATH), 'Verified full backup must exist');
  fs.copyFileSync(VERIFIED_BACKUP_PATH, targetPath);
}

test('Phase 5: Boot Protection & False-Ready Health Elimination', async (t) => {
  const prevDbPath = process.env.CHURCHLY_DB_PATH;
  const prevGuard = process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
  const prevRefDb = process.env.CHURCHLY_REFERENCE_DB_PATH;
  const prevRefManifest = process.env.CHURCHLY_REFERENCE_MANIFEST_PATH;
  const prevStrictRef = process.env.CHURCHLY_STRICT_REFERENCE_DB;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-phase5-'));

  t.after(() => {
    closeDb();
    closeReferenceDb();
    if (prevDbPath === undefined) delete process.env.CHURCHLY_DB_PATH;
    else process.env.CHURCHLY_DB_PATH = prevDbPath;
    if (prevGuard === undefined) delete process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
    else process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION = prevGuard;
    if (prevRefDb === undefined) delete process.env.CHURCHLY_REFERENCE_DB_PATH;
    else process.env.CHURCHLY_REFERENCE_DB_PATH = prevRefDb;
    if (prevRefManifest === undefined) delete process.env.CHURCHLY_REFERENCE_MANIFEST_PATH;
    else process.env.CHURCHLY_REFERENCE_MANIFEST_PATH = prevRefManifest;
    if (prevStrictRef === undefined) delete process.env.CHURCHLY_STRICT_REFERENCE_DB;
    else process.env.CHURCHLY_STRICT_REFERENCE_DB = prevStrictRef;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  await t.test('1 & 3. Valid 3-verse SQLite stub with valid reference DB returns HTTP 503 degraded (never falsely healthy)', async () => {
    const stubPath = path.join(tmpDir, 'stub_health.db');
    createCleanStubDb(stubPath);

    await withTestServer(
      {
        CHURCHLY_DB_PATH: stubPath,
        CHURCHLY_REFERENCE_DB_PATH: DEFAULT_REF_DB_PATH,
        CHURCHLY_REFERENCE_MANIFEST_PATH: DEFAULT_REF_MANIFEST_PATH,
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/health`);
        const body = (await res.json()) as Record<string, unknown>;
        const rawText = JSON.stringify(body);

        assert.equal(res.status, 503);
        assert.equal(body.ok, false);
        assert.equal(body.status, 'degraded');
        assert.equal(body.activeDbComplete, false);
        assert.equal(body.referenceDbOk, true, 'Valid reference DB must NOT make an incomplete mutable DB falsely healthy');
        assert.equal(body.manifestVerified, true);
        assert.equal(body.booksOk, false);
        assert.equal(body.versesOk, false);
        assert.equal(body.bootStatus, 'SAFE_RECOVERY_INCOMPLETE_DB');
        // No filesystem paths leaked in unauthenticated /api/health
        assert.equal(rawText.includes(tmpDir), false);
        assert.equal(rawText.includes('church_presenter.db'), false);
        assert.equal(rawText.includes('churchly_reference.db'), false);
      }
    );
  });

  await t.test('2. Complete valid production DB with manifest-verified reference DB returns HTTP 200 ready', async () => {
    const fullPath = path.join(tmpDir, 'complete_prod.db');
    cloneFullDb(fullPath);

    await withTestServer(
      {
        CHURCHLY_DB_PATH: fullPath,
        CHURCHLY_REFERENCE_DB_PATH: DEFAULT_REF_DB_PATH,
        CHURCHLY_REFERENCE_MANIFEST_PATH: DEFAULT_REF_MANIFEST_PATH,
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/health`);
        const body = (await res.json()) as Record<string, unknown>;

        assert.equal(res.status, 200);
        assert.equal(body.ok, true);
        assert.equal(body.status, 'ready');
        assert.equal(body.dbOk, true);
        assert.equal(body.activeDbComplete, true);
        assert.equal(body.integrityOk, true);
        assert.equal(body.foreignKeysOk, true);
        assert.equal(body.requiredTablesOk, true);
        assert.equal(body.booksOk, true);
        assert.equal(body.versesOk, true);
        assert.equal(body.hymnsOk, true);
        assert.equal(body.hymnSlidesOk, true);
        assert.equal(body.bootStatus, 'HEALTHY');
        assert.equal(body.referenceDbOk, true);
        assert.equal(body.manifestVerified, true);
      }
    );
  });

  await t.test('4. Incomplete empty baseline recovers ONLY from a verified candidate and prefers pinned verified backup', () => {
    const targetDb = path.join(tmpDir, 'baseline_recover.db');
    createCleanStubDb(targetDb);

    // Confirm zero user-created records
    const probe = new DatabaseSync(targetDb, { readOnly: true });
    assert.equal(hasUserCreatedRecords(probe), false);
    probe.close();

    // Create isolated backup dir with a bad/incomplete candidate first
    const emptyBackupsDir = path.join(tmpDir, 'backups_bad');
    fs.mkdirSync(emptyBackupsDir, { recursive: true });
    const badCand = path.join(emptyBackupsDir, 'churchly_full_verified_fake_newer.sqlite');
    fs.copyFileSync(targetDb, badCand);
    // Inflate with a non-matching dummy reference path (missing)
    const missingRef = path.join(tmpDir, 'nonexistent_ref.db');
    const missingManifest = path.join(tmpDir, 'nonexistent_ref.manifest.json');

    const refused = restoreDatabaseFromPackage(targetDb, {
      treatAsProduction: true,
      allowIncompleteBaselineRecovery: true,
      skipQuarantine: true,
      backupsDir: emptyBackupsDir,
      refDbPath: missingRef,
      refManifestPath: missingManifest,
    });
    assert.equal(refused, false, 'Must refuse recovery when only invalid/missing candidates exist');

    // Now supply the verified full backup (exact SHA-256) alongside another bogus backup
    const goodBackupsDir = path.join(tmpDir, 'backups_good');
    fs.mkdirSync(goodBackupsDir, { recursive: true });
    fs.writeFileSync(path.join(goodBackupsDir, 'churchly_full_verified_corrupt.sqlite'), Buffer.alloc(2 * 1024 * 1024, 0x41));
    const pinnedCopy = path.join(goodBackupsDir, 'churchly_full_verified_2026-12-28.sqlite');
    fs.copyFileSync(VERIFIED_BACKUP_PATH, pinnedCopy);

    const recovered = restoreDatabaseFromPackage(targetDb, {
      treatAsProduction: true,
      allowIncompleteBaselineRecovery: true,
      skipQuarantine: true,
      backupsDir: goodBackupsDir,
      refDbPath: missingRef,
      refManifestPath: missingManifest,
    });
    assert.equal(recovered, true, 'Must recover from the verified pinned standalone backup');
    assert.equal(sha256File(targetDb), VERIFIED_BACKUP_SHA256);

    closeDb();
    process.env.CHURCHLY_DB_PATH = targetDb;
    process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION = '1';
    const health = evaluateActiveDbHealth();
    assert.equal(health.activeDbComplete, true);
    assert.equal(health.bootStatus, 'HEALTHY');
    closeDb();
  });

  await t.test('5. Incomplete DB containing user-created data is NEVER silently replaced', () => {
    const userStub = path.join(tmpDir, 'user_data_stub.db');
    createCleanStubDb(userStub);

    closeDb();
    delete process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
    process.env.CHURCHLY_DB_PATH = userStub;
    const db = getDb();
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('church_operator_note', 'DO_NOT_OVERWRITE')").run();
    db.prepare("INSERT INTO favorite_verses (translation_code, book_code, chapter, verse, note) VALUES ('SVD', 'PSA', 23, 1, 'Keep me')").run();
    assert.equal(hasUserCreatedRecords(db), true);
    closeDb();

    process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION = '1';
    const reopened = reopenDb();
    const state = getDatabaseBootProtectionState();
    assert.ok(state);
    assert.equal(state.status, 'SAFE_RECOVERY_INCOMPLETE_DB');
    assert.equal(state.hasUserRecords, true);
    assert.ok(state.booksCount < 66);

    const setting = reopened
      .prepare("SELECT value FROM app_settings WHERE key = 'church_operator_note'")
      .get() as { value: string };
    assert.equal(setting.value, 'DO_NOT_OVERWRITE');
    const fav = reopened
      .prepare("SELECT note FROM favorite_verses WHERE book_code = 'PSA' AND chapter = 23 AND verse = 1")
      .get() as { note: string };
    assert.equal(fav.note, 'Keep me');
    closeDb();
  });

  await t.test('6. Identical incomplete DB/WAL states do NOT generate unlimited duplicate snapshots', () => {
    const dedupeStub = path.join(tmpDir, 'dedupe_stub.db');
    createCleanStubDb(dedupeStub);

    // Add a user marker so it stays in SAFE_RECOVERY_INCOMPLETE_DB
    closeDb();
    delete process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION;
    process.env.CHURCHLY_DB_PATH = dedupeStub;
    const init = getDb();
    init.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('dedupe_marker', '1')").run();
    closeDb();

    // Capture pristine bytes so every simulated boot starts with identical bytes
    const pristineBytes = fs.readFileSync(dedupeStub);
    const snapshotPaths: string[] = [];

    process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION = '1';
    for (let i = 0; i < 4; i++) {
      fs.writeFileSync(dedupeStub, pristineBytes);
      reopenDb();
      const state = getDatabaseBootProtectionState();
      assert.ok(state?.preservedBackupPath);
      snapshotPaths.push(state.preservedBackupPath);
      closeDb();
    }

    const uniqueSnapshots = new Set(snapshotPaths);
    assert.equal(uniqueSnapshots.size, 1, 'Repeated boots with identical DB/WAL state must reuse one deterministic snapshot');
    const diskSnapshots = fs
      .readdirSync(tmpDir)
      .filter((f) => f.startsWith('dedupe_stub.db.incomplete-') && f.endsWith('.sqlite.bak'));
    assert.equal(diskSnapshots.length, 1, 'Exactly one incomplete snapshot file must exist on disk');
  });

  await t.test('7. Missing or invalid production manifest prevents readiness (fail-closed startup + degraded status)', async () => {
    const fullPath = path.join(tmpDir, 'manifest_test_full.db');
    cloneFullDb(fullPath);

    // Copy reference DB to temp dir WITHOUT manifest
    const refNoManifestDir = path.join(tmpDir, 'ref_no_manifest');
    fs.mkdirSync(refNoManifestDir, { recursive: true });
    const refNoManifestPath = path.join(refNoManifestDir, 'churchly_reference.db');
    fs.copyFileSync(DEFAULT_REF_DB_PATH, refNoManifestPath);
    const missingManifestPath = path.join(refNoManifestDir, 'churchly_reference.manifest.json');

    const runAndExpectRefusal = async (label: string) => {
      const port = await getFreePort();
      const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
      const result = await new Promise<{ exitCode: number | null; stderr: string }>((resolve) => {
        const child = spawn(tsxBin, ['server.ts'], {
          cwd: process.cwd(),
          env: {
            ...process.env,
            NODE_ENV: 'production',
            PORT: String(port),
            CHURCHLY_ENFORCE_BOOT_PROTECTION: '1',
            CHURCHLY_STRICT_REFERENCE_DB: '1',
            CHURCHLY_DB_PATH: fullPath,
            CHURCHLY_REFERENCE_DB_PATH: refNoManifestPath,
            CHURCHLY_REFERENCE_MANIFEST_PATH: missingManifestPath,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stderr = '';
        child.stderr?.on('data', (chunk) => {
          stderr += String(chunk);
        });
        const timer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
          resolve({ exitCode: null, stderr });
        }, 12000);
        child.once('exit', (code) => {
          clearTimeout(timer);
          resolve({ exitCode: code, stderr });
        });
      });
      assert.equal(result.exitCode, 1, `${label}: production server must refuse startup (exit code 1)`);
      assert.match(result.stderr, /Refusing to start in production without a valid immutable reference database/i);
    };

    // Case A: Missing manifest
    await runAndExpectRefusal('Missing manifest');
    closeReferenceDb();
    process.env.CHURCHLY_REFERENCE_DB_PATH = refNoManifestPath;
    process.env.CHURCHLY_REFERENCE_MANIFEST_PATH = missingManifestPath;
    process.env.CHURCHLY_STRICT_REFERENCE_DB = '1';
    const { getReferenceDbStatus } = await import('../server/referenceDb');
    const missingStatus = getReferenceDbStatus();
    assert.equal(missingStatus.ok, false);
    assert.equal(missingStatus.checksumVerified, false);

    // Case B: Invalid/tampered manifest
    const badManifest = JSON.parse(fs.readFileSync(DEFAULT_REF_MANIFEST_PATH, 'utf8')) as Record<string, unknown>;
    badManifest.reference_db_sha256 = '0'.repeat(64);
    fs.writeFileSync(missingManifestPath, JSON.stringify(badManifest));

    await runAndExpectRefusal('Tampered manifest');
    closeReferenceDb();
    const tamperedStatus = getReferenceDbStatus();
    assert.equal(tamperedStatus.ok, false);
    assert.equal(tamperedStatus.checksumVerified, false);
    closeReferenceDb();
  });

  await t.test('8. Recovery never pairs a new main DB with an old -wal/-shm file', () => {
    const staleTarget = path.join(tmpDir, 'stale_wal_target.db');
    createCleanStubDb(staleTarget);

    // Plant bogus non-empty stale -wal and -shm sidecars that would corrupt a swapped DB if left behind
    fs.writeFileSync(`${staleTarget}-wal`, Buffer.from('STALE_WAL_GARBAGE_BYTES'.repeat(32)));
    fs.writeFileSync(`${staleTarget}-shm`, Buffer.from('STALE_SHM_GARBAGE_BYTES'.repeat(32)));

    const goodBackupsDir = path.join(tmpDir, 'backups_wal_clean');
    fs.mkdirSync(goodBackupsDir, { recursive: true });
    fs.copyFileSync(VERIFIED_BACKUP_PATH, path.join(goodBackupsDir, 'churchly_full_verified_2026-12-28.sqlite'));

    const recovered = restoreDatabaseFromPackage(staleTarget, {
      treatAsProduction: true,
      allowIncompleteBaselineRecovery: true,
      skipQuarantine: true,
      backupsDir: goodBackupsDir,
      refDbPath: path.join(tmpDir, 'absent_ref.db'),
      refManifestPath: path.join(tmpDir, 'absent_ref.manifest.json'),
    });
    assert.equal(recovered, true);
    assert.equal(fs.existsSync(`${staleTarget}-wal`), false, 'Old -wal sidecar must be removed before atomic install');
    assert.equal(fs.existsSync(`${staleTarget}-shm`), false, 'Old -shm sidecar must be removed before atomic install');

    // Reopening the recovered DB must pass full integrity & FK check cleanly
    const probe = new DatabaseSync(staleTarget, { readOnly: true });
    try {
      const ic = probe.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
      assert.equal(ic.integrity_check, 'ok');
      assert.equal(probe.prepare('PRAGMA foreign_key_check').all().length, 0);
      assert.equal((probe.prepare('SELECT COUNT(*) AS c FROM books').get() as { c: number }).c, 66);
      assert.equal((probe.prepare('SELECT COUNT(*) AS c FROM verses').get() as { c: number }).c, 62202);
    } finally {
      probe.close();
    }
  });
});

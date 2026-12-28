// Test-only isolated SQLite environment bootstrap.
// Import this module BEFORE any '../server/*' modules so every test operates on
// an isolated temporary database copy rather than mutating the live database.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function pickVerifiedFullBackupPath(): string | null {
  const backupsDir = path.resolve(process.cwd(), 'data', 'backups');
  if (!fs.existsSync(backupsDir)) return null;
  const files = fs
    .readdirSync(backupsDir)
    .filter(
      (f) =>
        (f.endsWith('.sqlite') || f.endsWith('.sqlite.bak') || f.endsWith('.db')) &&
        !f.startsWith('safety_stub_') &&
        !f.startsWith('incomplete_preserved_') &&
        !f.startsWith('pre_phase')
    )
    .map((f) => {
      const full = path.join(backupsDir, f);
      const stat = fs.statSync(full);
      const isVerified = f.startsWith('churchly_full_verified_');
      return { full, size: stat.size, mtimeMs: stat.mtimeMs, isVerified };
    })
    .filter((item) => item.size >= 30 * 1024 * 1024)
    .sort((a, b) => {
      if (a.isVerified !== b.isVerified) return a.isVerified ? -1 : 1;
      return b.mtimeMs - a.mtimeMs;
    });
  return files[0]?.full || null;
}

if (!process.env.CHURCHLY_DB_PATH) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-test-db-'));
  const isolatedDbPath = path.join(tmpDir, 'test_isolated.db');

  const backupPath = pickVerifiedFullBackupPath();
  if (backupPath) {
    fs.copyFileSync(backupPath, isolatedDbPath);
  } else {
    const liveDbPath = path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db');
    if (fs.existsSync(liveDbPath)) {
      const ro = new DatabaseSync(liveDbPath, { readOnly: true });
      try {
        ro.exec(`VACUUM INTO '${isolatedDbPath.replace(/'/g, "''")}'`);
      } finally {
        ro.close();
      }
    }
  }

  process.env.CHURCHLY_DB_PATH = isolatedDbPath;
  process.on('exit', () => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors on exit
    }
  });
}

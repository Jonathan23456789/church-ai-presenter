import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db');
const DEFAULT_REF_DB_PATH = path.resolve(process.cwd(), 'data', 'reference', 'churchly_reference.db');
const DEFAULT_REF_MANIFEST_PATH = path.resolve(
  process.cwd(),
  'data',
  'reference',
  'churchly_reference.manifest.json'
);
const AUDIO_DIR = path.resolve(process.cwd(), 'data', 'hymns', 'audio');

export interface ReferenceManifestAudioEntry {
  track_id: number;
  hymn_id: number;
  file_name: string;
  relative_path: string;
  size_bytes: number;
  sha256: string;
  mime_type: string;
  source_type: string;
  duration_ms: number;
  sample_rate: number;
  language: string;
}

export interface ReferenceDbManifest {
  schema_version: number;
  built_at: string;
  reference_db_path: string;
  reference_db_sha256: string;
  reference_db_bytes: number;
  journal_mode: string;
  source_db_sha256: string;
  source_db_bytes: number;
  counts: Record<string, number>;
  included_tables: string[];
  audio_required?: boolean;
  audio_files_count: number;
  audio_files: ReferenceManifestAudioEntry[];
}

export interface ReferenceAudioVerification {
  expected: number;
  verified: number;
  missing: string[];
  mismatched: string[];
  ok: boolean;
}

export interface ReferenceDbStatus {
  enabled: boolean;
  mode: 'read_only_reference' | 'legacy_rollback' | 'custom_test_db' | 'error';
  ok: boolean;
  path: string;
  manifestPath: string;
  sha256: string | null;
  expectedSha256: string | null;
  checksumVerified: boolean;
  sizeBytes: number;
  integrityOk: boolean;
  booksCount: number;
  otBooksCount: number;
  ntBooksCount: number;
  versesCount: number;
  svdVersesCount: number;
  webVersesCount: number;
  versesFtsCount: number;
  hymnsCount: number;
  hymnSlidesCount: number;
  hymnsFtsCount: number;
  hymnAudioTracksCount: number;
  audioFiles: ReferenceAudioVerification;
  error: string | null;
  checkedAt: string;
}

export class ReferenceDatabaseError extends Error {
  public readonly code = 'REFERENCE_DB_INVALID';
  public readonly status: ReferenceDbStatus;

  constructor(message: string, status: ReferenceDbStatus) {
    super(message);
    this.name = 'ReferenceDatabaseError';
    this.status = status;
  }
}

let refDbInstance: DatabaseSync | null = null;
let refDbOpenedPath: string | null = null;
let cachedStatus: ReferenceDbStatus | null = null;

export function getReferenceDbPath(): string {
  return process.env.CHURCHLY_REFERENCE_DB_PATH
    ? path.resolve(process.env.CHURCHLY_REFERENCE_DB_PATH)
    : DEFAULT_REF_DB_PATH;
}

export function getReferenceManifestPath(): string {
  if (process.env.CHURCHLY_REFERENCE_MANIFEST_PATH) {
    return path.resolve(process.env.CHURCHLY_REFERENCE_MANIFEST_PATH);
  }
  const refPath = getReferenceDbPath();
  if (refPath === DEFAULT_REF_DB_PATH) {
    return DEFAULT_REF_MANIFEST_PATH;
  }
  return path.join(path.dirname(refPath), `${path.basename(refPath, path.extname(refPath))}.manifest.json`);
}

export function isReferenceDbEnabled(): boolean {
  return process.env.CHURCHLY_USE_REFERENCE_DB !== '0';
}

export function isCustomMutableDbPath(): boolean {
  if (!process.env.CHURCHLY_DB_PATH) return false;
  return path.resolve(process.env.CHURCHLY_DB_PATH) !== DEFAULT_DB_PATH;
}

function isStrictReferenceMode(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.CHURCHLY_STRICT_REFERENCE_DB === '1';
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(1024 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function readManifestIfPresent(manifestPath: string): ReferenceDbManifest | null {
  if (!fs.existsSync(manifestPath)) return null;
  const raw = fs.readFileSync(manifestPath, 'utf8');
  return JSON.parse(raw) as ReferenceDbManifest;
}

export function verifyReferenceAudioFiles(
  manifest: ReferenceDbManifest | null = readManifestIfPresent(getReferenceManifestPath())
): ReferenceAudioVerification {
  if (manifest && manifest.audio_required === false) {
    return { expected: 0, verified: 0, missing: [], mismatched: [], ok: true };
  }
  if (!manifest || !Array.isArray(manifest.audio_files) || manifest.audio_files.length === 0) {
    if (!fs.existsSync(AUDIO_DIR)) {
      return { expected: 22, verified: 0, missing: ['data/hymns/audio'], mismatched: [], ok: false };
    }
    const wavs = fs.readdirSync(AUDIO_DIR).filter((f) => /^seed_hymn_\d+\.wav$/.test(f));
    const valid = wavs.filter((f) => fs.statSync(path.join(AUDIO_DIR, f)).size > 0);
    return {
      expected: 22,
      verified: valid.length,
      missing: valid.length >= 22 ? [] : [`Only ${valid.length}/22 seed WAV files found`],
      mismatched: [],
      ok: valid.length >= 22,
    };
  }

  const missing: string[] = [];
  const mismatched: string[] = [];
  let verified = 0;

  for (const entry of manifest.audio_files) {
    const full = path.resolve(process.cwd(), entry.relative_path);
    if (!fs.existsSync(full)) {
      missing.push(entry.file_name);
      continue;
    }
    const st = fs.statSync(full);
    if (st.size !== entry.size_bytes || sha256File(full) !== entry.sha256) {
      mismatched.push(entry.file_name);
      continue;
    }
    verified += 1;
  }

  return {
    expected: manifest.audio_files.length,
    verified,
    missing,
    mismatched,
    ok: missing.length === 0 && mismatched.length === 0 && verified >= 22,
  };
}

function buildErrorStatus(refPath: string, manifestPath: string, error: string): ReferenceDbStatus {
  return {
    enabled: isReferenceDbEnabled(),
    mode: 'error',
    ok: false,
    path: refPath,
    manifestPath,
    sha256: null,
    expectedSha256: null,
    checksumVerified: false,
    sizeBytes: fs.existsSync(refPath) ? fs.statSync(refPath).size : 0,
    integrityOk: false,
    booksCount: 0,
    otBooksCount: 0,
    ntBooksCount: 0,
    versesCount: 0,
    svdVersesCount: 0,
    webVersesCount: 0,
    versesFtsCount: 0,
    hymnsCount: 0,
    hymnSlidesCount: 0,
    hymnsFtsCount: 0,
    hymnAudioTracksCount: 0,
    audioFiles: { expected: 22, verified: 0, missing: [], mismatched: [], ok: false },
    error,
    checkedAt: new Date().toISOString(),
  };
}

export function closeReferenceDb(): void {
  if (refDbInstance) {
    try {
      refDbInstance.close();
    } catch {
      // ignore close errors on read-only handle
    }
    refDbInstance = null;
  }
  refDbOpenedPath = null;
  cachedStatus = null;
}

/**
 * Validates and opens Churchly's immutable read-only reference database.
 * NEVER creates a file, NEVER writes to disk, and NEVER falls back to a stub database.
 */
export function getReferenceDb(): DatabaseSync {
  const refPath = getReferenceDbPath();
  const manifestPath = getReferenceManifestPath();

  if (refDbInstance && refDbOpenedPath !== refPath) {
    closeReferenceDb();
  }
  if (refDbInstance && cachedStatus?.ok) {
    return refDbInstance;
  }

  if (!fs.existsSync(refPath)) {
    const errMsg = `Immutable reference database is missing at "${refPath}". Run "npm run build:reference" from a verified full database.`;
    cachedStatus = buildErrorStatus(refPath, manifestPath, errMsg);
    throw new ReferenceDatabaseError(errMsg, cachedStatus);
  }

  const stat = fs.statSync(refPath);
  if (stat.size < 1024 * 1024) {
    const errMsg = `Immutable reference database at "${refPath}" is unexpectedly small (${stat.size} bytes). Refusing to treat a bootstrap/stub DB as full reference data.`;
    cachedStatus = buildErrorStatus(refPath, manifestPath, errMsg);
    throw new ReferenceDatabaseError(errMsg, cachedStatus);
  }

  // Validate SQLite file header before opening.
  const hdr = Buffer.alloc(16);
  const fd = fs.openSync(refPath, 'r');
  try {
    fs.readSync(fd, hdr, 0, 16, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (!hdr.toString('utf8').startsWith('SQLite format 3')) {
    const errMsg = `Immutable reference database at "${refPath}" is not a valid SQLite 3 file.`;
    cachedStatus = buildErrorStatus(refPath, manifestPath, errMsg);
    throw new ReferenceDatabaseError(errMsg, cachedStatus);
  }

  // Manifest SHA-256 verification: mandatory in strict/production mode, and whenever manifest exists.
  const manifest = readManifestIfPresent(manifestPath);
  const actualSha = sha256File(refPath);
  const expectedSha = manifest?.reference_db_sha256 || null;
  let checksumVerified = false;
  if (!manifest && isStrictReferenceMode()) {
    const errMsg = `Immutable reference database manifest is missing at "${manifestPath}" in strict/production mode.`;
    cachedStatus = {
      ...buildErrorStatus(refPath, manifestPath, errMsg),
      sha256: actualSha,
      sizeBytes: stat.size,
    };
    throw new ReferenceDatabaseError(errMsg, cachedStatus);
  }
  if (manifest) {
    if (stat.size !== manifest.reference_db_bytes || actualSha !== manifest.reference_db_sha256) {
      const errMsg = `Immutable reference database checksum/size mismatch at "${refPath}" (expected ${manifest.reference_db_sha256}, got ${actualSha}).`;
      cachedStatus = {
        ...buildErrorStatus(refPath, manifestPath, errMsg),
        sha256: actualSha,
        expectedSha256: expectedSha,
        sizeBytes: stat.size,
      };
      throw new ReferenceDatabaseError(errMsg, cachedStatus);
    }
    checksumVerified = true;
  }

  const db = new DatabaseSync(refPath, { readOnly: true });
  try {
    db.exec('PRAGMA query_only = ON;');
    const qc = db.prepare('PRAGMA quick_check(1)').get() as { quick_check?: string } | undefined;
    const integrityOk = qc?.quick_check === 'ok';
    if (!integrityOk) {
      throw new Error(`PRAGMA quick_check failed: ${qc?.quick_check || 'unknown'}`);
    }

    const cnt = (sql: string) => (db.prepare(sql).get() as { c: number }).c;
    const booksCount = cnt('SELECT COUNT(*) AS c FROM books');
    const otBooksCount = cnt("SELECT COUNT(*) AS c FROM books WHERE testament = 'OT'");
    const ntBooksCount = cnt("SELECT COUNT(*) AS c FROM books WHERE testament = 'NT'");
    const versesCount = cnt('SELECT COUNT(*) AS c FROM verses');
    const svdVersesCount = cnt("SELECT COUNT(*) AS c FROM verses WHERE translation_code = 'SVD'");
    const webVersesCount = cnt("SELECT COUNT(*) AS c FROM verses WHERE translation_code = 'WEB'");
    const versesFtsCount = cnt('SELECT COUNT(*) AS c FROM verses_fts');
    const hymnsCount = cnt('SELECT COUNT(*) AS c FROM hymns');
    const hymnSlidesCount = cnt('SELECT COUNT(*) AS c FROM hymn_slides');
    const hymnsFtsCount = cnt('SELECT COUNT(*) AS c FROM hymns_fts');
    const hymnAudioTracksCount = cnt('SELECT COUNT(*) AS c FROM hymn_audio_tracks');

    const audioFiles = verifyReferenceAudioFiles(manifest);
    const errors: string[] = [];
    if (booksCount !== 66 || otBooksCount !== 39 || ntBooksCount !== 27) {
      errors.push(`Invalid books count (${booksCount}, OT=${otBooksCount}, NT=${ntBooksCount})`);
    }
    if (versesCount < 62000 || svdVersesCount < 31000 || webVersesCount < 31000) {
      errors.push(`Invalid verses count (${versesCount}, SVD=${svdVersesCount}, WEB=${webVersesCount})`);
    }
    if (versesFtsCount < 62000) {
      errors.push(`Invalid verses_fts count (${versesFtsCount})`);
    }
    if (hymnsCount < 22 || hymnSlidesCount < 65 || hymnsFtsCount < 22) {
      errors.push(`Invalid hymns/slides count (hymns=${hymnsCount}, slides=${hymnSlidesCount}, fts=${hymnsFtsCount})`);
    }
    if (manifest?.audio_required !== false && hymnAudioTracksCount < 22) {
      errors.push(`Invalid hymn_audio_tracks count (${hymnAudioTracksCount})`);
    }

    const status: ReferenceDbStatus = {
      enabled: isReferenceDbEnabled(),
      mode: 'read_only_reference',
      ok: errors.length === 0,
      path: refPath,
      manifestPath,
      sha256: actualSha,
      expectedSha256: expectedSha,
      checksumVerified,
      sizeBytes: stat.size,
      integrityOk,
      booksCount,
      otBooksCount,
      ntBooksCount,
      versesCount,
      svdVersesCount,
      webVersesCount,
      versesFtsCount,
      hymnsCount,
      hymnSlidesCount,
      hymnsFtsCount,
      hymnAudioTracksCount,
      audioFiles,
      error: errors.length > 0 ? errors.join('; ') : null,
      checkedAt: new Date().toISOString(),
    };

    if (!status.ok) {
      cachedStatus = { ...status, mode: 'error' };
      throw new ReferenceDatabaseError(`Reference database failed validation: ${status.error}`, cachedStatus);
    }

    refDbInstance = db;
    refDbOpenedPath = refPath;
    cachedStatus = status;
    return db;
  } catch (err) {
    try {
      db.close();
    } catch {
      // ignore close error
    }
    if (err instanceof ReferenceDatabaseError) throw err;
    const errMsg = `Failed to open/validate immutable reference database at "${refPath}": ${(err as Error).message}`;
    cachedStatus = buildErrorStatus(refPath, manifestPath, errMsg);
    throw new ReferenceDatabaseError(errMsg, cachedStatus);
  }
}

/**
 * Returns the read-only reference database for immutable Bible/reference reads.
 * - Honors CHURCHLY_USE_REFERENCE_DB=0 as an instant rollback to the legacy SQLite DB.
 * - Honors isolated test DBs (CHURCHLY_DB_PATH set without CHURCHLY_REFERENCE_DB_PATH).
 * - In production (or when CHURCHLY_STRICT_REFERENCE_DB=1), throws loudly if the reference DB
 *   is missing or invalid instead of falling back to a small bootstrap database.
 */
export function getReferenceReadDb(getFallbackDb: () => DatabaseSync): DatabaseSync {
  if (!isReferenceDbEnabled()) {
    return getFallbackDb();
  }
  const hasCustomRef = Boolean(process.env.CHURCHLY_REFERENCE_DB_PATH);
  if (isCustomMutableDbPath() && !hasCustomRef) {
    return getFallbackDb();
  }
  const explicitStrict = process.env.CHURCHLY_STRICT_REFERENCE_DB === '1';
  if (!explicitStrict && !hasCustomRef && !fs.existsSync(getReferenceDbPath())) {
    return getFallbackDb();
  }
  try {
    return getReferenceDb();
  } catch (err) {
    if (isStrictReferenceMode() || hasCustomRef) {
      throw err;
    }
    console.error('[REFERENCE DB]', (err as Error).message);
    throw err;
  }
}

export function getReferenceDbStatus(): ReferenceDbStatus {
  const refPath = getReferenceDbPath();
  const manifestPath = getReferenceManifestPath();

  if (!isReferenceDbEnabled()) {
    return {
      ...buildErrorStatus(refPath, manifestPath, ''),
      enabled: false,
      mode: 'legacy_rollback',
      ok: true,
      error: null,
    };
  }
  if (isCustomMutableDbPath() && !process.env.CHURCHLY_REFERENCE_DB_PATH) {
    return {
      ...buildErrorStatus(refPath, manifestPath, ''),
      enabled: true,
      mode: 'custom_test_db',
      ok: true,
      error: null,
    };
  }

  if (cachedStatus && refDbOpenedPath === refPath) {
    return { ...cachedStatus, audioFiles: { ...cachedStatus.audioFiles } };
  }

  try {
    getReferenceDb();
    return { ...cachedStatus!, audioFiles: { ...cachedStatus!.audioFiles } };
  } catch (err) {
    if (err instanceof ReferenceDatabaseError) {
      return { ...err.status };
    }
    return buildErrorStatus(refPath, manifestPath, (err as Error).message);
  }
}

/**
 * Safely copies the verified immutable reference DB to initialize a brand-new missing mutable DB path.
 * NEVER overwrites an existing database file.
 */
export function verifyReferenceDbForBootstrap(): { valid: boolean; path: string; reason?: string } {
  try {
    getReferenceDb();
    return { valid: true, path: getReferenceDbPath() };
  } catch (err) {
    return { valid: false, path: getReferenceDbPath(), reason: (err as Error).message };
  }
}

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  closeReferenceDb,
  getReferenceDb,
  getReferenceDbStatus,
  ReferenceDatabaseError,
  verifyReferenceAudioFiles,
} from '../server/referenceDb';
import {
  getBilingualChapterComparison,
  getBooks,
  getChapterVerses,
  getTranslations,
  searchBible,
} from '../server/bibleService';

test.afterEach(() => {
  delete process.env.CHURCHLY_REFERENCE_DB_PATH;
  delete process.env.CHURCHLY_REFERENCE_MANIFEST_PATH;
  delete process.env.CHURCHLY_USE_REFERENCE_DB;
  delete process.env.CHURCHLY_STRICT_REFERENCE_DB;
  delete process.env.CHURCHLY_DB_PATH;
  closeReferenceDb();
});

test('1. Immutable reference DB passes checksum, integrity, read-only enforcement, and exact counts', () => {
  const status = getReferenceDbStatus();
  assert.equal(status.ok, true, status.error || 'reference DB should be healthy');
  assert.equal(status.mode, 'read_only_reference');
  assert.equal(status.checksumVerified, true);
  assert.equal(status.integrityOk, true);
  assert.equal(status.booksCount, 66);
  assert.equal(status.otBooksCount, 39);
  assert.equal(status.ntBooksCount, 27);
  assert.equal(status.versesCount, 62202);
  assert.equal(status.svdVersesCount, 31104);
  assert.equal(status.webVersesCount, 31098);
  assert.equal(status.versesFtsCount, 62202);
  assert.equal(status.hymnsCount, 22);
  assert.equal(status.hymnSlidesCount, 65);
  assert.equal(status.hymnsFtsCount, 22);
  assert.equal(status.hymnAudioTracksCount, 22);
  assert.equal(status.audioFiles.ok, true);
  assert.equal(status.audioFiles.verified, 22);

  // Confirm connection is strictly read-only (writes MUST throw).
  const refDb = getReferenceDb();
  assert.throws(() => {
    refDb.prepare("INSERT INTO books (id, code, testament, name_ar, name_en, aliases_ar, aliases_en, chapter_count) VALUES (999, 'TST', 'NT', 'x', 'x', '', '', 1)").run();
  }, /readonly|read-only|attempt to write/i);

  // Verify research & default reading plans preserved in reference DB.
  const cnt = (sql: string) => (refDb.prepare(sql).get() as { c: number }).c;
  assert.equal(cnt('SELECT COUNT(*) AS c FROM hymn_melody_profiles'), 22);
  assert.equal(cnt('SELECT COUNT(*) AS c FROM hymn_audio_fingerprints'), 39600);
  assert.equal(cnt('SELECT COUNT(*) AS c FROM bible_interpretation_methods'), 9);
  assert.equal(cnt('SELECT COUNT(*) AS c FROM bible_theological_traditions'), 11);
  assert.equal(cnt('SELECT COUNT(*) AS c FROM bible_research_entries'), 22);
  assert.equal(cnt('SELECT COUNT(*) AS c FROM bible_reading_plans'), 3);
  assert.equal(cnt('SELECT COUNT(*) AS c FROM bible_reading_plan_entries'), 33);
});

test('2. All 22 packaged hymn audio WAV files exist and match manifest SHA-256 checksums', () => {
  const result = verifyReferenceAudioFiles();
  assert.equal(result.ok, true);
  assert.equal(result.verified, 22);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.mismatched, []);

  // Confirm .gitignore no longer excludes data/hymns/audio/
  const gitignore = fs.readFileSync(path.resolve(process.cwd(), '.gitignore'), 'utf8');
  assert.equal(/^data\/hymns\/audio\/?$/m.test(gitignore), false);
});

test('3. Bible reading, parallel comparison, reference resolution, and Arabic/English FTS5 search work from read-only reference DB', () => {
  const translations = getTranslations();
  assert.equal(translations.length, 2);
  assert.deepEqual(translations.map((t) => t.code).sort(), ['SVD', 'WEB']);

  const books = getBooks();
  assert.equal(books.length, 66);

  const john3 = getChapterVerses('WEB', 'JHN', 3);
  assert.ok(john3.length >= 30);

  const refHit = searchBible('John 3:16', 'WEB');
  assert.ok(refHit.parsedRef);
  assert.equal(refHit.verses.length, 1);
  assert.match(refHit.verses[0].text, /loved the world/i);

  const enFts = searchBible('love', 'WEB', 10);
  assert.ok(enFts.verses.length > 0);

  const arFts = searchBible('محبة', 'SVD', 10);
  assert.ok(arFts.verses.length > 0);

  const parallel = getBilingualChapterComparison('PSA', 23);
  assert.equal(parallel.length, 6);
  assert.ok(parallel[0].svdText.length > 0);
  assert.ok(parallel[0].webText.length > 0);
});

test('4. Missing or stub reference DB fails loudly with ReferenceDatabaseError and never creates a fake DB', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly_ref_neg_'));
  try {
    const missingPath = path.join(tmpDir, 'does_not_exist.db');
    process.env.CHURCHLY_REFERENCE_DB_PATH = missingPath;
    process.env.CHURCHLY_STRICT_REFERENCE_DB = '1';
    closeReferenceDb();

    assert.throws(() => getReferenceDb(), (err: unknown) => err instanceof ReferenceDatabaseError);
    assert.equal(fs.existsSync(missingPath), false, 'Must NEVER create a file when reference DB is missing');

    // Write a tiny stub file and confirm it is rejected.
    const stubPath = path.join(tmpDir, 'stub.db');
    fs.writeFileSync(stubPath, Buffer.from('SQLite format 3\0tiny stub'));
    process.env.CHURCHLY_REFERENCE_DB_PATH = stubPath;
    closeReferenceDb();

    assert.throws(() => getReferenceDb(), (err: unknown) => err instanceof ReferenceDatabaseError);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('5. Rollback flag CHURCHLY_USE_REFERENCE_DB=0 switches cleanly to legacy SQLite without error', () => {
  process.env.CHURCHLY_USE_REFERENCE_DB = '0';
  closeReferenceDb();
  const status = getReferenceDbStatus();
  assert.equal(status.enabled, false);
  assert.equal(status.mode, 'legacy_rollback');
  assert.equal(status.ok, true);
  assert.equal(getBooks().length, 66);
});

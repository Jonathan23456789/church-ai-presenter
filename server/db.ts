import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import AdmZip from 'adm-zip';

const DB_PATH = path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db');
const PACKAGE_ZIP_PATH = path.resolve(process.cwd(), 'dist-package', 'church-ai-presenter.zip');

let dbInstance: DatabaseSync | null = null;
let migrated = false;

function normalizeBasic(text: string): string {
  return (text || '')
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function computeHymnContentHash(lyricsText: string): string {
  return crypto
    .createHash('sha256')
    .update(normalizeBasic(lyricsText))
    .digest('hex')
    .slice(0, 24);
}

export function ensureHymnSchema(db: DatabaseSync): void {
  const existingCols = new Set(
    (db.prepare('PRAGMA table_info(hymns)').all() as Array<{ name: string }>).map((c) => c.name)
  );

  const columnsToAdd: Array<[string, string]> = [
    ['title_ar', "TEXT NOT NULL DEFAULT ''"],
    ['title_en', "TEXT NOT NULL DEFAULT ''"],
    ['title_cop', "TEXT NOT NULL DEFAULT ''"],
    ['lyrics_ar', "TEXT NOT NULL DEFAULT ''"],
    ['lyrics_en', "TEXT NOT NULL DEFAULT ''"],
    ['lyrics_cop', "TEXT NOT NULL DEFAULT ''"],
    ['transliteration', "TEXT NOT NULL DEFAULT ''"],
    ['copyright_info', "TEXT NOT NULL DEFAULT ''"],
    ['content_hash', "TEXT NOT NULL DEFAULT ''"],
    ['duplicate_of_id', 'INTEGER'],
    ['use_count', 'INTEGER NOT NULL DEFAULT 0'],
    ['last_used_at', 'TEXT'],
  ];

  for (const [col, def] of columnsToAdd) {
    if (!existingCols.has(col)) {
      db.exec(`ALTER TABLE hymns ADD COLUMN ${col} ${def};`);
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS hymn_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hymn_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      slide_index INTEGER NOT NULL DEFAULT 0,
      source_trigger TEXT NOT NULL DEFAULT 'manual',
      presented_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (hymn_id) REFERENCES hymns(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hymn_import_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      format TEXT NOT NULL,
      total_parsed INTEGER NOT NULL DEFAULT 0,
      imported_count INTEGER NOT NULL DEFAULT 0,
      variants_count INTEGER NOT NULL DEFAULT 0,
      duplicate_skipped_count INTEGER NOT NULL DEFAULT 0,
      error_count INTEGER NOT NULL DEFAULT 0,
      report_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS universal_search_cache (
      cache_key TEXT PRIMARY KEY,
      query TEXT NOT NULL,
      results_json TEXT NOT NULL,
      providers_status_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS missing_hymn_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      query TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'ar',
      notes TEXT NOT NULL DEFAULT '',
      requester_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hymn_audio_tracks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hymn_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'audio/wav',
      source_type TEXT NOT NULL DEFAULT 'seeded_melody',
      license TEXT NOT NULL DEFAULT 'Public Domain',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      sample_rate INTEGER NOT NULL DEFAULT 16000,
      language TEXT NOT NULL DEFAULT 'ar',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (hymn_id) REFERENCES hymns(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hymn_melody_profiles (
      track_id INTEGER PRIMARY KEY,
      hymn_id INTEGER NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      language TEXT NOT NULL DEFAULT 'ar',
      contour_json TEXT NOT NULL,
      intervals_json TEXT NOT NULL,
      chroma_mean_json TEXT NOT NULL,
      chroma_frames_json TEXT NOT NULL,
      mfcc_mean_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (track_id) REFERENCES hymn_audio_tracks(id) ON DELETE CASCADE,
      FOREIGN KEY (hymn_id) REFERENCES hymns(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hymn_audio_fingerprints (
      hash INTEGER NOT NULL,
      track_id INTEGER NOT NULL,
      time_bin INTEGER NOT NULL,
      FOREIGN KEY (track_id) REFERENCES hymn_audio_tracks(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_audio_fp_hash ON hymn_audio_fingerprints(hash);
    CREATE INDEX IF NOT EXISTS idx_audio_fp_track ON hymn_audio_fingerprints(track_id);
    CREATE INDEX IF NOT EXISTS idx_audio_tracks_hymn ON hymn_audio_tracks(hymn_id);

    CREATE TABLE IF NOT EXISTS hymn_search_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      query TEXT NOT NULL,
      search_type TEXT NOT NULL DEFAULT 'text',
      language TEXT NOT NULL DEFAULT 'all',
      result_count INTEGER NOT NULL DEFAULT 0,
      top_title TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS hymns_fts USING fts5(
      hymn_id UNINDEXED,
      title,
      lyrics,
      keywords,
      category,
      transliteration
    );

    CREATE TABLE IF NOT EXISTS media_folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      parent_id INTEGER,
      color TEXT NOT NULL DEFAULT '#D4A853',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (parent_id) REFERENCES media_folders(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS media_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      media_type TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_ext TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      file_path TEXT NOT NULL,
      playable_path TEXT NOT NULL DEFAULT '',
      thumbnail_path TEXT NOT NULL DEFAULT '',
      cover_path TEXT NOT NULL DEFAULT '',
      subtitle_path TEXT NOT NULL DEFAULT '',
      folder_id INTEGER,
      category TEXT NOT NULL DEFAULT 'General',
      tags_json TEXT NOT NULL DEFAULT '[]',
      description TEXT NOT NULL DEFAULT '',
      artist TEXT NOT NULL DEFAULT '',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      slide_count INTEGER NOT NULL DEFAULT 0,
      pptx_deck_json TEXT NOT NULL DEFAULT '',
      last_position_sec REAL NOT NULL DEFAULT 0,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      use_count INTEGER NOT NULL DEFAULT 0,
      last_opened_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (folder_id) REFERENCES media_folders(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_media_type ON media_items(media_type);
    CREATE INDEX IF NOT EXISTS idx_media_folder ON media_items(folder_id);
    CREATE INDEX IF NOT EXISTS idx_media_opened ON media_items(last_opened_at);

    CREATE TABLE IF NOT EXISTS media_playlists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      media_type TEXT NOT NULL DEFAULT 'mixed',
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS media_playlist_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      playlist_id INTEGER NOT NULL,
      media_id INTEGER,
      hymn_audio_track_id INTEGER,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (playlist_id) REFERENCES media_playlists(id) ON DELETE CASCADE,
      FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE,
      FOREIGN KEY (hymn_audio_track_id) REFERENCES hymn_audio_tracks(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_media_pl_items ON media_playlist_items(playlist_id, sort_order);

    CREATE TABLE IF NOT EXISTS service_playlist_cues (
      id TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL DEFAULT 0,
      cue_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Non-destructive backfill for existing rows that don't yet have split language fields / content_hash
  const rowsNeedingBackfill = db
    .prepare(
      `SELECT id, title, language, license, attribution, title_ar, title_en, title_cop, lyrics_ar, lyrics_en, lyrics_cop, content_hash
       FROM hymns
       WHERE content_hash = '' OR (title_ar = '' AND title_en = '' AND title_cop = '')`
    )
    .all() as Array<{
    id: number;
    title: string;
    language: string;
    license: string;
    attribution: string;
    title_ar: string;
    title_en: string;
    title_cop: string;
    lyrics_ar: string;
    lyrics_en: string;
    lyrics_cop: string;
    content_hash: string;
  }>;

  if (rowsNeedingBackfill.length > 0) {
    const getSlides = db.prepare(
      'SELECT label, text_primary, text_secondary FROM hymn_slides WHERE hymn_id = ? ORDER BY slide_order ASC'
    );
    const updateRow = db.prepare(
      `UPDATE hymns
       SET title_ar = ?, title_en = ?, title_cop = ?,
           lyrics_ar = ?, lyrics_en = ?, lyrics_cop = ?,
           copyright_info = CASE WHEN copyright_info = '' THEN ? ELSE copyright_info END,
           content_hash = ?
       WHERE id = ?`
    );

    for (const h of rowsNeedingBackfill) {
      const slides = getSlides.all(h.id) as Array<{
        label: string;
        text_primary: string;
        text_secondary: string;
      }>;
      const primaryJoined = slides.map((s) => s.text_primary).join('\n\n').trim();
      const secondaryJoined = slides
        .map((s) => s.text_secondary || '')
        .filter(Boolean)
        .join('\n\n')
        .trim();

      const hasArabic = /[\u0600-\u06FF]/.test(h.title) || /[\u0600-\u06FF]/.test(primaryJoined);
      const hasCoptic = /[\u2C80-\u2CFF\u0370-\u03FF]/.test(primaryJoined) || h.language === 'cop';

      const titleAr = h.title_ar || (hasArabic ? h.title : '');
      const titleEn = h.title_en || (!hasArabic && !hasCoptic ? h.title : '');
      const titleCop = h.title_cop || (hasCoptic ? h.title : '');
      const lyricsAr = h.lyrics_ar || (hasArabic ? primaryJoined : /[\u0600-\u06FF]/.test(secondaryJoined) ? secondaryJoined : '');
      const lyricsEn = h.lyrics_en || (!hasArabic && !hasCoptic ? primaryJoined : (!/[\u0600-\u06FF]/.test(secondaryJoined) ? secondaryJoined : ''));
      const lyricsCop = h.lyrics_cop || (hasCoptic ? primaryJoined : '');
      const hash = h.content_hash || computeHymnContentHash(`${primaryJoined} ${secondaryJoined}`);
      const copyrightInfo = h.attribution || h.license || '';

      updateRow.run(titleAr, titleEn, titleCop, lyricsAr, lyricsEn, lyricsCop, copyrightInfo, hash, h.id);
    }
  }

  // Ensure FTS5 index matches hymn count
  const ftsCount = (db.prepare('SELECT COUNT(*) AS cnt FROM hymns_fts').get() as { cnt: number }).cnt;
  const hymnCount = (db.prepare('SELECT COUNT(*) AS cnt FROM hymns').get() as { cnt: number }).cnt;
  if (ftsCount !== hymnCount) {
    rebuildHymnsFts(db);
  }
}

export function rebuildHymnsFts(db: DatabaseSync): void {
  db.exec('DELETE FROM hymns_fts;');
  const allHymns = db
    .prepare(
      'SELECT id, title, title_ar, title_en, title_cop, lyrics_ar, lyrics_en, lyrics_cop, keywords, category, transliteration FROM hymns'
    )
    .all() as Array<{
    id: number;
    title: string;
    title_ar: string;
    title_en: string;
    title_cop: string;
    lyrics_ar: string;
    lyrics_en: string;
    lyrics_cop: string;
    keywords: string;
    category: string;
    transliteration: string;
  }>;
  const getSlides = db.prepare(
    'SELECT text_primary, text_secondary FROM hymn_slides WHERE hymn_id = ? ORDER BY slide_order ASC'
  );
  const insertFts = db.prepare(
    'INSERT INTO hymns_fts (hymn_id, title, lyrics, keywords, category, transliteration) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const h of allHymns) {
    const slides = getSlides.all(h.id) as Array<{ text_primary: string; text_secondary: string }>;
    const slideLyrics = slides.map((s) => `${s.text_primary} ${s.text_secondary || ''}`).join(' ');
    const titles = normalizeBasic(`${h.title} ${h.title_ar} ${h.title_en} ${h.title_cop}`);
    const lyrics = normalizeBasic(`${h.lyrics_ar} ${h.lyrics_en} ${h.lyrics_cop} ${slideLyrics}`);
    insertFts.run(h.id, titles, lyrics, normalizeBasic(h.keywords), h.category, normalizeBasic(h.transliteration));
  }
}

function restoreDatabaseFromPackage(): boolean {
  if (!fs.existsSync(PACKAGE_ZIP_PATH)) return false;
  try {
    const zip = new AdmZip(PACKAGE_ZIP_PATH);
    const entry = zip.getEntry('church-ai-presenter/data/database/church_presenter.db');
    if (!entry) return false;
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    for (const suffix of ['-wal', '-shm', '-journal']) {
      const sidecar = `${DB_PATH}${suffix}`;
      if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
    }
    fs.writeFileSync(DB_PATH, entry.getData());
    return true;
  } catch (err) {
    console.error('Failed to self-heal database from package archive:', err);
    return false;
  }
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    try {
      dbInstance = new DatabaseSync(DB_PATH);
      dbInstance.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = TRUNCATE; PRAGMA foreign_keys = ON;');
      const hasBooks = dbInstance
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='books'")
        .get();
      if (!hasBooks) {
        throw new Error('Database schema missing (empty or truncated database file)');
      }
    } catch (err) {
      if (dbInstance) {
        try {
          dbInstance.close();
        } catch {
          // ignore close errors
        }
        dbInstance = null;
      }
      console.warn('Database check failed on boot, attempting self-heal from package archive:', (err as Error).message);
      if (!restoreDatabaseFromPackage()) {
        throw err;
      }
      dbInstance = new DatabaseSync(DB_PATH);
      dbInstance.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = TRUNCATE; PRAGMA foreign_keys = ON;');
    }
  }
  if (!migrated) {
    ensureHymnSchema(dbInstance);
    migrated = true;
  }
  return dbInstance;
}

export function getDbPath(): string {
  return DB_PATH;
}

export function reopenDb(): DatabaseSync {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore close errors
    }
    dbInstance = null;
  }
  migrated = false;
  return getDb();
}

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import AdmZip from 'adm-zip';

const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db');
const PACKAGE_ZIP_PATH = path.resolve(process.cwd(), 'dist-package', 'church-ai-presenter.zip');

export interface DatabaseBootProtectionState {
  status: 'HEALTHY' | 'SAFE_RECOVERY_INCOMPLETE_DB';
  isCustomTestPath: boolean;
  dbPath: string;
  integrityOk: boolean;
  requiredTablesOk: boolean;
  booksCount: number;
  versesCount: number;
  hymnsCount: number;
  preservedBackupPath: string | null;
  warning: string | null;
  checkedAt: string;
}

let dbInstance: DatabaseSync | null = null;
let activeDbPath: string | null = null;
let migrated = false;
let bootProtectionState: DatabaseBootProtectionState | null = null;

export function getDatabaseBootProtectionState(): DatabaseBootProtectionState | null {
  return bootProtectionState ? { ...bootProtectionState } : null;
}

function getResolvedDbPath(): string {
  return process.env.CHURCHLY_DB_PATH
    ? path.resolve(process.env.CHURCHLY_DB_PATH)
    : DEFAULT_DB_PATH;
}

function isBusyOrLockedError(err: unknown): boolean {
  const msg = String((err as Error)?.message || err || '').toLowerCase();
  const code = String((err as { code?: string })?.code || '').toUpperCase();
  return (
    code === 'SQLITE_BUSY' ||
    code === 'ERR_SQLITE_ERROR' && (msg.includes('locked') || msg.includes('busy')) ||
    msg.includes('database is locked') ||
    msg.includes('sqlite_busy')
  );
}

function removeSqliteSidecars(dbPath: string): void {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    const sidecar = `${dbPath}${suffix}`;
    if (fs.existsSync(sidecar)) {
      try {
        fs.unlinkSync(sidecar);
      } catch {
        // ignore if already removed
      }
    }
  }
}

function configureConnectionPragmas(db: DatabaseSync): void {
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  try {
    db.exec('PRAGMA journal_mode = WAL;');
  } catch {
    // Non-fatal if WAL cannot be switched on transiently
  }
}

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

    CREATE TABLE IF NOT EXISTS media_import_jobs (
      id TEXT PRIMARY KEY,
      source_url TEXT NOT NULL,
      normalized_url TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'direct',
      media_type TEXT,
      storage_status TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      stage_label TEXT NOT NULL DEFAULT '',
      bytes_downloaded INTEGER NOT NULL DEFAULT 0,
      total_bytes INTEGER,
      media_item_id INTEGER,
      error_code TEXT,
      error_message TEXT,
      can_embed_fallback INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 1,
      requested_by TEXT NOT NULL DEFAULT 'operator',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (media_item_id) REFERENCES media_items(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_media_import_jobs_created ON media_import_jobs(created_at DESC);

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

    CREATE TABLE IF NOT EXISTS service_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      theme_topic TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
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

export function ensureExpansionSchema(db: DatabaseSync): void {
  // Non-destructive columns on service_plans
  const spCols = db.prepare('PRAGMA table_info(service_plans)').all() as Array<{ name: string }>;
  const existingSp = new Set(spCols.map((c) => c.name));
  if (!existingSp.has('status')) {
    db.exec("ALTER TABLE service_plans ADD COLUMN status TEXT NOT NULL DEFAULT 'prepared';");
  }
  if (!existingSp.has('is_template')) {
    db.exec('ALTER TABLE service_plans ADD COLUMN is_template INTEGER NOT NULL DEFAULT 0;');
  }
  if (!existingSp.has('scheduled_date')) {
    db.exec("ALTER TABLE service_plans ADD COLUMN scheduled_date TEXT NOT NULL DEFAULT '';");
  }
  if (!existingSp.has('total_duration_sec')) {
    db.exec('ALTER TABLE service_plans ADD COLUMN total_duration_sec INTEGER NOT NULL DEFAULT 0;');
  }
  if (!existingSp.has('sections_json')) {
    db.exec("ALTER TABLE service_plans ADD COLUMN sections_json TEXT NOT NULL DEFAULT '[]';");
  }

  // Non-destructive Universal Media Import columns on media_items
  const miCols = db.prepare('PRAGMA table_info(media_items)').all() as Array<{ name: string }>;
  const existingMi = new Set(miCols.map((c) => c.name));
  const miAdditions: Array<[string, string]> = [
    ['source_url', "TEXT NOT NULL DEFAULT ''"],
    ['original_url', "TEXT NOT NULL DEFAULT ''"],
    ['provider', "TEXT NOT NULL DEFAULT 'local'"],
    ['provider_content_id', "TEXT NOT NULL DEFAULT ''"],
    ['storage_status', "TEXT NOT NULL DEFAULT 'local'"],
    ['playback_strategy', "TEXT NOT NULL DEFAULT ''"],
    ['compatibility_status', "TEXT NOT NULL DEFAULT ''"],
    ['processing_status', "TEXT NOT NULL DEFAULT 'ready'"],
    ['embed_url', "TEXT NOT NULL DEFAULT ''"],
    ['external_thumbnail_url', "TEXT NOT NULL DEFAULT ''"],
    ['creator', "TEXT NOT NULL DEFAULT ''"],
    ['content_hash', "TEXT NOT NULL DEFAULT ''"],
    ['owner_role', "TEXT NOT NULL DEFAULT 'operator'"],
    ['last_played_at', 'TEXT'],
    ['last_error_json', "TEXT NOT NULL DEFAULT ''"],
    ['source_metadata_json', "TEXT NOT NULL DEFAULT '{}'"],
  ];
  for (const [col, def] of miAdditions) {
    if (!existingMi.has(col)) {
      db.exec(`ALTER TABLE media_items ADD COLUMN ${col} ${def};`);
    }
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_media_provider ON media_items(provider);
    CREATE INDEX IF NOT EXISTS idx_media_storage_status ON media_items(storage_status);
    CREATE INDEX IF NOT EXISTS idx_media_content_hash ON media_items(content_hash);
    CREATE INDEX IF NOT EXISTS idx_media_source_url ON media_items(source_url);
  `);

  // Safe idempotent migration/repair for existing external & local media rows (never removes folders/playlists/metadata)
  try {
    db.exec(`
      UPDATE media_items
      SET original_url = source_url
      WHERE (original_url IS NULL OR original_url = '') AND source_url != '';
    `);
    db.exec(`
      UPDATE media_items
      SET playback_strategy = CASE
        WHEN storage_status = 'external_embed' AND provider IN ('google_slides', 'google_drive') THEN 'AUTHORIZED_CLOUD_PREVIEW'
        WHEN storage_status = 'external_embed' THEN 'OFFICIAL_EMBED'
        WHEN media_type = 'image' THEN 'IMAGE_VIEWER'
        WHEN media_type = 'pdf' THEN 'PDF_VIEWER'
        WHEN media_type = 'presentation' THEN 'PRESENTATION_VIEWER'
        ELSE 'NATIVE_VIDEO'
      END
      WHERE playback_strategy IS NULL OR playback_strategy = '';
    `);
    db.exec(`
      UPDATE media_items
      SET compatibility_status = CASE
        WHEN storage_status = 'external_embed' AND embed_url != '' THEN 'READY_TO_EMBED'
        WHEN storage_status = 'local' THEN 'READY_TO_IMPORT'
        ELSE 'TEMPORARILY_UNAVAILABLE'
      END
      WHERE compatibility_status IS NULL OR compatibility_status = '';
    `);
    // Repair legacy bare YouTube embed URLs lacking enablejsapi=1
    const legacyYtRows = db
      .prepare(
        `SELECT id, source_url, embed_url, provider_content_id FROM media_items
         WHERE provider = 'youtube' AND storage_status = 'external_embed'`
      )
      .all() as Array<{ id: number; source_url: string; embed_url: string; provider_content_id: string }>;
    const repairStmt = db.prepare(
      `UPDATE media_items SET embed_url = ?, provider_content_id = ? WHERE id = ?`
    );
    for (const r of legacyYtRows) {
      const candidate = r.source_url || r.embed_url || '';
      const idMatch =
        candidate.match(/[?&]v=([a-zA-Z0-9_-]{11})/) ||
        candidate.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/) ||
        candidate.match(/\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/);
      const vid = idMatch ? idMatch[1] : r.provider_content_id || '';
      if (vid && (!r.embed_url.includes('enablejsapi=1') || !r.embed_url.includes('youtube-nocookie.com') || !r.provider_content_id)) {
        const canonical = `https://www.youtube-nocookie.com/embed/${vid}?rel=0&playsinline=1&modestbranding=1&enablejsapi=1`;
        repairStmt.run(canonical, vid, r.id);
      }
    }
  } catch {
    // Non-fatal on fresh empty DB initialization
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS service_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_plan_id INTEGER,
      title TEXT NOT NULL,
      scheduled_date TEXT NOT NULL DEFAULT '',
      completed_at TEXT NOT NULL DEFAULT (datetime('now')),
      total_duration_sec INTEGER NOT NULL DEFAULT 0,
      sections_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'completed',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS presentation_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_type TEXT NOT NULL DEFAULT 'bible',
      title TEXT NOT NULL DEFAULT '',
      reference TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      content_preview TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      source_trigger TEXT NOT NULL DEFAULT 'manual',
      presented_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const histCols = new Set(
    (db.prepare('PRAGMA table_info(presentation_history)').all() as Array<{ name: string }>).map(
      (c) => c.name
    )
  );
  const missingHistCols: Array<[string, string]> = [
    ['reference', "TEXT NOT NULL DEFAULT ''"],
    ['content_preview', "TEXT NOT NULL DEFAULT ''"],
    ['payload_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['source_trigger', "TEXT NOT NULL DEFAULT 'manual'"],
  ];
  for (const [col, def] of missingHistCols) {
    if (!histCols.has(col)) {
      db.exec(`ALTER TABLE presentation_history ADD COLUMN ${col} ${def};`);
    }
  }

  db.exec(`

    CREATE INDEX IF NOT EXISTS idx_service_history_completed ON service_history(completed_at DESC);

    CREATE TABLE IF NOT EXISTS bible_usage_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      translation_code TEXT NOT NULL,
      book_code TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse_start INTEGER NOT NULL,
      verse_end INTEGER NOT NULL,
      ref_label TEXT NOT NULL,
      source_trigger TEXT NOT NULL DEFAULT 'manual',
      presented_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS favorite_verses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      translation_code TEXT NOT NULL,
      book_code TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(translation_code, book_code, chapter, verse)
    );

    CREATE TABLE IF NOT EXISTS verse_collections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS verse_collection_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      collection_id INTEGER NOT NULL REFERENCES verse_collections(id) ON DELETE CASCADE,
      translation_code TEXT NOT NULL,
      book_code TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse_start INTEGER NOT NULL DEFAULT 1,
      verse_end INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS hymn_collections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hymn_collection_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      collection_id INTEGER NOT NULL REFERENCES hymn_collections(id) ON DELETE CASCADE,
      hymn_id INTEGER NOT NULL REFERENCES hymns(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_bible_usage_ref ON bible_usage_history(book_code, chapter, verse_start);
    CREATE INDEX IF NOT EXISTS idx_bible_usage_time ON bible_usage_history(presented_at DESC);

    CREATE TABLE IF NOT EXISTS calendar_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      start_time TEXT NOT NULL DEFAULT '18:00',
      end_time TEXT NOT NULL DEFAULT '20:00',
      location TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'service',
      service_plan_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_calendar_date ON calendar_events(event_date);

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      event_date TEXT NOT NULL DEFAULT '',
      media_id INTEGER,
      image_url TEXT NOT NULL DEFAULT '',
      display_duration_sec INTEGER NOT NULL DEFAULT 15,
      layout_preset TEXT NOT NULL DEFAULT 'classic_card',
      target_service_plan_id INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS presentation_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'custom',
      is_builtin INTEGER NOT NULL DEFAULT 0,
      config_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS backup_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      backup_type TEXT NOT NULL DEFAULT 'manual',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      summary_json TEXT NOT NULL DEFAULT '{}',
      checksum TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS church_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'member',
      ministry TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS church_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_date TEXT NOT NULL,
      service_title TEXT NOT NULL DEFAULT '',
      attendees_count INTEGER NOT NULL DEFAULT 0,
      men_count INTEGER NOT NULL DEFAULT 0,
      women_count INTEGER NOT NULL DEFAULT 0,
      children_count INTEGER NOT NULL DEFAULT 0,
      communion_count INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_memories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL DEFAULT 'fact',
      memory_key TEXT NOT NULL,
      memory_value TEXT NOT NULL,
      context_tags TEXT NOT NULL DEFAULT '',
      importance REAL NOT NULL DEFAULT 0.7,
      usage_count INTEGER NOT NULL DEFAULT 1,
      share_with_cloud INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_ai_memories_cat_key ON ai_memories (category, memory_key);

    CREATE TABLE IF NOT EXISTS ai_conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL DEFAULT 'default',
      role TEXT NOT NULL DEFAULT 'user',
      provider_id TEXT NOT NULL DEFAULT 'offline',
      model_id TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      intent TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_ai_conversations_session ON ai_conversations (session_id, id DESC);

    CREATE TABLE IF NOT EXISTS ai_provider_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id TEXT NOT NULL,
      model_id TEXT NOT NULL DEFAULT '',
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      success INTEGER NOT NULL DEFAULT 1,
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const vciCols = new Set(
    (db.prepare('PRAGMA table_info(verse_collection_items)').all() as Array<{ name: string }>).map(
      (c) => c.name
    )
  );
  if (!vciCols.has('verse_start')) {
    db.exec('ALTER TABLE verse_collection_items ADD COLUMN verse_start INTEGER NOT NULL DEFAULT 1;');
  }
  if (!vciCols.has('verse_end')) {
    db.exec('ALTER TABLE verse_collection_items ADD COLUMN verse_end INTEGER NOT NULL DEFAULT 1;');
  }
  if (!vciCols.has('sort_order')) {
    db.exec('ALTER TABLE verse_collection_items ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;');
  }

  // Seed default church servants and attendance sample if table is newly created
  const memberCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM church_members').get() as { cnt: number }
  ).cnt;
  if (memberCount === 0) {
    const insertMember = db.prepare(
      `INSERT INTO church_members (name, name_ar, phone, email, role, ministry, is_active, notes)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
    );
    const sampleMembers = [
      ['Fr. Youhanna', 'أبونا يوحنا', '+20 120 000 1111', 'fr.youhanna@church.org', 'priest', 'General Pastoral Care', 'كاهن الكنيسة ورعاية الاجتماعات'],
      ['Deacon Mina', 'الشماس مينا إبراهيم', '+20 120 000 2222', 'mina.deacon@church.org', 'deacon', 'Altar Service & Hymns', 'مسؤول خورس الشمامسة وألحان القداس'],
      ['Sarah Youssef', 'سارة يوسف', '+20 120 000 3333', 'sarah.y@church.org', 'servant', 'Sunday School', 'أمينة خدمة مدارس الأحد (ابتدائي)'],
      ['Fady Nabil', 'فادي نبيل', '+20 120 000 4444', 'fady.media@church.org', 'media_team', 'Media & Projection', 'مسؤول شاشات العرض والبث المباشر'],
      ['Mary Girgis', 'مريم جرجس', '+20 120 000 5555', 'mary.choir@church.org', 'choir_lead', 'Worship Choir', 'قائدة فريق تسبيح وترانيم الشباب'],
    ];
    for (const [n, na, p, e, r, m, notes] of sampleMembers) {
      insertMember.run(n, na, p, e, r, m, notes);
    }
  }

  const attendanceCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM church_attendance').get() as { cnt: number }
  ).cnt;
  if (attendanceCount === 0) {
    const insertAtt = db.prepare(
      `INSERT INTO church_attendance (service_date, service_title, attendees_count, men_count, women_count, children_count, communion_count, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertAtt.run('2026-12-13', 'قداس الأحد الصباحي · Sunday Liturgy', 245, 95, 110, 40, 210, 'حضور مبارك، تم توزيع كتب مدارس الأحد');
    insertAtt.run('2026-12-11', 'اجتماع الصلاة الأسبوعي · Weekly Prayer', 85, 35, 45, 5, 0, 'صلاة من أجل الخدمة والمحتاجين');
  }

  // Seed built-in Churchly presentation templates idempotently
  const tplCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM presentation_templates').get() as { cnt: number }
  ).cnt;
  if (tplCount === 0) {
    const seedTpl = db.prepare(
      'INSERT INTO presentation_templates (name, category, is_builtin, config_json) VALUES (?, ?, 1, ?)'
    );
    const builtIns: Array<{ name: string; category: string; config: Record<string, unknown> }> = [
      {
        name: 'آية كتابية كلاسيكية · Scripture Classic',
        category: 'bible',
        config: {
          presetId: 'elegant_dark',
          backgroundColor: '#101A38',
          backgroundImage: '/src/assets/images/sanctuary_midnight_indigo_1796670990283.jpg',
          textColor: '#F8F7F2',
          accentColor: '#D6B56D',
          fontFamily: 'amiri',
          fontSize: 52,
          textAlign: 'center',
          textPosition: 'center',
          textBoxOpacity: 0.25,
          overlayOpacity: 0.45,
          showReferenceBar: true,
        },
      },
      {
        name: 'ترنيم وتسبيح · Worship Praise',
        category: 'hymn',
        config: {
          presetId: 'cinematic_worship',
          backgroundColor: '#15100B',
          backgroundImage: '/src/assets/images/sanctuary_warm_stone_1796670991391.jpg',
          textColor: '#FFFBEB',
          accentColor: '#D6B56D',
          fontFamily: 'cairo',
          fontSize: 54,
          textAlign: 'center',
          textPosition: 'center',
          textBoxOpacity: 0.18,
          overlayOpacity: 0.48,
          showReferenceBar: true,
        },
      },
      {
        name: 'عنوان العظة · Sermon Title',
        category: 'sermon',
        config: {
          presetId: 'elegant_dark',
          backgroundColor: '#141F3D',
          backgroundImage: 'solid',
          textColor: '#F8F7F2',
          accentColor: '#D6B56D',
          fontFamily: 'cairo',
          fontSize: 56,
          textAlign: 'start',
          textPosition: 'center',
          textBoxOpacity: 0.3,
          overlayOpacity: 0.35,
          showReferenceBar: true,
        },
      },
      {
        name: 'بطاقة إعلان كنسية · Church Announcement',
        category: 'announcement',
        config: {
          presetId: 'elegant_dark',
          backgroundColor: '#101A38',
          backgroundImage: 'solid',
          textColor: '#F8F7F2',
          accentColor: '#D6B56D',
          fontFamily: 'cairo',
          fontSize: 44,
          textAlign: 'center',
          textPosition: 'center',
          textBoxOpacity: 0.42,
          overlayOpacity: 0.4,
          showReferenceBar: true,
        },
      },
      {
        name: 'ترحيب وافتتاح الاجتماع · Opening Welcome',
        category: 'opening',
        config: {
          presetId: 'cinematic_worship',
          backgroundColor: '#101A38',
          backgroundImage: '/src/assets/images/sanctuary_midnight_indigo_1796670990283.jpg',
          textColor: '#F8F7F2',
          accentColor: '#D6B56D',
          fontFamily: 'amiri',
          fontSize: 54,
          textAlign: 'center',
          textPosition: 'center',
          textBoxOpacity: 0.22,
          overlayOpacity: 0.42,
          showReferenceBar: false,
        },
      },
      {
        name: 'انتقال بين الفقرات · Section Transition',
        category: 'transition',
        config: {
          presetId: 'minimal_modern',
          backgroundColor: '#101A38',
          backgroundImage: 'solid',
          textColor: '#F8F7F2',
          accentColor: '#D6B56D',
          fontFamily: 'cairo',
          fontSize: 46,
          textAlign: 'center',
          textPosition: 'center',
          textBoxOpacity: 0,
          overlayOpacity: 0.25,
          showReferenceBar: false,
        },
      },
      {
        name: 'صلاة وتأمل · Prayer & Meditation',
        category: 'prayer',
        config: {
          presetId: 'nature_spiritual',
          backgroundColor: '#0E1511',
          backgroundImage: '/src/assets/images/sanctuary_olive_parchment_1796670991992.jpg',
          textColor: '#FAF6ED',
          accentColor: '#D6B56D',
          fontFamily: 'amiri',
          fontSize: 48,
          textAlign: 'center',
          textPosition: 'center',
          textBoxOpacity: 0.28,
          overlayOpacity: 0.5,
          showReferenceBar: true,
        },
      },
      {
        name: 'مناسبة واعياد كنسية · Special Occasion',
        category: 'occasion',
        config: {
          presetId: 'classic_church',
          backgroundColor: '#180D16',
          backgroundImage: 'solid',
          textColor: '#FDF8EF',
          accentColor: '#D6B56D',
          fontFamily: 'classic-serif',
          fontSize: 52,
          textAlign: 'center',
          textPosition: 'center',
          textBoxOpacity: 0.24,
          overlayOpacity: 0.4,
          showReferenceBar: true,
        },
      },
    ];
    for (const item of builtIns) {
      seedTpl.run(item.name, item.category, JSON.stringify(item.config));
    }
  }
}

export function ensureBroadcastSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS broadcast_destinations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'custom',
      rtmp_url TEXT NOT NULL,
      stream_key_enc TEXT NOT NULL DEFAULT '',
      stream_key_last4 TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      bitrate_kbps INTEGER NOT NULL DEFAULT 3000,
      resolution TEXT NOT NULL DEFAULT '1280x720',
      fps INTEGER NOT NULL DEFAULT 30,
      status TEXT NOT NULL DEFAULT 'idle',
      last_error TEXT NOT NULL DEFAULT '',
      last_connected_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS broadcast_scenes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL DEFAULT '',
      layout_type TEXT NOT NULL DEFAULT 'full_presentation',
      config_json TEXT NOT NULL DEFAULT '{}',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_builtin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS broadcast_logo_presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      image_url TEXT NOT NULL DEFAULT '',
      config_json TEXT NOT NULL DEFAULT '{}',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS broadcast_graphics_presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'speaker',
      graphic_json TEXT NOT NULL DEFAULT '{}',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_builtin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS broadcast_recordings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      filename TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'webm',
      file_path TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      duration_sec REAL NOT NULL DEFAULT 0,
      resolution TEXT NOT NULL DEFAULT '1280x720',
      fps INTEGER NOT NULL DEFAULT 30,
      source_mode TEXT NOT NULL DEFAULT 'local_capture',
      session_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS broadcast_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      ended_at TEXT,
      duration_sec INTEGER NOT NULL DEFAULT 0,
      destinations_json TEXT NOT NULL DEFAULT '[]',
      peak_bitrate_kbps INTEGER NOT NULL DEFAULT 0,
      avg_bitrate_kbps INTEGER NOT NULL DEFAULT 0,
      dropped_frames INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'live',
      recording_id INTEGER,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS broadcast_permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_key TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      display_name_ar TEXT NOT NULL,
      permissions_json TEXT NOT NULL,
      pin_hash TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS broadcast_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_role TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS broadcast_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS broadcast_audio_presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'custom',
      channels_json TEXT NOT NULL DEFAULT '[]',
      is_builtin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Non-destructive migration for broadcast_recordings columns
  const recCols = new Set(
    (db.prepare('PRAGMA table_info(broadcast_recordings)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!recCols.has('status')) {
    db.exec("ALTER TABLE broadcast_recordings ADD COLUMN status TEXT NOT NULL DEFAULT 'completed';");
  }
  if (!recCols.has('thumbnail_path')) {
    db.exec("ALTER TABLE broadcast_recordings ADD COLUMN thumbnail_path TEXT NOT NULL DEFAULT '';");
  }

  // Seed built-in scenes idempotently
  const sceneCount = (db.prepare('SELECT COUNT(*) AS cnt FROM broadcast_scenes').get() as { cnt: number }).cnt;
  if (sceneCount === 0) {
    const insertScene = db.prepare(
      'INSERT INTO broadcast_scenes (name, name_ar, layout_type, config_json, sort_order, is_builtin) VALUES (?, ?, ?, ?, ?, 1)'
    );
    const defaultScenes: Array<[string, string, string, Record<string, unknown>, number]> = [
      [
        'Main Camera',
        'الكاميرا الرئيسية',
        'full_camera',
        {
          layout: 'full_camera',
          primarySourceId: 'camera-1',
          backgroundColor: '#090D12',
          showFrameBorder: false,
        },
        1,
      ],
      [
        'Presentation Only',
        'شرائح العرض فقط',
        'full_presentation',
        {
          layout: 'full_presentation',
          primarySourceId: 'presentation-live',
          backgroundColor: '#101A38',
          showFrameBorder: false,
        },
        2,
      ],
      [
        'Camera + Presentation PiP',
        'الكاميرا + نافذة الشرائح',
        'camera_pip_presentation',
        {
          layout: 'camera_pip_presentation',
          primarySourceId: 'camera-1',
          secondarySourceId: 'presentation-live',
          pipCorner: 'bottom-right',
          pipWidthPct: 32,
          backgroundColor: '#090D12',
          showFrameBorder: true,
        },
        3,
      ],
      [
        'Presentation + Pastor PiP',
        'الشرائح + كاميرا الواعظ',
        'presentation_pip_camera',
        {
          layout: 'presentation_pip_camera',
          primarySourceId: 'presentation-live',
          secondarySourceId: 'camera-1',
          pipCorner: 'bottom-left',
          pipWidthPct: 26,
          backgroundColor: '#101A38',
          showFrameBorder: true,
        },
        4,
      ],
      [
        'Split Side-by-Side',
        'عرض مزدوج متجاور',
        'split_side_by_side',
        {
          layout: 'split_side_by_side',
          primarySourceId: 'camera-1',
          secondarySourceId: 'presentation-live',
          splitRatio: 0.5,
          backgroundColor: '#0E141D',
          showFrameBorder: true,
        },
        5,
      ],
      [
        'Church Welcome Poster',
        'بوستر الترحيب والانتظار',
        'poster_standby',
        {
          layout: 'poster_standby',
          primarySourceId: 'poster-1',
          posterUrl: '/src/assets/images/sanctuary_midnight_indigo_1796670990283.jpg',
          posterFit: 'cover',
          overlayOpacity: 0.42,
          standbyTitle: 'أهلاً بكم في البث المباشر للكنيسة · Welcome to Live Worship',
          standbySubtitle: 'سيبدأ البث المباشر للاجتماع بعد لحظات',
          backgroundColor: '#101A38',
        },
        6,
      ],
      [
        'Black / Standby',
        'شاشة سوداء / توقف',
        'black_standby',
        {
          layout: 'black_standby',
          primarySourceId: 'black',
          backgroundColor: '#000000',
        },
        7,
      ],
    ];
    for (const [name, nameAr, layoutType, cfg, order] of defaultScenes) {
      insertScene.run(name, nameAr, layoutType, JSON.stringify(cfg), order);
    }
  }

  // Seed built-in Lower-Third Graphics Presets idempotently
  const gfxCount = (db.prepare('SELECT COUNT(*) AS cnt FROM broadcast_graphics_presets').get() as { cnt: number }).cnt;
  if (gfxCount === 0) {
    const insertGfx = db.prepare(
      'INSERT INTO broadcast_graphics_presets (name, category, graphic_json, sort_order, is_builtin) VALUES (?, ?, ?, ?, 1)'
    );
    const presets: Array<[string, string, Record<string, unknown>, number]> = [
      [
        'Sanctuary Speaker · متحدث المنبر',
        'speaker',
        {
          id: 'preset-speaker',
          name: 'Sanctuary Speaker',
          category: 'speaker',
          visible: true,
          primaryText: 'القس بطرس بولس · Pastor Peter Paul',
          secondaryText: 'عظة الأحد — رسالة السلام والرجاء',
          badgeText: 'الواعظ · SPEAKER',
          textDirection: 'auto',
          fontFamily: 'IBM Plex Sans Arabic',
          primaryFontSize: 32,
          secondaryFontSize: 20,
          fontWeight: 700,
          textAlign: 'start',
          templateStyle: 'sanctuary_glass',
          backgroundType: 'gradient',
          backgroundColor: '#101A28',
          gradientColorTo: '#135E4C',
          gradientAngle: 120,
          accentColor: '#D1A954',
          primaryTextColor: '#F6F4EE',
          secondaryTextColor: '#D5DBD7',
          backgroundOpacity: 0.92,
          blurPx: 12,
          borderColor: '#D1A954',
          borderWidth: 1,
          borderRadius: 14,
          shadowEnabled: true,
          showAccentBar: true,
          accentBarPosition: 'start',
          paddingX: 24,
          paddingY: 16,
          anchor: 'bottom-right',
          customXPct: 5,
          customYPct: 82,
          maxWidthPct: 58,
          safeAreaMarginPct: 5,
          entranceAnimation: 'slide-up',
          exitAnimation: 'fade',
          animationDurationMs: 420,
          continuousEffect: 'none',
          autoHideSeconds: 0,
          layerOrder: 10,
        },
        1,
      ],
      [
        'Scripture Banner · شريط آية كتابية',
        'scripture',
        {
          id: 'preset-scripture',
          name: 'Scripture Banner',
          category: 'scripture',
          visible: true,
          primaryText: '«الرَّبُّ رَاعِيَّ فَلاَ يُعْوِزُنِي شَيْءٌ»',
          secondaryText: 'مزمور ٢٣ : ١ · Psalm 23:1 (SVD)',
          badgeText: 'الكتاب المقدس',
          textDirection: 'rtl',
          fontFamily: 'Amiri',
          primaryFontSize: 34,
          secondaryFontSize: 20,
          fontWeight: 700,
          textAlign: 'center',
          templateStyle: 'emerald_gold',
          backgroundType: 'solid',
          backgroundColor: '#0F221C',
          gradientColorTo: '#135E4C',
          gradientAngle: 90,
          accentColor: '#D1A954',
          primaryTextColor: '#F6F4EE',
          secondaryTextColor: '#D1A954',
          backgroundOpacity: 0.94,
          blurPx: 10,
          borderColor: '#D1A954',
          borderWidth: 1,
          borderRadius: 12,
          shadowEnabled: true,
          showAccentBar: true,
          accentBarPosition: 'bottom',
          paddingX: 28,
          paddingY: 16,
          anchor: 'bottom-center',
          customXPct: 15,
          customYPct: 80,
          maxWidthPct: 74,
          safeAreaMarginPct: 5,
          entranceAnimation: 'fade',
          exitAnimation: 'fade',
          animationDurationMs: 400,
          continuousEffect: 'none',
          autoHideSeconds: 0,
          layerOrder: 10,
        },
        2,
      ],
      [
        'Worship Hymn Title · عنوان الترنيمة',
        'hymn',
        {
          id: 'preset-hymn',
          name: 'Worship Hymn',
          category: 'hymn',
          visible: true,
          primaryText: 'عجيبة نعمة ربي · Amazing Grace',
          secondaryText: 'فريق التسبيح — خدمة العبادة',
          badgeText: 'ترنيمة',
          textDirection: 'auto',
          fontFamily: 'Cairo',
          primaryFontSize: 30,
          secondaryFontSize: 19,
          fontWeight: 700,
          textAlign: 'start',
          templateStyle: 'editorial_card',
          backgroundType: 'gradient',
          backgroundColor: '#171A1E',
          gradientColorTo: '#1F2A26',
          gradientAngle: 135,
          accentColor: '#4BC2A2',
          primaryTextColor: '#F3F2EE',
          secondaryTextColor: '#A9B0B9',
          backgroundOpacity: 0.9,
          blurPx: 8,
          borderColor: '#4BC2A2',
          borderWidth: 1,
          borderRadius: 10,
          shadowEnabled: true,
          showAccentBar: true,
          accentBarPosition: 'start',
          paddingX: 22,
          paddingY: 14,
          anchor: 'bottom-left',
          customXPct: 5,
          customYPct: 82,
          maxWidthPct: 54,
          safeAreaMarginPct: 5,
          entranceAnimation: 'slide-in',
          exitAnimation: 'fade',
          animationDurationMs: 380,
          continuousEffect: 'none',
          autoHideSeconds: 12,
          layerOrder: 10,
        },
        3,
      ],
      [
        'Church Announcement · إعلان الكنيسة',
        'announcement',
        {
          id: 'preset-announcement',
          name: 'Church Announcement',
          category: 'announcement',
          visible: true,
          primaryText: 'اجتماع الصلاة الأسبوعي — الأربعاء ٧ مساءً',
          secondaryText: 'في القاعة الرئيسية وعبر البث المباشر لـ Churchly',
          badgeText: 'إعلان هام',
          textDirection: 'rtl',
          fontFamily: 'IBM Plex Sans Arabic',
          primaryFontSize: 28,
          secondaryFontSize: 19,
          fontWeight: 700,
          textAlign: 'start',
          templateStyle: 'breaking_banner',
          backgroundType: 'solid',
          backgroundColor: '#1B150B',
          gradientColorTo: '#9A742B',
          gradientAngle: 90,
          accentColor: '#D1A954',
          primaryTextColor: '#FFFBEB',
          secondaryTextColor: '#E5DEC9',
          backgroundOpacity: 0.95,
          blurPx: 6,
          borderColor: '#D1A954',
          borderWidth: 1,
          borderRadius: 10,
          shadowEnabled: true,
          showAccentBar: true,
          accentBarPosition: 'top',
          paddingX: 24,
          paddingY: 14,
          anchor: 'bottom-center',
          customXPct: 10,
          customYPct: 82,
          maxWidthPct: 76,
          safeAreaMarginPct: 5,
          entranceAnimation: 'wipe',
          exitAnimation: 'fade',
          animationDurationMs: 450,
          continuousEffect: 'subtle-shimmer',
          autoHideSeconds: 0,
          layerOrder: 10,
        },
        4,
      ],
    ];
    for (const [name, cat, gfx, order] of presets) {
      insertGfx.run(name, cat, JSON.stringify(gfx), order);
    }
  }

  // Seed default broadcast permissions idempotently
  const permCount = (db.prepare('SELECT COUNT(*) AS cnt FROM broadcast_permissions').get() as { cnt: number }).cnt;
  if (permCount === 0) {
    const insertPerm = db.prepare(
      'INSERT INTO broadcast_permissions (role_key, display_name, display_name_ar, permissions_json, is_active) VALUES (?, ?, ?, ?, 1)'
    );
    const roles: Array<[string, string, string, Record<string, boolean>]> = [
      [
        'director',
        'Broadcast Director (Admin)',
        'مدير البث المباشر (صلاحية كاملة)',
        {
          manage_inputs: true,
          switch_scenes: true,
          edit_graphics: true,
          manage_logo: true,
          control_broadcast: true,
          manage_destinations: true,
          manage_recordings: true,
          manage_permissions: true,
        },
      ],
      [
        'operator',
        'Broadcast & Slide Operator',
        'مشغل البث والمشاهد',
        {
          manage_inputs: true,
          switch_scenes: true,
          edit_graphics: true,
          manage_logo: true,
          control_broadcast: true,
          manage_destinations: false,
          manage_recordings: true,
          manage_permissions: false,
        },
      ],
      [
        'graphics',
        'Graphics & Audio Operator',
        'مسؤول الجرافيكس والصوت',
        {
          manage_inputs: true,
          switch_scenes: false,
          edit_graphics: true,
          manage_logo: true,
          control_broadcast: false,
          manage_destinations: false,
          manage_recordings: false,
          manage_permissions: false,
        },
      ],
      [
        'viewer',
        'Monitor / Viewer Only',
        'مراقب (قراءة ومشاهدة فقط)',
        {
          manage_inputs: false,
          switch_scenes: false,
          edit_graphics: false,
          manage_logo: false,
          control_broadcast: false,
          manage_destinations: false,
          manage_recordings: false,
          manage_permissions: false,
        },
      ],
    ];
    for (const [rk, dn, dna, perms] of roles) {
      insertPerm.run(rk, dn, dna, JSON.stringify(perms));
    }
  }

  // Seed built-in Pro Audio Mixer Presets idempotently
  const audioPresetCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM broadcast_audio_presets').get() as { cnt: number }
  ).cnt;
  if (audioPresetCount === 0) {
    const insertAudioPreset = db.prepare(
      'INSERT INTO broadcast_audio_presets (name, name_ar, category, channels_json, is_builtin) VALUES (?, ?, ?, ?, 1)'
    );
    const makeChannel = (
      id: string,
      kind: string,
      labelEn: string,
      labelAr: string,
      gain: number,
      opts: Record<string, unknown> = {}
    ) => ({
      id,
      kind,
      labelEn,
      labelAr,
      enabled: true,
      connected: false,
      gain,
      pan: 0,
      muted: false,
      solo: false,
      monitorEnabled: false,
      levelDb: -60,
      peakDb: -60,
      clipping: false,
      preset: opts.preset || 'general',
      noiseSuppression: opts.noiseSuppression ?? (kind === 'mic'),
      echoCancellation: opts.echoCancellation ?? (kind === 'mic'),
      autoGainControl: opts.autoGainControl ?? false,
      dsp: {
        highPassEnabled: opts.highPassEnabled ?? kind === 'mic',
        highPassHz: opts.highPassHz ?? 90,
        eqLowDb: opts.eqLowDb ?? 0,
        eqMidDb: opts.eqMidDb ?? 0,
        eqHighDb: opts.eqHighDb ?? 0,
        compressorEnabled: opts.compressorEnabled ?? kind === 'mic',
        compressorThresholdDb: opts.compressorThresholdDb ?? -20,
        compressorRatio: opts.compressorRatio ?? 4,
        noiseGateEnabled: opts.noiseGateEnabled ?? false,
        noiseGateThresholdDb: opts.noiseGateThresholdDb ?? -50,
      },
    });

    const sundayChannels = [
      makeChannel('mic-main', 'mic', 'Main Church Mic', 'الميكروفون الرئيسي', 1.0, { preset: 'speech', highPassHz: 95, compressorThresholdDb: -18, compressorRatio: 4, noiseGateEnabled: true, noiseGateThresholdDb: -52 }),
      makeChannel('mic-preacher', 'mic', 'Preacher Mic', 'ميكروفون الواعظ', 1.12, { preset: 'preacher', highPassHz: 110, eqLowDb: -1.5, eqMidDb: 2.5, eqHighDb: 2, compressorThresholdDb: -22, compressorRatio: 4.5, noiseGateEnabled: true, noiseGateThresholdDb: -48 }),
      makeChannel('mic-worship', 'mic', 'Worship Team Mic', 'ميكروفون التسبيح', 0.95, { preset: 'worship', highPassHz: 80, eqLowDb: 1.5, eqMidDb: 1, eqHighDb: 2.5, compressorThresholdDb: -16, compressorRatio: 3 }),
      makeChannel('mic-camera', 'mic', 'Camera Mic', 'ميكروفون الكاميرا', 0.65, { preset: 'general', highPassHz: 120 }),
      makeChannel('ext-interface', 'external', 'External Interface / USB Mixer', 'مكسر خارجي / واجهة صوت', 1.0, { preset: 'external_mixer', noiseSuppression: false, echoCancellation: false, autoGainControl: false, highPassEnabled: false, compressorEnabled: false }),
      makeChannel('aux-input', 'aux', 'Aux / Background Music', 'مدخل Aux / موسيقى', 0.75, { preset: 'media', highPassEnabled: false }),
      makeChannel('presentation', 'presentation', 'Presentation Audio', 'صوت الشرائح', 1.0, { preset: 'media', highPassEnabled: false }),
      makeChannel('media', 'media', 'Video Playback Audio', 'صوت الفيديو', 0.85, { preset: 'media', highPassEnabled: false }),
      makeChannel('master', 'master', 'Master Output Mix', 'المخرج الصوتي الرئيسي', 1.0, { preset: 'master', highPassEnabled: false, compressorEnabled: true, compressorThresholdDb: -6, compressorRatio: 8 }),
    ];

    const bibleStudyChannels = sundayChannels.map((c) => {
      if (c.id === 'mic-preacher') return { ...c, gain: 1.18 };
      if (c.id === 'mic-worship') return { ...c, gain: 0.7, muted: true };
      if (c.id === 'aux-input') return { ...c, gain: 0.5 };
      return c;
    });

    const worshipChannels = sundayChannels.map((c) => {
      if (c.id === 'mic-worship') return { ...c, gain: 1.15 };
      if (c.id === 'ext-interface') return { ...c, gain: 1.1 };
      if (c.id === 'aux-input') return { ...c, gain: 0.9 };
      return c;
    });

    const specialEventChannels = sundayChannels.map((c) => ({ ...c, gain: c.id === 'master' ? 1.05 : c.gain }));

    const builtinAudioPresets: Array<[string, string, string, unknown[]]> = [
      ['Sunday Service', 'خدمة الأحد', 'sunday_service', sundayChannels],
      ['Bible Study', 'درس الكتاب', 'bible_study', bibleStudyChannels],
      ['Worship Meeting', 'اجتماع التسبيح', 'worship_meeting', worshipChannels],
      ['Special Event', 'مؤتمر / مناسبة خاصة', 'special_event', specialEventChannels],
    ];
    for (const [name, nameAr, cat, chs] of builtinAudioPresets) {
      insertAudioPreset.run(name, nameAr, cat, JSON.stringify(chs));
    }
  }
}

export function rebuildHymnsFts(db: DatabaseSync): void {
  const alreadyInTx = Boolean((db as unknown as { isTransaction?: boolean }).isTransaction);
  const spName = 'sp_rebuild_hymns_fts';
  if (alreadyInTx) {
    db.exec(`SAVEPOINT ${spName};`);
  } else {
    db.exec('BEGIN IMMEDIATE;');
  }
  try {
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
    db.exec("INSERT INTO hymns_fts(hymns_fts) VALUES('optimize');");
    db.exec("INSERT INTO hymns_fts(hymns_fts) VALUES('integrity-check');");
    if (alreadyInTx) {
      db.exec(`RELEASE SAVEPOINT ${spName};`);
    } else {
      db.exec('COMMIT;');
    }
  } catch (err) {
    try {
      if (alreadyInTx) {
        db.exec(`ROLLBACK TO SAVEPOINT ${spName}; RELEASE SAVEPOINT ${spName};`);
      } else {
        db.exec('ROLLBACK;');
      }
    } catch {
      // Ignore rollback errors if connection state already unwound
    }
    throw err;
  }
}

export function ensureLocalAiSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS local_ai_models (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'gguf',
      file_path TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT NOT NULL DEFAULT '',
      runtime_type TEXT NOT NULL DEFAULT 'llama_cpp',
      quantization TEXT NOT NULL DEFAULT '',
      context_length INTEGER NOT NULL DEFAULT 2048,
      status TEXT NOT NULL DEFAULT 'registered',
      verified_at TEXT,
      smoke_test_passed INTEGER NOT NULL DEFAULT 0,
      last_latency_ms INTEGER NOT NULL DEFAULT 0,
      last_error TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_local_ai_models_status ON local_ai_models(status, is_active);

    CREATE TABLE IF NOT EXISTS ai_sessions (
      session_id TEXT PRIMARY KEY,
      last_query TEXT NOT NULL DEFAULT '',
      last_intent TEXT NOT NULL DEFAULT '',
      last_topic TEXT NOT NULL DEFAULT '',
      last_bible_json TEXT NOT NULL DEFAULT '',
      last_hymn_json TEXT NOT NULL DEFAULT '',
      last_media_json TEXT NOT NULL DEFAULT '',
      rolling_summary TEXT NOT NULL DEFAULT '',
      turn_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_offline_policy_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ai_mode TEXT NOT NULL DEFAULT 'offline',
      category TEXT NOT NULL,
      target_url TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      allowed INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_offline_policy_logs_created ON ai_offline_policy_logs(created_at DESC);
  `);
}

export function ensureServiceFlowSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS live_service_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_plan_id INTEGER,
      segment_id TEXT NOT NULL DEFAULT '',
      segment_title TEXT NOT NULL DEFAULT '',
      note_text TEXT NOT NULL DEFAULT '',
      timestamp_sec INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_live_service_notes_plan_seg
      ON live_service_notes(service_plan_id, segment_id);
    CREATE INDEX IF NOT EXISTS idx_live_service_notes_updated
      ON live_service_notes(updated_at DESC);

    CREATE TABLE IF NOT EXISTS service_recovery_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_key TEXT NOT NULL UNIQUE,
      service_plan_id INTEGER,
      service_title TEXT NOT NULL DEFAULT '',
      active_cue_id TEXT,
      active_section_index INTEGER NOT NULL DEFAULT 0,
      active_item_type TEXT NOT NULL DEFAULT 'none',
      active_title TEXT NOT NULL DEFAULT '',
      bible_ref_json TEXT NOT NULL DEFAULT '',
      hymn_id INTEGER,
      media_id INTEGER,
      slide_index INTEGER NOT NULL DEFAULT 0,
      playback_sec REAL NOT NULL DEFAULT 0,
      slides_json TEXT NOT NULL DEFAULT '[]',
      playlist_json TEXT NOT NULL DEFAULT '[]',
      stage_snapshot_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','resolved','clean_exit')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_service_recovery_status
      ON service_recovery_sessions(status, updated_at DESC);
  `);
}

export function ensureBibleStudySchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bible_reading_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      description_ar TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      cadence TEXT NOT NULL DEFAULT 'daily' CHECK(cadence IN ('daily','weekly','monthly')),
      total_days INTEGER NOT NULL DEFAULT 1,
      category TEXT NOT NULL DEFAULT 'devotional',
      is_custom INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bible_reading_plan_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL REFERENCES bible_reading_plans(id) ON DELETE CASCADE,
      day_number INTEGER NOT NULL,
      title_ar TEXT NOT NULL DEFAULT '',
      title_en TEXT NOT NULL DEFAULT '',
      book_code TEXT NOT NULL,
      chapter_start INTEGER NOT NULL,
      verse_start INTEGER NOT NULL DEFAULT 1,
      chapter_end INTEGER NOT NULL,
      verse_end INTEGER NOT NULL DEFAULT 999,
      completed INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      UNIQUE(plan_id, day_number)
    );

    CREATE INDEX IF NOT EXISTS idx_reading_plan_entries_plan
      ON bible_reading_plan_entries(plan_id, day_number);

    CREATE TABLE IF NOT EXISTS bible_cross_references (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_book_code TEXT NOT NULL,
      from_chapter INTEGER NOT NULL,
      from_verse INTEGER NOT NULL,
      to_book_code TEXT NOT NULL,
      to_chapter INTEGER NOT NULL,
      to_verse_start INTEGER NOT NULL,
      to_verse_end INTEGER NOT NULL,
      relation_kind TEXT NOT NULL DEFAULT 'parallel'
        CHECK(relation_kind IN ('parallel','prophecy','quotation','thematic','contrast')),
      confidence_kind TEXT NOT NULL DEFAULT 'verified_dataset'
        CHECK(confidence_kind IN ('verified_dataset','thematic_suggestion')),
      source_name TEXT NOT NULL DEFAULT 'Treasury of Scripture Knowledge (Public Domain)',
      note_ar TEXT NOT NULL DEFAULT '',
      note_en TEXT NOT NULL DEFAULT '',
      UNIQUE(from_book_code, from_chapter, from_verse, to_book_code, to_chapter, to_verse_start)
    );

    CREATE INDEX IF NOT EXISTS idx_bible_cross_refs_from
      ON bible_cross_references(from_book_code, from_chapter, from_verse);

    CREATE TABLE IF NOT EXISTS bible_commentaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_code TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse_start INTEGER NOT NULL DEFAULT 1,
      verse_end INTEGER NOT NULL DEFAULT 1,
      language TEXT NOT NULL DEFAULT 'en' CHECK(language IN ('ar','en')),
      title TEXT NOT NULL,
      commentary_text TEXT NOT NULL,
      source_name TEXT NOT NULL,
      author TEXT NOT NULL,
      edition TEXT NOT NULL DEFAULT 'Concise Edition',
      license TEXT NOT NULL DEFAULT 'Public Domain',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_bible_commentaries_ref
      ON bible_commentaries(book_code, chapter, verse_start, verse_end);

    CREATE VIRTUAL TABLE IF NOT EXISTS bible_commentaries_fts USING fts5(
      commentary_id UNINDEXED,
      book_code,
      title,
      commentary_text,
      author,
      source_name
    );

    CREATE TABLE IF NOT EXISTS bible_dictionary (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      term_ar TEXT NOT NULL,
      term_en TEXT NOT NULL,
      aliases TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'term'
        CHECK(category IN ('person','place','term','concept','event')),
      summary_ar TEXT NOT NULL,
      summary_en TEXT NOT NULL,
      related_refs_json TEXT NOT NULL DEFAULT '[]',
      source_name TEXT NOT NULL DEFAULT 'Easton Bible Dictionary / Study Reference',
      edition TEXT NOT NULL DEFAULT 'Public Domain Revised',
      license TEXT NOT NULL DEFAULT 'Public Domain',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS bible_dictionary_fts USING fts5(
      entry_id UNINDEXED,
      term_ar,
      term_en,
      aliases,
      summary_ar,
      summary_en
    );
  `);
}

export function ensureWorshipSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hymn_chord_sheets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hymn_id INTEGER NOT NULL UNIQUE REFERENCES hymns(id) ON DELETE CASCADE,
      format TEXT NOT NULL DEFAULT 'chordpro',
      content_chordpro TEXT NOT NULL DEFAULT '',
      bpm INTEGER NOT NULL DEFAULT 0,
      time_signature TEXT NOT NULL DEFAULT '4/4',
      arrangement_notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS worship_sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      service_plan_id INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS worship_set_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      set_id INTEGER NOT NULL REFERENCES worship_sets(id) ON DELETE CASCADE,
      hymn_id INTEGER NOT NULL REFERENCES hymns(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      target_bpm INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_worship_set_items_order ON worship_set_items(set_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_hymn_collection_items_order ON hymn_collection_items(collection_id, sort_order);
  `);
}

function preserveCorruptFileIfNonEmpty(dbPath: string): void {
  try {
    if (!fs.existsSync(dbPath)) return;
    const stat = fs.statSync(dbPath);
    if (stat.size <= 0) return;

    const walPath = `${dbPath}-wal`;
    const shmPath = `${dbPath}-shm`;
    const walHasData = fs.existsSync(walPath) && fs.statSync(walPath).size > 0;
    const shmHasData = fs.existsSync(shmPath) && fs.statSync(shmPath).size > 0;

    const dir = path.dirname(dbPath);
    const basePrefix = `${path.basename(dbPath)}.corrupt-`;
    const incomingHash = crypto.createHash('sha256').update(fs.readFileSync(dbPath)).digest('hex');
    const incomingWalHash = walHasData
      ? crypto.createHash('sha256').update(fs.readFileSync(walPath)).digest('hex')
      : '';

    if (fs.existsSync(dir)) {
      for (const name of fs.readdirSync(dir)) {
        if (!name.startsWith(basePrefix) || !name.endsWith('.bak')) continue;
        const full = path.join(dir, name);
        try {
          if (fs.statSync(full).size === stat.size) {
            const existingHash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
            if (existingHash === incomingHash) {
              if (!walHasData) {
                return; // Exact forensic copy already preserved; avoid duplicate spam
              }
              const existingWalPath = `${full}-wal`;
              if (fs.existsSync(existingWalPath)) {
                const existingWalHash = crypto
                  .createHash('sha256')
                  .update(fs.readFileSync(existingWalPath))
                  .digest('hex');
                if (existingWalHash === incomingWalHash) {
                  return; // Main DB + WAL bytes already preserved identically
                }
              }
            }
          }
        } catch {
          // ignore unreadable sibling
        }
      }
    }

    const corruptBak = `${dbPath}.corrupt-${Date.now()}.bak`;
    fs.copyFileSync(dbPath, corruptBak);
    if (walHasData) {
      fs.copyFileSync(walPath, `${corruptBak}-wal`);
    }
    if (shmHasData) {
      fs.copyFileSync(shmPath, `${corruptBak}-shm`);
    }
  } catch {
    // best-effort forensic backup before self-heal
  }
}

function restoreDatabaseFromPackage(targetDbPath: string): boolean {
  const isCustomTestPath = path.resolve(targetDbPath) !== path.resolve(DEFAULT_DB_PATH);
  if (!isCustomTestPath && process.env.CHURCHLY_DISABLE_DESTRUCTIVE_HEAL === '1') {
    console.error('Destructive DB self-heal disabled via CHURCHLY_DISABLE_DESTRUCTIVE_HEAL=1.');
    return false;
  }
  // Safety guard: NEVER silently unlink/overwrite an existing non-empty production DB that passes quick_check
  if (!isCustomTestPath && fs.existsSync(targetDbPath) && fs.statSync(targetDbPath).size > 0) {
    try {
      const checkDb = new DatabaseSync(targetDbPath, { readOnly: true });
      const check = checkDb.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
      const tableCount = (
        checkDb.prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type='table'").get() as { c: number }
      ).c;
      checkDb.close();
      if (check?.quick_check === 'ok' && tableCount > 5) {
        console.error(
          `Refusing destructive DB self-heal on healthy production DB (${tableCount} tables). Fix schema via idempotent migrations instead.`
        );
        return false;
      }
    } catch {
      // Proceed to forensic backup + recovery only when the DB is genuinely unreadable/corrupt
    }
  }
  try {
    preserveCorruptFileIfNonEmpty(targetDbPath);

    if (!isCustomTestPath && fs.existsSync(PACKAGE_ZIP_PATH)) {
      const zip = new AdmZip(PACKAGE_ZIP_PATH);
      const entry = zip.getEntry('church-ai-presenter/data/database/church_presenter.db');
      if (entry) {
        fs.mkdirSync(path.dirname(targetDbPath), { recursive: true });
        removeSqliteSidecars(targetDbPath);
        fs.writeFileSync(targetDbPath, entry.getData());
        return true;
      }
    }

    if (!isCustomTestPath) {
      // Never accept an unverified or incomplete backup file; validate integrity, FKs, Scripture, and Hymn completeness first.
      const validateFullCandidate = (candidatePath: string): boolean => {
        const stagePath = path.join(
          os.tmpdir(),
          `churchly_cand_verify_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.db`
        );
        try {
          fs.copyFileSync(candidatePath, stagePath);
          assertVerifiedChurchlySqliteFile(stagePath, 'Candidate backup check');
          const probe = new DatabaseSync(stagePath, { readOnly: true });
          try {
            const b = (probe.prepare('SELECT COUNT(*) AS c FROM books').get() as { c: number }).c;
            const v = (probe.prepare('SELECT COUNT(*) AS c FROM verses').get() as { c: number }).c;
            const h = (probe.prepare('SELECT COUNT(*) AS c FROM hymns').get() as { c: number }).c;
            return b >= 66 && v >= 62000 && h >= 20;
          } finally {
            probe.close();
          }
        } catch {
          return false;
        } finally {
          if (fs.existsSync(stagePath)) {
            try { fs.unlinkSync(stagePath); } catch { /* ignore */ }
          }
        }
      };

      const backupsDir = path.resolve(process.cwd(), 'data', 'backups');
      if (fs.existsSync(backupsDir)) {
        const candidates = fs
          .readdirSync(backupsDir)
          .filter(
            (f) =>
              (f.endsWith('.db') || f.endsWith('.sqlite.bak')) &&
              !f.startsWith('safety_stub_') &&
              !f.startsWith('incomplete_preserved_')
          )
          .map((f) => {
            const full = path.join(backupsDir, f);
            const stat = fs.statSync(full);
            return { full, size: stat.size, mtimeMs: stat.mtimeMs };
          })
          .filter((item) => item.size > 1024 * 1024)
          .sort((a, b) => b.mtimeMs - a.mtimeMs);
        for (const cand of candidates) {
          if (validateFullCandidate(cand.full)) {
            fs.mkdirSync(path.dirname(targetDbPath), { recursive: true });
            removeSqliteSidecars(targetDbPath);
            fs.copyFileSync(cand.full, targetDbPath);
            return true;
          }
        }
      }

      // Phase 1 immutable reference DB bootstrap (only when the production DB file is genuinely missing/quarantined)
      if (!fs.existsSync(targetDbPath)) {
        const refDbPath = process.env.CHURCHLY_REFERENCE_DB_PATH
          ? path.resolve(process.env.CHURCHLY_REFERENCE_DB_PATH)
          : path.resolve(process.cwd(), 'data', 'reference', 'churchly_reference.db');
        if (fs.existsSync(refDbPath) && validateFullCandidate(refDbPath)) {
          fs.mkdirSync(path.dirname(targetDbPath), { recursive: true });
          removeSqliteSidecars(targetDbPath);
          fs.copyFileSync(refDbPath, targetDbPath);
          try {
            fs.chmodSync(targetDbPath, 0o644);
          } catch {
            // ignore chmod failure on platforms that do not support POSIX bits
          }
          console.info(`[DB BOOTSTRAP] Initialized missing production DB from verified immutable reference DB: ${refDbPath}`);
          return true;
        }
      }

      // Final dataset rebuild (only for default production DB path)
      const bibleScript = path.resolve(process.cwd(), 'scripts', 'download_bible.py');
      const hymnsScript = path.resolve(process.cwd(), 'scripts', 'import_hymns.py');
      let pythonSuccess = false;
      if (fs.existsSync(bibleScript)) {
        try {
          fs.mkdirSync(path.dirname(targetDbPath), { recursive: true });
          if (fs.existsSync(targetDbPath)) fs.unlinkSync(targetDbPath);
          removeSqliteSidecars(targetDbPath);
          const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
          console.warn('Rebuilding SQLite database from local Bible & Hymn source datasets...');
          execFileSync(pyCmd, [bibleScript], { cwd: process.cwd(), stdio: 'pipe', timeout: 60000 });
          if (fs.existsSync(hymnsScript)) {
            execFileSync(pyCmd, [hymnsScript], { cwd: process.cwd(), stdio: 'pipe', timeout: 30000 });
          }
          if (fs.existsSync(targetDbPath) && fs.statSync(targetDbPath).size > 1024) {
            pythonSuccess = true;
          }
        } catch (pyErr) {
          console.warn('Python dataset import script failed:', pyErr);
        }
      }
      if (pythonSuccess) {
        return true;
      }

      // Permanent boot protection: NEVER create or overwrite the production database with a minimal 3-verse stub.
      console.error(
        `[DB BOOT PROTECTION] Refusing to create or overwrite production database "${targetDbPath}" with the minimal 3-verse stub fallback. Verify data/reference/churchly_reference.db or restore from a full backup.`
      );
      return false;
    }

    // Ultimate pure TypeScript DB self-heal fallback (isolated custom test DB paths only)
    try {
      fs.mkdirSync(path.dirname(targetDbPath), { recursive: true });
      if (fs.existsSync(targetDbPath)) fs.unlinkSync(targetDbPath);
      removeSqliteSidecars(targetDbPath);
      const freshDb = new DatabaseSync(targetDbPath);
      configureConnectionPragmas(freshDb);
      freshDb.exec(`
        CREATE TABLE IF NOT EXISTS translations (
            code TEXT PRIMARY KEY,
            name_ar TEXT NOT NULL,
            name_en TEXT NOT NULL,
            language TEXT NOT NULL,
            direction TEXT NOT NULL,
            license TEXT NOT NULL,
            source_name TEXT NOT NULL,
            source_url TEXT NOT NULL,
            attribution TEXT NOT NULL,
            book_count INTEGER NOT NULL DEFAULT 0,
            chapter_count INTEGER NOT NULL DEFAULT 0,
            verse_count INTEGER NOT NULL DEFAULT 0,
            imported_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS books (
            id INTEGER PRIMARY KEY,
            code TEXT NOT NULL UNIQUE,
            testament TEXT NOT NULL CHECK(testament IN ('OT','NT')),
            name_ar TEXT NOT NULL,
            name_en TEXT NOT NULL,
            aliases_ar TEXT NOT NULL,
            aliases_en TEXT NOT NULL,
            chapter_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS verses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            translation_code TEXT NOT NULL,
            book_id INTEGER NOT NULL,
            book_code TEXT NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            text TEXT NOT NULL,
            text_normalized TEXT NOT NULL,
            FOREIGN KEY (translation_code) REFERENCES translations(code),
            FOREIGN KEY (book_id) REFERENCES books(id),
            UNIQUE(translation_code, book_code, chapter, verse)
        );

        CREATE VIRTUAL TABLE IF NOT EXISTS verses_fts USING fts5(
            translation_code UNINDEXED,
            book_code UNINDEXED,
            chapter UNINDEXED,
            verse UNINDEXED,
            text,
            text_normalized
        );

        CREATE TABLE IF NOT EXISTS favorite_verses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            translation_code TEXT NOT NULL,
            book_code TEXT NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(translation_code, book_code, chapter, verse)
        );

        CREATE TABLE IF NOT EXISTS verse_collections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS verse_collection_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            collection_id INTEGER NOT NULL REFERENCES verse_collections(id) ON DELETE CASCADE,
            translation_code TEXT NOT NULL,
            book_code TEXT NOT NULL,
            chapter INTEGER NOT NULL,
            verse_start INTEGER NOT NULL DEFAULT 1,
            verse_end INTEGER NOT NULL DEFAULT 1,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS hymns (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            title_normalized TEXT NOT NULL,
            language TEXT NOT NULL DEFAULT 'ar',
            category TEXT NOT NULL DEFAULT 'Worship',
            keywords TEXT DEFAULT '',
            author TEXT DEFAULT 'Traditional',
            source TEXT DEFAULT 'Churchly Library',
            license TEXT NOT NULL DEFAULT 'Public Domain',
            attribution TEXT DEFAULT '',
            is_favorite INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS hymn_slides (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            hymn_id INTEGER NOT NULL REFERENCES hymns(id) ON DELETE CASCADE,
            slide_order INTEGER NOT NULL,
            section_type TEXT NOT NULL DEFAULT 'verse',
            label TEXT NOT NULL DEFAULT '',
            text_primary TEXT NOT NULL,
            text_secondary TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS hymn_collections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS hymn_collection_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            collection_id INTEGER NOT NULL REFERENCES hymn_collections(id) ON DELETE CASCADE,
            hymn_id INTEGER NOT NULL REFERENCES hymns(id) ON DELETE CASCADE,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS presentation_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            item_type TEXT NOT NULL DEFAULT 'bible',
            title TEXT NOT NULL DEFAULT '',
            reference TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL DEFAULT '',
            content_preview TEXT NOT NULL DEFAULT '',
            payload_json TEXT NOT NULL DEFAULT '{}',
            source_trigger TEXT NOT NULL DEFAULT 'manual',
            presented_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS ai_action_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            utterance TEXT NOT NULL DEFAULT '',
            intent TEXT NOT NULL DEFAULT '',
            confidence REAL NOT NULL DEFAULT 0,
            action_taken TEXT NOT NULL DEFAULT '',
            payload_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);

      freshDb.prepare(`
        INSERT OR IGNORE INTO translations (code, name_ar, name_en, language, direction, license, source_name, source_url, attribution, book_count, chapter_count, verse_count)
        VALUES ('SVD', 'فاندايك', 'Smith & Van Dyke Arabic Bible', 'ar', 'rtl', 'Public Domain', 'Arabic Bible Outreach', 'https://www.arabicbible.com', 'Public Domain SVD', 66, 1189, 31104);
      `).run();

      const sampleBooks = [
        [1, 'GEN', 'OT', 'التكوين', 'Genesis', 'التكوين,سفر التكوين', 'Genesis,Gen', 50],
        [19, 'PSA', 'OT', 'المزامير', 'Psalms', 'المزامير,مزمور', 'Psalms,Ps', 150],
        [43, 'JHN', 'NT', 'يوحنا', 'John', 'إنجيل يوحنا,يوحنا', 'John,Jhn', 21],
      ];
      const insertBook = freshDb.prepare(`INSERT OR IGNORE INTO books (id, code, testament, name_ar, name_en, aliases_ar, aliases_en, chapter_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const b of sampleBooks) {
        insertBook.run(b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]);
      }

      const insertVerse = freshDb.prepare(`INSERT OR IGNORE INTO verses (translation_code, book_id, book_code, chapter, verse, text, text_normalized) VALUES (?, ?, ?, ?, ?, ?, ?)`);
      const insertFts = freshDb.prepare(`INSERT INTO verses_fts (translation_code, book_code, chapter, verse, text, text_normalized) VALUES (?, ?, ?, ?, ?, ?)`);
      const seedVerses: Array<[string, number, string, number, number, string, string]> = [
        ['SVD', 1, 'GEN', 1, 1, 'في البدء خلق الله السماوات والأرض.', 'في البدء خلق الله السماوات والارض'],
        ['SVD', 19, 'PSA', 23, 1, 'الرب راعي فلا يعوزني شيء.', 'الرب راعي فلا يعوزني شيء'],
        ['SVD', 43, 'JHN', 3, 16, 'لأنه هكذا أحب الله العالم حتى بذل ابنه الوحيد، لكي لا يهلك كل من يؤمن به، بل تكون له الحياة الأبدية.', 'لانه هكذا احب الله العالم حتى بذل ابنه الوحيد لكي لا يهلك كل من يؤمن به بل تكون له الحياة الابدية'],
      ];
      for (const v of seedVerses) {
        insertVerse.run(...v);
        insertFts.run(v[0], v[2], v[3], v[4], v[5], v[6]);
      }

      const insertHymn = freshDb.prepare(`INSERT OR IGNORE INTO hymns (id, title, title_normalized, language, category, keywords, author, source, license, attribution) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      insertHymn.run(1, 'بارك يا نفس الرب', 'بارك يا نفس الرب', 'ar', 'Worship', 'بارك,نفس,الرب,ترنيمه', 'ترتيل كنسي', 'مكتبة كنيستنا', 'Public Domain', '');

      const insertSlide = freshDb.prepare(`INSERT OR IGNORE INTO hymn_slides (hymn_id, slide_order, section_type, label, text_primary, text_secondary) VALUES (?, ?, ?, ?, ?, ?)`);
      insertSlide.run(1, 1, 'verse', 'القرار', 'بارك يا نفس الرب\nوكل ما في باطني ليبارك اسمه القدوس', 'Bless the Lord, O my soul');

      ensureHymnSchema(freshDb);
      ensureExpansionSchema(freshDb);
      ensureBroadcastSchema(freshDb);
      ensureLocalAiSchema(freshDb);
      ensureServiceFlowSchema(freshDb);
      ensureBibleStudySchema(freshDb);
      ensureWorshipSchema(freshDb);

      freshDb.close();
      if (fs.existsSync(targetDbPath) && fs.statSync(targetDbPath).size > 1024) {
        console.warn('Successfully self-healed database via pure TypeScript fallback.');
        return true;
      }
    } catch (tsErr) {
      console.error('Pure TypeScript database initialization fallback failed:', tsErr);
    }

    return false;
  } catch (err) {
    console.error('Failed to self-heal database from package archive, backup, or source datasets:', err);
    return false;
  }
}

export function checkpointDb(): void {
  if (!dbInstance) return;
  try {
    dbInstance.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Non-fatal if checkpointing transiently fails on read-only or busy DB
  }
}

export function closeDb(): void {
  if (dbInstance) {
    try {
      dbInstance.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Non-fatal if closing read-only or corrupt connection
    }
    try {
      dbInstance.close();
    } catch {
      // ignore close errors
    }
    dbInstance = null;
  }
  activeDbPath = null;
  migrated = false;
  bootProtectionState = null;
}

function evaluateBootProtection(db: DatabaseSync, targetDbPath: string): DatabaseBootProtectionState {
  const isCustomTestPath = path.resolve(targetDbPath) !== path.resolve(DEFAULT_DB_PATH);
  const enforceGuard = !isCustomTestPath || process.env.CHURCHLY_ENFORCE_BOOT_PROTECTION === '1';

  const requiredTables = ['translations', 'books', 'verses', 'hymns', 'hymn_slides', 'app_settings'];
  const presentTables = new Set(
    (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(
      (r) => r.name
    )
  );
  const requiredTablesOk = requiredTables.every((t) => presentTables.has(t));
  const qcRow = db.prepare('PRAGMA quick_check(1)').get() as { quick_check?: string } | undefined;
  const integrityOk = qcRow?.quick_check === 'ok';

  const booksCount = presentTables.has('books')
    ? (db.prepare('SELECT COUNT(*) AS c FROM books').get() as { c: number }).c
    : 0;
  const versesCount = presentTables.has('verses')
    ? (db.prepare('SELECT COUNT(*) AS c FROM verses').get() as { c: number }).c
    : 0;
  const hymnsCount = presentTables.has('hymns')
    ? (db.prepare('SELECT COUNT(*) AS c FROM hymns').get() as { c: number }).c
    : 0;

  if (enforceGuard && (booksCount < 66 || versesCount < 62000 || hymnsCount < 20)) {
    let preservedBackupPath: string | null = null;
    try {
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      const snapTarget = isCustomTestPath
        ? `${targetDbPath}.incomplete-${ts}.sqlite.bak`
        : path.resolve(process.cwd(), 'data', 'backups', `incomplete_preserved_${ts}.sqlite.bak`);
      fs.mkdirSync(path.dirname(snapTarget), { recursive: true });
      db.exec(`VACUUM INTO '${snapTarget.replace(/'/g, "''")}'`);
      preservedBackupPath = snapTarget;
    } catch {
      preservedBackupPath = null;
    }
    const warning = `Unexpectedly low Scripture/Hymn counts detected at startup (books=${booksCount}/66, verses=${versesCount}/62202, hymns=${hymnsCount}). Existing database was preserved in safe recovery state without stub overwrite.`;
    console.warn('[DB BOOT PROTECTION]', warning);
    return {
      status: 'SAFE_RECOVERY_INCOMPLETE_DB',
      isCustomTestPath,
      dbPath: targetDbPath,
      integrityOk,
      requiredTablesOk,
      booksCount,
      versesCount,
      hymnsCount,
      preservedBackupPath,
      warning,
      checkedAt: new Date().toISOString(),
    };
  }

  return {
    status: 'HEALTHY',
    isCustomTestPath,
    dbPath: targetDbPath,
    integrityOk,
    requiredTablesOk,
    booksCount,
    versesCount,
    hymnsCount,
    preservedBackupPath: null,
    warning: null,
    checkedAt: new Date().toISOString(),
  };
}

export function getDb(): DatabaseSync {
  const targetDbPath = getResolvedDbPath();
  if (dbInstance && activeDbPath !== targetDbPath) {
    closeDb();
  }
  if (!dbInstance) {
    fs.mkdirSync(path.dirname(targetDbPath), { recursive: true });
    try {
      if (fs.existsSync(targetDbPath)) {
        const st = fs.statSync(targetDbPath);
        if (st.size > 0 && st.size < 16) {
          throw new Error('Database schema missing (empty or truncated database file)');
        }
        if (st.size >= 16) {
          const hdrBuf = Buffer.alloc(16);
          const fd = fs.openSync(targetDbPath, 'r');
          try {
            fs.readSync(fd, hdrBuf, 0, 16, 0);
          } finally {
            fs.closeSync(fd);
          }
          if (!hdrBuf.toString('utf8').startsWith('SQLite format 3')) {
            throw new Error('file is not a database');
          }
        }
      }
      dbInstance = new DatabaseSync(targetDbPath);
      activeDbPath = targetDbPath;
      dbInstance.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
      const qc = dbInstance.prepare('PRAGMA quick_check(1)').get() as { quick_check?: string } | undefined;
      if (qc?.quick_check !== 'ok') {
        throw new Error(`Database quick_check failed: ${qc?.quick_check || 'unknown'}`);
      }
      const present = new Set(
        (dbInstance.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(
          (r) => r.name
        )
      );
      if (!present.has('books') || !present.has('verses') || !present.has('hymns')) {
        throw new Error('Database schema missing (empty or truncated database file)');
      }
      configureConnectionPragmas(dbInstance);
    } catch (err) {
      if (!isBusyOrLockedError(err)) {
        preserveCorruptFileIfNonEmpty(targetDbPath);
      }
      closeDb();
      if (isBusyOrLockedError(err)) {
        // NEVER overwrite/destroy user data on transient SQLITE_BUSY lock contention
        throw err;
      }
      console.info('Database check failed on boot, attempting self-heal:', (err as Error).message);
      if (!restoreDatabaseFromPackage(targetDbPath)) {
        throw err;
      }
      dbInstance = new DatabaseSync(targetDbPath);
      activeDbPath = targetDbPath;
      configureConnectionPragmas(dbInstance);
      const restoredQc = dbInstance.prepare('PRAGMA quick_check(1)').get() as { quick_check?: string } | undefined;
      if (restoredQc?.quick_check !== 'ok') {
        throw new Error(`Restored database failed quick_check: ${restoredQc?.quick_check || 'unknown'}`);
      }
      const restoredBooks = dbInstance
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='books'")
        .get();
      if (!restoredBooks) {
        throw err;
      }
      ensureHymnSchema(dbInstance);
      ensureExpansionSchema(dbInstance);
      ensureBroadcastSchema(dbInstance);
      ensureLocalAiSchema(dbInstance);
      ensureServiceFlowSchema(dbInstance);
      ensureBibleStudySchema(dbInstance);
      ensureWorshipSchema(dbInstance);
      try {
        dbInstance.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // Non-fatal checkpoint after self-heal
      }
      migrated = true;
    }
  }
  if (!migrated) {
    ensureHymnSchema(dbInstance);
    ensureExpansionSchema(dbInstance);
    ensureBroadcastSchema(dbInstance);
    ensureLocalAiSchema(dbInstance);
    ensureServiceFlowSchema(dbInstance);
    ensureBibleStudySchema(dbInstance);
    ensureWorshipSchema(dbInstance);
    try {
      dbInstance.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Non-fatal checkpoint after boot migrations
    }
    migrated = true;
  }
  if (!bootProtectionState || activeDbPath !== targetDbPath) {
    bootProtectionState = evaluateBootProtection(dbInstance, targetDbPath);
  }
  return dbInstance;
}

export function getDbPath(): string {
  return getResolvedDbPath();
}

export function reopenDb(): DatabaseSync {
  closeDb();
  return getDb();
}

/**
 * Safely validates and replaces the active SQLite database file (Windows-safe:
 * validates in a temp file, backs up existing DB, closes open handle before writing,
 * and rolls back automatically if the restored DB fails schema verification).
 */
function assertVerifiedChurchlySqliteFile(filePath: string, label: string): void {
  const probe = new DatabaseSync(filePath, { readOnly: true });
  try {
    const integrityRows = probe.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check?: string }>;
    if (integrityRows.length !== 1 || integrityRows[0]?.integrity_check !== 'ok') {
      const detail = integrityRows.map((r) => r.integrity_check).filter(Boolean).join('; ') || 'unknown';
      throw new Error(`${label}: SQLite integrity check failed: ${detail}`);
    }
    const fkRows = probe.prepare('PRAGMA foreign_key_check').all() as Array<unknown>;
    if (fkRows.length > 0) {
      throw new Error(`${label}: SQLite foreign key check failed (${fkRows.length} violation(s))`);
    }
    const hasBooks = probe
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='books'")
      .get();
    if (!hasBooks) {
      throw new Error(`${label}: Uploaded SQLite file is missing required Churchly Bible/Hymns tables`);
    }
  } finally {
    probe.close();
  }
}

export function replaceDatabaseFile(buffer: Buffer): { preRestoreBackupPath: string | null } {
  if (!buffer || buffer.length < 1024 || !buffer.subarray(0, 16).toString('utf8').startsWith('SQLite format 3')) {
    throw new Error('Uploaded file is not a valid SQLite 3 database');
  }

  const tmpVerifyPath = path.join(
    os.tmpdir(),
    `churchly_restore_verify_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.db`
  );
  try {
    fs.writeFileSync(tmpVerifyPath, buffer);
    assertVerifiedChurchlySqliteFile(tmpVerifyPath, 'Pre-restore check');
  } finally {
    if (fs.existsSync(tmpVerifyPath)) {
      try { fs.unlinkSync(tmpVerifyPath); } catch { /* ignore */ }
    }
  }

  const dbPath = getResolvedDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const defaultPreRestorePath = `${dbPath}.pre-restore.bak`;
  // NEVER delete or overwrite an existing valid pre-restore.bak; create a timestamped snapshot alongside it instead.
  const preRestoreBackupPath = fs.existsSync(dbPath)
    ? fs.existsSync(defaultPreRestorePath)
      ? `${dbPath}.pre-restore-${Date.now()}-${process.pid}.bak`
      : defaultPreRestorePath
    : null;
  if (preRestoreBackupPath) {
    try {
      const snapDb = getDb();
      const escapedTarget = preRestoreBackupPath.replace(/'/g, "''");
      snapDb.exec(`VACUUM INTO '${escapedTarget}'`);
    } catch {
      // Fallback if DB is not currently open or VACUUM INTO fails
      fs.copyFileSync(dbPath, preRestoreBackupPath);
    }
  }

  // Write incoming verified buffer to a same-filesystem temp file & fsync before swapping
  const tmpSwapPath = `${dbPath}.restore_tmp_${process.pid}_${Date.now()}`;
  const fd = fs.openSync(tmpSwapPath, 'w');
  try {
    fs.writeSync(fd, buffer);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  // Verify the swapped temp file passes full integrity & FK check before touching active DB
  assertVerifiedChurchlySqliteFile(tmpSwapPath, 'Temp restore verification');

  // Close open SQLite connection FIRST so Windows does not throw EBUSY on file replacement
  closeDb();
  removeSqliteSidecars(dbPath);
  try {
    fs.renameSync(tmpSwapPath, dbPath);
    try {
      const dirFd = fs.openSync(path.dirname(dbPath), 'r');
      try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
    } catch {
      // Directory fsync may be unsupported on some platforms (e.g., Windows)
    }
    const reopened = reopenDb();
    reopened.prepare('SELECT COUNT(*) as c FROM books').get();
    return { preRestoreBackupPath };
  } catch (err) {
    if (fs.existsSync(tmpSwapPath)) {
      try { fs.unlinkSync(tmpSwapPath); } catch { /* ignore */ }
    }
    closeDb();
    removeSqliteSidecars(dbPath);
    if (preRestoreBackupPath && fs.existsSync(preRestoreBackupPath)) {
      fs.copyFileSync(preRestoreBackupPath, dbPath);
      try { reopenDb(); } catch { /* ignore */ }
    }
    throw err;
  }
}

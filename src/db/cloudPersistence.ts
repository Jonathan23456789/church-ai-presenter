import crypto from 'node:crypto';
import { desc, eq, and, ilike, sql, asc } from 'drizzle-orm';
import { db, pool, isCloudSqlConfigured } from './index.ts';
import * as schema from './schema.ts';

export const REQUIRED_BOOKS_COUNT = 66;
export const REQUIRED_CHAPTERS_COUNT = 1189;
export const REQUIRED_VERSES_MIN = 62000;
export const REQUIRED_HYMNS_MIN = 20;
export const REQUIRED_HYMN_SLIDES_MIN = 60;
export const INLINE_MEDIA_MAX_BYTES = 512 * 1024;

/**
 * Returns true when Cloud SQL should be used as the authoritative durable database.
 * Automatically stays disabled when CHURCHLY_DB_PATH is set so isolated tests never touch production Cloud SQL.
 */
export function isCloudSqlActive(): boolean {
  if (process.env['CHURCHLY_DISABLE_CLOUDSQL'] === '1') return false;
  if (process.env['CHURCHLY_DB_PATH']) return false;
  return isCloudSqlConfigured();
}

export interface TranslationCompletenessRow {
  code: string;
  language: string;
  expectedBooks: number;
  expectedChapters: number;
  expectedVerses: number;
  actualBooks: number;
  actualChapters: number;
  actualVerses: number;
  complete: boolean;
}

export interface CloudSqlHealthReport {
  configured: boolean;
  active: boolean;
  connected: boolean;
  latencyMs: number;
  engine: 'postgresql';
  schemaVersion: string | null;
  tableCount: number;
  translations: TranslationCompletenessRow[];
  booksCount: number;
  versesCount: number;
  hymnsCount: number;
  hymnSlidesCount: number;
  appSettingsCount: number;
  booksOk: boolean;
  versesOk: boolean;
  hymnsOk: boolean;
  hymnSlidesOk: boolean;
  canonicalComplete: boolean;
  objectStorage: {
    status: 'gcs_configured' | 'partial_inline_only' | 'unconfigured';
    gcsBucketConfigured: boolean;
    gcsBucketReachable: false;
    trackedObjects: number;
    inlineStoredObjects: number;
    totalTrackedBytes: number;
    note: string;
  };
  sync: {
    pendingCount: number;
    failedCount: number;
  };
  error: string | null;
  checkedAt: string;
}

function sanitizeDbError(context: string, err: unknown): Error {
  console.error(`[CloudSQL] ${context}:`, err);
  return new Error('Cloud database operation failed.', { cause: err });
}

export async function evaluateCloudSqlHealth(): Promise<CloudSqlHealthReport> {
  const checkedAt = new Date().toISOString();
  const configured = isCloudSqlConfigured();
  const active = isCloudSqlActive();
  const baseReport: CloudSqlHealthReport = {
    configured,
    active,
    connected: false,
    latencyMs: 0,
    engine: 'postgresql',
    schemaVersion: null,
    tableCount: 0,
    translations: [],
    booksCount: 0,
    versesCount: 0,
    hymnsCount: 0,
    hymnSlidesCount: 0,
    appSettingsCount: 0,
    booksOk: false,
    versesOk: false,
    hymnsOk: false,
    hymnSlidesOk: false,
    canonicalComplete: false,
    objectStorage: {
      status: 'unconfigured',
      gcsBucketConfigured: false,
      gcsBucketReachable: false,
      trackedObjects: 0,
      inlineStoredObjects: 0,
      totalTrackedBytes: 0,
      note: 'External object storage (GCS/Firebase Storage) is intentionally disabled; small media assets (<=512 KB) are stored inline in Cloud SQL, while larger files remain on local container disk.',
    },
    sync: { pendingCount: 0, failedCount: 0 },
    error: null,
    checkedAt,
  };

  if (!configured || !active) {
    baseReport.error = !configured ? 'Cloud SQL is not configured' : 'Cloud SQL disabled in isolated test mode';
    return baseReport;
  }

  const started = Date.now();
  try {
    await pool.query('SELECT 1');
    baseReport.connected = true;
    baseReport.latencyMs = Date.now() - started;

    const [
      migRes,
      tblRes,
      countsRes,
      transRes,
      mediaRes,
      syncRes,
    ] = await Promise.all([
      pool.query<{ version: string }>(
        'SELECT version FROM schema_migrations ORDER BY applied_at DESC LIMIT 1'
      ),
      pool.query<{ cnt: string }>(
        "SELECT COUNT(*)::text AS cnt FROM information_schema.tables WHERE table_schema = 'public'"
      ),
      pool.query<{
        books_count: string;
        verses_count: string;
        hymns_count: string;
        hymn_slides_count: string;
        app_settings_count: string;
      }>(`
        SELECT
          (SELECT COUNT(*)::text FROM books) AS books_count,
          (SELECT COUNT(*)::text FROM verses) AS verses_count,
          (SELECT COUNT(*)::text FROM hymns) AS hymns_count,
          (SELECT COUNT(*)::text FROM hymn_slides) AS hymn_slides_count,
          (SELECT COUNT(*)::text FROM app_settings) AS app_settings_count
      `),
      pool.query<{
        code: string;
        language: string;
        expected_books: number;
        expected_chapters: number;
        expected_verses: number;
        actual_books: string;
        actual_chapters: string;
        actual_verses: string;
      }>(`
        SELECT t.code, t.language, t.book_count AS expected_books, t.chapter_count AS expected_chapters, t.verse_count AS expected_verses,
               COUNT(DISTINCT v.book_id)::text AS actual_books,
               COUNT(DISTINCT (v.book_id || ':' || v.chapter))::text AS actual_chapters,
               COUNT(v.id)::text AS actual_verses
        FROM translations t
        LEFT JOIN verses v ON v.translation_code = t.code
        GROUP BY t.code, t.language, t.book_count, t.chapter_count, t.verse_count
        ORDER BY t.code
      `),
      pool.query<{ total: string; inline_cnt: string; total_bytes: string }>(`
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE storage_backend = 'postgres_inline')::text AS inline_cnt,
          COALESCE(SUM(byte_size), 0)::text AS total_bytes
        FROM cloud_media_objects
      `),
      pool.query<{ pending_cnt: string; failed_cnt: string }>(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'pending')::text AS pending_cnt,
          COUNT(*) FILTER (WHERE status = 'failed')::text AS failed_cnt
        FROM cloud_sync_queue
      `),
    ]);

    baseReport.schemaVersion = migRes.rows[0]?.version ?? null;
    baseReport.tableCount = Number(tblRes.rows[0]?.cnt ?? 0);

    const c = countsRes.rows[0];
    baseReport.booksCount = Number(c?.books_count ?? 0);
    baseReport.versesCount = Number(c?.verses_count ?? 0);
    baseReport.hymnsCount = Number(c?.hymns_count ?? 0);
    baseReport.hymnSlidesCount = Number(c?.hymn_slides_count ?? 0);
    baseReport.appSettingsCount = Number(c?.app_settings_count ?? 0);

    baseReport.translations = transRes.rows.map((r) => {
      const actualBooks = Number(r.actual_books);
      const actualChapters = Number(r.actual_chapters);
      const actualVerses = Number(r.actual_verses);
      return {
        code: r.code,
        language: r.language,
        expectedBooks: Number(r.expected_books),
        expectedChapters: Number(r.expected_chapters),
        expectedVerses: Number(r.expected_verses),
        actualBooks,
        actualChapters,
        actualVerses,
        complete:
          actualBooks >= Number(r.expected_books) &&
          actualChapters >= Number(r.expected_chapters) &&
          actualVerses >= Number(r.expected_verses),
      };
    });

    baseReport.booksOk = baseReport.booksCount >= REQUIRED_BOOKS_COUNT;
    baseReport.versesOk = baseReport.versesCount >= REQUIRED_VERSES_MIN;
    baseReport.hymnsOk = baseReport.hymnsCount >= REQUIRED_HYMNS_MIN;
    baseReport.hymnSlidesOk = baseReport.hymnSlidesCount >= REQUIRED_HYMN_SLIDES_MIN;
    baseReport.canonicalComplete =
      baseReport.booksOk &&
      baseReport.versesOk &&
      baseReport.hymnsOk &&
      baseReport.hymnSlidesOk &&
      baseReport.translations.length >= 2 &&
      baseReport.translations.every((t) => t.complete);

    const m = mediaRes.rows[0];
    const trackedObjects = Number(m?.total ?? 0);
    const inlineStoredObjects = Number(m?.inline_cnt ?? 0);
    const totalTrackedBytes = Number(m?.total_bytes ?? 0);
    baseReport.objectStorage = {
      status: trackedObjects > 0 ? 'partial_inline_only' : 'unconfigured',
      gcsBucketConfigured: false,
      gcsBucketReachable: false,
      trackedObjects,
      inlineStoredObjects,
      totalTrackedBytes,
      note: 'External object storage (GCS/Firebase Storage) is intentionally disabled; small general assets (<=512 KB) are mirrored inline in Cloud SQL PostgreSQL, while files >512 KB remain ephemeral on container disk.',
    };

    const s = syncRes.rows[0];
    baseReport.sync = {
      pendingCount: Number(s?.pending_cnt ?? 0),
      failedCount: Number(s?.failed_cnt ?? 0),
    };

    return baseReport;
  } catch (err) {
    console.error('[CloudSQL] health check failed:', err);
    baseReport.latencyMs = Date.now() - started;
    baseReport.connected = false;
    baseReport.error = 'Cloud SQL connectivity check failed';
    return baseReport;
  }
}

export async function getCloudSettings(): Promise<Record<string, string>> {
  try {
    const rows = await db.select().from(schema.appSettings).orderBy(asc(schema.appSettings.key));
    const map: Record<string, string> = {};
    for (const r of rows) {
      map[r.key] = r.value;
    }
    return map;
  } catch (err) {
    throw sanitizeDbError('getCloudSettings', err);
  }
}

export async function upsertCloudSettings(entries: Record<string, unknown>): Promise<Record<string, string>> {
  try {
    const pairs = Object.entries(entries).filter(([k, v]) => typeof k === 'string' && k.length > 0 && v !== undefined);
    for (const [key, value] of pairs) {
      const strVal = typeof value === 'string' ? value : JSON.stringify(value);
      await db
        .insert(schema.appSettings)
        .values({ key, value: strVal })
        .onConflictDoUpdate({
          target: schema.appSettings.key,
          set: { value: strVal },
        });
    }
    return await getCloudSettings();
  } catch (err) {
    throw sanitizeDbError('upsertCloudSettings', err);
  }
}

export async function listCloudBooks() {
  try {
    return await db.select().from(schema.books).orderBy(asc(schema.books.id));
  } catch (err) {
    throw sanitizeDbError('listCloudBooks', err);
  }
}

export async function getCloudChapterVerses(translationCode: string, bookCode: string, chapter: number) {
  try {
    return await db
      .select({
        id: schema.verses.id,
        translation_code: schema.verses.translation_code,
        book_id: schema.verses.book_id,
        book_code: schema.verses.book_code,
        chapter: schema.verses.chapter,
        verse: schema.verses.verse,
        text: schema.verses.text,
      })
      .from(schema.verses)
      .where(
        and(
          eq(schema.verses.translation_code, translationCode.toUpperCase()),
          eq(schema.verses.book_code, bookCode.toUpperCase()),
          eq(schema.verses.chapter, chapter)
        )
      )
      .orderBy(asc(schema.verses.verse));
  } catch (err) {
    throw sanitizeDbError('getCloudChapterVerses', err);
  }
}

function normalizeForSearch(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');
}

export async function searchCloudBible(query: string, translationCode = '', limit = 40) {
  try {
    const clean = normalizeForSearch(query);
    if (!clean) return [];
    const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
    const pattern = `%${clean}%`;
    const whereClause = translationCode
      ? and(
          eq(schema.verses.translation_code, translationCode.toUpperCase()),
          ilike(schema.verses.text_normalized, pattern)
        )
      : ilike(schema.verses.text_normalized, pattern);

    return await db
      .select({
        id: schema.verses.id,
        translation_code: schema.verses.translation_code,
        book_code: schema.verses.book_code,
        book_name_ar: schema.books.name_ar,
        book_name_en: schema.books.name_en,
        chapter: schema.verses.chapter,
        verse: schema.verses.verse,
        text: schema.verses.text,
      })
      .from(schema.verses)
      .innerJoin(schema.books, eq(schema.verses.book_id, schema.books.id))
      .where(whereClause)
      .orderBy(asc(schema.verses.book_id), asc(schema.verses.chapter), asc(schema.verses.verse))
      .limit(safeLimit);
  } catch (err) {
    throw sanitizeDbError('searchCloudBible', err);
  }
}

export async function listCloudHymns(search = '') {
  try {
    const clean = normalizeForSearch(search);
    if (clean) {
      return await db
        .select()
        .from(schema.hymns)
        .where(ilike(schema.hymns.title_normalized, `%${clean}%`))
        .orderBy(asc(schema.hymns.id));
    }
    return await db.select().from(schema.hymns).orderBy(asc(schema.hymns.id));
  } catch (err) {
    throw sanitizeDbError('listCloudHymns', err);
  }
}

export async function getCloudHymnById(id: number) {
  try {
    const hymnRows = await db.select().from(schema.hymns).where(eq(schema.hymns.id, id)).limit(1);
    if (!hymnRows[0]) return null;
    const slides = await db
      .select()
      .from(schema.hymnSlides)
      .where(eq(schema.hymnSlides.hymn_id, id))
      .orderBy(asc(schema.hymnSlides.slide_order));
    return { ...hymnRows[0], slides };
  } catch (err) {
    throw sanitizeDbError('getCloudHymnById', err);
  }
}

export async function listCloudMediaObjects(limit = 200) {
  try {
    const safeLimit = Math.max(1, Math.min(500, Math.trunc(limit)));
    return await db
      .select({
        id: schema.cloudMediaObjects.id,
        objectKey: schema.cloudMediaObjects.objectKey,
        storageBackend: schema.cloudMediaObjects.storageBackend,
        originalFilename: schema.cloudMediaObjects.originalFilename,
        mimeType: schema.cloudMediaObjects.mimeType,
        byteSize: schema.cloudMediaObjects.byteSize,
        sha256Hash: schema.cloudMediaObjects.sha256Hash,
        mediaItemId: schema.cloudMediaObjects.mediaItemId,
        bucketName: schema.cloudMediaObjects.bucketName,
        createdAt: schema.cloudMediaObjects.createdAt,
        updatedAt: schema.cloudMediaObjects.updatedAt,
      })
      .from(schema.cloudMediaObjects)
      .orderBy(desc(schema.cloudMediaObjects.updatedAt))
      .limit(safeLimit);
  } catch (err) {
    throw sanitizeDbError('listCloudMediaObjects', err);
  }
}

export async function getCloudMediaObjectContent(id: number) {
  try {
    const rows = await db
      .select()
      .from(schema.cloudMediaObjects)
      .where(eq(schema.cloudMediaObjects.id, id))
      .limit(1);
    const obj = rows[0];
    if (!obj) return null;
    if (!obj.inlineContentBase64) return { ...obj, buffer: null };
    const buffer = Buffer.from(obj.inlineContentBase64, 'base64');
    const actualSha = crypto.createHash('sha256').update(buffer).digest('hex');
    return { ...obj, buffer, sha256Verified: actualSha === obj.sha256Hash };
  } catch (err) {
    throw sanitizeDbError('getCloudMediaObjectContent', err);
  }
}

export async function listCloudPresentationHistory(limit = 50) {
  try {
    const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
    return await db
      .select()
      .from(schema.presentationHistory)
      .orderBy(desc(schema.presentationHistory.id))
      .limit(safeLimit);
  } catch (err) {
    throw sanitizeDbError('listCloudPresentationHistory', err);
  }
}

export async function recordCloudAuditEvent(
  eventType: string,
  actor: string,
  summary: string,
  details: Record<string, unknown> = {}
): Promise<void> {
  if (!isCloudSqlActive()) return;
  try {
    await db.insert(schema.cloudAuditEvents).values({
      eventType,
      actor,
      summary,
      detailsJson: JSON.stringify(details),
    });
  } catch (err) {
    console.error('[CloudSQL] recordCloudAuditEvent failed:', err);
  }
}

/**
 * Mirrors settings writes durably to Cloud SQL without crashing local presentation flows.
 */
export function mirrorSettingsToCloudSqlAsync(entries: Record<string, unknown>): void {
  if (!isCloudSqlActive()) return;
  void upsertCloudSettings(entries).catch((err) => {
    console.error('[CloudSQL] background settings mirror failed:', err);
  });
}

export async function getCloudSyncStatus() {
  try {
    const res = await pool.query<{ status: string; cnt: string }>(
      'SELECT status, COUNT(*)::text AS cnt FROM cloud_sync_queue GROUP BY status'
    );
    const counts: Record<string, number> = { pending: 0, synced: 0, failed: 0 };
    for (const r of res.rows) {
      counts[r.status] = Number(r.cnt);
    }
    const recent = await db
      .select()
      .from(schema.cloudAuditEvents)
      .orderBy(desc(schema.cloudAuditEvents.id))
      .limit(15);
    return { counts, recentAuditEvents: recent };
  } catch (err) {
    throw sanitizeDbError('getCloudSyncStatus', err);
  }
}

/**
 * Returns a concise public-safe summary of Cloud SQL + translation completeness.
 */
export async function getCloudPublicStatusSummary() {
  const health = await evaluateCloudSqlHealth();
  return {
    connected: health.connected,
    engine: health.engine,
    schemaVersion: health.schemaVersion,
    tableCount: health.tableCount,
    latencyMs: health.latencyMs,
    translations: health.translations,
    booksCount: health.booksCount,
    versesCount: health.versesCount,
    hymnsCount: health.hymnsCount,
    hymnSlidesCount: health.hymnSlidesCount,
    appSettingsCount: health.appSettingsCount,
    canonicalComplete: health.canonicalComplete,
    objectStorage: health.objectStorage,
    sync: health.sync,
    checkedAt: health.checkedAt,
  };
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MAX_MEDIA_FILE_BYTES, inferCanonicalMimeType } from '../../src/shared/mediaUtils';
import type {
  MediaAnalysisResult,
  MediaImportErrorCode,
  MediaImportJob,
  MediaItem,
  MediaProviderId,
  MediaSourceMetadata,
} from '../../src/shared/types';
import { getDb } from '../db';
import {
  ensureMediaDirs,
  getMediaById,
  ingestUploadedMediaFile,
} from '../mediaService';
import {
  computeFileSha256,
  inspectBinaryFileHeader,
  scanFileWithAvailableAntivirus,
} from './fileSecurity';
import { resolveProviderForUrl } from './registry';
import {
  redactUrlForLogging,
  SafeImportError,
  validateAndResolveSafeUrl,
} from './safeNetwork';

const IMPORT_TEMP_DIR = path.join(os.tmpdir(), 'churchly-media-imports');

function ensureTempDir(): void {
  fs.mkdirSync(IMPORT_TEMP_DIR, { recursive: true });
}

export function cleanupStaleImportTempFiles(maxAgeMs = 60 * 60 * 1000): number {
  if (!fs.existsSync(IMPORT_TEMP_DIR)) return 0;
  let removed = 0;
  const now = Date.now();
  for (const name of fs.readdirSync(IMPORT_TEMP_DIR)) {
    const full = path.join(IMPORT_TEMP_DIR, name);
    try {
      const st = fs.statSync(full);
      if (now - st.mtimeMs > maxAgeMs) {
        fs.unlinkSync(full);
        removed += 1;
      }
    } catch {
      // ignore
    }
  }
  return removed;
}

export function findDuplicateBySourceUrl(normalizedUrl: string): { id: number; title: string } | null {
  if (!normalizedUrl) return null;
  const row = getDb()
    .prepare('SELECT id, title FROM media_items WHERE source_url = ? LIMIT 1')
    .get(normalizedUrl) as { id: number; title: string } | undefined;
  return row ? { id: Number(row.id), title: String(row.title) } : null;
}

export function findDuplicateByContentHash(hash: string): { id: number; title: string } | null {
  if (!hash) return null;
  const row = getDb()
    .prepare('SELECT id, title FROM media_items WHERE content_hash = ? LIMIT 1')
    .get(hash) as { id: number; title: string } | undefined;
  return row ? { id: Number(row.id), title: String(row.title) } : null;
}

function mapJobRow(row: Record<string, any>): MediaImportJob {
  return {
    id: String(row.id),
    source_url: String(row.source_url),
    normalized_url: String(row.normalized_url),
    provider: String(row.provider) as MediaProviderId,
    media_type: row.media_type ? (String(row.media_type) as MediaImportJob['media_type']) : null,
    storage_status: row.storage_status ? (String(row.storage_status) as MediaImportJob['storage_status']) : null,
    status: String(row.status) as MediaImportJob['status'],
    stage_label: String(row.stage_label || ''),
    bytes_downloaded: Number(row.bytes_downloaded || 0),
    total_bytes: row.total_bytes !== null && row.total_bytes !== undefined ? Number(row.total_bytes) : null,
    media_item_id: row.media_item_id !== null && row.media_item_id !== undefined ? Number(row.media_item_id) : null,
    error_code: row.error_code ? (String(row.error_code) as MediaImportErrorCode) : null,
    error_message: row.error_message ? String(row.error_message) : null,
    can_embed_fallback: Number(row.can_embed_fallback || 0),
    attempts: Number(row.attempts || 1),
    requested_by: String(row.requested_by || 'operator'),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function listImportJobs(limit = 30): MediaImportJob[] {
  const rows = getDb()
    .prepare('SELECT * FROM media_import_jobs ORDER BY created_at DESC, rowid DESC LIMIT ?')
    .all(Math.max(1, Math.min(100, limit))) as Array<Record<string, any>>;
  return rows.map(mapJobRow);
}

export function getImportJobById(jobId: string): MediaImportJob | null {
  const row = getDb()
    .prepare('SELECT * FROM media_import_jobs WHERE id = ?')
    .get(jobId) as Record<string, any> | undefined;
  return row ? mapJobRow(row) : null;
}

export function deleteImportJob(jobId: string): void {
  getDb().prepare('DELETE FROM media_import_jobs WHERE id = ?').run(jobId);
}

function updateJob(
  jobId: string,
  fields: Partial<{
    provider: MediaProviderId;
    normalized_url: string;
    media_type: string | null;
    storage_status: string | null;
    status: MediaImportJob['status'];
    stage_label: string;
    bytes_downloaded: number;
    total_bytes: number | null;
    media_item_id: number | null;
    error_code: MediaImportErrorCode | null;
    error_message: string | null;
    can_embed_fallback: number;
  }>
): void {
  const keys = Object.keys(fields);
  if (keys.length === 0) return;
  const sets = keys.map((k) => `${k} = ?`).concat("updated_at = datetime('now')");
  const vals = keys.map((k) => (fields as Record<string, unknown>)[k]);
  vals.push(jobId);
  getDb()
    .prepare(`UPDATE media_import_jobs SET ${sets.join(', ')} WHERE id = ?`)
    .run(...(vals as Array<string | number | null>));
}

export async function analyzeMediaUrl(rawUrl: string): Promise<MediaAnalysisResult> {
  const redacted = redactUrlForLogging(rawUrl);
  let targetUrl: URL;
  try {
    const resolved = await validateAndResolveSafeUrl(rawUrl);
    targetUrl = resolved.url;
  } catch (err) {
    const safeErr =
      err instanceof SafeImportError
        ? err
        : new SafeImportError({ code: 'INVALID_URL', message: (err as Error).message });
    return {
      ok: false,
      originalUrl: redacted,
      normalizedUrl: redacted,
      provider: 'direct',
      providerName: 'URL Validation',
      mediaType: null,
      storageStatus: 'external_link',
      canDownload: false,
      canEmbed: false,
      requiresAuth: false,
      title: '',
      description: '',
      creator: '',
      thumbnailUrl: null,
      embedConfig: null,
      mimeType: '',
      fileExt: '',
      fileSizeBytes: null,
      durationMs: 0,
      width: 0,
      height: 0,
      warnings: [],
      errorCode: safeErr.code,
      errorMessage: safeErr.message,
      errorMessageAr: safeErr.messageAr,
      canEmbedFallback: false,
    };
  }

  const provider = resolveProviderForUrl(targetUrl);
  const validation = await provider.validate(targetUrl);
  if (!validation.valid) {
    return {
      ok: false,
      originalUrl: redacted,
      normalizedUrl: redactUrlForLogging(validation.normalizedUrl),
      provider: provider.id,
      providerName: provider.displayName,
      mediaType: null,
      storageStatus: 'external_link',
      canDownload: false,
      canEmbed: provider.capabilities.supportsEmbed,
      requiresAuth: provider.capabilities.requiresAuthForPrivate,
      title: '',
      description: '',
      creator: '',
      thumbnailUrl: null,
      embedConfig: null,
      mimeType: '',
      fileExt: '',
      fileSizeBytes: null,
      durationMs: 0,
      width: 0,
      height: 0,
      warnings: [],
      errorCode: validation.errorCode || 'INVALID_URL',
      errorMessage: validation.errorMessage || 'Invalid URL for provider.',
      errorMessageAr: validation.errorMessageAr || validation.errorMessage || 'رابط غير صالح.',
    };
  }

  try {
    const meta = await provider.getMetadata(targetUrl);
    const dup = findDuplicateBySourceUrl(meta.normalizedUrl) || findDuplicateBySourceUrl(meta.originalUrl);
    return {
      ...meta,
      originalUrl: redacted,
      duplicateItemId: dup?.id || null,
      duplicateTitle: dup?.title || null,
    };
  } catch (err) {
    const safeErr =
      err instanceof SafeImportError
        ? err
        : new SafeImportError({ code: 'NETWORK_ERROR', message: (err as Error).message });
    const embedConfig = provider.getEmbedConfiguration(targetUrl);
    return {
      ok: false,
      originalUrl: redacted,
      normalizedUrl: redactUrlForLogging(validation.normalizedUrl),
      provider: provider.id,
      providerName: provider.displayName,
      mediaType: null,
      storageStatus: embedConfig ? 'external_embed' : 'external_link',
      canDownload: false,
      canEmbed: Boolean(embedConfig),
      requiresAuth: safeErr.code === 'PRIVATE_OR_AUTH_REQUIRED',
      title: '',
      description: '',
      creator: '',
      thumbnailUrl: null,
      embedConfig,
      mimeType: '',
      fileExt: '',
      fileSizeBytes: null,
      durationMs: 0,
      width: 0,
      height: 0,
      warnings: [],
      errorCode: safeErr.code,
      errorMessage: safeErr.message,
      errorMessageAr: safeErr.messageAr,
      canEmbedFallback: Boolean(embedConfig) || safeErr.canEmbedFallback,
    };
  }
}

export interface ExecuteImportOptions {
  url: string;
  customTitle?: string;
  description?: string;
  category?: string;
  tags?: string[];
  folderId?: number | null;
  preferEmbed?: boolean;
  allowDuplicate?: boolean;
  requestedBy?: string;
  existingJobId?: string;
}

export async function executeMediaUrlImport(opts: ExecuteImportOptions): Promise<{
  job: MediaImportJob;
  item: MediaItem | null;
  duplicate: boolean;
}> {
  ensureMediaDirs();
  ensureTempDir();

  const db = getDb();
  const redactedUrl = redactUrlForLogging(opts.url);
  const jobId = opts.existingJobId || `imp_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
  const ownerRole = (opts.requestedBy || 'operator').trim() || 'operator';

  if (opts.existingJobId) {
    db.prepare(
      `UPDATE media_import_jobs
       SET status = 'analyzing', stage_label = 'Retrying import', error_code = NULL, error_message = NULL,
           attempts = attempts + 1, updated_at = datetime('now')
       WHERE id = ?`
    ).run(jobId);
  } else {
    db.prepare(
      `INSERT INTO media_import_jobs (id, source_url, normalized_url, provider, status, stage_label, requested_by)
       VALUES (?, ?, ?, 'direct', 'analyzing', 'Analyzing source URL', ?)`
    ).run(jobId, redactedUrl, redactedUrl, ownerRole);
  }

  let tempPathToClean: string | undefined;

  try {
    const resolved = await validateAndResolveSafeUrl(opts.url);
    const provider = resolveProviderForUrl(resolved.url);
    updateJob(jobId, { provider: provider.id, stage_label: `Identified ${provider.displayName}` });

    const validation = await provider.validate(resolved.url);
    if (!validation.valid) {
      throw new SafeImportError({
        code: validation.errorCode || 'INVALID_URL',
        message: validation.errorMessage || 'Invalid URL for provider.',
        messageAr: validation.errorMessageAr,
      });
    }

    const normalizedSafeLog = redactUrlForLogging(validation.normalizedUrl);
    updateJob(jobId, { normalized_url: normalizedSafeLog });

    // Check URL duplicate before downloading
    if (!opts.allowDuplicate) {
      const existingDup = findDuplicateBySourceUrl(validation.normalizedUrl);
      if (existingDup) {
        const existingItem = getMediaById(existingDup.id);
        if (existingItem) {
          updateJob(jobId, {
            status: 'completed',
            stage_label: 'Duplicate detected — using existing item',
            media_item_id: existingItem.id,
            media_type: existingItem.media_type,
            storage_status: existingItem.storage_status || 'local',
          });
          return { job: getImportJobById(jobId)!, item: existingItem, duplicate: true };
        }
      }
    }

    const result = await provider.importMedia(resolved.url, {
      preferEmbed: opts.preferEmbed,
      tempDir: IMPORT_TEMP_DIR,
      maxBytes: MAX_MEDIA_FILE_BYTES,
      onProgress: (p) => {
        updateJob(jobId, {
          status: p.status,
          stage_label: p.stageLabel,
          bytes_downloaded: p.bytesDownloaded ?? 0,
          total_bytes: p.totalBytes ?? null,
        });
      },
    });
    tempPathToClean = result.downloadedTempPath;

    const finalTitle = (opts.customTitle || result.title || 'Imported Media').trim();
    const finalDescription = (opts.description ?? result.description ?? '').trim();
    const tags = Array.isArray(opts.tags) ? opts.tags.map((t) => t.trim()).filter(Boolean) : [];
    const folderId = opts.folderId && Number.isFinite(opts.folderId) ? opts.folderId : null;

    if (result.storageStatus === 'external_embed') {
      updateJob(jobId, {
        status: 'processing',
        stage_label: 'Saving authorized embed entry',
        media_type: result.mediaType,
        storage_status: 'external_embed',
      });

      const category = (opts.category || '').trim() || (result.mediaType === 'presentation' ? 'Presentations' : 'Online Videos');
      const sourceMeta: MediaSourceMetadata = {
        ...result.sourceMetadata,
        warnings: result.warnings,
      };
      const extThumb =
        result.externalThumbnailUrl && /^https?:\/\//i.test(result.externalThumbnailUrl)
          ? result.externalThumbnailUrl
          : '';
      const insertRes = db
        .prepare(
          `INSERT INTO media_items (
            title, original_filename, media_type, mime_type, file_ext, file_size,
            file_path, folder_id, category, tags_json, description, artist,
            duration_ms, width, height,
            source_url, original_url, provider, provider_content_id,
            storage_status, playback_strategy, compatibility_status, processing_status,
            embed_url, external_thumbnail_url, creator, owner_role, source_metadata_json
          ) VALUES (?, ?, ?, ?, ?, 0, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'external_embed', ?, ?, 'ready', ?, ?, ?, ?, ?)`
        )
        .run(
          finalTitle,
          `${finalTitle}${result.fileExt || '.embed'}`,
          result.mediaType,
          result.mimeType,
          result.fileExt || '.embed',
          folderId,
          category,
          JSON.stringify(tags),
          finalDescription,
          result.creator || '',
          result.durationMs || 0,
          result.width || 1280,
          result.height || 720,
          redactUrlForLogging(result.normalizedUrl),
          redactUrlForLogging(result.originalUrl || result.sourceUrl || result.normalizedUrl),
          provider.id,
          result.providerContentId || result.sourceMetadata?.providerVideoId || '',
          result.playbackStrategy || (provider.id === 'google_slides' || provider.id === 'google_drive' ? 'AUTHORIZED_CLOUD_PREVIEW' : 'OFFICIAL_EMBED'),
          result.compatibilityStatus || 'READY_TO_EMBED',
          result.embedUrl || '',
          extThumb,
          result.creator || '',
          ownerRole,
          JSON.stringify(sourceMeta)
        );

      const saved = getMediaById(Number(insertRes.lastInsertRowid))!;
      updateJob(jobId, {
        status: 'completed',
        stage_label: 'Completed (External Embed)',
        media_item_id: saved.id,
        media_type: saved.media_type,
        storage_status: 'external_embed',
      });
      return { job: getImportJobById(jobId)!, item: saved, duplicate: false };
    }

    // --- Local Download Import Path (strict binary validation + AV hook + dedup + ingest) ---
    if (!result.downloadedTempPath || !fs.existsSync(result.downloadedTempPath)) {
      throw new SafeImportError({
        code: 'STORAGE_ERROR',
        message: 'Downloaded temporary file is missing.',
        messageAr: 'الملف المؤقت الذي تم تنزيله غير موجود.',
      });
    }

    updateJob(jobId, { status: 'processing', stage_label: 'Verifying file signature & security' });
    const sig = inspectBinaryFileHeader(result.downloadedTempPath);
    if (!sig.valid || !sig.detectedType) {
      throw new SafeImportError({
        code: sig.rejectedExecutable
          ? 'SECURITY_REJECTED'
          : sig.isHtmlPage
          ? 'PRIVATE_OR_AUTH_REQUIRED'
          : 'UNSUPPORTED_FORMAT',
        message: sig.reason || 'Downloaded file failed binary signature verification.',
        messageAr: sig.isHtmlPage
          ? 'أرجع الرابط صفحة ويب بدلاً من ملف وسائط مباشر. تأكد من أن الملف عام.'
          : 'فشل التحقق من صحة وتوقيع الملف المنزّل.',
        canEmbedFallback: Boolean(provider.getEmbedConfiguration(resolved.url)),
      });
    }

    const avResult = await scanFileWithAvailableAntivirus(result.downloadedTempPath);
    if (avResult.status === 'infected') {
      throw new SafeImportError({
        code: 'SECURITY_REJECTED',
        message: 'File was rejected by antivirus scanner.',
        messageAr: 'تم رفض الملف بواسطة فاحص الفيروسات.',
      });
    }

    const contentHash = await computeFileSha256(result.downloadedTempPath);
    if (!opts.allowDuplicate) {
      const hashDup = findDuplicateByContentHash(contentHash);
      if (hashDup) {
        const existingItem = getMediaById(hashDup.id);
        if (existingItem) {
          fs.unlinkSync(result.downloadedTempPath);
          tempPathToClean = undefined;
          updateJob(jobId, {
            status: 'completed',
            stage_label: 'Duplicate file content detected — linked existing asset',
            media_item_id: existingItem.id,
            media_type: existingItem.media_type,
            storage_status: existingItem.storage_status || 'local',
          });
          return { job: getImportJobById(jobId)!, item: existingItem, duplicate: true };
        }
      }
    }

    // Ensure filename uses the verified canonical extension (never trust attacker extension)
    const rawBase = (result.originalFilename || finalTitle).replace(/\.[^.]+$/, '').trim() || 'imported_media';
    const verifiedFilename = `${rawBase}${sig.detectedExt}`;
    const stat = fs.statSync(result.downloadedTempPath);

    updateJob(jobId, {
      status: 'processing',
      stage_label: 'Extracting metadata & generating preview',
      media_type: sig.detectedType,
      storage_status: 'local',
    });

    const sourceMeta: MediaSourceMetadata = {
      ...result.sourceMetadata,
      warnings: result.warnings,
      antivirusScanStatus: avResult.status,
      antivirusScanner: avResult.scanner,
    };

    const ingested = await ingestUploadedMediaFile({
      tempFilePath: result.downloadedTempPath,
      originalFilename: verifiedFilename,
      mimeType: sig.detectedMime || inferCanonicalMimeType(sig.detectedExt),
      sizeBytes: stat.size,
      folderId,
      category: opts.category,
      tags,
      description: finalDescription,
      sourceUrl: redactUrlForLogging(result.normalizedUrl),
      provider: provider.id,
      storageStatus: 'local',
      creator: result.creator || '',
      contentHash,
      ownerRole,
      sourceMetadata: sourceMeta,
      customTitle: opts.customTitle ? finalTitle : undefined,
    });
    tempPathToClean = undefined; // moved/unlinked by ingestUploadedMediaFile

    updateJob(jobId, {
      status: 'completed',
      stage_label: 'Completed',
      media_item_id: ingested.id,
      media_type: ingested.media_type,
      storage_status: 'local',
      bytes_downloaded: stat.size,
      total_bytes: stat.size,
    });

    return { job: getImportJobById(jobId)!, item: ingested, duplicate: false };
  } catch (err) {
    if (tempPathToClean && fs.existsSync(tempPathToClean)) {
      try { fs.unlinkSync(tempPathToClean); } catch { /* ignore */ }
    }
    const safeErr =
      err instanceof SafeImportError
        ? err
        : new SafeImportError({ code: 'PROCESSING_ERROR', message: (err as Error).message });
    updateJob(jobId, {
      status: 'failed',
      stage_label: 'Failed',
      error_code: safeErr.code,
      error_message: safeErr.message,
      can_embed_fallback: safeErr.canEmbedFallback ? 1 : 0,
    });
    return { job: getImportJobById(jobId)!, item: null, duplicate: false };
  }
}

export async function retryImportJob(jobId: string): Promise<{
  job: MediaImportJob;
  item: MediaItem | null;
  duplicate: boolean;
}> {
  const existing = getImportJobById(jobId);
  if (!existing) {
    throw new SafeImportError({
      code: 'NOT_FOUND_OR_EXPIRED',
      message: 'Import job not found.',
      messageAr: 'مهمة الاستيراد غير موجودة.',
    });
  }
  return executeMediaUrlImport({
    url: existing.source_url,
    existingJobId: existing.id,
    requestedBy: existing.requested_by,
  });
}

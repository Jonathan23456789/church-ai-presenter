import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { getDb } from './db';
import { parsePptxOrPptFile } from './pptxParser';
import {
  computeFileSha256,
  extractDocxPreviewText,
  generateVideoPosterWithFfmpeg,
} from './mediaImport/fileSecurity';
import {
  convertSrtToVtt,
  filterMediaItems,
  getExtensionLower,
  sanitizeSvgContent,
  validateMediaUploadCandidate,
} from '../src/shared/mediaUtils';
import type {
  HymnAudioTrack,
  MediaFolder,
  MediaItem,
  MediaPlaylist,
  MediaPlaylistItem,
  MediaProviderId,
  MediaSearchFilters,
  MediaSourceMetadata,
  MediaStorageStats,
  MediaStorageStatus,
  MediaType,
  PptxDeck,
} from '../src/shared/types';

const execFileAsync = promisify(execFile);

export const MEDIA_ROOT = path.resolve(process.cwd(), 'data', 'media');
export const FILES_DIR = path.join(MEDIA_ROOT, 'files');
export const PPTX_ASSETS_DIR = path.join(MEDIA_ROOT, 'pptx_assets');
const THUMBNAILS_DIR = path.join(MEDIA_ROOT, 'thumbnails');
const COVERS_DIR = path.join(MEDIA_ROOT, 'covers');
const SUBTITLES_DIR = path.join(MEDIA_ROOT, 'subtitles');
const TRANSCODED_DIR = path.join(MEDIA_ROOT, 'transcoded');

export function ensureMediaDirs(): void {
  for (const d of [MEDIA_ROOT, FILES_DIR, PPTX_ASSETS_DIR, THUMBNAILS_DIR, COVERS_DIR, SUBTITLES_DIR, TRANSCODED_DIR]) {
    fs.mkdirSync(d, { recursive: true });
  }
}

function hasValidRasterImageSignature(buf: Buffer, ext: string): boolean {
  const lower = ext.toLowerCase();
  if (!buf || buf.length < 4) return false;
  if (lower === '.png') {
    return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (lower === '.jpg' || lower === '.jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (lower === '.gif') {
    const sig = buf.subarray(0, 6).toString('ascii');
    return sig === 'GIF87a' || sig === 'GIF89a';
  }
  if (lower === '.webp') {
    return buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return true;
}

function readImageDimensionsFromBuffer(buf: Buffer, ext: string): { width: number; height: number } {
  try {
    const lower = ext.toLowerCase();
    // PNG
    if (lower === '.png' && buf.length >= 24 && buf.subarray(1, 4).toString('ascii') === 'PNG') {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    // GIF
    if (lower === '.gif' && buf.length >= 10 && buf.subarray(0, 3).toString('ascii') === 'GIF') {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    // WEBP
    if (lower === '.webp' && buf.length >= 30 && buf.subarray(0, 4).toString('ascii') === 'RIFF') {
      const chunk = buf.subarray(12, 16).toString('ascii');
      if (chunk === 'VP8X' && buf.length >= 30) {
        const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return { width: w, height: h };
      }
      if (chunk === 'VP8 ' && buf.length >= 30) {
        return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      }
    }
    // JPEG SOF marker scan
    if ((lower === '.jpg' || lower === '.jpeg') && buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) {
          offset++;
          continue;
        }
        const marker = buf[offset + 1];
        if (marker >= 0xc0 && marker <= 0xc3) {
          return { width: buf.readUInt16BE(offset + 7), height: buf.readUInt16BE(offset + 5) };
        }
        const len = buf.readUInt16BE(offset + 2);
        if (len < 2) break;
        offset += 2 + len;
      }
    }
    // SVG viewBox / width / height
    if (lower === '.svg') {
      const head = buf.subarray(0, 4096).toString('utf8');
      const vb = head.match(/viewBox=["'][\d.\s-]+[\s,]+[\d.\s-]+[\s,]+([\d.]+)[\s,]+([\d.]+)["']/i);
      if (vb) return { width: Math.round(Number(vb[1])), height: Math.round(Number(vb[2])) };
      const wm = head.match(/\bwidth=["']([\d.]+)/i);
      const hm = head.match(/\bheight=["']([\d.]+)/i);
      if (wm && hm) return { width: Math.round(Number(wm[1])), height: Math.round(Number(hm[1])) };
    }
  } catch {
    // ignore metadata parse failure
  }
  return { width: 0, height: 0 };
}

function inspectPdfBuffer(buf: Buffer): { valid: boolean; pageCount: number } {
  if (!buf || buf.length < 16) return { valid: false, pageCount: 0 };
  const head = buf.subarray(0, 1024).toString('latin1');
  if (!head.includes('%PDF-')) {
    return { valid: false, pageCount: 0 };
  }
  const text = buf.toString('latin1');
  if (!/%%EOF/i.test(text) && !/\/Root\b/.test(text) && !/\/Pages\b/.test(text)) {
    return { valid: false, pageCount: 0 };
  }
  // Extract page count from page tree /Count or leaf /Type /Page nodes
  const leafMatches = text.match(/\/Type\s*\/Page\b(?!s)/g);
  const leafCount = leafMatches ? leafMatches.length : 0;
  const treeCountMatches = [...text.matchAll(/\/Type\s*\/Pages\b[\s\S]{0,200}?\/Count\s+(\d+)/g)];
  const maxTreeCount = treeCountMatches.reduce((max, m) => Math.max(max, Number(m[1]) || 0), 0);
  const pageCount = Math.max(leafCount, maxTreeCount, 1);
  return { valid: true, pageCount };
}

async function probeMediaWithFfprobe(absPath: string): Promise<{ durationMs: number; width: number; height: number }> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', absPath],
      { timeout: 6000 }
    );
    const data = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{ width?: number; height?: number; duration?: string }>;
    };
    const durSec = Number(data.format?.duration || data.streams?.[0]?.duration || 0);
    const vStream = (data.streams || []).find((s) => s.width && s.height);
    return {
      durationMs: Number.isFinite(durSec) && durSec > 0 ? Math.round(durSec * 1000) : 0,
      width: vStream?.width || 0,
      height: vStream?.height || 0,
    };
  } catch {
    return { durationMs: 0, width: 0, height: 0 };
  }
}

async function tryTranscodeMovToMp4(srcPath: string, outName: string): Promise<string | null> {
  try {
    const outPath = path.join(TRANSCODED_DIR, outName);
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', srcPath, '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-movflags', '+faststart', outPath],
      { timeout: 60000 }
    );
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 0) {
      return path.relative(process.cwd(), outPath);
    }
    return null;
  } catch {
    return null;
  }
}

function parseTagsJson(raw: string): string[] {
  try {
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

function mapMediaRow(row: Record<string, any>, includePptxDeck = false): MediaItem {
  const id = Number(row.id);
  let pptxDeck: PptxDeck | null = null;
  if (includePptxDeck && row.pptx_deck_json) {
    try {
      pptxDeck = JSON.parse(String(row.pptx_deck_json)) as PptxDeck;
    } catch {
      pptxDeck = null;
    }
  } else if (row.pptx_deck_json && row.media_type === 'presentation') {
    // Include compact slide plainText/count in list so smart search can search slide text too
    try {
      pptxDeck = JSON.parse(String(row.pptx_deck_json)) as PptxDeck;
    } catch {
      pptxDeck = null;
    }
  }

  let sourceMeta: MediaSourceMetadata = {};
  if (row.source_metadata_json) {
    try {
      sourceMeta = JSON.parse(String(row.source_metadata_json)) as MediaSourceMetadata;
    } catch {
      sourceMeta = {};
    }
  }
  const storageStatus = (row.storage_status || 'local') as MediaStorageStatus;
  const externalThumb = row.external_thumbnail_url ? String(row.external_thumbnail_url) : null;

  return {
    id,
    title: String(row.title || ''),
    original_filename: String(row.original_filename || ''),
    media_type: row.media_type as MediaType,
    mime_type: String(row.mime_type || ''),
    file_ext: String(row.file_ext || ''),
    file_size: Number(row.file_size || 0),
    folder_id: row.folder_id !== null && row.folder_id !== undefined ? Number(row.folder_id) : null,
    folder_name: row.folder_name ? String(row.folder_name) : undefined,
    category: String(row.category || 'General'),
    tags: parseTagsJson(String(row.tags_json || '[]')),
    description: String(row.description || ''),
    artist: row.artist ? String(row.artist) : '',
    duration_ms: Number(row.duration_ms || 0),
    width: Number(row.width || 0),
    height: Number(row.height || 0),
    slide_count: Number(row.slide_count || 0),
    last_position_sec: Number(row.last_position_sec || 0),
    is_favorite: Number(row.is_favorite || 0),
    use_count: Number(row.use_count || 0),
    last_opened_at: row.last_opened_at ? String(row.last_opened_at) : null,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
    stream_url: storageStatus === 'local' ? `/api/media/${id}/stream` : '',
    playable_url:
      storageStatus === 'local'
        ? row.playable_path
          ? `/api/media/${id}/stream?playable=1`
          : `/api/media/${id}/stream`
        : row.embed_url
        ? String(row.embed_url)
        : '',
    download_url: storageStatus === 'local' ? `/api/media/${id}/download` : '',
    thumbnail_url: row.thumbnail_path
      ? `/api/media/${id}/thumbnail`
      : externalThumb || (storageStatus === 'local' && row.media_type === 'image' ? `/api/media/${id}/stream` : null),
    cover_url: row.cover_path ? `/api/media/${id}/cover` : null,
    subtitle_url: row.subtitle_path ? `/api/media/${id}/subtitle` : null,
    pptx_deck: pptxDeck,
    source_url: row.source_url ? String(row.source_url) : '',
    original_url: row.original_url ? String(row.original_url) : row.source_url ? String(row.source_url) : '',
    provider: (row.provider || 'local') as MediaProviderId,
    provider_content_id: row.provider_content_id ? String(row.provider_content_id) : '',
    storage_status: storageStatus,
    playback_strategy: (row.playback_strategy || undefined) as MediaItem['playback_strategy'],
    compatibility_status: (row.compatibility_status || undefined) as MediaItem['compatibility_status'],
    processing_status: (row.processing_status || 'ready') as MediaItem['processing_status'],
    embed_url: row.embed_url ? String(row.embed_url) : '',
    external_thumbnail_url: externalThumb,
    creator: row.creator ? String(row.creator) : '',
    content_hash: row.content_hash ? String(row.content_hash) : '',
    owner_role: row.owner_role ? String(row.owner_role) : 'operator',
    last_played_at: row.last_played_at ? String(row.last_played_at) : null,
    last_error_json: row.last_error_json ? String(row.last_error_json) : '',
    file_missing:
      storageStatus === 'local'
        ? (() => {
            const fp = row.file_path ? String(row.file_path) : '';
            if (!fp) return true;
            const resolved = path.resolve(process.cwd(), fp);
            if (resolved !== MEDIA_ROOT && !resolved.startsWith(MEDIA_ROOT + path.sep)) return true;
            return !fs.existsSync(resolved);
          })()
        : false,
    source_metadata: sourceMeta,
  };
}

export function listFolders(): MediaFolder[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT f.*, COUNT(m.id) AS item_count
       FROM media_folders f
       LEFT JOIN media_items m ON m.folder_id = f.id
       GROUP BY f.id
       ORDER BY f.name COLLATE NOCASE ASC`
    )
    .all() as unknown as MediaFolder[];
}

export function createFolder(name: string, parentId: number | null = null, color = '#D4A853'): MediaFolder {
  const clean = (name || '').trim();
  if (!clean) throw new Error('Folder name is required');
  const db = getDb();
  const res = db
    .prepare('INSERT INTO media_folders (name, parent_id, color) VALUES (?, ?, ?)')
    .run(clean, parentId, color);
  return db.prepare('SELECT *, 0 AS item_count FROM media_folders WHERE id = ?').get(res.lastInsertRowid) as unknown as MediaFolder;
}

export function renameFolder(folderId: number, name: string): MediaFolder {
  const clean = (name || '').trim();
  if (!clean) throw new Error('Folder name is required');
  const db = getDb();
  db.prepare('UPDATE media_folders SET name = ? WHERE id = ?').run(clean, folderId);
  const row = db
    .prepare(
      `SELECT f.*, COUNT(m.id) AS item_count
       FROM media_folders f
       LEFT JOIN media_items m ON m.folder_id = f.id
       WHERE f.id = ?
       GROUP BY f.id`
    )
    .get(folderId) as unknown as MediaFolder | undefined;
  if (!row) throw new Error('Folder not found');
  return row;
}

export function deleteFolder(folderId: number): void {
  const db = getDb();
  db.prepare('UPDATE media_items SET folder_id = NULL WHERE folder_id = ?').run(folderId);
  db.prepare('DELETE FROM media_folders WHERE id = ?').run(folderId);
}

export async function ingestUploadedMediaFile(params: {
  tempFilePath?: string;
  buffer?: Buffer;
  originalFilename: string;
  mimeType?: string;
  sizeBytes: number;
  folderId?: number | null;
  category?: string;
  tags?: string[];
  description?: string;
  sourceUrl?: string;
  provider?: MediaProviderId;
  storageStatus?: MediaStorageStatus;
  creator?: string;
  contentHash?: string;
  ownerRole?: string;
  sourceMetadata?: MediaSourceMetadata;
  customTitle?: string;
}): Promise<MediaItem> {
  ensureMediaDirs();

  const validation = validateMediaUploadCandidate({
    filename: params.originalFilename,
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
  });
  if (!validation.ok) {
    if (params.tempFilePath && fs.existsSync(params.tempFilePath)) {
      try { fs.unlinkSync(params.tempFilePath); } catch { /* ignore */ }
    }
    throw new Error(validation.errorEn);
  }

  const assetKey = `${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
  const safeBase = params.originalFilename.replace(/[^a-zA-Z0-9\u0600-\u06FF._-]/g, '_');
  const storedName = `${assetKey}_${safeBase}`;
  const absFilePath = path.join(FILES_DIR, storedName);

  try {
    if (params.tempFilePath) {
      fs.copyFileSync(params.tempFilePath, absFilePath);
      fs.unlinkSync(params.tempFilePath);
    } else if (params.buffer) {
      fs.writeFileSync(absFilePath, params.buffer);
    } else {
      throw new Error('No uploaded file payload received.');
    }

    // SVG sanitization (preserve safe visual SVG while stripping active scripts)
    if (validation.ext === '.svg') {
      const svgRaw = fs.readFileSync(absFilePath, 'utf8');
      const safeSvg = sanitizeSvgContent(svgRaw);
      fs.writeFileSync(absFilePath, safeSvg, 'utf8');
    }

    let width = 0;
    let height = 0;
    let durationMs = 0;
    let slideCount = 0;
    let pptxDeckJson = '';
    let playablePath = '';
    let thumbnailPath = '';
    const sourceMeta: MediaSourceMetadata = { ...(params.sourceMetadata || {}) };
    const relFilePath = path.relative(process.cwd(), absFilePath);

    if (validation.mediaType === 'image') {
      const headBuf = fs.readFileSync(absFilePath);
      if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(validation.ext) && !hasValidRasterImageSignature(headBuf, validation.ext)) {
        throw new Error(`Invalid or corrupted ${validation.ext} image file header.`);
      }
      const dims = readImageDimensionsFromBuffer(headBuf, validation.ext);
      width = dims.width;
      height = dims.height;
    } else if (validation.mediaType === 'presentation') {
      const assetsDir = path.join(PPTX_ASSETS_DIR, assetKey);
      const deck = parsePptxOrPptFile({
        filePath: absFilePath,
        originalFilename: params.originalFilename,
        assetsOutDir: assetsDir,
        assetUrlPrefix: `/api/media/pptx-asset/${assetKey}`,
      });
      slideCount = deck.slideCount;
      width = deck.widthPt;
      height = deck.heightPt;
      pptxDeckJson = JSON.stringify(deck);
    } else if (validation.mediaType === 'pdf') {
      const pdfBuf = fs.readFileSync(absFilePath);
      const pdfMeta = inspectPdfBuffer(pdfBuf);
      if (!pdfMeta.valid) {
        throw new Error('Corrupted or invalid PDF file: missing valid %PDF header/structure.');
      }
      slideCount = pdfMeta.pageCount;
    } else if (validation.mediaType === 'document') {
      sourceMeta.docxPreviewText = extractDocxPreviewText(absFilePath);
    } else if (validation.mediaType === 'video' || validation.mediaType === 'audio') {
      const probed = await probeMediaWithFfprobe(absFilePath);
      durationMs = probed.durationMs;
      width = probed.width;
      height = probed.height;
      // Optional .mov remux/transcode so QuickTime MOV plays reliably in HTML5 <video> across Chrome/Edge/Windows
      if (validation.ext === '.mov') {
        const mp4Rel = await tryTranscodeMovToMp4(absFilePath, `${assetKey}.mp4`);
        if (mp4Rel) playablePath = mp4Rel;
      }
      if (validation.mediaType === 'video') {
        const posterPath = path.join(THUMBNAILS_DIR, `thumb_vid_${assetKey}.jpg`);
        const okPoster = await generateVideoPosterWithFfmpeg(absFilePath, posterPath);
        if (okPoster) thumbnailPath = path.relative(process.cwd(), posterPath);
      }
    }

    const contentHash = params.contentHash || (await computeFileSha256(absFilePath));
    const baseTitle = params.customTitle?.trim() || params.originalFilename.replace(/\.[^.]+$/, '').trim() || params.originalFilename;
    const category = (params.category || '').trim() || (
      validation.mediaType === 'presentation'
        ? 'Sermon & Slides'
        : validation.mediaType === 'pdf'
        ? 'Documents & PDF'
        : validation.mediaType === 'document'
        ? 'Documents'
        : validation.mediaType === 'image'
        ? 'Graphics'
        : validation.mediaType === 'video'
        ? 'Videos'
        : 'Audio'
    );
    const tags = Array.isArray(params.tags) ? params.tags.map((t) => t.trim()).filter(Boolean) : [];
    const folderId = params.folderId && Number.isFinite(params.folderId) ? params.folderId : null;

    const db = getDb();
    const res = db
      .prepare(
        `INSERT INTO media_items (
          title, original_filename, media_type, mime_type, file_ext, file_size,
          file_path, playable_path, thumbnail_path, folder_id, category, tags_json, description,
          duration_ms, width, height, slide_count, pptx_deck_json,
          source_url, provider, storage_status, processing_status, creator, content_hash, owner_role, source_metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?, ?, ?)`
      )
      .run(
        baseTitle,
        params.originalFilename,
        validation.mediaType,
        validation.mimeType,
        validation.ext,
        fs.statSync(absFilePath).size,
        relFilePath,
        playablePath,
        thumbnailPath,
        folderId,
        category,
        JSON.stringify(tags),
        (params.description || '').trim(),
        durationMs,
        width,
        height,
        slideCount,
        pptxDeckJson,
        params.sourceUrl || '',
        params.provider || 'local',
        params.storageStatus || 'local',
        params.creator || '',
        contentHash,
        params.ownerRole || 'operator',
        JSON.stringify(sourceMeta)
      );

    return getMediaById(Number(res.lastInsertRowid))!;
  } catch (err) {
    if (fs.existsSync(absFilePath)) {
      try { fs.unlinkSync(absFilePath); } catch { /* ignore */ }
    }
    throw err;
  }
}

export function listMediaItems(filters: MediaSearchFilters = {}): MediaItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT m.*, f.name AS folder_name
       FROM media_items m
       LEFT JOIN media_folders f ON f.id = m.folder_id
       ORDER BY m.created_at DESC, m.id DESC`
    )
    .all() as Array<Record<string, any>>;

  const mapped = rows.map((r) => mapMediaRow(r, true));
  return filterMediaItems(mapped, filters);
}

export function getMediaById(id: number): MediaItem | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT m.*, f.name AS folder_name
       FROM media_items m
       LEFT JOIN media_folders f ON f.id = m.folder_id
       WHERE m.id = ?`
    )
    .get(id) as Record<string, any> | undefined;
  return row ? mapMediaRow(row, true) : null;
}

export function resolveConfinedMediaPath(relOrAbsPath: string | null | undefined): string | null {
  if (!relOrAbsPath) return null;
  const resolved = path.resolve(process.cwd(), String(relOrAbsPath));
  if (resolved !== MEDIA_ROOT && !resolved.startsWith(MEDIA_ROOT + path.sep)) {
    return null;
  }
  return resolved;
}

export function getMediaFilePaths(id: number): {
  item: MediaItem;
  absOriginalPath: string;
  absPlayablePath: string;
  absThumbnailPath: string | null;
  absCoverPath: string | null;
  absSubtitlePath: string | null;
} | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM media_items WHERE id = ?').get(id) as Record<string, any> | undefined;
  if (!row) return null;

  const absOriginalPath = resolveConfinedMediaPath(row.file_path);
  if (!absOriginalPath) return null;
  const absPlayablePath = resolveConfinedMediaPath(row.playable_path) || absOriginalPath;
  const absThumbnailPath = resolveConfinedMediaPath(row.thumbnail_path);
  const absCoverPath = resolveConfinedMediaPath(row.cover_path);
  const absSubtitlePath = resolveConfinedMediaPath(row.subtitle_path);

  return {
    item: mapMediaRow(row, false),
    absOriginalPath,
    absPlayablePath,
    absThumbnailPath,
    absCoverPath,
    absSubtitlePath,
  };
}

export function getPptxAssetPath(assetKey: string, filename: string): string | null {
  let decodedKey: string;
  let decodedFile: string;
  try {
    decodedKey = decodeURIComponent(assetKey);
    decodedFile = decodeURIComponent(filename);
  } catch {
    return null;
  }
  const cleanKey = path.basename(decodedKey);
  const cleanFile = path.basename(decodedFile);
  if (!cleanKey || !cleanFile || cleanKey === '.' || cleanKey === '..' || cleanFile === '.' || cleanFile === '..') {
    return null;
  }
  const abs = path.resolve(PPTX_ASSETS_DIR, cleanKey, cleanFile);
  if (!abs.startsWith(PPTX_ASSETS_DIR + path.sep)) return null;
  return fs.existsSync(abs) ? abs : null;
}

export function updateMediaItem(
  id: number,
  updates: {
    title?: string;
    category?: string;
    tags?: string[];
    description?: string;
    artist?: string;
    folderId?: number | null;
    isFavorite?: boolean;
  }
): MediaItem {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM media_items WHERE id = ?').get(id) as Record<string, any> | undefined;
  if (!existing) throw new Error('Media item not found');

  const title = updates.title !== undefined ? updates.title.trim() || existing.title : existing.title;
  const category = updates.category !== undefined ? updates.category.trim() || existing.category : existing.category;
  const tagsJson = updates.tags !== undefined ? JSON.stringify(updates.tags.map((t) => t.trim()).filter(Boolean)) : existing.tags_json;
  const description = updates.description !== undefined ? updates.description : existing.description;
  const artist = updates.artist !== undefined ? updates.artist : existing.artist;
  const folderId = updates.folderId !== undefined ? updates.folderId : existing.folder_id;
  const isFav = updates.isFavorite !== undefined ? (updates.isFavorite ? 1 : 0) : existing.is_favorite;

  db.prepare(
    `UPDATE media_items
     SET title = ?, category = ?, tags_json = ?, description = ?, artist = ?, folder_id = ?, is_favorite = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(title, category, tagsJson, description, artist, folderId, isFav, id);

  return getMediaById(id)!;
}

export function toggleMediaFavorite(id: number): MediaItem {
  const db = getDb();
  const row = db.prepare('SELECT is_favorite FROM media_items WHERE id = ?').get(id) as { is_favorite: number } | undefined;
  if (!row) throw new Error('Media item not found');
  const next = row.is_favorite ? 0 : 1;
  db.prepare("UPDATE media_items SET is_favorite = ?, updated_at = datetime('now') WHERE id = ?").run(next, id);
  return getMediaById(id)!;
}

export function moveMediaItemsToFolder(ids: number[], folderId: number | null): void {
  if (ids.length === 0) return;
  const db = getDb();
  const stmt = db.prepare("UPDATE media_items SET folder_id = ?, updated_at = datetime('now') WHERE id = ?");
  for (const id of ids) {
    stmt.run(folderId, id);
  }
}

export function markMediaOpened(id: number): MediaItem | null {
  const db = getDb();
  db.prepare("UPDATE media_items SET use_count = use_count + 1, last_opened_at = datetime('now') WHERE id = ?").run(id);
  return getMediaById(id);
}

export function updateMediaPlaybackProgress(id: number, positionSec: number, durationMs?: number): void {
  const db = getDb();
  if (durationMs && durationMs > 0) {
    db.prepare('UPDATE media_items SET last_position_sec = ?, duration_ms = CASE WHEN duration_ms = 0 THEN ? ELSE duration_ms END WHERE id = ?').run(
      Math.max(0, positionSec),
      Math.round(durationMs),
      id
    );
  } else {
    db.prepare('UPDATE media_items SET last_position_sec = ? WHERE id = ?').run(Math.max(0, positionSec), id);
  }
}

const VALID_COMPATIBILITY_STATUSES = new Set<string>([
  'READY_TO_IMPORT',
  'READY_TO_EMBED',
  'AUTHENTICATION_REQUIRED',
  'RESTRICTED',
  'EMBEDDING_DISABLED',
  'UNSUPPORTED',
  'TEMPORARILY_UNAVAILABLE',
  'INVALID_URL',
]);

export function updateMediaPlaybackStatus(
  id: number,
  input: {
    compatibilityStatus?: string;
    error?: unknown;
    markPlayed?: boolean;
    clearError?: boolean;
  }
): MediaItem | null {
  const db = getDb();
  const row = db.prepare('SELECT id FROM media_items WHERE id = ?').get(id);
  if (!row) return null;

  const updates: string[] = ["updated_at = datetime('now')"];
  const params: Array<string | number | null> = [];

  if (input.compatibilityStatus && VALID_COMPATIBILITY_STATUSES.has(input.compatibilityStatus)) {
    updates.push('compatibility_status = ?');
    params.push(input.compatibilityStatus);
  }
  if (input.markPlayed) {
    updates.push("last_played_at = datetime('now')");
  }
  if (input.clearError) {
    updates.push("last_error_json = ''");
  } else if (input.error !== undefined && input.error !== null) {
    const serialized = JSON.stringify(input.error).slice(0, 2000);
    updates.push('last_error_json = ?');
    params.push(serialized);
  }

  params.push(id);
  db.prepare(`UPDATE media_items SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  return getMediaById(id);
}

export function updateMediaRecheckResult(
  id: number,
  input: {
    compatibilityStatus?: string;
    embedUrl?: string;
    externalThumbnailUrl?: string | null;
    providerContentId?: string | null;
    playbackStrategy?: string;
    title?: string;
    warnings?: string[];
  }
): MediaItem | null {
  const db = getDb();
  const row = db.prepare('SELECT id, source_metadata_json, title FROM media_items WHERE id = ?').get(id) as
    | { id: number; source_metadata_json: string; title: string }
    | undefined;
  if (!row) return null;

  let meta: MediaSourceMetadata = {};
  try {
    meta = JSON.parse(row.source_metadata_json || '{}') as MediaSourceMetadata;
  } catch {
    meta = {};
  }
  if (input.warnings) {
    meta.warnings = input.warnings;
  }

  const updates: string[] = ["updated_at = datetime('now')", 'source_metadata_json = ?'];
  const params: Array<string | number | null> = [JSON.stringify(meta)];

  if (input.compatibilityStatus && VALID_COMPATIBILITY_STATUSES.has(input.compatibilityStatus)) {
    updates.push('compatibility_status = ?');
    params.push(input.compatibilityStatus);
    if (input.compatibilityStatus === 'READY_TO_EMBED' || input.compatibilityStatus === 'READY_TO_IMPORT') {
      updates.push("last_error_json = ''");
    }
  }
  if (input.embedUrl) {
    updates.push('embed_url = ?');
    params.push(input.embedUrl);
  }
  if (input.externalThumbnailUrl && /^https?:\/\//i.test(input.externalThumbnailUrl)) {
    updates.push('external_thumbnail_url = ?');
    params.push(input.externalThumbnailUrl);
  }
  if (input.providerContentId) {
    updates.push('provider_content_id = ?');
    params.push(input.providerContentId);
  }
  if (input.playbackStrategy) {
    updates.push('playback_strategy = ?');
    params.push(input.playbackStrategy);
  }
  if (input.title && /^YouTube Video \(|^Vimeo Video \(/i.test(row.title)) {
    updates.push('title = ?');
    params.push(input.title);
  }

  params.push(id);
  db.prepare(`UPDATE media_items SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  return getMediaById(id);
}

export function saveMediaThumbnail(id: number, dataUrlOrBuffer: string | Buffer): MediaItem {
  ensureMediaDirs();
  const db = getDb();
  const row = db.prepare('SELECT id FROM media_items WHERE id = ?').get(id);
  if (!row) throw new Error('Media item not found');

  let buf: Buffer;
  let ext = '.jpg';
  if (typeof dataUrlOrBuffer === 'string') {
    const match = dataUrlOrBuffer.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
    if (!match) throw new Error('Invalid thumbnail data URL');
    ext = match[1].toLowerCase() === 'png' ? '.png' : match[1].toLowerCase() === 'webp' ? '.webp' : '.jpg';
    buf = Buffer.from(match[2], 'base64');
  } else {
    buf = dataUrlOrBuffer;
  }

  if (!hasValidRasterImageSignature(buf, ext)) {
    throw new Error(`Invalid ${ext} thumbnail binary header.`);
  }
  const outPath = path.join(THUMBNAILS_DIR, `thumb_${id}${ext}`);
  fs.writeFileSync(outPath, buf);
  db.prepare('UPDATE media_items SET thumbnail_path = ? WHERE id = ?').run(path.relative(process.cwd(), outPath), id);
  return getMediaById(id)!;
}

export function saveMediaCover(id: number, buffer: Buffer, originalFilename: string): MediaItem {
  ensureMediaDirs();
  const db = getDb();
  const row = db.prepare('SELECT id FROM media_items WHERE id = ?').get(id);
  if (!row) throw new Error('Media item not found');

  const ext = getExtensionLower(originalFilename) || '.jpg';
  if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    throw new Error('Cover artwork must be JPG, PNG, or WEBP.');
  }
  if (!hasValidRasterImageSignature(buffer, ext)) {
    throw new Error('Cover artwork file signature does not match extension.');
  }
  const outPath = path.join(COVERS_DIR, `cover_${id}_${Date.now()}${ext}`);
  fs.writeFileSync(outPath, buffer);
  db.prepare('UPDATE media_items SET cover_path = ? WHERE id = ?').run(path.relative(process.cwd(), outPath), id);
  return getMediaById(id)!;
}

export function saveMediaSubtitle(id: number, buffer: Buffer, originalFilename: string): MediaItem {
  ensureMediaDirs();
  const db = getDb();
  const row = db.prepare('SELECT id FROM media_items WHERE id = ?').get(id);
  if (!row) throw new Error('Media item not found');

  const ext = getExtensionLower(originalFilename);
  if (ext !== '.vtt' && ext !== '.srt') {
    throw new Error('Subtitles must be .vtt or .srt files.');
  }
  const rawText = buffer.toString('utf8');
  const vttText = ext === '.srt' ? convertSrtToVtt(rawText) : rawText;
  const outPath = path.join(SUBTITLES_DIR, `sub_${id}.vtt`);
  fs.writeFileSync(outPath, vttText, 'utf8');
  db.prepare('UPDATE media_items SET subtitle_path = ? WHERE id = ?').run(path.relative(process.cwd(), outPath), id);
  return getMediaById(id)!;
}

export function getMediaUsageReferences(mediaId: number): {
  mediaId: number;
  referenced: boolean;
  servicePlans: Array<{ id: number; name: string; status: string }>;
  playlists: Array<{ id: number; name: string }>;
  activeQueueCount: number;
} {
  const db = getDb();
  const playlists = db
    .prepare(
      `SELECT DISTINCT p.id, p.name
       FROM media_playlist_items pi
       JOIN media_playlists p ON p.id = pi.playlist_id
       WHERE pi.media_id = ?
       ORDER BY p.name ASC`
    )
    .all(mediaId) as Array<{ id: number; name: string }>;

  const servicePlans: Array<{ id: number; name: string; status: string }> = [];
  try {
    const plans = db
      .prepare('SELECT id, name, status, sections_json, items_json FROM service_plans')
      .all() as Array<{ id: number; name: string; status: string; sections_json: string; items_json: string }>;
    for (const p of plans) {
      let matched = false;
      try {
        const secs = JSON.parse(p.sections_json || '[]') as Array<{ cue?: { mediaId?: number } }>;
        if (secs.some((s) => Number(s?.cue?.mediaId) === mediaId)) matched = true;
      } catch {
        // ignore malformed json
      }
      if (!matched) {
        try {
          const items = JSON.parse(p.items_json || '[]') as Array<{ mediaId?: number }>;
          if (items.some((it) => Number(it?.mediaId) === mediaId)) matched = true;
        } catch {
          // ignore malformed json
        }
      }
      if (matched) {
        servicePlans.push({ id: Number(p.id), name: String(p.name), status: String(p.status || 'draft') });
      }
    }
  } catch {
    // ignore if service_plans table missing in legacy isolated tests
  }

  let activeQueueCount = 0;
  try {
    const cues = db.prepare('SELECT cue_json FROM service_playlist_cues').all() as Array<{ cue_json: string }>;
    for (const row of cues) {
      try {
        const parsed = JSON.parse(row.cue_json) as { mediaId?: number };
        if (Number(parsed.mediaId) === mediaId) activeQueueCount += 1;
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }

  return {
    mediaId,
    referenced: playlists.length > 0 || servicePlans.length > 0 || activeQueueCount > 0,
    servicePlans,
    playlists,
    activeQueueCount,
  };
}

export function deleteMediaItem(id: number): void {
  const db = getDb();
  const row = db.prepare('SELECT * FROM media_items WHERE id = ?').get(id) as Record<string, any> | undefined;
  if (!row) return;

  // Clean up media_playlist_items references safely so playlists don't keep dangling media_id
  try {
    db.prepare('DELETE FROM media_playlist_items WHERE media_id = ?').run(id);
  } catch {
    // ignore if fk/table handles cascade
  }

  // Only delete local files on disk; deleting an external embed entry never modifies external platforms.
  if (!row.storage_status || row.storage_status === 'local') {
    for (const p of [row.file_path, row.playable_path, row.thumbnail_path, row.cover_path, row.subtitle_path]) {
      const abs = resolveConfinedMediaPath(p);
      if (abs && fs.existsSync(abs)) {
        try { fs.unlinkSync(abs); } catch { /* ignore */ }
      }
    }
  }
  db.prepare('DELETE FROM media_items WHERE id = ?').run(id);
}

export function bulkDeleteMediaItems(ids: number[]): void {
  for (const id of ids) {
    deleteMediaItem(id);
  }
}

export function getMediaStorageStats(): MediaStorageStats {
  ensureMediaDirs();
  const db = getDb();
  const rows = db
    .prepare('SELECT media_type, COUNT(*) AS cnt, COALESCE(SUM(file_size), 0) AS bytes FROM media_items GROUP BY media_type')
    .all() as Array<{ media_type: MediaType; cnt: number; bytes: number }>;

  const byType: MediaStorageStats['byType'] = {
    presentation: { count: 0, bytes: 0 },
    pdf: { count: 0, bytes: 0 },
    document: { count: 0, bytes: 0 },
    image: { count: 0, bytes: 0 },
    video: { count: 0, bytes: 0 },
    audio: { count: 0, bytes: 0 },
  };

  let totalFiles = 0;
  let totalBytes = 0;
  for (const r of rows) {
    if (byType[r.media_type]) {
      byType[r.media_type] = { count: Number(r.cnt), bytes: Number(r.bytes) };
      totalFiles += Number(r.cnt);
      totalBytes += Number(r.bytes);
    }
  }

  const providerRows = db
    .prepare('SELECT COALESCE(provider, \'local\') AS prov, COUNT(*) AS c FROM media_items GROUP BY prov')
    .all() as Array<{ prov: string; c: number }>;
  const byProvider: Record<string, number> = {};
  for (const pr of providerRows) byProvider[pr.prov] = Number(pr.c);

  const storageRows = db
    .prepare('SELECT COALESCE(storage_status, \'local\') AS ss, COUNT(*) AS c FROM media_items GROUP BY ss')
    .all() as Array<{ ss: string; c: number }>;
  let localCount = 0;
  let externalEmbedCount = 0;
  for (const sr of storageRows) {
    if (sr.ss === 'external_embed') externalEmbedCount += Number(sr.c);
    else if (sr.ss === 'local') localCount += Number(sr.c);
  }

  const foldersCount = (db.prepare('SELECT COUNT(*) AS c FROM media_folders').get() as { c: number }).c;
  const favoritesCount = (db.prepare('SELECT COUNT(*) AS c FROM media_items WHERE is_favorite = 1').get() as { c: number }).c;
  const playlistsCount = (db.prepare('SELECT COUNT(*) AS c FROM media_playlists').get() as { c: number }).c;

  let diskFreeBytes: number | null = null;
  let diskTotalBytes: number | null = null;
  try {
    const stat = fs.statfsSync(MEDIA_ROOT);
    diskFreeBytes = Number(stat.bavail) * Number(stat.bsize);
    diskTotalBytes = Number(stat.blocks) * Number(stat.bsize);
  } catch {
    // ignore on platforms without statfsSync
  }

  return {
    totalFiles,
    totalBytes,
    localCount,
    externalEmbedCount,
    byProvider,
    byType,
    foldersCount,
    favoritesCount,
    playlistsCount,
    diskFreeBytes,
    diskTotalBytes,
  };
}

// --- Playlists ---

export function listPlaylists(): MediaPlaylist[] {
  const db = getDb();
  const playlists = db.prepare('SELECT * FROM media_playlists ORDER BY created_at DESC, id DESC').all() as Array<Record<string, any>>;
  const itemStmt = db.prepare(
    `SELECT pi.id, pi.playlist_id, pi.media_id, pi.hymn_audio_track_id, pi.sort_order,
            m.title AS m_title, m.media_type AS m_type, m.duration_ms AS m_dur, m.thumbnail_path AS m_thumb, m.artist AS m_artist,
            ht.title AS ht_title, ht.duration_ms AS ht_dur, h.title AS hymn_title, h.author AS hymn_author
     FROM media_playlist_items pi
     LEFT JOIN media_items m ON m.id = pi.media_id
     LEFT JOIN hymn_audio_tracks ht ON ht.id = pi.hymn_audio_track_id
     LEFT JOIN hymns h ON h.id = ht.hymn_id
     WHERE pi.playlist_id = ?
     ORDER BY pi.sort_order ASC, pi.id ASC`
  );

  return playlists.map((pl) => {
    const rawItems = itemStmt.all(pl.id) as Array<Record<string, any>>;
    const items: MediaPlaylistItem[] = rawItems
      .filter((ri) => ri.media_id || ri.hymn_audio_track_id)
      .map((ri) => {
        if (ri.media_id) {
          const mid = Number(ri.media_id);
          return {
            id: Number(ri.id),
            playlist_id: Number(ri.playlist_id),
            media_id: mid,
            hymn_audio_track_id: null,
            sort_order: Number(ri.sort_order),
            title: String(ri.m_title || 'Media'),
            media_type: (ri.m_type || 'audio') as MediaType,
            duration_ms: Number(ri.m_dur || 0),
            stream_url: `/api/media/${mid}/stream?playable=1`,
            thumbnail_url: ri.m_thumb ? `/api/media/${mid}/thumbnail` : null,
            artist: ri.m_artist ? String(ri.m_artist) : undefined,
          };
        }
        const tid = Number(ri.hymn_audio_track_id);
        return {
          id: Number(ri.id),
          playlist_id: Number(ri.playlist_id),
          media_id: null,
          hymn_audio_track_id: tid,
          sort_order: Number(ri.sort_order),
          title: `${ri.hymn_title || ''} — ${ri.ht_title || 'Hymn Audio'}`.trim(),
          media_type: 'audio' as const,
          duration_ms: Number(ri.ht_dur || 0),
          stream_url: `/api/audio/${tid}`,
          thumbnail_url: null,
          artist: ri.hymn_author ? String(ri.hymn_author) : 'Hymns Library',
        };
      });

    return {
      id: Number(pl.id),
      name: String(pl.name),
      media_type: (pl.media_type || 'mixed') as 'video' | 'audio' | 'mixed',
      description: String(pl.description || ''),
      created_at: String(pl.created_at),
      items,
    };
  });
}

export function createPlaylist(name: string, mediaType: 'video' | 'audio' | 'mixed' = 'mixed', description = ''): MediaPlaylist {
  const clean = (name || '').trim();
  if (!clean) throw new Error('Playlist name is required');
  const db = getDb();
  const res = db
    .prepare('INSERT INTO media_playlists (name, media_type, description) VALUES (?, ?, ?)')
    .run(clean, mediaType, description.trim());
  const all = listPlaylists();
  return all.find((p) => p.id === Number(res.lastInsertRowid))!;
}

export function deletePlaylist(id: number): void {
  getDb().prepare('DELETE FROM media_playlists WHERE id = ?').run(id);
}

export function addItemToPlaylist(
  playlistId: number,
  params: { mediaId?: number | null; hymnAudioTrackId?: number | null }
): MediaPlaylist {
  const db = getDb();
  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM media_playlist_items WHERE playlist_id = ?')
    .get(playlistId) as { m: number };
  const nextOrder = Number(maxOrderRow?.m || 0) + 1;
  db.prepare(
    'INSERT INTO media_playlist_items (playlist_id, media_id, hymn_audio_track_id, sort_order) VALUES (?, ?, ?, ?)'
  ).run(playlistId, params.mediaId ?? null, params.hymnAudioTrackId ?? null, nextOrder);
  const pl = listPlaylists().find((p) => p.id === playlistId);
  if (!pl) throw new Error('Playlist not found');
  return pl;
}

export function removePlaylistItem(playlistId: number, itemId: number): MediaPlaylist {
  getDb().prepare('DELETE FROM media_playlist_items WHERE id = ? AND playlist_id = ?').run(itemId, playlistId);
  const pl = listPlaylists().find((p) => p.id === playlistId);
  if (!pl) throw new Error('Playlist not found');
  return pl;
}

// --- Hymns Library Audio Integration (zero duplication) ---

export function listHymnLibraryAudioForMediaCenter(): Array<
  HymnAudioTrack & { hymn_title: string; hymn_title_en: string; hymn_category: string; hymn_author: string }
> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ht.*, h.title AS hymn_title, h.title_en AS hymn_title_en, h.category AS hymn_category, h.author AS hymn_author
       FROM hymn_audio_tracks ht
       JOIN hymns h ON h.id = ht.hymn_id
       ORDER BY h.is_favorite DESC, ht.id ASC`
    )
    .all() as Array<Record<string, any>>;

  return rows.map((r) => ({
    id: Number(r.id),
    hymn_id: Number(r.hymn_id),
    title: String(r.title),
    mime_type: String(r.mime_type),
    source_type: r.source_type as HymnAudioTrack['source_type'],
    license: String(r.license || ''),
    duration_ms: Number(r.duration_ms || 0),
    sample_rate: Number(r.sample_rate || 16000),
    language: String(r.language || 'ar'),
    stream_url: `/api/audio/${r.id}`,
    created_at: String(r.created_at),
    hymn_title: String(r.hymn_title || ''),
    hymn_title_en: String(r.hymn_title_en || ''),
    hymn_category: String(r.hymn_category || 'Worship'),
    hymn_author: String(r.hymn_author || ''),
  }));
}

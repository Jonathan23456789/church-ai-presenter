import type { MediaItem, MediaSearchFilters, MediaType, MediaViewerKind } from './types';

export const ALLOWED_MEDIA_EXTENSIONS: Record<MediaType, string[]> = {
  presentation: ['.pptx', '.ppt'],
  pdf: ['.pdf'],
  document: ['.docx'],
  image: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg'],
  video: ['.mp4', '.webm', '.mov', '.m4v', '.ogv'],
  audio: ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.opus'],
};

export const ALL_ALLOWED_EXTENSIONS = new Set<string>(
  Object.values(ALLOWED_MEDIA_EXTENSIONS).flat()
);

export const MAX_MEDIA_FILE_BYTES = 500 * 1024 * 1024; // 500 MB per media file

export function getExtensionLower(filename: string): string {
  const clean = (filename || '').trim().split('?')[0];
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot).toLowerCase() : '';
}

export function classifyMediaType(filename: string, mimeType = ''): MediaType | null {
  const ext = getExtensionLower(filename);
  for (const [type, exts] of Object.entries(ALLOWED_MEDIA_EXTENSIONS) as Array<[MediaType, string[]]>) {
    if (exts.includes(ext)) return type;
  }
  const lowerMime = (mimeType || '').toLowerCase();
  if (lowerMime.includes('pdf')) return 'pdf';
  if (lowerMime.includes('wordprocessingml.document')) return 'document';
  if (lowerMime.includes('presentation') || lowerMime.includes('powerpoint')) return 'presentation';
  if (lowerMime.startsWith('image/')) {
    if (lowerMime.includes('svg') || lowerMime.includes('png') || lowerMime.includes('jpeg') || lowerMime.includes('webp') || lowerMime.includes('gif')) {
      return 'image';
    }
  }
  if (lowerMime.startsWith('video/')) return 'video';
  if (lowerMime.startsWith('audio/')) return 'audio';
  return null;
}

export function inferCanonicalMimeType(ext: string, providedMime = ''): string {
  const e = ext.toLowerCase();
  const map: Record<string, string> = {
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.ppt': 'application/vnd.ms-powerpoint',
    '.pdf': 'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.ogv': 'video/ogg',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
    '.opus': 'audio/opus',
  };
  return map[e] || providedMime || 'application/octet-stream';
}

export function validateMediaUploadCandidate(input: {
  filename: string;
  mimeType?: string;
  sizeBytes: number;
}): { ok: true; mediaType: MediaType; ext: string; mimeType: string } | { ok: false; errorAr: string; errorEn: string } {
  if (!input.filename || !input.filename.trim()) {
    return {
      ok: false,
      errorAr: 'اسم الملف غير صالح.',
      errorEn: 'Invalid filename.',
    };
  }
  if (input.sizeBytes <= 0) {
    return {
      ok: false,
      errorAr: `الملف "${input.filename}" فارغ أو تالف.`,
      errorEn: `File "${input.filename}" is empty or corrupted.`,
    };
  }
  if (input.sizeBytes > MAX_MEDIA_FILE_BYTES) {
    return {
      ok: false,
      errorAr: `الملف "${input.filename}" يتجاوز الحد الأقصى المسموح (500 ميجابايت).`,
      errorEn: `File "${input.filename}" exceeds the 500 MB upload limit.`,
    };
  }
  const ext = getExtensionLower(input.filename);
  const mediaType = classifyMediaType(input.filename, input.mimeType);
  if (!mediaType || (ext && !ALL_ALLOWED_EXTENSIONS.has(ext))) {
    return {
      ok: false,
      errorAr: `صيغة الملف "${input.filename}" غير مدعومة. الصيغ المدعومة: PDF، DOCX، PPTX/PPT، JPG/PNG/WEBP/GIF/SVG، MP4/WEBM/MOV، MP3/WAV/M4A/AAC/OGG/FLAC.`,
      errorEn: `Unsupported file format for "${input.filename}". Supported: PDF, DOCX, PPTX/PPT, JPG/PNG/WEBP/GIF/SVG, MP4/WEBM/MOV, MP3/WAV/M4A/AAC/OGG/FLAC.`,
    };
  }
  return {
    ok: true,
    mediaType,
    ext:
      ext ||
      (mediaType === 'pdf'
        ? '.pdf'
        : mediaType === 'document'
        ? '.docx'
        : mediaType === 'image'
        ? '.png'
        : mediaType === 'video'
        ? '.mp4'
        : mediaType === 'audio'
        ? '.mp3'
        : '.pptx'),
    mimeType: inferCanonicalMimeType(ext, input.mimeType),
  };
}

/**
 * Strip active scripts, doctype/entity declarations, foreignObject, and inline event handlers from uploaded SVGs
 * so SVG graphics display safely without XSS risks.
 */
export function sanitizeSvgContent(svgRaw: string): string {
  if (!svgRaw || !/<svg[\s>]/i.test(svgRaw)) {
    throw new Error('Invalid SVG document: missing <svg> root element.');
  }
  return svgRaw
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!ENTITY[\s\S]*?>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<foreignObject\b[^>]*\/?>/gi, '')
    .replace(/<(iframe|object|embed|applet|meta|base)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(iframe|object|embed|applet|meta|base)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /\b(href|xlink:href|src|to|from|values)\s*=\s*(['"])\s*(?:[\u0000-\u0020]*)(?:javascript:|vbscript:|data:text\/html)[^'"]*\2/gi,
      '$1="#"'
    )
    .replace(
      /\b(href|xlink:href|src)\s*=\s*(?:javascript:|vbscript:|data:text\/html)[^\s>]*/gi,
      '$1="#"'
    )
    .replace(/expression\s*\(/gi, 'invalid(');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatDurationClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const sec = Math.floor(totalSeconds);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Convert SubRip (.srt) subtitles into WebVTT (.vtt) format for HTML5 <track>.
 */
export function convertSrtToVtt(srtText: string): string {
  const normalized = (srtText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (/^WEBVTT/i.test(normalized)) {
    return normalized;
  }
  const converted = normalized
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
    .replace(/^\d+\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return `WEBVTT\n\n${converted}\n`;
}

export interface ParsedSubtitleCue {
  id: number;
  startSec: number;
  endSec: number;
  text: string;
}

/**
 * Sanitize subtitle cue text to neutralize HTML/script payloads while preserving
 * Arabic/English UTF-8 text and safe multiline breaks.
 */
export function sanitizeSubtitleText(raw: string): string {
  const normalized = String(raw || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');

  const stripped = normalized
    .replace(/<(script|style|iframe|object|embed|applet)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|applet)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');

  return stripped
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
}

/**
 * Format seconds as HH:MM:SS,mmm (SRT) or HH:MM:SS.mmm (VTT) using totalMs rounding
 * so fractional milliseconds carry cleanly into seconds/minutes/hours.
 */
export function formatSubtitleTimestamp(sec: number, separator: ',' | '.' = ','): string {
  const safeSec = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalMs = Math.round(safeSec * 1000);
  const h = Math.floor(totalMs / 3_600_000);
  const m = Math.floor((totalMs % 3_600_000) / 60_000);
  const s = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${separator}${String(ms).padStart(3, '0')}`;
}

export function parseSubtitleTimestamp(raw: string): number | null {
  const clean = String(raw || '').trim();
  const match = clean.match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/);
  if (!match) return null;
  const h = match[1] !== undefined ? Number(match[1]) : 0;
  const m = Number(match[2]);
  const s = Number(match[3]);
  const msRaw = match[4] ? match[4].padEnd(3, '0') : '0';
  const ms = Number(msRaw);
  if (
    !Number.isFinite(h) ||
    !Number.isFinite(m) ||
    !Number.isFinite(s) ||
    !Number.isFinite(ms) ||
    h < 0 ||
    m < 0 ||
    m >= 60 ||
    s < 0 ||
    s >= 60
  ) {
    return null;
  }
  return Number((h * 3600 + m * 60 + s + ms / 1000).toFixed(3));
}

export function parseSubtitleCues(rawText: string): ParsedSubtitleCue[] {
  const normalized = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const cues: ParsedSubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;
    const head = lines[0].trim();
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/i.test(head) && !lines.some((l) => l.includes('-->'))) {
      continue;
    }
    const tsIdx = lines.findIndex((l) => l.includes('-->'));
    if (tsIdx === -1) continue;
    const arrowParts = lines[tsIdx].split('-->');
    if (arrowParts.length < 2) continue;
    const startRaw = arrowParts[0].trim().split(/\s+/)[0];
    const endRaw = arrowParts[1].trim().split(/\s+/)[0];
    const startSec = parseSubtitleTimestamp(startRaw);
    const endSec = parseSubtitleTimestamp(endRaw);
    if (startSec === null || endSec === null || endSec <= startSec) continue;
    const text = sanitizeSubtitleText(lines.slice(tsIdx + 1).join('\n'));
    if (!text) continue;
    cues.push({
      id: cues.length + 1,
      startSec,
      endSec,
      text,
    });
  }
  return cues;
}

export function buildSrtFromCues(cues: ParsedSubtitleCue[]): string {
  const valid = cues
    .map((c) => ({
      startSec: Number.isFinite(c.startSec) ? Math.max(0, c.startSec) : -1,
      endSec: Number.isFinite(c.endSec) ? Math.max(0, c.endSec) : -1,
      text: sanitizeSubtitleText(c.text),
    }))
    .filter((c) => c.startSec >= 0 && c.endSec > c.startSec && c.text.length > 0);
  if (valid.length === 0) return '';
  return valid
    .map(
      (c, idx) =>
        `${idx + 1}\n${formatSubtitleTimestamp(c.startSec, ',')} --> ${formatSubtitleTimestamp(c.endSec, ',')}\n${c.text}\n`
    )
    .join('\n');
}

export function buildVttFromCues(cues: ParsedSubtitleCue[]): string {
  const valid = cues
    .map((c) => ({
      startSec: Number.isFinite(c.startSec) ? Math.max(0, c.startSec) : -1,
      endSec: Number.isFinite(c.endSec) ? Math.max(0, c.endSec) : -1,
      text: sanitizeSubtitleText(c.text),
    }))
    .filter((c) => c.startSec >= 0 && c.endSec > c.startSec && c.text.length > 0);
  if (valid.length === 0) return '';
  const body = valid
    .map(
      (c, idx) =>
        `${idx + 1}\n${formatSubtitleTimestamp(c.startSec, '.')} --> ${formatSubtitleTimestamp(c.endSec, '.')}\n${c.text}\n`
    )
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

export function validateAndNormalizeVtt(rawText: string): {
  valid: boolean;
  cues: ParsedSubtitleCue[];
  vtt: string;
  error?: string;
} {
  const trimmed = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { valid: false, cues: [], vtt: '', error: 'Empty subtitle file' };
  }
  const cues = parseSubtitleCues(trimmed);
  if (cues.length === 0) {
    return { valid: false, cues: [], vtt: '', error: 'No valid subtitle cues found' };
  }
  const vtt = buildVttFromCues(cues);
  return { valid: true, cues, vtt };
}

export function buildSubtitleFilename(
  title: string | null | undefined,
  mediaId: number,
  ext: 'srt' | 'vtt'
): string {
  const safeId = Number.isFinite(mediaId) && mediaId > 0 ? Math.floor(mediaId) : 0;
  const fallback = `churchly-media-${safeId}.${ext}`;
  const raw = String(title || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\.[^.]{1,6}$/i, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  if (!raw) return fallback;
  return `${raw}-${safeId}.${ext}`;
}


export function filterMediaItems(items: MediaItem[], filters: MediaSearchFilters, nowMs = Date.now()): MediaItem[] {
  const q = (filters.q || '').trim().toLowerCase();
  let out = items.filter((item) => {
    if (filters.mediaType && filters.mediaType !== 'all' && item.media_type !== filters.mediaType) {
      return false;
    }
    if (filters.folderId === 'unfiled') {
      if (item.folder_id !== null) return false;
    } else if (typeof filters.folderId === 'number') {
      if (item.folder_id !== filters.folderId) return false;
    }
    if (filters.provider && filters.provider !== 'all' && (item.provider || 'local') !== filters.provider) {
      return false;
    }
    if (filters.storageStatus && filters.storageStatus !== 'all' && (item.storage_status || 'local') !== filters.storageStatus) {
      return false;
    }
    if (filters.category && filters.category !== 'all' && item.category !== filters.category) {
      return false;
    }
    if (filters.favoriteOnly && !item.is_favorite) {
      return false;
    }
    if (filters.recentOnly && !item.last_opened_at) {
      return false;
    }
    if (filters.sizeRange && filters.sizeRange !== 'all') {
      const mb = item.file_size / (1024 * 1024);
      if (filters.sizeRange === 'small' && mb >= 1) return false;
      if (filters.sizeRange === 'medium' && (mb < 1 || mb > 25)) return false;
      if (filters.sizeRange === 'large' && mb <= 25) return false;
    }
    if (filters.dateRange && filters.dateRange !== 'all') {
      const created = Date.parse(item.created_at.replace(' ', 'T') + (item.created_at.includes('Z') ? '' : 'Z'));
      if (!Number.isNaN(created)) {
        const diffDays = (nowMs - created) / (1000 * 60 * 60 * 24);
        if (filters.dateRange === 'today' && diffDays > 1.2) return false;
        if (filters.dateRange === '7d' && diffDays > 7) return false;
        if (filters.dateRange === '30d' && diffDays > 30) return false;
      }
    }
    if (q) {
      const slideText = (item.pptx_deck?.slides || []).map((s) => `${s.title} ${s.plainText} ${s.notesText}`).join(' ');
      const haystack = [
        item.title,
        item.original_filename,
        item.media_type,
        item.file_ext,
        item.category,
        item.description,
        item.artist || '',
        item.creator || '',
        item.provider || 'local',
        item.source_url || '',
        item.folder_name || '',
        ...item.tags,
        slideText,
      ]
        .join(' ')
        .toLowerCase();
      const tokens = q.split(/\s+/).filter(Boolean);
      for (const tok of tokens) {
        if (!haystack.includes(tok)) return false;
      }
    }
    return true;
  });

  const sort = filters.sort || 'newest';
  out = [...out].sort((a, b) => {
    if (sort === 'oldest') return a.created_at.localeCompare(b.created_at);
    if (sort === 'name') return a.title.localeCompare(b.title);
    if (sort === 'size') return b.file_size - a.file_size;
    if (sort === 'recent_opened') {
      const aTime = a.last_opened_at || '';
      const bTime = b.last_opened_at || '';
      return bTime.localeCompare(aTime) || b.created_at.localeCompare(a.created_at);
    }
    return b.created_at.localeCompare(a.created_at);
  });

  return out;
}

/**
 * Decodes Multer/Busboy HTTP header filenames that were parsed as Latin-1
 * back into clean UTF-8 (preserving Arabic, Coptic, and accented characters).
 */
export function decodeUploadedFilename(raw: string): string {
  const input = (raw || '').trim();
  if (!input) return 'untitled';
  let hasHighByte = false;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code > 0xff) {
      return input; // Already Unicode
    }
    if (code >= 0x80) {
      hasHighByte = true;
    }
  }
  if (!hasHighByte) return input;
  try {
    const bytes = new Uint8Array(input.length);
    for (let i = 0; i < input.length; i++) {
      bytes[i] = input.charCodeAt(i);
    }
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return decoded || input;
  } catch {
    return input;
  }
}

/**
 * Selects the canonical Universal Viewer for any Churchly MediaItem.
 */
export function selectViewerForMediaItem(item: Pick<MediaItem, 'media_type' | 'storage_status' | 'embed_url'>): MediaViewerKind {
  if (item.storage_status === 'external_embed' && item.embed_url) {
    if (item.media_type === 'presentation') return 'embed_presentation';
    return 'embed_video';
  }
  if (item.storage_status === 'external_link') {
    return 'fallback';
  }
  switch (item.media_type) {
    case 'video':
      return 'video';
    case 'image':
      return 'image';
    case 'presentation':
      return 'pptx';
    case 'pdf':
      return 'pdf';
    case 'document':
      return 'document';
    case 'audio':
      return 'audio';
    default:
      return 'fallback';
  }
}

/**
 * Allow only http:// or https:// URLs in browser href/src bindings to prevent javascript:/data: XSS.
 */
export function sanitizeExternalHttpUrlForBrowser(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Split multi-line pasted URL input into deduplicated trimmed URL candidates (max 10).
 */
export function extractUrlsFromText(input: string, maxUrls = 10): string[] {
  const lines = (input || '')
    .split(/[\r\n,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of lines) {
    if (!/^https?:\/\//i.test(line)) {
      if (out.length === 0 && lines.length === 1) out.push(line);
      continue;
    }
    if (!seen.has(line)) {
      seen.add(line);
      out.push(line);
      if (out.length >= maxUrls) break;
    }
  }
  return out;
}

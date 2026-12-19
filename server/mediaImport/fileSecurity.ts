import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import AdmZip from 'adm-zip';
import type { MediaType } from '../../src/shared/types';
import { SafeImportError } from './safeNetwork';

const execFileAsync = promisify(execFile);

const MAX_DOCX_ENTRIES = 400;
const MAX_DOCX_XML_BYTES = 8 * 1024 * 1024; // 8 MB uncompressed document.xml cap

export interface BinarySignatureResult {
  valid: boolean;
  detectedType: MediaType | null;
  detectedExt: string;
  detectedMime: string;
  rejectedExecutable?: boolean;
  isHtmlPage?: boolean;
  reason?: string;
}

/**
 * Inspect first bytes (magic numbers) to identify real file content regardless of extension or HTTP header.
 * Explicitly rejects executables (PE/ELF/Mach-O/scripts) and HTML login walls disguised as media files.
 */
export function inspectBinaryFileHeader(absFilePath: string): BinarySignatureResult {
  const fd = fs.openSync(absFilePath, 'r');
  let head: Buffer;
  try {
    const stat = fs.fstatSync(fd);
    if (stat.size === 0) {
      return { valid: false, detectedType: null, detectedExt: '', detectedMime: '', reason: 'File is empty.' };
    }
    const readLen = Math.min(stat.size, 8192);
    head = Buffer.alloc(readLen);
    fs.readSync(fd, head, 0, readLen, 0);
  } finally {
    fs.closeSync(fd);
  }

  // Reject executables / scripts
  if (head.length >= 2 && head[0] === 0x4d && head[1] === 0x5a) {
    return { valid: false, detectedType: null, detectedExt: '', detectedMime: '', rejectedExecutable: true, reason: 'Windows executable (MZ/PE) rejected.' };
  }
  if (head.length >= 4 && head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46) {
    return { valid: false, detectedType: null, detectedExt: '', detectedMime: '', rejectedExecutable: true, reason: 'Linux ELF executable rejected.' };
  }
  if (
    head.length >= 4 &&
    ((head[0] === 0xfe && head[1] === 0xed && head[2] === 0xfa && (head[3] === 0xce || head[3] === 0xcf)) ||
      (head[0] === 0xcf && head[1] === 0xfa && head[2] === 0xed && head[3] === 0xfe) ||
      (head[0] === 0xca && head[1] === 0xfe && head[2] === 0xba && head[3] === 0xbe))
  ) {
    return { valid: false, detectedType: null, detectedExt: '', detectedMime: '', rejectedExecutable: true, reason: 'macOS Mach-O executable rejected.' };
  }
  if (head.length >= 2 && head[0] === 0x23 && head[1] === 0x21) {
    return { valid: false, detectedType: null, detectedExt: '', detectedMime: '', rejectedExecutable: true, reason: 'Shell script (#!) rejected.' };
  }

  const headTextTrim = head.subarray(0, 1024).toString('utf8').replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (
    headTextTrim.startsWith('<!doctype html') ||
    headTextTrim.startsWith('<html') ||
    headTextTrim.startsWith('<head') ||
    headTextTrim.startsWith('<script')
  ) {
    return {
      valid: false,
      detectedType: null,
      detectedExt: '',
      detectedMime: 'text/html',
      isHtmlPage: true,
      reason: 'The URL returned a web page (possibly requiring login or confirmation) instead of a downloadable media file.',
    };
  }

  // PNG
  if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
    return { valid: true, detectedType: 'image', detectedExt: '.png', detectedMime: 'image/png' };
  }
  // JPEG
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return { valid: true, detectedType: 'image', detectedExt: '.jpg', detectedMime: 'image/jpeg' };
  }
  // GIF
  if (head.length >= 6) {
    const g = head.subarray(0, 6).toString('ascii');
    if (g === 'GIF87a' || g === 'GIF89a') {
      return { valid: true, detectedType: 'image', detectedExt: '.gif', detectedMime: 'image/gif' };
    }
  }
  // RIFF (WEBP or WAV)
  if (head.length >= 12 && head.subarray(0, 4).toString('ascii') === 'RIFF') {
    const form = head.subarray(8, 12).toString('ascii');
    if (form === 'WEBP') return { valid: true, detectedType: 'image', detectedExt: '.webp', detectedMime: 'image/webp' };
    if (form === 'WAVE') return { valid: true, detectedType: 'audio', detectedExt: '.wav', detectedMime: 'audio/wav' };
  }
  // PDF
  if (head.subarray(0, 1024).toString('latin1').includes('%PDF-')) {
    return { valid: true, detectedType: 'pdf', detectedExt: '.pdf', detectedMime: 'application/pdf' };
  }
  // SVG (XML/SVG root; sanitized separately before storage)
  if (headTextTrim.startsWith('<svg') || (headTextTrim.startsWith('<?xml') && /<svg[\s>]/i.test(head.toString('utf8')))) {
    return { valid: true, detectedType: 'image', detectedExt: '.svg', detectedMime: 'image/svg+xml' };
  }
  // ZIP-based Office Open XML (PPTX or DOCX)
  if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05)) {
    try {
      const zip = new AdmZip(absFilePath);
      const entries = zip.getEntries();
      if (entries.length > MAX_DOCX_ENTRIES * 2) {
        return { valid: false, detectedType: null, detectedExt: '', detectedMime: '', reason: 'Archive exceeds entry count safety cap.' };
      }
      const names = new Set(entries.map((e) => e.entryName.replace(/\\/g, '/').toLowerCase()));
      if (names.has('ppt/presentation.xml')) {
        return {
          valid: true,
          detectedType: 'presentation',
          detectedExt: '.pptx',
          detectedMime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        };
      }
      if (names.has('word/document.xml')) {
        return {
          valid: true,
          detectedType: 'document',
          detectedExt: '.docx',
          detectedMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        };
      }
      return { valid: false, detectedType: null, detectedExt: '', detectedMime: '', reason: 'ZIP archive is not a supported PPTX or DOCX document.' };
    } catch {
      return { valid: false, detectedType: null, detectedExt: '', detectedMime: '', reason: 'Corrupted ZIP/Office container.' };
    }
  }
  // Legacy OLE2 Compound Binary Format (PPT)
  if (
    head.length >= 8 &&
    head[0] === 0xd0 &&
    head[1] === 0xcf &&
    head[2] === 0x11 &&
    head[3] === 0xe0 &&
    head[4] === 0xa1 &&
    head[5] === 0xb1 &&
    head[6] === 0x1a &&
    head[7] === 0xe1
  ) {
    return { valid: true, detectedType: 'presentation', detectedExt: '.ppt', detectedMime: 'application/vnd.ms-powerpoint' };
  }
  // WebM / Matroska EBML
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return { valid: true, detectedType: 'video', detectedExt: '.webm', detectedMime: 'video/webm' };
  }
  // MP4 / M4V / MOV / M4A (`ftyp`)
  if (head.length >= 12 && head.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = head.subarray(8, 12).toString('ascii').toLowerCase();
    if (brand.startsWith('m4a') || brand.startsWith('m4b')) {
      return { valid: true, detectedType: 'audio', detectedExt: '.m4a', detectedMime: 'audio/mp4' };
    }
    if (brand === 'qt  ') {
      return { valid: true, detectedType: 'video', detectedExt: '.mov', detectedMime: 'video/quicktime' };
    }
    return { valid: true, detectedType: 'video', detectedExt: '.mp4', detectedMime: 'video/mp4' };
  }
  // OGG (audio or ogv video)
  if (head.length >= 4 && head.subarray(0, 4).toString('ascii') === 'OggS') {
    const isTheora = head.includes(Buffer.from('theora'));
    return isTheora
      ? { valid: true, detectedType: 'video', detectedExt: '.ogv', detectedMime: 'video/ogg' }
      : { valid: true, detectedType: 'audio', detectedExt: '.ogg', detectedMime: 'audio/ogg' };
  }
  // FLAC
  if (head.length >= 4 && head.subarray(0, 4).toString('ascii') === 'fLaC') {
    return { valid: true, detectedType: 'audio', detectedExt: '.flac', detectedMime: 'audio/flac' };
  }
  // MP3 (ID3 tag or MPEG sync frame)
  if (
    (head.length >= 3 && head.subarray(0, 3).toString('ascii') === 'ID3') ||
    (head.length >= 2 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0)
  ) {
    return { valid: true, detectedType: 'audio', detectedExt: '.mp3', detectedMime: 'audio/mpeg' };
  }

  return {
    valid: false,
    detectedType: null,
    detectedExt: '',
    detectedMime: '',
    reason: 'Unrecognized or unsupported file binary signature.',
  };
}

export async function computeFileSha256(absFilePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(absFilePath);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('hex')));
    rs.on('error', reject);
  });
}

export function extractDocxPreviewText(absFilePath: string, maxChars = 6000): string {
  try {
    const zip = new AdmZip(absFilePath);
    const entries = zip.getEntries();
    if (entries.length > MAX_DOCX_ENTRIES) {
      throw new SafeImportError({
        code: 'SECURITY_REJECTED',
        message: 'DOCX document exceeds ZIP entry count safety limit.',
        messageAr: 'مستند DOCX يتجاوز الحد الآمن لعدد العناصر الداخلية.',
      });
    }
    const docEntry = entries.find((e) => e.entryName.replace(/\\/g, '/').toLowerCase() === 'word/document.xml');
    if (!docEntry) return '';
    if (docEntry.header.size > MAX_DOCX_XML_BYTES) {
      throw new SafeImportError({
        code: 'SECURITY_REJECTED',
        message: 'DOCX document XML exceeds uncompressed size cap.',
        messageAr: 'محتوى مستند DOCX الداخلي أكبر من الحد الآمن.',
      });
    }
    const xml = docEntry.getData().toString('utf8');
    // Extract text runs safely without HTML rendering
    const withBreaks = xml
      .replace(/<\/w:p>/gi, '\n')
      .replace(/<w:br[^>]*\/?>/gi, '\n')
      .replace(/<w:tab[^>]*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, '');
    const decoded = withBreaks
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return decoded.slice(0, maxChars);
  } catch (err) {
    if (err instanceof SafeImportError) throw err;
    return '';
  }
}

let clamscanAvailableCache: boolean | null = null;

/**
 * Optional ClamAV antivirus scan hook. Reports honestly when clamscan is not installed.
 */
export async function scanFileWithAvailableAntivirus(absFilePath: string): Promise<{
  status: 'unavailable' | 'clean' | 'infected';
  scanner?: string;
}> {
  if (clamscanAvailableCache === false) {
    return { status: 'unavailable' };
  }
  try {
    await execFileAsync('clamscan', ['--no-summary', absFilePath], { timeout: 20_000 });
    clamscanAvailableCache = true;
    return { status: 'clean', scanner: 'clamscan' };
  } catch (err: any) {
    if (err?.code === 'ENOENT') {
      clamscanAvailableCache = false;
      return { status: 'unavailable' };
    }
    if (err?.code === 1) {
      clamscanAvailableCache = true;
      return { status: 'infected', scanner: 'clamscan' };
    }
    return { status: 'unavailable' };
  }
}

/**
 * Best-effort video poster frame extraction via ffmpeg (1 second mark).
 */
export async function generateVideoPosterWithFfmpeg(videoAbsPath: string, outJpgPath: string): Promise<boolean> {
  try {
    await execFileAsync(
      'ffmpeg',
      ['-y', '-ss', '00:00:01', '-i', videoAbsPath, '-vframes', '1', '-q:v', '4', '-vf', 'scale=640:-2', outJpgPath],
      { timeout: 12_000 }
    );
    return fs.existsSync(outJpgPath) && fs.statSync(outJpgPath).size > 0;
  } catch {
    return false;
  }
}

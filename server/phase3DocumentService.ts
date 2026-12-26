// © 2026 Jonathan. All Rights Reserved.
// Phase 3 Document & Presentation Engine:
// - Real lossless PDF page inspection, rotation, reordering, extraction, and multi-PDF merge (via pdf-lib)
// - Non-destructive PPTX slide deck editing, creation, library saving, and real .pptx export (via pptxgenjs)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, degrees } from 'pdf-lib';
import PptxGenJS from 'pptxgenjs';
import { getDb } from './db';
import {
  FILES_DIR,
  MEDIA_ROOT,
  PPTX_ASSETS_DIR,
  ensureMediaDirs,
  getMediaById,
  getMediaFilePaths,
} from './mediaService';
import type {
  MediaItem,
  PdfDocumentInspection,
  PdfPageInfo,
  PptxDeck,
  PptxParagraph,
  PptxShapeElement,
  PptxSlide,
} from '../src/shared/types';

function computeSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sanitizeDownloadFilename(rawTitle: string, ext: '.pdf' | '.pptx'): string {
  const safeBase = (rawTitle || 'document')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${safeBase || 'document'}${ext}`;
}

export const PDF_LIMITATIONS_NOTE_EN =
  'Supports viewing, page thumbnails, zoom/fit, text selection & copy, search in document, and saving rotated, reordered, extracted, or merged PDFs as new library copies. In-place rewriting of embedded PDF text glyphs or burned-in freehand ink annotation is not performed.';

export const PDF_LIMITATIONS_NOTE_AR =
  'يدعم العرض، المصغرات، التكبير والملاءمة، تحديد ونسخ النص، البحث داخل المستند، وحفظ صفحات مُدارة أو معاد ترتيبها أو مستخرجة أو مدمجة في نسخة جديدة دون المساس بالملف الأصلي. لا يتم تعديل خطوط النص المضمّنة داخل PDF مباشرة أو حرق تعليقات الرسم الحر فوق الصفحة.';

export const PPTX_EXPORT_LIMITATIONS_EN =
  'Editable text boxes, Arabic RTL/LTR paragraphs, solid slide backgrounds, tables, local images, and speaker notes are exported to standard .pptx cleanly. Complex native charts, SmartArt, and transition animations from source decks are simplified during .pptx export; your original source deck always remains untouched.';

export const PPTX_EXPORT_LIMITATIONS_AR =
  'يتم تصدير النصوص القابلة للتعديل، اتجاه العربية (RTL/LTR)، الخلفيات الملونة، الجداول، الصور المحلية، وملاحظات المحاضر إلى ملف .pptx قياسي مع الإبقاء على الملف الأصلي دون أي تغيير. قد تُبسّط الرسوم البيانية المعقدة أو SmartArt والحركات عند التصدير.';

// ============================================================================
// PDF WORKSPACE & PAGE MANIPULATION (pdf-lib — Non-Destructive Copy-First)
// ============================================================================

export async function inspectPdfDocument(mediaId: number): Promise<PdfDocumentInspection> {
  const item = getMediaById(mediaId);
  if (!item) throw new Error('Media item not found');
  if (item.media_type !== 'pdf') throw new Error('Selected media item is not a PDF document');

  const paths = getMediaFilePaths(mediaId);
  if (!paths || !fs.existsSync(paths.absOriginalPath)) {
    return {
      mediaId: item.id,
      title: item.title,
      originalFilename: item.original_filename,
      pageCount: Math.max(0, item.slide_count || 0),
      fileSize: item.file_size || 0,
      fileMissing: true,
      pages: [],
      metadata: {},
      capabilities: {
        view: false,
        thumbnails: false,
        zoomAndFit: false,
        textSelectionAndCopy: false,
        searchInDocument: false,
        rotatePagesToCopy: false,
        reorderPagesToCopy: false,
        extractPagesToCopy: false,
        mergeDocumentsToCopy: false,
        inPlaceTextStreamRewrite: false,
        burnedInFreehandAnnotations: false,
      },
      limitationsNoteAr: PDF_LIMITATIONS_NOTE_AR,
      limitationsNoteEn: PDF_LIMITATIONS_NOTE_EN,
    };
  }

  const bytes = fs.readFileSync(paths.absOriginalPath);
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages: PdfPageInfo[] = doc.getPages().map((p, idx) => {
    const size = p.getSize();
    return {
      pageNumber: idx + 1,
      widthPt: Math.round(size.width),
      heightPt: Math.round(size.height),
      rotationDeg: ((p.getRotation().angle % 360) + 360) % 360,
    };
  });

  // Sync slide_count in DB if out of date
  if (pages.length > 0 && item.slide_count !== pages.length) {
    try {
      getDb().prepare('UPDATE media_items SET slide_count = ? WHERE id = ?').run(pages.length, mediaId);
    } catch {
      // non-fatal
    }
  }

  return {
    mediaId: item.id,
    title: item.title,
    originalFilename: item.original_filename,
    pageCount: pages.length,
    fileSize: item.file_size,
    fileMissing: false,
    pages,
    metadata: {
      title: doc.getTitle() || undefined,
      author: doc.getAuthor() || undefined,
      subject: doc.getSubject() || undefined,
      creator: doc.getCreator() || undefined,
    },
    capabilities: {
      view: true,
      thumbnails: true,
      zoomAndFit: true,
      textSelectionAndCopy: true,
      searchInDocument: true,
      rotatePagesToCopy: true,
      reorderPagesToCopy: true,
      extractPagesToCopy: true,
      mergeDocumentsToCopy: true,
      inPlaceTextStreamRewrite: false,
      burnedInFreehandAnnotations: false,
    },
    limitationsNoteAr: PDF_LIMITATIONS_NOTE_AR,
    limitationsNoteEn: PDF_LIMITATIONS_NOTE_EN,
  };
}

export async function transformPdfDocumentToNewCopy(input: {
  mediaId: number;
  mode: 'rotate' | 'reorder' | 'extract';
  pageOrder?: number[];
  rotations?: Record<string, number>;
  title?: string;
  folderId?: number | null;
}): Promise<MediaItem> {
  ensureMediaDirs();
  const paths = getMediaFilePaths(input.mediaId);
  if (!paths || !fs.existsSync(paths.absOriginalPath)) {
    throw new Error('Source PDF file not found on disk');
  }
  if (paths.item.media_type !== 'pdf') {
    throw new Error('Source item is not a PDF document');
  }

  const srcBytes = fs.readFileSync(paths.absOriginalPath);
  const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  if (totalPages === 0) throw new Error('Source PDF contains zero pages');

  const rawOrder =
    Array.isArray(input.pageOrder) && input.pageOrder.length > 0
      ? input.pageOrder.map((n) => Math.floor(Number(n)))
      : Array.from({ length: totalPages }, (_, i) => i + 1);

  for (const pageNum of rawOrder) {
    if (!Number.isFinite(pageNum) || pageNum < 1 || pageNum > totalPages) {
      throw new Error(`Invalid page number ${pageNum}. PDF has ${totalPages} page(s).`);
    }
  }

  const outDoc = await PDFDocument.create();
  if (srcDoc.getTitle()) outDoc.setTitle(input.title?.trim() || `${srcDoc.getTitle()} (Copy)`);
  if (srcDoc.getAuthor()) outDoc.setAuthor(srcDoc.getAuthor()!);
  outDoc.setCreator('Churchly PDF Workspace');

  const copiedPages = await outDoc.copyPages(
    srcDoc,
    rawOrder.map((p) => p - 1)
  );
  const rotationsMap = input.rotations || {};

  copiedPages.forEach((page, idx) => {
    const srcPageNumber = rawOrder[idx];
    const deltaRaw = rotationsMap[String(srcPageNumber)] ?? rotationsMap[String(idx + 1)] ?? 0;
    const delta = Number(deltaRaw) || 0;
    if (delta !== 0) {
      const currentAngle = page.getRotation().angle || 0;
      const normalized = (((currentAngle + delta) % 360) + 360) % 360;
      page.setRotation(degrees(normalized));
    }
    outDoc.addPage(page);
  });

  const outBytes = Buffer.from(await outDoc.save());
  const assetKey = crypto.randomUUID();
  const absOutPath = path.join(FILES_DIR, `${assetKey}.pdf`);
  if (!absOutPath.startsWith(MEDIA_ROOT + path.sep)) {
    throw new Error('Path confinement check failed');
  }
  fs.writeFileSync(absOutPath, outBytes);

  const relOutPath = path.relative(process.cwd(), absOutPath);
  const suffixLabel =
    input.mode === 'extract'
      ? `Extract (${rawOrder.length}p)`
      : input.mode === 'rotate'
      ? 'Rotated Copy'
      : 'Edited Copy';
  const finalTitle = input.title?.trim() || `${paths.item.title} — ${suffixLabel}`;
  const targetFilename = sanitizeDownloadFilename(finalTitle, '.pdf');
  const folderId =
    input.folderId !== undefined ? input.folderId : paths.item.folder_id ?? null;

  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO media_items (
        title, original_filename, media_type, mime_type, file_ext, file_size,
        file_path, playable_path, thumbnail_path, folder_id, category, tags_json, description,
        duration_ms, width, height, slide_count, pptx_deck_json,
        source_url, provider, storage_status, processing_status, creator, content_hash, owner_role, source_metadata_json
      ) VALUES (?, ?, 'pdf', 'application/pdf', '.pdf', ?, ?, ?, '', ?, ?, ?, ?, 0, 0, 0, ?, '', '', 'local', 'local', 'ready', 'Churchly PDF Workspace', ?, 'operator', ?)`
    )
    .run(
      finalTitle,
      targetFilename,
      outBytes.length,
      relOutPath,
      relOutPath,
      folderId,
      paths.item.category || 'Documents & PDF',
      JSON.stringify([...(paths.item.tags || []), 'pdf-copy']),
      paths.item.description || `Derived non-destructively from ${paths.item.title}`,
      outDoc.getPageCount(),
      computeSha256(outBytes),
      JSON.stringify({
        derivedFromMediaId: paths.item.id,
        pdfOperation: input.mode,
        pageOrder: rawOrder,
      })
    );

  return getMediaById(Number(res.lastInsertRowid))!;
}

export async function mergePdfDocumentsToNewCopy(input: {
  mediaIds: number[];
  title?: string;
  folderId?: number | null;
}): Promise<MediaItem> {
  ensureMediaDirs();
  const ids = (input.mediaIds || []).map((id) => Number(id)).filter((n) => Number.isFinite(n) && n > 0);
  if (ids.length < 2) {
    throw new Error('Select at least 2 PDF documents to merge.');
  }

  const outDoc = await PDFDocument.create();
  outDoc.setCreator('Churchly PDF Workspace');
  const sourceTitles: string[] = [];

  for (const id of ids) {
    const paths = getMediaFilePaths(id);
    if (!paths || !fs.existsSync(paths.absOriginalPath)) {
      throw new Error(`PDF document #${id} is missing from storage.`);
    }
    if (paths.item.media_type !== 'pdf') {
      throw new Error(`Item "${paths.item.title}" is not a PDF document.`);
    }
    const bytes = fs.readFileSync(paths.absOriginalPath);
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const copied = await outDoc.copyPages(doc, doc.getPageIndices());
    copied.forEach((p) => outDoc.addPage(p));
    sourceTitles.push(paths.item.title);
  }

  if (outDoc.getPageCount() === 0) {
    throw new Error('Merged PDF resulted in zero pages.');
  }

  const finalTitle =
    input.title?.trim() || `Merged PDF (${sourceTitles.slice(0, 2).join(' + ')})`;
  outDoc.setTitle(finalTitle);

  const outBytes = Buffer.from(await outDoc.save());
  const assetKey = crypto.randomUUID();
  const absOutPath = path.join(FILES_DIR, `${assetKey}.pdf`);
  if (!absOutPath.startsWith(MEDIA_ROOT + path.sep)) {
    throw new Error('Path confinement check failed');
  }
  fs.writeFileSync(absOutPath, outBytes);

  const relOutPath = path.relative(process.cwd(), absOutPath);
  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO media_items (
        title, original_filename, media_type, mime_type, file_ext, file_size,
        file_path, playable_path, thumbnail_path, folder_id, category, tags_json, description,
        duration_ms, width, height, slide_count, pptx_deck_json,
        source_url, provider, storage_status, processing_status, creator, content_hash, owner_role, source_metadata_json
      ) VALUES (?, ?, 'pdf', 'application/pdf', '.pdf', ?, ?, ?, '', ?, 'Documents & PDF', ?, ?, 0, 0, 0, ?, '', '', 'local', 'local', 'ready', 'Churchly PDF Workspace', ?, 'operator', ?)`
    )
    .run(
      finalTitle,
      sanitizeDownloadFilename(finalTitle, '.pdf'),
      outBytes.length,
      relOutPath,
      relOutPath,
      input.folderId ?? null,
      JSON.stringify(['merged-pdf']),
      `Merged non-destructively from ${sourceTitles.join(', ')}`,
      outDoc.getPageCount(),
      computeSha256(outBytes),
      JSON.stringify({
        mergedMediaIds: ids,
        pdfOperation: 'merge',
      })
    );

  return getMediaById(Number(res.lastInsertRowid))!;
}

// ============================================================================
// PPTX WORKSPACE & NON-DESTRUCTIVE EDITOR / EXPORTER (pptxgenjs)
// ============================================================================

function toHex6(color: string | undefined, fallback = '0F172A'): string {
  const clean = (color || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return clean
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase();
  }
  return fallback;
}

const SAFE_PPTX_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.svg']);

function isVerifiedSafePptxImageFile(absPath: string): boolean {
  const ext = path.extname(absPath).toLowerCase();
  if (!SAFE_PPTX_IMAGE_EXTS.has(ext)) return false;
  try {
    const stat = fs.statSync(absPath);
    if (!stat.isFile() || stat.size === 0 || stat.size > 25 * 1024 * 1024) return false;
    const head = Buffer.alloc(16);
    const fd = fs.openSync(absPath, 'r');
    try {
      const bytesRead = fs.readSync(fd, head, 0, 16, 0);
      if (bytesRead < 4) return false;
    } finally {
      fs.closeSync(fd);
    }
    // Reject Apple ICNS, JPEG XL codestream/ISOBMFF, and HEIF containers explicitly
    if (head.subarray(0, 4).toString('ascii') === 'icns') return false;
    if (head[0] === 0xff && head[1] === 0x0a) return false;
    if (head.subarray(4, 8).toString('ascii') === 'ftyp') return false;

    if (ext === '.png') return head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
    if (ext === '.jpg' || ext === '.jpeg') return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (ext === '.gif') return head.subarray(0, 4).toString('ascii') === 'GIF8';
    if (ext === '.bmp') return head[0] === 0x42 && head[1] === 0x4d;
    if (ext === '.webp') {
      return head.subarray(0, 4).toString('ascii') === 'RIFF' && head.subarray(8, 12).toString('ascii') === 'WEBP';
    }
    if (ext === '.svg') {
      const snippet = fs.readFileSync(absPath, { encoding: 'utf8' }).slice(0, 512).trimStart();
      return /<(?:svg|\?xml)/i.test(snippet);
    }
    return false;
  } catch {
    return false;
  }
}

function resolvePptxLocalImageAsset(assetUrl: string | undefined): string | null {
  if (!assetUrl) return null;
  const match = assetUrl.match(/^\/api\/media\/pptx-asset\/([^/]+)\/([^/?#]+)/);
  if (match) {
    const cleanKey = path.basename(decodeURIComponent(match[1]));
    const cleanFile = path.basename(decodeURIComponent(match[2]));
    const abs = path.resolve(PPTX_ASSETS_DIR, cleanKey, cleanFile);
    if (abs.startsWith(PPTX_ASSETS_DIR + path.sep) && fs.existsSync(abs) && isVerifiedSafePptxImageFile(abs)) {
      return abs;
    }
  }
  const mediaMatch = assetUrl.match(/^\/api\/media\/(\d+)\/stream/);
  if (mediaMatch) {
    const paths = getMediaFilePaths(Number(mediaMatch[1]));
    if (paths && fs.existsSync(paths.absOriginalPath) && isVerifiedSafePptxImageFile(paths.absOriginalPath)) {
      return paths.absOriginalPath;
    }
  }
  return null;
}

function normalizeEditableSlide(raw: PptxSlide, idx: number): PptxSlide {
  const elements: PptxShapeElement[] = Array.isArray(raw.elements) ? raw.elements : [];
  const plainFromElements = elements
    .map((el) => {
      if (el.paragraphs && el.paragraphs.length > 0) {
        return el.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
      }
      if (el.tableRows && el.tableRows.length > 0) {
        return el.tableRows.map((row) => row.map((c) => c.text).join(' | ')).join('\n');
      }
      return '';
    })
    .filter(Boolean)
    .join('\n')
    .trim();

  const plainText = (raw.plainText || plainFromElements || raw.title || '').trim();
  const title = (raw.title || plainText.split('\n')[0] || `Slide ${idx + 1}`).trim().slice(0, 120);

  return {
    slideNumber: idx + 1,
    title,
    backgroundColor: raw.backgroundColor || '#0D1F18',
    backgroundGradientCss: raw.backgroundGradientCss,
    backgroundImageUrl: raw.backgroundImageUrl,
    elements,
    notesText: String(raw.notesText || ''),
    transitionType: raw.transitionType,
    transitionMs: raw.transitionMs,
    plainText,
  };
}

export async function buildPptxBufferFromDeck(deck: PptxDeck, title: string): Promise<Buffer> {
  const widthIn = Math.max(4, Math.min(24, (deck.widthPt || 960) / 72));
  const heightIn = Math.max(3, Math.min(18, (deck.heightPt || 540) / 72));

  const pptx = new PptxGenJS();
  pptx.title = title || 'Churchly Presentation';
  pptx.company = 'Churchly Studio';
  pptx.defineLayout({ name: 'CHURCHLY_CUSTOM', width: widthIn, height: heightIn });
  pptx.layout = 'CHURCHLY_CUSTOM';

  for (const s of deck.slides) {
    const slide = pptx.addSlide();
    const bgAsset = resolvePptxLocalImageAsset(s.backgroundImageUrl);
    if (bgAsset) {
      slide.background = { path: bgAsset };
    } else {
      slide.background = { color: toHex6(s.backgroundColor, '0D1F18') };
    }

    const elements = Array.isArray(s.elements) ? s.elements : [];
    if (elements.length === 0 && (s.plainText || s.title)) {
      const isRtl = /[\u0600-\u06FF]/.test(`${s.title} ${s.plainText}`);
      slide.addText(
        [
          {
            text: s.title || '',
            options: { bold: true, fontSize: 28, color: 'F6F2EA', breakLine: true },
          },
          {
            text: s.plainText && s.plainText !== s.title ? s.plainText : '',
            options: { fontSize: 18, color: 'E5E0D5' },
          },
        ],
        {
          x: widthIn * 0.08,
          y: heightIn * 0.14,
          w: widthIn * 0.84,
          h: heightIn * 0.72,
          align: isRtl ? 'right' : 'center',
          valign: 'middle',
          rtlMode: isRtl,
          fontFace: isRtl ? 'Cairo' : 'Arial',
        }
      );
    }

    for (const el of elements) {
      const x = ((el.xPct ?? 8) / 100) * widthIn;
      const y = ((el.yPct ?? 12) / 100) * heightIn;
      const w = Math.max(0.4, ((el.wPct ?? 84) / 100) * widthIn);
      const h = Math.max(0.3, ((el.hPct ?? 25) / 100) * heightIn);

      if (el.kind === 'image') {
        const imgAbs = resolvePptxLocalImageAsset(el.imageUrl);
        if (imgAbs) {
          slide.addImage({ path: imgAbs, x, y, w, h });
        }
        continue;
      }

      if (el.kind === 'table' && el.tableRows && el.tableRows.length > 0) {
        const rows = el.tableRows.map((row) =>
          row.map((cell) => ({
            text: String(cell.text || ''),
            options: {
              fill: cell.fillColor ? { color: toHex6(cell.fillColor, '1F2937') } : undefined,
              color: toHex6(cell.textColor, 'F8FAFC'),
              bold: Boolean(cell.bold),
            },
          }))
        );
        slide.addTable(rows as Parameters<typeof slide.addTable>[0], {
          x,
          y,
          w,
          h,
          border: { pt: 1, color: '334155' },
        });
        continue;
      }

      const paragraphs: PptxParagraph[] = el.paragraphs || [];
      const textItems: Array<{ text: string; options: Record<string, unknown> }> = [];
      let anyRtl = false;
      let primaryAlign: 'left' | 'center' | 'right' = 'left';

      paragraphs.forEach((p, pIdx) => {
        if (p.rtl || p.runs.some((r) => /[\u0600-\u06FF]/.test(r.text))) anyRtl = true;
        if (pIdx === 0 && (p.align === 'center' || p.align === 'right' || p.align === 'left')) {
          primaryAlign = p.align;
        }
        p.runs.forEach((r, rIdx) => {
          const isLastRunInPara = rIdx === p.runs.length - 1;
          const isLastPara = pIdx === paragraphs.length - 1;
          textItems.push({
            text: String(r.text || ''),
            options: {
              bold: Boolean(r.bold),
              italic: Boolean(r.italic),
              underline: r.underline ? { style: 'sng' } : undefined,
              fontSize: Math.max(8, Math.min(96, Number(r.fontSizePt || 20))),
              fontFace: r.fontFamily || (anyRtl ? 'Cairo' : 'Arial'),
              color: toHex6(r.color, 'F6F2EA'),
              breakLine: isLastRunInPara && !isLastPara,
              bullet: p.bullet && rIdx === 0 ? true : undefined,
            },
          });
        });
      });

      const fillHex = el.fillColor ? toHex6(el.fillColor) : undefined;
      const lineHex = el.borderColor ? toHex6(el.borderColor) : undefined;

      if (textItems.length > 0) {
        slide.addText(textItems as Parameters<typeof slide.addText>[0], {
          x,
          y,
          w,
          h,
          align: primaryAlign,
          valign: el.verticalAlign || 'top',
          rtlMode: anyRtl,
          fill: fillHex ? { color: fillHex } : undefined,
          line: lineHex ? { color: lineHex, pt: el.borderWidthPt || 1 } : undefined,
        });
      } else if (fillHex || lineHex) {
        slide.addShape(pptx.ShapeType.rect, {
          x,
          y,
          w,
          h,
          fill: fillHex ? { color: fillHex } : undefined,
          line: lineHex ? { color: lineHex, pt: el.borderWidthPt || 1 } : undefined,
        });
      }
    }

    if (s.notesText && s.notesText.trim()) {
      slide.addNotes(s.notesText.trim());
    }
  }

  const out = await pptx.write({ outputType: 'nodebuffer' });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
}

export async function savePptxDeckToNewCopy(input: {
  sourceMediaId?: number;
  title: string;
  slides: PptxSlide[];
  widthPt?: number;
  heightPt?: number;
  folderId?: number | null;
  category?: string;
  description?: string;
}): Promise<MediaItem> {
  ensureMediaDirs();
  if (!Array.isArray(input.slides) || input.slides.length === 0) {
    throw new Error('Presentation requires at least one slide');
  }

  const sourceItem = input.sourceMediaId ? getMediaById(input.sourceMediaId) : null;
  const widthPt = Number(input.widthPt || sourceItem?.pptx_deck?.widthPt || 960);
  const heightPt = Number(input.heightPt || sourceItem?.pptx_deck?.heightPt || 540);
  const normalizedSlides = input.slides.map((s, idx) => normalizeEditableSlide(s, idx));

  const deckTitle =
    (input.title || '').trim() ||
    (sourceItem ? `${sourceItem.title} (Edited Copy)` : 'Churchly Presentation Deck');

  const warnings: string[] = [];
  if (sourceItem?.pptx_deck?.warnings?.length) {
    warnings.push(...sourceItem.pptx_deck.warnings);
  }
  const exportNotice =
    'Edited & saved in Churchly PPTX Studio; SmartArt/complex native charts are simplified on .pptx export.';
  if (!warnings.includes(exportNotice)) {
    warnings.push(exportNotice);
  }

  const deck: PptxDeck = {
    format: 'pptx',
    slideCount: normalizedSlides.length,
    widthPt,
    heightPt,
    slides: normalizedSlides,
    warnings,
    hasLimitedSupport: false,
  };

  const pptxBytes = await buildPptxBufferFromDeck(deck, deckTitle);
  const assetKey = crypto.randomUUID();
  const absOutPath = path.join(FILES_DIR, `${assetKey}.pptx`);
  if (!absOutPath.startsWith(MEDIA_ROOT + path.sep)) {
    throw new Error('Path confinement check failed');
  }
  fs.writeFileSync(absOutPath, pptxBytes);
  const relOutPath = path.relative(process.cwd(), absOutPath);

  const db = getDb();
  const folderId = input.folderId !== undefined ? input.folderId : sourceItem?.folder_id ?? null;
  const res = db
    .prepare(
      `INSERT INTO media_items (
        title, original_filename, media_type, mime_type, file_ext, file_size,
        file_path, playable_path, thumbnail_path, folder_id, category, tags_json, description,
        duration_ms, width, height, slide_count, pptx_deck_json,
        source_url, provider, storage_status, processing_status, creator, content_hash, owner_role, source_metadata_json
      ) VALUES (?, ?, 'presentation', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.pptx', ?, ?, ?, '', ?, ?, ?, ?, 0, ?, ?, ?, ?, '', 'local', 'local', 'ready', 'Churchly PPTX Studio', ?, 'operator', ?)`
    )
    .run(
      deckTitle,
      sanitizeDownloadFilename(deckTitle, '.pptx'),
      pptxBytes.length,
      relOutPath,
      relOutPath,
      folderId,
      input.category || sourceItem?.category || 'Sermon & Slides',
      JSON.stringify([...(sourceItem?.tags || []), 'pptx-edited']),
      input.description ||
        (sourceItem ? `Edited copy of ${sourceItem.title}` : 'Created in Churchly PPTX Studio'),
      Math.round(widthPt),
      Math.round(heightPt),
      normalizedSlides.length,
      JSON.stringify(deck),
      computeSha256(pptxBytes),
      JSON.stringify({
        derivedFromMediaId: sourceItem?.id || null,
        pptxOperation: sourceItem ? 'save_copy' : 'create_new',
      })
    );

  return getMediaById(Number(res.lastInsertRowid))!;
}

export async function exportPptxDeckBuffer(mediaId: number): Promise<{
  filename: string;
  buffer: Buffer;
  warnings: string[];
}> {
  const item = getMediaById(mediaId);
  if (!item) throw new Error('Media item not found');
  if (item.media_type !== 'presentation' || !item.pptx_deck) {
    throw new Error('Selected media item is not an editable PowerPoint deck');
  }

  const paths = getMediaFilePaths(mediaId);
  if (paths && fs.existsSync(paths.absOriginalPath) && item.file_ext.toLowerCase() === '.pptx') {
    const raw = fs.readFileSync(paths.absOriginalPath);
    if (raw.length > 0) {
      return {
        filename: sanitizeDownloadFilename(item.title, '.pptx'),
        buffer: raw,
        warnings: item.pptx_deck.warnings || [],
      };
    }
  }

  const generated = await buildPptxBufferFromDeck(item.pptx_deck, item.title);
  return {
    filename: sanitizeDownloadFilename(item.title, '.pptx'),
    buffer: generated,
    warnings: [...(item.pptx_deck.warnings || []), PPTX_EXPORT_LIMITATIONS_EN],
  };
}

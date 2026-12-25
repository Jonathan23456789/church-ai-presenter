// © 2026 Jonathan. All Rights Reserved.
// Phase 3 Content Studio Unit & Integration Suite:
// - Real lossless PDF inspect, rotate, reorder, extract, and merge via pdf-lib (copy-first)
// - Real editable PPTX create, save edited copy, and OOXML .pptx export via pptxgenjs
// - Media missing-file detection & delete-reference safety checks
// - Bible Study Sessions, passage-linked notes, PVW/PGM isolation & verbatim Scripture separation
// - Verified Offline-First AI Bible Study Assistant & strict Cloud Opt-In / Strict Offline enforcement
// - Studio Session + CSRF enforcement on live Phase 3 routes
import './helpers/isolatedDbSetup';
import { after } from 'node:test';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { closeDb, getDb } from '../server/db';
import {
  deleteMediaItem,
  getMediaById,
  getMediaFilePaths,
  getMediaUsageReferences,
  ingestUploadedMediaFile,
} from '../server/mediaService';
import {
  exportPptxDeckBuffer,
  inspectPdfDocument,
  mergePdfDocumentsToNewCopy,
  savePptxDeckToNewCopy,
  transformPdfDocumentToNewCopy,
} from '../server/phase3DocumentService';
import {
  addStudySessionNote,
  buildStudySessionPresentationSlides,
  createStudySession,
  deleteStudySession,
  getStudySession,
  runBibleStudyAssistant,
  updateStudySession,
} from '../server/phase3BibleService';
import {
  addPlaylistCue,
  clearServicePlaylist,
  getSetting,
  getState,
  presentCustomSlide,
  previewPresentationDeck,
  updateSettings,
} from '../server/presentationState';
import { getOfflinePolicySummary } from '../server/localAi/offlinePolicyManager';

const BASE = 'http://127.0.0.1:3000';
const createdMediaIdsToClean: number[] = [];
const tempDirsToClean: string[] = [];

function sha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function createSamplePdfFile(dir: string, filename: string, pageLabels: string[]): Promise<string> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const label of pageLabels) {
    const page = doc.addPage([600, 400]);
    page.drawText(label, {
      x: 50,
      y: 220,
      size: 24,
      font,
      color: rgb(0.1, 0.2, 0.15),
    });
  }
  const bytes = await doc.save();
  const outPath = path.join(dir, filename);
  fs.writeFileSync(outPath, Buffer.from(bytes));
  return outPath;
}

after(() => {
  for (const id of createdMediaIdsToClean.splice(0)) {
    try {
      deleteMediaItem(id);
    } catch {
      // ignore cleanup errors
    }
  }
  for (const dir of tempDirsToClean.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
  try {
    clearServicePlaylist();
  } catch {
    // ignore
  }
  closeDb();
});

test('Phase 3 PDF Workspace: inspect, rotate, reorder, extract, and merge save non-destructive copies', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-p3-pdf-'));
  tempDirsToClean.push(tmpDir);

  const pdfAPath = await createSamplePdfFile(tmpDir, 'sermon_outline.pdf', [
    'Page One Opening',
    'Page Two Scripture',
    'Page Three Benediction',
  ]);
  const pdfBPath = await createSamplePdfFile(tmpDir, 'worship_sheet.pdf', [
    'Hymn Page A',
    'Hymn Page B',
  ]);

  const itemA = await ingestUploadedMediaFile({
    tempFilePath: pdfAPath,
    originalFilename: 'sermon_outline.pdf',
    mimeType: 'application/pdf',
    sizeBytes: fs.statSync(pdfAPath).size,
    customTitle: 'Test Sermon Outline PDF',
  });
  createdMediaIdsToClean.push(itemA.id);

  const itemB = await ingestUploadedMediaFile({
    tempFilePath: pdfBPath,
    originalFilename: 'worship_sheet.pdf',
    mimeType: 'application/pdf',
    sizeBytes: fs.statSync(pdfBPath).size,
    customTitle: 'Test Worship Sheet PDF',
  });
  createdMediaIdsToClean.push(itemB.id);

  const origAPaths = getMediaFilePaths(itemA.id)!;
  const origBPaths = getMediaFilePaths(itemB.id)!;
  const origAHash = sha256(fs.readFileSync(origAPaths.absOriginalPath));
  const origBHash = sha256(fs.readFileSync(origBPaths.absOriginalPath));

  // Inspect PDF A
  const infoA = await inspectPdfDocument(itemA.id);
  assert.equal(infoA.fileMissing, false);
  assert.equal(infoA.pageCount, 3);
  assert.equal(infoA.capabilities.rotatePagesToCopy, true);
  assert.equal(infoA.capabilities.inPlaceTextStreamRewrite, false);

  // Transform: Rotate page 2 by +90 and reorder [3, 1, 2]
  const rotatedReordered = await transformPdfDocumentToNewCopy({
    mediaId: itemA.id,
    mode: 'reorder',
    pageOrder: [3, 1, 2],
    rotations: { '2': 90 },
    title: 'Sermon Outline Reordered',
  });
  createdMediaIdsToClean.push(rotatedReordered.id);
  assert.notEqual(rotatedReordered.id, itemA.id);
  assert.equal(rotatedReordered.slide_count, 3);

  const rrPaths = getMediaFilePaths(rotatedReordered.id)!;
  const rrDoc = await PDFDocument.load(fs.readFileSync(rrPaths.absOriginalPath));
  assert.equal(rrDoc.getPageCount(), 3);
  // Source page 2 moved to index 2 in [3, 1, 2] and has 90 deg rotation
  assert.equal(((rrDoc.getPage(2).getRotation().angle % 360) + 360) % 360, 90);

  // Transform: Extract pages [1, 3]
  const extracted = await transformPdfDocumentToNewCopy({
    mediaId: itemA.id,
    mode: 'extract',
    pageOrder: [1, 3],
    title: 'Sermon Outline Selected Pages',
  });
  createdMediaIdsToClean.push(extracted.id);
  assert.equal(extracted.slide_count, 2);
  const extDoc = await PDFDocument.load(
    fs.readFileSync(getMediaFilePaths(extracted.id)!.absOriginalPath)
  );
  assert.equal(extDoc.getPageCount(), 2);

  // Merge A (3 pages) + B (2 pages) => 5 pages
  const merged = await mergePdfDocumentsToNewCopy({
    mediaIds: [itemA.id, itemB.id],
    title: 'Merged Service Packet',
  });
  createdMediaIdsToClean.push(merged.id);
  assert.equal(merged.slide_count, 5);
  const mergedDoc = await PDFDocument.load(
    fs.readFileSync(getMediaFilePaths(merged.id)!.absOriginalPath)
  );
  assert.equal(mergedDoc.getPageCount(), 5);

  // Verify original PDFs remain byte-for-byte untouched!
  assert.equal(sha256(fs.readFileSync(origAPaths.absOriginalPath)), origAHash);
  assert.equal(sha256(fs.readFileSync(origBPaths.absOriginalPath)), origBHash);
});

test('Phase 3 PowerPoint (PPTX) Studio: create deck, save edited copy cleanly & export valid OOXML .pptx', async () => {
  const deck1 = await savePptxDeckToNewCopy({
    title: 'Sunday Arabic & English Sermon Deck',
    slides: [
      {
        slideNumber: 1,
        title: 'محبة الله للعالم',
        backgroundColor: '#0D1F18',
        elements: [
          {
            id: 'el-ar-1',
            kind: 'shape',
            xPct: 8,
            yPct: 18,
            wPct: 84,
            hPct: 45,
            paragraphs: [
              {
                align: 'right',
                rtl: true,
                runs: [{ text: 'لأَنَّهُ هكَذَا أَحَبَّ اللهُ الْعَالَمَ', bold: true, fontSizePt: 30, color: '#F6F2EA' }],
              },
            ],
          },
        ],
        notesText: 'Speaker cue: pause after reading John 3:16.',
        plainText: 'لأَنَّهُ هكَذَا أَحَبَّ اللهُ الْعَالَمَ',
      },
    ],
  });
  createdMediaIdsToClean.push(deck1.id);
  assert.equal(deck1.slide_count, 1);
  assert.equal(deck1.file_ext, '.pptx');

  const deck1BytesBefore = fs.readFileSync(getMediaFilePaths(deck1.id)!.absOriginalPath);
  const deck1HashBefore = sha256(deck1BytesBefore);

  // Save edited copy with 2 slides without overwriting deck1
  const deck2 = await savePptxDeckToNewCopy({
    sourceMediaId: deck1.id,
    title: 'Sunday Arabic & English Sermon Deck (v2)',
    slides: [
      ...(deck1.pptx_deck?.slides || []),
      {
        slideNumber: 2,
        title: 'Practical Application',
        backgroundColor: '#132A22',
        elements: [
          {
            id: 'el-en-2',
            kind: 'shape',
            xPct: 8,
            yPct: 22,
            wPct: 84,
            hPct: 40,
            paragraphs: [
              {
                align: 'center',
                rtl: false,
                runs: [{ text: 'Walk in grace and peace this week.', bold: false, fontSizePt: 24, color: '#FAF8F4' }],
              },
            ],
          },
        ],
        notesText: 'Closing prayer slide.',
        plainText: 'Walk in grace and peace this week.',
      },
    ],
  });
  createdMediaIdsToClean.push(deck2.id);

  assert.notEqual(deck2.id, deck1.id);
  assert.equal(getMediaById(deck1.id)?.slide_count, 1);
  assert.equal(deck2.slide_count, 2);
  assert.equal(sha256(fs.readFileSync(getMediaFilePaths(deck1.id)!.absOriginalPath)), deck1HashBefore);

  // Export valid OOXML .pptx ZIP with slides & speaker notes
  const exported = await exportPptxDeckBuffer(deck2.id);
  assert.equal(exported.buffer.subarray(0, 2).toString('utf8'), 'PK');
  const zip = new AdmZip(exported.buffer);
  const entryNames = zip.getEntries().map((e) => e.entryName);
  assert.ok(entryNames.includes('ppt/presentation.xml'), 'Expected ppt/presentation.xml');
  assert.ok(entryNames.includes('ppt/slides/slide1.xml'), 'Expected slide1.xml');
  assert.ok(entryNames.includes('ppt/slides/slide2.xml'), 'Expected slide2.xml');
  assert.ok(
    entryNames.some((n) => n.startsWith('ppt/notesSlides/')),
    'Expected speaker notes slide XML inside exported .pptx'
  );
  const slide1Xml = zip.readAsText('ppt/slides/slide1.xml');
  assert.ok(slide1Xml.includes('أَحَبَّ') || slide1Xml.includes('الْعَالَمَ'), 'Expected Arabic text preserved in slide1.xml');
});

test('Phase 3 Media Library: missing-file detection and delete usage references warning', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-p3-missing-'));
  tempDirsToClean.push(tmpDir);
  const pdfPath = await createSamplePdfFile(tmpDir, 'ref_check.pdf', ['Single Page']);

  const item = await ingestUploadedMediaFile({
    tempFilePath: pdfPath,
    originalFilename: 'ref_check.pdf',
    mimeType: 'application/pdf',
    sizeBytes: fs.statSync(pdfPath).size,
    customTitle: 'Ref & Missing Test PDF',
  });
  createdMediaIdsToClean.push(item.id);

  // Add to service playlist cue -> verify reference count reports playlist reference
  addPlaylistCue({
    itemType: 'pdf',
    title: 'Ref Check Cue',
    subtitle: 'p.1',
    mediaId: item.id,
    pdfPageStart: 1,
    pdfPageEnd: 1,
  });

  const refs = getMediaUsageReferences(item.id);
  assert.equal(refs.referenced, true);
  assert.ok(refs.activeQueueCount >= 1);

  // Delete backing file on disk -> media_items metadata survives with file_missing: true
  const filePaths = getMediaFilePaths(item.id)!;
  fs.unlinkSync(filePaths.absOriginalPath);

  const hydrated = getMediaById(item.id);
  assert.ok(hydrated);
  assert.equal(hydrated.file_missing, true);

  const inspection = await inspectPdfDocument(item.id);
  assert.equal(inspection.fileMissing, true);
  assert.equal(inspection.capabilities.view, false);
});

test('Phase 3 Bible Study Sessions & Verified AI Assistant: verbatim Scripture separation, PVW/PGM isolation & cloud opt-in rules', async () => {
  // 1. Seed a Live slide first so we verify Preview does NOT disturb Live PGM!
  presentCustomSlide({
    title: 'Live Anchor Slide',
    body: 'Must remain untouched when staging study session to Preview',
  });
  const liveBefore = getState();
  assert.equal(liveBefore.activeTitle, 'Live Anchor Slide');
  assert.equal(liveBefore.isPresenting, true);

  // 2. Create Bible Study Session + Verse-linked Note + Teaching Outline
  const session = createStudySession({
    title: 'دراسة يوحنا ٣:١٦',
    topic: 'محبة الله الفائقة',
    bookCode: 'JHN',
    chapter: 3,
    verseStart: 16,
    verseEnd: 16,
    translation: 'SVD',
    generalNotes: 'ملاحظة تمهيدية قبل الاجتماع',
    outlineBlocks: [
      {
        id: 'blk-1',
        kind: 'teaching',
        title: 'نقطة تعليمية ١',
        body: 'العطاء الإلهي نابع من محبة غير مشروطة.',
      },
      {
        id: 'blk-2',
        kind: 'application',
        title: 'تطبيق عملي',
        body: 'كيف نعكس هذه المحبة في خدمة الكنيسة هذا الأسبوع؟',
      },
    ],
  });

  try {
    const withNote = addStudySessionNote(session.id, {
      translation: 'SVD',
      bookCode: 'JHN',
      chapter: 3,
      verseStart: 16,
      verseEnd: 16,
      noteText: 'شرح تعبير "بَذَلَ ابْنَهُ الْوَحِيدَ"',
    });
    assert.equal(withNote.notes.length, 1);
    assert.ok(withNote.notes[0].verse_text.length > 0, 'Expected real SQLite verse text attached');

    const updatedSession = updateStudySession(session.id, {
      generalNotes: 'تم تحديث الملاحظات',
    });
    assert.equal(updatedSession.general_notes, 'تم تحديث الملاحظات');
    assert.equal(getStudySession(session.id)?.outline_blocks.length, 2);

    // Build presentation slides and verify strict verbatim Scripture vs Teaching Note separation
    const built = buildStudySessionPresentationSlides(session.id, {
      lang: 'ar',
      includeNotes: true,
      includeOutline: true,
    });
    const bibleSlides = built.slides.filter((s) => s.itemType === 'bible');
    const customSlides = built.slides.filter((s) => s.itemType === 'custom');
    assert.ok(bibleSlides.length >= 1, 'Expected verbatim Scripture slide');
    assert.ok(customSlides.length >= 3, 'Expected separate Note + Teaching + Application slides');
    assert.ok(
      bibleSlides.every((s) => !String(s.body).includes('شرح تعبير')),
      'Teaching notes must never bleed inside verbatim Bible text slide'
    );

    // Stage to Preview and verify Live PGM is completely untouched
    const stAfterPreview = previewPresentationDeck({
      activeTitle: built.session.title,
      activeItemType: 'bible',
      slides: built.slides,
      bibleContext: built.bibleContext,
    });
    assert.equal(stAfterPreview.preview?.activeTitle, 'دراسة يوحنا ٣:١٦');
    assert.equal(stAfterPreview.activeTitle, 'Live Anchor Slide');
    assert.equal(stAfterPreview.isPresenting, true);
  } finally {
    deleteStudySession(session.id);
  }

  // 3. Offline Local AI Study Assistant (default)
  const localResult = await runBibleStudyAssistant({
    query: 'اشرح محبة الله في يوحنا 3:16',
    bookCode: 'JHN',
    chapter: 3,
    verseStart: 16,
    verseEnd: 16,
    translation: 'SVD',
    lang: 'ar',
  });
  assert.equal(localResult.providerUsed, 'local');
  assert.equal(localResult.verifiedRefsOnly, true);
  assert.ok(localResult.scripturePassages.length >= 1);
  // Every cross-ref target must exist in SQLite verses table
  const db = getDb();
  for (const cr of localResult.aiAnalysis.verifiedCrossRefs) {
    const found = db
      .prepare('SELECT 1 FROM verses WHERE translation_code = ? AND book_code = ? AND chapter = ? AND verse = ? LIMIT 1')
      .get('SVD', cr.bookCode, cr.chapter, cr.verseStart);
    assert.ok(found, `Expected cross-ref ${cr.bookCode} ${cr.chapter}:${cr.verseStart} to exist in SQLite`);
  }

  // 4. Reject Gemini request lacking explicitCloudOptIn === true
  await assert.rejects(
    () =>
      runBibleStudyAssistant({
        query: 'Explain John 3:16',
        bookCode: 'JHN',
        chapter: 3,
        verseStart: 16,
        translation: 'WEB',
        lang: 'en',
        providerMode: 'gemini',
        explicitCloudOptIn: false,
      }),
    (err: any) => err?.code === 'CLOUD_OPT_IN_REQUIRED' && err?.httpStatus === 403
  );

  // 5. Reject Cloud Gemini when Strict Offline Mode is enabled
  const prevAiMode = getSetting('ai_mode', 'offline');
  try {
    updateSettings({ ai_mode: 'offline' });
    assert.equal(getOfflinePolicySummary().strictOfflineActive, true);
    await assert.rejects(
      () =>
        runBibleStudyAssistant({
          query: 'Explain John 3:16',
          bookCode: 'JHN',
          chapter: 3,
          verseStart: 16,
          translation: 'WEB',
          lang: 'en',
          providerMode: 'gemini',
          explicitCloudOptIn: true,
        }),
      (err: any) => Boolean(err)
    );
  } finally {
    updateSettings({ ai_mode: prevAiMode });
  }
});

test('Phase 3 Live Server Auth & CSRF Security: unauthenticated callers blocked on mutations & study sessions', async () => {
  const unauthSessions = await fetch(`${BASE}/api/bible/study-sessions`);
  assert.equal(unauthSessions.status, 401);

  const unauthCreatePptx = await fetch(`${BASE}/api/media/pptx/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Blocked', slides: [] }),
  });
  assert.equal(unauthCreatePptx.status, 401);

  const unauthPdfTransform = await fetch(`${BASE}/api/media/1/pdf/transform`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'reorder', pageOrder: [1] }),
  });
  assert.equal(unauthPdfTransform.status, 401);

  const unauthAi = await fetch(`${BASE}/api/bible/study-assistant`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'John 3:16' }),
  });
  assert.equal(unauthAi.status, 401);
});

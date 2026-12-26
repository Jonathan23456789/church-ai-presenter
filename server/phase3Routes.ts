// © 2026 Jonathan. All Rights Reserved.
// Phase 3 Routes: PDF Workspace (pdf-lib), PPTX Workspace & Exporter (pptxgenjs),
// Media Reference Safety Checks, Bible Study Sessions & Notes, and Verified AI Bible Study Assistant.
import type express from 'express';
import { getMediaById, getMediaUsageReferences } from './mediaService';
import {
  exportPptxDeckBuffer,
  inspectPdfDocument,
  mergePdfDocumentsToNewCopy,
  savePptxDeckToNewCopy,
  transformPdfDocumentToNewCopy,
} from './phase3DocumentService';
import {
  addStudySessionNote,
  buildStudySessionPresentationSlides,
  createStudySession,
  deleteStudySession,
  deleteStudySessionNote,
  ensurePhase3BibleSchema,
  getStudySession,
  listStudySessions,
  runBibleStudyAssistant,
  updateStudySession,
  updateStudySessionNote,
} from './phase3BibleService';
import {
  ensureBibleResearchSchema,
  getPassageResearchBundle,
  listInterpretationMethods,
  listTheologicalTraditions,
} from './bibleResearchService';
import {
  addPlaylistCue,
  presentPresentationDeck,
  previewPresentationDeck,
} from './presentationState';
import { checkBroadcastPermission } from './studioService';
import { getStudioSessionFromRequest, verifyCsrfForMutation } from './studioSessionService';
import type { BroadcastPermissionAction } from '../src/shared/studioTypes';
import type { BibleResearchCategory, BibleTranslationCode, UILanguage } from '../src/shared/types';

function requireOperator(
  req: express.Request,
  res: express.Response,
  action: BroadcastPermissionAction = 'switch_scenes'
): boolean {
  const session = getStudioSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Valid server-issued studio session required', code: 'STUDIO_AUTH_REQUIRED' });
    return false;
  }
  const csrf = verifyCsrfForMutation(req, session);
  if (!csrf.ok) {
    res.status(403).json({ error: csrf.reason || 'Invalid or missing CSRF token', code: 'CSRF_INVALID' });
    return false;
  }
  const perm = checkBroadcastPermission(session.role, action);
  if (!perm.allowed) {
    res.status(403).json({ error: perm.reason || 'Permission denied', role: session.role });
    return false;
  }
  return true;
}

function requireOperatorRead(req: express.Request, res: express.Response): boolean {
  const session = getStudioSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Valid server-issued studio session required', code: 'STUDIO_AUTH_REQUIRED' });
    return false;
  }
  return true;
}

export function registerPhase3Routes(app: express.Application): void {
  ensurePhase3BibleSchema();
  ensureBibleResearchSchema();

  // Read-only indexed Bible Research Center endpoints (methods, traditions, patristic & comparative summaries)
  app.get('/api/bible/research/methods', (_req, res) => {
    res.json(listInterpretationMethods());
  });

  app.get('/api/bible/research/traditions', (_req, res) => {
    res.json(listTheologicalTraditions());
  });

  app.get('/api/bible/research/passage', (req, res) => {
    const bookCode = String(req.query.book || 'JHN').toUpperCase().slice(0, 6);
    const chapter = Math.max(1, parseInt(String(req.query.chapter || '1'), 10) || 1);
    const verseStart = Math.max(1, parseInt(String(req.query.verseStart || '1'), 10) || 1);
    const verseEnd = Math.max(verseStart, parseInt(String(req.query.verseEnd || String(verseStart)), 10) || verseStart);
    const rawCat = String(req.query.category || 'all');
    const validCats = new Set(['all', 'method', 'historical', 'linguistic', 'tradition', 'patristic', 'difference']);
    const category = (validCats.has(rawCat) ? rawCat : 'all') as BibleResearchCategory | 'all';
    const methodSlug = req.query.method ? String(req.query.method).slice(0, 48) : undefined;
    const traditionSlug = req.query.tradition ? String(req.query.tradition).slice(0, 48) : undefined;
    res.json(
      getPassageResearchBundle({
        bookCode,
        chapter,
        verseStart,
        verseEnd,
        category,
        methodSlug,
        traditionSlug,
      })
    );
  });

  // =========================================================================
  // 1. MEDIA REFERENCES & PDF WORKSPACE (pdf-lib non-destructive copy ops)
  // =========================================================================

  app.get('/api/media/:id/references', (req, res) => {
    const mediaId = Number(req.params.id);
    if (!Number.isFinite(mediaId) || mediaId <= 0) {
      res.status(400).json({ error: 'Invalid media ID' });
      return;
    }
    const item = getMediaById(mediaId);
    if (!item) {
      res.status(404).json({ error: 'Media item not found' });
      return;
    }
    res.json(getMediaUsageReferences(mediaId));
  });

  app.get('/api/media/:id/pdf/info', async (req, res) => {
    try {
      const mediaId = Number(req.params.id);
      if (!Number.isFinite(mediaId) || mediaId <= 0) {
        res.status(400).json({ error: 'Invalid PDF media ID' });
        return;
      }
      res.json(await inspectPdfDocument(mediaId));
    } catch (err) {
      const msg = (err as Error).message || 'Unable to inspect PDF document';
      res.status(/not found/i.test(msg) ? 404 : 400).json({ error: msg });
    }
  });

  app.post('/api/media/:id/pdf/transform', async (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const mediaId = Number(req.params.id);
      if (!Number.isFinite(mediaId) || mediaId <= 0) {
        res.status(400).json({ error: 'Invalid PDF media ID' });
        return;
      }
      const modeRaw = String(req.body?.mode || 'reorder');
      const mode = modeRaw === 'rotate' || modeRaw === 'extract' ? modeRaw : 'reorder';
      const created = await transformPdfDocumentToNewCopy({
        mediaId,
        mode,
        pageOrder: Array.isArray(req.body?.pageOrder) ? req.body.pageOrder : undefined,
        rotations:
          req.body?.rotations && typeof req.body.rotations === 'object'
            ? (req.body.rotations as Record<string, number>)
            : undefined,
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        folderId:
          req.body?.folderId === null
            ? null
            : req.body?.folderId !== undefined
            ? Number(req.body.folderId)
            : undefined,
      });
      res.status(201).json({ ok: true, item: created, preservedOriginal: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message || 'PDF transformation failed' });
    }
  });

  app.post('/api/media/pdf/merge', async (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const mediaIds = Array.isArray(req.body?.mediaIds)
        ? req.body.mediaIds.map(Number).filter(Number.isFinite)
        : [];
      const created = await mergePdfDocumentsToNewCopy({
        mediaIds,
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        folderId:
          req.body?.folderId === null
            ? null
            : req.body?.folderId !== undefined
            ? Number(req.body.folderId)
            : undefined,
      });
      res.status(201).json({ ok: true, item: created, preservedOriginals: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message || 'PDF merge failed' });
    }
  });

  // =========================================================================
  // 2. POWERPOINT (PPTX) WORKSPACE & REAL .PPTX EXPORT (Non-Destructive)
  // =========================================================================

  app.post('/api/media/:id/pptx/save-copy', async (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const mediaId = Number(req.params.id);
      if (!Number.isFinite(mediaId) || mediaId <= 0) {
        res.status(400).json({ error: 'Invalid presentation ID' });
        return;
      }
      const created = await savePptxDeckToNewCopy({
        sourceMediaId: mediaId,
        title: String(req.body?.title || ''),
        slides: Array.isArray(req.body?.slides) ? req.body.slides : [],
        widthPt: req.body?.widthPt ? Number(req.body.widthPt) : undefined,
        heightPt: req.body?.heightPt ? Number(req.body.heightPt) : undefined,
        folderId:
          req.body?.folderId === null
            ? null
            : req.body?.folderId !== undefined
            ? Number(req.body.folderId)
            : undefined,
      });
      res.status(201).json({ ok: true, item: created, preservedOriginal: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message || 'Unable to save PowerPoint copy' });
    }
  });

  app.post('/api/media/pptx/create', async (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const created = await savePptxDeckToNewCopy({
        title: String(req.body?.title || 'Churchly Slide Deck'),
        slides: Array.isArray(req.body?.slides) ? req.body.slides : [],
        widthPt: req.body?.widthPt ? Number(req.body.widthPt) : 960,
        heightPt: req.body?.heightPt ? Number(req.body.heightPt) : 540,
        folderId:
          req.body?.folderId === null
            ? null
            : req.body?.folderId !== undefined
            ? Number(req.body.folderId)
            : undefined,
        category: typeof req.body?.category === 'string' ? req.body.category : undefined,
        description: typeof req.body?.description === 'string' ? req.body.description : undefined,
      });
      res.status(201).json({ ok: true, item: created });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message || 'Unable to create PowerPoint deck' });
    }
  });

  app.get('/api/media/:id/pptx/export', async (req, res) => {
    try {
      const mediaId = Number(req.params.id);
      if (!Number.isFinite(mediaId) || mediaId <= 0) {
        res.status(400).json({ error: 'Invalid presentation ID' });
        return;
      }
      const { filename, buffer } = await exportPptxDeckBuffer(mediaId);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`
      );
      res.send(buffer);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message || 'Failed to export PPTX' });
    }
  });

  // =========================================================================
  // 3. BIBLE STUDY SESSIONS, LINKED NOTES & PRESENTATION INTEGRATION
  // =========================================================================

  app.get('/api/bible/study-sessions', (req, res) => {
    if (!requireOperatorRead(req, res)) return;
    res.json(listStudySessions());
  });

  app.get('/api/bible/study-sessions/:id', (req, res) => {
    if (!requireOperatorRead(req, res)) return;
    const session = getStudySession(Number(req.params.id));
    if (!session) {
      res.status(404).json({ error: 'Study session not found' });
      return;
    }
    res.json(session);
  });

  app.post('/api/bible/study-sessions', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const created = createStudySession({
        title: String(req.body?.title || ''),
        topic: req.body?.topic,
        isLinked: typeof req.body?.isLinked === 'boolean' ? req.body.isLinked : undefined,
        bookCode: req.body?.bookCode,
        chapter: req.body?.chapter !== undefined ? Number(req.body.chapter) : undefined,
        verseStart: req.body?.verseStart !== undefined ? Number(req.body.verseStart) : undefined,
        verseEnd: req.body?.verseEnd !== undefined ? Number(req.body.verseEnd) : undefined,
        translation: req.body?.translation,
        linkedPassages: Array.isArray(req.body?.linkedPassages) ? req.body.linkedPassages : undefined,
        generalNotes: req.body?.generalNotes,
        outlineBlocks: req.body?.outlineBlocks,
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/bible/study-sessions/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const updated = updateStudySession(Number(req.params.id), {
        title: req.body?.title,
        topic: req.body?.topic,
        isLinked: typeof req.body?.isLinked === 'boolean' ? req.body.isLinked : undefined,
        bookCode: req.body?.bookCode,
        chapter: req.body?.chapter !== undefined ? Number(req.body.chapter) : undefined,
        verseStart: req.body?.verseStart !== undefined ? Number(req.body.verseStart) : undefined,
        verseEnd: req.body?.verseEnd !== undefined ? Number(req.body.verseEnd) : undefined,
        translation: req.body?.translation,
        linkedPassages: Array.isArray(req.body?.linkedPassages) ? req.body.linkedPassages : undefined,
        generalNotes: req.body?.generalNotes,
        outlineBlocks: req.body?.outlineBlocks,
        aiInsights: req.body?.aiInsights,
      });
      res.json(updated);
    } catch (err) {
      const msg = (err as Error).message || 'Failed to update study session';
      res.status(/not found/i.test(msg) ? 404 : 400).json({ error: msg });
    }
  });

  app.delete('/api/bible/study-sessions/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    deleteStudySession(Number(req.params.id));
    res.json({ deleted: true });
  });

  app.post('/api/bible/study-sessions/:id/notes', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const updated = addStudySessionNote(Number(req.params.id), {
        translation: req.body?.translation,
        bookCode: String(req.body?.bookCode || ''),
        chapter: Number(req.body?.chapter || 1),
        verseStart: Number(req.body?.verseStart || 1),
        verseEnd: req.body?.verseEnd ? Number(req.body.verseEnd) : undefined,
        noteText: String(req.body?.noteText || ''),
      });
      res.status(201).json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/bible/study-notes/:noteId', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const updated = updateStudySessionNote(
        Number(req.params.noteId),
        String(req.body?.noteText || '')
      );
      res.json(updated);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/bible/study-notes/:noteId', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    const updated = deleteStudySessionNote(Number(req.params.noteId));
    res.json({ deleted: true, session: updated });
  });

  app.post('/api/bible/study-sessions/:id/send', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const target =
        req.body?.target === 'live'
          ? 'live'
          : req.body?.target === 'queue'
          ? 'queue'
          : 'preview';
      const lang = (req.body?.lang === 'en' ? 'en' : 'ar') as UILanguage;
      const includeNotes = req.body?.includeNotes !== false;
      const includeOutline = req.body?.includeOutline !== false;

      const built = buildStudySessionPresentationSlides(Number(req.params.id), {
        lang,
        includeNotes,
        includeOutline,
      });

      const deckItemType = built.slides.some((s) => s.itemType === 'bible') ? 'bible' : 'custom';

      if (target === 'preview') {
        const st = previewPresentationDeck({
          activeTitle: built.session.title,
          activeItemType: deckItemType,
          slides: built.slides,
          bibleContext: built.bibleContext,
        });
        res.json({ ok: true, target: 'preview', slideCount: built.slides.length, state: st });
        return;
      }

      if (target === 'live') {
        const st = presentPresentationDeck({
          activeTitle: built.session.title,
          activeItemType: deckItemType,
          slides: built.slides,
          bibleContext: built.bibleContext,
          sourceTrigger: 'bible-study-session',
        });
        res.json({ ok: true, target: 'live', slideCount: built.slides.length, state: st });
        return;
      }

      const st = addPlaylistCue({
        itemType: 'custom',
        title: built.session.title,
        subtitle: `${built.slides.length} ${lang === 'ar' ? 'شرائح دراسة' : 'study slides'}`,
        sectionType: 'bible',
        customDeck: {
          title: built.session.title,
          slides: built.slides.map((s) => ({
            itemType: s.itemType === 'bible' ? 'bible' : 'custom',
            title: s.title,
            subtitle: s.subtitle,
            body: s.body,
            reference: s.reference,
            label: s.label,
            direction: s.direction,
          })),
          bibleContext: built.bibleContext,
        },
      });
      res.json({ ok: true, target: 'queue', slideCount: built.slides.length, state: st });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // =========================================================================
  // 4. VERIFIED AI BIBLE STUDY ASSISTANT (Offline-First, Cloud Opt-In Only)
  // =========================================================================

  app.post('/api/bible/study-assistant', async (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const result = await runBibleStudyAssistant({
        query: String(req.body?.query || ''),
        bookCode: req.body?.bookCode ? String(req.body.bookCode) : undefined,
        chapter: req.body?.chapter ? Number(req.body.chapter) : undefined,
        verseStart: req.body?.verseStart ? Number(req.body.verseStart) : undefined,
        verseEnd: req.body?.verseEnd ? Number(req.body.verseEnd) : undefined,
        translation: (req.body?.translation === 'WEB' ? 'WEB' : 'SVD') as BibleTranslationCode,
        lang: (req.body?.lang === 'en' ? 'en' : 'ar') as UILanguage,
        providerMode: req.body?.providerMode === 'gemini' ? 'gemini' : 'local',
        explicitCloudOptIn: req.body?.explicitCloudOptIn === true,
        methodSlug: req.body?.methodSlug ? String(req.body.methodSlug).slice(0, 48) : undefined,
        traditionSlug: req.body?.traditionSlug ? String(req.body.traditionSlug).slice(0, 48) : undefined,
        conversationSummary: req.body?.conversationSummary ? String(req.body.conversationSummary).slice(0, 500) : undefined,
      });
      res.json(result);
    } catch (err) {
      const anyErr = err as { httpStatus?: number; code?: string; message?: string };
      const status =
        typeof anyErr.httpStatus === 'number' && anyErr.httpStatus >= 400
          ? anyErr.httpStatus
          : 400;
      res.status(status).json({
        error: anyErr.message || 'Bible study assistant request failed',
        code: anyErr.code || 'BIBLE_STUDY_ASSISTANT_ERROR',
      });
    }
  });
}

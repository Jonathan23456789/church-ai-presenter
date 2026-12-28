// © 2026 Jonathan. All Rights Reserved.
// Express routes for Groups 4, 5, 6, 7 & 8 approved features.
// Operator mutations require valid server-issued HttpOnly session + CSRF (zero login/PIN UI).
// Public congregation endpoints expose strictly sanitized audience content with rate limiting.
import type express from 'express';
import { buildCloudOfflineSyncManifest } from '../src/db/cloudBridge.ts';
import { isCloudSqlActive } from '../src/db/cloudPersistence.ts';
import {
  buildAudienceQrPayload,
  buildPollResponseSlide,
  buildQuizResponseSlide,
  createPoll,
  createQuiz,
  createStageAnnouncement,
  deletePoll,
  deleteQuiz,
  deleteStageAnnouncement,
  dismissStageAnnouncement,
  getPollById,
  listPolls,
  listQuestions,
  listQuizzes,
  listStageAnnouncements,
  moderateQuestion,
  rotateAudienceQrToken,
  setPollStatus,
  setQuizStatus,
  submitPollVote,
  submitQuestion,
  submitQuizAnswer,
  updateStageAnnouncement,
  validateAudienceQrToken,
} from './congregationService';
import {
  AMBIENT_BACKGROUND_PRESETS,
  attachAutoSubtitlesToMedia,
  convertMediaFormat,
  deleteContentVersion,
  getActiveAmbientBackground,
  getContentVersionDetail,
  getMediaEditorAdjustments,
  getMediaSubtitles,
  listContentVersions,
  recordContentVersion,
  restoreContentVersion,
  saveMediaEditorAdjustments,
  saveMediaSubtitles,
  setActiveAmbientBackground,
  trimMediaVideo,
} from './contentToolsService';
import {
  buildOfflineSyncManifest,
  createDisplayProfile,
  createHardwareDeviceProfile,
  deleteDisplayProfile,
  deleteHardwareDeviceProfile,
  getDisplayCalibration,
  getPerformanceMetricsSnapshot,
  listDisplayProfiles,
  listHardwareDeviceProfiles,
  saveDisplayCalibration,
  saveEnhancedNote,
  searchNotesLibrary,
  updateDisplayProfile,
  updateHardwareDeviceProfile,
} from './deviceReliabilityService';
import { createSlidingWindowRateLimiter } from './mediaImport/safeNetwork';
import { broadcastVisualSync, getProjectorSafeState, getSetting, presentCustomSlide } from './presentationState';
import { checkBroadcastPermission } from './studioService';
import {
  getSafeRequestBaseUrl,
  getStudioSessionFromRequest,
  getTrustedClientIp,
  verifyCsrfForMutation,
} from './studioSessionService';
import { OfflinePolicyViolationError } from './localAi/offlinePolicyManager';
import type { BroadcastPermissionAction } from '../src/shared/studioTypes';

const publicLimiter = createSlidingWindowRateLimiter({ maxRequests: 60, windowMs: 60_000 });

function requireOperator(
  req: express.Request,
  res: express.Response,
  action: BroadcastPermissionAction = 'switch_scenes'
): boolean {
  const session = getStudioSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Valid server-issued studio session required' });
    return false;
  }
  const csrf = verifyCsrfForMutation(req, session);
  if (!csrf.ok) {
    res.status(403).json({ error: csrf.reason || 'CSRF verification failed' });
    return false;
  }
  const perm = checkBroadcastPermission(session.role, action);
  if (!perm.allowed) {
    res.status(403).json({ error: perm.reason || 'Permission denied', role: session.role });
    return false;
  }
  return true;
}

function getBaseUrl(req: express.Request): string {
  return getSafeRequestBaseUrl(req, 'localhost:3000');
}

export function registerRoadmap52Routes(app: express.Application): void {
  // === GROUP 4: Media Editor, Trim, Conversion, Auto Subtitles, Ambient Backgrounds, Version History ===
  app.get('/api/media/:id/editor-settings', (req, res) => {
    try {
      res.json(getMediaEditorAdjustments(Number(req.params.id)));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/media/:id/editor-settings', (req, res) => {
    if (!requireOperator(req, res, 'manage_inputs')) return;
    try {
      res.json(saveMediaEditorAdjustments(Number(req.params.id), req.body || {}));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/:id/trim', async (req, res) => {
    if (!requireOperator(req, res, 'manage_inputs')) return;
    try {
      const result = await trimMediaVideo({
        mediaId: Number(req.params.id),
        startSec: Number(req.body?.startSec ?? 0),
        endSec: Number(req.body?.endSec ?? 10),
        title: req.body?.title ? String(req.body.title) : undefined,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/:id/convert', async (req, res) => {
    if (!requireOperator(req, res, 'manage_inputs')) return;
    try {
      const result = await convertMediaFormat({
        mediaId: Number(req.params.id),
        targetFormat: String(req.body?.targetFormat || 'mp4') as 'mp4' | 'webm' | 'mp3' | 'wav',
        title: req.body?.title ? String(req.body.title) : undefined,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/:id/subtitles', (req, res) => {
    try {
      res.json(getMediaSubtitles(Number(req.params.id)));
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.put('/api/media/:id/subtitles', (req, res) => {
    if (!requireOperator(req, res, 'manage_inputs')) return;
    try {
      const cues = Array.isArray(req.body?.cues) ? req.body.cues : [];
      res.json(saveMediaSubtitles(Number(req.params.id), cues));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/:id/subtitles/export.vtt', (req, res) => {
    try {
      const id = Number(req.params.id);
      const data = getMediaSubtitles(id);
      if (!data.vtt) {
        res.status(404).json({ error: 'No subtitles attached to this media item' });
        return;
      }
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="media_${id}_subtitles.vtt"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(data.vtt);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/:id/subtitles/auto-generate', async (req, res) => {
    if (!requireOperator(req, res, 'manage_inputs')) return;
    try {
      const rawLang = String(req.body?.languageHint || 'auto').trim().toLowerCase();
      const languageHint = rawLang === 'ar' || rawLang === 'en' ? rawLang : 'auto';
      const result = await attachAutoSubtitlesToMedia({
        mediaId: Number(req.params.id),
        text: req.body?.text !== undefined ? String(req.body.text) : '',
        languageHint,
        totalDurationSec: req.body?.totalDurationSec ? Number(req.body.totalDurationSec) : undefined,
      });
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof OfflinePolicyViolationError) {
        res.status(400).json({
          error: err.messageEn,
          errorAr: err.messageAr,
          code: err.code,
        });
        return;
      }
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/backgrounds/ambient', (_req, res) => {
    res.json({
      presets: AMBIENT_BACKGROUND_PRESETS,
      active: getActiveAmbientBackground(),
    });
  });

  app.put('/api/backgrounds/ambient', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const result = setActiveAmbientBackground(req.body || {});
      broadcastVisualSync({ ambientBackground: result });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/versions', (req, res) => {
    const entityType = req.query.entityType ? String(req.query.entityType) : undefined;
    const entityId = req.query.entityId ? Number(req.query.entityId) : undefined;
    res.json(listContentVersions(entityType, entityId));
  });

  app.get('/api/versions/:id', (req, res) => {
    try {
      res.json(getContentVersionDetail(Number(req.params.id)));
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.post('/api/versions', (req, res) => {
    if (!requireOperator(req, res, 'manage_inputs')) return;
    try {
      const row = recordContentVersion({
        entityType: String(req.body?.entityType || 'note') as 'hymn' | 'announcement' | 'note',
        entityId: Number(req.body?.entityId || 0),
        title: req.body?.title ? String(req.body.title) : undefined,
        snapshot: req.body?.snapshot,
        captureCurrent: Boolean(req.body?.captureCurrent),
        note: req.body?.note ? String(req.body.note) : '',
      });
      res.status(201).json(row);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/versions/:id/restore', (req, res) => {
    if (!requireOperator(req, res, 'manage_inputs')) return;
    try {
      res.json(restoreContentVersion(Number(req.params.id)));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/versions/:id', (req, res) => {
    if (!requireOperator(req, res, 'manage_inputs')) return;
    res.json({ deleted: deleteContentVersion(Number(req.params.id)) });
  });

  // === GROUP 5: Congregation Interaction (/audience public + operator console) ===
  app.get('/api/congregation/public/state', async (req, res) => {
    try {
      const tokenCheck = validateAudienceQrToken(req.query.token ? String(req.query.token) : undefined);
      if (!tokenCheck.valid) {
        res.status(401).json({
          error:
            tokenCheck.reason === 'expired'
              ? 'Audience QR link has expired. Please scan the latest QR code.'
              : 'Audience QR link was rotated or is invalid. Please scan the latest QR code.',
          code: 'QR_TOKEN_INVALID',
        });
        return;
      }
      const pubState = getProjectorSafeState();
      const activePoll = listPolls().find((p) => p.status === 'active') || null;
      const activeQuiz = listQuizzes({ hideAnswerForActive: true }).find((q) => q.status === 'active' || q.status === 'revealed') || null;
      const qr = await buildAudienceQrPayload(getBaseUrl(req));
      const curSlide = pubState.slides[pubState.currentSlideIndex] || null;
      res.json({
        audienceUrl: qr.audienceUrl,
        expiresAt: qr.expiresAt,
        isPresenting: pubState.isPresenting && !pubState.isBlackScreen && !pubState.isBlankScreen,
        activeTitle: pubState.activeTitle,
        currentSlide: curSlide
          ? {
              title: curSlide.title,
              subtitle: curSlide.subtitle || '',
              body: curSlide.body,
              secondaryBody: curSlide.secondaryBody || '',
              reference: curSlide.reference || '',
              direction: curSlide.direction || 'rtl',
            }
          : null,
        activePoll,
        activeQuiz,
        ambientBackground: getActiveAmbientBackground(),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/congregation/qr', async (req, res) => {
    const session = getStudioSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Valid server-issued studio session required' });
      return;
    }
    try {
      res.json(await buildAudienceQrPayload(getBaseUrl(req)));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/congregation/qr/regenerate', async (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      rotateAudienceQrToken();
      res.json(await buildAudienceQrPayload(getBaseUrl(req)));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  const qaCooldown = createSlidingWindowRateLimiter({ maxRequests: 1, windowMs: 5_000 });

  app.post('/api/congregation/public/polls/:id/vote', (req, res) => {
    if (getSetting('interaction_enabled', '1') === '0') {
      res.status(403).json({ error: 'Live interaction is currently disabled for this service.' });
      return;
    }
    const ip = getTrustedClientIp(req);
    if (!publicLimiter(`poll:${ip}`).allowed) {
      res.status(429).json({ error: 'Too many requests, please wait a moment.' });
      return;
    }
    try {
      const poll = submitPollVote(
        Number(req.params.id),
        Number(req.body?.optionIndex),
        String(req.body?.voterKey || ip)
      );
      res.json(poll);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/congregation/public/questions', (req, res) => {
    if (getSetting('interaction_enabled', '1') === '0') {
      res.status(403).json({ error: 'Live interaction is currently disabled for this service.' });
      return;
    }
    const qText = String(req.body?.questionText || '').trim();
    if (!qText) {
      res.status(400).json({ error: 'Question text is required.' });
      return;
    }
    const ip = getTrustedClientIp(req);
    if (!publicLimiter(`q:${ip}`).allowed || !qaCooldown(`qcd:${ip}`).allowed) {
      res.status(429).json({ error: 'Please wait a few seconds before submitting another question.' });
      return;
    }
    try {
      res.status(201).json(
        submitQuestion({
          authorLabel: req.body?.authorLabel ? String(req.body.authorLabel) : undefined,
          questionText: String(req.body?.questionText || ''),
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/congregation/public/quizzes/:id/answer', (req, res) => {
    if (getSetting('interaction_enabled', '1') === '0') {
      res.status(403).json({ error: 'Live interaction is currently disabled for this service.' });
      return;
    }
    const ip = getTrustedClientIp(req);
    if (!publicLimiter(`quiz:${ip}`).allowed) {
      res.status(429).json({ error: 'Too many requests, please wait a moment.' });
      return;
    }
    try {
      res.json(
        submitQuizAnswer(
          Number(req.params.id),
          Number(req.body?.optionIndex),
          String(req.body?.participantKey || ip)
        )
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Operator Poll/Q&A/Quiz management (protected by automatic session + CSRF)
  app.get('/api/congregation/polls', (_req, res) => res.json(listPolls()));
  app.post('/api/congregation/polls', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      res.status(201).json(createPoll({ question: req.body?.question, options: req.body?.options }));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
  app.patch('/api/congregation/polls/:id/status', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const updated = setPollStatus(Number(req.params.id), req.body?.status);
      if (!updated) return res.status(404).json({ error: 'Poll not found' });
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
  app.delete('/api/congregation/polls/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    res.json({ deleted: deletePoll(Number(req.params.id)) });
  });
  app.post('/api/congregation/polls/:id/present', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    const poll = getPollById(Number(req.params.id));
    if (!poll) return res.status(404).json({ error: 'Poll not found' });
    const slide = buildPollResponseSlide(poll);
    presentCustomSlide({ ...slide, sourceTrigger: 'congregation-poll' });
    res.json({ ok: true, slide });
  });

  app.get('/api/congregation/questions', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    res.json(listQuestions(req.query.status ? String(req.query.status) : undefined));
  });
  app.patch('/api/congregation/questions/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const updated = moderateQuestion(Number(req.params.id), req.body?.status);
      if (!updated) return res.status(404).json({ error: 'Question not found' });
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
  app.post('/api/congregation/questions/:id/present', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    const q = listQuestions().find((item) => item.id === Number(req.params.id));
    if (!q) return res.status(404).json({ error: 'Question not found' });
    if (q.status === 'pending' || q.status === 'dismissed') {
      res.status(400).json({ error: 'Approve question before presenting to the congregation' });
      return;
    }
    const slide = {
      title: 'سؤال من الجماعة · Congregation Question',
      subtitle: q.author_label,
      body: q.question_text,
      reference: 'Churchly Q&A',
    };
    presentCustomSlide({ ...slide, sourceTrigger: 'congregation-question' });
    moderateQuestion(q.id, 'answered');
    res.json({ ok: true, slide });
  });

  app.get('/api/congregation/quizzes', (_req, res) => res.json(listQuizzes()));
  app.post('/api/congregation/quizzes', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      res.status(201).json(createQuiz(req.body || {}));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
  app.patch('/api/congregation/quizzes/:id/status', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const updated = setQuizStatus(Number(req.params.id), req.body?.status);
      if (!updated) return res.status(404).json({ error: 'Quiz not found' });
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
  app.delete('/api/congregation/quizzes/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    res.json({ deleted: deleteQuiz(Number(req.params.id)) });
  });
  app.post('/api/congregation/quizzes/:id/present', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    const quiz = listQuizzes().find((q) => q.id === Number(req.params.id));
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    const slide = buildQuizResponseSlide(quiz);
    presentCustomSlide({ ...slide, sourceTrigger: 'congregation-quiz' });
    setQuizStatus(quiz.id, 'revealed');
    res.json({ ok: true, slide });
  });

  // === GROUP 6: Stage Announcements (strictly isolated from /present!) ===
  app.get('/api/stage/announcements', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    const activeOnly = req.query.all !== 'true';
    res.json(listStageAnnouncements(activeOnly));
  });
  app.post('/api/stage/announcements', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      res.status(201).json(createStageAnnouncement(req.body || {}));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
  app.post('/api/stage/announcements/:id/dismiss', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    res.json({ ok: dismissStageAnnouncement(Number(req.params.id)) });
  });
  app.patch('/api/stage/announcements/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const updated = updateStageAnnouncement(Number(req.params.id), {
        message: req.body?.message,
        priority: req.body?.priority,
        active: req.body?.active,
      });
      if (!updated) return res.status(404).json({ error: 'Stage announcement not found' });
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
  app.delete('/api/stage/announcements/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    res.json({ deleted: deleteStageAnnouncement(Number(req.params.id)) });
  });

  // === GROUP 7: Enhanced Notes Library Search & Organization ===
  app.get('/api/notes/library', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    res.json(
      searchNotesLibrary({
        q: req.query.q ? String(req.query.q) : undefined,
        category: req.query.category ? String(req.query.category) : undefined,
        pinnedOnly: req.query.pinned === 'true',
      })
    );
  });
  app.post('/api/notes/library', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const saved = saveEnhancedNote({
        id: req.body?.id ? Number(req.body.id) : undefined,
        title: req.body?.title ? String(req.body.title) : '',
        noteText: String(req.body?.noteText || ''),
        category: req.body?.category ? String(req.body.category) : 'general',
        tags: Array.isArray(req.body?.tags) ? req.body.tags : [],
        isPinned: Boolean(req.body?.isPinned),
      });
      res.status(req.body?.id ? 200 : 201).json(saved);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // === GROUP 8: Display Calibration, Display Profiles, Hardware Profiles, Offline Manifest, Perf ===
  app.get('/api/displays/calibration', (_req, res) => res.json(getDisplayCalibration()));
  app.put('/api/displays/calibration', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    const saved = saveDisplayCalibration(req.body || {});
    broadcastVisualSync({ calibration: saved });
    res.json(saved);
  });

  app.get('/api/displays/profiles', (_req, res) => res.json(listDisplayProfiles()));
  app.post('/api/displays/profiles', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      res.status(201).json(createDisplayProfile(req.body || {}));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
  app.put('/api/displays/profiles/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const updated = updateDisplayProfile(Number(req.params.id), req.body || {});
      if (!updated) return res.status(404).json({ error: 'Display profile not found' });
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
  app.delete('/api/displays/profiles/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    res.json({ deleted: deleteDisplayProfile(Number(req.params.id)) });
  });

  app.get('/api/devices/profiles', (_req, res) => res.json(listHardwareDeviceProfiles()));
  app.post('/api/devices/profiles', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      res.status(201).json(createHardwareDeviceProfile(req.body || {}));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
  app.put('/api/devices/profiles/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const updated = updateHardwareDeviceProfile(Number(req.params.id), req.body || {});
      if (!updated) return res.status(404).json({ error: 'Device profile not found' });
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });
  app.delete('/api/devices/profiles/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    res.json({ deleted: deleteHardwareDeviceProfile(Number(req.params.id)) });
  });

  app.get('/api/offline/manifest', async (_req, res) => {
    try {
      if (isCloudSqlActive()) {
        res.json(await buildCloudOfflineSyncManifest());
        return;
      }
      res.json(buildOfflineSyncManifest());
    } catch (err) {
      res.status(503).json({ error: (err as Error).message });
    }
  });

  app.get('/api/system/performance', (_req, res) => {
    try {
      res.json(getPerformanceMetricsSnapshot());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });
}

// © 2026 Jonathan. All Rights Reserved.
// Express routes for the Churchly Master Ecosystem Expansion:
// - Feature #1: /api/service-plans/:id/readiness
// - Feature #2: /api/connect/* (public sanitized) + /api/studio/connect/* (CSRF-protected operator)
// - Feature #4: /api/lyrics/auto-split
// - Feature #7: /api/bible/highlights & /api/bible/study-collections
// - Feature #8: /api/media/:id/subtitles/export.srt & /api/subtitles/settings
// - Feature #9: /api/congregation/interaction-settings
// - Feature #10: /api/media/health-scan
// - Feature #11: /api/rooms/* (multi-room & campus control with isolated outputs)
// - Feature #12: /api/ecosystem/sync/status & idempotency guard
// - Feature #13: /api/ecosystem/templates/* (validated safe import/export)
import type express from 'express';
import {
  addStudyCollectionItem,
  checkIdempotencyKey,
  computeServicePlanReadiness,
  createChurchRoom,
  createConnectNotification,
  createEcosystemTemplate,
  createStudyCollection,
  deleteChurchRoom,
  deleteConnectPublication,
  deleteEcosystemTemplate,
  deleteStudyCollection,
  deleteStudyCollectionItem,
  deleteVerseHighlight,
  exportEcosystemTemplateBundle,
  getChurchRoomBySlug,
  getConnectPublicFeed,
  getConnectStudioOverview,
  getMediaSubtitlesSrt,
  getSubtitleDisplaySettings,
  importEcosystemTemplateBundle,
  listChurchRooms,
  listEcosystemTemplates,
  listRoomSyncLogs,
  listStudyCollections,
  listVerseHighlights,
  pushContentToRoom,
  recordIdempotencyKey,
  recordRoomHeartbeat,
  saveConnectMemberProfile,
  scanMediaLibraryHealth,
  setConnectPublicationVisibility,
  splitLyricsIntoSlides,
  updateChurchRoom,
  updateConnectPublication,
  updateEcosystemTemplate,
  updateSubtitleDisplaySettings,
  upsertConnectPublication,
  upsertVerseHighlight,
  validateRoomSocketParam,
} from './ecosystemService';
import { broadcastVisualSync, getProjectorSafeState, getSetting, updateSettings } from './presentationState';
import { createSlidingWindowRateLimiter } from './mediaImport/safeNetwork';
import { checkBroadcastPermission } from './studioService';
import {
  getStudioSessionFromRequest,
  getTrustedClientIp,
  verifyCsrfForMutation,
} from './studioSessionService';
import type { BroadcastPermissionAction } from '../src/shared/studioTypes';

const connectPublicLimiter = createSlidingWindowRateLimiter({ maxRequests: 60, windowMs: 60_000 });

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

function requireOperatorRead(req: express.Request, res: express.Response): boolean {
  const session = getStudioSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Valid server-issued studio session required' });
    return false;
  }
  if (session.role === 'viewer') {
    res.status(403).json({ error: 'Read-only viewer session cannot access studio controls' });
    return false;
  }
  return true;
}

export interface EcosystemRouteContext {
  getConnectedClientsSummary?: () => { total: number; byRole: Record<string, number>; byRoom: Record<string, number> };
  broadcastRoomState?: (slug: string, payload: unknown) => void;
  onRoomSyncModeChanged?: (slug: string, syncMode: 'independent' | 'mirror_primary', roomState?: unknown) => void;
  onRoomDeleted?: (slug: string) => void;
}

export function registerEcosystemRoutes(app: express.Application, ctx?: EcosystemRouteContext): void {
  // === Idempotency guard for operator POST/PUT requests carrying x-idempotency-key ===
  // Security: scoped by method + path + authenticated session ID (never replays operator data to unauthenticated callers)
  app.use('/api', (req, res, next) => {
    const method = req.method.toUpperCase();
    if (method !== 'POST' && method !== 'PUT') return next();
    const rawKey = String(req.headers['x-idempotency-key'] || '').trim();
    if (!rawKey || rawKey.length < 8) return next();
    const session = getStudioSessionFromRequest(req);
    if (!session) return next(); // Let route's auth guard enforce 401 without reading/poisoning idempotency store
    const scopedKey = `${method}:${req.originalUrl.split('?')[0]}:${session.idHash.slice(0, 16)}:${rawKey.slice(0, 80)}`;
    const hit = checkIdempotencyKey(scopedKey);
    if (hit) {
      res.setHeader('x-idempotency-replayed', '1');
      res.status(hit.statusCode).json(hit.body);
      return;
    }
    const origJson = res.json.bind(res);
    res.json = (body: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        recordIdempotencyKey(scopedKey, req.originalUrl, res.statusCode, body);
      }
      return origJson(body);
    };
    next();
  });

  // === FEATURE #1: Service Plan Readiness & Missing Media Check ===
  app.get('/api/service-plans/:id/readiness', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid service plan ID' });
      return;
    }
    const report = computeServicePlanReadiness(id);
    if (!report) {
      res.status(404).json({ error: 'Service plan not found' });
      return;
    }
    res.json(report);
  });

  // === FEATURE #2: Churchly Connect (Public Sanitized Companion) ===
  app.get('/api/connect/public/feed', (req, res) => {
    const ip = getTrustedClientIp(req);
    if (!connectPublicLimiter(`feed:${ip}`).allowed) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    try {
      res.json(getConnectPublicFeed());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/connect/public/profile', (req, res) => {
    const ip = getTrustedClientIp(req);
    if (!connectPublicLimiter(`prof:${ip}`).allowed) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    try {
      const profile = saveConnectMemberProfile({
        deviceKey: String(req.body?.deviceKey || ''),
        displayName: req.body?.displayName,
        preferredLang: req.body?.preferredLang,
        notificationsConsent: Boolean(req.body?.notificationsConsent),
      });
      res.json({ ok: true, profile });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Studio Connect Publishing Controls (strictly protected with session + CSRF)
  app.get('/api/studio/connect/overview', (req, res) => {
    if (!requireOperatorRead(req, res)) return;
    res.json(getConnectStudioOverview());
  });

  app.put('/api/studio/connect/settings', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    const patch: Record<string, string> = {};
    if (typeof req.body?.shareCalendar === 'boolean') {
      patch.connect_share_calendar = req.body.shareCalendar ? '1' : '0';
    }
    if (typeof req.body?.churchName === 'string' && req.body.churchName.trim()) {
      patch.church_name = req.body.churchName.trim().slice(0, 120);
    }
    updateSettings(patch);
    res.json({ ok: true, shareCalendar: getSetting('connect_share_calendar', '1') !== '0', churchName: getSetting('church_name', 'Churchly Sanctuary') });
  });

  app.post('/api/studio/connect/publications', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const pub = upsertConnectPublication({
        entityType: String(req.body?.entityType || ''),
        entityId: Number(req.body?.entityId || 0),
        title: req.body?.title,
        summary: req.body?.summary,
        body: req.body?.body,
        reference: req.body?.reference,
        mediaUrl: req.body?.mediaUrl,
        eventDate: req.body?.eventDate,
        isPublished: req.body?.isPublished,
      });
      res.status(201).json(pub);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/studio/connect/publications/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const updated = updateConnectPublication(Number(req.params.id), {
        title: req.body?.title,
        summary: req.body?.summary,
        body: req.body?.body,
        reference: req.body?.reference,
        mediaUrl: req.body?.mediaUrl,
        eventDate: req.body?.eventDate,
        isPublished: typeof req.body?.isPublished === 'boolean' ? req.body.isPublished : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Publication not found' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/studio/connect/publications/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    const updated = setConnectPublicationVisibility(Number(req.params.id), Boolean(req.body?.isPublished));
    if (!updated) {
      res.status(404).json({ error: 'Publication not found' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/studio/connect/publications/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    const deleted = deleteConnectPublication(Number(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'Publication not found' });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/studio/connect/notifications', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      res.status(201).json(
        createConnectNotification({
          title: String(req.body?.title || ''),
          body: String(req.body?.body || ''),
          channel: req.body?.channel,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // === FEATURE #4: Smart Lyric Slide Auto-Splitter ===
  app.post('/api/lyrics/auto-split', (req, res) => {
    const rawLyrics = String(req.body?.lyrics || '');
    const maxLines = Number(req.body?.maxLinesPerSlide || 4);
    const slides = splitLyricsIntoSlides(rawLyrics, maxLines);
    res.json({ slides, count: slides.length, maxLinesPerSlide: Math.max(1, Math.min(8, Math.floor(maxLines || 4))) });
  });

  // === FEATURE #7: Bible Study Verse Highlights & Study Collections ===
  app.get('/api/bible/highlights', (req, res) => {
    res.json(
      listVerseHighlights({
        translation: req.query.translation ? String(req.query.translation) : undefined,
        bookCode: req.query.bookCode ? String(req.query.bookCode) : undefined,
        chapter: req.query.chapter ? Number(req.query.chapter) : undefined,
      })
    );
  });

  app.post('/api/bible/highlights', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const saved = upsertVerseHighlight({
        translation: req.body?.translation,
        bookCode: String(req.body?.bookCode || ''),
        chapter: Number(req.body?.chapter || 1),
        verse: Number(req.body?.verse || 1),
        color: req.body?.color,
        note: req.body?.note,
      });
      res.status(201).json(saved);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/bible/highlights/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    res.json({ deleted: deleteVerseHighlight(Number(req.params.id)) });
  });

  app.get('/api/bible/study-collections', (_req, res) => {
    res.json(listStudyCollections());
  });

  app.post('/api/bible/study-collections', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      res.status(201).json(
        createStudyCollection({
          name: String(req.body?.name || ''),
          topic: req.body?.topic,
          description: req.body?.description,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/bible/study-collections/:id/items', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      res.status(201).json(
        addStudyCollectionItem({
          collectionId: Number(req.params.id),
          translation: req.body?.translation,
          bookCode: String(req.body?.bookCode || ''),
          chapter: Number(req.body?.chapter || 1),
          verseStart: Number(req.body?.verseStart || 1),
          verseEnd: req.body?.verseEnd ? Number(req.body.verseEnd) : undefined,
          verseText: req.body?.verseText,
          studyNote: req.body?.studyNote,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/bible/study-collections/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    res.json({ deleted: deleteStudyCollection(Number(req.params.id)) });
  });

  app.delete('/api/bible/study-collections/items/:itemId', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    res.json({ deleted: deleteStudyCollectionItem(Number(req.params.itemId)) });
  });

  // === FEATURE #8: SRT Export & Subtitle Display / Output Routing ===
  app.get('/api/media/:id/subtitles/export.srt', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid media ID' });
      return;
    }
    let srt = '';
    try {
      srt = getMediaSubtitlesSrt(id);
    } catch {
      res.status(404).json({ error: 'Media item or subtitles not found' });
      return;
    }
    if (!srt) {
      res.status(404).json({ error: 'No subtitles attached to this media item' });
      return;
    }
    res.setHeader('Content-Type', 'application/x-subrip; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="churchly-media-${id}.srt"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(srt);
  });

  app.get('/api/subtitles/settings', (_req, res) => {
    res.json(getSubtitleDisplaySettings());
  });

  app.put('/api/subtitles/settings', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    const saved = updateSubtitleDisplaySettings(req.body || {});
    broadcastVisualSync({ subtitleSettings: saved });
    res.json(saved);
  });

  // === FEATURE #9: Live Interaction Enable/Disable Toggle ===
  app.get('/api/congregation/interaction-settings', (_req, res) => {
    res.json({
      interactionEnabled: getSetting('interaction_enabled', '1') !== '0',
    });
  });

  app.put('/api/congregation/interaction-settings', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    const enabled = req.body?.interactionEnabled !== false;
    updateSettings({ interaction_enabled: enabled ? '1' : '0' });
    res.json({ interactionEnabled: enabled });
  });

  // === FEATURE #10: Media Library Health & Duplicate Scan ===
  app.get('/api/media/health-scan', (_req, res) => {
    try {
      res.json(scanMediaLibraryHealth());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // === FEATURE #11: Multi-Room & Campus Control ===
  app.get('/api/rooms', (_req, res) => {
    res.json(listChurchRooms());
  });

  app.get('/api/rooms/logs', (_req, res) => {
    res.json(listRoomSyncLogs(30));
  });

  app.get('/api/rooms/:slug/state', (req, res) => {
    const rawSlug = String(req.params.slug || '');
    const roomCheck = validateRoomSocketParam(rawSlug);
    if (!roomCheck.ok) {
      res.status(roomCheck.code === 'ROOM_NOT_FOUND' ? 404 : 400).json({
        error: roomCheck.reason,
        code: roomCheck.code,
      });
      return;
    }
    const room = getChurchRoomBySlug(roomCheck.slug);
    if (!room) {
      res.status(404).json({ error: 'Room not found', code: 'ROOM_NOT_FOUND' });
      return;
    }
    recordRoomHeartbeat(room.slug);
    if (room.sync_mode === 'mirror_primary') {
      res.json({
        room: { slug: room.slug, name: room.name, syncMode: room.sync_mode, outputProfile: room.output_profile },
        mirroredFromPrimary: true,
        state: getProjectorSafeState(),
      });
      return;
    }
    res.json({
      room: { slug: room.slug, name: room.name, syncMode: room.sync_mode, outputProfile: room.output_profile },
      mirroredFromPrimary: false,
      state: room.state,
    });
  });

  app.post('/api/rooms', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const room = createChurchRoom({
        name: String(req.body?.name || ''),
        slug: req.body?.slug,
        location: req.body?.location,
        outputProfile: req.body?.outputProfile,
        syncMode: req.body?.syncMode,
      });
      res.status(201).json(room);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/rooms/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const updated = updateChurchRoom(Number(req.params.id), {
        name: req.body?.name,
        location: req.body?.location,
        outputProfile: req.body?.outputProfile,
        syncMode: req.body?.syncMode,
      });
      if (!updated) {
        res.status(404).json({ error: 'Room not found' });
        return;
      }
      ctx?.onRoomSyncModeChanged?.(updated.slug, updated.sync_mode, updated.state);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/rooms/:slug/push', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const room = pushContentToRoom(String(req.params.slug || ''), {
        slides: Array.isArray(req.body?.slides) ? req.body.slides : [],
        activeTitle: String(req.body?.activeTitle || ''),
        isPresenting: req.body?.isPresenting,
        isBlackScreen: req.body?.isBlackScreen,
      });
      if (!room) {
        res.status(404).json({ error: 'Room not found' });
        return;
      }
      ctx?.broadcastRoomState?.(room.slug, room.state);
      res.json(room);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/rooms/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const targetId = Number(req.params.id);
      const existing = listChurchRooms().find((r) => r.id === targetId);
      const deleted = deleteChurchRoom(targetId);
      if (!deleted) {
        res.status(404).json({ error: 'Room not found' });
        return;
      }
      if (existing) {
        ctx?.onRoomDeleted?.(existing.slug);
      }
      res.json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // === FEATURE #12: Ecosystem Sync Health Telemetry ===
  app.get('/api/ecosystem/sync/status', (_req, res) => {
    const clients = ctx?.getConnectedClientsSummary?.() || { total: 0, byRole: {}, byRoom: {} };
    const proj = getProjectorSafeState() as { syncVersion?: number; updatedAt?: string };
    const rooms = listChurchRooms();
    res.json({
      healthy: true,
      serverTime: new Date().toISOString(),
      uptimeSec: Math.round(process.uptime()),
      syncVersion: proj.syncVersion || 0,
      lastPresentationUpdate: proj.updatedAt || null,
      connectedClients: clients,
      roomsCount: rooms.length,
    });
  });

  // === FEATURE #13: Safe Unified Template Library & Import/Export ===
  app.get('/api/ecosystem/templates', (req, res) => {
    res.json(
      listEcosystemTemplates({
        kind: req.query.kind ? String(req.query.kind) : undefined,
        category: req.query.category ? String(req.query.category) : undefined,
      })
    );
  });

  app.post('/api/ecosystem/templates', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      res.status(201).json(
        createEcosystemTemplate({
          templateKind: String(req.body?.templateKind || ''),
          category: req.body?.category,
          name: String(req.body?.name || ''),
          description: req.body?.description,
          payload: req.body?.payload,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/ecosystem/templates/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const updated = updateEcosystemTemplate(Number(req.params.id), {
        category: req.body?.category,
        name: req.body?.name,
        description: req.body?.description,
        payload: req.body?.payload,
      });
      if (!updated) {
        res.status(404).json({ error: 'Template not found' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/ecosystem/templates/:id/export', (req, res) => {
    const bundle = exportEcosystemTemplateBundle(Number(req.params.id));
    if (!bundle) {
      res.status(404).json({ error: 'Template not found' });
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="churchly-template-${req.params.id}.json"`);
    res.json(bundle);
  });

  app.post('/api/ecosystem/templates/import', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    try {
      const imported = importEcosystemTemplateBundle(req.body?.bundle ?? req.body);
      res.status(201).json(imported);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/ecosystem/templates/:id', (req, res) => {
    if (!requireOperator(req, res, 'switch_scenes')) return;
    res.json({ deleted: deleteEcosystemTemplate(Number(req.params.id)) });
  });
}

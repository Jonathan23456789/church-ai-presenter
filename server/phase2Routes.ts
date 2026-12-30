// © 2026 Jonathan. All Rights Reserved.
// Phase 2 Routes: Unified Connect & Stage API, Scoped QR Management Center,
// Non-Destructive Projector QR Overlay, Unified Notes Visibility, Speaker Handoff Delivery,
// Audience Interactions + Operator Responses, Connect Identity, and Audit/Sync Telemetry.

import type express from 'express';
import {
  getSafeRequestBaseUrl,
  getStudioSessionFromRequest,
  getTrustedClientIp,
  verifyCsrfForMutation,
} from './studioSessionService';
import { createSlidingWindowRateLimiter } from './mediaImport/safeNetwork';
import {
  acknowledgeSpeakerHandoff,
  broadcastScopedEvent,
  clearProjectorQrOverlay,
  getSetting,
  getState,
  setProjectorQrOverlay,
  triggerSpeakerHandoff,
} from './presentationState';
import { deleteLiveServiceNote } from './serviceFlowService';
import { MAIN_SANCTUARY_SLUG, validateRoomSocketParam } from './ecosystemService';
import {
  QR_ACCESS_META,
  QR_ACCESS_TYPES,
  createConnectIdentitySession,
  createStagePublication,
  deleteAudienceInteraction,
  deleteStagePublication,
  getActiveQrRawTokenPayload,
  getPhase2SyncSummary,
  issueQrAccessToken,
  listAllQrAccessPayloads,
  listAudienceInteractions,
  listPhase2AuditLogs,
  listPublicPublishedResponses,
  listSpeakerHandoffMessages,
  listStagePublications,
  listUnifiedNotes,
  logPhase2Audit,
  markLatestHandoffReceived,
  recordSpeakerHandoffMessage,
  respondToAudienceInteraction,
  revokeConnectIdentityToken,
  revokeQrAccessToken,
  saveUnifiedNote,
  submitAudienceInteractionIdempotent,
  updateStagePublication,
  validateConnectIdentityToken,
  validateQrAccessToken,
} from './phase2Service';
import type { DeliveryStatus, NoteVisibility, QrAccessType } from '../src/shared/types';

function getBaseUrl(req: express.Request): string {
  return getSafeRequestBaseUrl(req, 'localhost:3000');
}

function requireStudioRead(req: express.Request, res: express.Response): boolean {
  const session = getStudioSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Studio session required', code: 'STUDIO_AUTH_REQUIRED' });
    return false;
  }
  if (session.role === 'viewer') {
    res.status(403).json({ error: 'Read-only viewer session cannot access private studio controls', code: 'STUDIO_FORBIDDEN' });
    return false;
  }
  return true;
}

function requireStudioMutation(req: express.Request, res: express.Response): boolean {
  const session = getStudioSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Studio session required', code: 'STUDIO_AUTH_REQUIRED' });
    return false;
  }
  const csrf = verifyCsrfForMutation(req, session);
  if (!csrf.ok) {
    res.status(403).json({ error: csrf.reason || 'Invalid CSRF token', code: 'CSRF_INVALID' });
    return false;
  }
  if (session.role === 'viewer') {
    res.status(403).json({ error: 'Read-only viewer session cannot perform mutations', code: 'STUDIO_FORBIDDEN' });
    return false;
  }
  return true;
}

/** Extracts a Stage-scoped QR token from query param or x-stage-qr-token header. */
function extractStageQrToken(req: express.Request): string | undefined {
  const hdr = req.headers['x-stage-qr-token'];
  if (typeof hdr === 'string' && hdr.trim()) return hdr.trim();
  const q = req.query.qr || req.query.token;
  if (typeof q === 'string' && q.trim()) return q.trim();
  return undefined;
}

/** Allows either valid non-viewer Studio session (with CSRF on mutations) OR valid non-expired non-revoked Stage QR token (never Connect audience tokens!). */
function authorizeStageReader(
  req: express.Request,
  res: express.Response,
  options?: { allowedQrTypes?: readonly ('stage_worship' | 'stage_speaker')[]; requireCsrfForStudioMutation?: boolean }
): { roleScope: 'operator' | 'worship_leader' | 'speaker'; tokenId?: string; roomSlug: string } | null {
  const rawRoomHeader = typeof req.headers['x-room-slug'] === 'string' ? req.headers['x-room-slug'] : undefined;
  const rawRoomQuery = req.query.room !== undefined ? String(req.query.room) : undefined;
  const rawRoom = rawRoomQuery !== undefined ? rawRoomQuery : rawRoomHeader;
  const requestedRoomCheck = rawRoom !== undefined ? validateRoomSocketParam(rawRoom) : null;
  if (requestedRoomCheck && !requestedRoomCheck.ok) {
    res.status(requestedRoomCheck.code === 'ROOM_NOT_FOUND' ? 404 : 400).json({
      error: requestedRoomCheck.reason,
      code: requestedRoomCheck.code,
    });
    return null;
  }
  const requestedRoomSlug = requestedRoomCheck?.ok ? requestedRoomCheck.slug : undefined;

  const studioSession = getStudioSessionFromRequest(req);
  if (studioSession) {
    if (studioSession.role === 'viewer') {
      res.status(403).json({
        error: 'Read-only viewer session cannot access private Stage controls',
        code: 'STAGE_FORBIDDEN',
      });
      return null;
    }
    if (options?.requireCsrfForStudioMutation && req.method !== 'GET' && req.method !== 'HEAD') {
      const csrf = verifyCsrfForMutation(req, studioSession);
      if (!csrf.ok) {
        res.status(403).json({ error: csrf.reason || 'Invalid CSRF token', code: 'CSRF_INVALID' });
        return null;
      }
    }
    return { roleScope: 'operator', roomSlug: requestedRoomSlug || MAIN_SANCTUARY_SLUG };
  }
  const rawQr = extractStageQrToken(req);
  if (!rawQr) {
    res.status(401).json({
      error: 'Stage access requires an authorized Studio session or a valid Stage QR link.',
      code: 'STAGE_AUTH_REQUIRED',
    });
    return null;
  }
  const allowed = options?.allowedQrTypes || ['stage_worship', 'stage_speaker'];
  const check = validateQrAccessToken(rawQr, allowed, { trackUse: true });
  if (!check.valid || !check.token) {
    const status = check.reason === 'scope_mismatch' ? 403 : 401;
    res.status(status).json({
      error:
        check.reason === 'scope_mismatch'
          ? 'Your QR token scope is not authorized for this Stage action.'
          : check.reason === 'expired'
          ? 'Stage QR link has expired. Ask the Studio operator for a new QR code.'
          : check.reason === 'revoked'
          ? 'Stage QR link has been revoked.'
          : 'Invalid Stage QR link.',
      code: `STAGE_QR_${String(check.reason || 'INVALID').toUpperCase()}`,
    });
    return null;
  }
  const tokenRoom = check.token.room_slug || MAIN_SANCTUARY_SLUG;
  if (requestedRoomSlug && tokenRoom !== requestedRoomSlug) {
    res.status(403).json({
      error: 'Stage QR token is scoped to a different room.',
      code: 'STAGE_QR_ROOM_MISMATCH',
    });
    return null;
  }
  return {
    roleScope: check.token.access_type === 'stage_worship' ? 'worship_leader' : 'speaker',
    tokenId: check.token.id,
    roomSlug: tokenRoom,
  };
}

export interface Phase2RouteContext {
  getConnectedClientsSummary?: () => { total: number; byRole: Record<string, number>; byRoom: Record<string, number> };
}

export function registerPhase2Routes(app: express.Application, ctx?: Phase2RouteContext): void {
  const qrValidateLimiter = createSlidingWindowRateLimiter({ maxRequests: 60, windowMs: 60_000 });
  const interactionLimiter = createSlidingWindowRateLimiter({ maxRequests: 12, windowMs: 60_000 });
  const identityLimiter = createSlidingWindowRateLimiter({ maxRequests: 25, windowMs: 60_000 });

  // ============================================================================
  // 1. QR MANAGEMENT CENTER (EXACTLY 3 PRIMARY ACCESS TYPES)
  // ============================================================================

  app.get('/api/phase2/qr/access-types', async (req, res) => {
    if (!requireStudioRead(req, res)) return;
    try {
      const roomSlug = String(req.query.room || 'main-sanctuary').trim().toLowerCase().slice(0, 48) || 'main-sanctuary';
      const summary = ctx?.getConnectedClientsSummary?.();
      const items = await listAllQrAccessPayloads(getBaseUrl(req), roomSlug, summary?.byRole);
      res.json({
        items,
        projectorQrOverlay: getState().projectorQrOverlay || null,
        roomSlug,
        connectedSummary: summary || { total: 0, byRole: {}, byRoom: {} },
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/phase2/qr/:accessType/regenerate', async (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    const accessType = String(req.params.accessType) as QrAccessType;
    if (!QR_ACCESS_TYPES.includes(accessType)) {
      res.status(400).json({ error: 'Invalid QR access type' });
      return;
    }
    try {
      const roomSlug = String(req.body?.roomSlug || 'main-sanctuary').trim().toLowerCase().slice(0, 48) || 'main-sanctuary';
      const ttlHours = req.body?.ttlHours ? Number(req.body.ttlHours) : undefined;
      issueQrAccessToken({
        accessType,
        roomSlug,
        ttlHours,
        label: req.body?.label ? String(req.body.label) : undefined,
        actorRole: 'operator',
      });
      const payload = await getActiveQrRawTokenPayload(getBaseUrl(req), accessType, roomSlug);
      // If this exact access type is currently displayed on projector, refresh its QR cleanly without touching slides
      const currentOverlay = getState().projectorQrOverlay;
      if (currentOverlay?.visible && currentOverlay.accessType === accessType) {
        setProjectorQrOverlay({
          ...currentOverlay,
          tokenId: payload.tokenId,
          url: payload.url,
          qrDataUrl: payload.qrDataUrl,
          updatedAt: new Date().toISOString(),
        });
      }
      broadcastScopedEvent('qr:rotated', { accessType, tokenId: payload.tokenId }, ['operator', 'remote']);
      res.json(payload);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/phase2/qr/:tokenId/revoke', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    const tokenId = String(req.params.tokenId || '').trim();
    const ok = revokeQrAccessToken(tokenId, 'operator');
    if (!ok) {
      res.status(404).json({ error: 'QR token not found or already revoked' });
      return;
    }
    const currentOverlay = getState().projectorQrOverlay;
    if (currentOverlay?.visible && currentOverlay.tokenId === tokenId) {
      clearProjectorQrOverlay();
    }
    broadcastScopedEvent('qr:revoked', { tokenId }, ['operator', 'remote', 'stage']);
    res.json({ ok: true, tokenId });
  });

  app.get('/api/phase2/qr/validate', (req, res) => {
    const ip = getTrustedClientIp(req);
    if (!qrValidateLimiter(`qrv:${ip}`).allowed) {
      res.status(429).json({ error: 'Too many validation requests' });
      return;
    }
    const rawToken = String(req.query.token || '').trim();
    const scope = String(req.query.scope || '').trim();
    const allowed: readonly QrAccessType[] | undefined =
      scope === 'stage'
        ? ['stage_worship', 'stage_speaker']
        : scope === 'stage_worship'
        ? ['stage_worship']
        : scope === 'stage_speaker'
        ? ['stage_speaker']
        : scope === 'connect' || scope === 'connect_audience'
        ? ['connect_audience']
        : undefined;

    const result = validateQrAccessToken(rawToken, allowed, { trackUse: true });
    if (!result.valid || !result.token) {
      res.status(result.reason === 'scope_mismatch' ? 403 : 401).json({
        valid: false,
        reason: result.reason || 'invalid',
      });
      return;
    }
    res.json({
      valid: true,
      accessType: result.token.access_type,
      roleScope: result.token.role_scope,
      roomSlug: result.token.room_slug,
      expiresAt: result.token.expires_at,
      label: result.token.label,
    });
  });

  // ============================================================================
  // 2. PROJECTOR QR DISPLAY (NON-DESTRUCTIVE OVERLAY ON /present)
  // ============================================================================

  app.post('/api/phase2/projector-qr/show', async (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    const accessType = String(req.body?.accessType || 'connect_audience') as QrAccessType;
    if (!QR_ACCESS_TYPES.includes(accessType)) {
      res.status(400).json({ error: 'Invalid QR access type' });
      return;
    }
    try {
      const roomSlug = String(req.body?.roomSlug || 'main-sanctuary').trim().toLowerCase().slice(0, 48) || 'main-sanctuary';
      const payload = await getActiveQrRawTokenPayload(getBaseUrl(req), accessType, roomSlug);
      const meta = QR_ACCESS_META[accessType];
      const overlay = {
        visible: true,
        accessType,
        tokenId: payload.tokenId,
        url: payload.url,
        qrDataUrl: payload.qrDataUrl,
        title: String(req.body?.title || meta.labelEn).trim().slice(0, 120),
        instruction: String(
          req.body?.instruction ||
            (accessType === 'connect_audience'
              ? 'Scan to open Churchly Connect on your phone'
              : 'Private team QR — scan for authorized Stage view')
        )
          .trim()
          .slice(0, 180),
        serviceTitle: String(req.body?.serviceTitle || getState().stageDisplay?.activeServiceTitle || '')
          .trim()
          .slice(0, 120),
        updatedAt: new Date().toISOString(),
      };
      setProjectorQrOverlay(overlay);
      logPhase2Audit({
        action: 'projector_qr_shown',
        targetType: 'projector_overlay',
        targetId: accessType,
        destination: 'projector',
        status: 'visible',
      });
      res.json({ ok: true, overlay });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/phase2/projector-qr/hide', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    clearProjectorQrOverlay();
    logPhase2Audit({
      action: 'projector_qr_hidden',
      targetType: 'projector_overlay',
      targetId: 'overlay',
      destination: 'projector',
      status: 'hidden',
    });
    res.json({ ok: true, overlay: null });
  });

  // ============================================================================
  // 3. STAGE PUBLISHING WORKSPACE (STRICTLY PRIVATE — SERVER-ENFORCED AUTH)
  // ============================================================================

  app.get('/api/phase2/stage/publications', (req, res) => {
    const auth = authorizeStageReader(req, res);
    if (!auth) return;
    if (auth.roomSlug !== MAIN_SANCTUARY_SLUG) {
      res.json({
        roleScope: auth.roleScope,
        visibility: 'private_stage',
        roomSlug: auth.roomSlug,
        roomIsolated: true,
        publications: [],
      });
      return;
    }
    const status = req.query.status ? String(req.query.status) : auth.roleScope === 'operator' ? undefined : 'published';
    const roleScope =
      auth.roleScope === 'operator'
        ? undefined
        : auth.roleScope === 'worship_leader'
        ? 'worship_leader'
        : 'speaker';
    res.json({
      roleScope: auth.roleScope,
      visibility: 'private_stage',
      roomSlug: MAIN_SANCTUARY_SLUG,
      roomIsolated: false,
      publications: listStagePublications({ status, roleScope }),
    });
  });

  app.post('/api/phase2/stage/publications', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      const created = createStagePublication({
        entityType: req.body?.entityType,
        title: String(req.body?.title || ''),
        summary: req.body?.summary,
        body: req.body?.body,
        speakerName: req.body?.speakerName,
        targetRole: req.body?.targetRole,
        status: req.body?.status,
      });
      broadcastScopedEvent('stage:publications_updated', { id: created.id, action: 'create' }, ['operator', 'remote', 'stage']);
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/phase2/stage/publications/:id', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      const updated = updateStagePublication(Number(req.params.id), {
        title: req.body?.title,
        summary: req.body?.summary,
        body: req.body?.body,
        speakerName: req.body?.speakerName,
        targetRole: req.body?.targetRole,
        status: req.body?.status,
        deliveryStatus: req.body?.deliveryStatus as DeliveryStatus | undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Stage publication not found' });
        return;
      }
      broadcastScopedEvent('stage:publications_updated', { id: updated.id, action: 'update' }, ['operator', 'remote', 'stage']);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/phase2/stage/publications/:id', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    const deleted = deleteStagePublication(Number(req.params.id));
    broadcastScopedEvent('stage:publications_updated', { id: Number(req.params.id), action: 'delete' }, ['operator', 'remote', 'stage']);
    res.json({ deleted });
  });

  // ============================================================================
  // 4. UNIFIED NOTES SYSTEM (EXPLICIT VISIBILITY, NO AUTO-PUBLIC LEAK)
  // ============================================================================

  app.get('/api/phase2/notes', (req, res) => {
    const auth = authorizeStageReader(req, res);
    if (!auth) return;
    const visibility = req.query.visibility ? (String(req.query.visibility) as NoteVisibility | 'all' | 'stage_only') : undefined;
    const servicePlanId = req.query.servicePlanId ? Number(req.query.servicePlanId) : undefined;
    const q = req.query.q ? String(req.query.q) : undefined;
    const notes = listUnifiedNotes({
      visibility,
      servicePlanId,
      q,
      roleScope: auth.roleScope,
    });
    res.json({ roleScope: auth.roleScope, notes });
  });

  app.post('/api/phase2/notes', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      const saved = saveUnifiedNote({
        id: req.body?.id ? Number(req.body.id) : undefined,
        service_plan_id: req.body?.service_plan_id ? Number(req.body.service_plan_id) : null,
        segment_id: req.body?.segment_id ? String(req.body.segment_id) : '',
        segment_title: req.body?.segment_title ? String(req.body.segment_title) : '',
        service_section_id: req.body?.service_section_id ? String(req.body.service_section_id) : '',
        note_text: String(req.body?.note_text ?? ''),
        timestamp_sec: typeof req.body?.timestamp_sec === 'number' ? req.body.timestamp_sec : 0,
        visibility: req.body?.visibility as NoteVisibility | undefined,
        category: req.body?.category ? String(req.body.category) : undefined,
        actorRole: 'operator',
      });
      broadcastScopedEvent('notes:updated', { id: saved.id, visibility: saved.visibility }, ['operator', 'remote', 'stage']);
      if (saved.visibility === 'public_approved') {
        broadcastScopedEvent('connect:updated', { source: 'note' }, ['operator', 'audience']);
      }
      res.status(req.body?.id ? 200 : 201).json(saved);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/phase2/notes/:id', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    const deleted = deleteLiveServiceNote(Number(req.params.id));
    broadcastScopedEvent('notes:updated', { id: Number(req.params.id), action: 'delete' }, ['operator', 'remote', 'stage']);
    res.json({ ok: deleted });
  });

  // Public read-only endpoint strictly limited to EXPLICITLY public_approved notes
  app.get('/api/phase2/connect/public/notes', (_req, res) => {
    res.json({
      notes: listUnifiedNotes({ roleScope: 'audience' }).map((n) => ({
        id: n.id,
        segment_title: n.segment_title,
        note_text: n.note_text,
        updated_at: n.updated_at,
      })),
    });
  });

  // ============================================================================
  // 5. SPEAKER HANDOFF INTEGRATED IN STAGE MESSAGES
  // ============================================================================

  app.get('/api/phase2/stage/handoff/status', (req, res) => {
    const auth = authorizeStageReader(req, res);
    if (!auth) return;
    if (auth.roomSlug !== MAIN_SANCTUARY_SLUG) {
      res.json({
        roomSlug: auth.roomSlug,
        roomIsolated: true,
        handoff: null,
        history: [],
      });
      return;
    }
    res.json({
      roomSlug: MAIN_SANCTUARY_SLUG,
      roomIsolated: false,
      handoff: getState().speakerHandoff || null,
      history: listSpeakerHandoffMessages(25),
    });
  });

  app.post('/api/phase2/stage/handoff', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      const toSpeaker = String(req.body?.toSpeaker || '').trim();
      if (!toSpeaker) {
        res.status(400).json({ error: 'Next speaker name is required' });
        return;
      }
      const nextState = triggerSpeakerHandoff({
        fromSpeaker: req.body?.fromSpeaker ? String(req.body.fromSpeaker) : undefined,
        toSpeaker,
        segmentTitle: req.body?.segmentTitle ? String(req.body.segmentTitle) : undefined,
        message: req.body?.message ? String(req.body.message) : undefined,
      });
      const record = recordSpeakerHandoffMessage({
        id: nextState.speakerHandoff?.activeHandoff?.id,
        fromSpeaker: req.body?.fromSpeaker ? String(req.body.fromSpeaker) : nextState.speakerHandoff?.currentSpeaker,
        toSpeaker,
        segmentTitle: req.body?.segmentTitle ? String(req.body.segmentTitle) : nextState.speakerHandoff?.nextSegmentTitle,
        message: req.body?.message ? String(req.body.message) : '',
        serviceContext: String(req.body?.serviceContext || nextState.stageDisplay?.activeServiceTitle || ''),
        deliveryStatus: 'published',
      });
      broadcastScopedEvent('stage:handoff_updated', { record, handoff: nextState.speakerHandoff }, ['operator', 'remote', 'stage']);
      res.status(201).json({ handoff: nextState.speakerHandoff, record });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/phase2/stage/handoff/ack', (req, res) => {
    const auth = authorizeStageReader(req, res, {
      allowedQrTypes: ['stage_speaker'],
      requireCsrfForStudioMutation: true,
    });
    if (!auth) return;
    const bodyRoom = req.body?.roomSlug !== undefined ? String(req.body.roomSlug) : undefined;
    if (auth.roomSlug !== MAIN_SANCTUARY_SLUG || (bodyRoom !== undefined && bodyRoom !== MAIN_SANCTUARY_SLUG)) {
      res.status(403).json({
        error: 'Secondary room clients cannot acknowledge Main Sanctuary speaker handoffs.',
        code: 'STAGE_ROOM_ISOLATED',
      });
      return;
    }
    const nextState = acknowledgeSpeakerHandoff();
    const updatedRecord = markLatestHandoffReceived();
    broadcastScopedEvent('stage:handoff_updated', { record: updatedRecord, handoff: nextState.speakerHandoff }, ['operator', 'remote', 'stage']);
    res.json({ handoff: nextState.speakerHandoff, record: updatedRecord });
  });

  // ============================================================================
  // 6. AUDIENCE INTERACTIONS & OPERATOR RESPONSES
  // ============================================================================

  app.get('/api/phase2/connect/interactions', (req, res) => {
    if (!requireStudioRead(req, res)) return;
    const status = req.query.status ? String(req.query.status) : undefined;
    res.json({ interactions: listAudienceInteractions(status) });
  });

  app.get('/api/phase2/connect/public/responses', (_req, res) => {
    res.json({ responses: listPublicPublishedResponses() });
  });

  app.post('/api/phase2/connect/public/interactions', (req, res) => {
    if (getSetting('interaction_enabled', '1') === '0') {
      res.status(403).json({
        error: 'Live interaction is currently disabled for this service.',
        code: 'INTERACTION_DISABLED',
      });
      return;
    }
    const ip = getTrustedClientIp(req);
    if (!interactionLimiter(`qa:${ip}`).allowed) {
      res.status(429).json({ error: 'Too many submissions. Please wait a moment before trying again.' });
      return;
    }
    try {
      const connectHdr = req.headers['x-connect-session'];
      const connectSession = typeof connectHdr === 'string' ? validateConnectIdentityToken(connectHdr) : null;
      const idempotencyKey = String(req.headers['x-idempotency-key'] || req.body?.idempotencyKey || '').trim();
      const { row, duplicate } = submitAudienceInteractionIdempotent({
        authorLabel: req.body?.authorLabel,
        questionText: String(req.body?.questionText || ''),
        idempotencyKey,
        connectSessionId: connectSession?.id,
      });
      if (!duplicate) {
        broadcastScopedEvent('interaction:updated', { id: row.id, status: row.status }, ['operator', 'remote']);
      }
      res.status(duplicate ? 200 : 201).json({
        ok: true,
        duplicate,
        interaction: row,
        deliveryStatus: 'received' as DeliveryStatus,
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/phase2/connect/interactions/:id/respond', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      const updated = respondToAudienceInteraction(Number(req.params.id), {
        responseText: req.body?.responseText,
        status: req.body?.status,
        publishToConnect: Boolean(req.body?.publishToConnect),
      });
      if (!updated) {
        res.status(404).json({ error: 'Interaction not found' });
        return;
      }
      broadcastScopedEvent('interaction:updated', { id: updated.id, status: updated.status, deliveryStatus: updated.delivery_status }, ['operator', 'remote', 'audience']);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/phase2/connect/interactions/:id', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    const deleted = deleteAudienceInteraction(Number(req.params.id));
    res.json({ deleted });
  });

  // ============================================================================
  // 7. STANDALONE CONNECT IDENTITY SESSIONS (SEPARATE FROM STUDIO)
  // ============================================================================

  app.post('/api/phase2/connect/identity/session', (req, res) => {
    const ip = getTrustedClientIp(req);
    if (!identityLimiter(`id:${ip}`).allowed) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    try {
      const session = createConnectIdentitySession({
        deviceKey: String(req.body?.deviceKey || ''),
        displayName: req.body?.displayName,
        preferredLang: req.body?.preferredLang === 'en' ? 'en' : 'ar',
        notificationsConsent: Boolean(req.body?.notificationsConsent),
        qrToken: req.body?.qrToken ? String(req.body.qrToken) : undefined,
      });
      res.status(201).json(session);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/phase2/connect/identity/me', (req, res) => {
    const hdr = req.headers['x-connect-session'];
    const raw = typeof hdr === 'string' ? hdr : '';
    const session = validateConnectIdentityToken(raw);
    if (!session) {
      res.status(401).json({ valid: false, error: 'Connect session missing, expired, or revoked' });
      return;
    }
    res.json({
      valid: true,
      role: 'audience',
      displayName: session.display_name,
      preferredLang: session.preferred_lang,
      notificationsConsent: Boolean(session.notifications_consent),
      expiresAt: session.expires_at,
    });
  });

  app.post('/api/phase2/connect/identity/revoke', (req, res) => {
    const hdr = req.headers['x-connect-session'];
    const raw = typeof hdr === 'string' ? hdr : String(req.body?.sessionToken || '');
    const revoked = revokeConnectIdentityToken(raw);
    res.json({ ok: true, revoked });
  });

  // ============================================================================
  // 8. AUDIT & SYNC STATUS (STUDIO READ ONLY)
  // ============================================================================

  app.get('/api/phase2/audit', (req, res) => {
    if (!requireStudioRead(req, res)) return;
    const limit = req.query.limit ? Number(req.query.limit) : 60;
    res.json({ logs: listPhase2AuditLogs(limit) });
  });

  app.get('/api/phase2/sync/status', (req, res) => {
    if (!requireStudioRead(req, res)) return;
    const connected = ctx?.getConnectedClientsSummary?.() || { total: 0, byRole: {}, byRoom: {} };
    res.json({
      ...getPhase2SyncSummary(),
      connected,
    });
  });
}

// © 2026 Jonathan. All Rights Reserved.
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import multer from 'multer';
import { WebSocketServer } from 'ws';
import { studioBroadcastEngine, runStudioPreflight } from './studioBroadcastEngine';
import {
  checkBroadcastPermission,
  createAudioPreset,
  createDestination,
  createGraphicsPreset,
  createScene,
  deleteAudioPreset,
  deleteDestination,
  deleteGraphicsPreset,
  deleteLogoPreset,
  deleteRecording,
  deleteScene,
  ensureStudioDirs,
  getActiveLowerThird,
  getAudioMixerState,
  getEncoderSettings,
  getLogoConfig,
  getLowerThirdQueue,
  getMultiviewConfig,
  getPreviewProgramSettings,
  getRecordingFileInfo,
  getRecordingSettings,
  getStudioLogosDir,
  getStudioStorageStats,
  listAudioPresets,
  listBroadcastRoles,
  listBroadcastSessions,
  listDestinations,
  listGraphicsPresets,
  listLogoPresets,
  listRecordings,
  listScenes,
  listStudioAuditLogs,
  recordStudioAudit,
  renameRecording,
  resolveSafeStudioPath,
  saveAudioMixerState,
  saveLogoPreset,
  saveLowerThirdQueue,
  saveRecordingChunk,
  saveUploadedLogoFile,
  updateActiveLowerThird,
  updateBroadcastRolePermissions,
  updateDestination,
  updateEncoderSettings,
  updateLogoConfig,
  updateMultiviewConfig,
  updatePreviewProgramSettings,
  updateRecordingSettings,
  updateScene,
} from './studioService';
import {
  clearSessionCookie,
  createStudioSession,
  getStudioSessionFromRequest,
  parseCookies,
  resolveAutoBootstrapPolicy,
  revokeStudioSessionToken,
  rotateStudioSession,
  sanitizeSessionResponse,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  verifyCsrfForMutation,
} from './studioSessionService';
import type { BroadcastPermissionAction, BroadcastRoleKey } from '../src/shared/studioTypes';

const logoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const chunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 64 * 1024 * 1024 },
});

const recordingTmpDir = path.join(os.tmpdir(), 'churchly-studio-recordings');
fs.mkdirSync(recordingTmpDir, { recursive: true });
const recordingUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, recordingTmpDir),
    filename: (_req, file, cb) => cb(null, `${Date.now()}_${path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_')}`),
  }),
  limits: { fileSize: 1024 * 1024 * 1024 }, // 1 GB max local recording upload
});

const VALID_ROLES = new Set<BroadcastRoleKey>(['director', 'operator', 'graphics', 'viewer']);

function requireStudioPermission(
  req: express.Request,
  res: express.Response,
  action: BroadcastPermissionAction
): { role: BroadcastRoleKey; actorName: string } | null {
  // SECURITY: Never trust client-supplied x-studio-role header.
  // Role and authority come strictly from the server-validated HttpOnly session.
  const session = getStudioSessionFromRequest(req);
  if (!session) {
    res.status(401).json({
      error: 'Valid server-issued studio session required',
      requiredPermission: action,
    });
    return null;
  }

  const csrf = verifyCsrfForMutation(req, session);
  if (!csrf.ok) {
    recordStudioAudit(session.role, session.actorName, 'CSRF_REJECTED', `${req.method} ${req.path}`);
    res.status(403).json({
      error: csrf.reason || 'CSRF verification failed',
    });
    return null;
  }

  const pin = req.headers['x-studio-pin'] ? String(req.headers['x-studio-pin']) : undefined;
  const check = checkBroadcastPermission(session.role, action, pin);
  if (!check.allowed) {
    res.status(403).json({
      error: check.reason || 'Permission denied',
      requiredPermission: action,
      role: session.role,
    });
    return null;
  }
  return { role: session.role, actorName: session.actorName };
}

export function createBroadcastWebSocketServer(): WebSocketServer {
  const broadcastWss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
  broadcastWss.on('connection', (ws, req) => {
    studioBroadcastEngine.registerClient(ws);
    ws.on('error', () => {
      studioBroadcastEngine.unregisterClient(ws);
    });
    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        const liveSession = getStudioSessionFromRequest(req);
        if (!liveSession) {
          ws.close(1008, 'Unauthorized broadcast ingest session');
          return;
        }
        const canBroadcast = checkBroadcastPermission(liveSession.role, 'control_broadcast').allowed;
        const canRecord = checkBroadcastPermission(liveSession.role, 'manage_recordings').allowed;
        if (!canBroadcast && !canRecord) {
          ws.close(1008, 'Forbidden: insufficient session permissions');
          return;
        }
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        if (buf.length > 0 && buf.length <= 16 * 1024 * 1024) {
          studioBroadcastEngine.ingestMediaChunk(buf);
        }
        return;
      }
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', health: studioBroadcastEngine.getHealth() }));
        }
      } catch {
        // ignore invalid text frame
      }
    });
    ws.on('close', () => {
      studioBroadcastEngine.unregisterClient(ws);
    });
  });
  return broadcastWss;
}

export function registerStudioRoutes(app: express.Application): void {
  ensureStudioDirs();

  // --- Automatic Server-Issued Studio Sessions (Zero Login / PIN / Password UX) ---
  app.get('/api/studio/session', (req, res) => {
    const existing = getStudioSessionFromRequest(req);
    if (existing) {
      res.json(sanitizeSessionResponse(existing));
      return;
    }
    const policy = resolveAutoBootstrapPolicy(req, 'api');
    if (!policy.allow) {
      res.status(403).json({
        authenticated: false,
        role: 'viewer',
        error: 'Untrusted origin cannot automatically bootstrap a studio session.',
      });
      return;
    }
    const { rawToken, session } = createStudioSession({
      role: policy.role,
      actorName: policy.actorName,
      userAgent: String(req.headers['user-agent'] || ''),
    });
    setSessionCookie(res, rawToken, req);
    recordStudioAudit(
      session.role,
      session.actorName,
      'SESSION_ISSUED',
      `Automatic server-issued session (${policy.trustTier})`
    );
    res.json(sanitizeSessionResponse(session));
  });

  app.post('/api/studio/session/rotate', (req, res) => {
    const session = getStudioSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Valid studio session required' });
      return;
    }
    const csrf = verifyCsrfForMutation(req, session);
    if (!csrf.ok) {
      res.status(403).json({ error: csrf.reason || 'CSRF verification failed' });
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    const rotated = rotateStudioSession(cookies[SESSION_COOKIE_NAME], String(req.headers['user-agent'] || ''));
    if (!rotated) {
      res.status(401).json({ error: 'Unable to rotate session' });
      return;
    }
    setSessionCookie(res, rotated.rawToken, req);
    recordStudioAudit(rotated.session.role, rotated.session.actorName, 'SESSION_ROTATED', 'Session ID rotated');
    res.json(sanitizeSessionResponse(rotated.session));
  });

  app.post('/api/studio/session/revoke', (req, res) => {
    const session = getStudioSessionFromRequest(req);
    if (!session) {
      clearSessionCookie(res, req);
      res.json({ ok: true, revoked: false });
      return;
    }
    const csrf = verifyCsrfForMutation(req, session);
    if (!csrf.ok) {
      res.status(403).json({ error: csrf.reason || 'CSRF verification failed' });
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    revokeStudioSessionToken(cookies[SESSION_COOKIE_NAME]);
    clearSessionCookie(res, req);
    recordStudioAudit(session.role, session.actorName, 'SESSION_REVOKED', 'Operator session ended');
    res.json({ ok: true, revoked: true });
  });

  app.get('/api/studio/overview', (_req, res) => {
    try {
      res.json({
        scenes: listScenes(),
        destinations: listDestinations(),
        logoConfig: getLogoConfig(),
        logoPresets: listLogoPresets(),
        activeLowerThird: getActiveLowerThird(),
        lowerThirdQueue: getLowerThirdQueue(),
        graphicsPresets: listGraphicsPresets(),
        encoderSettings: getEncoderSettings(),
        previewProgramSettings: getPreviewProgramSettings(),
        multiviewConfig: getMultiviewConfig(),
        recordingSettings: getRecordingSettings(),
        audioChannels: getAudioMixerState(),
        audioPresets: listAudioPresets(),
        storageStats: getStudioStorageStats(),
        recordings: listRecordings(),
        sessions: listBroadcastSessions(30),
        roles: listBroadcastRoles(),
        auditLogs: listStudioAuditLogs(40),
        health: studioBroadcastEngine.getHealth(),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/studio/health', (_req, res) => {
    res.json(studioBroadcastEngine.getHealth());
  });

  app.get('/api/studio/preflight', (_req, res) => {
    try {
      res.json(runStudioPreflight());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/studio/encoder', (req, res) => {
    const actor = requireStudioPermission(req, res, 'control_broadcast');
    if (!actor) return;
    try {
      const updated = updateEncoderSettings(req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'ENCODER_UPDATED', `${updated.resolution} @ ${updated.fps}fps ${updated.videoBitrateKbps}kbps`);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/studio/preview-program', (req, res) => {
    const actor = requireStudioPermission(req, res, 'switch_scenes');
    if (!actor) return;
    try {
      const updated = updatePreviewProgramSettings(req.body || {});
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/studio/multiview', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_inputs');
    if (!actor) return;
    try {
      const updated = updateMultiviewConfig(req.body || {});
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- Pro Audio Mixer State & Presets ---
  app.put('/api/studio/audio/state', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_inputs');
    if (!actor) return;
    try {
      const channels = Array.isArray(req.body?.channels) ? req.body.channels : [];
      res.json(saveAudioMixerState(channels));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/studio/audio/presets', (_req, res) => {
    res.json(listAudioPresets());
  });

  app.post('/api/studio/audio/presets', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_inputs');
    if (!actor) return;
    try {
      const created = createAudioPreset(req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'AUDIO_PRESET_SAVED', created.name);
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/studio/audio/presets/:id', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_inputs');
    if (!actor) return;
    try {
      deleteAudioPreset(Number(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- Scenes ---
  app.get('/api/studio/scenes', (_req, res) => {
    res.json(listScenes());
  });

  app.post('/api/studio/scenes', (req, res) => {
    const actor = requireStudioPermission(req, res, 'switch_scenes');
    if (!actor) return;
    try {
      const created = createScene(req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'SCENE_CREATED', created.name);
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/studio/scenes/:id', (req, res) => {
    const actor = requireStudioPermission(req, res, 'switch_scenes');
    if (!actor) return;
    try {
      const updated = updateScene(Number(req.params.id), req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'SCENE_UPDATED', updated.name);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/studio/scenes/:id', (req, res) => {
    const actor = requireStudioPermission(req, res, 'switch_scenes');
    if (!actor) return;
    try {
      deleteScene(Number(req.params.id));
      recordStudioAudit(actor.role, actor.actorName, 'SCENE_DELETED', `ID ${req.params.id}`);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- Logo Watermark ---
  app.post('/api/studio/logos/upload', logoUpload.single('logo'), (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_logo');
    if (!actor) return;
    try {
      if (!req.file?.buffer) {
        res.status(400).json({ error: 'Logo image file is required' });
        return;
      }
      const saved = saveUploadedLogoFile(req.file.buffer, req.file.originalname);
      recordStudioAudit(actor.role, actor.actorName, 'LOGO_UPLOADED', saved.filename);
      res.status(201).json(saved);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/studio/logos/file/:filename', (req, res) => {
    const safePath = resolveSafeStudioPath(getStudioLogosDir(), req.params.filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Logo file not found' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (path.extname(safePath).toLowerCase() === '.svg') {
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
    res.sendFile(safePath);
  });

  app.put('/api/studio/logos/config', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_logo');
    if (!actor) return;
    try {
      const updated = updateLogoConfig(req.body || {});
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/studio/logos/presets', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_logo');
    if (!actor) return;
    try {
      const preset = saveLogoPreset(req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'LOGO_PRESET_SAVED', preset.name);
      res.status(201).json(preset);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/studio/logos/presets/:id', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_logo');
    if (!actor) return;
    deleteLogoPreset(Number(req.params.id));
    res.json({ ok: true });
  });

  // --- Lower-Third Graphics ---
  app.put('/api/studio/graphics/active', (req, res) => {
    const actor = requireStudioPermission(req, res, 'edit_graphics');
    if (!actor) return;
    try {
      const updated = updateActiveLowerThird(req.body || {});
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/studio/graphics/queue', (req, res) => {
    const actor = requireStudioPermission(req, res, 'edit_graphics');
    if (!actor) return;
    const queue = Array.isArray(req.body?.queue) ? req.body.queue : [];
    res.json(saveLowerThirdQueue(queue));
  });

  app.post('/api/studio/graphics/presets', (req, res) => {
    const actor = requireStudioPermission(req, res, 'edit_graphics');
    if (!actor) return;
    try {
      const preset = createGraphicsPreset(req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'GRAPHICS_PRESET_SAVED', preset.name);
      res.status(201).json(preset);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/studio/graphics/presets/:id', (req, res) => {
    const actor = requireStudioPermission(req, res, 'edit_graphics');
    if (!actor) return;
    try {
      deleteGraphicsPreset(Number(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- Streaming Destinations (Encrypted Key Storage) ---
  app.get('/api/studio/destinations', (_req, res) => {
    res.json(listDestinations());
  });

  app.post('/api/studio/destinations', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_destinations');
    if (!actor) return;
    try {
      const created = createDestination(req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'DESTINATION_CREATED', `${created.name} (${created.platform})`);
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/studio/destinations/:id', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_destinations');
    if (!actor) return;
    try {
      const updated = updateDestination(Number(req.params.id), req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'DESTINATION_UPDATED', updated.name);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/studio/destinations/:id', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_destinations');
    if (!actor) return;
    deleteDestination(Number(req.params.id));
    recordStudioAudit(actor.role, actor.actorName, 'DESTINATION_DELETED', `ID ${req.params.id}`);
    res.json({ ok: true });
  });

  // --- Broadcast Lifecycle ---
  app.post('/api/studio/broadcast/start', (req, res) => {
    const actor = requireStudioPermission(req, res, 'control_broadcast');
    if (!actor) return;
    try {
      const title = String(req.body?.title || 'Churchly Live Worship Service');
      const hasAudio = req.body?.hasAudio !== false;
      const health = studioBroadcastEngine.startBroadcast(title, actor.actorName, { hasAudio });
      res.json(health);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/studio/broadcast/stop', (req, res) => {
    const actor = requireStudioPermission(req, res, 'control_broadcast');
    if (!actor) return;
    res.json(studioBroadcastEngine.stopBroadcast(actor.actorName));
  });

  // --- Local Recordings, Chunked Recovery & Storage ---
  app.get('/api/studio/storage', (_req, res) => {
    res.json(getStudioStorageStats());
  });

  app.put('/api/studio/recording-settings', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_recordings');
    if (!actor) return;
    try {
      const updated = updateRecordingSettings(req.body || {});
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/studio/recordings', (_req, res) => {
    res.json(listRecordings());
  });

  app.post('/api/studio/recording/start', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_recordings');
    if (!actor) return;
    try {
      const title = String(req.body?.title || `Church Service ${new Date().toISOString().slice(0, 10)}`);
      res.json(studioBroadcastEngine.startLocalRecording(title, actor.actorName));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/studio/recording/stop', async (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_recordings');
    if (!actor) return;
    try {
      const result = await studioBroadcastEngine.stopLocalRecording(actor.actorName);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/studio/recording/chunk', chunkUpload.single('chunk'), (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_recordings');
    if (!actor) return;
    try {
      if (!req.file?.buffer) {
        res.status(400).json({ error: 'Chunk binary payload is required' });
        return;
      }
      const uploadId = String(req.body?.uploadId || '');
      const chunkIndex = Number(req.body?.chunkIndex || 0);
      const saved = saveRecordingChunk(uploadId, chunkIndex, req.file.buffer);
      res.status(201).json({ ok: true, ...saved });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/studio/recording/finalize', async (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_recordings');
    if (!actor) return;
    try {
      const saved = await studioBroadcastEngine.finalizeChunkedRecording({
        uploadId: String(req.body?.uploadId || ''),
        title: String(req.body?.title || 'Church Recording'),
        durationSec: Number(req.body?.durationSec || 1),
        format: req.body?.format === 'mp4_server' ? 'mp4_server' : 'webm',
        resolution: req.body?.resolution === '1920x1080' ? '1920x1080' : '1280x720',
        fps: [24, 30, 60].includes(Number(req.body?.fps)) ? Number(req.body.fps) as 24 | 30 | 60 : 30,
        filenamePrefix: req.body?.filenamePrefix ? String(req.body.filenamePrefix) : undefined,
        recovered: Boolean(req.body?.recovered),
      });
      recordStudioAudit(actor.role, actor.actorName, 'RECORDING_SAVED', saved.filename);
      res.status(201).json(saved);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/studio/recording/upload', recordingUpload.single('recording'), async (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_recordings');
    if (!actor) {
      if (req.file?.path && fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
      }
      return;
    }
    try {
      if (!req.file?.path) {
        res.status(400).json({ error: 'Recording file is required' });
        return;
      }
      const fmt = req.body?.format === 'mp4_server' || req.body?.format === 'mp4' ? 'mp4_server' : 'webm';
      const saved = await studioBroadcastEngine.saveUploadedRecordingFile({
        tempPath: req.file.path,
        title: String(req.body?.title || 'Church Recording'),
        durationSec: Number(req.body?.durationSec || 1),
        format: fmt,
        resolution: req.body?.resolution === '1920x1080' ? '1920x1080' : '1280x720',
        fps: [24, 30, 60].includes(Number(req.body?.fps)) ? (Number(req.body.fps) as 24 | 30 | 60) : 30,
        filenamePrefix: req.body?.filenamePrefix ? String(req.body.filenamePrefix) : undefined,
      });
      recordStudioAudit(actor.role, actor.actorName, 'RECORDING_SAVED', saved.filename);
      res.status(201).json(saved);
    } catch (err) {
      if (req.file?.path && fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
      }
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/studio/recordings/:id', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_recordings');
    if (!actor) return;
    try {
      const updated = renameRecording(Number(req.params.id), String(req.body?.title || ''));
      recordStudioAudit(actor.role, actor.actorName, 'RECORDING_RENAMED', updated.title);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/studio/recordings/:id/download', (req, res) => {
    const info = getRecordingFileInfo(Number(req.params.id));
    if (!info) {
      res.status(404).json({ error: 'Recording file not found' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(info.absPath, info.recording.filename);
  });

  app.delete('/api/studio/recordings/:id', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_recordings');
    if (!actor) return;
    deleteRecording(Number(req.params.id));
    recordStudioAudit(actor.role, actor.actorName, 'RECORDING_DELETED', `ID ${req.params.id}`);
    res.json({ ok: true });
  });

  // --- Sessions, Permissions & Audit Logs ---
  app.get('/api/studio/sessions', (_req, res) => {
    res.json(listBroadcastSessions(50));
  });

  app.get('/api/studio/permissions', (_req, res) => {
    res.json(listBroadcastRoles());
  });

  app.patch('/api/studio/permissions/:roleKey', (req, res) => {
    const actor = requireStudioPermission(req, res, 'manage_permissions');
    if (!actor) return;
    try {
      const roleKey = String(req.params.roleKey) as BroadcastRoleKey;
      if (!VALID_ROLES.has(roleKey)) {
        res.status(400).json({ error: 'Invalid role key' });
        return;
      }
      const updated = updateBroadcastRolePermissions(roleKey, req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'PERMISSIONS_UPDATED', roleKey);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/studio/permissions/verify', (req, res) => {
    const roleKey = String(req.body?.roleKey || 'viewer') as BroadcastRoleKey;
    const action = String(req.body?.action || 'manage_inputs') as BroadcastPermissionAction;
    const pin = req.body?.pin ? String(req.body.pin) : undefined;
    res.json(checkBroadcastPermission(roleKey, action, pin));
  });

  app.get('/api/studio/audit', (_req, res) => {
    res.json(listStudioAuditLogs(60));
  });
}

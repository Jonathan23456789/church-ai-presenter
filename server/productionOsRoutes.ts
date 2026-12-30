// © 2026 Jonathan. All Rights Reserved.
// Express routes for Churchly Production OS (Stages 2–10).
import express from 'express';
import {
  buildCameraCssFilter,
  deleteGraphicsComposition,
  ensureProductionOsSchema,
  getSimulationState,
  getSmartAudioDspSettings,
  getSmartDirectingState,
  listCameraProfiles,
  listDisplayEndpointsHealth,
  listDisplayZoneLayouts,
  listGraphicsCompositions,
  listLedWallPresets,
  listProductionScenarios,
  recallCameraPtzPreset,
  recordDisplayHeartbeat,
  runSimulationReadinessReport,
  saveDisplayZoneLayout,
  saveGraphicsComposition,
  saveProductionScenario,
  suggestCameraAngles,
  suggestSmartDirectingAction,
  toggleSimulationMode,
  triggerSimulationDrill,
  updateCameraProfile,
  updateSmartAudioDspSettings,
  updateSmartDirectingState,
} from './productionOsService';
import {
  detectHymnStructure,
  findHymnsForVerseOrTopic,
  generateScriptureSlideDeck,
  getLiveTranscriptionCapabilities,
  suggestScriptureReferenceCorrection,
} from './contentIntelligenceService';
import {
  buildChurchlyOpenApiSpec,
  deletePlugin,
  getSystemHealthDiagnostics,
  getSystemPreflightReport,
  listPlugins,
  listSchemaMigrations,
  listStructuredErrors,
  logStructuredError,
  registerPluginManifest,
  setPluginEnabled,
} from './reliabilityService';
import {
  checkBroadcastPermission,
  listDestinations,
  recordStudioAudit,
} from './studioService';
import {
  buildPostStreamReport,
  detectFfmpeg,
  studioBroadcastEngine,
} from './studioBroadcastEngine';
import { getState } from './presentationState';
import { getDb } from './db';
import { getStudioSessionFromRequest, verifyCsrfForMutation } from './studioSessionService';
import type { BroadcastPermissionAction, BroadcastRoleKey } from '../src/shared/studioTypes';
import type { ServiceSegmentKind } from '../src/shared/productionOsTypes';

function requireRole(
  req: express.Request,
  res: express.Response,
  action: BroadcastPermissionAction
): { role: BroadcastRoleKey; actorName: string } | null {
  // SECURITY: Never trust client-supplied x-studio-role header.
  const session = getStudioSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Valid server-issued studio session required', requiredPermission: action });
    return null;
  }
  const csrf = verifyCsrfForMutation(req, session);
  if (!csrf.ok) {
    recordStudioAudit(session.role, session.actorName, 'CSRF_REJECTED', `${req.method} ${req.path}`);
    res.status(403).json({ error: csrf.reason || 'CSRF verification failed' });
    return null;
  }
  const pin = req.headers['x-studio-pin'] ? String(req.headers['x-studio-pin']) : undefined;
  const check = checkBroadcastPermission(session.role, action, pin);
  if (!check.allowed) {
    res.status(403).json({ error: check.reason || 'Permission denied', role: session.role, requiredPermission: action });
    return null;
  }
  return { role: session.role, actorName: session.actorName };
}

function requireSystemReadRole(
  req: express.Request,
  res: express.Response,
  action: BroadcastPermissionAction
): { role: BroadcastRoleKey; actorName: string } | null {
  // SECURITY: Never trust client-supplied x-studio-role header or default missing role to director.
  const session = getStudioSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Valid server-issued studio session required', requiredPermission: action });
    return null;
  }
  const check = checkBroadcastPermission(session.role, action);
  if (!check.allowed) {
    res.status(403).json({ error: check.reason || 'Permission denied', role: session.role, requiredPermission: action });
    return null;
  }
  return { role: session.role, actorName: session.actorName };
}

export function registerProductionOsRoutes(app: express.Application): void {
  ensureProductionOsSchema();

  // --- Stage 2: Smart Directing & Service Scenarios ---
  app.get('/api/production/directing', (_req, res) => {
    res.json({
      state: getSmartDirectingState(),
      scenarios: listProductionScenarios(),
    });
  });

  app.patch('/api/production/directing', (req, res) => {
    const actor = requireRole(req, res, 'switch_scenes');
    if (!actor) return;
    try {
      const updated = updateSmartDirectingState(req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'DIRECTING_UPDATED', `mode=${updated.mode}`);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/production/directing/scenarios', (req, res) => {
    const actor = requireRole(req, res, 'switch_scenes');
    if (!actor) return;
    try {
      const saved = saveProductionScenario(req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'SCENARIO_SAVED', saved.nameEn);
      res.status(201).json(saved);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/production/directing/suggest', (req, res) => {
    try {
      const live = getState();
      const suggestion = suggestSmartDirectingAction({
        activeItemType: req.body?.activeItemType ?? live.activeItemType,
        activeTitle: req.body?.activeTitle ?? live.activeTitle,
        segmentHint: req.body?.segmentHint as ServiceSegmentKind | undefined,
        isPresenting: req.body?.isPresenting ?? live.isPresenting,
      });
      res.json(suggestion);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- Stage 3: Graphics Layers & LED Wall Presets ---
  app.get('/api/production/graphics/led-presets', (_req, res) => {
    res.json(listLedWallPresets());
  });

  app.get('/api/production/graphics/compositions', (_req, res) => {
    res.json(listGraphicsCompositions());
  });

  app.post('/api/production/graphics/compositions', (req, res) => {
    const actor = requireRole(req, res, 'edit_graphics');
    if (!actor) return;
    try {
      const saved = saveGraphicsComposition(req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'GFX_COMPOSITION_SAVED', saved.nameEn);
      res.status(201).json(saved);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/production/graphics/compositions/:id', (req, res) => {
    const actor = requireRole(req, res, 'edit_graphics');
    if (!actor) return;
    const ok = deleteGraphicsComposition(String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Graphics composition not found' });
      return;
    }
    res.json({ ok: true });
  });

  // --- Stage 4: Multi-Display Zones & Heartbeat Recovery ---
  app.get('/api/production/displays/layouts', (_req, res) => {
    res.json({
      layouts: listDisplayZoneLayouts(),
      endpoints: listDisplayEndpointsHealth(),
    });
  });

  app.post('/api/production/displays/layouts', (req, res) => {
    const actor = requireRole(req, res, 'switch_scenes');
    if (!actor) return;
    try {
      const saved = saveDisplayZoneLayout(req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'DISPLAY_LAYOUT_SAVED', saved.nameEn);
      res.status(201).json(saved);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/production/displays/heartbeat', (req, res) => {
    try {
      const ep = recordDisplayHeartbeat({
        clientId: String(req.body?.clientId || ''),
        channel: req.body?.channel || 'primary',
        resolution: req.body?.resolution ? String(req.body.resolution) : undefined,
      });
      res.json(ep);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- Stage 5: Cameras, PTZ, Color Correction & Angle Suggestions ---
  app.get('/api/production/cameras', (_req, res) => {
    const profiles = listCameraProfiles().map((p) => ({
      ...p,
      cssFilter: buildCameraCssFilter(p.color),
    }));
    res.json(profiles);
  });

  app.patch('/api/production/cameras/:id', (req, res) => {
    const actor = requireRole(req, res, 'manage_inputs');
    if (!actor) return;
    try {
      const updated = updateCameraProfile(String(req.params.id), req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'CAMERA_PROFILE_UPDATED', updated.id);
      res.json({ ...updated, cssFilter: buildCameraCssFilter(updated.color) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/production/cameras/:id/ptz/recall', (req, res) => {
    const actor = requireRole(req, res, 'manage_inputs');
    if (!actor) return;
    try {
      const result = recallCameraPtzPreset(String(req.params.id), String(req.body?.presetId || ''));
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/production/cameras/suggestions', (req, res) => {
    const segment = (String(req.query.segment || 'sermon') as ServiceSegmentKind);
    res.json(suggestCameraAngles(segment));
  });

  // --- Stage 6: Streaming Health History & Post-Stream Report ---
  app.get('/api/studio/health/history', (_req, res) => {
    res.json(studioBroadcastEngine.getHealthHistory());
  });

  app.get('/api/studio/sessions/:id/report', (req, res) => {
    const report = buildPostStreamReport(Number(req.params.id));
    if (!report) {
      res.status(404).json({ error: 'Broadcast session not found' });
      return;
    }
    res.json(report);
  });

  // --- Stage 7: Smart Audio DSP & Bus Routing ---
  app.get('/api/production/audio/smart-dsp', (_req, res) => {
    res.json(getSmartAudioDspSettings());
  });

  app.put('/api/production/audio/smart-dsp', (req, res) => {
    const actor = requireRole(req, res, 'manage_inputs');
    if (!actor) return;
    try {
      const updated = updateSmartAudioDspSettings(req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'SMART_AUDIO_DSP_UPDATED', `bypass=${updated.globalBypass}`);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- Stage 8: AI Content & Service Intelligence ---
  app.post('/api/content-ai/hymn-structure', (req, res) => {
    try {
      const lyrics = String(req.body?.lyrics || '');
      res.json({ sections: detectHymnStructure(lyrics) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/content-ai/verse-hymns', (req, res) => {
    try {
      const matches = findHymnsForVerseOrTopic({
        text: req.body?.text,
        bookCode: req.body?.bookCode,
        chapter: req.body?.chapter ? Number(req.body.chapter) : undefined,
        verse: req.body?.verse ? Number(req.body.verse) : undefined,
        limit: req.body?.limit ? Number(req.body.limit) : 6,
      });
      res.json({ matches });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/content-ai/scripture-slides', (req, res) => {
    try {
      const draft = generateScriptureSlideDeck({
        translation: req.body?.translation === 'WEB' ? 'WEB' : 'SVD',
        bookCode: String(req.body?.bookCode || ''),
        chapter: Number(req.body?.chapter || 1),
        verseStart: Number(req.body?.verseStart || 1),
        verseEnd: req.body?.verseEnd ? Number(req.body.verseEnd) : undefined,
        versesPerSlide: req.body?.versesPerSlide ? Number(req.body.versesPerSlide) : 2,
      });
      res.json(draft);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.post('/api/content-ai/correct-reference', (req, res) => {
    const query = String(req.body?.query || '');
    const suggestion = suggestScriptureReferenceCorrection(query);
    res.json({ suggestion });
  });

  app.get('/api/content-ai/transcription-capabilities', (_req, res) => {
    res.json(getLiveTranscriptionCapabilities());
  });

  // --- Stage 9: Isolated Simulation & Testing Mode ---
  app.get('/api/simulation/state', (_req, res) => {
    res.json(getSimulationState());
  });

  app.post('/api/simulation/toggle', (req, res) => {
    const actor = requireRole(req, res, 'switch_scenes');
    if (!actor) return;
    const state = toggleSimulationMode(Boolean(req.body?.active));
    recordStudioAudit(actor.role, actor.actorName, 'SIMULATION_TOGGLED', `active=${state.active}`);
    res.json(state);
  });

  app.post('/api/simulation/drill', (req, res) => {
    const actor = requireRole(req, res, 'switch_scenes');
    if (!actor) return;
    const allowed = new Set([
      'switch_scene',
      'transition',
      'video_check',
      'audio_clip_test',
      'display_disconnect',
      'display_recover',
      'stream_disconnect',
      'stream_recover',
      'full_dry_run',
    ]);
    const action = String(req.body?.action || '');
    if (!allowed.has(action)) {
      res.status(400).json({ error: 'Unknown simulation drill action' });
      return;
    }
    res.json(
      triggerSimulationDrill({
        action: action as Parameters<typeof triggerSimulationDrill>[0]['action'],
        sceneId: req.body?.sceneId ? Number(req.body.sceneId) : undefined,
        transition: req.body?.transition ? String(req.body.transition) : undefined,
      })
    );
  });

  app.post('/api/simulation/readiness', (_req, res) => {
    let dbOk = true;
    try {
      const qc = getDb().prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
      dbOk = qc?.quick_check === 'ok';
    } catch {
      dbOk = false;
    }
    const ff = detectFfmpeg();
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
    const destinationsCount = listDestinations().filter((d) => d.enabled).length;
    res.json(
      runSimulationReadinessReport({
        ffmpegAvailable: ff.available,
        dbIntegrityOk: dbOk,
        geminiConfigured,
        destinationsCount,
      })
    );
  });

  // --- Stage 10: System Diagnostics, Error Logs, Migrations, Plugins & OpenAPI ---
  app.get('/api/system/health', async (req, res) => {
    const actor = requireSystemReadRole(req, res, 'switch_scenes');
    if (!actor) return;
    try {
      const diag = await getSystemHealthDiagnostics(studioBroadcastEngine.getClientCount());
      res.json(diag);
    } catch (err) {
      logStructuredError({ module: 'system', code: 'HEALTH_ERR', message: (err as Error).message });
      res.status(500).json({ error: 'System health check failed' });
    }
  });

  app.get('/api/system/preflight', async (req, res) => {
    const actor = requireSystemReadRole(req, res, 'switch_scenes');
    if (!actor) return;
    try {
      const existingHealth = await getSystemHealthDiagnostics(studioBroadcastEngine.getClientCount());
      res.json(await getSystemPreflightReport({ existingHealth }));
    } catch (err) {
      logStructuredError({ module: 'system', code: 'PREFLIGHT_ERR', message: (err as Error).message });
      res.status(500).json({ error: 'System preflight check failed' });
    }
  });

  app.get('/api/system/errors', (req, res) => {
    const actor = requireSystemReadRole(req, res, 'manage_permissions');
    if (!actor) return;
    const rawLimit = Number(req.query.limit || 50);
    const safeLimit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.round(rawLimit))) : 50;
    res.json(listStructuredErrors(safeLimit));
  });

  app.get('/api/system/migrations', (req, res) => {
    const actor = requireSystemReadRole(req, res, 'manage_permissions');
    if (!actor) return;
    res.json(listSchemaMigrations());
  });

  app.get('/api/plugins', (req, res) => {
    const actor = requireSystemReadRole(req, res, 'switch_scenes');
    if (!actor) return;
    res.json(listPlugins());
  });

  app.post('/api/plugins', (req, res) => {
    const actor = requireRole(req, res, 'manage_permissions');
    if (!actor) return;
    try {
      const plugin = registerPluginManifest(req.body || {});
      recordStudioAudit(actor.role, actor.actorName, 'PLUGIN_REGISTERED', `${plugin.id}@${plugin.version}`);
      res.status(201).json(plugin);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/plugins/:id', (req, res) => {
    const actor = requireRole(req, res, 'manage_permissions');
    if (!actor) return;
    try {
      const updated = setPluginEnabled(String(req.params.id), Boolean(req.body?.enabled));
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/plugins/:id', (req, res) => {
    const actor = requireRole(req, res, 'manage_permissions');
    if (!actor) return;
    const ok = deletePlugin(String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Plugin not found' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/docs/openapi.json', (_req, res) => {
    res.json(buildChurchlyOpenApiSpec());
  });
}

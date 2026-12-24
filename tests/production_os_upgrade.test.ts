// © 2026 Jonathan. All Rights Reserved.
// Comprehensive isolated test suite verifying Churchly Production OS Stages 1–10.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, before, after } from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-prod-os-'));
const tmpDb = path.join(tmpDir, 'test_churchly.db');
process.env.CHURCHLY_DB_PATH = tmpDb;

import { getDb, closeDb } from '../server/db';
import {
  buildCameraCssFilter,
  deleteGraphicsComposition,
  ensureProductionOsSchema,
  getSimulationState,
  getSmartAudioDspSettings,
  getSmartDirectingState,
  isSafePtzEndpointUrl,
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
} from '../server/productionOsService';
import {
  detectHymnStructure,
  findHymnsForVerseOrTopic,
  generateScriptureSlideDeck,
  getLiveTranscriptionCapabilities,
  suggestScriptureReferenceCorrection,
} from '../server/contentIntelligenceService';
import {
  buildChurchlyOpenApiSpec,
  deletePlugin,
  getSystemHealthDiagnostics,
  listPlugins,
  listSchemaMigrations,
  listStructuredErrors,
  logStructuredError,
  registerPluginManifest,
  setPluginEnabled,
} from '../server/reliabilityService';
import {
  buildFfmpegRtmpArgs,
  buildFfmpegSegmentSplitArgs,
  buildPostStreamReport,
  runStudioPreflight,
} from '../server/studioBroadcastEngine';
import { buildFullRtmpTarget, validateRtmpUrl } from '../src/shared/studioUtils';
import {
  createBroadcastSession,
  finalizeBroadcastSession,
} from '../server/studioService';
import { AGENT_ACTION_REGISTRY, executeAgentActionV2 } from '../server/agentV2Service';

before(() => {
  const db = getDb();
  ensureProductionOsSchema();
  // Seed minimal real Bible & Hymn rows in isolated test DB only
  db.prepare(
    "INSERT OR IGNORE INTO translations (code, name_ar, name_en, language, direction, license, source_name, source_url, attribution) VALUES ('SVD', 'سميث فاندايك', 'Smith Van Dyke', 'ar', 'rtl', 'Public Domain', 'Test Fixture', 'local', 'Smith Van Dyke Public Domain')"
  ).run();
  db.prepare(
    "INSERT OR IGNORE INTO books (id, code, testament, name_ar, name_en, aliases_ar, aliases_en, chapter_count) VALUES (19, 'PSA', 'OT', 'المزامير', 'Psalms', 'مزمور,مز', 'psalm,ps', 150)"
  ).run();
  db.prepare(
    "INSERT OR IGNORE INTO verses (translation_code, book_id, book_code, chapter, verse, text, text_normalized) VALUES ('SVD', 19, 'PSA', 23, 1, 'الرب راعي فلا يعوزني شيء', 'الرب راعي فلا يعوزني شيء')"
  ).run();
  db.prepare(
    "INSERT OR IGNORE INTO verses (translation_code, book_id, book_code, chapter, verse, text, text_normalized) VALUES ('SVD', 19, 'PSA', 23, 2, 'في مراع خضر يربضني إلى مياه الراحة يوردني', 'في مراع خضر يربضني الي مياه الراحه يوردني')"
  ).run();
  const hRes = db.prepare(
    "INSERT INTO hymns (title, title_normalized, language, category, keywords) VALUES ('الرب راعي حياتي', 'الرب راعي حياتي', 'ar', 'worship', 'راعي مزمور سلام')"
  ).run();
  const hymnId = Number(hRes.lastInsertRowid);
  db.prepare(
    "INSERT INTO hymn_slides (hymn_id, slide_order, section_type, label, text_primary) VALUES (?, 1, 'verse', 'مقطع 1', 'الرب راعي حياتي')"
  ).run(hymnId);
  db.prepare(
    "INSERT INTO hymn_slides (hymn_id, slide_order, section_type, label, text_primary) VALUES (?, 2, 'chorus', 'القرار', 'لا يعوزني شيء معك')"
  ).run(hymnId);
});

after(() => {
  closeDb();
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup error
  }
});

test('Stage 1: AI Agent V2 registers & executes Production OS tools safely', async () => {
  const expectedTools = [
    'suggest_smart_directing',
    'run_simulation_readiness',
    'get_system_health',
    'detect_hymn_structure',
    'find_hymns_for_verse',
    'generate_scripture_slides',
  ];
  for (const tool of expectedTools) {
    assert.ok(AGENT_ACTION_REGISTRY.some((e) => e.tool === tool), `Missing tool ${tool}`);
  }

  const execRes = await executeAgentActionV2({
    action: {
      id: 'act-1',
      tool: 'suggest_smart_directing',
      category: 'read_documents',
      payload: { segmentHint: 'worship' },
    },
    trigger: 'manual',
    roleKey: 'director',
  });
  assert.equal(execRes.status, 'completed');
  assert.ok(execRes.resultSummary?.includes('اقتراح الإخراج الذكي'));
});

test('Stage 2: Smart Directing modes, guardrails, scenarios, and suggestions', () => {
  const scenarios = listProductionScenarios();
  assert.ok(scenarios.length >= 3);

  const custom = saveProductionScenario({
    nameAr: 'اختبار خدمة',
    nameEn: 'Test Service',
    steps: [
      { id: 't1', order: 1, segment: 'opening', labelAr: 'افتتاح', labelEn: 'Open', sceneId: 1, cameraId: 'camera-1', transition: 'fade', showLowerThird: false },
    ],
  });
  assert.equal(custom.nameEn, 'Test Service');

  const updated = updateSmartDirectingState({ mode: 'semi_auto', guardrailConfirmCriticalCut: true });
  assert.equal(updated.mode, 'semi_auto');

  const sug = suggestSmartDirectingAction({ segmentHint: 'scripture', isPresenting: true });
  assert.equal(sug.segment, 'scripture');
  assert.equal(sug.requiresApproval, true);
  assert.ok(sug.confidence > 0.8);
  assert.ok(getSmartDirectingState().suggestionsHistory.length >= 1);
});

test('Stage 3: Graphics compositions & LED wall presets (preview-first)', () => {
  const leds = listLedWallPresets();
  assert.ok(leds.some((l) => l.aspectRatio === '32:9'));

  const created = saveGraphicsComposition({
    nameAr: 'شريط تجريبي',
    nameEn: 'Test Overlay',
    category: 'sermon',
    previewOnly: true,
    layers: [
      { id: 'l1', name: 'Text Layer', kind: 'text', visible: true, locked: false, zIndex: 1, xPct: 10, yPct: 10, widthPct: 40, heightPct: 15, opacity: 1.5, blendMode: 'normal', maskShape: 'rounded', animationIn: 'fade', animationOut: 'fade', durationMs: 400, text: 'Hello' },
    ],
  });
  assert.equal(created.previewOnly, true);
  assert.equal(created.layers[0].opacity, 1); // clamped safely
  assert.ok(listGraphicsCompositions().some((c) => c.id === created.id));
  assert.equal(deleteGraphicsComposition(created.id), true);
});

test('Stage 4: Multi-display zone layouts & heartbeat reconnect tracking', () => {
  const layouts = listDisplayZoneLayouts();
  assert.ok(layouts.length >= 3);

  const custom = saveDisplayZoneLayout({
    nameAr: 'تخطيط مخصص',
    nameEn: 'Custom Zone',
    targetDisplay: 'secondary',
    zones: [
      { id: 'z1', nameAr: 'رئيسي', nameEn: 'Main', xPct: 0, yPct: 0, widthPct: 100, heightPct: 100, zIndex: 1, visible: true, contentKind: 'live_slide', transition: 'fade', transitionDurationMs: 300 },
    ],
  });
  assert.equal(custom.targetDisplay, 'secondary');

  const ep = recordDisplayHeartbeat({ clientId: 'proj-main-1', channel: 'primary', resolution: '1920x1080' });
  assert.equal(ep.status, 'healthy');
  assert.ok(listDisplayEndpointsHealth().some((e) => e.clientId === 'proj-main-1'));
});

test('Stage 5: Camera profiles, PTZ SSRF guardrails, color filters, and honest hardware recall', () => {
  const cams = listCameraProfiles();
  assert.ok(cams.length >= 3);

  assert.equal(isSafePtzEndpointUrl('http://127.0.0.1/cgi-bin/ptz').valid, false);
  assert.equal(isSafePtzEndpointUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(isSafePtzEndpointUrl('http://192.168.1.50/axis-cgi/com/ptz.cgi').valid, true);

  const updated = updateCameraProfile('camera-2', {
    videoDelayMs: 120,
    color: { brightness: 110, contrast: 105 },
  });
  assert.equal(updated.videoDelayMs, 120);
  const filter = buildCameraCssFilter(updated.color);
  assert.ok(filter.includes('brightness(1.10)'));

  const recall = recallCameraPtzPreset('camera-1', 'c1-p1');
  assert.equal(recall.dispatched, false);
  assert.equal(recall.hardwareStatus, 'blocked_by_hardware');

  const angles = suggestCameraAngles('worship');
  assert.ok(angles.length >= 1);
});

test('Stage 6: Streaming preflight, segment split args, hardened RTMP args, and post-stream report', () => {
  const preflight = runStudioPreflight();
  assert.equal(typeof preflight.ffmpegAvailable, 'boolean');

  const splitArgs = buildFfmpegSegmentSplitArgs('/tmp/in.mp4', '/tmp/part_%03d.mp4', 900);
  assert.ok(splitArgs.includes('segment'));
  assert.ok(splitArgs.includes('900'));

  const hardened = buildFfmpegRtmpArgs({
    settings: {
      resolution: '1280x720',
      fps: 30,
      videoBitrateKbps: 2500,
      audioBitrateKbps: 128,
      keyframeIntervalSec: 2,
      qualityPreset: 'standard_720p',
      transitionType: 'crossfade',
      transitionDurationMs: 500,
      recordWhileStreaming: true,
      safeAreaOverlay: false,
      lowLatencyMode: true,
    },
    targets: [{ id: 1, name: 'Test', platform: 'custom', url: 'rtmp://a.rtmp.youtube.com/live2/abc' }],
    archiveMp4Path: '/tmp/arch.mp4',
    ensureSilentAudioFallback: true,
  });
  assert.equal(hardened.includes('+genpts+nobuffer'), false);
  assert.ok(hardened.includes('+genpts'));
  assert.ok(hardened.includes('-stats'));
  assert.ok(hardened.includes('anullsrc=channel_layout=stereo:sample_rate=48000'));
  assert.ok(hardened.some((a) => a.includes('onfail=abort')));
  assert.equal(validateRtmpUrl('rtmp://::ffff:127.0.0.1/live').valid, false);
  assert.equal(validateRtmpUrl('rtmp://example.com/live|evil').valid, false);
  assert.equal(validateRtmpUrl('rtmp://example.com/live\r\ninjected').valid, false);
  assert.throws(() => buildFullRtmpTarget('rtmp://a.rtmp.youtube.com/live2', 'bad|key'));

  const sid = createBroadcastSession('Sunday Test Stream', [{ id: 1, name: 'YouTube', platform: 'youtube' }]);
  finalizeBroadcastSession(sid, {
    durationSec: 600,
    peakBitrateKbps: 3500,
    avgBitrateKbps: 3000,
    droppedFrames: 5,
    status: 'completed',
  });
  const report = buildPostStreamReport(sid);
  assert.ok(report);
  assert.ok(report!.stabilityScorePct >= 80);
  assert.ok(report!.failoverNoteEn.length > 10);
});

test('Stage 7: Smart Audio DSP & Bus routing persistence with clamping', () => {
  const next = updateSmartAudioDspSettings({
    autoDuckingEnabled: true,
    duckingReductionDb: -99, // clamped to -24
    globalBypass: false,
  });
  assert.equal(next.autoDuckingEnabled, true);
  assert.equal(next.duckingReductionDb, -24);
  assert.ok(getSmartAudioDspSettings().buses.length >= 4);
});

test('Stage 8: Content AI (hymn structure, verse-hymn links, exact Scripture slides, typo correction)', () => {
  const sections = detectHymnStructure('مقطع 1\nالرب راعي حياتي\n\nالقرار\nلا يعوزني شيء\n\nجسر\nأنت نوري');
  assert.equal(sections.length, 3);
  assert.equal(sections[0].kind, 'verse');
  assert.equal(sections[1].kind, 'chorus');
  assert.equal(sections[2].kind, 'bridge');

  const links = findHymnsForVerseOrTopic({ bookCode: 'PSA', chapter: 23, verse: 1 });
  assert.ok(links.length >= 1);
  assert.ok(links[0].title.includes('الرب راعي'));

  const draft = generateScriptureSlideDeck({
    translation: 'SVD',
    bookCode: 'PSA',
    chapter: 23,
    verseStart: 1,
    verseEnd: 2,
    versesPerSlide: 1,
  });
  assert.equal(draft.slides.length, 2);
  assert.equal(draft.requiresReviewBeforeLive, true);
  assert.ok(draft.slides[0].body.includes('الرب راعي فلا يعوزني شيء'));
  assert.ok(draft.translationAttribution.includes('SVD'));

  // Zero-fabrication guarantee: nonexistent verse throws instead of inventing text
  assert.throws(() =>
    generateScriptureSlideDeck({ translation: 'SVD', bookCode: 'XYZ', chapter: 99, verseStart: 1 })
  );

  const corr = suggestScriptureReferenceCorrection('المزمير 23:1');
  assert.ok(corr);
  assert.equal(corr!.bookCode, 'PSA');

  const asr = getLiveTranscriptionCapabilities();
  assert.ok(asr.honestStatusEn.length > 10);
});

test('Stage 9: Isolated Simulation Mode & Readiness Report', () => {
  const sim = toggleSimulationMode(true);
  assert.equal(sim.active, true);
  assert.equal(sim.isolatedFromLive, true);

  triggerSimulationDrill({ action: 'display_disconnect' });
  assert.equal(getSimulationState().simulatedDisplaysOnline, 1);
  triggerSimulationDrill({ action: 'display_recover' });
  assert.equal(getSimulationState().simulatedDisplaysOnline, 2);

  const report = runSimulationReadinessReport({ ffmpegAvailable: true, dbIntegrityOk: true, destinationsCount: 1 });
  assert.ok(report);
  assert.ok(report!.checks.length >= 7);
  assert.ok(report!.checks.some((c) => c.id === 'chk-ptz' && c.status === 'blocked'));
});

test('Stage 10: System health, error logs, migration ledger, plugin registry & OpenAPI spec', async () => {
  logStructuredError({ level: 'warn', module: 'test', code: 'TEST_WARN', message: 'Synthetic test log entry' });
  assert.ok(listStructuredErrors(10).some((e) => e.code === 'TEST_WARN'));
  assert.ok(listSchemaMigrations().length >= 1);

  const health = await getSystemHealthDiagnostics(2);
  assert.equal(health.database.integrity, 'ok');
  assert.equal(health.wsClients.broadcastClients, 2);
  assert.ok(health.memory.systemTotalMb > 0);

  // Unsafe plugin capability blocked
  assert.throws(() =>
    registerPluginManifest({ id: 'bad-plugin', name: 'Bad', version: '1.0.0', capabilities: ['shell:exec'] })
  );

  const plug = registerPluginManifest({
    id: 'worship-webhook',
    name: 'Worship Webhook',
    version: '1.0.0',
    author: 'Churchly',
    capabilities: ['presentation:read', 'webhooks:notify'],
  });
  assert.equal(plug.enabled, false);
  const enabledPlug = setPluginEnabled('worship-webhook', true);
  assert.equal(enabledPlug.enabled, true);
  assert.ok(listPlugins().some((p) => p.id === 'worship-webhook'));
  assert.equal(deletePlugin('worship-webhook'), true);

  const openapi = buildChurchlyOpenApiSpec();
  assert.equal(openapi.openapi, '3.1.0');
  assert.ok(openapi.paths['/system/health']);
});

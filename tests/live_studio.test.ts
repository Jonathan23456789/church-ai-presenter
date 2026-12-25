// © 2026 Jonathan. All Rights Reserved.
import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../server/db';
import {
  checkBroadcastPermission,
  createBroadcastSession,
  createDestination,
  createGraphicsPreset,
  createRecordingRecord,
  createScene,
  decryptStreamKey,
  deleteDestination,
  deleteGraphicsPreset,
  deleteLogoPreset,
  deleteRecording,
  deleteScene,
  encryptStreamKey,
  finalizeBroadcastSession,
  getActiveLowerThird,
  getDecryptedEnabledDestinations,
  getEncoderSettings,
  getLogoConfig,
  getStudioLogosDir,
  getStudioRecordingsDir,
  listBroadcastRoles,
  listBroadcastSessions,
  listDestinations,
  listGraphicsPresets,
  listLogoPresets,
  listRecordings,
  listScenes,
  listStudioAuditLogs,
  recordStudioAudit,
  resolveSafeStudioPath,
  saveLogoPreset,
  saveLowerThirdQueue,
  updateActiveLowerThird,
  updateBroadcastRolePermissions,
  updateDestination,
  updateEncoderSettings,
  updateLogoConfig,
  updateScene,
} from '../server/studioService';
import {
  buildFfmpegRtmpArgs,
  detectFfmpeg,
  runStudioPreflight,
} from '../server/studioBroadcastEngine';
import {
  buildFullRtmpTarget,
  computeBitrateHealth,
  computeLogoRect,
  computeLowerThirdPosition,
  computePiPRect,
  DEFAULT_ENCODER_SETTINGS,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LOWER_THIRD,
  formatStudioClock,
  maskStreamKey,
  parseResolutionDimensions,
  validateRtmpUrl,
} from '../src/shared/studioUtils';

test('Broadcast schema seeds built-in scenes, graphics presets, and RBAC roles', () => {
  const db = getDb();
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'broadcast_%'")
    .all() as Array<{ name: string }>;
  const names = new Set(tables.map((t) => t.name));
  assert.ok(names.has('broadcast_destinations'));
  assert.ok(names.has('broadcast_scenes'));
  assert.ok(names.has('broadcast_logo_presets'));
  assert.ok(names.has('broadcast_graphics_presets'));
  assert.ok(names.has('broadcast_recordings'));
  assert.ok(names.has('broadcast_sessions'));
  assert.ok(names.has('broadcast_permissions'));
  assert.ok(names.has('broadcast_audit_logs'));
  assert.ok(names.has('broadcast_settings'));

  const scenes = listScenes();
  assert.ok(scenes.length >= 7);
  assert.ok(scenes.some((s) => s.layout_type === 'full_presentation'));
  assert.ok(scenes.some((s) => s.layout_type === 'camera_pip_presentation'));

  const presets = listGraphicsPresets();
  assert.ok(presets.length >= 4);

  const roles = listBroadcastRoles();
  assert.equal(roles.length, 4);
  assert.ok(roles.some((r) => r.role_key === 'director' && r.permissions.manage_permissions));
  assert.ok(roles.some((r) => r.role_key === 'viewer' && !r.permissions.control_broadcast));
});

test('AES-256-GCM stream key encryption roundtrips and masks secret keys in destination listing', () => {
  const plain = 'live-yt-abcd-1234-efgh-9876';
  const encrypted = encryptStreamKey(plain);
  assert.ok(encrypted.includes(':'));
  assert.ok(!encrypted.includes(plain));
  assert.equal(decryptStreamKey(encrypted), plain);
  assert.equal(maskStreamKey(plain), '••••••••9876');

  const created = createDestination({
    name: 'Test YouTube Stream',
    platform: 'youtube',
    rtmp_url: 'rtmp://a.rtmp.youtube.com/live2',
    stream_key: plain,
    enabled: false,
    bitrate_kbps: 3200,
  });

  try {
    assert.equal(created.has_stream_key, true);
    assert.equal(created.stream_key_masked, '••••••••9876');
    assert.equal(created.enabled, false);

    const listed = listDestinations().find((d) => d.id === created.id);
    assert.ok(listed);
    assert.equal(listed.stream_key_masked, '••••••••9876');
    assert.equal(JSON.stringify(listed).includes(plain), false);

    const updated = updateDestination(created.id, { enabled: true });
    assert.equal(updated.enabled, true);
    const decrypted = getDecryptedEnabledDestinations().find((d) => d.id === created.id);
    assert.ok(decrypted);
    assert.equal(decrypted.stream_key, plain);
  } finally {
    deleteDestination(created.id);
  }
});

test('RTMP URL validation blocks private/loopback SSRF targets and accepts valid RTMP/RTMPS', () => {
  assert.equal(validateRtmpUrl('rtmp://localhost/live').valid, false);
  assert.equal(validateRtmpUrl('rtmp://127.0.0.1/live').valid, false);
  assert.equal(validateRtmpUrl('rtmp://192.168.1.25/live').valid, false);
  assert.equal(validateRtmpUrl('rtmp://10.0.0.5/live').valid, false);
  assert.equal(validateRtmpUrl('http://youtube.com/live').valid, false);

  const yt = validateRtmpUrl('rtmp://a.rtmp.youtube.com/live2');
  assert.equal(yt.valid, true);
  const fb = validateRtmpUrl('rtmps://live-api-s.facebook.com:443/rtmp/');
  assert.equal(fb.valid, true);
  assert.equal(
    buildFullRtmpTarget('rtmp://a.rtmp.youtube.com/live2/', '/secret-key'),
    'rtmp://a.rtmp.youtube.com/live2/secret-key'
  );
});

test('FFmpeg detection and RTMP/Tee command builder produce valid FLV and MP4 archive arguments', () => {
  const ff = detectFfmpeg();
  assert.equal(typeof ff.available, 'boolean');
  assert.equal(ff.available, true);
  assert.ok(ff.version.toLowerCase().includes('ffmpeg'));

  const singleArgs = buildFfmpegRtmpArgs({
    settings: DEFAULT_ENCODER_SETTINGS,
    targets: [
      { id: 1, name: 'YT', platform: 'youtube', url: 'rtmp://a.rtmp.youtube.com/live2/testkey' },
    ],
  });
  assert.ok(singleArgs.includes('libx264'));
  assert.ok(singleArgs.includes('aac'));
  assert.ok(singleArgs.includes('flv'));
  assert.ok(singleArgs.includes('rtmp://a.rtmp.youtube.com/live2/testkey'));

  const teeArgs = buildFfmpegRtmpArgs({
    settings: { ...DEFAULT_ENCODER_SETTINGS, resolution: '1920x1080', fps: 60 },
    targets: [
      { id: 1, name: 'YT', platform: 'youtube', url: 'rtmp://a.rtmp.youtube.com/live2/k1' },
      { id: 2, name: 'FB', platform: 'facebook', url: 'rtmps://live-api-s.facebook.com:443/rtmp/k2' },
    ],
    archiveMp4Path: '/tmp/archive.mp4',
  });
  assert.ok(teeArgs.includes('tee'));
  const teeSpec = teeArgs[teeArgs.length - 1];
  assert.ok(teeSpec.includes('[f=flv:onfail=ignore]'));
  assert.ok(teeSpec.includes('[f=mp4:'));
});

test('Scene CRUD preserves built-in scenes and updates custom scenes', () => {
  const builtin = listScenes().find((s) => s.is_builtin);
  assert.ok(builtin);
  assert.throws(() => deleteScene(builtin.id), /cannot be deleted/i);

  const custom = createScene({
    name: 'Test Choir Split',
    name_ar: 'تجربة تقسيم الكورال',
    layout_type: 'split_side_by_side',
    config: {
      layout: 'split_side_by_side',
      primarySourceId: 'camera-1',
      secondarySourceId: 'presentation-live',
      splitRatio: 0.55,
    },
  });
  try {
    assert.equal(custom.is_builtin, false);
    const updated = updateScene(custom.id, { name: 'Updated Choir Split' });
    assert.equal(updated.name, 'Updated Choir Split');
  } finally {
    deleteScene(custom.id);
  }
});

test('Logo configuration, presets, and path traversal safety checks work properly', () => {
  const prevLogo = getLogoConfig();
  const preset = saveLogoPreset({
    name: 'Test Sanctuary Top Left',
    image_url: '/api/studio/logos/file/test-logo.png',
    config: { ...DEFAULT_LOGO_CONFIG, corner: 'top-left', enabled: true },
  });
  try {
    const updated = updateLogoConfig({ corner: 'bottom-left', widthPct: 11, opacity: 0.75 });
    assert.equal(updated.corner, 'bottom-left');
    assert.equal(updated.widthPct, 11);
    assert.ok(listLogoPresets().some((p) => p.id === preset.id));

    const safe = resolveSafeStudioPath(getStudioLogosDir(), '../../etc/passwd');
    assert.equal(safe, path.join(getStudioLogosDir(), 'passwd'));
    assert.equal(resolveSafeStudioPath(getStudioLogosDir(), '..'), null);
  } finally {
    deleteLogoPreset(preset.id);
    updateLogoConfig(prevLogo);
  }
});

test('Lower-third active graphic, queue, and custom preset CRUD work cleanly', () => {
  const prevLt = getActiveLowerThird();
  const preset = createGraphicsPreset({
    name: 'Test Youth Speaker',
    category: 'speaker',
    graphic: { ...DEFAULT_LOWER_THIRD, primaryText: 'Deacon Mark', visible: true },
  });
  try {
    const updatedLt = updateActiveLowerThird({ primaryText: 'Verse Banner Test', visible: true });
    assert.equal(updatedLt.primaryText, 'Verse Banner Test');
    assert.equal(updatedLt.visible, true);

    const savedQ = saveLowerThirdQueue([{ ...DEFAULT_LOWER_THIRD, id: 'q1', primaryText: 'Cue 1' }]);
    assert.equal(savedQ.length, 1);
    assert.equal(savedQ[0].primaryText, 'Cue 1');

    assert.ok(listGraphicsPresets().some((p) => p.id === preset.id));
  } finally {
    deleteGraphicsPreset(preset.id);
    updateActiveLowerThird(prevLt);
    saveLowerThirdQueue([]);
  }
});

test('RBAC permissions enforce roles, optional PIN verification, and audit logs', () => {
  assert.equal(checkBroadcastPermission('director', 'manage_destinations').allowed, true);
  assert.equal(checkBroadcastPermission('graphics', 'edit_graphics').allowed, true);
  assert.equal(checkBroadcastPermission('graphics', 'manage_destinations').allowed, false);
  assert.equal(checkBroadcastPermission('viewer', 'control_broadcast').allowed, false);

  try {
    updateBroadcastRolePermissions('operator', { pin: '4321' });
    assert.equal(checkBroadcastPermission('operator', 'switch_scenes').allowed, false);
    assert.equal(checkBroadcastPermission('operator', 'switch_scenes', '9999').allowed, false);
    assert.equal(checkBroadcastPermission('operator', 'switch_scenes', '4321').allowed, true);
  } finally {
    updateBroadcastRolePermissions('operator', { pin: null });
  }

  recordStudioAudit('director', 'QA Runner', 'TEST_AUDIT_EVENT', 'Verified RBAC');
  const logs = listStudioAuditLogs(10);
  assert.ok(logs.some((l) => l.action === 'TEST_AUDIT_EVENT'));
});

test('Recording metadata lifecycle and broadcast session history persist properly', () => {
  const recDir = getStudioRecordingsDir();
  const filename = `test_rec_${Date.now()}.webm`;
  const absPath = path.join(recDir, filename);
  fs.writeFileSync(absPath, Buffer.from('WEBM_TEST_HEADER'));

  const rec = createRecordingRecord({
    title: 'Unit Test Service Recording',
    filename,
    format: 'webm',
    file_path: absPath,
    file_size: 16,
    duration_sec: 42,
    resolution: '1280x720',
    fps: 30,
    source_mode: 'local_capture',
  });

  const sessionId = createBroadcastSession('Unit Test Broadcast', [
    { id: 1, name: 'Test YT', platform: 'youtube' },
  ]);

  try {
    assert.ok(listRecordings().some((r) => r.id === rec.id));
    finalizeBroadcastSession(sessionId, {
      durationSec: 42,
      status: 'completed',
      peakBitrateKbps: 3100,
      avgBitrateKbps: 2950,
      droppedFrames: 0,
      recordingId: rec.id,
    });
    const session = listBroadcastSessions(10).find((s) => s.id === sessionId);
    assert.ok(session);
    assert.equal(session.status, 'completed');
    assert.equal(session.avg_bitrate_kbps, 2950);
  } finally {
    deleteRecording(rec.id);
    assert.equal(fs.existsSync(absPath), false);
    getDb().prepare('DELETE FROM broadcast_sessions WHERE id = ?').run(sessionId);
  }
});

test('Encoder settings, preflight diagnostics, and compositor geometry math behave accurately', () => {
  const prevEnc = getEncoderSettings();
  try {
    const saved = updateEncoderSettings({ resolution: '1920x1080', fps: 60, videoBitrateKbps: 4500 });
    assert.equal(saved.resolution, '1920x1080');
    assert.equal(saved.fps, 60);
  } finally {
    updateEncoderSettings(prevEnc);
  }

  const preflight = runStudioPreflight();
  assert.equal(preflight.ffmpegAvailable, true);
  assert.equal(typeof preflight.ready, 'boolean');

  assert.deepEqual(parseResolutionDimensions('1920x1080'), { width: 1920, height: 1080 });
  const pip = computePiPRect(1280, 720, 'bottom-right', 25, 5);
  assert.equal(pip.w, 320);
  assert.equal(pip.h, 180);
  assert.equal(pip.x, 1280 - 320 - 64);

  const logoRect = computeLogoRect(1280, 720, 200, 100, {
    ...DEFAULT_LOGO_CONFIG,
    widthPct: 10,
    corner: 'top-left',
    offsetXPct: 5,
    offsetYPct: 5,
    respectSafeArea: false,
  });
  assert.equal(logoRect.w, 128);
  assert.equal(logoRect.h, 64);
  assert.equal(logoRect.x, 64);

  const ltPos = computeLowerThirdPosition(1280, 720, 500, 100, {
    ...DEFAULT_LOWER_THIRD,
    anchor: 'bottom-center',
    safeAreaMarginPct: 5,
  });
  assert.equal(ltPos.x, 390);
  assert.equal(ltPos.y, 720 - 100 - 36);

  assert.equal(computeBitrateHealth(2900, 3000, 0, 100), 'excellent');
  assert.equal(computeBitrateHealth(1000, 3000, 15, 100), 'poor');
  assert.equal(formatStudioClock(3665), '01:01:05');
});

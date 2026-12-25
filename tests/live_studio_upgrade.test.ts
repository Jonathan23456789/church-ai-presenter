// © 2026 Jonathan. All Rights Reserved.
import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { getDb } from '../server/db';
import { studioBroadcastEngine } from '../server/studioBroadcastEngine';
import {
  createAudioPreset,
  deleteAudioPreset,
  deleteRecording,
  getAudioMixerState,
  getMultiviewConfig,
  getPreviewProgramSettings,
  getRecordingSettings,
  getStudioStorageStats,
  listAudioPresets,
  listRecordings,
  renameRecording,
  resolveSafeUploadId,
  saveAudioMixerState,
  saveRecordingChunk,
  updateMultiviewConfig,
  updatePreviewProgramSettings,
  updateRecordingSettings,
} from '../server/studioService';
import {
  applyAudioChannelPreset,
  applyTransitionEasing,
  buildDefaultAudioChannels,
  buildDefaultMultiviewConfig,
  clampPan,
  computeWipeClipRect,
  formatStorageBytes,
  getMultiviewDimensions,
  isChannelClipping,
  reorderMultiviewTiles,
  sanitizeRecordingFilenamePrefix,
  shouldShowOverlayForScene,
} from '../src/shared/studioUtils';

test('Transition easing and directional wipe clip geometry calculate accurately', () => {
  assert.equal(applyTransitionEasing(0, 'linear'), 0);
  assert.equal(applyTransitionEasing(0.5, 'linear'), 0.5);
  assert.equal(applyTransitionEasing(1, 'linear'), 1);

  assert.equal(applyTransitionEasing(0.5, 'ease-in-out'), 0.5);
  assert.ok(applyTransitionEasing(0.25, 'cubic') < 0.25);
  assert.ok(applyTransitionEasing(0.25, 'ease-out') > 0.25);

  const wLeft = computeWipeClipRect(1280, 720, 0.5, 'wipe-left');
  assert.deepEqual(wLeft, { x: 640, y: 0, w: 640, h: 720 });

  const wRight = computeWipeClipRect(1280, 720, 0.25, 'wipe-right');
  assert.deepEqual(wRight, { x: 0, y: 0, w: 320, h: 720 });

  const wUp = computeWipeClipRect(1280, 720, 0.5, 'wipe-up');
  assert.deepEqual(wUp, { x: 0, y: 360, w: 1280, h: 360 });

  const wDown = computeWipeClipRect(1280, 720, 0.5, 'wipe-down');
  assert.deepEqual(wDown, { x: 0, y: 0, w: 1280, h: 360 });
});

test('Overlay scope rules isolate global vs per-scene visibility cleanly', () => {
  assert.equal(shouldShowOverlayForScene('global', [], 99), true);
  assert.equal(shouldShowOverlayForScene('global', [1], 99), true);
  assert.equal(shouldShowOverlayForScene('scene', [1, 3], 3), true);
  assert.equal(shouldShowOverlayForScene('scene', [1, 3], 2), false);
});

test('Multiview grid dimensions and drag-and-drop tile reordering behave predictably', () => {
  assert.deepEqual(getMultiviewDimensions('2x2'), { cols: 2, rows: 2, maxTiles: 4 });
  assert.deepEqual(getMultiviewDimensions('3x2'), { cols: 3, rows: 2, maxTiles: 6 });
  assert.deepEqual(getMultiviewDimensions('3x3'), { cols: 3, rows: 3, maxTiles: 9 });
  assert.deepEqual(getMultiviewDimensions('4x2'), { cols: 4, rows: 2, maxTiles: 8 });
  assert.deepEqual(getMultiviewDimensions('4x3'), { cols: 4, rows: 3, maxTiles: 12 });

  const cfg = buildDefaultMultiviewConfig();
  assert.ok(cfg.tiles.length >= 9);
  const firstId = cfg.tiles[0].id;
  const thirdId = cfg.tiles[2].id;
  const reordered = reorderMultiviewTiles(cfg.tiles, thirdId, firstId);
  assert.equal(reordered[0].id, thirdId);
  assert.equal(reordered[1].id, firstId);
});

test('Pro Audio Mixer defaults, DSP presets, pan clamping, and clipping threshold work accurately', () => {
  const channels = buildDefaultAudioChannels();
  assert.ok(channels.some((c) => c.id === 'mic-main'));
  assert.ok(channels.some((c) => c.id === 'mic-preacher'));
  assert.ok(channels.some((c) => c.id === 'mic-worship'));
  assert.ok(channels.some((c) => c.id === 'ext-interface'));
  assert.ok(channels.some((c) => c.id === 'master'));

  const preacher = applyAudioChannelPreset(channels[0], 'preacher');
  assert.equal(preacher.dsp.highPassEnabled, true);
  assert.equal(preacher.dsp.compressorEnabled, true);
  assert.equal(preacher.dsp.noiseGateEnabled, true);
  assert.ok(preacher.dsp.eqMidDb > 0);

  const worship = applyAudioChannelPreset(channels[0], 'worship');
  assert.equal(worship.noiseSuppression, false);
  assert.equal(worship.echoCancellation, false);

  assert.equal(clampPan(-2), -1);
  assert.equal(clampPan(2), 1);
  assert.equal(clampPan(0.35), 0.35);

  assert.equal(isChannelClipping(-0.4), true);
  assert.equal(isChannelClipping(-0.5), true);
  assert.equal(isChannelClipping(-1.2), false);
});

test('Recording filename sanitization and storage byte formatting handle edge cases safely', () => {
  assert.equal(sanitizeRecordingFilenamePrefix('Sunday Service!! 2026'), 'sunday-service-2026');
  assert.equal(sanitizeRecordingFilenamePrefix('   '), 'churchly-service');
  assert.equal(formatStorageBytes(0), '0 B');
  assert.equal(formatStorageBytes(2048), '2.0 KB');
  assert.equal(formatStorageBytes(5 * 1024 * 1024), '5.00 MB');
  assert.equal(formatStorageBytes(2 * 1024 * 1024 * 1024), '2.00 GB');
});

test('Database seeds 4 built-in church audio presets and preserves custom preset CRUD', () => {
  const db = getDb();
  const cols = db.prepare('PRAGMA table_info(broadcast_recordings)').all() as Array<{ name: string }>;
  assert.ok(cols.some((c) => c.name === 'status'));

  const presets = listAudioPresets();
  assert.ok(presets.length >= 4);
  assert.ok(presets.some((p) => p.name === 'Sunday Service' && p.is_builtin));
  assert.ok(presets.some((p) => p.name === 'Bible Study' && p.is_builtin));
  assert.ok(presets.some((p) => p.name === 'Worship Meeting' && p.is_builtin));
  assert.ok(presets.some((p) => p.name === 'Special Event' && p.is_builtin));

  const custom = createAudioPreset({
    name: 'Test Choir Night',
    name_ar: 'تجربة كورال',
    channels: buildDefaultAudioChannels(),
  });
  try {
    assert.equal(custom.is_builtin, false);
    assert.ok(listAudioPresets().some((p) => p.id === custom.id));
  } finally {
    deleteAudioPreset(custom.id);
  }
});

test('Preview/Program, Multiview, Audio Mixer, and Recording settings persist to SQLite cleanly', () => {
  const prevPvw = getPreviewProgramSettings();
  const prevMv = getMultiviewConfig();
  const prevAudio = getAudioMixerState();
  const prevRec = getRecordingSettings();

  try {
    const pvw = updatePreviewProgramSettings({
      confirmProgramSwitch: true,
      transitionType: 'wipe-left',
      transitionEasing: 'cubic',
      logoScope: 'scene',
      logoSceneIds: [1, 2],
    });
    assert.equal(pvw.confirmProgramSwitch, true);
    assert.equal(pvw.transitionType, 'wipe-left');
    assert.deepEqual(getPreviewProgramSettings().logoSceneIds, [1, 2]);

    const mv = updateMultiviewConfig({ layout: '4x2', qualityMode: 'high' });
    assert.equal(mv.layout, '4x2');
    assert.equal(getMultiviewConfig().qualityMode, 'high');

    const modifiedAudio = prevAudio.map((c) => (c.id === 'mic-main' ? { ...c, pan: 0.4, gain: 1.25 } : c));
    saveAudioMixerState(modifiedAudio);
    const reloadedAudio = getAudioMixerState().find((c) => c.id === 'mic-main');
    assert.equal(reloadedAudio?.pan, 0.4);
    assert.equal(reloadedAudio?.gain, 1.25);

    const rec = updateRecordingSettings({
      format: 'mp4_server',
      filenamePrefix: 'Evening Prayer',
      autoRecordWithStream: true,
    });
    assert.equal(rec.format, 'mp4_server');
    assert.equal(rec.filenamePrefix, 'evening-prayer');
    assert.equal(getRecordingSettings().autoRecordWithStream, true);
  } finally {
    updatePreviewProgramSettings(prevPvw);
    updateMultiviewConfig(prevMv);
    saveAudioMixerState(prevAudio);
    updateRecordingSettings(prevRec);
  }
});

test('Storage telemetry, chunked upload assembly, FFmpeg MP4 transcode, and inline rename work end-to-end', async () => {
  const stats = getStudioStorageStats();
  assert.ok(stats.recordingsDir.includes('recordings'));
  assert.ok(stats.diskFreeBytes >= 0);

  assert.equal(resolveSafeUploadId('../bad_id'), 'bad_id');
  assert.equal(resolveSafeUploadId('../x'), null);
  assert.equal(resolveSafeUploadId('x'), null);

  // Generate a real tiny valid WebM test clip via FFmpeg lavfi so transcodeWebmToMp4 converts a genuine media stream
  const tmpWebm = path.join(os.tmpdir(), `churchly_test_${Date.now()}.webm`);
  const gen = spawnSync('ffmpeg', [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc=duration=1:size=320x180:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=1',
    '-c:v',
    'libvpx',
    '-c:a',
    'libvorbis',
    tmpWebm,
  ]);
  assert.equal(gen.status, 0, 'FFmpeg lavfi WebM fixture generation should succeed');
  const fullBuf = fs.readFileSync(tmpWebm);
  fs.unlinkSync(tmpWebm);

  const mid = Math.floor(fullBuf.length / 2);
  const uploadId = `test_chunk_${Date.now()}`;
  saveRecordingChunk(uploadId, 0, fullBuf.subarray(0, mid));
  saveRecordingChunk(uploadId, 1, fullBuf.subarray(mid));

  const rec = await studioBroadcastEngine.finalizeChunkedRecording({
    uploadId,
    title: 'Chunked MP4 Test Service',
    durationSec: 2,
    format: 'mp4_server',
    resolution: '1280x720',
    fps: 30,
    filenamePrefix: 'qa-unit-service',
  });

  try {
    assert.equal(rec.format, 'mp4');
    assert.ok(rec.filename.startsWith('qa-unit-service_'));
    assert.ok(rec.file_size > 1000);
    assert.ok(listRecordings().some((r) => r.id === rec.id));

    const renamed = renameRecording(rec.id, 'Renamed Sunday Night Recording');
    assert.equal(renamed.title, 'Renamed Sunday Night Recording');
  } finally {
    deleteRecording(rec.id);
  }
});

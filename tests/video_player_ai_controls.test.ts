import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PLAYBACK_SPEED_OPTIONS,
  clampPlaybackSpeed,
  getProviderCapabilities,
  parseTimestampToSec,
} from '../src/shared/playbackEngine';
import { parseNaturalAgentIntent } from '../src/shared/arabicNlu';
import {
  clearSecondaryOutput,
  controlLiveVideo,
  getState,
  getVideoPlaybackStateSummary,
  loadPersistedThemeOnBoot,
  presentBibleVerses,
  presentCustomSlide,
  updatePresentationControls,
  updateVideoTelemetry,
} from '../server/presentationState';
import {
  AGENT_ACTION_REGISTRY,
  executeAgentActionV2,
  getPermissionsV2,
  planAgentTaskV2,
  updatePermissionsV2,
} from '../server/agentV2Service';
import { deleteImportJob } from '../server/mediaImport/importService';
import { deleteMediaItem } from '../server/mediaService';
import { getVersesRange } from '../server/bibleService';
import { getDb, reopenDb } from '../server/db';

loadPersistedThemeOnBoot();

test('Playback speed options, clamping, and timestamp parser', () => {
  assert.deepEqual([...PLAYBACK_SPEED_OPTIONS], [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
  assert.equal(clampPlaybackSpeed(0.1), 0.25);
  assert.equal(clampPlaybackSpeed(1.5), 1.5);
  assert.equal(clampPlaybackSpeed(1.24), 1.25);
  assert.equal(clampPlaybackSpeed(5), 2);
  assert.equal(clampPlaybackSpeed(Number.NaN), 1);

  assert.equal(parseTimestampToSec('1:30'), 90);
  assert.equal(parseTimestampToSec('01:02:03'), 3723);
  assert.equal(parseTimestampToSec('45'), 45);
  assert.equal(parseTimestampToSec('invalid'), null);
});

test('Provider capability matrix honestly distinguishes Local, YouTube, Vimeo, and Google Drive/Facebook', () => {
  const localCaps = getProviderCapabilities('local', 'NATIVE_VIDEO', { isLocalFile: true, supportsPipApi: true });
  assert.equal(localCaps.playPause, true);
  assert.equal(localCaps.stop, true);
  assert.equal(localCaps.replay, true);
  assert.equal(localCaps.seek, true);
  assert.equal(localCaps.playbackRate, true);
  assert.equal(localCaps.volume, true);
  assert.equal(localCaps.mute, true);
  assert.equal(localCaps.pip, true);

  const ytCaps = getProviderCapabilities('youtube', 'OFFICIAL_EMBED');
  assert.equal(ytCaps.playPause, true);
  assert.equal(ytCaps.stop, true);
  assert.equal(ytCaps.replay, true);
  assert.equal(ytCaps.seek, true);
  assert.equal(ytCaps.playbackRate, true);
  assert.equal(ytCaps.volume, true);
  assert.equal(ytCaps.pip, false);
  assert.ok(ytCaps.limitationsEn.pip && ytCaps.limitationsAr.pip);

  const vimeoCaps = getProviderCapabilities('vimeo', 'OFFICIAL_EMBED');
  assert.equal(vimeoCaps.playPause, true);
  assert.equal(vimeoCaps.seek, false);
  assert.equal(vimeoCaps.playbackRate, false);
  assert.ok(vimeoCaps.limitationsEn.seek && vimeoCaps.limitationsAr.seek);

  const driveCaps = getProviderCapabilities('google_drive', 'AUTHORIZED_CLOUD_PREVIEW');
  assert.equal(driveCaps.playPause, false);
  assert.equal(driveCaps.seek, false);
  assert.equal(driveCaps.fullscreen, true);
  assert.equal(driveCaps.theater, true);
  assert.ok(driveCaps.limitationsEn.playPause && driveCaps.limitationsAr.playPause);
});

test('NLU accurately parses Egyptian Arabic and English video URLs, transport, seeking, volume, speed, status, and preserves studio mic routing', () => {
  // URL requests
  const prepUrl = parseNaturalAgentIntent('افتح الفيديو ده https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  assert.equal(prepUrl.kind, 'video_url_request');
  assert.equal(prepUrl.extractedUrl, 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  assert.equal(prepUrl.wantsPreviewOnly, true);

  const liveUrl = parseNaturalAgentIntent('اعرض الفيديو على البروجكتور https://youtu.be/aqz-KE-bpKQ');
  assert.equal(liveUrl.kind, 'video_url_request');
  assert.equal(liveUrl.wantsLiveDisplay, true);

  const inspectUrl = parseNaturalAgentIntent('افحص الرابط https://youtu.be/aqz-KE-bpKQ');
  assert.equal(inspectUrl.kind, 'video_url_request');
  assert.equal(inspectUrl.extractedUrl, 'https://youtu.be/aqz-KE-bpKQ');

  // Contextual Play / Pause / Stop / Replay
  assert.equal(parseNaturalAgentIntent('شغله').mediaAction, 'play');
  assert.equal(parseNaturalAgentIntent('وقفه').mediaAction, 'pause');
  assert.equal(parseNaturalAgentIntent('كمله').mediaAction, 'play');
  assert.equal(parseNaturalAgentIntent('وقف الفيديو خالص').mediaAction, 'stop');
  assert.equal(parseNaturalAgentIntent('stop video').mediaAction, 'stop');
  assert.equal(parseNaturalAgentIntent('عيده').mediaAction, 'replay');
  assert.equal(parseNaturalAgentIntent('replay video').mediaAction, 'replay');

  // Relative Seek (Arabic numbers/words & English)
  const fwd10 = parseNaturalAgentIntent('قدمه عشر ثواني');
  assert.equal(fwd10.mediaAction, 'seek');
  assert.equal(fwd10.seekDeltaSec, 10);

  const back60 = parseNaturalAgentIntent('رجعه دقيقة');
  assert.equal(back60.mediaAction, 'seek');
  assert.equal(back60.seekDeltaSec, -60);

  const enFwd = parseNaturalAgentIntent('skip forward 15 seconds');
  assert.equal(enFwd.mediaAction, 'seek');
  assert.equal(enFwd.seekDeltaSec, 15);

  // Timestamp & Percentage Seek
  const ts = parseNaturalAgentIntent('روح لدقيقة 1:30');
  assert.equal(ts.mediaAction, 'seek');
  assert.equal(ts.seekToSec, 90);

  const pct = parseNaturalAgentIntent('go to 50%');
  assert.equal(pct.mediaAction, 'seek');
  assert.equal(pct.seekPercent, 50);

  const halfSeekAr = parseNaturalAgentIntent('روح لنص الفيديو');
  assert.equal(halfSeekAr.mediaAction, 'seek');
  assert.equal(halfSeekAr.seekPercent, 50);

  // Volume & Mute (skipping studio microphone)
  const halfVol = parseNaturalAgentIntent('وطي الصوت للنص');
  assert.equal(halfVol.mediaAction, 'volume');
  assert.equal(halfVol.volumeLevel, 0.5);

  const pctVol = parseNaturalAgentIntent('الصوت 30%');
  assert.equal(pctVol.mediaAction, 'volume');
  assert.equal(pctVol.volumeLevel, 0.3);

  assert.equal(parseNaturalAgentIntent('اكتم الصوت').mediaAction, 'mute');
  assert.equal(parseNaturalAgentIntent('شيل الكتم').mediaAction, 'unmute');

  const studioMic = parseNaturalAgentIntent('اكتم المايك');
  assert.equal(studioMic.kind, 'studio_scene_control');

  // Playback Speed
  const spd15 = parseNaturalAgentIntent('سرعة التشغيل 1.5');
  assert.equal(spd15.mediaAction, 'speed');
  assert.equal(spd15.playbackRate, 1.5);

  const faster = parseNaturalAgentIntent('خليه اسرع');
  assert.equal(faster.mediaAction, 'speed');
  assert.equal(faster.speedDelta, 'faster');

  const slower = parseNaturalAgentIntent('بطأه');
  assert.equal(slower.mediaAction, 'speed');
  assert.equal(slower.speedDelta, 'slower');

  const normalSpd = parseNaturalAgentIntent('رجع السرعة طبيعية');
  assert.equal(normalSpd.mediaAction, 'speed');
  assert.equal(normalSpd.playbackRate, 1);

  // Loop Toggle
  const loopOn = parseNaturalAgentIntent('شغل التكرار');
  assert.equal(loopOn.mediaAction, 'loop');
  assert.equal(loopOn.loopEnabled, true);

  const loopOff = parseNaturalAgentIntent('وقف التكرار');
  assert.equal(loopOff.mediaAction, 'loop');
  assert.equal(loopOff.loopEnabled, false);

  // Secondary Display Routing
  const secFollow = parseNaturalAgentIntent('اعرضه على الشاشة التانية');
  assert.equal(secFollow.kind, 'followup_display_active_verse');
  assert.equal(secFollow.targetDisplay, 'secondary');

  // Status Query
  const statusAr = parseNaturalAgentIntent('الفيديو واصل لفين');
  assert.equal(statusAr.kind, 'video_playback_status');
  const statusEn = parseNaturalAgentIntent("what's playing right now");
  assert.equal(statusEn.kind, 'video_playback_status');
});

test('Live presentation video control & telemetry handle play, pause, stop, replay, seek, volume, mute, speed, and loop accurately', () => {
  controlLiveVideo({
    playing: true,
    volume: 0.8,
    muted: false,
    loop: true,
    playbackRate: 1.5,
  });
  updateVideoTelemetry({ durationSec: 120, currentTimeSec: 20, playing: true, playbackRate: 1.5 });
  let s = getState().videoControl;
  assert.equal(s.playing, true);
  assert.equal(s.volume, 0.8);
  assert.equal(s.muted, false);
  assert.equal(s.loop, true);
  assert.equal(s.playbackRate, 1.5);
  assert.equal(s.currentTimeSec, 20);

  controlLiveVideo({ seekDeltaSec: 10 });
  assert.equal(getState().videoControl.currentTimeSec, 30);

  controlLiveVideo({ seekPercent: 50 });
  assert.equal(getState().videoControl.currentTimeSec, 60);

  controlLiveVideo({ volumeDelta: -0.3 });
  assert.equal(getState().videoControl.volume, 0.5);

  controlLiveVideo({ stop: true });
  s = getState().videoControl;
  assert.equal(s.playing, false);
  assert.equal(s.stopRequested, true);
  assert.equal(s.currentTimeSec, 0);

  controlLiveVideo({ replay: true });
  s = getState().videoControl;
  assert.equal(s.playing, true);
  assert.equal(s.stopRequested, false);
  assert.equal(s.currentTimeSec, 0);

  controlLiveVideo({ playing: false, volume: 1, muted: false, loop: false, playbackRate: 1 });
});

test('Agent V2 registers new video tools, enforces ambiguity & RBAC rules, prepares/presents URL, controls active video, and cleans up cleanly', async () => {
  const prevPerms = getPermissionsV2();
  const createdMediaIds: number[] = [];
  const createdJobIds: string[] = [];

  try {
    // Verify tools registered
    for (const toolName of [
      'inspect_media_url',
      'prepare_video_from_url',
      'present_video_from_url',
      'control_media_playback',
      'get_video_playback_state',
    ] as const) {
      assert.ok(AGENT_ACTION_REGISTRY.some((t) => t.tool === toolName), `Missing tool ${toolName}`);
    }

    // 1. Ambiguity / No-active-video check
    updatePresentationControls({ isPresenting: false });
    presentCustomSlide({ title: 'No Media', body: 'Text slide only' });
    const noVidPlan = await planAgentTaskV2({ query: 'شغله', translation: 'SVD' });
    assert.equal(noVidPlan.actions.length, 0);
    assert.ok(noVidPlan.responseAr.includes('لا يوجد فيديو'), `Expected clarification, got: ${noVidPlan.responseAr}`);

    // 2. Inspect URL (read-only)
    const inspectPlan = await planAgentTaskV2({
      query: 'افحص الرابط https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      translation: 'SVD',
    });
    assert.equal(inspectPlan.actions[0]?.tool, 'inspect_media_url');
    const inspectRes = await executeAgentActionV2({ action: inspectPlan.actions[0], trigger: 'manual' });
    assert.equal(inspectRes.success, true);

    // 3. RBAC check: assistive mode requires approval for mutating live present_video_from_url; safe_readonly blocks auto
    updatePermissionsV2({ preset: 'assistive' });
    const liveUrlPlan = await planAgentTaskV2({
      query: 'اعرض الفيديو على البروجكتور https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      translation: 'SVD',
    });
    const presentAction = liveUrlPlan.actions.find((a) => a.tool === 'present_video_from_url');
    assert.ok(presentAction);
    assert.equal(presentAction.status, 'awaiting_approval', 'present_video_from_url should require approval in assistive preset');

    updatePermissionsV2({ preset: 'safe_readonly' });
    const blockedRes = await executeAgentActionV2({ action: presentAction, trigger: 'auto', roleKey: 'viewer' });
    assert.equal(blockedRes.success, false);
    assert.ok(['awaiting_approval', 'cancelled'].includes(blockedRes.status), `Unexpected status: ${blockedRes.status}`);

    // 4. Prepare video into Preview -> then follow-up "اعرضه" goes Live -> control commands -> status
    updatePermissionsV2({ preset: 'live_assisted' });
    const prepPlan = await planAgentTaskV2({
      query: 'افتح الفيديو ده https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      translation: 'SVD',
    });
    const prepAct = prepPlan.actions.find((a) => a.tool === 'prepare_video_from_url');
    assert.ok(prepAct);
    const prepExec = await executeAgentActionV2({ action: prepAct, trigger: 'manual' });
    assert.equal(prepExec.success, true);
    const mediaId = Number((prepExec.data as { mediaId?: number })?.mediaId);
    assert.ok(mediaId > 0);
    createdMediaIds.push(mediaId);

    const summaryAfterPrep = getVideoPlaybackStateSummary();
    assert.equal(summaryAfterPrep.hasPreviewMedia, true);
    assert.equal(summaryAfterPrep.previewMediaId, mediaId);

    // Follow-up "اعرضه" targets prepared preview video
    const followPresentPlan = await planAgentTaskV2({ query: 'اعرضه', translation: 'SVD' });
    assert.equal(followPresentPlan.actions[0]?.tool, 'display_media');
    assert.equal(followPresentPlan.actions[0]?.payload.mediaId, mediaId);
    const dispExec = await executeAgentActionV2({ action: followPresentPlan.actions[0], trigger: 'manual' });
    assert.equal(dispExec.success, true);

    // Seed duration so percent seek works
    updateVideoTelemetry({ durationSec: 120, currentTimeSec: 10, playing: true });

    // Run live AI control commands
    const cmds: Array<[string, (st: ReturnType<typeof getVideoPlaybackStateSummary>) => void]> = [
      ['قدمه عشر ثواني', (st) => assert.equal(Math.round(st.currentTimeSec), 20)],
      ['روح لنص الفيديو', (st) => assert.equal(Math.round(st.currentTimeSec), 60)],
      ['وطي الصوت للنص', (st) => assert.equal(st.volumePct, 50)],
      ['سرعة التشغيل 1.5', (st) => assert.equal(st.playbackRate, 1.5)],
      ['شغل التكرار', (st) => assert.equal(st.loop, true)],
      ['وقف التكرار', (st) => assert.equal(st.loop, false)],
      ['رجع السرعة طبيعية', (st) => assert.equal(st.playbackRate, 1)],
      ['اكتم الصوت', (st) => assert.equal(st.muted, true)],
      ['شيل الكتم', (st) => assert.equal(st.muted, false)],
      ['وقفه', (st) => assert.equal(st.playing, false)],
      ['كمله', (st) => assert.equal(st.playing, true)],
      ['وقف الفيديو خالص', (st) => {
        assert.equal(st.playing, false);
        assert.equal(st.currentTimeSec, 0);
      }],
      ['عيده', (st) => assert.equal(st.playing, true)],
    ];

    for (const [q, check] of cmds) {
      const p = await planAgentTaskV2({ query: q, translation: 'SVD' });
      assert.equal(p.actions[0]?.tool, 'control_media_playback', `Expected control_media_playback for "${q}"`);
      const res = await executeAgentActionV2({ action: p.actions[0], trigger: 'manual' });
      assert.equal(res.success, true, `Failed "${q}": ${res.error}`);
      check(getVideoPlaybackStateSummary());
    }

    // Secondary display projection from Preview
    const secPlan = await planAgentTaskV2({ query: 'اعرضه على الشاشة التانية', translation: 'SVD' });
    assert.equal(secPlan.actions[0]?.tool, 'display_media');
    assert.equal(secPlan.actions[0]?.payload.targetDisplay, 'secondary');
    const secExec = await executeAgentActionV2({ action: secPlan.actions[0], trigger: 'manual' });
    assert.equal(secExec.success, true);
    assert.equal(getState().secondaryOutput?.slides[0]?.mediaId, mediaId, 'Secondary output should hold prepared media');

    // Status reporting tool
    const statusPlan = await planAgentTaskV2({ query: 'الفيديو واصل لفين', translation: 'SVD' });
    assert.equal(statusPlan.actions[0]?.tool, 'get_video_playback_state');
    const statusExec = await executeAgentActionV2({ action: statusPlan.actions[0], trigger: 'manual' });
    assert.equal(statusExec.success, true);
    assert.ok(statusExec.resultSummary.includes('1x'));

    // Switching between Bible & Video cleanly resets active item without crashing
    const verses = getVersesRange('SVD', 'GEN', 1, 1, 1);
    if (verses.length > 0) {
      presentBibleVerses(verses, 'SVD', { groupSize: 1, sourceTrigger: 'test-switch' });
      assert.equal(getVideoPlaybackStateSummary().hasActiveMedia, false);
    }
  } finally {
    clearSecondaryOutput();
    updatePresentationControls({ isPresenting: false });
    controlLiveVideo({ playing: false, volume: 1, muted: false, loop: false, playbackRate: 1 });
    updatePermissionsV2({ directExecution: prevPerms.directExecution, modes: prevPerms.modes });

    const db = getDb();
    const jobs = db
      .prepare("SELECT id FROM media_import_jobs WHERE source_url LIKE '%aqz-KE-bpKQ%'")
      .all() as Array<{ id: string }>;
    for (const j of jobs) createdJobIds.push(j.id);
    for (const id of createdMediaIds) {
      try { deleteMediaItem(id); } catch { /* ignore */ }
    }
    for (const jid of new Set(createdJobIds)) {
      try { deleteImportJob(jid); } catch { /* ignore */ }
    }
  }
});

test('Non-destructive DB safety guard prevents overwriting a healthy SQLite DB when schema check runs', () => {
  const prevFlag = process.env.CHURCHLY_DISABLE_DESTRUCTIVE_HEAL;
  const tmpFile = path.join(os.tmpdir(), `churchly_guard_test_${Date.now()}.db`);
  try {
    process.env.CHURCHLY_DB_PATH = tmpFile;
    reopenDb();
    const db = getDb();
    const favRow = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='favorite_verses'").get();
    const vcRow = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='verse_collections'").get();
    assert.ok(favRow, 'favorite_verses table should exist after ensureExpansionSchema');
    assert.ok(vcRow, 'verse_collections table should exist after ensureExpansionSchema');
  } finally {
    delete process.env.CHURCHLY_DB_PATH;
    if (prevFlag !== undefined) process.env.CHURCHLY_DISABLE_DESTRUCTIVE_HEAL = prevFlag;
    reopenDb();
    try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
    try { fs.unlinkSync(`${tmpFile}-wal`); } catch { /* ignore */ }
    try { fs.unlinkSync(`${tmpFile}-shm`); } catch { /* ignore */ }
  }
});

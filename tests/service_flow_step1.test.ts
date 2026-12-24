import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeDb, reopenDb, getDb } from '../server/db';
import {
  addPlaylistCue,
  duplicatePlaylistCue,
  togglePlaylistCueSkipped,
  movePlaylistCue,
  activatePlaylistCue,
  clearServicePlaylist,
  triggerServiceCue,
  dismissServiceCue,
  triggerSpeakerHandoff,
  acknowledgeSpeakerHandoff,
  emergencySkipCurrent,
  emergencyJumpToCue,
  emergencyInsertUnscheduled,
  emergencyReturnToInterrupted,
  emergencyBlackoutStop,
  getRecoverySessionInfo,
  resolvePendingRecoverySession,
  getState,
  getProjectorSafeState,
  presentCustomSlide,
  controlStageTimer,
  updatePresentationControls,
} from '../server/presentationState';
import {
  upsertLiveServiceNote,
  listLiveServiceNotes,
  deleteLiveServiceNote,
  getPendingRecoverySession,
} from '../server/serviceFlowService';
import {
  calculateTotalDurationSec,
  computeServiceTimelineMetrics,
  convertSectionsToPlaylistCues,
} from '../src/shared/servicePlannerUtils';
import type { ServicePlanSection } from '../src/shared/types';

test('Step 1: Service Flow, Timeline, Cues, Handoff, Emergency, Private Notes & Crash Recovery (#1-#7)', async (t) => {
  const prevDbPath = process.env.CHURCHLY_DB_PATH;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-step1-'));
  const isolatedDbPath = path.join(tmpDir, 'step1_isolated.db');
  process.env.CHURCHLY_DB_PATH = isolatedDbPath;
  reopenDb();

  t.after(() => {
    clearServicePlaylist();
    closeDb();
    if (prevDbPath === undefined) {
      delete process.env.CHURCHLY_DB_PATH;
    } else {
      process.env.CHURCHLY_DB_PATH = prevDbPath;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  await t.test('#1 Smart Service Flow: sections, speaker/cue metadata, duplicate, skip & reorder', () => {
    clearServicePlaylist();
    const sections: ServicePlanSection[] = [
      {
        id: 'sec-1',
        sectionType: 'opening',
        title: 'Opening Prayer',
        durationSec: 300,
        speakerName: 'Elder Mark',
        cueNote: 'Dim house lights 50%',
        cueKind: 'lighting',
        skipped: false,
        notes: 'Welcome to Sunday Worship',
      },
      {
        id: 'sec-2',
        sectionType: 'hymns',
        title: 'Choir Special',
        durationSec: 240,
        speakerName: 'Choir Team',
        skipped: true,
        notes: 'Choir anthem',
      },
      {
        id: 'sec-3',
        sectionType: 'sermon',
        title: 'Sunday Sermon',
        durationSec: 1800,
        speakerName: 'Pastor John',
        cueNote: 'Turn on pulpit mic',
        cueKind: 'audio',
        skipped: false,
        notes: 'John 3:16 Exposition',
      },
    ];

    assert.equal(calculateTotalDurationSec(sections), 2100, 'Skipped segment duration excluded from total');
    const converted = convertSectionsToPlaylistCues(sections);
    assert.equal(converted.length, 3);
    assert.equal(converted[0].speakerName, 'Elder Mark');
    assert.equal(converted[0].cueKind, 'lighting');
    assert.equal(converted[1].skipped, true);

    addPlaylistCue({
      title: 'Welcome Slide',
      itemType: 'custom',
      durationSec: 180,
      speakerName: 'Deacon Sam',
      cueNote: 'Ready mic 1',
      cueKind: 'audio',
      customSlide: { title: 'Welcome Slide', body: 'Blessed Morning' },
    });
    addPlaylistCue({
      title: 'Closing Benediction',
      itemType: 'custom',
      durationSec: 120,
      speakerName: 'Pastor John',
      customSlide: { title: 'Closing Benediction', body: 'Grace & Peace' },
    });

    let st = getState();
    assert.equal(st.servicePlaylist.length, 2);
    const firstId = st.servicePlaylist[0].id;
    st = duplicatePlaylistCue(firstId);
    assert.equal(st.servicePlaylist.length, 3);
    assert.ok(st.servicePlaylist[1].title.includes('(Copy)'));

    const dupId = st.servicePlaylist[1].id;
    st = togglePlaylistCueSkipped(dupId, true);
    assert.equal(st.servicePlaylist[1].skipped, true);

    st = movePlaylistCue(dupId, 'down');
    assert.equal(st.servicePlaylist[2].id, dupId);
  });

  await t.test('#2 Dynamic Service Timeline tracks current/previous/upcoming and variance', () => {
    const st = getState();
    const firstId = st.servicePlaylist[0].id;
    const afterAct = activatePlaylistCue(firstId, 'live');
    assert.ok(afterAct.serviceTimeline);
    assert.equal(afterAct.serviceTimeline?.currentSegmentTitle, 'Welcome Slide');
    assert.equal(afterAct.serviceTimeline?.nextSegmentTitle, 'Closing Benediction');

    const metrics = computeServiceTimelineMetrics(afterAct.serviceTimeline, Date.now() + 5000);
    assert.ok(metrics.actualElapsedSec >= 4);
    assert.ok(metrics.remainingSec >= 0);
  });

  await t.test('#3 Service Cue System creates & dismisses discreet operator reminders without auto-execution', () => {
    const beforeTitle = getState().activeTitle;
    const withCue = triggerServiceCue({
      title: 'Switch camera 2',
      note: 'Standby pulpit shot',
      cueKind: 'video',
    });
    const cue = (withCue.serviceCues || []).find((c) => c.title === 'Switch camera 2');
    assert.ok(cue);
    assert.equal(cue.dismissed, false);
    assert.equal(getState().activeTitle, beforeTitle, 'Triggering cue must NOT change live slide');

    const afterDismiss = dismissServiceCue(cue.id);
    const dismissedCue = (afterDismiss.serviceCues || []).find((c) => c.id === cue.id);
    assert.equal(dismissedCue?.dismissed, true);
  });

  await t.test('#4 Speaker Handoff syncs to StageDisplay and supports stage acknowledgment', () => {
    const handed = triggerSpeakerHandoff({
      fromSpeaker: 'Deacon Sam',
      toSpeaker: 'Pastor John',
      segmentTitle: 'Sermon Time',
      message: 'Please step up now',
    });
    assert.ok(handed.speakerHandoff?.activeHandoff);
    assert.equal(handed.speakerHandoff?.activeHandoff?.toSpeaker, 'Pastor John');
    assert.equal(handed.speakerHandoff?.activeHandoff?.acknowledged, false);
    assert.equal(handed.stageDisplay?.speakerHandoff?.activeHandoff?.toSpeaker, 'Pastor John');

    const acked = acknowledgeSpeakerHandoff();
    assert.equal(acked.speakerHandoff?.activeHandoff?.acknowledged, true);
    assert.equal(acked.speakerHandoff?.currentSpeaker, 'Pastor John');
    assert.equal(acked.stageDisplay?.speakerHandoff?.activeHandoff?.acknowledged, true);
  });

  await t.test('#5 Emergency Controls: skip, jump, insert unscheduled preserving plan, return, and confirmed blackout', () => {
    const beforePlaylistCount = getState().servicePlaylist.length;
    const inserted = emergencyInsertUnscheduled({
      title: 'Urgent Parking Notice',
      body: 'Please move white sedan plate 123',
      speakerName: 'Usher Lead',
    });
    assert.equal(inserted.activeTitle, 'Urgent Parking Notice');
    assert.equal(inserted.servicePlaylist.length, beforePlaylistCount, 'Unscheduled insert must preserve service playlist');
    assert.ok((inserted.emergencyInterruptedCount || 0) >= 1);

    const returned = emergencyReturnToInterrupted();
    assert.equal(returned.activeTitle, 'Welcome Slide');
    assert.equal(returned.emergencyInterruptedCount, 0);

    const jumped = emergencyJumpToCue(returned.servicePlaylist[1].id);
    assert.equal(jumped.activeTitle, 'Closing Benediction');

    // Reset back to first cue and test emergency skip
    activatePlaylistCue(jumped.servicePlaylist[0].id, 'live');
    const skippedFwd = emergencySkipCurrent();
    assert.equal(skippedFwd.activeTitle, 'Closing Benediction');

    // Blackout must require explicit confirm: true
    assert.throws(() => emergencyBlackoutStop({ confirm: false }), /confirmation/i);
    const blackedOut = emergencyBlackoutStop({ confirm: true });
    assert.equal(blackedOut.isBlackScreen, true);
    assert.equal(blackedOut.isPresenting, false);
  });

  await t.test('#6 Private Live Service Notes persist in SQLite with search & delete', () => {
    const created = upsertLiveServiceNote({
      segment_id: 'cue-1',
      segment_title: 'Sunday Sermon',
      note_text: 'Sound level good, follow up with choir',
      timestamp_sec: 420,
    });
    assert.ok(created.id > 0);

    const updated = upsertLiveServiceNote({
      id: created.id,
      segment_id: 'cue-1',
      segment_title: 'Sunday Sermon',
      note_text: 'Sound level adjusted +2dB cleanly',
      timestamp_sec: 435,
    });
    assert.equal(updated.id, created.id);
    assert.ok(updated.note_text.includes('+2dB'));

    const searched = listLiveServiceNotes({ q: '+2dB' });
    assert.equal(searched.length, 1);
    assert.equal(deleteLiveServiceNote(created.id), true);
    assert.equal(listLiveServiceNotes({ q: '+2dB' }).length, 0);
  });

  await t.test('#7 Crash Recovery saves single active checkpoint & recovers safely without hardware auto-restart', () => {
    clearServicePlaylist();
    presentCustomSlide({ title: 'Live Word Slide', body: 'Psalm 23:1', sourceTrigger: 'manual' });
    addPlaylistCue({
      title: 'Recovery Cue A',
      itemType: 'custom',
      durationSec: 120,
      customSlide: { title: 'Recovery Cue A', body: 'Body A' },
    });
    controlStageTimer({ action: 'start' });
    updatePresentationControls({ isMicListening: true });

    const db = getDb();
    const countRow = db.prepare('SELECT COUNT(*) as cnt FROM service_recovery_sessions').get() as { cnt: number };
    assert.equal(countRow.cnt, 1, 'Single-row checkpoint prevents duplicate recovery rows');

    // Simulate process reload via DB reopen
    reopenDb();
    const pending = getPendingRecoverySession();
    assert.ok(pending);
    assert.ok(getRecoverySessionInfo());

    assert.throws(
      () => resolvePendingRecoverySession({ action: 'resume', confirm: false }),
      /confirmation/i
    );

    const resumed = resolvePendingRecoverySession({ action: 'resume', confirm: true });
    assert.equal(resumed.action, 'resume');
    assert.equal(resumed.state.isMicListening, false, 'Crash recovery MUST NOT auto-restart microphone');
    assert.equal(resumed.state.videoControl.playing, false, 'Crash recovery MUST NOT auto-restart media playback');
    assert.equal(resumed.state.stageDisplay?.timer.running, false, 'Crash recovery MUST NOT auto-restart running timer');
    assert.equal(resumed.state.servicePlaylist.length, 1);

    // Start new session clears pending cleanly
    presentCustomSlide({ title: 'Another Live Slide', body: 'Psalm 1:1', sourceTrigger: 'manual' });
    const startedNew = resolvePendingRecoverySession({ action: 'start_new', confirm: true });
    assert.equal(startedNew.action, 'start_new');
    assert.equal(startedNew.state.servicePlaylist.length, 0);
    assert.equal(getPendingRecoverySession(), null);
  });

  await t.test('Privacy Contract: /present projector payload strips all operator-private Step 1 fields', () => {
    triggerServiceCue({ title: 'Private Operator Cue', note: 'Never show on projector' });
    triggerSpeakerHandoff({ toSpeaker: 'Private Speaker', message: 'Never show on projector' });
    const safe = getProjectorSafeState() as unknown as Record<string, unknown>;
    assert.equal(safe.stageDisplay, undefined);
    assert.deepEqual(safe.serviceCues, []);
    assert.equal(safe.speakerHandoff, undefined);
    assert.equal(safe.serviceTimeline, undefined);
    assert.equal(safe.activeCueId, undefined);
    assert.equal(safe.emergencyInterruptedCount, undefined);
    assert.deepEqual(safe.pendingSuggestions, []);
    assert.equal(safe.lastTranscript, '');
  });
});

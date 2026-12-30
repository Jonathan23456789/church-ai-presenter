import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeDb, reopenDb, getDb } from '../server/db';
import { createHymn, deleteHymn } from '../server/hymnService';
import {
  createWorshipSet,
  getWorshipSetById,
  reorderWorshipSetItems,
} from '../server/worshipService';
import {
  attachWorshipSetToServicePlan,
  saveServicePlanV2,
} from '../server/expansionService';
import { computeServicePlanReadiness } from '../server/ecosystemService';
import { loadServicePlanToPlaylist } from '../server/agentV2Service';
import {
  activatePlaylistCue,
  addPlaylistCue,
  clearServicePlaylist,
  getProjectorSafeState,
  getState,
  launchPreparedServicePlan,
  queueWorshipSetToService,
  validateServicePlaylistReadiness,
} from '../server/presentationState';

test('P5-B3: Service Preparation -> Worship Set -> Playlist Workflow & Readiness Verification', async (t) => {
  const prevDbPath = process.env.CHURCHLY_DB_PATH;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-p5-b3-'));
  const isolatedDbPath = path.join(tmpDir, 'p5_b3_isolated.db');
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

  await t.test('1. Worship Set ordering, reordering & orphaned hymn detection', () => {
    const h1 = createHymn({
      title: 'مبارك الرب إلهنا',
      language: 'ar',
      slides: [{ section_type: 'verse', label: '1', text_primary: 'نبارك اسمك يا رب' }],
    });
    const h2 = createHymn({
      title: 'Holy Forever',
      language: 'en',
      slides: [{ section_type: 'chorus', label: 'C', text_primary: 'You will always be Holy Forever' }],
    });
    const hDeleted = createHymn({
      title: 'Temporary Removed Hymn',
      language: 'en',
      slides: [{ section_type: 'verse', label: '1', text_primary: 'Temp verse line' }],
    });

    const ws = createWorshipSet({
      name: 'Sunday Morning Praise',
      notes: 'Smooth medley transitions',
      items: [
        { hymnId: h1.id, targetBpm: 92, notes: 'Piano intro' },
        { hymnId: h2.id, targetBpm: 72, notes: 'Acoustic pad' },
        { hymnId: hDeleted.id, targetBpm: 80, notes: 'Test deletion handling' },
      ],
    });
    assert.equal(ws.items.length, 3);
    assert.equal(ws.items[0].hymn_id, h1.id);

    // Deleting a hymn cleanly removes cascaded worship_set_items in FK-enforced DBs
    deleteHymn(hDeleted.id);
    const afterCascade = getWorshipSetById(ws.id);
    assert.ok(afterCascade);
    assert.equal(afterCascade.items.length, 2);

    // Simulate an orphaned/unlinked hymn reference (e.g. restored snapshot or disabled FK)
    const db = getDb();
    db.exec('PRAGMA foreign_keys = OFF');
    db.prepare(
      'INSERT INTO worship_set_items (set_id, hymn_id, sort_order, target_bpm, notes) VALUES (?, ?, ?, ?, ?)'
    ).run(ws.id, 999999, 2, 76, 'Orphaned ref');
    db.exec('PRAGMA foreign_keys = ON');

    const refreshed = getWorshipSetById(ws.id);
    assert.ok(refreshed);
    assert.equal(refreshed.items.length, 3);
    const missingItem = refreshed.items.find((i) => i.hymn_id === 999999);
    assert.ok(missingItem);
    assert.equal(missingItem.is_available, false);

    // Reorder items cleanly
    const reordered = reorderWorshipSetItems(ws.id, [
      refreshed.items[1].id,
      refreshed.items[0].id,
      refreshed.items[2].id,
    ]);
    assert.equal(reordered.items[0].hymn_id, h2.id);
    assert.equal(reordered.items[1].hymn_id, h1.id);
  });

  await t.test('2. Attach Worship Set to Service Plan, prevent duplicate sections, and evaluate Readiness', () => {
    const hymnA = createHymn({
      title: 'أعظمك يا إلهي',
      language: 'ar',
      slides: [{ section_type: 'verse', label: '1', text_primary: 'أعظمك يا إلهي' }],
    });
    const hymnB = createHymn({
      title: 'Great Are You Lord',
      language: 'en',
      slides: [{ section_type: 'chorus', label: 'C', text_primary: 'It is Your breath in our lungs' }],
    });

    const ws = createWorshipSet({
      name: 'Main Worship Flow',
      items: [
        { hymnId: hymnA.id, targetBpm: 110, notes: 'Lead vocal' },
        { hymnId: hymnB.id, targetBpm: 70, notes: 'Full band' },
      ],
    });

    const plan = saveServicePlanV2({
      name: 'Sunday Evening Service',
      status: 'prepared',
      scheduled_date: '2026-12-30',
      sections: [
        {
          id: 'sec-open',
          sectionType: 'opening',
          title: 'Opening Prayer',
          durationSec: 180,
          speakerName: 'Elder Mark',
        },
        {
          id: 'sec-worship-placeholder',
          sectionType: 'hymns',
          title: 'Worship Placeholder',
          durationSec: 600,
        },
        {
          id: 'sec-sermon',
          sectionType: 'sermon',
          title: 'Sermon Word',
          durationSec: 1200,
          notes: 'Romans 8 exposition',
          speakerName: 'Pastor John',
        },
      ],
    });

    // Attach worship set to plan
    const attached = attachWorshipSetToServicePlan(ws.id, plan.id, { mode: 'replace_worship' });
    assert.equal(attached.addedSections, 2);
    assert.equal(attached.worshipSet.service_plan_id, plan.id);
    assert.equal(attached.plan.sections.length, 4); // opening + 2 worship hymns + sermon
    assert.equal(attached.plan.sections[1].cue?.hymnId, hymnA.id);
    assert.equal(attached.plan.sections[2].cue?.hymnId, hymnB.id);

    // Syncing a second time replaces previous worship sections cleanly without duplicating
    const reattached = attachWorshipSetToServicePlan(ws.id, plan.id, { mode: 'replace_worship' });
    assert.equal(reattached.plan.sections.length, 4);

    // Readiness should be READY (100%)
    const readyReport = computeServicePlanReadiness(plan.id);
    assert.ok(readyReport);
    assert.equal(readyReport.status, 'READY');
    assert.equal(readyReport.readyForLive, true);
    assert.equal(readyReport.unavailableItems.length, 0);
    assert.equal(readyReport.preparedItems, 4);
    assert.ok(readyReport.nextActionEn.length > 0 && readyReport.nextActionAr.length > 0);

    // Break a hymn and add missing media reference -> Readiness flags unavailable items & actions cleanly
    deleteHymn(hymnB.id);
    const brokenPlan = saveServicePlanV2({
      id: plan.id,
      name: plan.name,
      sections: [
        ...reattached.plan.sections,
        {
          id: 'sec-broken-media',
          sectionType: 'video',
          title: 'Missing Announcement Video',
          durationSec: 120,
          cue: { itemType: 'video', title: 'Missing Clip', mediaId: 999999 },
        },
      ],
    });

    const brokenReport = computeServicePlanReadiness(brokenPlan.id);
    assert.ok(brokenReport);
    assert.equal(brokenReport.status, 'NEEDS_REVIEW');
    assert.equal(brokenReport.readyForLive, false);
    assert.ok(brokenReport.unavailableItems.some((u) => u.reason === 'HYMN_RECORD_DELETED'));
    assert.ok(brokenReport.unavailableItems.some((u) => u.reason === 'MEDIA_RECORD_DELETED'));
  });

  await t.test('3. Playlist duplicate protection, plan load, playlist readiness validation & safe live handoff', () => {
    clearServicePlaylist();
    const h1 = createHymn({
      title: 'سبحوا اسم الرب',
      language: 'ar',
      slides: [{ section_type: 'verse', label: '1', text_primary: 'هللويا للرب' }],
    });
    const h2 = createHymn({
      title: 'Build My Life',
      language: 'en',
      slides: [{ section_type: 'verse', label: '1', text_primary: 'Worthy of every song we could ever sing' }],
    });

    const ws = createWorshipSet({
      name: 'Midweek Prayer Set',
      items: [
        { hymnId: h1.id, targetBpm: 95 },
        { hymnId: h2.id, targetBpm: 68 },
      ],
    });

    // Queueing twice without replace/allowDuplicates prevents duplicate insertion
    const firstQ = queueWorshipSetToService(ws.id, { confirm: true });
    assert.equal(firstQ.addedCount, 2);
    assert.equal(firstQ.duplicatePrevented, false);
    assert.equal(getState().servicePlaylist.length, 2);

    const secondQ = queueWorshipSetToService(ws.id, { confirm: true });
    assert.equal(secondQ.addedCount, 0);
    assert.equal(secondQ.duplicatePrevented, true);
    assert.equal(getState().servicePlaylist.length, 2);

    // Reorder worship set and re-queue with replaceIfQueued: true -> updates order cleanly
    const refreshedWs = getWorshipSetById(ws.id)!;
    reorderWorshipSetItems(ws.id, [refreshedWs.items[1].id, refreshedWs.items[0].id]);
    const replacedQ = queueWorshipSetToService(ws.id, { confirm: true, replaceIfQueued: true });
    assert.equal(replacedQ.addedCount, 2);
    assert.equal(replacedQ.duplicatePrevented, false);
    assert.equal(getState().servicePlaylist.length, 2);
    assert.equal(getState().servicePlaylist[0].hymnId, h2.id);

    // Duplicate prevention on addPlaylistCue when preventDuplicate: true
    const beforeAdd = getState().servicePlaylist.length;
    addPlaylistCue(
      { itemType: 'hymn', title: h2.title, hymnId: h2.id },
      { preventDuplicate: true }
    );
    assert.equal(getState().servicePlaylist.length, beforeAdd);

    // Check active playlist readiness when valid vs deleted hymn
    const validPlaylistReadiness = validateServicePlaylistReadiness();
    assert.equal(validPlaylistReadiness.ready, true);
    assert.equal(validPlaylistReadiness.unavailableCount, 0);

    // Load V2 Service Plan cleanly via loadServicePlanToPlaylist (preserves section cue metadata)
    const plan = saveServicePlanV2({
      name: 'Complete Friday Flow',
      sections: [
        {
          id: 'f1',
          sectionType: 'hymns',
          title: h1.title,
          durationSec: 240,
          speakerName: 'Choir Lead',
          cueKind: 'stage',
          cue: { itemType: 'hymn', title: h1.title, hymnId: h1.id },
        },
        {
          id: 'f2',
          sectionType: 'custom',
          title: 'Final Blessing',
          durationSec: 120,
          cue: { itemType: 'custom', title: 'Final Blessing', customSlide: { title: 'Blessing', body: 'Amen' } },
        },
      ],
    });
    const loaded = loadServicePlanToPlaylist(plan.id, true);
    assert.equal(loaded.state.servicePlaylist.length, 2);
    assert.equal(loaded.state.servicePlaylist[0].speakerName, 'Choir Lead');
    assert.equal(loaded.state.servicePlaylist[0].hymnId, h1.id);

    // Launch plan live safely and verify cue activation & projector isolation
    const launched = launchPreparedServicePlan(plan.id, { presentFirst: true });
    assert.equal(launched.activeTitle, h1.title);
    assert.equal(launched.stageDisplay?.activeServicePlanId, plan.id);
    activatePlaylistCue(launched.servicePlaylist[1].id, 'live');
    assert.equal(getState().activeTitle, 'Blessing');
    assert.equal(getProjectorSafeState().musicianStage, undefined);

    // If a queued hymn is deleted later, validateServicePlaylistReadiness reports unavailability cleanly
    deleteHymn(h1.id);
    const afterDeleteReadiness = validateServicePlaylistReadiness();
    assert.equal(afterDeleteReadiness.ready, false);
    assert.equal(afterDeleteReadiness.unavailableCount, 1);
    assert.equal(afterDeleteReadiness.items[0].reason, 'HYMN_NOT_FOUND');
  });

  await t.test('4. Guard: LIVE Studio UI remains removed', () => {
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.equal(/BroadcastControlCenter|StudioGoLive/i.test(appSrc), false);
    assert.ok(getDb());
  });
});

import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../server/db';
import {
  buildBilingualBibleSlides,
  calculateTotalDurationSec,
  computeLiveTimerDisplaySec,
  convertSectionsToPlaylistCues,
  formatMinutesSeconds,
  formatServicePlanAsText,
  reorderSections,
} from '../src/shared/servicePlannerUtils';
import {
  buildMonthGridDates,
  buildWeekDates,
  parseIcsEvents,
  serializeCalendarEventsToIcs,
} from '../src/shared/calendarUtils';
import { getBilingualChapterComparison, normalizeArabic } from '../server/bibleService';
import {
  buildAnnouncementSlide,
  createAnnouncement,
  createCalendarEvent,
  createPresentationTemplate,
  deleteAnnouncement,
  deleteCalendarEvent,
  deletePresentationTemplate,
  deleteServicePlanV2,
  duplicateAnnouncement,
  duplicateServicePlanV2,
  exportCalendarIcs,
  exportFullBackupBundle,
  exportServicePlanAsText,
  getChurchlyReports,
  getServicePlanV2,
  importCalendarPayload,
  listCalendarEvents,
  listPresentationTemplates,
  reopenHistoryAsServicePlan,
  restoreValidatedBackupBuffer,
  saveServicePlanV2,
  updatePresentationTemplate,
  validateBackupBuffer,
} from '../server/expansionService';
import {
  applyPresentationTemplateToLive,
  controlStageTimer,
  getProjectorSafeState,
  getState,
  launchPreparedServicePlan,
  presentAnnouncementById,
  presentBilingualBiblePassage,
  restoreFullSnapshot,
  updateStageDisplayState,
} from '../server/presentationState';
import { deleteMediaItem, ingestUploadedMediaFile } from '../server/mediaService';
import { executeAgentActionV2, planAgentTaskV2 } from '../server/agentV2Service';
import type { AgentAction } from '../src/shared/agentTypes';
import type { ServicePlanSection } from '../src/shared/types';

function captureLiveSnapshot() {
  const s = getState();
  return {
    slides: s.slides,
    currentSlideIndex: s.currentSlideIndex,
    activeTitle: s.activeTitle,
    activeItemType: s.activeItemType,
    activeHymnId: s.activeHymnId,
    activeMediaId: s.activeMediaId,
    activeBibleContext: s.activeBibleContext,
    isPresenting: s.isPresenting,
    isBlackScreen: s.isBlackScreen,
    isBlankScreen: s.isBlankScreen,
    isFrozen: s.isFrozen,
    preview: s.preview,
    servicePlaylist: s.servicePlaylist,
    theme: s.theme,
    videoControl: s.videoControl,
    stageDisplay: s.stageDisplay ? JSON.parse(JSON.stringify(s.stageDisplay)) : undefined,
  };
}

function buildMinimalValidPdfBuffer(): Buffer {
  const body = [
    '%PDF-1.4',
    '1 0 obj',
    '<< /Type /Catalog /Pages 2 0 R >>',
    'endobj',
    '2 0 obj',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    'endobj',
    '3 0 obj',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>',
    'endobj',
    '4 0 obj',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>',
    'endobj',
    '%%EOF',
  ].join('\n');
  return Buffer.from(body, 'latin1');
}

test('ServicePlannerUtils pure logic: duration, formatting, reorder, countdown overtime, bilingual slides', () => {
  const sections: ServicePlanSection[] = [
    { id: 's1', sectionType: 'opening', title: 'Welcome', durationSec: 180 },
    { id: 's2', sectionType: 'hymns', title: 'Praise', durationSec: 600 },
    { id: 's3', sectionType: 'sermon', title: 'Word', durationSec: 1800 },
  ];

  assert.equal(calculateTotalDurationSec(sections), 2580);
  assert.equal(formatMinutesSeconds(185), '03:05');
  assert.equal(formatMinutesSeconds(3665), '01:01:05');

  const reordered = reorderSections(sections, 0, 2);
  assert.deepEqual(
    reordered.map((s) => s.id),
    ['s2', 's3', 's1']
  );

  // Overtime test on countdown timer
  const now = 1_000_000;
  const live = computeLiveTimerDisplaySec(
    {
      running: true,
      mode: 'countdown',
      durationSec: 100,
      elapsedSec: 90,
      startedAtMs: now - 25_000, // 90 + 25 = 115s elapsed (> 100s)
      updatedAt: new Date(now).toISOString(),
    },
    now
  );
  assert.equal(live.elapsedSec, 115);
  assert.equal(live.displaySec, 0);
  assert.equal(live.isOvertime, true);

  const cues = convertSectionsToPlaylistCues(sections);
  assert.equal(cues.length, 3);
  assert.equal(cues[1].durationSec, 600);

  const txt = formatServicePlanAsText({
    name: 'Sunday Morning',
    scheduled_date: '2026-04-12',
    theme_topic: 'Grace',
    total_duration_sec: 2580,
    sections,
    notes: 'Arrive 30 min early',
  });
  assert.ok(txt.includes('Sunday Morning'));
  assert.ok(txt.includes('Grace'));
  assert.ok(txt.includes('Welcome'));

  const bilingualSlides = buildBilingualBibleSlides(
    [
      {
        verse: 16,
        svdText: 'لأنه هكذا أحب الله العالم',
        webText: 'For God so loved the world',
        bookNameAr: 'يوحنا',
        bookNameEn: 'John',
      },
    ],
    'JHN',
    3,
    1
  );
  assert.equal(bilingualSlides.length, 1);
  assert.ok(bilingualSlides[0].body.includes('أحب الله العالم'));
  assert.ok(bilingualSlides[0].secondaryBody?.includes('For God so loved the world'));
});

test('CalendarUtils pure logic: ICS serialize/parse, malformed rejection, month & week grids', () => {
  const ics = serializeCalendarEventsToIcs([
    {
      id: 42,
      title: 'Friday Prayer Night',
      event_date: '2026-05-15',
      start_time: '19:00',
      end_time: '21:00',
      location: 'Main Sanctuary',
      description: 'Monthly prayer & fasting',
      category: 'prayer',
      service_plan_id: null,
      created_at: '',
      updated_at: '',
    },
  ]);

  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('SUMMARY:Friday Prayer Night'));

  const parsed = parseIcsEvents(ics);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'Friday Prayer Night');
  assert.equal(parsed[0].event_date, '2026-05-15');
  assert.equal(parsed[0].start_time, '19:00');
  assert.equal(parsed[0].category, 'prayer');

  assert.throws(() => parseIcsEvents('NOT A CALENDAR FILE'), /Invalid ICS/i);

  const grid = buildMonthGridDates(2026, 3); // April 2026
  assert.equal(grid.length, 42);
  assert.ok(grid.includes('2026-04-01'));
  assert.ok(grid.includes('2026-04-30'));

  const week = buildWeekDates('2026-04-15');
  assert.equal(week.length, 7);
  assert.ok(week.includes('2026-04-15'));
});

test('Bilingual Bible comparison (SVD | WEB) and presentation work accurately', () => {
  const snap = captureLiveSnapshot();
  try {
    const rows = getBilingualChapterComparison('JHN', 3);
    assert.ok(rows.length >= 36);
    const v16 = rows.find((r) => r.verse === 16);
    assert.ok(v16);
    assert.ok(normalizeArabic(v16.svdText).includes('احب الله العالم'));
    assert.ok(v16.webText.toLowerCase().includes('loved the world'));

    const presented = presentBilingualBiblePassage({
      bookCode: 'JHN',
      chapter: 3,
      verseStart: 16,
      verseEnd: 16,
      target: 'preview',
    });
    assert.ok(presented.preview);
    assert.equal(presented.preview.slides.length, 1);
    assert.ok(presented.preview.slides[0].secondaryBody?.toLowerCase().includes('loved the world'));
  } finally {
    // clean bible usage log from test
    getDb().prepare("DELETE FROM bible_usage_history WHERE book_code = 'JHN' AND source_trigger = 'bible-compare'").run();
    restoreFullSnapshot(snap);
  }
});

test('Service Planner V2 CRUD, templates, launch live, Service History, and reopen flow', () => {
  const snap = captureLiveSnapshot();
  const createdPlanIds: number[] = [];
  const createdHistoryTitles = ['__TEST_SUNDAY_PLAN__'];

  try {
    const plan = saveServicePlanV2({
      name: '__TEST_SUNDAY_PLAN__',
      theme_topic: 'Living Hope',
      notes: 'Speaker arrival at 9:30 AM',
      status: 'prepared',
      scheduled_date: '2026-06-07',
      sections: [
        { id: 'sec-1', sectionType: 'opening', title: 'Welcome & Intro', durationSec: 300 },
        { id: 'sec-2', sectionType: 'sermon', title: 'Message on Hope', durationSec: 1500 },
      ],
    });
    createdPlanIds.push(plan.id);
    assert.equal(plan.total_duration_sec, 1800);
    assert.equal(plan.sections.length, 2);

    const dup = duplicateServicePlanV2(plan.id, true);
    createdPlanIds.push(dup.id);
    assert.equal(dup.is_template, true);
    assert.ok(dup.name.includes('Template'));

    const exportedTxt = exportServicePlanAsText(plan.id);
    assert.ok(exportedTxt.includes('__TEST_SUNDAY_PLAN__'));
    assert.ok(exportedTxt.includes('Living Hope'));

    const launched = launchPreparedServicePlan(plan.id, { presentFirst: false });
    assert.equal(launched.stageDisplay?.activeServicePlanId, plan.id);
    assert.equal(launched.stageDisplay?.activeServiceTitle, '__TEST_SUNDAY_PLAN__');
    assert.equal(launched.stageDisplay?.sectionsSummary.length, 2);
    assert.equal(launched.servicePlaylist.length, 2);

    const histRows = getDb()
      .prepare('SELECT id FROM service_history WHERE title = ? ORDER BY id DESC')
      .all('__TEST_SUNDAY_PLAN__') as Array<{ id: number }>;
    assert.ok(histRows.length >= 1);

    const reopened = reopenHistoryAsServicePlan(histRows[0].id);
    createdPlanIds.push(reopened.id);
    assert.ok(reopened.name.includes('(Reopened)'));
    assert.equal(reopened.sections.length, 2);
  } finally {
    for (const id of createdPlanIds) {
      try { deleteServicePlanV2(id); } catch { /* ignore */ }
    }
    for (const title of createdHistoryTitles) {
      getDb().prepare('DELETE FROM service_history WHERE title = ?').run(title);
    }
    restoreFullSnapshot(snap);
  }
});

test('Stage Display notes/timer & strict Projector wire isolation (never leak notes to /present)', () => {
  const snap = captureLiveSnapshot();
  try {
    updateStageDisplayState({
      operatorNotes: 'PRIVATE_SPEAKER_SECRET_XYZ',
      activeServiceTitle: 'Stage Test Service',
    });
    controlStageTimer({ action: 'set_mode', mode: 'countdown' });
    controlStageTimer({ action: 'set_duration', durationSec: 1200 });
    const started = controlStageTimer({ action: 'start' });
    assert.equal(started.stageDisplay?.timer.running, true);
    assert.equal(started.stageDisplay?.operatorNotes, 'PRIVATE_SPEAKER_SECRET_XYZ');

    // Projector-safe wire state must NEVER carry stageDisplay, operatorNotes, or pendingSuggestions
    const projectorState = getProjectorSafeState();
    assert.equal(projectorState.stageDisplay, undefined);
    assert.equal(projectorState.lastTranscript, '');
    assert.deepEqual(projectorState.pendingSuggestions, []);
    assert.equal(JSON.stringify(projectorState).includes('PRIVATE_SPEAKER_SECRET_XYZ'), false);

    controlStageTimer({ action: 'pause' });
    const reset = controlStageTimer({ action: 'reset' });
    assert.equal(reset.stageDisplay?.timer.elapsedSec, 0);
  } finally {
    if (snap.stageDisplay) {
      updateStageDisplayState({
        operatorNotes: snap.stageDisplay.operatorNotes || '',
        activeServiceTitle: snap.stageDisplay.activeServiceTitle || '',
      });
    }
    controlStageTimer({ action: 'pause' });
    controlStageTimer({ action: 'reset' });
    restoreFullSnapshot(snap);
  }
});

test('Media Manager PDF validation accepts real multi-page PDF and cleanly rejects invalid PDF bytes', async () => {
  let createdPdfId: number | null = null;
  try {
    const validPdf = buildMinimalValidPdfBuffer();
    const ingested = await ingestUploadedMediaFile({
      buffer: validPdf,
      originalFilename: '__test_bulletin__.pdf',
      mimeType: 'application/pdf',
      sizeBytes: validPdf.length,
      category: 'Documents & PDF',
    });
    createdPdfId = ingested.id;
    assert.equal(ingested.media_type, 'pdf');
    assert.equal(ingested.slide_count, 2);

    await assert.rejects(
      async () => {
        const badBuf = Buffer.from('THIS IS NOT A REAL PDF FILE', 'utf8');
        await ingestUploadedMediaFile({
          buffer: badBuf,
          originalFilename: 'fake_broken.pdf',
          mimeType: 'application/pdf',
          sizeBytes: badBuf.length,
        });
      },
      /Corrupted or invalid PDF/i
    );
  } finally {
    if (createdPdfId !== null) {
      try { deleteMediaItem(createdPdfId); } catch { /* ignore */ }
    }
  }
});

test('Church Calendar CRUD, ICS import/export, and invalid ICS rejection', () => {
  const createdIds: number[] = [];
  try {
    const ev = createCalendarEvent({
      title: '__TEST_YOUTH_MEETING__',
      event_date: '2026-07-19',
      start_time: '17:30',
      end_time: '19:30',
      location: 'Hall B',
      category: 'youth',
    });
    createdIds.push(ev.id);
    assert.equal(ev.category, 'youth');

    const icsOut = exportCalendarIcs();
    assert.ok(icsOut.includes('__TEST_YOUTH_MEETING__'));

    assert.throws(() => importCalendarPayload('corrupt bytes here', 'ics'), /Invalid ICS/i);

    const imp = importCalendarPayload(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        'DTSTART:20260725T100000',
        'DTEND:20260725T120000',
        'SUMMARY:__TEST_ICS_IMPORTED__',
        'CATEGORIES:BIBLE_STUDY',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n'),
      'ics'
    );
    assert.equal(imp.importedCount, 1);
    imp.events.forEach((e) => createdIds.push(e.id));

    const found = listCalendarEvents({ q: '__TEST_ICS_IMPORTED__' });
    assert.equal(found.length, 1);
    assert.equal(found[0].category, 'bible_study');
  } finally {
    for (const id of createdIds) {
      try { deleteCalendarEvent(id); } catch { /* ignore */ }
    }
  }
});

test('Announcements CRUD, duplicate, and Live/Preview presentation', () => {
  const snap = captureLiveSnapshot();
  const ids: number[] = [];
  try {
    const ann = createAnnouncement({
      title: '__TEST_RETREAT_ANN__',
      body: 'Join us for the summer retreat.',
      event_date: '2026-08-10',
      display_duration_sec: 20,
      layout_preset: 'banner_gold',
    });
    ids.push(ann.id);
    assert.equal(ann.layout_preset, 'banner_gold');

    const dup = duplicateAnnouncement(ann.id);
    ids.push(dup.id);
    assert.ok(dup.title.includes('(Copy)'));

    const slide = buildAnnouncementSlide(ann);
    assert.equal(slide.itemType, 'announcement');
    assert.equal(slide.announcementLayout, 'banner_gold');

    const st = presentAnnouncementById(ann.id, 'preview');
    assert.equal(st.preview?.activeItemType, 'announcement');
    assert.equal(st.preview?.slides[0]?.title, '__TEST_RETREAT_ANN__');
  } finally {
    for (const id of ids) {
      try { deleteAnnouncement(id); } catch { /* ignore */ }
    }
    restoreFullSnapshot(snap);
  }
});

test('Presentation Templates Studio protects built-in templates and allows custom template lifecycle', () => {
  const snap = captureLiveSnapshot();
  let customId: number | null = null;
  try {
    const all = listPresentationTemplates();
    const builtin = all.find((t) => t.is_builtin);
    assert.ok(builtin, 'Expected seeded built-in presentation templates');
    assert.throws(() => deletePresentationTemplate(builtin.id), /cannot be deleted/i);

    const custom = createPresentationTemplate({
      name: '__TEST_CUSTOM_TPL__',
      category: 'sermon',
      config: { fontSize: 56, textColor: '#F8F7F2', textAlign: 'center' },
    });
    customId = custom.id;
    assert.equal(custom.is_builtin, false);

    const updated = updatePresentationTemplate(custom.id, {
      config: { fontSize: 60 },
    });
    assert.equal(updated.config.fontSize, 60);

    const applied = applyPresentationTemplateToLive(custom.id);
    assert.equal(applied.theme.fontSize, 60);
  } finally {
    if (customId !== null) {
      try { deletePresentationTemplate(customId); } catch { /* ignore */ }
    }
    restoreFullSnapshot(snap);
  }
});

test('SQLite Reports & Backup Integrity Validation (rejects tampered/corrupt payloads & unconfirmed restores)', () => {
  const reports = getChurchlyReports();
  assert.ok(typeof reports.services.totalPlans === 'number');
  assert.ok(typeof reports.counts.hymnsTotal === 'number');
  assert.ok(Array.isArray(reports.topHymns));
  assert.ok(Array.isArray(reports.topBiblePassages));

  const bundle = exportFullBackupBundle();
  assert.equal(bundle.format, 'churchly-backup-v1');
  assert.ok(bundle.checksumSha256.length === 64);

  const validBuf = Buffer.from(JSON.stringify(bundle), 'utf8');
  const preview = validateBackupBuffer(validBuf, 'test.churchly.json');
  assert.equal(preview.valid, true);
  assert.equal(preview.kind, 'json_bundle');
  assert.equal(preview.checksumValid, true);

  // Tamper checksum mismatch -> cleanly rejected
  const tampered = { ...bundle, checksumSha256: '0'.repeat(64) };
  const tamperedPreview = validateBackupBuffer(Buffer.from(JSON.stringify(tampered), 'utf8'), 'bad.json');
  assert.equal(tamperedPreview.valid, false);
  assert.match(tamperedPreview.error || '', /checksum mismatch/i);

  // Random bytes -> cleanly rejected
  const corruptPreview = validateBackupBuffer(Buffer.from('not a valid sqlite or json file at all!!', 'utf8'));
  assert.equal(corruptPreview.valid, false);

  // Restore without confirmOverwrite -> strictly rejected
  assert.throws(
    () => restoreValidatedBackupBuffer({ buffer: validBuf, confirmOverwrite: false }),
    /Explicit confirmation/i
  );
});

test('AI Agent V2 supports Stage Timer, Calendar, Announcements, and Reports offline tools', async () => {
  const snap = captureLiveSnapshot();
  const createdEventIds: number[] = [];
  const createdAnnIds: number[] = [];

  try {
    const timerPlan = await planAgentTaskV2({ query: 'شغل مؤقت المسرح 15 دقيقة' });
    assert.equal(timerPlan.intent, 'stage_timer_control');
    assert.ok(timerPlan.actions.some((a: AgentAction) => a.tool === 'control_stage_display'));

    const timerAction = timerPlan.actions.find((a: AgentAction) => a.tool === 'control_stage_display')!;
    const timerRes = await executeAgentActionV2({ action: timerAction, trigger: 'manual' });
    assert.equal(timerRes.success, true);

    const calPlan = await planAgentTaskV2({ query: 'أضف حدث اجتماع الشباب يوم الجمعة لتقويم الكنيسة' });
    assert.equal(calPlan.intent, 'calendar_request');
    const calAction = calPlan.actions.find((a: AgentAction) => a.tool === 'manage_calendar')!;
    const calRes = await executeAgentActionV2({ action: calAction, trigger: 'manual' });
    assert.equal(calRes.success, true);
    if (calRes.data && typeof (calRes.data as { id?: number }).id === 'number') {
      createdEventIds.push((calRes.data as { id: number }).id);
    }

    const annPlan = await planAgentTaskV2({ query: 'أنشئ إعلان مؤتمر الشباب القادم' });
    assert.equal(annPlan.intent, 'announcement_request');
    const annAction = annPlan.actions.find((a: AgentAction) => a.tool === 'manage_announcements')!;
    const annRes = await executeAgentActionV2({ action: annAction, trigger: 'manual' });
    assert.equal(annRes.success, true);
    if (annRes.data && typeof (annRes.data as { id?: number }).id === 'number') {
      createdAnnIds.push((annRes.data as { id: number }).id);
    }

    const repPlan = await planAgentTaskV2({ query: 'اعرض تقارير وإحصائيات استخدام الكنيسة' });
    assert.equal(repPlan.intent, 'reports_request');
    const repAction = repPlan.actions.find((a: AgentAction) => a.tool === 'get_analytics_report')!;
    const repRes = await executeAgentActionV2({ action: repAction, trigger: 'manual' });
    assert.equal(repRes.success, true);
  } finally {
    for (const id of createdEventIds) {
      try { deleteCalendarEvent(id); } catch { /* ignore */ }
    }
    for (const id of createdAnnIds) {
      try { deleteAnnouncement(id); } catch { /* ignore */ }
    }
    controlStageTimer({ action: 'pause' });
    controlStageTimer({ action: 'reset' });
    restoreFullSnapshot(snap);
  }
});

// © 2026 Jonathan. All Rights Reserved.
import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../server/db';
import { createHymn, deleteHymn } from '../server/hymnService';
import {
  clearServicePlaylist,
  getState,
  loadPersistedThemeOnBoot,
  presentBibleVerses,
  presentCustomSlide,
} from '../server/presentationState';
import { getVersesRange } from '../server/bibleService';
import {
  AGENT_ACTION_REGISTRY,
  deleteServicePlan,
  emergencyStopAgent,
  executeAgentActionV2,
  executeAgentBatchV2,
  getAgentCapabilitiesSummary,
  getPermissionsV2,
  listServicePlans,
  planAgentTaskV2,
  undoAgentAction,
  updatePermissionsV2,
} from '../server/agentV2Service';
import { parseNaturalAgentIntent, parseNumbersInOrder } from '../src/shared/arabicNlu';
import { AGENT_PERMISSION_DEFINITIONS } from '../src/shared/agentTypes';

loadPersistedThemeOnBoot();

function saveAndResetStateAfter<T>(fn: () => Promise<T>): Promise<T> {
  const prevPerms = getPermissionsV2();
  const prevState = getState();
  return fn().finally(() => {
    updatePermissionsV2({ directExecution: prevPerms.directExecution, modes: prevPerms.modes });
    clearServicePlaylist();
    for (const cue of prevState.servicePlaylist) {
      // leave playlist clean if it was empty
      void cue;
    }
  });
}

test('Permission catalog exposes all 19 granular categories and delete_files cannot be automatic', () => {
  assert.equal(AGENT_PERMISSION_DEFINITIONS.length, 19);
  updatePermissionsV2({
    directExecution: true,
    modes: { delete_files: 'automatic' },
  });
  const perms = getPermissionsV2();
  assert.notEqual(perms.modes.delete_files, 'automatic');
});

test('Scenario 1: Misspelled Arabic Bible query "مرااث ارميه 5" resolves to Lamentations 5 with candidate ranking', async () => {
  const plan = await planAgentTaskV2({ query: 'مرااث ارميه 5', translation: 'SVD' });
  assert.equal(plan.offlineOnly, true);
  assert.equal(plan.intent, 'bible_reference');
  assert.ok(plan.candidates.length >= 1);
  assert.equal((plan.candidates[0].refData as any).bookCode, 'LAM');
  assert.equal((plan.candidates[0].refData as any).chapter, 5);
  assert.ok(plan.actions.some((a) => a.tool === 'search_bible'));
  assert.ok(plan.actions.some((a) => a.tool === 'display_bible'));
});

test('Scenario 2: Spoken Egyptian dialect "افتح المزمور تلاته وعشرين" resolves Psalm 23 and executes locally', async () => {
  await saveAndResetStateAfter(async () => {
    updatePermissionsV2({ preset: 'live_assisted' });
    const plan = await planAgentTaskV2({ query: 'افتح المزمور تلاته وعشرين', translation: 'SVD' });
    assert.equal(plan.intent, 'bible_reference');
    const dispAction = plan.actions.find((a) => a.tool === 'display_bible');
    assert.ok(dispAction, 'Expected display_bible action');
    assert.equal(dispAction.payload.bookCode, 'PSA');
    assert.equal(dispAction.payload.chapter, 23);

    const execRes = await executeAgentActionV2({ action: dispAction, trigger: 'manual' });
    assert.equal(execRes.success, true);
    assert.equal(execRes.status, 'completed');
    const st = getState();
    assert.equal(st.activeBibleContext?.bookCode, 'PSA');
    assert.equal(st.activeBibleContext?.chapter, 23);
    assert.ok(st.slides.length >= 6);
  });
});

test('Scenario 3: Partial verse lookup "هات الآية اللي بتقول الرب راعي فلا يعوزني شيء" returns Psalm 23:1 without fabrication', async () => {
  const plan = await planAgentTaskV2({
    query: 'هات الآية اللي بتقول الرب راعي فلا يعوزني شيء',
    translation: 'SVD',
  });
  assert.equal(plan.intent, 'verse_fragment');
  assert.ok(plan.candidates.length >= 1);
  const top = plan.candidates[0];
  assert.equal((top.refData as any).bookCode, 'PSA');
  assert.equal((top.refData as any).chapter, 23);
  assert.equal((top.refData as any).verse, 1);
});

test('Scenario 4: Hymn lyric search reports missing lyrics honestly when absent, and matches real hymn when present', async () => {
  const missingPlan = await planAgentTaskV2({
    query: 'هات الترنيمة اللي بتقول يا رب أنت تعلم',
    translation: 'SVD',
  });
  assert.equal(missingPlan.intent, 'hymn_request');
  // Since "يا رب أنت تعلم" is not in the 27 seeded hymns, agent must NOT fabricate slides or display actions
  const hasDisplayOnMissing = missingPlan.actions.some((a) => a.tool === 'display_hymn');
  assert.equal(hasDisplayOnMissing, false);
  assert.ok(missingPlan.responseAr.includes('لا توجد ترنيمة') || missingPlan.warnings.length > 0);

  // Now create a real local hymn with that lyric, test retrieval + execution, and clean up
  const created = createHymn({
    title: 'يا رب أنت تعلم كل شيء',
    language: 'ar',
    category: 'عبادة',
    slides: [{ label: 'المقطع 1', text_primary: 'يا رب أنت تعلم أني أحبك من كل قلبي' }],
  });
  try {
    const foundPlan = await planAgentTaskV2({
      query: 'هات الترنيمة اللي بتقول يا رب أنت تعلم',
      translation: 'SVD',
    });
    assert.ok(foundPlan.candidates.length >= 1);
    assert.equal((foundPlan.candidates[0].refData as any).hymnId, created.id);
    const disp = foundPlan.actions.find((a) => a.tool === 'display_hymn');
    assert.ok(disp);
    updatePermissionsV2({ modes: { display_hymns: 'approval_required' } });
    const exec = await executeAgentActionV2({ action: disp, trigger: 'manual' });
    assert.equal(exec.success, true);
    assert.equal(getState().activeHymnId, created.id);
  } finally {
    deleteHymn(created.id);
  }
});

test('Scenario 5: Multi-step service prep "جهز اجتماع عن الرجاء" builds playlist + service plan + custom intro slide', async () => {
  await saveAndResetStateAfter(async () => {
    clearServicePlaylist();
    updatePermissionsV2({ preset: 'assistive' });
    const beforePlansCount = listServicePlans().length;
    const plan = await planAgentTaskV2({ query: 'جهز اجتماع عن الرجاء', translation: 'SVD' });
    assert.equal(plan.intent, 'service_preparation');
    assert.ok(plan.actions.length >= 4);

    const batch = await executeAgentBatchV2({ actions: plan.actions, trigger: 'manual' });
    assert.ok(batch.results.every((r) => r.success));
    const st = getState();
    assert.ok(st.servicePlaylist.length >= 2, 'Service playlist should be populated');

    const afterPlans = listServicePlans();
    assert.equal(afterPlans.length, beforePlansCount + 1);
    // Clean up saved test service plan
    const newest = afterPlans[0];
    if (newest) deleteServicePlan(newest.id);
  });
});

test('Scenario 6: Context navigation "اعرض اللي بعده" & restore "رجع اللي كنت عارضه قبل كده"', async () => {
  await saveAndResetStateAfter(async () => {
    updatePermissionsV2({ preset: 'live_assisted' });
    const jhn = getVersesRange('SVD', 'JHN', 3, 16, 18);
    presentBibleVerses(jhn, 'SVD', { sourceTrigger: 'test' });
    presentCustomSlide({ title: 'إعلان الخدمة', body: 'أهلاً بكم في الاجتماع', sourceTrigger: 'test' });

    const restorePlan = await planAgentTaskV2({ query: 'رجع اللي كنت عارضه قبل كده', translation: 'SVD' });
    assert.equal(restorePlan.intent, 'context_restore_previous');
    const restoreAct = restorePlan.actions.find((a) => a.tool === 'restore_previous_presentation');
    assert.ok(restoreAct);

    const restoreRes = await executeAgentActionV2({ action: restoreAct, trigger: 'manual' });
    assert.equal(restoreRes.success, true);
    assert.notEqual(getState().activeTitle, 'إعلان الخدمة');

    // Now test "اعرض اللي بعده"
    const nextPlan = await planAgentTaskV2({ query: 'اعرض اللي بعده', translation: 'SVD' });
    assert.equal(nextPlan.intent, 'context_next');
    const navAct = nextPlan.actions.find((a) => a.tool === 'navigate_slide');
    assert.ok(navAct);
    const beforeIdx = getState().currentSlideIndex;
    const navRes = await executeAgentActionV2({ action: navAct, trigger: 'manual' });
    assert.equal(navRes.success, true);
    assert.equal(getState().currentSlideIndex, Math.min(getState().slides.length - 1, beforeIdx + 1));
  });
});

test('Scenario 7: Voice utterance dialect inputs parse identically through offline NLU', () => {
  const spoken1 = parseNaturalAgentIntent('افتح المزمور تلاته وعشرين');
  assert.equal(spoken1.kind, 'bible_reference');
  assert.ok(parseNumbersInOrder(spoken1.cleanSearchText).includes(23));

  const spoken2 = parseNaturalAgentIntent('اعرض اللي بعده');
  assert.equal(spoken2.kind, 'context_next');

  const spoken3 = parseNaturalAgentIntent('رجع اللي كنت عارضه قبل كده');
  assert.equal(spoken3.kind, 'context_restore_previous');
});

test('Scenario 8: Disabled permission blocks execution & protects audience display', async () => {
  await saveAndResetStateAfter(async () => {
    presentCustomSlide({ title: 'Locked Slide', body: 'Stay Unchanged', sourceTrigger: 'test' });
    updatePermissionsV2({
      directExecution: true,
      modes: { display_bible: 'disabled' },
    });

    const plan = await planAgentTaskV2({ query: 'اعرض مزمور 23', translation: 'SVD' });
    const disp = plan.actions.find((a) => a.category === 'display_bible');
    assert.ok(disp);
    assert.equal(disp.status, 'cancelled');

    const resManual = await executeAgentActionV2({ action: disp, trigger: 'manual' });
    assert.equal(resManual.success, false);
    assert.equal(resManual.status, 'cancelled');
    assert.equal(getState().activeTitle, 'Locked Slide');
  });
});

test('Scenario 9: Direct Execution ON + search_bible Automatic + display_bible Approval Required', async () => {
  await saveAndResetStateAfter(async () => {
    presentCustomSlide({ title: 'Before Auto Search', body: 'Audience Safe', sourceTrigger: 'test' });
    updatePermissionsV2({
      directExecution: true,
      modes: {
        search_bible: 'automatic',
        open_files: 'approval_required',
        display_bible: 'approval_required',
      },
    });

    const plan = await planAgentTaskV2({ query: 'اعرض مزمور 23', translation: 'SVD' });
    const searchAct = plan.actions.find((a) => a.category === 'search_bible')!;
    const dispAct = plan.actions.find((a) => a.category === 'display_bible')!;

    assert.equal(searchAct.permissionModeAtPlan, 'automatic');
    assert.equal(dispAct.permissionModeAtPlan, 'approval_required');

    // Auto trigger succeeds for search_bible, blocks display_bible
    const autoSearchRes = await executeAgentActionV2({ action: searchAct, trigger: 'auto' });
    assert.equal(autoSearchRes.success, true);

    const autoDispRes = await executeAgentActionV2({ action: dispAct, trigger: 'auto' });
    assert.equal(autoDispRes.success, false);
    assert.equal(autoDispRes.status, 'awaiting_approval');
    assert.equal(getState().activeTitle, 'Before Auto Search');
  });
});

test('Scenario 10: Complete offline isolation — zero Gemini/OpenAI imports in Agent V2 modules', () => {
  const files = [
    'src/shared/arabicNlu.ts',
    'src/shared/agentTypes.ts',
    'server/smartSearchService.ts',
    'server/agentV2Service.ts',
    'src/agent/nluWorker.ts',
    'src/agent/offlineModelManager.ts',
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.equal(content.includes('geminiClient'), false, `${rel} must not import geminiClient`);
    assert.equal(content.includes('@google/genai'), false, `${rel} must not import @google/genai`);
    assert.equal(content.includes('api.openai.com'), false, `${rel} must not call OpenAI`);
    assert.equal(/new\s+.*SpeechRecognition/.test(content), false, `${rel} must never instantiate cloud SpeechRecognition`);
  }
});

test('Undo snapshot & Emergency Stop restore state and disable Direct Execution', async () => {
  await saveAndResetStateAfter(async () => {
    presentCustomSlide({ title: 'Baseline Slide', body: 'Initial', sourceTrigger: 'test' });
    updatePermissionsV2({ directExecution: true, modes: { display_bible: 'automatic' } });

    const plan = await planAgentTaskV2({ query: 'اعرض مزمور 1', translation: 'SVD' });
    const disp = plan.actions.find((a) => a.tool === 'display_bible')!;
    const exec = await executeAgentActionV2({ action: disp, trigger: 'auto' });
    assert.equal(exec.success, true);
    assert.ok(exec.undoId);
    assert.notEqual(getState().activeTitle, 'Baseline Slide');

    const undone = undoAgentAction(exec.undoId!);
    assert.equal(undone.success, true);
    assert.equal(getState().activeTitle, 'Baseline Slide');

    const stopped = emergencyStopAgent();
    assert.equal(stopped.permissions.directExecution, false);
  });
});

test('Destructive delete_files always requires explicit confirmedDestructive flag', async () => {
  const resBlocked = await executeAgentActionV2({
    action: {
      id: 'del_test_1',
      tool: 'delete_media_item',
      category: 'delete_files',
      payload: { mediaId: 999999 },
    },
    trigger: 'manual',
    confirmedDestructive: false,
  });
  assert.equal(resBlocked.success, false);
  assert.equal(resBlocked.status, 'awaiting_approval');
});

test('Scenario 11: Action Registry lists all 62 offline tools and SQLite library stats', () => {
  // Registry grew from 52 to 62 with 10 approved Service Flow, Bible Study, Worship Stage & Production OS tools.
  assert.equal(AGENT_ACTION_REGISTRY.length, 62);
  const caps = getAgentCapabilitiesSummary();
  assert.equal(caps.offlineReady, true);
  assert.equal(caps.permissionCount, 19);
  assert.equal(caps.actionRegistry.length, 62);
  assert.ok(caps.libraryStats.versesCount > 30000);
  assert.ok(caps.libraryStats.hymnsCount >= 22);
});

test('Scenario 12: Sermon preparation "جهز عظة عن المحبة للشباب" builds grounded slides + stage notes + undo', async () => {
  await saveAndResetStateAfter(async () => {
    presentCustomSlide({ title: 'Initial Baseline', body: 'Keep safe', sourceTrigger: 'test' });
    updatePermissionsV2({ preset: 'assistive' });

    const plan = await planAgentTaskV2({ query: 'جهز عظة عن المحبة للشباب', translation: 'SVD' });
    assert.equal(plan.intent, 'sermon_preparation');
    const sermonAct = plan.actions.find((a) => a.tool === 'prepare_sermon');
    assert.ok(sermonAct, 'Expected prepare_sermon action');

    const execRes = await executeAgentActionV2({ action: sermonAct, trigger: 'manual' });
    assert.equal(execRes.success, true);
    assert.ok(execRes.undoId);
    const slides = (execRes.data as any)?.slides as Array<{ title: string; body: string }>;
    assert.ok(Array.isArray(slides) && slides.length >= 4);
    assert.ok((getState().stageDisplay?.operatorNotes || '').length > 0);
    assert.ok(getState().preview !== null || getState().slides.length >= 4);

    const undone = undoAgentAction(execRes.undoId!);
    assert.equal(undone.success, true);
  });
});

test('Scenario 13: Multi-slide presentation deck "اعمل عرض تقديمي عن الصليب من 4 شرائح" builds 4 slides cleanly', async () => {
  await saveAndResetStateAfter(async () => {
    updatePermissionsV2({ preset: 'live_assisted' });
    const plan = await planAgentTaskV2({
      query: 'اعمل عرض تقديمي عن الصليب من 4 شرائح',
      translation: 'SVD',
    });
    assert.equal(plan.intent, 'presentation_deck');
    const deckAct = plan.actions.find((a) => a.tool === 'create_presentation_deck');
    assert.ok(deckAct, 'Expected create_presentation_deck action');

    const execRes = await executeAgentActionV2({ action: deckAct, trigger: 'manual' });
    assert.equal(execRes.success, true);
    assert.ok(execRes.undoId);
    const slides = (execRes.data as any)?.slides as Array<{ title: string; body: string }>;
    assert.ok(Array.isArray(slides));
    assert.equal(slides.length, 4);
    undoAgentAction(execRes.undoId!);
  });
});

test('Scenario 14: Conversational follow-ups resolve candidate selection, translation switch, playlist add, and continue reading', async () => {
  await saveAndResetStateAfter(async () => {
    updatePermissionsV2({ preset: 'live_assisted' });

    // 1) Follow-up candidate selection ("افتح التاني")
    const pickPlan = await planAgentTaskV2({
      query: 'افتح التاني',
      translation: 'SVD',
      sessionContext: {
        lastQuery: 'يوحنا 3',
        lastCandidates: [
          {
            id: 'c1',
            kind: 'bible',
            title: 'يوحنا 3:16',
            confidence: 0.9,
            matchReason: 'ref',
            refData: { bookCode: 'JHN', chapter: 3, verse: 16 },
          },
          {
            id: 'c2',
            kind: 'bible',
            title: 'يوحنا 3:17',
            confidence: 0.85,
            matchReason: 'ref',
            refData: { bookCode: 'JHN', chapter: 3, verse: 17 },
          },
        ],
      },
    });
    assert.equal(pickPlan.intent, 'followup_select_candidate');
    assert.ok(pickPlan.actions.some((a) => a.payload.verseStart === 17 || a.payload.chapter === 3));

    // 2) Switch active Bible passage to English ("اعرضها بالإنجليزي")
    const jhn = getVersesRange('SVD', 'JHN', 3, 16, 16);
    presentBibleVerses(jhn, 'SVD', { sourceTrigger: 'test' });
    const trPlan = await planAgentTaskV2({ query: 'اعرضها بالإنجليزي', translation: 'SVD' });
    assert.equal(trPlan.intent, 'followup_other_translation');
    const trAct = trPlan.actions.find((a) => a.payload.translation === 'WEB');
    assert.ok(trAct, 'Expected WEB translation action');

    // 3) Continue reading ("كمّل الآيات")
    const contPlan = await planAgentTaskV2({ query: 'كمّل الآيات', translation: 'SVD' });
    assert.equal(contPlan.intent, 'followup_continue_passage');
    const contAct = contPlan.actions.find((a) => a.tool === 'display_bible');
    assert.ok(contAct);
    assert.equal(contAct.payload.verseStart, 17);

    // 4) Add active/last item to plan ("حطها في خطة الاجتماع")
    const addPlan = await planAgentTaskV2({ query: 'حطها في خطة الاجتماع', translation: 'SVD' });
    assert.equal(addPlan.intent, 'followup_add_last_to_plan');
    assert.ok(addPlan.actions.some((a) => a.tool === 'add_to_service_playlist'));
  });
});

test('Scenario 15: Text AI Assistant zero cloud SpeechRecognition & audio capture guarantee', () => {
  const voiceUi = fs.readFileSync(path.resolve(process.cwd(), 'src/components/VoiceAssistantView.tsx'), 'utf8');
  assert.equal(/SpeechRecognition|webkitSpeechRecognition/.test(voiceUi), false, 'VoiceAssistantView must not use cloud SpeechRecognition');
  assert.equal(/getUserMedia|AudioContext|webkitAudioContext/.test(voiceUi), false, 'VoiceAssistantView must not capture microphone audio');

  const manifestPath = path.resolve(process.cwd(), 'public/models/Xenova/opus-mt-ar-en/manifest.json');
  assert.equal(fs.existsSync(manifestPath), true, 'opus-mt-ar-en manifest.json must exist in public/models');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { files: Array<{ file: string; size: number }> };
  assert.ok(manifest.files.some((f) => f.file.endsWith('.onnx')));
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'public/vendor/transformers/transformers.min.js')),
    true
  );
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'public/vendor/transformers/ort-wasm-simd-threaded.jsep.wasm')),
    true
  );
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'public/sw.js')),
    true
  );
});

test('Scenario 16: All 11 real-world Egyptian Arabic church workflows resolve accurately offline', async () => {
  await saveAndResetStateAfter(async () => {
    updatePermissionsV2({ preset: 'live_assisted' });

    // 1. افتح مزمور ٢٣
    const p1 = await planAgentTaskV2({ query: 'افتح مزمور ٢٣', translation: 'SVD' });
    assert.equal(p1.intent, 'bible_reference');
    assert.equal((p1.candidates[0]?.refData as any)?.bookCode, 'PSA');
    assert.equal((p1.candidates[0]?.refData as any)?.chapter, 23);

    // 2. هات الآية اللي بتتكلم عن المحبة (must rank NT love verses ahead of 2SA 13:15)
    const p2 = await planAgentTaskV2({ query: 'هات الآية اللي بتتكلم عن المحبة', translation: 'SVD' });
    assert.equal(p2.intent, 'verse_fragment');
    assert.ok(p2.candidates.length >= 1);
    assert.notEqual((p2.candidates[0].refData as any).bookCode, '2SA');
    assert.ok(
      ['1CO', '1JN', 'JHN', 'ROM', 'EPH', 'PSA', 'GAL', 'PHP'].includes(
        (p2.candidates[0].refData as any).bookCode
      ),
      `Expected prominent Bible passage on love, got ${(p2.candidates[0].refData as any).bookCode}`
    );

    // 3. اعرض يوحنا 3 16
    const p3 = await planAgentTaskV2({ query: 'اعرض يوحنا 3 16', translation: 'SVD' });
    assert.equal(p3.intent, 'bible_reference');
    const act3 = p3.actions.find((a) => a.tool === 'display_bible');
    assert.ok(act3);
    assert.equal(act3.payload.bookCode, 'JHN');
    assert.equal(act3.payload.chapter, 3);
    assert.equal(act3.payload.verseStart, 16);

    // 4 & 6. شغل ترنيمة عجيبة نعمة ربي -> حط الترنيمة دي في خطة الاجتماع
    const p4 = await planAgentTaskV2({ query: 'شغل ترنيمة عجيبة نعمة ربي', translation: 'SVD' });
    assert.equal(p4.intent, 'hymn_request');
    assert.ok(p4.candidates.length >= 1);

    const p6 = await planAgentTaskV2({
      query: 'حط الترنيمة دي في خطة الاجتماع',
      translation: 'SVD',
      sessionContext: { lastCandidates: p4.candidates },
    });
    assert.equal(p6.intent, 'followup_add_last_to_plan');
    const act6 = p6.actions.find((a) => a.tool === 'add_to_service_playlist');
    assert.ok(act6);

    // 5. دورلي على ترنيمة عن القيامة
    const p5Intent = parseNaturalAgentIntent('دورلي على ترنيمة عن القيامة');
    assert.equal(p5Intent.kind, 'hymn_request');
    assert.equal(p5Intent.cleanSearchText, 'القيامه');

    // 7. افتح الخطة اللي فاتت (explicit parse; empty DB reports honestly)
    const p7Intent = parseNaturalAgentIntent('افتح الخطة اللي فاتت');
    assert.equal(p7Intent.kind, 'open_previous_service_plan');

    // 8. جهز عظة عن المحبة
    const p8 = await planAgentTaskV2({ query: 'جهز عظة عن المحبة', translation: 'SVD' });
    assert.equal(p8.intent, 'sermon_preparation');
    assert.ok(p8.candidates.length >= 1);
    assert.notEqual((p8.candidates[0].refData as any).bookCode, '2SA');

    // 9. اعمل عرض تقديمي عن الصليب من أربع شرائح
    const p9 = await planAgentTaskV2({ query: 'اعمل عرض تقديمي عن الصليب من أربع شرائح', translation: 'SVD' });
    assert.equal(p9.intent, 'presentation_deck');
    const deckAct = p9.actions.find((a) => a.tool === 'create_presentation_deck');
    assert.ok(deckAct);
    assert.equal(deckAct.payload.slideCount, 4);
    assert.equal(deckAct.payload.topic, 'الصليب');

    // 10. هات اللي بعده
    const p10Intent = parseNaturalAgentIntent('هات اللي بعده');
    assert.equal(p10Intent.kind, 'context_next');

    // 11. تراجع عن آخر خطوة (execute display -> plan undo -> execute undo -> state restored)
    presentCustomSlide({ title: 'Before Undo Test', body: 'Initial slide', sourceTrigger: 'test' });
    const exec3 = await executeAgentActionV2({ action: act3, trigger: 'manual' });
    assert.equal(exec3.success, true);
    assert.ok(exec3.undoId);

    const p11 = await planAgentTaskV2({
      query: 'تراجع عن آخر خطوة',
      translation: 'SVD',
      sessionContext: { lastUndoId: exec3.undoId },
    });
    assert.equal(p11.intent, 'context_undo');
    const undoAct = p11.actions.find((a) => a.tool === 'undo_last_action');
    assert.ok(undoAct);
    const execUndo = await executeAgentActionV2({ action: undoAct, trigger: 'manual' });
    assert.equal(execUndo.success, true);
    assert.equal(getState().activeTitle, 'Before Undo Test');
  });
});


test('Scenario 18: Offline translation request & app navigation plan + execute cleanly', async () => {
  await saveAndResetStateAfter(async () => {
    updatePermissionsV2({ preset: 'assistive' });

    // 1) Translation request wrapping a Bible reference must classify as translation_request & ground to SQLite WEB
    const trPlan = await planAgentTaskV2({ query: 'ترجم للإنجليزي: يوحنا 3:16', translation: 'SVD' });
    assert.equal(trPlan.intent, 'translation_request');
    const trAct = trPlan.actions.find((a) => a.tool === 'translate_text');
    assert.ok(trAct, 'Expected translate_text action');
    assert.equal(trAct.payload.targetLang, 'en');
    assert.equal(trAct.payload.grounded, true);
    assert.ok(String(trAct.payload.translatedText || '').includes('God so loved'));

    const trExec = await executeAgentActionV2({ action: trAct, trigger: 'manual' });
    assert.equal(trExec.success, true);
    assert.ok(String((trExec.data as any)?.translatedText || '').includes('God so loved'));

    // 2) General non-Scripture translation leaves grounded=false so MarianMT worker executes locally
    const genPlan = await planAgentTaskV2({
      query: 'ترجم للإنجليزي: أهلاً بكم في اجتماع النهاردة',
      translation: 'SVD',
    });
    assert.equal(genPlan.intent, 'translation_request');
    const genAct = genPlan.actions.find((a) => a.tool === 'translate_text');
    assert.ok(genAct);
    assert.equal(genAct.payload.grounded, false);

    // 3) App Navigation intent routes safely without altering hymns search ("افتح مكتبة الترانيم")
    const navPlan = await planAgentTaskV2({ query: 'افتح مكتبة الترانيم', translation: 'SVD' });
    assert.equal(navPlan.intent, 'app_navigation');
    const navAct = navPlan.actions.find((a) => a.tool === 'navigate_app_view');
    assert.ok(navAct);
    assert.equal(navAct.payload.section, 'bibleHymns');
    assert.equal(navAct.payload.subTab, 'hymns');

    const navExec = await executeAgentActionV2({ action: navAct, trigger: 'manual' });
    assert.equal(navExec.success, true);
    assert.equal((navExec.data as any)?.section, 'bibleHymns');
  });
});




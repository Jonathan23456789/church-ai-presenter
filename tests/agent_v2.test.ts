// © 2026 Jonathan. All Rights Reserved.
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
  deleteServicePlan,
  emergencyStopAgent,
  executeAgentActionV2,
  executeAgentBatchV2,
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
    'src/agent/voiceEngine.ts',
    'src/components/agent/ChurchlyAgentV2.tsx',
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

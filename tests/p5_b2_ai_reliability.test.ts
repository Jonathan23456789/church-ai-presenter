import './helpers/isolatedDbSetup';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AGENT_ACTION_REGISTRY,
  EXCLUDED_ADMIN_TOOLS,
  executeAgentActionV2,
  getAgentCapabilitiesSummary,
  getOperatorActionRegistry,
  getPermissionsV2,
  planAgentTaskV2,
  undoAgentAction,
  updatePermissionsV2,
} from '../server/agentV2Service';
import { buildAuthorizedToolsForRole } from '../server/aiProviders';
import { getHymnById } from '../server/hymnService';
import {
  clearServicePlaylist,
  getState,
  presentCustomSlide,
  presentHymn,
  restoreFullSnapshot,
} from '../server/presentationState';

async function saveAndResetAfter(fn: () => Promise<void>) {
  const before = JSON.parse(JSON.stringify(getState()));
  const beforePerms = JSON.parse(JSON.stringify(getPermissionsV2()));
  try {
    await fn();
  } finally {
    restoreFullSnapshot(before);
    updatePermissionsV2({
      preset: beforePerms.preset,
      directExecution: beforePerms.directExecution,
      modes: beforePerms.modes,
    });
  }
}

test('P5-B2: Admin member/attendance tools are hidden from operator & LLM catalogs while registry preserves internal 62 tools', () => {
  assert.equal(AGENT_ACTION_REGISTRY.length, 62);
  const operatorTools = getOperatorActionRegistry();
  const caps = getAgentCapabilitiesSummary();

  assert.equal(operatorTools.length, 58);
  assert.equal(caps.operatorActionRegistry.length, 58);
  assert.equal(caps.excludedAdminToolsCount, 4);

  for (const excluded of EXCLUDED_ADMIN_TOOLS) {
    assert.equal(
      operatorTools.some((t) => t.tool === excluded),
      false,
      `Operator catalog must exclude ${excluded}`
    );
    assert.equal(
      caps.operatorActionRegistry.some((t) => t.tool === excluded),
      false,
      `Capabilities summary operator catalog must exclude ${excluded}`
    );
  }

  for (const role of ['director', 'operator', 'graphics', 'viewer'] as const) {
    const authTools = buildAuthorizedToolsForRole(role, true);
    for (const excluded of EXCLUDED_ADMIN_TOOLS) {
      assert.equal(
        authTools.some((t) => t.tool === excluded),
        false,
        `Authorized tools for ${role} must exclude ${excluded}`
      );
    }
  }
});

test('P5-B2: All 10 AR/EN representative commands resolve accurately (incl. Show John chapter 3 -> JHN & Play this hymn context)', async () => {
  await saveAndResetAfter(async () => {
    const p1 = await planAgentTaskV2({ query: 'افتح تكوين 5', translation: 'SVD', sessionId: 'p5b2-cmds' });
    assert.equal(p1.intent, 'bible_reference');
    assert.equal(p1.actions.find((a) => a.tool === 'open_bible_chapter')?.payload.bookCode, 'GEN');
    assert.equal(p1.actions.find((a) => a.tool === 'open_bible_chapter')?.payload.chapter, 5);

    const p2 = await planAgentTaskV2({ query: 'اعرض يوحنا 3', translation: 'SVD', sessionId: 'p5b2-cmds' });
    assert.equal(p2.actions.find((a) => a.tool === 'display_bible')?.payload.bookCode, 'JHN');
    assert.equal(p2.actions.find((a) => a.tool === 'display_bible')?.payload.chapter, 3);

    const p3 = await planAgentTaskV2({ query: 'شغل ترنيمة صليلوا', translation: 'SVD', sessionId: 'p5b2-cmds' });
    assert.equal(p3.intent, 'hymn_request');
    assert.equal(
      p3.actions.some((a) => a.tool === 'display_hymn'),
      false,
      'Must NOT auto-display an arbitrary local hymn for unknown/typo query صليلوا'
    );
    assert.ok(p3.responseAr.includes('لم أجد') || p3.warnings.length > 0);

    const p4 = await planAgentTaskV2({ query: 'ارجع للشريحة السابقة', translation: 'SVD', sessionId: 'p5b2-cmds' });
    assert.equal(p4.actions.find((a) => a.tool === 'navigate_slide')?.payload.delta, -1);

    const p5 = await planAgentTaskV2({ query: 'اعرض الآية التالية', translation: 'SVD', sessionId: 'p5b2-cmds' });
    assert.equal(p5.intent, 'context_next');
    const p5Disp = p5.actions.find((a) => a.tool === 'display_bible');
    assert.equal(p5Disp?.payload.bookCode, 'JHN');
    assert.equal(p5Disp?.payload.verseStart, 2);

    const p6 = await planAgentTaskV2({ query: 'Open Genesis chapter 5.', translation: 'WEB', sessionId: 'p5b2-cmds' });
    assert.equal(p6.actions.find((a) => a.tool === 'open_bible_chapter')?.payload.bookCode, 'GEN');
    assert.equal(p6.actions.find((a) => a.tool === 'open_bible_chapter')?.payload.chapter, 5);

    const p7 = await planAgentTaskV2({ query: 'Show John chapter 3.', translation: 'WEB', sessionId: 'p5b2-cmds' });
    assert.equal(p7.actions.find((a) => a.tool === 'display_bible')?.payload.bookCode, 'JHN', 'Show John chapter 3 must map to Gospel of John (JHN), never 1 John (1JN)');
    assert.equal(p7.actions.find((a) => a.tool === 'display_bible')?.payload.chapter, 3);

    // Play this hymn with no hymn in active context must NOT search for "this ." and play a random song
    presentCustomSlide({ title: 'Clean Slate', body: 'Slide', sourceTrigger: 'p5b2' });
    const p8NoCtx = await planAgentTaskV2({ query: 'Play this hymn.', translation: 'WEB', sessionId: 'p5b2-no-hymn' });
    assert.equal(p8NoCtx.actions.some((a) => a.tool === 'display_hymn'), false);
    assert.ok(p8NoCtx.warnings.length > 0 || /no active/i.test(p8NoCtx.responseEn));

    // Play this hymn WITH an active hymn uses the active hymn cleanly
    const h1 = getHymnById(1)!;
    assert.ok(h1);
    presentHymn(h1, 0, 'p5b2-test');
    const p8WithCtx = await planAgentTaskV2({ query: 'Play this hymn.', translation: 'WEB', sessionId: 'p5b2-with-hymn' });
    const dispH = p8WithCtx.actions.find((a) => a.tool === 'display_hymn');
    assert.equal(dispH?.payload.hymnId, 1);

    const p9 = await planAgentTaskV2({ query: 'Go to the previous slide.', translation: 'WEB', sessionId: 'p5b2-cmds' });
    assert.equal(p9.actions.find((a) => a.tool === 'navigate_slide')?.payload.delta, -1);

    const p10 = await planAgentTaskV2({ query: 'Show the next verse.', translation: 'WEB', sessionId: 'p5b2-cmds' });
    const p10Disp = p10.actions.find((a) => a.tool === 'display_bible');
    assert.equal(p10Disp?.payload.bookCode, 'JHN');
    assert.equal(p10Disp?.payload.verseStart, 2);
  });
});

test('P5-B2: Confirmation rules, parameter validation, duplicate-execution idempotency, and honest undo/irreversibility', async () => {
  await saveAndResetAfter(async () => {
    updatePermissionsV2({ preset: 'assistive' });
    presentCustomSlide({ title: 'Baseline', body: 'Initial', sourceTrigger: 'p5b2' });
    clearServicePlaylist();

    // 1. Parameter validation rejects invalid hymnId with AR/EN message
    const badHymn = await executeAgentActionV2({
      action: { id: 'p5b2_bad_hymn', tool: 'display_hymn', category: 'display_hymns', payload: { hymnId: -3 } },
      trigger: 'manual',
    });
    assert.equal(badHymn.success, false);
    assert.ok(badHymn.resultSummary.length > 0 && badHymn.error && badHymn.error.length > 0);

    // 2. Duplicate execution prevention (same mutating action.id executed twice sequentially only adds 1 item)
    const addAction = {
      id: `p5b2_dedup_${Date.now()}`,
      tool: 'add_to_service_playlist' as const,
      category: 'add_service_playlist' as const,
      payload: { itemType: 'hymn', title: 'Dedup Hymn', hymnId: 1 },
    };
    const r1 = await executeAgentActionV2({ action: addAction, trigger: 'manual' });
    assert.equal(r1.success, true);
    assert.equal(r1.verifiedPostState, true);
    assert.equal(r1.reversible, true);
    const countAfterFirst = getState().servicePlaylist.length;

    const r2 = await executeAgentActionV2({ action: addAction, trigger: 'manual' });
    assert.equal(r2.success, true);
    assert.equal(r2.deduplicated, true);
    assert.equal(getState().servicePlaylist.length, countAfterFirst);

    // 3. Clearing service playlist requires confirmation
    const clearBlocked = await executeAgentActionV2({
      action: { id: `p5b2_clear_${Date.now()}`, tool: 'edit_service_plan', category: 'edit_service_plans', payload: { operation: 'clear' } },
      trigger: 'manual',
      confirmedDestructive: false,
    });
    assert.equal(clearBlocked.success, false);
    assert.equal(clearBlocked.status, 'awaiting_approval');
    assert.ok(getState().servicePlaylist.length >= 1);

    const clearAllowed = await executeAgentActionV2({
      action: { id: `p5b2_clear_ok_${Date.now()}`, tool: 'edit_service_plan', category: 'edit_service_plans', payload: { operation: 'clear' } },
      trigger: 'manual',
      confirmedDestructive: true,
    });
    assert.equal(clearAllowed.success, true);
    assert.equal(getState().servicePlaylist.length, 0);

    // 4. Undo restores previous state; calling same undoId again reports expired/unavailable
    assert.ok(clearAllowed.undoId);
    const undone = undoAgentAction(clearAllowed.undoId!);
    assert.equal(undone.success, true);
    assert.equal(undone.state.servicePlaylist.length, countAfterFirst);
    assert.throws(() => undoAgentAction(clearAllowed.undoId!), /expired|not found/i);

    // 5. Irreversible action honestly communicates reversible=false + bilingual reasons
    const irrev = await executeAgentActionV2({
      action: {
        id: `p5b2_irrev_${Date.now()}`,
        tool: 'manage_calendar',
        category: 'edit_service_plans',
        payload: { operation: 'create', title: 'Rehearsal Night', event_date: '2027-01-10' },
      },
      trigger: 'manual',
    });
    assert.equal(irrev.success, true);
    assert.equal(irrev.reversible, false);
    assert.equal(irrev.undoId, undefined);
    assert.ok(irrev.undoUnavailableReasonAr && irrev.undoUnavailableReasonAr.length > 10);
    assert.ok(irrev.undoUnavailableReasonEn && irrev.undoUnavailableReasonEn.length > 10);
  });
});

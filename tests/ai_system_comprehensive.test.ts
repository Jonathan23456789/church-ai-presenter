// © 2026 Jonathan. All Rights Reserved.
import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getDb } from '../server/db';
import { createHymn, deleteHymn } from '../server/hymnService';
import {
  clearServicePlaylist,
  getAllSettings,
  getState,
  loadPersistedThemeOnBoot,
  presentCustomSlide,
  updateSettings,
} from '../server/presentationState';
import {
  addPlaylistCue,
} from '../server/presentationState';
import {
  splitUniversalSlidesBalanced,
  previewUniversalResult,
  presentUniversalResult,
} from '../server/presentationState';
import {
  AGENT_ACTION_REGISTRY,
  checkRolePermissionForTool,
  executeAgentActionV2,
  getPermissionsV2,
  planAgentTaskV2,
  undoAgentAction,
  updatePermissionsV2,
  validateToolPayload,
} from '../server/agentV2Service';
import {
  AiProviderError,
  buildAuthorizedToolsForRole,
  getProvidersCatalogStatus,
  normalizeAiProviderId,
  verifyProviderConnection,
} from '../server/aiProviders';
import { orchestrateAiRequest } from '../server/aiOrchestrator';
import {
  deleteAiMemory,
  listConversationHistory,
  redactSensitiveText,
  retrieveRelevantMemories,
  saveAiMemory,
  updateAiMemoryShareFlag,
} from '../server/memoryService';
import {
  buildSearchVariants,
  cleanSearchQuery,
  importUniversalResultToLibrary,
  runUniversalHymnSearch,
} from '../server/universalHymnFinder';
import {
  getAudioMixerState,
  getActiveLowerThird,
  saveAudioMixerState,
  updateActiveLowerThird,
} from '../server/studioService';
import type { UniversalHymnResult } from '../src/shared/types';

loadPersistedThemeOnBoot();

async function withRestoredSettingsAndEnv<T>(fn: () => Promise<T>): Promise<T> {
  const prevSettings = getAllSettings();
  const prevPerms = getPermissionsV2();
  const prevEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    AZURE_OPENAI_API_KEY: process.env.AZURE_OPENAI_API_KEY,
    AZURE_OPENAI_ENDPOINT: process.env.AZURE_OPENAI_ENDPOINT,
    AZURE_OPENAI_DEPLOYMENT: process.env.AZURE_OPENAI_DEPLOYMENT,
  };
  try {
    return await fn();
  } finally {
    updateSettings({
      ai_mode: normalizeAiProviderId(prevSettings.ai_mode || 'offline'),
      user_role: prevSettings.user_role || 'director',
      allow_online_hymn_discovery: prevSettings.allow_online_hymn_discovery || 'false',
    });
    updatePermissionsV2({ directExecution: prevPerms.directExecution, modes: prevPerms.modes });
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    clearServicePlaylist();
  }
}

test('AI Architecture: Default offline mode, zero Hybrid mode, and zero silent Cloud switching', async () => {
  await withRestoredSettingsAndEnv(async () => {
    // 1. Normalization eliminates legacy hybrid mode
    assert.equal(normalizeAiProviderId(undefined), 'offline');
    assert.equal(normalizeAiProviderId('hybrid'), 'offline');
    assert.equal(normalizeAiProviderId('unknown_engine'), 'offline');
    assert.equal(normalizeAiProviderId('gemini'), 'gemini');
    assert.equal(normalizeAiProviderId('openai'), 'openai');
    assert.equal(normalizeAiProviderId('anthropic'), 'anthropic');
    assert.equal(normalizeAiProviderId('copilot'), 'copilot');

    const catalog = getProvidersCatalogStatus();
    assert.equal(catalog.some((p) => (p.id as string) === 'hybrid'), false);
    const offlineDesc = catalog.find((p) => p.id === 'offline')!;
    assert.equal(offlineDesc.isOffline, true);
    assert.equal(offlineDesc.status, 'ready');

    // 2. Offline orchestration succeeds 100% locally with zero network
    const offlineCheck = await verifyProviderConnection('offline');
    assert.equal(offlineCheck.ok, true);

    const out = await orchestrateAiRequest({
      query: 'افتح مزمور 23',
      providerId: 'offline',
      sessionId: 'test_isolation_session',
    });
    assert.equal(out.providerId, 'offline');
    assert.equal(out.plan.offlineOnly, true);
    assert.equal(out.plan.providerUsed, 'offline');
    const conv = listConversationHistory('test_isolation_session', 10);
    assert.ok(conv.length >= 2);

    // 3. Cloud providers fail honestly when credentials are missing (NEVER silent-fallback to offline)
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.AZURE_OPENAI_API_KEY;
    delete process.env.AZURE_OPENAI_ENDPOINT;
    delete process.env.AZURE_OPENAI_DEPLOYMENT;

    for (const cloudId of ['gemini', 'openai', 'anthropic', 'copilot'] as const) {
      const testConn = await verifyProviderConnection(cloudId);
      assert.equal(testConn.ok, false);
      assert.equal(testConn.configured, false);

      await assert.rejects(
        () => orchestrateAiRequest({ query: 'مرحبا', providerId: cloudId }),
        (err: unknown) => {
          assert.ok(err instanceof AiProviderError);
          assert.equal(err.providerId, cloudId);
          assert.equal(err.code, 'MISSING_CREDENTIALS');
          assert.equal(err.httpStatus, 401);
          assert.ok(err.messageEn.toLowerCase().includes('no silent fallback'));
          return true;
        }
      );
    }

    // Clean test conversation turns
    getDb().prepare("DELETE FROM ai_conversations WHERE session_id = 'test_isolation_session'").run();
  });
});

test('Security, RBAC (4 roles), Input Validation & Destructive Confirmation Gates', async () => {
  await withRestoredSettingsAndEnv(async () => {
    // Registry grew from 52 to 62 with 10 approved Service Flow, Bible Study, Worship Stage & Production OS tools.
    assert.equal(AGENT_ACTION_REGISTRY.length, 62);

    // 1. RBAC matrix checks
    assert.equal(checkRolePermissionForTool('viewer', 'search_bible', 'search_bible').allowed, true);
    assert.equal(checkRolePermissionForTool('viewer', 'display_bible', 'display_bible').allowed, false);
    assert.equal(checkRolePermissionForTool('viewer', 'delete_slide', 'delete_files').allowed, false);
    assert.equal(checkRolePermissionForTool('viewer', 'switch_studio_scene', 'change_presentation').allowed, false);

    assert.equal(checkRolePermissionForTool('graphics', 'update_lower_third', 'change_presentation').allowed, true);
    assert.equal(checkRolePermissionForTool('graphics', 'switch_studio_scene', 'change_presentation').allowed, false);
    assert.equal(checkRolePermissionForTool('graphics', 'delete_media_item', 'delete_files').allowed, false);

    assert.equal(checkRolePermissionForTool('operator', 'display_bible', 'display_bible').allowed, true);
    assert.equal(checkRolePermissionForTool('operator', 'insert_slide_after', 'edit_presentation_content').allowed, true);
    assert.equal(checkRolePermissionForTool('operator', 'update_app_setting', 'change_settings').allowed, false);

    assert.equal(checkRolePermissionForTool('director', 'update_app_setting', 'change_settings').allowed, true);

    // Cloud tool declarations strictly reflect role + online hymn toggle
    const viewerTools = buildAuthorizedToolsForRole('viewer', false);
    assert.equal(viewerTools.some((t) => t.tool === 'display_bible'), false);
    assert.equal(viewerTools.some((t) => t.tool === 'search_hymns_online'), false);
    const directorOnlineTools = buildAuthorizedToolsForRole('director', true);
    assert.equal(directorOnlineTools.some((t) => t.tool === 'search_hymns_online'), true);

    // 2. Payload Injection & Traversal checks
    assert.equal(validateToolPayload('search_hymns', { query: "'; DROP TABLE hymns; --" }).valid, false);
    assert.equal(validateToolPayload('search_media', { query: '../../etc/passwd' }).valid, false);
    assert.equal(validateToolPayload('display_bible', { chapter: 999 }).valid, false);
    assert.equal(validateToolPayload('control_studio_audio', { gain: 9.5 }).valid, false);
    assert.equal(validateToolPayload('fetch_online_hymn_lyrics', { sourceUrl: 'http://127.0.0.1:3000/api/settings' }).valid, false);
    assert.equal(validateToolPayload('fetch_online_hymn_lyrics', { sourceUrl: 'http://localhost/admin' }).valid, false);
    assert.equal(validateToolPayload('fetch_online_hymn_lyrics', { sourceUrl: 'https://st-takla.org/lyrics/ar/songs/1' }).valid, true);

    // 3. Destructive slide deletion always requires confirmedDestructive: true
    presentCustomSlide({ title: 'Slide One', body: 'First slide body', sourceTrigger: 'test' });
    updatePermissionsV2({ preset: 'live_assisted' });

    const insRes = await executeAgentActionV2({
      action: { id: 'ins_1', tool: 'insert_slide_after', category: 'edit_presentation_content', payload: { title: 'Slide Two', body: 'Second' } },
      trigger: 'manual',
      roleKey: 'operator',
    });
    assert.equal(insRes.success, true);
    assert.equal(getState().slides.length, 2);

    const blockedDel = await executeAgentActionV2({
      action: { id: 'del_slide_blocked', tool: 'delete_slide', category: 'delete_files', payload: { slideIndex: 1 } },
      trigger: 'manual',
      confirmedDestructive: false,
      roleKey: 'director',
    });
    assert.equal(blockedDel.success, false);
    assert.equal(blockedDel.status, 'awaiting_approval');
    assert.equal(getState().slides.length, 2);

    const allowedDel = await executeAgentActionV2({
      action: { id: 'del_slide_ok', tool: 'delete_slide', category: 'delete_files', payload: { slideIndex: 1 } },
      trigger: 'manual',
      confirmedDestructive: true,
      roleKey: 'director',
    });
    assert.equal(allowedDel.success, true);
    assert.equal(getState().slides.length, 1);

    // Undo restores deleted slide
    const undone = undoAgentAction(allowedDel.undoId!);
    assert.equal(undone.success, true);
    assert.equal(undone.state.slides.length, 2);
  });
});

test('SQLite Long-Term Memory: Secret Redaction, Cloud Isolation (shareWithCloud=false by default), and Recall', () => {
  const secretInput = 'My gemini key is AIzaSyTestFakeSecretKey1234567890 and token Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9';
  const redacted = redactSensitiveText(secretInput);
  assert.equal(redacted.includes('AIzaSyTestFakeSecretKey1234567890'), false);
  assert.equal(redacted.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'), false);
  assert.ok(redacted.includes('[REDACTED]'));

  const memPrivate = saveAiMemory({
    category: 'preference',
    memoryKey: 'test_private_pref_key',
    memoryValue: `مزمور الخدمة الأسبوعية · ${secretInput}`,
    contextTags: 'test,psalm',
    importance: 0.9,
  });

  try {
    assert.equal(memPrivate.shareWithCloud, false);
    assert.equal(memPrivate.memoryValue.includes('AIza'), false);

    const localHits = retrieveRelevantMemories('الخدمة الأسبوعية', { shareWithCloudOnly: false, limit: 10 });
    assert.ok(localHits.some((m) => m.id === memPrivate.id));

    const cloudHitsBefore = retrieveRelevantMemories('الخدمة الأسبوعية', { shareWithCloudOnly: true, limit: 10 });
    assert.equal(cloudHitsBefore.some((m) => m.id === memPrivate.id), false);

    const toggled = updateAiMemoryShareFlag(memPrivate.id, true);
    assert.equal(toggled?.shareWithCloud, true);

    const cloudHitsAfter = retrieveRelevantMemories('الخدمة الأسبوعية', { shareWithCloudOnly: true, limit: 10 });
    assert.ok(cloudHitsAfter.some((m) => m.id === memPrivate.id));
  } finally {
    deleteAiMemory(memPrivate.id);
  }
});

test('Expanded Control Tools: Studio, Lower Third, Audio Mixer, Members, Attendance, Gap Audit & Relative Bible Books', async () => {
  await withRestoredSettingsAndEnv(async () => {
    updatePermissionsV2({ preset: 'live_assisted' });
    const prevLT = getActiveLowerThird();
    const prevMixer = getAudioMixerState();
    const db = getDb();

    try {
      // 1. Studio scene, lower third & audio
      const sceneRes = await executeAgentActionV2({
        action: { id: 'sc_1', tool: 'switch_studio_scene', category: 'change_presentation', payload: { sceneQuery: 'كاميرا' } },
        trigger: 'manual',
        roleKey: 'director',
      });
      assert.equal(sceneRes.success, true);

      const ltRes = await executeAgentActionV2({
        action: {
          id: 'lt_1',
          tool: 'update_lower_third',
          category: 'change_presentation',
          payload: { visible: true, primaryText: 'اختبار البث', secondaryText: 'كنيسة تشيرشلي' },
        },
        trigger: 'manual',
        roleKey: 'graphics',
      });
      assert.equal(ltRes.success, true);
      assert.equal(getActiveLowerThird().primaryText, 'اختبار البث');

      const audRes = await executeAgentActionV2({
        action: { id: 'aud_1', tool: 'control_studio_audio', category: 'play_audio', payload: { muted: true } },
        trigger: 'manual',
        roleKey: 'operator',
      });
      assert.equal(audRes.success, true);

      // 2. Members & Attendance
      const memAdd = await executeAgentActionV2({
        action: {
          id: 'm_add',
          tool: 'add_church_member',
          category: 'edit_service_plans',
          payload: { name: 'Test Servant', name_ar: 'خادم اختبار مؤقت', role: 'worship', ministry: 'التسبيح' },
        },
        trigger: 'manual',
      });
      assert.equal(memAdd.success, true);

      const memSearch = await executeAgentActionV2({
        action: { id: 'm_search', tool: 'search_church_members', category: 'read_documents', payload: { query: 'اختبار مؤقت' } },
        trigger: 'manual',
      });
      assert.equal(memSearch.success, true);
      assert.ok(((memSearch.data as any).members as unknown[]).length >= 1);

      const attAdd = await executeAgentActionV2({
        action: {
          id: 'att_add',
          tool: 'record_attendance',
          category: 'edit_service_plans',
          payload: { service_title: 'اجتماع اختبار مؤقت', attendees_count: 135 },
        },
        trigger: 'manual',
      });
      assert.equal(attAdd.success, true);

      // 3. Service gap check (empty -> reports gaps; populated -> reports balanced)
      clearServicePlaylist();
      const gapEmpty = await executeAgentActionV2({
        action: { id: 'gap_1', tool: 'check_service_gaps', category: 'read_documents', payload: {} },
        trigger: 'manual',
      });
      assert.equal(gapEmpty.success, true);
      assert.ok(((gapEmpty.data as any).missing as string[]).length >= 3);

      addPlaylistCue({ itemType: 'bible', title: 'يوحنا 3:16', bibleRef: { translation: 'SVD', bookCode: 'JHN', chapter: 3, verseStart: 16, verseEnd: 16 } });
      addPlaylistCue({ itemType: 'hymn', title: 'ترنيمة', hymnId: 1 });
      addPlaylistCue({ itemType: 'pptx', title: 'شرائح العظة', mediaId: 1 });
      const gapFull = await executeAgentActionV2({
        action: { id: 'gap_2', tool: 'check_service_gaps', category: 'read_documents', payload: {} },
        trigger: 'manual',
      });
      assert.equal(((gapFull.data as any).missing as string[]).length, 0);

      // 4. Relative Bible book navigation ("روح للسفر اللي بعد الخروج" -> Leviticus)
      const relPlan = await planAgentTaskV2({ query: 'روح للسفر اللي بعد الخروج', translation: 'SVD' });
      assert.equal(relPlan.intent, 'relative_bible_book');
      assert.ok(relPlan.actions.some((a) => a.payload.bookCode === 'LEV'));
    } finally {
      updateActiveLowerThird(prevLT);
      saveAudioMixerState(prevMixer);
      db.prepare("DELETE FROM church_members WHERE name_ar = 'خادم اختبار مؤقت'").run();
      db.prepare("DELETE FROM church_attendance WHERE service_title = 'اجتماع اختبار مؤقت'").run();
    }
  });
});

test('Intelligent Hymn Discovery: All 10 End-to-End Scenarios (Local, Missing Offer, Arabic Normalization, Engine Isolation, Slide Split, Dedup Import, Copyright Block, Offline Resilience)', async () => {
  await withRestoredSettingsAndEnv(async () => {
    updatePermissionsV2({ preset: 'live_assisted' });
    updateSettings({ ai_mode: 'offline', allow_online_hymn_discovery: 'false' });

    // S1: Local match found immediately
    const localPlan = await planAgentTaskV2({ query: 'شغل ترنيمة عجيبة نعمة ربي', translation: 'SVD', allowOnlineHymnSearch: false });
    assert.equal(localPlan.intent, 'hymn_request');
    assert.ok(localPlan.actions.some((a) => a.tool === 'display_hymn'));
    assert.equal(localPlan.actions.some((a) => a.tool === 'search_hymns_online'), false);

    // S2: Missing hymn offers online search interactively without auto-switching AI engine or running online unconfirmed
    const missingPlan = await planAgentTaskV2({
      query: 'شغل ترنيمة غير موجودة نهائيا في القاعدة 99441',
      translation: 'SVD',
      allowOnlineHymnSearch: false,
    });
    assert.equal(missingPlan.intent, 'hymn_request');
    assert.equal(missingPlan.offlineOnly, true);
    assert.equal(missingPlan.providerUsed, 'offline');
    assert.equal(missingPlan.responseAr, 'لم أجد هذه الترنيمة في مكتبة الترانيم المحلية. هل تريد البحث عنها عبر الإنترنت؟');
    const suggestOnline = missingPlan.actions.find((a) => a.tool === 'search_hymns_online');
    assert.ok(suggestOnline);
    assert.equal(suggestOnline.status, 'awaiting_approval');
    assert.equal(suggestOnline.requiresConfirmation, true);

    // S3: Egyptian Arabic & typo variant normalization
    assert.equal(cleanSearchQuery('دور على ترنيمة عن القيامة'), 'القيامة');
    const variants = buildSearchVariants('بارك يا نفس الرب');
    assert.ok(variants.variants.some((v) => v.includes('باركي') || v.includes('نفسي')));

    // S4: Explicit online search action preserves strict Offline AI mode
    const onlinePlan = await planAgentTaskV2({
      query: 'دور عليها أونلاين بارك يا نفسي الرب',
      translation: 'SVD',
      allowOnlineHymnSearch: true,
    });
    assert.equal(onlinePlan.intent, 'hymn_online_search');
    assert.equal(onlinePlan.providerUsed, 'offline');
    assert.equal(onlinePlan.offlineOnly, true);

    // S5, S6 & S7: Multi-stanza RTL slide splitting, balanced formatting & Preview/Live safety
    const sampleOnlineHymn: UniversalHymnResult = {
      id: 'sttakla-test-9991',
      providerId: 'st_takla',
      providerName: 'St-Takla.org (Taranim Archive)',
      sourceOrigin: 'online',
      title: 'باركي يا نفسي الرب الاختبارية',
      title_ar: 'باركي يا نفسي الرب الاختبارية',
      language: 'ar',
      snippet: 'باركي يا نفسي الرب ولا تنسي كل حسناته',
      sourceUrl: 'https://st-takla.org/lyrics/ar/songs/test-9991.html',
      translationsAvailable: ['Arabic'],
      copyrightStatus: 'St-Takla.org public hymn lyrics',
      license: 'St-Takla.org Archive',
      canImportLyrics: true,
      matchScore: 0.94,
      slides: [
        {
          slide_order: 1,
          section_type: 'chorus',
          label: 'القرار',
          text_primary: 'باركي يا نفسي الرب\nولا تنسي كل حسناته\nالذي يغفر جميع ذنوبك\nالذي يشفي كل أمراضك\nالذي يفدي من الحفرة حياتك\nالذي يكللك بالرحمة والرأفة',
        },
        {
          slide_order: 2,
          section_type: 'verse',
          label: 'العدد 1',
          text_primary: 'يشبع بالخير عمرك\nفيتجدد مثل النسر شبابك',
        },
      ],
    };

    const split3 = splitUniversalSlidesBalanced(sampleOnlineHymn, 3);
    assert.equal(split3.length, 3); // 6 lines -> 2 slides + 1 verse slide = 3 clean RTL slides
    assert.equal(split3[0].direction, 'rtl');
    assert.ok(split3[0].body.split('\n').length <= 3);

    presentCustomSlide({ title: 'Live Remains Intact', body: 'Safe', sourceTrigger: 'test' });
    const prevState = previewUniversalResult(sampleOnlineHymn, 3);
    assert.equal(prevState.preview?.slides.length, 3);
    assert.equal(prevState.activeTitle, 'Live Remains Intact');

    const liveState = presentUniversalResult(sampleOnlineHymn, 'test', 4);
    assert.equal(liveState.activeTitle, 'باركي يا نفسي الرب الاختبارية');
    assert.ok(liveState.slides.length >= 2);

    // S8: Duplicate-safe local library import & cleanup
    let importedId: number | undefined;
    try {
      const imp1 = importUniversalResultToLibrary(sampleOnlineHymn);
      assert.equal(imp1.alreadyExisted, false);
      importedId = imp1.hymn.id;

      const imp2 = importUniversalResultToLibrary(sampleOnlineHymn);
      assert.equal(imp2.alreadyExisted, true);
      assert.equal(imp2.hymn.id, imp1.hymn.id);
    } finally {
      if (importedId) deleteHymn(importedId);
    }

    // S9: Copyright-restricted external PDF/PPTX item refuses automatic lyrics import
    const restrictedItem: UniversalHymnResult = {
      ...sampleOnlineHymn,
      id: 'nfgm-restricted-test',
      providerId: 'nfgm_tongues',
      providerName: 'NFGM Tongues of Songs',
      canImportLyrics: false,
    };
    const restrictedPlan = await planAgentTaskV2({
      query: 'احفظ الترنيمة دي في المكتبة',
      sessionContext: { activeOnlineHymn: restrictedItem },
    });
    assert.equal(restrictedPlan.intent, 'hymn_import_online');
    assert.equal(restrictedPlan.actions.some((a) => a.tool === 'import_online_hymn'), false);

    const execRestricted = await executeAgentActionV2({
      action: { id: 'imp_block', tool: 'import_online_hymn', category: 'edit_service_plans', payload: { resultItem: restrictedItem } },
      trigger: 'manual',
    });
    assert.equal(execRestricted.success, false);

    // S10: Clean offline handling when online search runs while network is down
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('ECONNREFUSED offline test');
    }) as typeof fetch;
    try {
      const offlineSearch = await runUniversalHymnSearch({
        query: 'xyz_offline_probe_hymn_99441',
        allowOnline: true,
      });
      assert.equal(offlineSearch.internetAvailable, false);
      assert.equal(
        offlineSearch.providers.some((p) => p.providerId !== 'local_sqlite' && p.status === 'offline'),
        true
      );
    } finally {
      globalThis.fetch = origFetch;
      getDb().prepare("DELETE FROM universal_search_cache WHERE query = 'xyz_offline_probe_hymn_99441'").run();
    }
  });
});

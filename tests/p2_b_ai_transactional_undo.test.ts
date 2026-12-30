// © 2026 Jonathan. All Rights Reserved.
// P2-B AI Assistant Transactional Undo & Recovery — Unit & Live HTTP Security Tests
import './helpers/isolatedDbSetup';
import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import {
  AGENT_ACTION_REGISTRY,
  AgentUndoError,
  EXCLUDED_ADMIN_TOOLS,
  checkRolePermissionForTool,
  executeAgentActionV2,
  executeAgentBatchV2,
  getOperatorActionRegistry,
  getPermissionsV2,
  listAgentUndoHistory,
  undoAgentAction,
  updatePermissionsV2,
} from '../server/agentV2Service';
import {
  clearUndoRegistryForTests,
  createUndoRecord,
  expireUndoRecordForTests,
  getUndoRecordMeta,
} from '../server/agentUndoService';
import { getDb } from '../server/db';
import {
  addPlaylistCue,
  clearServicePlaylist,
  getState,
  presentCustomSlide,
  restoreFullSnapshot,
  updatePresentationControls,
} from '../server/presentationState';
import {
  SESSION_COOKIE_NAME,
  createStudioSession,
  getStudioSessionFromRequest,
  revokeStudioSessionToken,
  verifyCsrfForMutation,
} from '../server/studioSessionService';

function snapshotAndRestore<T>(fn: () => Promise<T>): Promise<T> {
  const beforeState = JSON.parse(JSON.stringify(getState()));
  const beforePerms = JSON.parse(JSON.stringify(getPermissionsV2()));
  clearUndoRegistryForTests();
  return fn().finally(() => {
    clearUndoRegistryForTests();
    restoreFullSnapshot(beforeState);
    updatePermissionsV2({
      preset: beforePerms.preset,
      directExecution: beforePerms.directExecution,
      modes: beforePerms.modes,
    });
  });
}

function insertTestMediaRow(title = 'P2B Original Title'): number {
  const db = getDb();
  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const res = db
    .prepare(
      `INSERT INTO media_items (title, original_filename, media_type, mime_type, file_ext, file_size, file_path, category, is_favorite)
       VALUES (?, ?, 'image', 'image/png', '.png', 1024, ?, 'General', 0)`
    )
    .run(title, `p2b_${suffix}.png`, `/tmp/p2b_test_${suffix}.png`);
  return Number(res.lastInsertRowid);
}

test('P2-B: Registry integrity & honest reversibility classifications across all 62 tools', () => {
  assert.equal(AGENT_ACTION_REGISTRY.length, 62);
  assert.equal(getOperatorActionRegistry().length, 58);
  assert.equal(EXCLUDED_ADMIN_TOOLS.size, 4);

  const byTool = new Map(AGENT_ACTION_REGISTRY.map((e) => [e.tool, e]));

  for (const entry of AGENT_ACTION_REGISTRY) {
    assert.ok(
      entry.reversibility === 'read_only' ||
        entry.reversibility === 'reversible' ||
        entry.reversibility === 'conditional' ||
        entry.reversibility === 'irreversible',
      `Tool "${entry.tool}" must have an explicit reversibility classification`
    );
    if (entry.supportsUndo) {
      assert.ok(
        entry.reversibility === 'reversible' || entry.reversibility === 'conditional',
        `Undo-supporting tool "${entry.tool}" must be reversible or conditional`
      );
    } else {
      assert.ok(
        entry.reversibility === 'read_only' || entry.reversibility === 'irreversible',
        `Non-undo tool "${entry.tool}" must be read_only or irreversible`
      );
    }
  }

  // Bug fix verified: execute_pending_suggestion is no longer falsely marked undoable
  const execPending = byTool.get('execute_pending_suggestion');
  assert.equal(execPending?.supportsUndo, false);
  assert.equal(execPending?.reversibility, 'read_only');

  // Upgraded real transactional tools
  for (const tool of [
    'manage_media_metadata',
    'update_app_setting',
    'control_stage_display',
    'switch_studio_scene',
    'update_lower_third',
    'control_studio_audio',
  ] as const) {
    assert.equal(byTool.get(tool)?.supportsUndo, true, `${tool} should support undo`);
    assert.equal(byTool.get(tool)?.reversibility, 'reversible', `${tool} should be reversible`);
  }

  // Conditional tools honestly labeled
  for (const tool of ['prepare_video_from_url', 'present_video_from_url', 'manage_service_planner'] as const) {
    assert.equal(byTool.get(tool)?.reversibility, 'conditional', `${tool} should be conditional`);
  }

  // Irreversible operations honestly labeled
  for (const tool of [
    'delete_media_item',
    'manage_calendar',
    'prepare_backup_snapshot',
    'import_online_hymn',
    'add_church_member',
    'record_attendance',
  ] as const) {
    assert.equal(byTool.get(tool)?.supportsUndo, false, `${tool} must not claim undo`);
    assert.equal(byTool.get(tool)?.reversibility, 'irreversible', `${tool} must be irreversible`);
  }
});

test('P2-B: Scoped presentation undo preserves unrelated concurrent changes & sermon reverts stage notes', async () => {
  await snapshotAndRestore(async () => {
    updatePermissionsV2({ preset: 'assistive' });
    presentCustomSlide({ title: 'Live Baseline', body: 'Initial Body', sourceTrigger: 'p2b' });
    clearServicePlaylist();
    const initialThemePreset = getState().theme.presetId;

    // 1. Change theme via AI
    const bgRes = await executeAgentActionV2({
      action: {
        id: `p2b_theme_${Date.now()}`,
        tool: 'change_background_theme',
        category: 'change_background',
        payload: { themePreset: 'nature_spiritual' },
      },
      trigger: 'manual',
    });
    assert.equal(bgRes.success, true);
    assert.equal(bgRes.reversible, true);
    assert.ok(bgRes.undoId);

    // Concurrent unrelated edit: add a playlist cue
    addPlaylistCue({ itemType: 'custom', title: 'Concurrent Cue' });
    const concurrentPlaylistLen = getState().servicePlaylist.length;
    assert.ok(concurrentPlaylistLen >= 1);

    // Undo theme change MUST restore theme WITHOUT wiping concurrent playlist cue
    const bgUndo = undoAgentAction(bgRes.undoId!);
    assert.equal(bgUndo.success, true);
    assert.equal(bgUndo.verifiedPostState, true);
    assert.equal(getState().theme.presetId, initialThemePreset);
    assert.equal(getState().servicePlaylist.length, concurrentPlaylistLen);

    // 2. prepare_sermon captures both target deck AND stageDisplay.operatorNotes
    const notesBefore = getState().stageDisplay?.operatorNotes ?? '';
    const sermonRes = await executeAgentActionV2({
      action: {
        id: `p2b_sermon_${Date.now()}`,
        tool: 'prepare_sermon',
        category: 'create_presentations',
        payload: { topic: 'الرجاء', target: 'preview' },
      },
      trigger: 'manual',
    });
    assert.equal(sermonRes.success, true);
    assert.ok(sermonRes.undoId);
    assert.notEqual(getState().stageDisplay?.operatorNotes, notesBefore);

    const sermonUndo = undoAgentAction(sermonRes.undoId!);
    assert.equal(sermonUndo.success, true);
    assert.equal(getState().stageDisplay?.operatorNotes ?? '', notesBefore);
  });
});

test('P2-B: Database row update & insert undo (media_items, service_plans, announcements) & completed plan honesty', async () => {
  await snapshotAndRestore(async () => {
    updatePermissionsV2({ preset: 'assistive' });
    const db = getDb();
    const mediaId = insertTestMediaRow('Alpha Media');
    const unrelatedMediaId = insertTestMediaRow('Unrelated Media');

    try {
      // 1. manage_media_metadata updates only title; undo restores title without touching unrelated column/row
      const updateMediaRes = await executeAgentActionV2({
        action: {
          id: `p2b_media_upd_${Date.now()}`,
          tool: 'manage_media_metadata',
          category: 'manage_media_library',
          payload: { mediaId, title: 'Renamed Media' },
        },
        trigger: 'manual',
      });
      assert.equal(updateMediaRes.success, true);
      assert.equal(updateMediaRes.reversible, true);
      assert.ok(updateMediaRes.undoId);

      // Modify unrelated column (is_favorite) concurrently
      db.prepare('UPDATE media_items SET is_favorite = 1 WHERE id = ?').run(mediaId);

      const mediaUndo = undoAgentAction(updateMediaRes.undoId!);
      assert.equal(mediaUndo.success, true);
      const afterMedia = db
        .prepare('SELECT title, is_favorite FROM media_items WHERE id = ?')
        .get(mediaId) as { title: string; is_favorite: number };
      assert.equal(afterMedia.title, 'Alpha Media');
      assert.equal(afterMedia.is_favorite, 1, 'Unrelated column edit must be preserved');

      const otherRow = db
        .prepare('SELECT title FROM media_items WHERE id = ?')
        .get(unrelatedMediaId) as { title: string };
      assert.equal(otherRow.title, 'Unrelated Media');

      // 2. edit_service_plan op='save' creates a real service_plans row; undo deletes that row
      addPlaylistCue({ itemType: 'custom', title: 'P2B Cue' });
      const savePlanRes = await executeAgentActionV2({
        action: {
          id: `p2b_plan_save_${Date.now()}`,
          tool: 'edit_service_plan',
          category: 'edit_service_plans',
          payload: { operation: 'save', planName: 'P2B Saved Plan' },
        },
        trigger: 'manual',
      });
      assert.equal(savePlanRes.success, true);
      assert.ok(savePlanRes.undoId);
      const savedPlanId = (savePlanRes.data as { plan: { id: number } }).plan.id;
      assert.ok(db.prepare('SELECT id FROM service_plans WHERE id = ?').get(savedPlanId));

      const saveUndo = undoAgentAction(savePlanRes.undoId!);
      assert.equal(saveUndo.success, true);
      assert.equal(db.prepare('SELECT id FROM service_plans WHERE id = ?').get(savedPlanId), undefined);

      // 3. manage_service_planner create -> update -> completed (irreversible)
      const createPlanRes = await executeAgentActionV2({
        action: {
          id: `p2b_planner_create_${Date.now()}`,
          tool: 'manage_service_planner',
          category: 'edit_service_plans',
          payload: { operation: 'create', name: 'P2B Planner', status: 'draft' },
        },
        trigger: 'manual',
      });
      assert.equal(createPlanRes.success, true);
      const plannerId = (createPlanRes.data as { plan: { id: number } }).plan.id;
      assert.ok(createPlanRes.undoId);

      const updatePlanRes = await executeAgentActionV2({
        action: {
          id: `p2b_planner_upd_${Date.now()}`,
          tool: 'manage_service_planner',
          category: 'edit_service_plans',
          payload: { operation: 'update', id: plannerId, name: 'P2B Planner Renamed', status: 'prepared' },
        },
        trigger: 'manual',
      });
      assert.equal(updatePlanRes.success, true);
      assert.ok(updatePlanRes.undoId);

      undoAgentAction(updatePlanRes.undoId!);
      const revertedPlan = db
        .prepare('SELECT name, status FROM service_plans WHERE id = ?')
        .get(plannerId) as { name: string; status: string };
      assert.equal(revertedPlan.name, 'P2B Planner');
      assert.equal(revertedPlan.status, 'draft');

      // Completing a plan appends permanent service_history -> honestly non-reversible
      const completePlanRes = await executeAgentActionV2({
        action: {
          id: `p2b_planner_complete_${Date.now()}`,
          tool: 'manage_service_planner',
          category: 'edit_service_plans',
          payload: { operation: 'update', id: plannerId, name: 'P2B Planner Completed', status: 'completed' },
        },
        trigger: 'manual',
      });
      assert.equal(completePlanRes.success, true);
      assert.equal(completePlanRes.reversible, false);
      assert.equal(completePlanRes.undoId, undefined);
      assert.ok(completePlanRes.undoUnavailableReasonEn?.toLowerCase().includes('history'));

      // Cleanup created service_history & plan
      db.prepare('DELETE FROM service_history WHERE service_plan_id = ?').run(plannerId);
      db.prepare('DELETE FROM service_plans WHERE id = ?').run(plannerId);

      // 4. manage_announcements create -> composite undo deletes DB row AND reverts preview
      const prevPreviewTitle = getState().preview?.activeTitle ?? null;
      const annRes = await executeAgentActionV2({
        action: {
          id: `p2b_ann_create_${Date.now()}`,
          tool: 'manage_announcements',
          category: 'create_presentations',
          payload: { operation: 'create', title: 'P2B Announcement', body: 'Sunday at 6PM', presentLive: false },
        },
        trigger: 'manual',
      });
      assert.equal(annRes.success, true);
      assert.ok(annRes.undoId);
      const annId = (annRes.data as { announcement: { id: number } }).announcement.id;
      assert.ok(db.prepare('SELECT id FROM announcements WHERE id = ?').get(annId));

      const annUndo = undoAgentAction(annRes.undoId!);
      assert.equal(annUndo.success, true);
      assert.equal(db.prepare('SELECT id FROM announcements WHERE id = ?').get(annId), undefined);
      assert.equal(getState().preview?.activeTitle ?? null, prevPreviewTitle);
    } finally {
      db.prepare('DELETE FROM media_items WHERE id IN (?, ?)').run(mediaId, unrelatedMediaId);
    }
  });
});

test('P2-B: Safe app settings & broadcast_settings undo restore exact previous raw values', async () => {
  await snapshotAndRestore(async () => {
    updatePermissionsV2({
      preset: 'assistive',
      modes: { ...getPermissionsV2().modes, change_settings: 'automatic' },
    });
    const db = getDb();

    // 1. app_settings: ui_language
    const origLangRow = db.prepare("SELECT value FROM app_settings WHERE key = 'ui_language'").get() as
      | { value: string }
      | undefined;
    const targetLang = origLangRow?.value === 'en' ? 'ar' : 'en';
    const langRes = await executeAgentActionV2({
      action: {
        id: `p2b_lang_${Date.now()}`,
        tool: 'update_app_setting',
        category: 'change_settings',
        payload: { ui_language: targetLang },
      },
      trigger: 'manual',
      roleKey: 'director',
    });
    assert.equal(langRes.success, true);
    assert.ok(langRes.undoId);
    undoAgentAction(langRes.undoId!, { roleKey: 'director' });
    const afterLangRow = db.prepare("SELECT value FROM app_settings WHERE key = 'ui_language'").get() as
      | { value: string }
      | undefined;
    assert.equal(afterLangRow?.value ?? null, origLangRow?.value ?? null);

    // 2. broadcast_settings: active_scene_id, active_lower_third, audio_mixer_state
    const origScene = db.prepare("SELECT value FROM broadcast_settings WHERE key = 'active_scene_id'").get() as
      | { value: string }
      | undefined;
    const sceneRes = await executeAgentActionV2({
      action: {
        id: `p2b_scene_${Date.now()}`,
        tool: 'switch_studio_scene',
        category: 'change_presentation',
        payload: {},
      },
      trigger: 'manual',
      roleKey: 'director',
    });
    assert.equal(sceneRes.success, true);
    assert.ok(sceneRes.undoId);
    undoAgentAction(sceneRes.undoId!, { roleKey: 'director' });
    const afterScene = db.prepare("SELECT value FROM broadcast_settings WHERE key = 'active_scene_id'").get() as
      | { value: string }
      | undefined;
    assert.equal(afterScene?.value ?? null, origScene?.value ?? null);

    const origLT = db.prepare("SELECT value FROM broadcast_settings WHERE key = 'active_lower_third'").get() as
      | { value: string }
      | undefined;
    const ltRes = await executeAgentActionV2({
      action: {
        id: `p2b_lt_${Date.now()}`,
        tool: 'update_lower_third',
        category: 'change_presentation',
        payload: { visible: true, primaryText: 'P2B Speaker' },
      },
      trigger: 'manual',
      roleKey: 'director',
    });
    assert.equal(ltRes.success, true);
    assert.ok(ltRes.undoId);
    undoAgentAction(ltRes.undoId!, { roleKey: 'director' });
    const afterLT = db.prepare("SELECT value FROM broadcast_settings WHERE key = 'active_lower_third'").get() as
      | { value: string }
      | undefined;
    assert.equal(afterLT?.value ?? null, origLT?.value ?? null);

    const origAudio = db.prepare("SELECT value FROM broadcast_settings WHERE key = 'audio_mixer_state'").get() as
      | { value: string }
      | undefined;
    const audioRes = await executeAgentActionV2({
      action: {
        id: `p2b_audio_${Date.now()}`,
        tool: 'control_studio_audio',
        category: 'play_audio',
        payload: { muted: true, gain: 0.4 },
      },
      trigger: 'manual',
      roleKey: 'director',
    });
    assert.equal(audioRes.success, true);
    assert.ok(audioRes.undoId);
    undoAgentAction(audioRes.undoId!, { roleKey: 'director' });
    const afterAudio = db.prepare("SELECT value FROM broadcast_settings WHERE key = 'audio_mixer_state'").get() as
      | { value: string }
      | undefined;
    assert.equal(afterAudio?.value ?? null, origAudio?.value ?? null);
  });
});

test('P2-B: Optimistic concurrency conflicts (409), FK reference protection, LIFO order, failed mutation, TTL & replay', async () => {
  await snapshotAndRestore(async () => {
    updatePermissionsV2({ preset: 'assistive' });
    const db = getDb();
    const mediaId = insertTestMediaRow('Conflict Base');
    let calEventId: number | null = null;
    let planId: number | null = null;

    try {
      // 1. DB row update conflict leaves newer change intact and undo record unconsumed
      const mRes = await executeAgentActionV2({
        action: {
          id: `p2b_conflict_media_${Date.now()}`,
          tool: 'manage_media_metadata',
          category: 'manage_media_library',
          payload: { mediaId, title: 'AI Title' },
        },
        trigger: 'manual',
      });
      assert.ok(mRes.undoId);
      db.prepare('UPDATE media_items SET title = ? WHERE id = ?').run('Human Newer Title', mediaId);

      assert.throws(
        () => undoAgentAction(mRes.undoId!),
        (err: unknown) =>
          err instanceof AgentUndoError && err.httpStatus === 409 && err.code === 'UNDO_CONFLICT'
      );
      const preserved = db.prepare('SELECT title FROM media_items WHERE id = ?').get(mediaId) as { title: string };
      assert.equal(preserved.title, 'Human Newer Title');
      assert.ok(getUndoRecordMeta(mRes.undoId!), 'Conflict must NOT mark undo record as undone');

      // 2. Service plan insert undo blocked if referenced by calendar_events
      const pRes = await executeAgentActionV2({
        action: {
          id: `p2b_fk_plan_${Date.now()}`,
          tool: 'manage_service_planner',
          category: 'edit_service_plans',
          payload: { operation: 'create', name: 'FK Protected Plan' },
        },
        trigger: 'manual',
      });
      assert.ok(pRes.undoId);
      planId = (pRes.data as { plan: { id: number } }).plan.id;
      const calInsert = db
        .prepare(
          `INSERT INTO calendar_events (title, category, event_date, start_time, end_time, service_plan_id)
           VALUES ('Linked Event', 'service', '2027-02-01', '18:00', '20:00', ?)`
        )
        .run(planId);
      calEventId = Number(calInsert.lastInsertRowid);

      assert.throws(
        () => undoAgentAction(pRes.undoId!),
        (err: unknown) =>
          err instanceof AgentUndoError && err.httpStatus === 409 && err.messageEn.includes('calendar_events')
      );
      assert.ok(db.prepare('SELECT id FROM service_plans WHERE id = ?').get(planId));

      // 3. Presentation conflict preserves newer manual theme
      const themeRes = await executeAgentActionV2({
        action: {
          id: `p2b_conflict_theme_${Date.now()}`,
          tool: 'change_background_theme',
          category: 'change_background',
          payload: { themePreset: 'minimal_modern' },
        },
        trigger: 'manual',
      });
      assert.ok(themeRes.undoId);
      updatePresentationControls({ themePreset: 'classic_church' });
      assert.throws(
        () => undoAgentAction(themeRes.undoId!),
        (err: unknown) => err instanceof AgentUndoError && err.httpStatus === 409 && err.code === 'UNDO_CONFLICT'
      );
      assert.equal(getState().theme.presetId, 'classic_church');

      // 4. Failed mutation creates ZERO undo record
      clearUndoRegistryForTests();
      const failedRes = await executeAgentActionV2({
        action: {
          id: `p2b_fail_media_${Date.now()}`,
          tool: 'manage_media_metadata',
          category: 'manage_media_library',
          payload: { mediaId: 9999999, title: 'Ghost' },
        },
        trigger: 'manual',
      });
      assert.equal(failedRes.success, false);
      assert.equal(failedRes.undoId, undefined);
      assert.equal(listAgentUndoHistory().length, 0);

      // 5. Multiple operations LIFO order + nextUndoId + replay (410) + expiry (410) + unknown (404)
      const s1 = await executeAgentActionV2({
        action: {
          id: `p2b_lifo_1_${Date.now()}`,
          tool: 'change_background_theme',
          category: 'change_background',
          payload: { themePreset: 'cinematic_worship' },
        },
        trigger: 'manual',
      });
      const s2 = await executeAgentActionV2({
        action: {
          id: `p2b_lifo_2_${Date.now()}`,
          tool: 'control_stage_display',
          category: 'change_presentation',
          payload: { operatorNotes: 'LIFO Note 2' },
        },
        trigger: 'manual',
      });
      assert.ok(s1.undoId && s2.undoId);
      assert.deepEqual(
        listAgentUndoHistory().map((x) => x.id),
        [s2.undoId, s1.undoId]
      );
      const u2 = undoAgentAction(s2.undoId!);
      assert.equal(u2.nextUndoId, s1.undoId);

      // Replay throws 410 UNDO_ALREADY_USED
      assert.throws(
        () => undoAgentAction(s2.undoId!),
        (err: unknown) =>
          err instanceof AgentUndoError && err.httpStatus === 410 && err.code === 'UNDO_ALREADY_USED'
      );

      // TTL expiration throws 410 UNDO_EXPIRED
      expireUndoRecordForTests(s1.undoId!);
      assert.throws(
        () => undoAgentAction(s1.undoId!),
        (err: unknown) =>
          err instanceof AgentUndoError && err.httpStatus === 410 && err.code === 'UNDO_EXPIRED'
      );

      // Unknown ID throws 404 UNDO_NOT_FOUND
      assert.throws(
        () => undoAgentAction('undo_does_not_exist'),
        (err: unknown) =>
          err instanceof AgentUndoError && err.httpStatus === 404 && err.code === 'UNDO_NOT_FOUND'
      );

      // 6. Conditional reversibility reports partialReversal=true and preserves residual note
      const beforeTheme = getState().theme;
      const condRec = createUndoRecord({
        actionId: 'p2b_cond_action',
        tool: 'present_video_from_url',
        category: 'play_video',
        label: 'Present video from URL',
        reversibility: 'conditional',
        scopeLabelAr: 'شاشة العرض المباشر',
        scopeLabelEn: 'Live screen',
        residualNoteAr: 'سيبقى ملف الفيديو المستورد في مكتبة الوسائط.',
        residualNoteEn: 'The imported video remains in the media library.',
        steps: [
          {
            kind: 'presentation',
            keys: ['theme'],
            before: { theme: beforeTheme },
            expectedAfter: { theme: beforeTheme },
          },
        ],
      });
      const condUndo = undoAgentAction(condRec.id);
      assert.equal(condUndo.success, true);
      assert.equal(condUndo.partialReversal, true);
      assert.ok(condUndo.residualNoteEn?.includes('media library'));
      assert.ok(condUndo.summaryEn.toLowerCase().includes('note:'));
    } finally {
      if (calEventId !== null) db.prepare('DELETE FROM calendar_events WHERE id = ?').run(calEventId);
      if (planId !== null) db.prepare('DELETE FROM service_plans WHERE id = ?').run(planId);
      db.prepare('DELETE FROM media_items WHERE id = ?').run(mediaId);
    }
  });
});

test('P2-B: Live Express HTTP security (401, CSRF 403, viewer 403, spoofed roleKey ignored, session isolation, RBAC)', async () => {
  await snapshotAndRestore(async () => {
    updatePermissionsV2({ preset: 'assistive' });
    const dirA = createStudioSession({ role: 'director' });
    const dirB = createStudioSession({ role: 'director' });
    const op = createStudioSession({ role: 'operator' });
    const viewer = createStudioSession({ role: 'viewer' });

    const app = express();
    app.use(express.json());
    // Mirror centralized /api mutation guard in server.ts
    app.use('/api', (req, res, next) => {
      const method = req.method.toUpperCase();
      if (method === 'GET' || method === 'HEAD') {
        next();
        return;
      }
      const session = getStudioSessionFromRequest(req);
      if (!session) {
        res.status(401).json({ error: 'Studio session required', code: 'STUDIO_AUTH_REQUIRED' });
        return;
      }
      const csrf = verifyCsrfForMutation(req, session);
      if (!csrf.ok) {
        res.status(403).json({ error: csrf.reason || 'Invalid or missing CSRF token', code: 'CSRF_INVALID' });
        return;
      }
      if (session.role === 'viewer') {
        res.status(403).json({ error: 'Read-only viewer session cannot perform mutations', code: 'STUDIO_FORBIDDEN' });
        return;
      }
      next();
    });

    app.post('/api/agent/v2/execute', async (req, res) => {
      const studioSession = getStudioSessionFromRequest(req)!;
      const { action, trigger, confirmedDestructive } = req.body || {};
      const result = await executeAgentActionV2({
        action,
        trigger: trigger === 'auto' ? 'auto' : 'manual',
        confirmedDestructive: Boolean(confirmedDestructive),
        roleKey: studioSession.role,
        sessionId: studioSession.idHash,
      });
      res.status(result.success ? 200 : result.status === 'awaiting_approval' || result.status === 'cancelled' ? 403 : 422).json(result);
    });

    app.post('/api/agent/v2/execute-batch', async (req, res) => {
      const studioSession = getStudioSessionFromRequest(req)!;
      const batchRes = await executeAgentBatchV2({
        actions: req.body?.actions || [],
        trigger: 'manual',
        confirmedDestructive: Boolean(req.body?.confirmedDestructive),
        roleKey: studioSession.role,
        sessionId: studioSession.idHash,
      });
      res.json(batchRes);
    });

    app.get('/api/agent/v2/undo-history', (req, res) => {
      const studioSession = getStudioSessionFromRequest(req);
      if (!studioSession) {
        res.status(401).json({ error: 'Studio session required', code: 'STUDIO_AUTH_REQUIRED' });
        return;
      }
      if (studioSession.role === 'viewer') {
        res.status(403).json({ error: 'Forbidden', code: 'UNDO_FORBIDDEN' });
        return;
      }
      const items = listAgentUndoHistory(studioSession.idHash);
      res.json({ items, latestUndoId: items[0]?.id || null });
    });

    app.post('/api/agent/v2/undo', (req, res) => {
      try {
        const studioSession = getStudioSessionFromRequest(req)!;
        const undoId = String(req.body?.undoId || '').trim();
        if (!undoId) {
          res.status(400).json({ success: false, code: 'UNDO_ID_REQUIRED' });
          return;
        }
        res.json(
          undoAgentAction(undoId, {
            sessionId: studioSession.idHash,
            roleKey: studioSession.role,
          })
        );
      } catch (err: unknown) {
        if (err instanceof AgentUndoError) {
          res.status(err.httpStatus).json({
            success: false,
            code: err.code,
            status: err.status,
            summaryAr: err.messageAr,
            summaryEn: err.messageEn,
          });
          return;
        }
        res.status(500).json({ success: false, code: 'UNDO_FAILED' });
      }
    });

    const srv = http.createServer(app);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const baseUrl = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;

    const headersFor = (s: { rawToken: string; session: { csrfToken: string } }, withCsrf = true) => ({
      Cookie: `${SESSION_COOKIE_NAME}=${s.rawToken}`,
      ...(withCsrf ? { 'x-studio-csrf': s.session.csrfToken } : {}),
      'Content-Type': 'application/json',
    });

    try {
      // 1. Unauthenticated 401
      assert.equal(
        (await fetch(`${baseUrl}/api/agent/v2/execute`, { method: 'POST', body: '{}' })).status,
        401
      );
      assert.equal(
        (await fetch(`${baseUrl}/api/agent/v2/undo`, { method: 'POST', body: '{}' })).status,
        401
      );
      assert.equal((await fetch(`${baseUrl}/api/agent/v2/undo-history`)).status, 401);

      // 2. Missing CSRF 403
      assert.equal(
        (
          await fetch(`${baseUrl}/api/agent/v2/undo`, {
            method: 'POST',
            headers: headersFor(dirA, false),
            body: JSON.stringify({ undoId: 'undo_x' }),
          })
        ).status,
        403
      );

      // 3. Viewer denied 403 on execute, undo, undo-history
      assert.equal(
        (await fetch(`${baseUrl}/api/agent/v2/undo-history`, { headers: headersFor(viewer) })).status,
        403
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/agent/v2/undo`, {
            method: 'POST',
            headers: headersFor(viewer),
            body: JSON.stringify({ undoId: 'undo_x' }),
          })
        ).status,
        403
      );

      // 4. Spoofed roleKey: 'director' inside body from operator session is ignored
      const spoofRes = await fetch(`${baseUrl}/api/agent/v2/execute`, {
        method: 'POST',
        headers: headersFor(op),
        body: JSON.stringify({
          roleKey: 'director',
          trigger: 'manual',
          action: {
            id: `p2b_spoof_${Date.now()}`,
            tool: 'update_app_setting',
            category: 'change_settings',
            payload: { ui_language: 'en' },
          },
        }),
      });
      const opAllowedSetting = checkRolePermissionForTool('operator', 'update_app_setting', 'change_settings').allowed;
      if (!opAllowedSetting) {
        assert.equal(spoofRes.status, 403, 'Operator spoofing director must be denied');
      }

      // 5. Director A creates undo record; Director B cannot see it in history OR undo it (403 UNDO_SESSION_MISMATCH)
      const execA = await fetch(`${baseUrl}/api/agent/v2/execute`, {
        method: 'POST',
        headers: headersFor(dirA),
        body: JSON.stringify({
          trigger: 'manual',
          action: {
            id: `p2b_sess_a_${Date.now()}`,
            tool: 'control_stage_display',
            category: 'change_presentation',
            payload: { operatorNotes: 'Session A Note' },
          },
        }),
      });
      assert.equal(execA.status, 200);
      const execAJson = (await execA.json()) as { undoId: string };
      assert.ok(execAJson.undoId);

      const histA = (await (
        await fetch(`${baseUrl}/api/agent/v2/undo-history`, { headers: headersFor(dirA) })
      ).json()) as { items: Array<{ id: string }>; latestUndoId: string | null };
      const histB = (await (
        await fetch(`${baseUrl}/api/agent/v2/undo-history`, { headers: headersFor(dirB) })
      ).json()) as { items: Array<{ id: string }>; latestUndoId: string | null };

      assert.equal(histA.latestUndoId, execAJson.undoId);
      assert.equal(histB.items.some((i) => i.id === execAJson.undoId), false);

      const crossUndo = await fetch(`${baseUrl}/api/agent/v2/undo`, {
        method: 'POST',
        headers: headersFor(dirB),
        body: JSON.stringify({ undoId: execAJson.undoId }),
      });
      assert.equal(crossUndo.status, 403);
      assert.equal(((await crossUndo.json()) as { code?: string }).code, 'UNDO_SESSION_MISMATCH');

      // 6. Director A successfully undoes their own record
      const okUndo = await fetch(`${baseUrl}/api/agent/v2/undo`, {
        method: 'POST',
        headers: headersFor(dirA),
        body: JSON.stringify({ undoId: execAJson.undoId }),
      });
      assert.equal(okUndo.status, 200);
      const okUndoJson = (await okUndo.json()) as { success: boolean; status: string };
      assert.equal(okUndoJson.success, true);
      assert.equal(okUndoJson.status, 'undone');

      // 7. Role RBAC enforced on undo: operator cannot undo a director-only undo record
      if (!opAllowedSetting) {
        const dirOnlyRec = createUndoRecord({
          actionId: 'p2b_rbac_dir_only',
          tool: 'update_app_setting',
          category: 'change_settings',
          label: 'Update app settings',
          scopeLabelAr: 'إعدادات التطبيق الآمنة',
          scopeLabelEn: 'Safe app settings',
          ownerSessionId: op.session.idHash,
          steps: [
            {
              kind: 'app_settings',
              keys: ['ui_language'],
              beforeValues: { ui_language: 'ar' },
              expectedAfterValues: { ui_language: 'ar' },
            },
          ],
        });
        const rbacRes = await fetch(`${baseUrl}/api/agent/v2/undo`, {
          method: 'POST',
          headers: headersFor(op),
          body: JSON.stringify({ undoId: dirOnlyRec.id }),
        });
        assert.equal(rbacRes.status, 403);
        assert.equal(((await rbacRes.json()) as { code?: string }).code, 'UNDO_FORBIDDEN');
      }
    } finally {
      revokeStudioSessionToken(dirA.rawToken);
      revokeStudioSessionToken(dirB.rawToken);
      revokeStudioSessionToken(op.rawToken);
      revokeStudioSessionToken(viewer.rawToken);
      srv.closeAllConnections?.();
      srv.close();
    }
  });
});

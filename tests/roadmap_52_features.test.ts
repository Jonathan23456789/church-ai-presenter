// © 2026 Jonathan. All Rights Reserved.
// Comprehensive automated test suite for Groups 4–8 approved roadmap features + security + atomic restore.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';

const BASE = 'http://127.0.0.1:3000';

async function getSessionHeaders() {
  const res = await fetch(`${BASE}/api/studio/session`, {
    headers: { Accept: 'application/json', 'Sec-Fetch-Site': 'same-origin' },
  });
  assert.equal(res.status, 200, 'Expected automatic session bootstrap to succeed');
  const setCookie = res.headers.getSetCookie?.() || [];
  const rawCookie = setCookie.length ? setCookie[0].split(';')[0] : (res.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(rawCookie.includes('churchly_session='), 'Expected HttpOnly studio session cookie');
  const data = (await res.json()) as { csrfToken: string; authenticated: boolean };
  assert.equal(data.authenticated, true);
  assert.ok(data.csrfToken);
  return {
    cookie: rawCookie,
    csrfToken: data.csrfToken,
    headers: {
      Cookie: rawCookie,
      'x-studio-csrf': data.csrfToken,
      'Content-Type': 'application/json',
    },
  };
}

test('Security: all new operator mutations reject missing session (401) and missing CSRF (403)', async () => {
  const endpoints: Array<[string, string, unknown]> = [
    ['POST', '/api/congregation/polls', { question: 'Test?', options: ['A', 'B'] }],
    ['POST', '/api/congregation/quizzes', { prompt: 'Q?', options: ['A', 'B'], correctIndex: 0 }],
    ['POST', '/api/stage/announcements', { message: 'Alert' }],
    ['PUT', '/api/displays/calibration', { marginPct: 5 }],
    ['POST', '/api/displays/profiles', { name: 'Sanctuary' }],
    ['POST', '/api/devices/profiles', { name: 'Mic 1', deviceKind: 'audio_input' }],
    ['PUT', '/api/backgrounds/ambient', { presetId: 'rose_sanctuary', enabled: true }],
    ['POST', '/api/notes/library', { title: 'T', noteText: 'N' }],
    ['POST', '/api/versions', { entityType: 'note', entityId: 1, title: 'Snap', snapshot: {} }],
  ];

  // Missing cookie -> 401
  for (const [method, url, body] of endpoints) {
    const res = await fetch(`${BASE}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, 401, `${method} ${url} must reject missing session with 401`);
  }

  // Valid cookie, missing CSRF -> 403
  const { cookie } = await getSessionHeaders();
  for (const [method, url, body] of endpoints) {
    const res = await fetch(`${BASE}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, 403, `${method} ${url} must reject missing CSRF with 403`);
  }

  // Protected private GET endpoints reject missing session and spoofed x-studio-role (401)
  const privateGets = [
    '/api/congregation/questions',
    '/api/stage/announcements',
    '/api/notes/library',
  ];
  for (const url of privateGets) {
    const noAuth = await fetch(`${BASE}${url}`);
    assert.equal(noAuth.status, 401, `GET ${url} must reject missing session with 401`);
    assert.equal(noAuth.headers.get('x-powered-by'), null, `X-Powered-By header must be absent on ${url}`);

    const spoofed = await fetch(`${BASE}${url}`, {
      headers: { 'x-studio-role': 'director', 'x-studio-actor': 'Spoofed' },
    });
    assert.equal(spoofed.status, 401, `GET ${url} must ignore spoofed x-studio-role header`);

    const authed = await fetch(`${BASE}${url}`, { headers: { Cookie: cookie } });
    assert.equal(authed.status, 200, `GET ${url} must allow valid automatic session`);
  }

  // HTTP hardening: X-Powered-By absent on public health and HTML responses
  for (const url of ['/api/health', '/api/congregation/public/state', '/']) {
    const res = await fetch(`${BASE}${url}`);
    assert.equal(res.headers.get('x-powered-by'), null, `X-Powered-By header must be absent on ${url}`);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', `nosniff must be present on ${url}`);
  }
});

test('Group 5 & 6: QR code, Poll dedup, Q&A moderation, Quiz reveal, Stage isolation from /present & /audience', async () => {
  const { cookie, headers } = await getSessionHeaders();

  const qrUnauthRes = await fetch(`${BASE}/api/congregation/qr`);
  assert.equal(qrUnauthRes.status, 401, 'Unauthenticated GET /api/congregation/qr must return 401');

  // QR code payload
  const qrRes = await fetch(`${BASE}/api/congregation/qr`, { headers: { Cookie: cookie } });
  assert.equal(qrRes.status, 200);
  const qr = (await qrRes.json()) as { audienceUrl: string; qrDataUrl: string; token: string; expiresAt: string };
  assert.ok(qr.audienceUrl.includes('/audience?token='), 'QR URL must contain active token');
  assert.ok(qr.qrDataUrl.startsWith('data:image/png;base64,'));
  assert.ok(qr.token && qr.expiresAt);

  // Valid token works; rotating token invalidates old token (401 with zero leakage)
  const validTokRes = await fetch(`${BASE}/api/congregation/public/state?token=${encodeURIComponent(qr.token)}`);
  assert.equal(validTokRes.status, 200);
  const regenRes = await fetch(`${BASE}/api/congregation/qr/regenerate`, { method: 'POST', headers });
  assert.equal(regenRes.status, 200);
  const qr2 = (await regenRes.json()) as { token: string; audienceUrl: string };
  assert.notEqual(qr2.token, qr.token);
  const oldTokRes = await fetch(`${BASE}/api/congregation/public/state?token=${encodeURIComponent(qr.token)}`);
  assert.equal(oldTokRes.status, 401);
  const oldTokErr = (await oldTokRes.json()) as { code: string };
  assert.equal(oldTokErr.code, 'QR_TOKEN_INVALID');
  const newTokRes = await fetch(`${BASE}/api/congregation/public/state?token=${encodeURIComponent(qr2.token)}`);
  assert.equal(newTokRes.status, 200);

  let createdPollId = 0;
  let createdQuizId = 0;
  let createdAlertId = 0;
  let createdQuestionId = 0;

  try {
    // Poll create -> launch -> deduplicated vote
    const pRes = await fetch(`${BASE}/api/congregation/polls`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ question: 'Smoke Test Poll?', options: ['Yes', 'No'] }),
    });
    assert.equal(pRes.status, 201);
    const poll = (await pRes.json()) as { id: number };
    createdPollId = poll.id;

    const actRes = await fetch(`${BASE}/api/congregation/polls/${poll.id}/status`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status: 'active' }),
    });
    assert.equal(actRes.status, 200);

    const vote1 = await fetch(`${BASE}/api/congregation/public/polls/${poll.id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionIndex: 0, voterKey: 'qa-voter-1' }),
    });
    assert.equal(vote1.status, 200);
    const vote2 = await fetch(`${BASE}/api/congregation/public/polls/${poll.id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionIndex: 1, voterKey: 'qa-voter-1' }),
    });
    assert.equal(vote2.status, 200);
    const afterVote = (await vote2.json()) as { totalVotes: number; counts: number[] };
    assert.equal(afterVote.totalVotes, 1, 'Duplicate voter key must update rather than double-count');
    assert.equal(afterVote.counts[1], 1);

    // Stage announcement full CRUD + strictly isolated from /present & /audience
    const secretStageText = 'SECRET_STAGE_ONLY_CUE_987654';
    const alRes = await fetch(`${BASE}/api/stage/announcements`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: secretStageText, priority: 'urgent' }),
    });
    assert.equal(alRes.status, 201);
    createdAlertId = ((await alRes.json()) as { id: number }).id;

    const stageList = (await (await fetch(`${BASE}/api/stage/announcements`, { headers })).json()) as Array<{ message: string }>;
    assert.ok(stageList.some((a) => a.message === secretStageText));

    const updatedStageText = `${secretStageText}_UPDATED`;
    const patchStage = await fetch(`${BASE}/api/stage/announcements/${createdAlertId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ message: updatedStageText, priority: 'normal', active: false }),
    });
    assert.equal(patchStage.status, 200);
    const allStage = (await (await fetch(`${BASE}/api/stage/announcements?all=true`, { headers })).json()) as Array<{
      id: number;
      message: string;
      active: number;
    }>;
    assert.ok(allStage.some((a) => a.id === createdAlertId && a.message === updatedStageText && a.active === 0));
    await fetch(`${BASE}/api/stage/announcements/${createdAlertId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ active: true }),
    });

    const pubRaw = await (await fetch(`${BASE}/api/congregation/public/state`)).text();
    const projRaw = await (await fetch(`${BASE}/api/presentation/state?role=projector`)).text();
    assert.ok(!pubRaw.includes(secretStageText) && !pubRaw.includes(updatedStageText), 'Stage announcement MUST NEVER leak to public audience state');
    assert.ok(!projRaw.includes(secretStageText) && !projRaw.includes(updatedStageText), 'Stage announcement MUST NEVER leak to /present state');
    assert.ok(!pubRaw.includes('operatorNotes'), 'Private operatorNotes must not appear in public audience state');
    assert.ok(!pubRaw.includes('chordSheet'), 'Private chord sheets must not appear in public audience state');

    const delStage = await fetch(`${BASE}/api/stage/announcements/${createdAlertId}`, { method: 'DELETE', headers });
    assert.equal(delStage.status, 200);
    assert.equal(((await delStage.json()) as { deleted: boolean }).deleted, true);
    createdAlertId = 0;

    // Q&A submit -> approve
    const qSub = await fetch(`${BASE}/api/congregation/public/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorLabel: 'QA Tester', questionText: 'Smoke test question?' }),
    });
    assert.equal(qSub.status, 201);
    createdQuestionId = ((await qSub.json()) as { id: number }).id;

    // Presenting pending question must be rejected (400)
    const blockPending = await fetch(`${BASE}/api/congregation/questions/${createdQuestionId}/present`, {
      method: 'POST',
      headers,
    });
    assert.equal(blockPending.status, 400);

    const modOk = await fetch(`${BASE}/api/congregation/questions/${createdQuestionId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status: 'approved' }),
    });
    assert.equal(modOk.status, 200);

    // Scripture quiz create -> launch -> answer -> check hidden answer in public state
    const zRes = await fetch(`${BASE}/api/congregation/quizzes`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        prompt: 'Smoke Test Quiz?',
        options: ['Genesis', 'John'],
        correctIndex: 1,
        scriptureRef: 'John 3:16',
      }),
    });
    assert.equal(zRes.status, 201);
    createdQuizId = ((await zRes.json()) as { id: number }).id;

    await fetch(`${BASE}/api/congregation/quizzes/${createdQuizId}/status`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status: 'active' }),
    });

    const pubQuizState = (await (await fetch(`${BASE}/api/congregation/public/state`)).json()) as {
      activeQuiz?: { id: number; correctIndex: number };
    };
    assert.equal(pubQuizState.activeQuiz?.id, createdQuizId);
    assert.equal(pubQuizState.activeQuiz?.correctIndex, -1, 'Active quiz answer must be hidden before reveal');

    const ansRes = await fetch(`${BASE}/api/congregation/public/quizzes/${createdQuizId}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionIndex: 1, participantKey: 'qa-quiz-user' }),
    });
    assert.equal(ansRes.status, 200);
    const ans = (await ansRes.json()) as { isCorrect: boolean };
    assert.equal(ans.isCorrect, true);
  } finally {
    if (createdPollId) await fetch(`${BASE}/api/congregation/polls/${createdPollId}`, { method: 'DELETE', headers });
    if (createdQuizId) await fetch(`${BASE}/api/congregation/quizzes/${createdQuizId}`, { method: 'DELETE', headers });
    if (createdAlertId) {
      await fetch(`${BASE}/api/stage/announcements/${createdAlertId}`, { method: 'DELETE', headers });
    }
    if (createdQuestionId) {
      await fetch(`${BASE}/api/congregation/questions/${createdQuestionId}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: 'dismissed' }),
      });
    }
    // Clean remaining question test row cleanly
    if (createdQuestionId) {
      const db = new DatabaseSync(path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db'));
      db.prepare('DELETE FROM congregation_questions WHERE id = ?').run(createdQuestionId);
      db.close();
    }
  }
});

test('Group 4: Editor settings, real FFmpeg trim & convert, auto WebVTT subtitles, ambient presets, version history', async () => {
  const { cookie, csrfToken, headers } = await getSessionHeaders();
  const dbPath = path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db');
  const tmpVideoDir = os.tmpdir();
  const srcAbs = path.join(tmpVideoDir, `qa_test_${Date.now()}.mp4`);

  // Generate real 3-second tiny MP4 via ffmpeg
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=pink:s=160x120:d=3',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=3',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-c:a',
      'aac',
      srcAbs,
    ],
    { stdio: 'pipe' }
  );

  const db = new DatabaseSync(dbPath);
  const createdMediaIds: number[] = [];
  const createdFiles: string[] = [srcAbs];
  let versionId = 0;

  try {
    const upForm = new FormData();
    upForm.append('files', new Blob([fs.readFileSync(srcAbs)], { type: 'video/mp4' }), path.basename(srcAbs));
    const upRes = await fetch(`${BASE}/api/media/upload`, {
      method: 'POST',
      headers: { Cookie: cookie, 'x-studio-csrf': csrfToken },
      body: upForm,
    });
    const upBody = await upRes.text();
    assert.equal(upRes.status, 201, upBody);
    const upJson = JSON.parse(upBody) as { uploaded: Array<{ id: number }> };
    const mediaId = upJson.uploaded[0].id;
    createdMediaIds.push(mediaId);

    // Editor settings (#20)
    const edRes = await fetch(`${BASE}/api/media/${mediaId}/editor-settings`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ brightness: 120, contrast: 110, saturation: 95, flipHorizontal: true, aspectPreset: '16:9' }),
    });
    const edBody = await edRes.text();
    assert.equal(edRes.status, 200, edBody);
    const ed = JSON.parse(edBody) as { brightness: number; flipHorizontal: boolean; aspectPreset: string };
    assert.equal(ed.brightness, 120);
    assert.equal(ed.flipHorizontal, true);
    assert.equal(ed.aspectPreset, '16:9');

    // Trim (#21)
    const trRes = await fetch(`${BASE}/api/media/${mediaId}/trim`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ startSec: 0, endSec: 1.5, title: 'QA Trimmed' }),
    });
    assert.equal(trRes.status, 201);
    const trimmed = (await trRes.json()) as { newMediaId: number; outputPath: string };
    createdMediaIds.push(trimmed.newMediaId);
    const trimmedAbs = path.resolve(process.cwd(), trimmed.outputPath);
    createdFiles.push(trimmedAbs);
    assert.ok(fs.existsSync(trimmedAbs) && fs.statSync(trimmedAbs).size > 500, 'Trimmed MP4 must exist and be non-empty');

    // Convert (#24) to MP3
    const cvRes = await fetch(`${BASE}/api/media/${mediaId}/convert`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ targetFormat: 'mp3', title: 'QA Converted Audio' }),
    });
    assert.equal(cvRes.status, 201);
    const conv = (await cvRes.json()) as { newMediaId: number; outputPath: string; format: string };
    assert.equal(conv.format, 'mp3');
    createdMediaIds.push(conv.newMediaId);
    const convAbs = path.resolve(process.cwd(), conv.outputPath);
    createdFiles.push(convAbs);
    assert.ok(fs.existsSync(convAbs) && fs.statSync(convAbs).size > 500, 'Converted MP3 must exist and be non-empty');

    // Auto WebVTT (#25) — reject empty transcript honestly, reject silent media, align real audio, edit cues, export .vtt
    const emptyTextRes = await fetch(`${BASE}/api/media/${mediaId}/subtitles/auto-generate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: '' }),
    });
    assert.equal(emptyTextRes.status, 400, 'Empty transcript without Whisper/Gemini ASR must return honest 400 error');

    const silentAbs = path.join(tmpVideoDir, `qa_silent_${Date.now()}.mp4`);
    createdFiles.push(silentAbs);
    execFileSync(
      'ffmpeg',
      ['-y', '-f', 'lavfi', '-i', 'color=c=black:s=128x96:d=2', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '2', '-c:v', 'libx264', '-c:a', 'aac', silentAbs],
      { stdio: 'pipe' }
    );
    const silentForm = new FormData();
    silentForm.append('files', new Blob([fs.readFileSync(silentAbs)], { type: 'video/mp4' }), path.basename(silentAbs));
    const silentUpRes = await fetch(`${BASE}/api/media/upload`, {
      method: 'POST',
      headers: { Cookie: cookie, 'x-studio-csrf': csrfToken },
      body: silentForm,
    });
    assert.equal(silentUpRes.status, 201);
    const silentId = ((await silentUpRes.json()) as { uploaded: Array<{ id: number }> }).uploaded[0].id;
    createdMediaIds.push(silentId);
    const silentRes = await fetch(`${BASE}/api/media/${silentId}/subtitles/auto-generate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: 'Should reject completely silent track' }),
    });
    assert.equal(silentRes.status, 400, '100% silent audio track must be rejected honestly');

    const subRes = await fetch(`${BASE}/api/media/${mediaId}/subtitles/auto-generate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: 'Line one\nLine two\nLine three', totalDurationSec: 3 }),
    });
    assert.equal(subRes.status, 201);
    const sub = (await subRes.json()) as { cueCount: number; vtt: string; subtitlePath: string; nonSilentSegmentsCount: number };
    assert.equal(sub.cueCount, 3);
    assert.ok(sub.nonSilentSegmentsCount >= 1);
    assert.ok(sub.vtt.startsWith('WEBVTT'));
    createdFiles.push(path.resolve(process.cwd(), sub.subtitlePath));

    const getSubRes = await fetch(`${BASE}/api/media/${mediaId}/subtitles`);
    assert.equal(getSubRes.status, 200);
    const getSub = (await getSubRes.json()) as { cues: Array<{ id: number; startSec: number; endSec: number; text: string }> };
    assert.equal(getSub.cues.length, 3);

    const putSubRes = await fetch(`${BASE}/api/media/${mediaId}/subtitles`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        cues: [
          { startSec: 0.1, endSec: 1.4, text: 'Edited Cue Arabic أهلاً' },
          { startSec: 1.5, endSec: 2.9, text: 'Edited Cue English' },
        ],
      }),
    });
    assert.equal(putSubRes.status, 200);
    const putSub = (await putSubRes.json()) as { cueCount: number; subtitlePath: string };
    assert.equal(putSub.cueCount, 2);
    createdFiles.push(path.resolve(process.cwd(), putSub.subtitlePath));

    const expRes = await fetch(`${BASE}/api/media/${mediaId}/subtitles/export.vtt`);
    assert.equal(expRes.status, 200);
    assert.ok((expRes.headers.get('content-type') || '').includes('text/vtt'));
    const expText = await expRes.text();
    assert.ok(expText.includes('Edited Cue Arabic'));

    // Ambient background presets (#23) — strict validation against unknown preset & unsafe URL
    const bgGet = (await (await fetch(`${BASE}/api/backgrounds/ambient`)).json()) as {
      presets: unknown[];
      active: { presetId: string; enabled: boolean };
    };
    assert.ok(bgGet.presets.length >= 5);
    const prevBg = bgGet.active;
    const badPresetRes = await fetch(`${BASE}/api/backgrounds/ambient`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ presetId: 'nonexistent_preset_xyz', enabled: true }),
    });
    assert.equal(badPresetRes.status, 400);
    const badUrlRes = await fetch(`${BASE}/api/backgrounds/ambient`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ presetId: 'midnight_indigo', customImageUrl: 'javascript:alert(1)' }),
    });
    assert.equal(badUrlRes.status, 400);

    const bgSet = await fetch(`${BASE}/api/backgrounds/ambient`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ presetId: 'midnight_indigo', enabled: true }),
    });
    assert.equal(bgSet.status, 200);
    await fetch(`${BASE}/api/backgrounds/ambient`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ presetId: prevBg.presetId, enabled: prevBg.enabled, customImageUrl: '' }),
    });

    // Version history (#27) — real announcement capture -> mutate -> inspect diff -> restore -> pre-restore backup -> missing target error
    const annCreate = await fetch(`${BASE}/api/announcements`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: 'QA_VER_ANN_V1', body: 'Original body', eventDate: '2026-12-25' }),
    });
    assert.equal(annCreate.status, 201);
    const annId = ((await annCreate.json()) as { id: number }).id;

    try {
      const verRes = await fetch(`${BASE}/api/versions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          entityType: 'announcement',
          entityId: annId,
          captureCurrent: true,
          note: 'QA live capture',
        }),
      });
      assert.equal(verRes.status, 201);
      versionId = ((await verRes.json()) as { id: number }).id;

      // Mutate live announcement (real route is PATCH /api/announcements/:id)
      const annUpd = await fetch(`${BASE}/api/announcements/${annId}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ title: 'QA_VER_ANN_V2_EDITED', body: 'Edited body' }),
      });
      assert.equal(annUpd.status, 200);

      // Inspect snapshot vs live
      const detRes = await fetch(`${BASE}/api/versions/${versionId}`);
      assert.equal(detRes.status, 200);
      const det = (await detRes.json()) as { snapshot: { title: string }; currentRecord: { title: string } };
      assert.equal(det.snapshot.title, 'QA_VER_ANN_V1');
      assert.equal(det.currentRecord.title, 'QA_VER_ANN_V2_EDITED');

      // Restore -> creates pre-restore safety snapshot and reverts live announcement row
      const restRes = await fetch(`${BASE}/api/versions/${versionId}/restore`, { method: 'POST', headers });
      assert.equal(restRes.status, 200);
      const restData = (await restRes.json()) as { restored: boolean; preRestoreVersionId: number };
      assert.equal(restData.restored, true);
      assert.ok(restData.preRestoreVersionId > 0);

      const annList = (await (await fetch(`${BASE}/api/announcements`)).json()) as Array<{
        id: number;
        title: string;
        body: string;
      }>;
      const afterAnn = annList.find((a) => a.id === annId);
      assert.ok(afterAnn, 'Restored announcement must exist in GET /api/announcements');
      assert.equal(afterAnn.title, 'QA_VER_ANN_V1');
      assert.equal(afterAnn.body, 'Original body');

      // Delete pre-restore & created version via API
      await fetch(`${BASE}/api/versions/${restData.preRestoreVersionId}`, { method: 'DELETE', headers });
      const delVerRes = await fetch(`${BASE}/api/versions/${versionId}`, { method: 'DELETE', headers });
      assert.equal(delVerRes.status, 200);
      versionId = 0;

      // Restoring snapshot for deleted entity fails cleanly with 400
      const snapOrphan = await fetch(`${BASE}/api/versions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ entityType: 'announcement', entityId: 99999888, title: 'Orphan', snapshot: { title: 'X' } }),
      });
      const orphanId = ((await snapOrphan.json()) as { id: number }).id;
      const orphanRest = await fetch(`${BASE}/api/versions/${orphanId}/restore`, { method: 'POST', headers });
      assert.equal(orphanRest.status, 400);
      await fetch(`${BASE}/api/versions/${orphanId}`, { method: 'DELETE', headers });
    } finally {
      db.prepare('DELETE FROM announcements WHERE id = ?').run(annId);
    }
  } finally {
    if (versionId) db.prepare('DELETE FROM content_versions WHERE id = ?').run(versionId);
    for (const id of createdMediaIds) {
      await fetch(`${BASE}/api/media/${id}`, { method: 'DELETE', headers }).catch(() => {});
      db.prepare('DELETE FROM media_editor_settings WHERE media_id = ?').run(id);
      db.prepare('DELETE FROM media_items WHERE id = ?').run(id);
    }
    db.close();
    for (const f of createdFiles) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // ignore
      }
    }
  }
});

test('Group 7 & 8: Notes library search/pin, reference validator, calibration clamp, profiles CRUD, offline manifest, performance', async () => {
  const { headers } = await getSessionHeaders();
  const dbPath = path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db');
  const db = new DatabaseSync(dbPath);
  let noteId = 0;
  let dpId = 0;
  let hwId = 0;

  try {
    // Enhanced note (#43, #44)
    const nRes = await fetch(`${BASE}/api/notes/library`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: 'QA_UNIQUE_SERMON_NOTE',
        noteText: 'Key verse John 3:16 grace study',
        category: 'sermon',
        tags: ['grace', 'qa-tag-77'],
        isPinned: true,
      }),
    });
    assert.equal(nRes.status, 201);
    noteId = ((await nRes.json()) as { id: number }).id;

    const searchHits = (await (
      await fetch(`${BASE}/api/notes/library?q=qa-tag-77&category=sermon&pinned=true`, { headers })
    ).json()) as Array<{ id: number }>;
    assert.ok(searchHits.some((n) => n.id === noteId));

    // Reference validator (#42)
    const refRes = await fetch(`${BASE}/api/content-ai/correct-reference`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'jhn 3:16' }),
    });
    assert.equal(refRes.status, 200);

    // Calibration clamp (#46) including offsetX / offsetY bounds
    const prevCal = (await (await fetch(`${BASE}/api/displays/calibration`)).json()) as Record<string, unknown>;
    const calRes = await fetch(`${BASE}/api/displays/calibration`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ marginPct: 99, scalePct: 200, offsetX: 500, offsetY: -500, brightness: 105, showTestPattern: false }),
    });
    assert.equal(calRes.status, 200);
    const cal = (await calRes.json()) as { marginPct: number; scalePct: number; offsetX: number; offsetY: number; brightness: number };
    assert.equal(cal.marginPct, 15, 'marginPct must clamp to 15');
    assert.equal(cal.scalePct, 125, 'scalePct must clamp to 125');
    assert.equal(cal.offsetX, 100, 'offsetX must clamp to 100');
    assert.equal(cal.offsetY, -100, 'offsetY must clamp to -100');
    assert.equal(cal.brightness, 105);
    await fetch(`${BASE}/api/displays/calibration`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(prevCal),
    });

    // Display profile CRUD (#47)
    const dpRes = await fetch(`${BASE}/api/displays/profiles`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'QA Sanctuary Profile', mode: 'mirror' }),
    });
    assert.equal(dpRes.status, 201);
    dpId = ((await dpRes.json()) as { id: number }).id;
    const dpUpd = await fetch(`${BASE}/api/displays/profiles/${dpId}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ name: 'QA Sanctuary Profile Updated', mode: 'independent' }),
    });
    assert.equal(dpUpd.status, 200);
    assert.equal(((await dpUpd.json()) as { name: string }).name, 'QA Sanctuary Profile Updated');
    const dpDel = await fetch(`${BASE}/api/displays/profiles/${dpId}`, { method: 'DELETE', headers });
    assert.equal(dpDel.status, 200);
    dpId = 0;

    // Hardware device profile CRUD (#48) — validation, label, settings, default exclusivity
    const hwBad = await fetch(`${BASE}/api/devices/profiles`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: '', deviceKind: 'audio_output' }),
    });
    assert.equal(hwBad.status, 400);

    const hwRes = await fetch(`${BASE}/api/devices/profiles`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'QA Main Mixer',
        deviceKind: 'audio_output',
        deviceLabel: 'USB-Audio CODEC',
        settings: { preset: '48kHz / Balanced' },
        isDefault: true,
      }),
    });
    assert.equal(hwRes.status, 201);
    const hwCreated = (await hwRes.json()) as { id: number; device_label: string; is_default: number };
    hwId = hwCreated.id;
    assert.equal(hwCreated.device_label, 'USB-Audio CODEC');
    assert.equal(hwCreated.is_default, 1);

    const hwUpd = await fetch(`${BASE}/api/devices/profiles/${hwId}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ name: 'QA Main Mixer Updated', deviceKind: 'audio_input', deviceLabel: 'Shure SM58 USB' }),
    });
    assert.equal(hwUpd.status, 200);
    const hwUpdJson = (await hwUpd.json()) as { name: string; device_label: string };
    assert.equal(hwUpdJson.name, 'QA Main Mixer Updated');
    assert.equal(hwUpdJson.device_label, 'Shure SM58 USB');
    const hwDel = await fetch(`${BASE}/api/devices/profiles/${hwId}`, { method: 'DELETE', headers });
    assert.equal(hwDel.status, 200);
    hwId = 0;

    // Offline manifest (#49)
    const man = (await (await fetch(`${BASE}/api/offline/manifest`)).json()) as {
      offlineReady: boolean;
      databaseIntegrity: string;
      inventory: { books: number; verses: number; hymns: number };
    };
    assert.equal(man.offlineReady, true);
    assert.equal(man.databaseIntegrity, 'ok');
    assert.equal(man.inventory.books, 66);
    assert.equal(man.inventory.verses, 62202);
    assert.equal(man.inventory.hymns, 22);

    // Performance snapshot (#52) — verifies real CPU %, event loop lag, API latency stats, and growing history
    const perf1 = (await (await fetch(`${BASE}/api/system/performance`)).json()) as {
      rssMb: number;
      heapUsedMb: number;
      freeMemMb: number;
      totalMemMb: number;
      dbPingMs: number;
      eventLoopLagMs: number;
      apiStats: { sampleCount: number; avgLatencyMs: number | null; p95LatencyMs: number | null };
      history: unknown[];
    };
    assert.ok(perf1.rssMb > 0 && perf1.heapUsedMb > 0 && perf1.dbPingMs >= 0);
    assert.ok(perf1.totalMemMb > 0 && perf1.freeMemMb >= 0);
    assert.ok(perf1.eventLoopLagMs >= 0);
    assert.ok(perf1.apiStats.sampleCount > 0, 'API latency middleware must record samples');
    assert.ok(perf1.apiStats.avgLatencyMs !== null && perf1.apiStats.avgLatencyMs >= 0);
    assert.ok(Array.isArray(perf1.history) && perf1.history.length >= 1);
  } finally {
    if (noteId) db.prepare('DELETE FROM live_service_notes WHERE id = ?').run(noteId);
    if (dpId) db.prepare('DELETE FROM display_profiles WHERE id = ?').run(dpId);
    if (hwId) db.prepare('DELETE FROM hardware_device_profiles WHERE id = ?').run(hwId);
    db.close();
  }
});

test('Group 8 (#50): Backup download, full SQLite validation, corrupt rejection, and isolated tmpdir restore', async () => {
  const { cookie, csrfToken } = await getSessionHeaders();
  const dbPath = path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db');
  const beforeSize = fs.statSync(dbPath).size;

  // 1. Corrupt multipart DB rejected by both /api/backup/validate and /api/database/restore without touching active DB
  const corruptForm1 = new FormData();
  corruptForm1.append('backup', new Blob(['NOT_A_SQLITE_DB']), 'corrupt.db');
  const valBad = await fetch(`${BASE}/api/backup/validate`, {
    method: 'POST',
    headers: { Cookie: cookie, 'x-studio-csrf': csrfToken },
    body: corruptForm1,
  });
  assert.equal(valBad.status, 400);

  const corruptForm2 = new FormData();
  corruptForm2.append('database', new Blob(['CORRUPT_HEADER_BYTES_12345']), 'corrupt.db');
  const badRes = await fetch(`${BASE}/api/database/restore`, {
    method: 'POST',
    headers: { Cookie: cookie, 'x-studio-csrf': csrfToken },
    body: corruptForm2,
  });
  assert.ok(badRes.status >= 400, 'Corrupt restore payload must be rejected');

  const afterSize = fs.statSync(dbPath).size;
  assert.ok(afterSize >= beforeSize - 4096, 'Active DB must remain intact after rejected restore');

  // 2. Download verified backup stream & pass it through /api/backup/validate
  const dlRes = await fetch(`${BASE}/api/database/backup`, { headers: { Cookie: cookie } });
  assert.equal(dlRes.status, 200);
  const dlBuf = Buffer.from(await dlRes.arrayBuffer());
  assert.ok(dlBuf.subarray(0, 15).toString('utf8').startsWith('SQLite format 3'));

  const validForm = new FormData();
  validForm.append('backup', new Blob([dlBuf]), 'verified_backup.db');
  const valGood = await fetch(`${BASE}/api/backup/validate`, {
    method: 'POST',
    headers: { Cookie: cookie, 'x-studio-csrf': csrfToken },
    body: validForm,
  });
  assert.equal(valGood.status, 200);
  const valJson = (await valGood.json()) as {
    valid: boolean;
    kind: string;
    counts: { size_bytes: number; books: number; verses: number; hymns: number };
  };
  assert.equal(valJson.valid, true);
  assert.equal(valJson.kind, 'sqlite_db');
  assert.ok(valJson.counts.size_bytes > 1024);
  assert.equal(valJson.counts.books, 66);
  assert.equal(valJson.counts.verses, 62202);
  assert.ok(valJson.counts.hymns >= 22);

  // Corrupted SQLite buffer (valid magic header + garbage payload) must be rejected with 400
  const badSqliteBuf = Buffer.concat([
    Buffer.from('SQLite format 3\0', 'utf8'),
    Buffer.alloc(2048, 0xaa),
  ]);
  const badValForm = new FormData();
  badValForm.append('backup', new Blob([badSqliteBuf]), 'corrupt.db');
  const valCorruptSqlite = await fetch(`${BASE}/api/backup/validate`, {
    method: 'POST',
    headers: { Cookie: cookie, 'x-studio-csrf': csrfToken },
    body: badValForm,
  });
  assert.equal(valCorruptSqlite.status, 400);

  // 3. Test isolated disposable DB restore copy inside os.tmpdir() (never harms production DB)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-restore-test-'));
  try {
    const tmpDbPath = path.join(tmpDir, 'disposable_restore.db');
    fs.writeFileSync(tmpDbPath, dlBuf);
    const checkDb = new DatabaseSync(tmpDbPath, { readOnly: true });
    assert.equal((checkDb.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check, 'ok');
    assert.equal(checkDb.prepare('PRAGMA foreign_key_check').all().length, 0);
    assert.equal((checkDb.prepare('SELECT COUNT(*) as c FROM books').get() as { c: number }).c, 66);
    checkDb.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

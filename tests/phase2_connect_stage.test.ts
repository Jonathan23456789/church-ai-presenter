// © 2026 Jonathan. All Rights Reserved.
// Phase 2 Security, Isolation, Legacy API Hardening, WebSocket RBAC & QR Acceptance Suite
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocket } from 'ws';
import { closeDb, getDb } from '../server/db';
import {
  ensurePhase2Schema,
  expireQrTokenForTest,
  issueQrAccessToken,
  validateQrAccessToken,
  revokeQrAccessToken,
} from '../server/phase2Service';

const BASE = 'http://127.0.0.1:3000';
const WS_BASE = 'ws://127.0.0.1:3000';

async function getStudioAuth() {
  const res = await fetch(`${BASE}/api/studio/session`, {
    headers: { Accept: 'application/json', 'Sec-Fetch-Site': 'same-origin' },
  });
  assert.equal(res.status, 200, 'Expected /api/studio/session 200 on local loopback');
  const setCookieList = res.headers.getSetCookie?.() || [];
  const cookiePair = setCookieList.length
    ? setCookieList[0].split(';')[0]
    : (res.headers.get('set-cookie') || '').split(';')[0];
  const body = (await res.json()) as { csrfToken: string };
  return {
    cookie: cookiePair,
    csrf: body.csrfToken,
    headers: {
      Cookie: cookiePair,
      'x-studio-csrf': body.csrfToken,
      'Content-Type': 'application/json',
    },
  };
}

function connectWs(
  url: string,
  options?: { headers?: Record<string, string> }
): Promise<{
  ws: WebSocket;
  initialState: any;
  messages: any[];
  closePromise: Promise<{ code: number; reason: string }>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, options);
    const messages: any[] = [];
    let settled = false;
    let closeResolve!: (val: { code: number; reason: string }) => void;
    const closePromise = new Promise<{ code: number; reason: string }>((r) => {
      closeResolve = r;
    });

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        ws.close();
        reject(new Error(`WS handshake/initial state timeout for ${url}`));
      }
    }, 5000);

    ws.on('message', (buf) => {
      try {
        const msg = JSON.parse(buf.toString());
        messages.push(msg);
        if (!settled && msg.type === 'state:sync') {
          settled = true;
          clearTimeout(timeout);
          resolve({ ws, initialState: msg.state, messages, closePromise });
        }
      } catch {
        // ignore non-json
      }
    });

    ws.on('close', (code, reasonBuf) => {
      const reason = reasonBuf ? reasonBuf.toString() : '';
      closeResolve({ code, reason });
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(Object.assign(new Error(`WS closed before state:sync (${code})`), { closeCode: code, reason }));
      }
    });

    ws.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(err);
      }
    });
  });
}

function waitWsRejection(url: string, options?: { headers?: Record<string, string> }): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, options);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`Expected WS rejection close for ${url}, timed out`));
    }, 4000);
    ws.on('close', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
    ws.on('error', () => {
      // wait for close code
    });
  });
}

async function sendWsAndExpectForbidden(ws: WebSocket, type: string, payload?: unknown): Promise<void> {
  const errMsg = await new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error(`Timed out waiting for Forbidden response to ${type}`));
    }, 3000);
    const onMsg = (buf: Buffer) => {
      try {
        const msg = JSON.parse(buf.toString());
        if (msg.type === 'error') {
          clearTimeout(timer);
          ws.off('message', onMsg);
          resolve(msg);
        }
      } catch {
        // ignore
      }
    };
    ws.on('message', onMsg);
    ws.send(JSON.stringify({ type, payload }));
  });
  assert.match(String(errMsg.message || ''), /Forbidden/i, `Expected Forbidden for WS command ${type}`);
}

test('Phase 2 DB & Health: canonical counts, offlineReady, and zero sensitive /api/health disclosure', async () => {
  const mRes = await fetch(`${BASE}/api/offline/manifest`);
  assert.equal(mRes.status, 200);
  const m = (await mRes.json()) as any;
  assert.equal(m.offlineReady, true);
  assert.equal(m.databaseIntegrity, 'ok');
  assert.equal(m.bootProtection?.status, 'HEALTHY');
  assert.equal(m.inventory?.books, 66);
  assert.equal(m.inventory?.verses, 62202);
  assert.equal(m.inventory?.hymns, 22);

  // Unauthenticated /api/health MUST NOT expose state, pairingCode, stageDisplay, speakerHandoff, serviceCues, or AI transcripts
  const hRes = await fetch(`${BASE}/api/health`);
  assert.equal(hRes.status, 200);
  const hJson = (await hRes.json()) as Record<string, unknown>;
  assert.equal(hJson.ok, true);
  assert.equal('state' in hJson, false, '/api/health must not expose state');
  assert.equal('pairingCode' in hJson, false, '/api/health must not expose pairingCode');
  assert.equal('stageDisplay' in hJson, false, '/api/health must not expose stageDisplay');
  assert.equal('speakerHandoff' in hJson, false, '/api/health must not expose speakerHandoff');
  assert.equal('serviceCues' in hJson, false, '/api/health must not expose serviceCues');
  assert.equal('lastTranscript' in hJson, false, '/api/health must not expose lastTranscript');
  assert.equal('pendingSuggestions' in hJson, false, '/api/health must not expose pendingSuggestions');

  // /api/health/details requires Studio auth
  const hdUnauth = await fetch(`${BASE}/api/health/details`);
  assert.equal(hdUnauth.status, 401);
  const auth = await getStudioAuth();
  const hdAuth = await fetch(`${BASE}/api/health/details`, { headers: { Cookie: auth.cookie } });
  assert.equal(hdAuth.status, 200);
});

test('Phase 2 QR Center: exactly 3 scoped access types, hashed-only storage in SQLite (read-only check)', async () => {
  const auth = await getStudioAuth();
  const res = await fetch(`${BASE}/api/phase2/qr/access-types`, {
    headers: { Cookie: auth.cookie },
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { items: Array<any> };
  assert.equal(body.items.length, 3, 'QR Center MUST expose exactly 3 primary access types');

  const types = body.items.map((i) => i.accessType).sort();
  assert.deepEqual(types, ['connect_audience', 'stage_speaker', 'stage_worship']);

  // Verify raw token from URL is NEVER stored plaintext in qr_access_tokens (strictly read-only DB probe)
  const dbPath = path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db');
  const roDb = new DatabaseSync(dbPath, { readOnly: true });
  try {
    for (const item of body.items) {
      const raw = new URL(item.url).searchParams.get('qr') || '';
      assert.ok(raw.length >= 24, 'QR token must be high-entropy');
      const row = roDb
        .prepare('SELECT token_hash FROM qr_access_tokens WHERE id = ?')
        .get(item.tokenId) as { token_hash: string } | undefined;
      assert.ok(row, 'Token row must exist in DB');
      assert.notEqual(row!.token_hash, raw, 'Plaintext token must NEVER be stored in SQLite');
      assert.equal(
        row!.token_hash,
        crypto.createHash('sha256').update(raw).digest('hex'),
        'Token hash must match SHA-256'
      );
    }
  } finally {
    roDb.close();
  }
});

test('Phase 2 Security: legacy Stage, Service Flow, Service Notes, QR, & Presentation State endpoints enforce Auth, CSRF & QR Scope', async () => {
  const auth = await getStudioAuth();
  const qrList = (await (
    await fetch(`${BASE}/api/phase2/qr/access-types`, { headers: { Cookie: auth.cookie } })
  ).json()) as { items: Array<{ accessType: string; url: string }> };

  const audienceToken = new URL(qrList.items.find((i) => i.accessType === 'connect_audience')!.url).searchParams.get('qr')!;
  const speakerToken = new URL(qrList.items.find((i) => i.accessType === 'stage_speaker')!.url).searchParams.get('qr')!;
  const worshipToken = new URL(qrList.items.find((i) => i.accessType === 'stage_worship')!.url).searchParams.get('qr')!;

  // 1. Unauthenticated requests -> 401
  const unauthChecks: Array<[string, string]> = [
    ['GET', '/api/phase2/stage/publications'],
    ['GET', '/api/stage/state'],
    ['GET', '/api/phase2/notes'],
    ['GET', '/api/congregation/qr'],
    ['GET', '/api/presentation/state'],
    ['GET', '/api/service-flow/cues'],
    ['GET', '/api/service-notes'],
    ['POST', '/api/stage/update'],
    ['POST', '/api/stage/timer'],
    ['POST', '/api/stage/handoff/ack'],
    ['POST', '/api/stage/musician/mode'],
    ['POST', '/api/stage/musician/step'],
    ['POST', '/api/service-flow/cues'],
    ['POST', '/api/service-flow/handoff/trigger'],
    ['POST', '/api/service-flow/emergency/skip'],
    ['POST', '/api/service-notes'],
    ['DELETE', '/api/service-notes/999999'],
  ];
  for (const [method, url] of unauthChecks) {
    const r = await fetch(`${BASE}${url}`, {
      method,
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify({}),
    });
    assert.equal(r.status, 401, `Unauthenticated ${method} ${url} MUST return 401 (got ${r.status})`);
  }

  // 2. Audience QR token blocked -> 403 / 401
  const audienceBlocked: Array<[string, string]> = [
    ['GET', '/api/phase2/stage/publications'],
    ['GET', '/api/stage/state'],
    ['GET', '/api/phase2/notes'],
    ['GET', '/api/presentation/state'],
    ['GET', '/api/service-flow/cues'],
    ['POST', '/api/stage/update'],
    ['POST', '/api/stage/timer'],
    ['POST', '/api/stage/handoff/ack'],
    ['POST', '/api/stage/musician/mode'],
    ['POST', '/api/stage/musician/step'],
  ];
  for (const [method, url] of audienceBlocked) {
    const r = await fetch(`${BASE}${url}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-stage-qr-token': audienceToken,
      },
      body: method === 'GET' ? undefined : JSON.stringify({}),
    });
    assert.equal(r.status, 403, `Audience QR MUST be denied (403) on ${method} ${url} (got ${r.status})`);
  }

  // 3. Valid Studio session WITHOUT CSRF rejected (403) on legacy & Phase 2 mutations
  const noCsrfMutations: Array<[string, string, unknown]> = [
    ['POST', '/api/phase2/projector-qr/show', { accessType: 'connect_audience' }],
    ['POST', '/api/stage/update', { currentTitle: 'NoCSRF' }],
    ['POST', '/api/stage/timer', { action: 'reset' }],
    ['POST', '/api/service-flow/cues', { title: 'NoCSRF' }],
    ['POST', '/api/service-notes', { note_text: 'NoCSRF' }],
  ];
  for (const [method, url, body] of noCsrfMutations) {
    const r = await fetch(`${BASE}${url}`, {
      method,
      headers: { Cookie: auth.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(r.status, 403, `Missing CSRF on ${method} ${url} MUST return 403`);
  }

  // 4. Stage Speaker vs Stage Worship RBAC separation on legacy Stage endpoints
  const spkAck = await fetch(`${BASE}/api/stage/handoff/ack`, {
    method: 'POST',
    headers: { 'x-stage-qr-token': speakerToken },
  });
  assert.equal(spkAck.status, 200, 'stage_speaker QR must be allowed to ack handoff');

  const worshipAck = await fetch(`${BASE}/api/stage/handoff/ack`, {
    method: 'POST',
    headers: { 'x-stage-qr-token': worshipToken },
  });
  assert.equal(worshipAck.status, 403, 'stage_worship QR MUST NOT ack speaker handoff');

  const worshipMode = await fetch(`${BASE}/api/stage/musician/mode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-stage-qr-token': worshipToken },
    body: JSON.stringify({ cuePreviewMode: 'next3words' }),
  });
  assert.equal(worshipMode.status, 200, 'stage_worship QR must be allowed musician cue mode');

  const spkMode = await fetch(`${BASE}/api/stage/musician/mode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-stage-qr-token': speakerToken },
    body: JSON.stringify({ cuePreviewMode: 'next3words' }),
  });
  assert.equal(spkMode.status, 403, 'stage_speaker QR MUST NOT control worship musician mode');

  // Stage QR must NEVER invoke studio-only service-flow mutations
  const spkServiceFlow = await fetch(`${BASE}/api/service-flow/cues`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-stage-qr-token': speakerToken },
    body: JSON.stringify({ title: 'ShouldFail' }),
  });
  assert.equal(spkServiceFlow.status, 401, 'Stage QR must not authorize studio-only /api/service-flow/cues POST');

  // 5. Public projector state is allowed ONLY for ?role=projector and MUST strip pairingCode & connectedRemotes
  const projRes = await fetch(`${BASE}/api/presentation/state?role=projector`);
  assert.equal(projRes.status, 200);
  const projJson = (await projRes.json()) as Record<string, unknown>;
  assert.equal(projJson.pairingCode, '', 'Projector HTTP state must strip pairingCode');
  assert.deepEqual(projJson.connectedRemotes, [], 'Projector HTTP state must strip connectedRemotes');

  // Stage speaker CAN read /api/presentation/state & /api/stage/state, pairingCode stripped
  const stgPres = await fetch(`${BASE}/api/presentation/state?qr=${encodeURIComponent(speakerToken)}`);
  assert.equal(stgPres.status, 200);
  const stgPresJson = (await stgPres.json()) as Record<string, unknown>;
  assert.equal(stgPresJson.pairingCode, '', 'Stage QR HTTP state must strip pairingCode');
});

test('Phase 2 Isolated Unit Test: QR expiration & revocation immediately invalidate access (temp DB)', () => {
  const prevDbEnv = process.env.CHURCHLY_DB_PATH;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-phase2-unit-'));
  const tmpDb = path.join(tmpDir, 'unit.db');
  fs.copyFileSync(path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db'), tmpDb);
  closeDb();
  process.env.CHURCHLY_DB_PATH = tmpDb;

  try {
    ensurePhase2Schema();
    const issued = issueQrAccessToken({
      accessType: 'stage_worship',
      roomSlug: 'test-room-sec',
      ttlHours: 1,
      actorRole: 'test',
    });
    assert.equal(validateQrAccessToken(issued.rawToken, ['stage_worship']).valid, true);
    assert.equal(validateQrAccessToken(issued.rawToken, ['stage_speaker']).reason, 'scope_mismatch');

    expireQrTokenForTest(issued.row.id);
    assert.equal(validateQrAccessToken(issued.rawToken, ['stage_worship']).reason, 'expired');

    const issued2 = issueQrAccessToken({
      accessType: 'stage_speaker',
      roomSlug: 'test-room-sec',
      ttlHours: 1,
      actorRole: 'test',
    });
    assert.equal(revokeQrAccessToken(issued2.row.id, 'test'), true);
    assert.equal(validateQrAccessToken(issued2.rawToken, ['stage_speaker']).reason, 'revoked');
  } finally {
    closeDb();
    if (prevDbEnv === undefined) {
      delete process.env.CHURCHLY_DB_PATH;
    } else {
      process.env.CHURCHLY_DB_PATH = prevDbEnv;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 2 Projector QR: Show/Hide NEVER mutates PVW/PGM slide state', async () => {
  const auth = await getStudioAuth();
  const before = (await (
    await fetch(`${BASE}/api/presentation/state`, { headers: { Cookie: auth.cookie } })
  ).json()) as any;

  const showRes = await fetch(`${BASE}/api/phase2/projector-qr/show`, {
    method: 'POST',
    headers: auth.headers,
    body: JSON.stringify({ accessType: 'connect_audience', serviceTitle: 'Sunday Service Test' }),
  });
  assert.equal(showRes.status, 200);
  const during = (await (
    await fetch(`${BASE}/api/presentation/state`, { headers: { Cookie: auth.cookie } })
  ).json()) as any;

  assert.equal(during.projectorQrOverlay?.visible, true);
  assert.equal(during.currentSlideIndex, before.currentSlideIndex);
  assert.equal(during.activeTitle, before.activeTitle);
  assert.deepEqual(during.slides, before.slides);
  assert.deepEqual(during.preview, before.preview);

  const hideRes = await fetch(`${BASE}/api/phase2/projector-qr/hide`, {
    method: 'POST',
    headers: auth.headers,
  });
  assert.equal(hideRes.status, 200);
  const after = (await (
    await fetch(`${BASE}/api/presentation/state`, { headers: { Cookie: auth.cookie } })
  ).json()) as any;

  assert.equal(after.projectorQrOverlay ?? null, null);
  assert.equal(after.currentSlideIndex, before.currentSlideIndex);
  assert.deepEqual(after.slides, before.slides);
});

test('Phase 2 Isolation: Private Stage publications & notes NEVER leak to public Connect feed', async () => {
  const auth = await getStudioAuth();
  let stagePubId = 0;
  let privNoteId = 0;
  let pubNoteId = 0;

  try {
    const spRes = await fetch(`${BASE}/api/phase2/stage/publications`, {
      method: 'POST',
      headers: auth.headers,
      body: JSON.stringify({
        title: '__PHASE2_SECRET_STAGE__',
        body: 'Top secret speaker cue — never public',
        targetRole: 'speaker',
        status: 'published',
      }),
    });
    assert.equal(spRes.status, 201);
    stagePubId = (await spRes.json()).id;

    const n1Res = await fetch(`${BASE}/api/phase2/notes`, {
      method: 'POST',
      headers: auth.headers,
      body: JSON.stringify({
        note_text: '__PHASE2_PRIVATE_NOTE__',
        visibility: 'private_service',
      }),
    });
    assert.equal(n1Res.status, 201);
    privNoteId = (await n1Res.json()).id;

    const n2Res = await fetch(`${BASE}/api/phase2/notes`, {
      method: 'POST',
      headers: auth.headers,
      body: JSON.stringify({
        note_text: '__PHASE2_PUBLIC_NOTE__',
        visibility: 'public_approved',
      }),
    });
    assert.equal(n2Res.status, 201);
    pubNoteId = (await n2Res.json()).id;

    const feedText = await (await fetch(`${BASE}/api/connect/public/feed`)).text();
    assert.equal(feedText.includes('__PHASE2_SECRET_STAGE__'), false);
    assert.equal(feedText.includes('__PHASE2_PRIVATE_NOTE__'), false);

    const pubNotes = (await (await fetch(`${BASE}/api/phase2/connect/public/notes`)).json()) as {
      notes: Array<{ note_text: string }>;
    };
    assert.equal(
      pubNotes.notes.some((n) => n.note_text.includes('__PHASE2_PRIVATE_NOTE__')),
      false,
      'Private note MUST NEVER leak to public Connect notes'
    );
    assert.equal(
      pubNotes.notes.some((n) => n.note_text.includes('__PHASE2_PUBLIC_NOTE__')),
      true,
      'Explicitly public_approved note SHOULD appear on Connect'
    );
  } finally {
    if (stagePubId > 0) {
      await fetch(`${BASE}/api/phase2/stage/publications/${stagePubId}`, {
        method: 'DELETE',
        headers: auth.headers,
      });
    }
    if (privNoteId > 0) {
      await fetch(`${BASE}/api/phase2/notes/${privNoteId}`, { method: 'DELETE', headers: auth.headers });
    }
    if (pubNoteId > 0) {
      await fetch(`${BASE}/api/phase2/notes/${pubNoteId}`, { method: 'DELETE', headers: auth.headers });
    }
  }
});

test('Phase 2 Interactions, Handoff, Connect Identity & interaction_enabled Guard', async () => {
  const auth = await getStudioAuth();
  const idemKey = `test_idem_${Date.now()}`;
  let qId = 0;

  try {
    // 1. Toggle interaction_enabled = false -> public interaction MUST fail with 403
    const offRes = await fetch(`${BASE}/api/congregation/interaction-settings`, {
      method: 'PUT',
      headers: auth.headers,
      body: JSON.stringify({ interactionEnabled: false }),
    });
    assert.equal(offRes.status, 200);

    const pausedRes = await fetch(`${BASE}/api/phase2/connect/public/interactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorLabel: 'Paused', questionText: '__SHOULD_BE_BLOCKED__' }),
    });
    assert.equal(pausedRes.status, 403, 'Public interactions MUST return 403 when interaction_enabled is false');

    // Re-enable interactions
    const onRes = await fetch(`${BASE}/api/congregation/interaction-settings`, {
      method: 'PUT',
      headers: auth.headers,
      body: JSON.stringify({ interactionEnabled: true }),
    });
    assert.equal(onRes.status, 200);

    // 2. Duplicate submission prevention via idempotency key
    const r1 = await fetch(`${BASE}/api/phase2/connect/public/interactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-idempotency-key': idemKey },
      body: JSON.stringify({ authorLabel: 'Tester', questionText: '__PHASE2_QA_IDEM__' }),
    });
    assert.equal(r1.status, 201);
    const b1 = await r1.json();
    qId = b1.interaction.id;
    assert.equal(b1.deliveryStatus, 'received');

    const r2 = await fetch(`${BASE}/api/phase2/connect/public/interactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-idempotency-key': idemKey },
      body: JSON.stringify({ authorLabel: 'Tester', questionText: '__PHASE2_QA_IDEM__' }),
    });
    assert.equal(r2.status, 200);
    const b2 = await r2.json();
    assert.equal(b2.duplicate, true);
    assert.equal(b2.interaction.id, qId);

    // 3. Operator response + publish to Connect
    const respRes = await fetch(`${BASE}/api/phase2/connect/interactions/${qId}/respond`, {
      method: 'POST',
      headers: auth.headers,
      body: JSON.stringify({ responseText: '__PHASE2_ANSWER__', status: 'answered', publishToConnect: true }),
    });
    assert.equal(respRes.status, 200);
    const respBody = await respRes.json();
    assert.equal(respBody.delivery_status, 'published');

    // 4. Connect identity session NEVER grants Stage/Studio access
    const idRes = await fetch(`${BASE}/api/phase2/connect/identity/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceKey: 'device_test_123456', displayName: 'Congregation Test' }),
    });
    assert.equal(idRes.status, 201);
    const idBody = await idRes.json();
    assert.equal(idBody.role, 'audience');

    const tryStageWithConnect = await fetch(`${BASE}/api/phase2/stage/publications`, {
      headers: { 'x-connect-session': idBody.sessionToken },
    });
    assert.equal(tryStageWithConnect.status, 401);

    const revRes = await fetch(`${BASE}/api/phase2/connect/identity/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-connect-session': idBody.sessionToken },
    });
    assert.equal(revRes.status, 200);

    // 5. Speaker Handoff message delivery status: published -> received
    const hoRes = await fetch(`${BASE}/api/phase2/stage/handoff`, {
      method: 'POST',
      headers: auth.headers,
      body: JSON.stringify({ fromSpeaker: 'Pastor A', toSpeaker: 'Pastor B', message: '__PHASE2_HO__' }),
    });
    assert.equal(hoRes.status, 201);
    const hoBody = await hoRes.json();
    assert.equal(hoBody.record.delivery_status, 'published');

    const ackRes = await fetch(`${BASE}/api/phase2/stage/handoff/ack`, {
      method: 'POST',
      headers: auth.headers,
    });
    assert.equal(ackRes.status, 200);
    const ackBody = await ackRes.json();
    assert.equal(ackBody.record.delivery_status, 'received');
  } finally {
    await fetch(`${BASE}/api/congregation/interaction-settings`, {
      method: 'PUT',
      headers: auth.headers,
      body: JSON.stringify({ interactionEnabled: true }),
    }).catch(() => {});
    if (qId > 0) {
      await fetch(`${BASE}/api/phase2/connect/interactions/${qId}`, {
        method: 'DELETE',
        headers: auth.headers,
      }).catch(() => {});
    }
    const db = getDb();
    db.prepare("DELETE FROM speaker_handoff_messages WHERE message = '__PHASE2_HO__'").run();
    db.prepare("DELETE FROM connect_identity_sessions WHERE device_key = 'device_test_123456'").run();
  }
});

test('Phase 2 WebSocket Security: all 9 role, auth, payload-sanitization, RBAC & live revocation scenarios', async () => {
  const auth = await getStudioAuth();
  const qrRes = await fetch(`${BASE}/api/phase2/qr/access-types`, {
    headers: { Cookie: auth.cookie },
  });
  assert.equal(qrRes.status, 200);
  const qrBody = (await qrRes.json()) as {
    items: Array<{ accessType: string; tokenId: number; url: string }>;
  };

  const audItem = qrBody.items.find((i) => i.accessType === 'connect_audience')!;
  const worshipItem = qrBody.items.find((i) => i.accessType === 'stage_worship')!;
  const speakerItem = qrBody.items.find((i) => i.accessType === 'stage_speaker')!;

  const audToken = new URL(audItem.url).searchParams.get('qr')!;
  const worshipToken = new URL(worshipItem.url).searchParams.get('qr')!;
  const speakerToken = new URL(speakerItem.url).searchParams.get('qr')!;

  let opConn: Awaited<ReturnType<typeof connectWs>> | null = null;
  let audConn: Awaited<ReturnType<typeof connectWs>> | null = null;
  let worshipConn: Awaited<ReturnType<typeof connectWs>> | null = null;
  let speakerConn: Awaited<ReturnType<typeof connectWs>> | null = null;
  let projConn: Awaited<ReturnType<typeof connectWs>> | null = null;

  try {
    // Scenario 1: Bare /ws & unauthenticated /ws?role=operator rejected (4001)
    assert.equal(await waitWsRejection(`${WS_BASE}/ws`), 4001, 'Bare /ws must reject unauthenticated with 4001');
    assert.equal(
      await waitWsRejection(`${WS_BASE}/ws?role=operator`),
      4001,
      'Unauthenticated /ws?role=operator must reject with 4001'
    );

    // Scenario 2: Valid Studio-session /ws?role=operator connects & receives full state
    opConn = await connectWs(`${WS_BASE}/ws?role=operator`, {
      headers: { Cookie: auth.cookie },
    });
    assert.ok(typeof opConn.initialState.pairingCode === 'string' && opConn.initialState.pairingCode.length > 0);
    opConn.ws.close();

    // Scenario 3: Valid connect_audience QR on /ws?role=audience receives sanitized public state ONLY
    audConn = await connectWs(`${WS_BASE}/ws?role=audience&qr=${encodeURIComponent(audToken)}`);
    assert.equal(audConn.initialState.pairingCode, '', 'Audience WS must strip pairingCode');
    assert.equal(audConn.initialState.stageDisplay, undefined, 'Audience WS must strip stageDisplay');
    assert.equal(audConn.initialState.musicianStage, undefined, 'Audience WS must strip musicianStage');
    assert.deepEqual(audConn.initialState.serviceCues, [], 'Audience WS must strip serviceCues');
    assert.equal(audConn.initialState.speakerHandoff, undefined, 'Audience WS must strip speakerHandoff');

    // Scenario 4 & 5: Valid stage_worship and stage_speaker QR tokens connect to /ws?role=stage
    worshipConn = await connectWs(`${WS_BASE}/ws?role=stage&qr=${encodeURIComponent(worshipToken)}`);
    assert.equal(worshipConn.initialState.pairingCode, '', 'Stage worship WS must strip pairingCode');
    assert.ok(worshipConn.initialState.stageDisplay !== undefined, 'Stage worship WS receives stageDisplay');

    speakerConn = await connectWs(`${WS_BASE}/ws?role=stage&qr=${encodeURIComponent(speakerToken)}`);
    assert.equal(speakerConn.initialState.pairingCode, '', 'Stage speaker WS must strip pairingCode');

    // Scenario 6: Audience QR, unauthenticated, and bogus/revoked QR rejected on /ws?role=stage
    assert.equal(
      await waitWsRejection(`${WS_BASE}/ws?role=stage`),
      4001,
      'Unauthenticated /ws?role=stage must reject with 4001'
    );
    assert.equal(
      await waitWsRejection(`${WS_BASE}/ws?role=stage&qr=${encodeURIComponent(audToken)}`),
      4003,
      'Audience QR on /ws?role=stage must reject with 4003'
    );
    assert.equal(
      await waitWsRejection(`${WS_BASE}/ws?role=stage&qr=INVALID_REVOKED_TOKEN_VALUE_123456`),
      4001,
      'Invalid QR on /ws?role=stage must reject with 4001'
    );

    // Scenario 7: Audience & Projector WS cannot invoke preview:go_live, controls:update, or stage:update
    projConn = await connectWs(`${WS_BASE}/ws?role=projector`);
    assert.equal(projConn.initialState.pairingCode, '', 'Projector WS must strip pairingCode');
    await sendWsAndExpectForbidden(audConn.ws, 'preview:go_live');
    await sendWsAndExpectForbidden(audConn.ws, 'controls:update', { isBlackScreen: true });
    await sendWsAndExpectForbidden(audConn.ws, 'stage:update', { operatorNotes: 'pwned' });
    await sendWsAndExpectForbidden(projConn.ws, 'preview:go_live');
    await sendWsAndExpectForbidden(projConn.ws, 'controls:update', { isBlackScreen: true });
    projConn.ws.close();
    audConn.ws.close();

    // Scenario 8: Cross-role stage WS enforcement
    await sendWsAndExpectForbidden(worshipConn.ws, 'stage:handoff_ack');
    await sendWsAndExpectForbidden(worshipConn.ws, 'preview:go_live');
    await sendWsAndExpectForbidden(speakerConn.ws, 'stage:musician_step', { delta: 1 });
    await sendWsAndExpectForbidden(speakerConn.ws, 'stage:musician_cue_mode', { cuePreviewMode: 'nextSection' });
    await sendWsAndExpectForbidden(speakerConn.ws, 'preview:go_live');
    worshipConn.ws.close();

    // Scenario 9: Revoking active stage_speaker QR immediately evicts live WS socket (4003) & blocks reconnect (4001)
    const revRes = await fetch(`${BASE}/api/phase2/qr/${speakerItem.tokenId}/revoke`, {
      method: 'POST',
      headers: auth.headers,
    });
    assert.equal(revRes.status, 200);
    const closed = await speakerConn.closePromise;
    assert.equal(closed.code, 4003, 'Live Stage WS MUST be immediately evicted with 4003 on token revocation');

    const reAttempt = await waitWsRejection(`${WS_BASE}/ws?role=stage&qr=${encodeURIComponent(speakerToken)}`);
    assert.equal(reAttempt, 4001, 'Reconnect with revoked token MUST fail with 4001');
  } finally {
    opConn?.ws.close();
    audConn?.ws.close();
    worshipConn?.ws.close();
    speakerConn?.ws.close();
    projConn?.ws.close();
    // Reissue fresh stage_speaker QR so QR Management Center remains populated with all 3 active types
    await fetch(`${BASE}/api/phase2/qr/regenerate`, {
      method: 'POST',
      headers: auth.headers,
      body: JSON.stringify({ accessType: 'stage_speaker' }),
    }).catch(() => {});
  }
});

test('Phase 2 Security: X-Forwarded-For spoofing CANNOT bypass public interaction rate limit', async () => {
  const auth = await getStudioAuth();
  const createdIds: number[] = [];
  let hitRateLimit = false;
  try {
    for (let i = 0; i < 16; i++) {
      const r = await fetch(`${BASE}/api/phase2/connect/public/interactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `203.0.113.${i + 10}`,
        },
        body: JSON.stringify({ authorLabel: 'SpoofTest', questionText: `__XFF_TEST_${Date.now()}_${i}__` }),
      });
      if (r.status === 201) {
        const j = (await r.json()) as { interaction?: { id: number } };
        if (j.interaction?.id) createdIds.push(j.interaction.id);
      } else if (r.status === 429) {
        hitRateLimit = true;
        break;
      }
    }
    assert.equal(hitRateLimit, true, 'Varying spoofed X-Forwarded-For headers MUST NOT bypass IP rate limit');
  } finally {
    for (const id of createdIds) {
      await fetch(`${BASE}/api/phase2/connect/interactions/${id}`, {
        method: 'DELETE',
        headers: auth.headers,
      }).catch(() => {});
    }
  }
});

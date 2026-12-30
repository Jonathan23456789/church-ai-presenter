// © 2026 Jonathan. All Rights Reserved.
// P2-A Stage Room Isolation — Real HTTP & WebSocket integration tests
import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { WebSocket as WsClient, WebSocketServer, type WebSocket } from 'ws';
import {
  MAIN_SANCTUARY_SLUG,
  ROOM_SLUG_REGEX as SERVER_ROOM_SLUG_REGEX,
  createChurchRoom,
  deleteChurchRoom,
  pushContentToRoom,
  updateChurchRoom,
  validateRoomSocketParam,
} from '../server/ecosystemService';
import { registerEcosystemRoutes } from '../server/ecosystemRoutes';
import { registerPhase2Routes } from '../server/phase2Routes';
import {
  createStagePublication,
  ensurePhase2Schema,
  issueQrAccessToken,
  revokeQrAccessToken,
  validateQrAccessToken,
} from '../server/phase2Service';
import {
  broadcastProjectorCommand,
  broadcastRoomIsolatedEvent,
  broadcastScopedEvent,
  broadcastState,
  broadcastVisualSync,
  evictSocketsByRoomSlug,
  getConnectedSocketsSummary,
  getState,
  navigateSlide,
  registerSocket,
  unregisterSocket,
  updateSocketRoomSyncMode,
} from '../server/presentationState';
import {
  SESSION_COOKIE_NAME,
  createStudioSession,
  revokeStudioSessionToken,
} from '../server/studioSessionService';
import { ROOM_SLUG_REGEX as CLIENT_ROOM_SLUG_REGEX } from '../src/hooks/usePresentationSync';

interface WsEventCollector {
  ws: WsClient;
  messages: Array<Record<string, unknown>>;
  waitFor: (
    predicate: (msg: Record<string, unknown>) => boolean,
    timeoutMs?: number
  ) => Promise<Record<string, unknown>>;
  close: () => Promise<number>;
}

function connectWs(url: string): Promise<WsEventCollector> {
  return new Promise((resolve, reject) => {
    const ws = new WsClient(url);
    const messages: Array<Record<string, unknown>> = [];
    let closedCode: number | null = null;
    const waiters: Array<{
      predicate: (msg: Record<string, unknown>) => boolean;
      resolve: (msg: Record<string, unknown>) => void;
    }> = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      messages.push(msg);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].predicate(msg)) {
          const w = waiters.splice(i, 1)[0];
          w.resolve(msg);
        }
      }
    });
    ws.on('close', (code) => {
      closedCode = code;
    });
    ws.on('open', () => {
      resolve({
        ws,
        messages,
        waitFor(predicate, timeoutMs = 2000) {
          const existing = messages.find(predicate);
          if (existing) return Promise.resolve(existing);
          return new Promise((res, rej) => {
            const timer = setTimeout(
              () => rej(new Error(`Timed out waiting for WS message. Received: ${JSON.stringify(messages)}`)),
              timeoutMs
            );
            waiters.push({
              predicate,
              resolve: (m) => {
                clearTimeout(timer);
                res(m);
              },
            });
          });
        },
        close() {
          if (closedCode !== null) return Promise.resolve(closedCode);
          return new Promise((res) => {
            ws.once('close', (code) => res(code));
            ws.close();
          });
        },
      });
    });
    ws.on('error', reject);
  });
}

function waitWsClose(url: string): Promise<{ code: number; messages: Array<Record<string, unknown>> }> {
  return new Promise((resolve) => {
    const messages: Array<Record<string, unknown>> = [];
    const ws = new WsClient(url);
    ws.on('message', (raw) => {
      try {
        messages.push(JSON.parse(raw.toString()) as Record<string, unknown>);
      } catch {
        // ignore
      }
    });
    ws.on('close', (code) => resolve({ code, messages }));
  });
}

test('P2-A: Client and server ROOM_SLUG_REGEX parity and strict validation', () => {
  assert.equal(CLIENT_ROOM_SLUG_REGEX.source, SERVER_ROOM_SLUG_REGEX.source);
  const arabic = createChurchRoom({ name: 'قاعة الأطفال', slug: 'قاعة-الأطفال', syncMode: 'independent' });
  try {
    assert.equal(validateRoomSocketParam(null).ok, true);
    const okAr = validateRoomSocketParam('قاعة-الأطفال');
    assert.equal(okAr.ok, true);
    for (const bad of ['', '   ', '../main-sanctuary', 'Main-Sanctuary', '-chapel', 'chapel-', 'a'.repeat(49)]) {
      const r = validateRoomSocketParam(bad);
      assert.equal(r.ok, false, `Expected "${bad}" to fail`);
      if (!r.ok) assert.equal(r.code, 'INVALID_ROOM_SLUG');
    }
    const missing = validateRoomSocketParam('does-not-exist-room');
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.code, 'ROOM_NOT_FOUND');
  } finally {
    deleteChurchRoom(arabic.id);
  }
});

test('P2-A: Live WebSocket Stage isolation, QR room binding, syncMode transitions, mutation blocking, and eviction', async () => {
  ensurePhase2Schema();
  const roomA = createChurchRoom({ name: 'Stage Chapel A', slug: 'stage-chapel-a', syncMode: 'independent' });
  const roomB = createChurchRoom({ name: 'Stage Chapel B', slug: 'stage-chapel-b', syncMode: 'independent' });

  const qrMain = issueQrAccessToken({ accessType: 'stage_speaker', roomSlug: MAIN_SANCTUARY_SLUG, label: 'Main Speaker' });
  const qrChapelA = issueQrAccessToken({ accessType: 'stage_worship', roomSlug: roomA.slug, label: 'Chapel A Worship' });

  const srv = http.createServer();
  const wss = new WebSocketServer({ server: srv, path: '/ws' });
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const roleParam = url.searchParams.get('role');
    const roomCheck = validateRoomSocketParam(url.searchParams.get('room'));
    if (!roomCheck.ok) {
      ws.send(JSON.stringify({ type: 'error', code: roomCheck.code, message: roomCheck.reason }));
      ws.close(roomCheck.code === 'ROOM_NOT_FOUND' ? 4004 : 4000, roomCheck.reason);
      return;
    }
    const qrToken = url.searchParams.get('qr') || '';
    let subRole: 'operator' | 'worship_leader' | 'speaker' = 'operator';
    if (roleParam === 'stage' && qrToken) {
      const check = validateQrAccessToken(qrToken, ['stage_worship', 'stage_speaker'], { trackUse: false });
      if (!check.valid || !check.token) {
        ws.close(check.reason === 'scope_mismatch' ? 4003 : 4001, 'Unauthorized Stage QR');
        return;
      }
      const tokenRoom = check.token.room_slug || MAIN_SANCTUARY_SLUG;
      if (tokenRoom !== roomCheck.slug) {
        ws.send(JSON.stringify({ type: 'error', code: 'STAGE_QR_ROOM_MISMATCH', message: 'Stage QR room mismatch' }));
        ws.close(4003, 'Stage QR room mismatch');
        return;
      }
      subRole = check.token.access_type === 'stage_worship' ? 'worship_leader' : 'speaker';
    }
    const meta = registerSocket(ws as unknown as WebSocket, 'stage', 'Stage Test', {
      subRole,
      roomSlug: roomCheck.slug,
      roomSyncMode: roomCheck.syncMode,
    });
    if (roomCheck.slug !== MAIN_SANCTUARY_SLUG && roomCheck.syncMode === 'independent' && roomCheck.state) {
      ws.send(JSON.stringify({ type: 'room:state', room: roomCheck.slug, state: roomCheck.state }));
    }
    ws.on('close', () => unregisterSocket(meta));
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type?: string };
      if (meta.roomSlug !== MAIN_SANCTUARY_SLUG) {
        ws.send(JSON.stringify({ type: 'error', code: 'WS_ROOM_ISOLATED', message: `Blocked ${msg.type}` }));
        return;
      }
      if (msg.type === 'slide:next') navigateSlide(1);
    });
  });

  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const port = (srv.address() as { port: number }).port;
  const baseWs = `ws://127.0.0.1:${port}/ws`;

  let mainStage: WsEventCollector | null = null;
  let chapelAStage: WsEventCollector | null = null;
  let chapelBStage: WsEventCollector | null = null;
  let chapelAReconnected: WsEventCollector | null = null;

  try {
    // 1. Malformed & unknown room upgrade rejections
    assert.equal((await waitWsClose(`${baseWs}?role=stage&room=../evil`)).code, 4000);
    assert.equal((await waitWsClose(`${baseWs}?role=stage&room=`)).code, 4000);
    assert.equal((await waitWsClose(`${baseWs}?role=stage&room=non-existent-stage-room`)).code, 4004);

    // 2. QR token room mismatch rejected with 4003
    const mismatchMain = await waitWsClose(`${baseWs}?role=stage&qr=${encodeURIComponent(qrChapelA.rawToken)}`);
    assert.equal(mismatchMain.code, 4003);
    assert.ok(mismatchMain.messages.some((m) => m.code === 'STAGE_QR_ROOM_MISMATCH'));

    const mismatchRoomB = await waitWsClose(
      `${baseWs}?role=stage&room=${roomB.slug}&qr=${encodeURIComponent(qrChapelA.rawToken)}`
    );
    assert.equal(mismatchRoomB.code, 4003);
    assert.ok(mismatchRoomB.messages.some((m) => m.code === 'STAGE_QR_ROOM_MISMATCH'));

    // 3. Connect Main Sanctuary Stage + Independent Secondary Room Stages A & B
    mainStage = await connectWs(`${baseWs}?role=stage&qr=${encodeURIComponent(qrMain.rawToken)}`);
    chapelAStage = await connectWs(
      `${baseWs}?role=stage&room=${roomA.slug}&qr=${encodeURIComponent(qrChapelA.rawToken)}`
    );
    chapelBStage = await connectWs(`${baseWs}?role=stage&room=${roomB.slug}`);

    await mainStage.waitFor((m) => m.type === 'state:sync');
    await chapelAStage.waitFor((m) => m.type === 'room:state' && m.room === roomA.slug);
    await chapelBStage.waitFor((m) => m.type === 'room:state' && m.room === roomB.slug);

    // Independent rooms MUST NOT receive Main Sanctuary state:sync on connect
    assert.equal(chapelAStage.messages.some((m) => m.type === 'state:sync'), false);
    assert.equal(chapelBStage.messages.some((m) => m.type === 'state:sync'), false);

    mainStage.messages.length = 0;
    chapelAStage.messages.length = 0;
    chapelBStage.messages.length = 0;

    // 4. Main Sanctuary broadcasts MUST NOT leak to independent secondary Stage clients
    broadcastState();
    broadcastScopedEvent('stage:publications_updated', { id: 99 }, ['stage']);
    broadcastScopedEvent('stage:handoff_updated', { handoff: { toSpeaker: 'Main Only' } }, ['stage']);
    broadcastProjectorCommand('fullscreen');
    broadcastVisualSync({ calibration: { marginPct: 5 } });

    await mainStage.waitFor((m) => m.type === 'visual:sync');
    await new Promise((r) => setTimeout(r, 40));

    assert.ok(mainStage.messages.some((m) => m.type === 'state:sync'));
    assert.ok(mainStage.messages.some((m) => m.type === 'stage:publications_updated'));
    assert.ok(mainStage.messages.some((m) => m.type === 'stage:handoff_updated'));
    assert.equal(chapelAStage.messages.length, 0);
    assert.equal(chapelBStage.messages.length, 0);

    // 5. Secondary-room push reaches ONLY that room; never Main Sanctuary or room B
    mainStage.messages.length = 0;
    chapelAStage.messages.length = 0;
    chapelBStage.messages.length = 0;
    const pushed = pushContentToRoom(roomA.slug, {
      activeTitle: 'Chapel A Exclusive',
      isPresenting: true,
      slides: [{ id: 'sa1', itemType: 'custom', title: 'Chapel A', body: 'Chapel A Stage Slide', direction: 'ltr' }],
    });
    assert.ok(pushed);
    assert.equal(broadcastRoomIsolatedEvent(roomA.slug, 'room:state', pushed.state), 1);
    const receivedRoomState = await chapelAStage.waitFor((m) => m.type === 'room:state' && m.room === roomA.slug);
    assert.equal((receivedRoomState.state as { activeTitle?: string }).activeTitle, 'Chapel A Exclusive');
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(mainStage.messages.length, 0);
    assert.equal(chapelBStage.messages.length, 0);

    // 6. Secondary-room Stage mutations are blocked with WS_ROOM_ISOLATED
    const mainIdxBefore = getState().currentSlideIndex;
    for (const cmd of [
      'slide:next',
      'slide:prev',
      'stage:timer',
      'stage:update',
      'stage:handoff_ack',
      'stage:musician_step',
      'stage:musician_cue_mode',
    ]) {
      chapelAStage.messages.length = 0;
      chapelAStage.ws.send(JSON.stringify({ type: cmd, payload: {} }));
      const err = await chapelAStage.waitFor((m) => m.type === 'error');
      assert.equal(err.code, 'WS_ROOM_ISOLATED', `Expected WS_ROOM_ISOLATED for ${cmd}`);
    }
    assert.equal(getState().currentSlideIndex, mainIdxBefore);

    // 7. Toggle independent -> mirror_primary: immediate room:sync_mode + stage-safe state:sync (no pairingCode/remotes)
    chapelAStage.messages.length = 0;
    updateChurchRoom(roomA.id, { syncMode: 'mirror_primary' });
    updateSocketRoomSyncMode(roomA.slug, 'mirror_primary', pushed.state);

    const mirrorModeMsg = await chapelAStage.waitFor((m) => m.type === 'room:sync_mode');
    assert.equal(mirrorModeMsg.syncMode, 'mirror_primary');
    const mirroredSyncMsg = await chapelAStage.waitFor((m) => m.type === 'state:sync');
    const mirroredState = mirroredSyncMsg.state as { pairingCode?: string; connectedRemotes?: unknown[] };
    assert.equal(mirroredState.pairingCode, '');
    assert.deepEqual(mirroredState.connectedRemotes, []);

    // Even in mirror_primary, secondary Stage CANNOT mutate Main Sanctuary
    chapelAStage.messages.length = 0;
    chapelAStage.ws.send(JSON.stringify({ type: 'slide:next' }));
    const mirrorBlocked = await chapelAStage.waitFor((m) => m.type === 'error');
    assert.equal(mirrorBlocked.code, 'WS_ROOM_ISOLATED');

    // 8. Toggle mirror_primary -> independent: immediate room:sync_mode WITH isolated room state, and stops Main broadcasts
    chapelAStage.messages.length = 0;
    updateChurchRoom(roomA.id, { syncMode: 'independent' });
    updateSocketRoomSyncMode(roomA.slug, 'independent', pushed.state);
    const indepModeMsg = await chapelAStage.waitFor((m) => m.type === 'room:sync_mode');
    assert.equal(indepModeMsg.syncMode, 'independent');
    assert.equal((indepModeMsg.state as { activeTitle?: string })?.activeTitle, 'Chapel A Exclusive');

    chapelAStage.messages.length = 0;
    broadcastState();
    broadcastVisualSync({ calibration: { marginPct: 12 } });
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(chapelAStage.messages.length, 0);

    // 9. Disconnect & reconnect preserves isolated room identity
    await chapelAStage.close();
    chapelAStage = null;
    chapelAReconnected = await connectWs(
      `${baseWs}?role=stage&room=${roomA.slug}&qr=${encodeURIComponent(qrChapelA.rawToken)}`
    );
    await chapelAReconnected.waitFor((m) => m.type === 'room:state' && m.room === roomA.slug);
    assert.equal(getConnectedSocketsSummary().byRoom[roomA.slug], 1);

    // 10. Room eviction closes only target room's socket with 4004; Main Sanctuary remains open
    const closedPromise = new Promise<number>((res) => chapelAReconnected!.ws.once('close', (c) => res(c)));
    const evictedCount = evictSocketsByRoomSlug(roomA.slug, 'Room deleted');
    assert.equal(evictedCount, 1);
    assert.equal(await closedPromise, 4004);
    chapelAReconnected = null;
    assert.equal(mainStage.ws.readyState, 1);
  } finally {
    if (mainStage) await mainStage.close();
    if (chapelAStage) await chapelAStage.close();
    if (chapelBStage) await chapelBStage.close();
    if (chapelAReconnected) await chapelAReconnected.close();
    wss.close();
    srv.closeAllConnections?.();
    srv.close();
    revokeQrAccessToken(qrMain.row.id);
    revokeQrAccessToken(qrChapelA.row.id);
    deleteChurchRoom(roomA.id);
    deleteChurchRoom(roomB.id);
  }
});

test('P2-A: HTTP Stage & Room endpoints enforce strict slug validation, viewer denial, QR room binding, and secondary-room isolation', async () => {
  ensurePhase2Schema();
  const roomA = createChurchRoom({ name: 'API Chapel A', slug: 'api-chapel-a', syncMode: 'independent' });
  const roomB = createChurchRoom({ name: 'API Chapel B', slug: 'api-chapel-b', syncMode: 'independent' });
  const pub = createStagePublication({ title: 'Main Secret Briefing', body: 'Only Main Sanctuary', status: 'published' });
  const qrChapelA = issueQrAccessToken({ accessType: 'stage_speaker', roomSlug: roomA.slug, label: 'API Chapel A Speaker' });

  const director = createStudioSession({ role: 'director' });
  const viewer = createStudioSession({ role: 'viewer' });

  const syncModeEvents: Array<{ slug: string; syncMode: string; hasState: boolean }> = [];
  const deletedRooms: string[] = [];

  const app = express();
  app.use(express.json());
  registerEcosystemRoutes(app, {
    getConnectedClientsSummary: () => getConnectedSocketsSummary(),
    broadcastRoomState: (slug, payload) => {
      broadcastRoomIsolatedEvent(slug, 'room:state', payload);
    },
    onRoomSyncModeChanged: (slug, syncMode, roomState) => {
      syncModeEvents.push({ slug, syncMode, hasState: Boolean(roomState) });
      updateSocketRoomSyncMode(slug, syncMode, roomState);
    },
    onRoomDeleted: (slug) => {
      deletedRooms.push(slug);
      evictSocketsByRoomSlug(slug, 'Room deleted');
    },
  });
  registerPhase2Routes(app, { getConnectedClientsSummary: () => getConnectedSocketsSummary() });

  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const baseUrl = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;

  const directorHeaders = {
    Cookie: `${SESSION_COOKIE_NAME}=${director.rawToken}`,
    'x-studio-csrf': director.session.csrfToken,
    'Content-Type': 'application/json',
  };
  const viewerHeaders = {
    Cookie: `${SESSION_COOKIE_NAME}=${viewer.rawToken}`,
    'x-studio-csrf': viewer.session.csrfToken,
    'Content-Type': 'application/json',
  };

  try {
    // 1. Strict slug validation on /api/rooms/:slug/state (no silent fallback to main-sanctuary)
    const malformedRes = await fetch(`${baseUrl}/api/rooms/${encodeURIComponent('../main-sanctuary')}/state`);
    assert.equal(malformedRes.status, 400);
    const notFoundRes = await fetch(`${baseUrl}/api/rooms/unknown-room-404/state`);
    assert.equal(notFoundRes.status, 404);
    const validRes = await fetch(`${baseUrl}/api/rooms/${roomA.slug}/state`);
    assert.equal(validRes.status, 200);
    const validBody = (await validRes.json()) as { mirroredFromPrimary: boolean; room: { slug: string } };
    assert.equal(validBody.mirroredFromPrimary, false);
    assert.equal(validBody.room.slug, roomA.slug);

    // 2. Viewer session denied on private Stage read/write routes
    assert.equal(
      (await fetch(`${baseUrl}/api/phase2/stage/publications`, { headers: viewerHeaders })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/phase2/stage/handoff/status`, { headers: viewerHeaders })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/phase2/stage/handoff/ack`, { method: 'POST', headers: viewerHeaders })).status,
      403
    );

    // 3. Secondary room does NOT leak Main Sanctuary Stage publications or handoff status
    const secPubRes = await fetch(`${baseUrl}/api/phase2/stage/publications?room=${roomA.slug}`, {
      headers: directorHeaders,
    });
    assert.equal(secPubRes.status, 200);
    const secPubJson = (await secPubRes.json()) as { roomIsolated: boolean; publications: unknown[] };
    assert.equal(secPubJson.roomIsolated, true);
    assert.equal(secPubJson.publications.length, 0);

    const secHandoffRes = await fetch(`${baseUrl}/api/phase2/stage/handoff/status?room=${roomA.slug}`, {
      headers: directorHeaders,
    });
    assert.equal(secHandoffRes.status, 200);
    const secHandoffJson = (await secHandoffRes.json()) as { roomIsolated: boolean; handoff: unknown };
    assert.equal(secHandoffJson.roomIsolated, true);
    assert.equal(secHandoffJson.handoff, null);

    // 4. Secondary room cannot ack Main Sanctuary handoff (query, header, body, or scoped QR token)
    const isolatedAckRequests: Array<{ url: string; headers: Record<string, string>; body: string }> = [
      { url: `${baseUrl}/api/phase2/stage/handoff/ack?room=${roomA.slug}`, headers: directorHeaders, body: '{}' },
      {
        url: `${baseUrl}/api/phase2/stage/handoff/ack`,
        headers: { ...directorHeaders, 'x-room-slug': roomA.slug },
        body: '{}',
      },
      {
        url: `${baseUrl}/api/phase2/stage/handoff/ack`,
        headers: directorHeaders,
        body: JSON.stringify({ roomSlug: roomA.slug }),
      },
      {
        url: `${baseUrl}/api/phase2/stage/handoff/ack`,
        headers: { 'x-stage-qr-token': qrChapelA.rawToken, 'Content-Type': 'application/json' },
        body: '{}',
      },
    ];
    for (const reqInit of isolatedAckRequests) {
      const r = await fetch(reqInit.url, { method: 'POST', headers: reqInit.headers, body: reqInit.body });
      assert.equal(r.status, 403);
      const j = (await r.json()) as { code?: string };
      assert.equal(j.code, 'STAGE_ROOM_ISOLATED');
    }

    // 5. QR room mismatch denied on GET /api/phase2/stage/publications
    const qrMismatchRes = await fetch(`${baseUrl}/api/phase2/stage/publications?room=${roomB.slug}`, {
      headers: { 'x-stage-qr-token': qrChapelA.rawToken },
    });
    assert.equal(qrMismatchRes.status, 403);
    assert.equal(((await qrMismatchRes.json()) as { code?: string }).code, 'STAGE_QR_ROOM_MISMATCH');

    // 6. PUT /api/rooms/:id forwards updated room state on syncMode change; DELETE invokes eviction hook
    const putMirror = await fetch(`${baseUrl}/api/rooms/${roomA.id}`, {
      method: 'PUT',
      headers: directorHeaders,
      body: JSON.stringify({ syncMode: 'mirror_primary' }),
    });
    assert.equal(putMirror.status, 200);
    const putIndep = await fetch(`${baseUrl}/api/rooms/${roomA.id}`, {
      method: 'PUT',
      headers: directorHeaders,
      body: JSON.stringify({ syncMode: 'independent' }),
    });
    assert.equal(putIndep.status, 200);
    assert.equal(syncModeEvents.length, 2);
    assert.equal(syncModeEvents[1].syncMode, 'independent');
    assert.equal(syncModeEvents[1].hasState, true);

    const delRes = await fetch(`${baseUrl}/api/rooms/${roomB.id}`, {
      method: 'DELETE',
      headers: directorHeaders,
    });
    assert.equal(delRes.status, 200);
    assert.deepEqual(deletedRooms, [roomB.slug]);

    // Clean reference to created pub
    assert.ok(pub.id > 0);
  } finally {
    revokeStudioSessionToken(director.rawToken);
    revokeStudioSessionToken(viewer.rawToken);
    revokeQrAccessToken(qrChapelA.row.id);
    deleteChurchRoom(roomA.id);
    srv.closeAllConnections?.();
    srv.close();
  }
});

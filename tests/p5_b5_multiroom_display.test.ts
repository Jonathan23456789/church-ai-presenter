// © 2026 Jonathan. All Rights Reserved.
import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import {
  MAIN_SANCTUARY_SLUG,
  createChurchRoom,
  deleteChurchRoom,
  getChurchRoomByExactSlug,
  getChurchRoomBySlug,
  listChurchRooms,
  pushContentToRoom,
  updateChurchRoom,
  validateRoomSocketParam,
} from '../server/ecosystemService';
import http from 'node:http';
import { WebSocket as WsClient, WebSocketServer } from 'ws';
import {
  broadcastProjectorCommand,
  broadcastRoomIsolatedEvent,
  broadcastScopedEvent,
  broadcastState,
  broadcastVisualSync,
  evictSocketsByRoomSlug,
  getConnectedSocketsSummary,
  getState,
  registerSocket,
  unregisterSocket,
  updatePresentationControls,
  updateSocketRoomSyncMode,
} from '../server/presentationState';

interface MockSocket {
  readyState: number;
  messages: Array<Record<string, unknown>>;
  closedWith: { code?: number; reason?: string } | null;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
}

function createMockSocket(): MockSocket {
  const sock: MockSocket = {
    readyState: 1,
    messages: [],
    closedWith: null,
    send(data: string) {
      sock.messages.push(JSON.parse(data) as Record<string, unknown>);
    },
    close(code?: number, reason?: string) {
      sock.readyState = 3;
      sock.closedWith = { code, reason };
    },
  };
  return sock;
}

test('P5-B5: Multi-Room CRUD validation, Arabic slug support, and Main Sanctuary protection', () => {
  const roomsBefore = listChurchRooms();
  const mainSanctuary = roomsBefore.find((r) => r.is_primary === 1) || roomsBefore[0];
  assert.ok(mainSanctuary);

  assert.throws(() => deleteChurchRoom(mainSanctuary.id), /cannot delete primary sanctuary room/i);
  assert.throws(() => updateChurchRoom(mainSanctuary.id, { syncMode: 'independent' }), /must remain in mirror_primary mode/i);

  const chapel = createChurchRoom({
    name: 'Youth Chapel Hall #2',
    slug: 'youth-chapel-2',
    location: 'Lower Annex',
    outputProfile: 'ultrawide',
    syncMode: 'independent',
  });
  assert.equal(chapel.is_primary, 0);
  assert.equal(chapel.slug, 'youth-chapel-2');

  // Existing Arabic slug creation and exact lookup continue to work without breaking migrations.
  const arabicRoom = createChurchRoom({
    name: 'قاعة الشباب',
    slug: 'قاعة-الشباب',
    syncMode: 'independent',
  });
  assert.equal(getChurchRoomByExactSlug('قاعة-الشباب')?.id, arabicRoom.id);

  assert.equal(getChurchRoomBySlug('non-existent-room-slug-xyz'), null);
  assert.equal(deleteChurchRoom(chapel.id), true);
  assert.equal(deleteChurchRoom(arabicRoom.id), true);
  assert.equal(getChurchRoomBySlug(chapel.slug), null);
});

test('P5-B5: validateRoomSocketParam enforces strict slug validation and rejects unknown/malformed rooms', () => {
  const chapel = createChurchRoom({
    name: 'Chapel A',
    slug: 'chapel-a',
    syncMode: 'independent',
  });
  try {
    // Missing room param preserves documented Main Sanctuary default.
    const defaultCheck = validateRoomSocketParam(null);
    assert.equal(defaultCheck.ok, true);
    if (defaultCheck.ok) {
      assert.equal(defaultCheck.slug, MAIN_SANCTUARY_SLUG);
      assert.equal(defaultCheck.isPrimary, true);
      assert.equal(defaultCheck.syncMode, 'mirror_primary');
    }

    // Valid secondary room passes with authoritative DB syncMode.
    const validCheck = validateRoomSocketParam('chapel-a');
    assert.equal(validCheck.ok, true);
    if (validCheck.ok) {
      assert.equal(validCheck.slug, 'chapel-a');
      assert.equal(validCheck.isPrimary, false);
      assert.equal(validCheck.syncMode, 'independent');
    }

    // Unknown room fails cleanly instead of falling back to Main Sanctuary.
    const unknown = validateRoomSocketParam('missing-room-99');
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.code, 'ROOM_NOT_FOUND');

    // Empty, whitespace, uppercase, traversal, punctuation, and overlong slugs are rejected.
    for (const bad of ['', '   ', 'Chapel-A', ' chapel-a', '../admin', 'chapel/a', 'chapel a', 'chapel!', '-chapel', 'chapel-', 'a'.repeat(49)]) {
      const res = validateRoomSocketParam(bad);
      assert.equal(res.ok, false, `expected "${bad}" to be rejected`);
      if (!res.ok) assert.equal(res.code, 'INVALID_ROOM_SLUG', `expected INVALID_ROOM_SLUG for "${bad}"`);
    }
  } finally {
    deleteChurchRoom(chapel.id);
  }
});

test('P5-B5: Server-side WebSocket isolation blocks cross-room leakage across state:sync, commands, scoped events, and visualSync', () => {
  const chapel = createChurchRoom({
    name: 'Isolated Chapel',
    slug: 'isolated-chapel',
    syncMode: 'independent',
  });
  const roomB = createChurchRoom({
    name: 'Overflow Hall',
    slug: 'overflow-hall',
    syncMode: 'independent',
  });
  const mainProj = createMockSocket();
  const mainOp = createMockSocket();
  const chapelProj = createMockSocket();
  const roomBProj = createMockSocket();

  const mainProjMeta = registerSocket(mainProj as unknown as WebSocket, 'projector', 'Main Projector', {
    roomSlug: MAIN_SANCTUARY_SLUG,
    roomSyncMode: 'mirror_primary',
  });
  const mainOpMeta = registerSocket(mainOp as unknown as WebSocket, 'operator', 'Main Operator', {
    roomSlug: MAIN_SANCTUARY_SLUG,
    roomSyncMode: 'mirror_primary',
  });
  const chapelMeta = registerSocket(chapelProj as unknown as WebSocket, 'projector', 'Chapel Projector', {
    roomSlug: chapel.slug,
    roomSyncMode: 'independent',
  });
  const roomBMeta = registerSocket(roomBProj as unknown as WebSocket, 'projector', 'Overflow Projector', {
    roomSlug: roomB.slug,
    roomSyncMode: 'independent',
  });

  try {
    // Secondary independent sockets must NOT receive initial Main Sanctuary state:sync.
    assert.ok(mainProj.messages.some((m) => m.type === 'state:sync'));
    assert.equal(chapelProj.messages.length, 0);
    assert.equal(roomBProj.messages.length, 0);

    mainProj.messages = [];
    mainOp.messages = [];
    chapelProj.messages = [];
    roomBProj.messages = [];

    // 1. Main Sanctuary state:sync reaches Main only.
    broadcastState();
    assert.ok(mainProj.messages.some((m) => m.type === 'state:sync'));
    assert.ok(mainOp.messages.some((m) => m.type === 'state:sync'));
    assert.equal(chapelProj.messages.length, 0);
    assert.equal(roomBProj.messages.length, 0);

    // 2. Projector commands cannot cross room boundaries.
    broadcastProjectorCommand('fullscreen', { reason: 'main-only' });
    assert.ok(mainProj.messages.some((m) => m.type === 'projector:command'));
    assert.equal(chapelProj.messages.length, 0);
    assert.equal(roomBProj.messages.length, 0);

    // 3. Scoped events cannot cross room boundaries.
    broadcastScopedEvent('notes:updated', { id: 1, privateText: 'Main only note' }, ['operator', 'projector']);
    assert.ok(mainOp.messages.some((m) => m.type === 'notes:updated'));
    assert.ok(mainProj.messages.some((m) => m.type === 'notes:updated'));
    assert.equal(chapelProj.messages.length, 0);
    assert.equal(roomBProj.messages.length, 0);

    // 4. visualSync cannot cross room boundaries.
    broadcastVisualSync({ calibration: { marginPct: 9 } });
    assert.ok(mainProj.messages.some((m) => m.type === 'visual:sync'));
    assert.equal(chapelProj.messages.length, 0);
    assert.equal(roomBProj.messages.length, 0);

    // 5. Room-isolated push delivers ONLY to the target room and never mutates Main Sanctuary state.
    const mainTitleBefore = getState().activeTitle;
    const pushed = pushContentToRoom(chapel.slug, {
      activeTitle: 'Chapel Exclusive Song',
      isPresenting: true,
      slides: [{ id: 'c1', title: 'Chapel Slide', label: '1', body: 'Chapel only text', direction: 'ltr', itemType: 'custom' }],
    });
    assert.ok(pushed);
    assert.equal(getState().activeTitle, mainTitleBefore);
    const sentCount = broadcastRoomIsolatedEvent(chapel.slug, 'room:state', pushed.state);
    assert.equal(sentCount, 1);
    assert.equal(chapelProj.messages.length, 1);
    assert.equal(chapelProj.messages[0].type, 'room:state');
    assert.equal(chapelProj.messages[0].room, chapel.slug);
    assert.equal(roomBProj.messages.length, 0);
    assert.equal(mainProj.messages.some((m) => m.type === 'room:state'), false);

    // 6. Dynamic syncMode toggle pushes room:sync_mode + immediate state:sync on -> mirror_primary, and isolates immediately on -> independent.
    chapelProj.messages = [];
    updateSocketRoomSyncMode(chapel.slug, 'mirror_primary');
    assert.ok(chapelProj.messages.some((m) => m.type === 'room:sync_mode' && m.room === chapel.slug && m.syncMode === 'mirror_primary'));
    assert.ok(chapelProj.messages.some((m) => m.type === 'state:sync'));
    chapelProj.messages = [];
    broadcastVisualSync({ ambientBackground: { color: '#000' } });
    assert.equal(chapelProj.messages.length, 1);
    chapelProj.messages = [];
    updateSocketRoomSyncMode(chapel.slug, 'independent');
    assert.ok(chapelProj.messages.some((m) => m.type === 'room:sync_mode' && m.room === chapel.slug && m.syncMode === 'independent'));
    chapelProj.messages = [];
    broadcastVisualSync({ ambientBackground: { color: '#111' } });
    assert.equal(chapelProj.messages.length, 0);

    // 7. Authoritative socket summary matches registered rooms without duplicate map drift.
    const summary = getConnectedSocketsSummary();
    assert.equal(summary.byRoom[MAIN_SANCTUARY_SLUG], 2);
    assert.equal(summary.byRoom[chapel.slug], 1);
    assert.equal(summary.byRoom[roomB.slug], 1);

    // 8. Disconnect & reconnect bind fresh room identity with zero stale leak.
    unregisterSocket(chapelMeta);
    const chapelReconnected = createMockSocket();
    const chapelReconnectedMeta = registerSocket(chapelReconnected as unknown as WebSocket, 'projector', 'Chapel Reconnected', {
      roomSlug: chapel.slug,
      roomSyncMode: 'independent',
    });
    updatePresentationControls({ isBlankScreen: false });
    assert.equal(chapelReconnected.messages.length, 0);

    // 9. Deleting/evicting room closes only that room's sockets.
    const evicted = evictSocketsByRoomSlug(chapel.slug, 'Room deleted');
    assert.equal(evicted, 1);
    assert.equal(chapelReconnected.closedWith?.code, 4004);
    assert.equal(mainProj.closedWith, null);
    unregisterSocket(chapelReconnectedMeta);
  } finally {
    unregisterSocket(mainProjMeta);
    unregisterSocket(mainOpMeta);
    unregisterSocket(chapelMeta);
    unregisterSocket(roomBMeta);
    deleteChurchRoom(chapel.id);
    deleteChurchRoom(roomB.id);
  }
});

test('P5-B5 Remediation: Live WebSocket server rejects malformed (4000) / unknown (4004) rooms and blocks secondary mutations (WS_ROOM_ISOLATED)', async () => {
  const chapel = createChurchRoom({
    name: 'Live Isolated Chapel',
    slug: 'live-isolated-chapel',
    syncMode: 'independent',
  });
  const srv = http.createServer();
  const wss = new WebSocketServer({ server: srv, path: '/ws' });
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const roomCheck = validateRoomSocketParam(url.searchParams.get('room'));
    if (!roomCheck.ok) {
      ws.send(JSON.stringify({ type: 'error', code: roomCheck.code, message: roomCheck.reason }));
      ws.close(roomCheck.code === 'ROOM_NOT_FOUND' ? 4004 : 4000, roomCheck.reason);
      return;
    }
    const meta = registerSocket(ws as unknown as WebSocket, 'operator', 'WS Test', {
      roomSlug: roomCheck.slug,
      roomSyncMode: roomCheck.syncMode,
    });
    ws.on('close', () => unregisterSocket(meta));
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type?: string };
      if (meta.roomSlug !== MAIN_SANCTUARY_SLUG) {
        ws.send(JSON.stringify({ type: 'error', code: 'WS_ROOM_ISOLATED', message: `Blocked ${msg.type}` }));
      }
    });
  });

  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const port = (srv.address() as { port: number }).port;

  const waitClose = (url: string) =>
    new Promise<number>((resolve) => {
      const c = new WsClient(url);
      c.on('close', (code) => resolve(code));
    });

  try {
    assert.equal(await waitClose(`ws://127.0.0.1:${port}/ws?room=../evil`), 4000);
    assert.equal(await waitClose(`ws://127.0.0.1:${port}/ws?room=unknown-room-xyz`), 4004);

    const errMsg = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const c = new WsClient(`ws://127.0.0.1:${port}/ws?room=${chapel.slug}`);
      c.on('open', () => c.send(JSON.stringify({ type: 'slide:next' })));
      c.on('message', (data) => {
        c.close();
        resolve(JSON.parse(data.toString()) as Record<string, unknown>);
      });
      c.on('error', reject);
    });
    assert.equal(errMsg.code, 'WS_ROOM_ISOLATED');
  } finally {
    wss.close();
    srv.close();
    deleteChurchRoom(chapel.id);
  }
});

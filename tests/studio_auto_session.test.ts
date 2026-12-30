// © 2026 Jonathan. All Rights Reserved.
// Comprehensive automated tests for Churchly's automatic server-issued HttpOnly session system.
// Verifies zero login/PIN UX while enforcing strict server-side authentication, CSRF, Origin checks,
// session rotation/revocation/expiry, role integrity, and WebSocket authorization.
import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import WebSocket from 'ws';
import {
  SESSION_COOKIE_NAME,
  CSRF_HEADER_NAME,
  createStudioSession,
  validateStudioSessionToken,
  rotateStudioSession,
  revokeStudioSessionToken,
  expireStudioSessionForTest,
  sanitizeSessionResponse,
  isTrustedBootstrapRequest,
  isSameOriginOrTrustedLocal,
  resolveAutoBootstrapPolicy,
} from '../server/studioSessionService';
import { checkBroadcastPermission } from '../server/studioService';

let BASE_URL = process.env.CHURCHLY_TEST_URL || '';
let WS_BASE = BASE_URL ? BASE_URL.replace(/^http/, 'ws') : '';
let isolatedServer: ChildProcess | null = null;
let isolatedServerTmpDir: string | null = null;

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to get free port')));
        return;
      }
      const p = addr.port;
      srv.close((err) => (err ? reject(err) : resolve(p)));
    });
    srv.on('error', reject);
  });
}

test.before(async () => {
  if (BASE_URL) return;
  const port = await getFreePort();
  isolatedServerTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-session-http-'));
  const httpDbPath = path.join(isolatedServerTmpDir, 'isolated_http.db');
  const verifiedBackup = path.resolve(
    process.cwd(),
    'data',
    'backups',
    'churchly_full_verified_2026-12-28.sqlite'
  );
  if (fs.existsSync(verifiedBackup)) {
    fs.copyFileSync(verifiedBackup, httpDbPath);
  }
  const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
  isolatedServer = spawn(tsxBin, ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      CHURCHLY_DB_PATH: httpDbPath,
      CHURCHLY_REFERENCE_DB_PATH: path.resolve(process.cwd(), 'data', 'reference', 'churchly_reference.db'),
      CHURCHLY_REFERENCE_MANIFEST_PATH: path.resolve(process.cwd(), 'data', 'reference', 'churchly_reference.manifest.json'),
      CHURCHLY_STRICT_REFERENCE_DB: '1',
      CHURCHLY_ENFORCE_BOOT_PROTECTION: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  isolatedServer.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });
  BASE_URL = `http://127.0.0.1:${port}`;
  WS_BASE = `ws://127.0.0.1:${port}`;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (isolatedServer.exitCode !== null) {
      throw new Error(`Isolated test server exited early (${isolatedServer.exitCode}): ${stderr}`);
    }
    try {
      const r = await fetch(`${BASE_URL}/api/health`);
      if (r.status === 200 || r.status === 503) return;
    } catch {
      // still starting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for isolated studio_auto_session test server: ${stderr}`);
});

test.after(async () => {
  if (isolatedServer && isolatedServer.exitCode === null) {
    isolatedServer.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          isolatedServer?.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve();
      }, 3000);
      isolatedServer?.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  if (isolatedServerTmpDir) {
    fs.rmSync(isolatedServerTmpDir, { recursive: true, force: true });
  }
});

function extractCookieValue(setCookieHeader: string | null, name: string): string | null {
  if (!setCookieHeader) return null;
  const parts = setCookieHeader.split(';').map((p) => p.trim());
  const pair = parts.find((p) => p.startsWith(`${name}=`));
  if (!pair) return null;
  return pair.slice(name.length + 1);
}

async function bootstrapSession() {
  const res = await fetch(`${BASE_URL}/api/studio/session`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  assert.equal(res.status, 200);
  const setCookie = res.headers.get('set-cookie');
  assert.ok(setCookie, 'Expected Set-Cookie header on automatic session bootstrap');
  assert.match(setCookie, /HttpOnly/i, 'Session cookie must be HttpOnly');
  assert.match(setCookie, new RegExp(`^${SESSION_COOKIE_NAME}=`), 'Expected churchly_session cookie');
  const cookieVal = extractCookieValue(setCookie, SESSION_COOKIE_NAME);
  assert.ok(cookieVal && cookieVal.length >= 20, 'Expected cryptographically random session token');
  const body = (await res.json()) as {
    authenticated: boolean;
    role: string;
    actorName: string;
    csrfToken: string;
    expiresAt: number;
    sessionIssuedBy: string;
  };
  assert.equal(body.authenticated, true);
  assert.equal(body.sessionIssuedBy, 'server');
  assert.ok(body.csrfToken && body.csrfToken.length >= 20);
  assert.ok(!JSON.stringify(body).includes(cookieVal), 'Raw session token must NEVER be leaked in JSON');
  return {
    cookieHeader: `${SESSION_COOKIE_NAME}=${cookieVal}`,
    cookieVal,
    csrfToken: body.csrfToken,
    role: body.role,
    setCookie,
    body,
  };
}

test('Unit: session lifecycle (creation, hashing, expiry, rotation, revocation, origin guards)', () => {
  const created = createStudioSession({ role: 'director', actorName: 'Unit Operator', userAgent: 'test-agent' });
  assert.ok(created.rawToken.length >= 32);
  assert.notEqual(created.session.idHash, created.rawToken, 'Server must store only SHA-256 hash of session ID');
  assert.equal(created.session.idHash.length, 64);

  const sanitized = sanitizeSessionResponse(created.session);
  assert.ok(!JSON.stringify(sanitized).includes(created.rawToken), 'Sanitized response must omit raw token');
  assert.ok(!('idHash' in sanitized), 'Sanitized response must omit idHash');

  const valid = validateStudioSessionToken(created.rawToken);
  assert.ok(valid);
  assert.equal(valid.role, 'director');

  // Forged token fails
  assert.equal(validateStudioSessionToken('forged_token_abcdefghijklmnopqrstuvwxyz123456'), null);

  // Expiry fails cleanly
  assert.equal(expireStudioSessionForTest(created.rawToken), true);
  assert.equal(validateStudioSessionToken(created.rawToken), null);

  // Rotation invalidates old token & preserves role
  const s2 = createStudioSession({ role: 'operator', actorName: 'Rotator' });
  const rotated = rotateStudioSession(s2.rawToken, 'test-agent');
  assert.ok(rotated);
  assert.notEqual(rotated.rawToken, s2.rawToken);
  assert.equal(validateStudioSessionToken(s2.rawToken), null, 'Old rotated token must be invalidated');
  assert.equal(validateStudioSessionToken(rotated.rawToken)?.role, 'operator');

  // Revocation invalidates token immediately
  assert.equal(revokeStudioSessionToken(rotated.rawToken), true);
  assert.equal(validateStudioSessionToken(rotated.rawToken), null);

  // Viewer-role server session cannot control broadcast or manage permissions
  const viewerSession = createStudioSession({ role: 'viewer', actorName: 'Read Only Viewer' });
  assert.equal(checkBroadcastPermission(viewerSession.session.role, 'control_broadcast').allowed, false);
  assert.equal(checkBroadcastPermission(viewerSession.session.role, 'manage_permissions').allowed, false);
  assert.equal(checkBroadcastPermission(viewerSession.session.role, 'manage_recordings').allowed, false);
  revokeStudioSessionToken(viewerSession.rawToken);

  // Cross-origin bootstrap & mutation guards
  const evilBootstrapReq = {
    headers: {
      host: '127.0.0.1:3000',
      origin: 'https://evil.example',
      'sec-fetch-site': 'cross-site',
      'sec-fetch-dest': 'empty',
    },
    socket: { remoteAddress: '203.0.113.9' },
  } as any;
  assert.equal(isTrustedBootstrapRequest(evilBootstrapReq, 'api'), false);
  assert.equal(isTrustedBootstrapRequest(evilBootstrapReq, 'document'), false);
  assert.equal(isSameOriginOrTrustedLocal(evilBootstrapReq), false);

  // Spoofed Host: localhost / X-Forwarded-Host: localhost from non-loopback socket MUST fail
  const spoofedHostReq = {
    headers: {
      host: 'localhost:3000',
      'x-forwarded-host': 'localhost:3000',
    },
    socket: { remoteAddress: '203.0.113.9' },
  } as any;
  assert.equal(isTrustedBootstrapRequest(spoofedHostReq, 'api'), false);
  assert.equal(isTrustedBootstrapRequest(spoofedHostReq, 'document'), false);

  // Headerless external request proxied through loopback with X-Forwarded-For MUST fail API bootstrap
  const proxiedHeaderlessReq = {
    headers: {
      host: 'ais-pre.example.run.app',
      'x-forwarded-for': '203.0.113.9',
    },
    socket: { remoteAddress: '127.0.0.1' },
  } as any;
  assert.equal(isTrustedBootstrapRequest(proxiedHeaderlessReq, 'api'), false);

  // Same-origin browser API bootstrap through proxy MUST NOT grant Director privileges (read-only viewer only)
  const proxiedSameOriginReq = {
    headers: {
      host: 'ais-pre.example.run.app',
      origin: 'https://ais-pre.example.run.app',
      'sec-fetch-site': 'same-origin',
      'x-forwarded-for': '203.0.113.9',
    },
    socket: { remoteAddress: '127.0.0.1' },
  } as any;
  assert.equal(isTrustedBootstrapRequest(proxiedSameOriginReq, 'api'), false);
  const proxiedPolicy = resolveAutoBootstrapPolicy(proxiedSameOriginReq, 'api');
  assert.equal(proxiedPolicy.allow, true);
  assert.equal(proxiedPolicy.role, 'viewer');

  const sameOriginReq = {
    headers: {
      host: '127.0.0.1:3000',
      origin: 'http://127.0.0.1:3000',
      'sec-fetch-site': 'same-origin',
    },
    socket: { remoteAddress: '127.0.0.1' },
  } as any;
  assert.equal(isTrustedBootstrapRequest(sameOriginReq, 'api'), true);
  assert.equal(isSameOriginOrTrustedLocal(sameOriginReq), true);
});

test('Live HTTP: automatic session bootstrap issues HttpOnly cookie without login UI or secrets', async () => {
  // Top-level HTML navigation automatically receives HttpOnly cookie
  const htmlRes = await fetch(`${BASE_URL}/`, {
    method: 'GET',
    headers: { Accept: 'text/html' },
  });
  assert.equal(htmlRes.status, 200);
  const htmlCookie = htmlRes.headers.get('set-cookie');
  assert.ok(htmlCookie, 'Top-level HTML response should automatically issue session cookie');
  assert.match(htmlCookie, /HttpOnly/i);

  // JSON bootstrap endpoint returns CSRF token + safe metadata
  const s = await bootstrapSession();
  assert.equal(s.role, 'director');
  assert.match(s.setCookie, /SameSite=/i);
  assert.match(s.setCookie, /Path=\//i);
  // Cleanup
  await fetch(`${BASE_URL}/api/studio/session/revoke`, {
    method: 'POST',
    headers: { Cookie: s.cookieHeader, [CSRF_HEADER_NAME]: s.csrfToken },
  });
});

test('Live HTTP: missing, forged, and spoofed-role requests fail closed (401)', async () => {
  const endpoints = [
    { url: '/api/studio/broadcast/start', method: 'POST', body: '{}' },
    { url: '/api/production/directing', method: 'PATCH', body: '{"activeProfile":"Sunday Worship"}' },
    { url: '/api/simulation/toggle', method: 'POST', body: '{"enabled":false}' },
    { url: '/api/plugins', method: 'POST', body: '{"name":"Test"}' },
  ];

  for (const ep of endpoints) {
    // 1. Missing cookie altogether
    const noCookie = await fetch(`${BASE_URL}${ep.url}`, {
      method: ep.method,
      headers: { 'Content-Type': 'application/json' },
      body: ep.body,
    });
    assert.equal(noCookie.status, 401, `Expected 401 without cookie for ${ep.method} ${ep.url}`);

    // 2. Spoofed x-studio-role: director without cookie
    const spoofed = await fetch(`${BASE_URL}${ep.url}`, {
      method: ep.method,
      headers: { 'Content-Type': 'application/json', 'x-studio-role': 'director' },
      body: ep.body,
    });
    assert.equal(spoofed.status, 401, `Expected 401 with forged x-studio-role header for ${ep.method} ${ep.url}`);

    // 3. Forged invalid session cookie
    const forgedCookie = await fetch(`${BASE_URL}${ep.url}`, {
      method: ep.method,
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE_NAME}=forged_invalid_token_1234567890abcdef`,
        'x-studio-role': 'director',
      },
      body: ep.body,
    });
    assert.equal(forgedCookie.status, 401, `Expected 401 with forged cookie for ${ep.method} ${ep.url}`);
  }
});

test('Live HTTP: CSRF & cross-origin Origin protections block unauthorized mutations (403)', async () => {
  // Cross-origin bootstrap attempt rejected
  const evilBoot = await fetch(`${BASE_URL}/api/studio/session`, {
    method: 'GET',
    headers: {
      Origin: 'https://evil.example',
      'Sec-Fetch-Site': 'cross-site',
      'Sec-Fetch-Dest': 'empty',
    },
  });
  assert.equal(evilBoot.status, 403);

  // Headerless external client behind reverse proxy rejected on /api/studio/session
  const proxiedHeaderless = await fetch(`${BASE_URL}/api/studio/session`, {
    method: 'GET',
    headers: {
      'X-Forwarded-For': '203.0.113.9',
    },
  });
  assert.equal(proxiedHeaderless.status, 403);

  const s = await bootstrapSession();
  try {
    // Missing CSRF header
    const noCsrf = await fetch(`${BASE_URL}/api/simulation/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: s.cookieHeader,
      },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(noCsrf.status, 403);

    // Invalid CSRF header
    const badCsrf = await fetch(`${BASE_URL}/api/simulation/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: s.cookieHeader,
        [CSRF_HEADER_NAME]: 'wrong_csrf_token_0000000000000000',
      },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(badCsrf.status, 403);

    // Cross-origin mutation even with valid cookie + CSRF token
    const crossOrigin = await fetch(`${BASE_URL}/api/simulation/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: s.cookieHeader,
        [CSRF_HEADER_NAME]: s.csrfToken,
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(crossOrigin.status, 403);
  } finally {
    await fetch(`${BASE_URL}/api/studio/session/revoke`, {
      method: 'POST',
      headers: { Cookie: s.cookieHeader, [CSRF_HEADER_NAME]: s.csrfToken },
    });
  }
});

test('Live HTTP: valid automatic session executes mutations, ignores client x-studio-role, rotates, and revokes', async () => {
  const s = await bootstrapSession();

  // Valid mutation works even when client attempts to pass x-studio-role: viewer
  const toggleRes = await fetch(`${BASE_URL}/api/simulation/toggle`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: s.cookieHeader,
      [CSRF_HEADER_NAME]: s.csrfToken,
      'x-studio-role': 'viewer',
    },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(toggleRes.status, 200, 'Server session role (director) must not be overridden by client header');

  // Directing PATCH works with valid session + CSRF
  const dirRes = await fetch(`${BASE_URL}/api/production/directing`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Cookie: s.cookieHeader,
      [CSRF_HEADER_NAME]: s.csrfToken,
    },
    body: JSON.stringify({}),
  });
  assert.equal(dirRes.status, 200);

  // Rotate session -> old cookie invalidated, new cookie + CSRF work
  const rotRes = await fetch(`${BASE_URL}/api/studio/session/rotate`, {
    method: 'POST',
    headers: {
      Cookie: s.cookieHeader,
      [CSRF_HEADER_NAME]: s.csrfToken,
    },
  });
  assert.equal(rotRes.status, 200);
  const newCookieVal = extractCookieValue(rotRes.headers.get('set-cookie'), SESSION_COOKIE_NAME);
  assert.ok(newCookieVal && newCookieVal !== s.cookieVal);
  const rotBody = (await rotRes.json()) as { csrfToken: string };
  assert.ok(rotBody.csrfToken && rotBody.csrfToken !== s.csrfToken);

  const oldAfterRotate = await fetch(`${BASE_URL}/api/simulation/toggle`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: s.cookieHeader,
      [CSRF_HEADER_NAME]: s.csrfToken,
    },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(oldAfterRotate.status, 401, 'Old session token must be invalid after rotation');

  const newCookieHeader = `${SESSION_COOKIE_NAME}=${newCookieVal}`;
  const afterRotateOk = await fetch(`${BASE_URL}/api/simulation/toggle`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: newCookieHeader,
      [CSRF_HEADER_NAME]: rotBody.csrfToken,
    },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(afterRotateOk.status, 200);

  // Revoke session -> subsequent mutation returns 401
  const revRes = await fetch(`${BASE_URL}/api/studio/session/revoke`, {
    method: 'POST',
    headers: {
      Cookie: newCookieHeader,
      [CSRF_HEADER_NAME]: rotBody.csrfToken,
    },
  });
  assert.equal(revRes.status, 200);

  const afterRevoke = await fetch(`${BASE_URL}/api/simulation/toggle`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: newCookieHeader,
      [CSRF_HEADER_NAME]: rotBody.csrfToken,
    },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(afterRevoke.status, 401, 'Revoked session must fail with 401');
});

test('Live WebSocket: /ws/broadcast enforces session cookie (401) and origin boundary (403)', async () => {
  // 1. Missing session cookie rejected with HTTP 401
  const unauthStatus = await new Promise<number>((resolve) => {
    const ws = new WebSocket(`${WS_BASE}/ws/broadcast`);
    ws.on('unexpected-response', (_req, res) => {
      resolve(res.statusCode || 0);
      res.resume();
    });
    ws.on('error', () => resolve(0));
    ws.on('open', () => {
      ws.close();
      resolve(200);
    });
  });
  assert.equal(unauthStatus, 401, 'Unauthenticated /ws/broadcast upgrade must return 401');

  // 2. Cross-origin upgrade rejected with HTTP 403
  const crossStatus = await new Promise<number>((resolve) => {
    const ws = new WebSocket(`${WS_BASE}/ws/broadcast`, {
      headers: { Origin: 'https://evil.example' },
    });
    ws.on('unexpected-response', (_req, res) => {
      resolve(res.statusCode || 0);
      res.resume();
    });
    ws.on('error', () => resolve(0));
    ws.on('open', () => {
      ws.close();
      resolve(200);
    });
  });
  assert.equal(crossStatus, 403, 'Cross-origin /ws/broadcast upgrade must return 403');

  // 3. Valid session cookie connects cleanly and receives pong
  const s = await bootstrapSession();
  try {
    const pong = await new Promise<any>((resolve, reject) => {
      const ws = new WebSocket(`${WS_BASE}/ws/broadcast`, {
        headers: { Cookie: s.cookieHeader },
      });
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('Timeout waiting for pong on authenticated /ws/broadcast'));
      }, 4000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'ping' }));
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'pong') {
          clearTimeout(timer);
          ws.close();
          resolve(msg);
        }
      });
      ws.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    assert.equal(pong.type, 'pong');
    assert.ok(pong.health);
  } finally {
    await fetch(`${BASE_URL}/api/studio/session/revoke`, {
      method: 'POST',
      headers: { Cookie: s.cookieHeader, [CSRF_HEADER_NAME]: s.csrfToken },
    });
  }
});

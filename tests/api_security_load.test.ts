import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { WebSocket } from 'ws';

const BASE_URL = 'http://127.0.0.1:3000';
const WS_BASE = 'ws://127.0.0.1:3000';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function bootstrapSession() {
  const res = await fetch(`${BASE_URL}/api/studio/session`, {
    headers: { Accept: 'application/json', 'Sec-Fetch-Site': 'same-origin' },
  });
  assert.equal(res.status, 200);
  const cookie = (res.headers.getSetCookie?.() || [])[0]?.split(';')[0] || '';
  const { csrfToken } = (await res.json()) as { csrfToken: string };
  return {
    cookie,
    authHeaders: { Cookie: cookie, 'x-studio-csrf': csrfToken },
    jsonHeaders: { Cookie: cookie, 'x-studio-csrf': csrfToken, 'Content-Type': 'application/json' },
    revoke: () => fetch(`${BASE_URL}/api/studio/session/revoke`, { method: 'POST', headers: { Cookie: cookie, 'x-studio-csrf': csrfToken } }),
  };
}

test('API Security, Input Fuzzing, Auth/WS Hardening & Multi-Module Integration', async (t) => {
  const session = await bootstrapSession();
  t.after(async () => { await session.revoke().catch(() => {}); });

  await t.test('1. Global security headers & safe structured JSON errors on invalid inputs', async () => {
    const healthRes = await fetch(`${BASE_URL}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(healthRes.headers.get('cross-origin-opener-policy'), 'same-origin');

    // Sensitive PII & backup snapshot reads must fail closed with 401 without session
    for (const p of ['/api/members', '/api/attendance', '/api/database/stats', '/api/remote/info', '/api/backup/snapshots', '/api/backup/snapshot/nonexistent/download']) {
      const r = await fetch(`${BASE_URL}${p}`);
      assert.equal(r.status, 401, `Expected 401 for unauthenticated ${p}, got ${r.status}`);
    }

    // Malformed JSON payload must return 400 JSON without stack trace
    const badJsonRes = await fetch(`${BASE_URL}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"broken_json": ',
    });
    assert.equal(badJsonRes.status, 400);
    const badJsonBody = await badJsonRes.text();
    assert.doesNotMatch(badJsonBody, /node:internal|at Function\.|SyntaxError.*\n\s+at /i);

    // Nonexistent / invalid IDs
    const missingHymn = await fetch(`${BASE_URL}/api/hymns/9999999`);
    assert.equal(missingHymn.status, 404);
    const nanHymn = await fetch(`${BASE_URL}/api/hymns/notanumber`);
    assert.equal(nanHymn.status, 404);
    const missingMedia = await fetch(`${BASE_URL}/api/media/9999999`);
    assert.equal(missingMedia.status, 404);
    const missingPlan = await fetch(`${BASE_URL}/api/service-plans/9999999`);
    assert.equal(missingPlan.status, 404);
  });

  await t.test('2. Path traversal attempts on studio logos, pptx assets, and backup snapshots are rejected', async () => {
    for (const url of [
      `${BASE_URL}/api/studio/logos/file/..%2F..%2Fpackage.json`,
      `${BASE_URL}/api/media/pptx-asset/..%2F/..%2F/package.json`,
      `${BASE_URL}/api/backup/snapshot/..%2F..%2Fpackage.json/download`,
    ]) {
      const res = await fetch(url, { headers: { Cookie: session.cookie } });
      assert.ok(res.status === 400 || res.status === 404, `Expected 400/404 for ${url}, got ${res.status}`);
    }
  });

  await t.test('3. Media Center rejects spoofed PNG magic bytes & sanitizes SVG XSS on upload + cleans up cleanly', async () => {
    // Spoofed PNG containing HTML/script
    const spoofForm = new FormData();
    spoofForm.append('files', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'spoof.png');
    const spoofRes = await fetch(`${BASE_URL}/api/media/upload`, { method: 'POST', headers: session.authHeaders, body: spoofForm });
    assert.equal(spoofRes.status, 400);

    // SVG with XSS uploaded to Media Center -> sanitized + served with CSP & nosniff
    const svgForm = new FormData();
    svgForm.append(
      'files',
      new Blob(['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><rect width="10" height="10"/></svg>'], {
        type: 'image/svg+xml',
      }),
      'sec_test.svg'
    );
    const svgRes = await fetch(`${BASE_URL}/api/media/upload`, { method: 'POST', headers: session.authHeaders, body: svgForm });
    assert.equal(svgRes.status, 201);
    const svgData = (await svgRes.json()) as { uploaded: Array<{ id: number; stream_url: string }> };
    assert.equal(svgData.uploaded.length, 1);
    const item = svgData.uploaded[0];

    try {
      const served = await fetch(`${BASE_URL}${item.stream_url}`);
      assert.equal(served.status, 200);
      assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
      assert.match(served.headers.get('content-security-policy') || '', /default-src 'none'/);
      const body = await served.text();
      assert.doesNotMatch(body, /<script|onload=/i);
    } finally {
      await fetch(`${BASE_URL}/api/media/${item.id}`, { method: 'DELETE', headers: session.authHeaders });
    }
  });

  await t.test('4. Mobile Remote HTTP + WebSocket pairing auth & read-only WS role enforcement', async () => {
    const infoRes = await fetch(`${BASE_URL}/api/remote/info`, { headers: { Cookie: session.cookie } });
    assert.equal(infoRes.status, 200);
    const info = (await infoRes.json()) as { pairingCode: string };
    assert.ok(info.pairingCode && info.pairingCode.length >= 4);

    // Invalid pairing code rejected
    const badPair = await fetch(`${BASE_URL}/api/remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '000000' }),
    });
    assert.equal(badPair.status, 401);

    const badCmd = await fetch(`${BASE_URL}/api/remote/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '000000', action: 'next' }),
    });
    assert.equal(badCmd.status, 401);

    // WS remote with wrong pairing code closes 4001
    const wsBadCloseCode = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`${WS_BASE}/ws?role=remote&code=WRONG`);
      ws.on('close', (code) => resolve(code));
      ws.on('error', () => resolve(4001));
    });
    assert.equal(wsBadCloseCode, 4001);

    // WS projector cannot dispatch preview:go_live or stage:update
    const forbiddenMsg = await new Promise<any>((resolve, reject) => {
      const ws = new WebSocket(`${WS_BASE}/ws?role=projector`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('Timeout waiting for forbidden error from projector WS'));
      }, 3000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'stage:update', payload: { operatorNotes: 'hacked' } }));
      });
      ws.on('message', (data) => {
        const parsed = JSON.parse(data.toString());
        if (parsed.type === 'error') {
          clearTimeout(timer);
          ws.close();
          resolve(parsed);
        }
      });
    });
    assert.match(String(forbiddenMsg.message || ''), /Forbidden/i);
  });

  await t.test('5. Unauthenticated Studio recording upload rejects with 401 and leaves zero stranded temp files', async () => {
    const tmpRecDir = path.join(os.tmpdir(), 'churchly-studio-recordings');
    const beforeFiles = fs.existsSync(tmpRecDir) ? fs.readdirSync(tmpRecDir).length : 0;

    const recForm = new FormData();
    recForm.append('recording', new Blob([Buffer.alloc(2048, 0)], { type: 'video/webm' }), 'unauth_rec.webm');
    const res = await fetch(`${BASE_URL}/api/studio/recording/upload`, {
      method: 'POST',
      headers: { 'x-studio-role': 'director' },
      body: recForm,
    });
    assert.equal(res.status, 401);

    const afterFiles = fs.existsSync(tmpRecDir) ? fs.readdirSync(tmpRecDir).length : 0;
    assert.equal(afterFiles, beforeFiles, 'Unauthorized upload must not leak temp files');
  });

  await t.test('6. Members, Attendance, Announcements, Templates, Calendar ICS, Backup Export/Validate & Local AI endpoints work end-to-end', async () => {
    // Members & Attendance reads (authenticated)
    const membersRes = await fetch(`${BASE_URL}/api/members`, { headers: { Cookie: session.cookie } });
    assert.equal(membersRes.status, 200);
    const members = (await membersRes.json()) as unknown[];
    assert.ok(Array.isArray(members));

    const attRes = await fetch(`${BASE_URL}/api/attendance`, { headers: { Cookie: session.cookie } });
    assert.equal(attRes.status, 200);
    assert.ok(Array.isArray(await attRes.json()));

    // Announcements create -> update -> delete
    const createAnn = await fetch(`${BASE_URL}/api/announcements`, {
      method: 'POST',
      headers: session.jsonHeaders,
      body: JSON.stringify({ title: '__API_TEST_ANN__', body: 'Test body', subtitle: 'Sub' }),
    });
    assert.equal(createAnn.status, 201);
    const ann = (await createAnn.json()) as { id: number };
    try {
      const patchAnn = await fetch(`${BASE_URL}/api/announcements/${ann.id}`, {
        method: 'PATCH',
        headers: session.jsonHeaders,
        body: JSON.stringify({ title: '__API_TEST_ANN_UPDATED__' }),
      });
      assert.equal(patchAnn.status, 200);
    } finally {
      await fetch(`${BASE_URL}/api/announcements/${ann.id}`, { method: 'DELETE', headers: session.authHeaders });
    }

    // Templates & Calendar ICS
    const tplRes = await fetch(`${BASE_URL}/api/templates`);
    assert.equal(tplRes.status, 200);
    assert.ok(Array.isArray(await tplRes.json()));

    const icsRes = await fetch(`${BASE_URL}/api/calendar/export/ics`);
    assert.equal(icsRes.status, 200);
    assert.match(await icsRes.text(), /BEGIN:VCALENDAR/);

    // Portable Backup Export + Validate round-trip
    const backupRes = await fetch(`${BASE_URL}/api/backup/export`, { headers: { Cookie: session.cookie } });
    assert.equal(backupRes.status, 200);
    const backupText = await backupRes.text();
    const valForm = new FormData();
    valForm.append('backup', new Blob([backupText], { type: 'application/json' }), 'test.churchly.json');
    const valRes = await fetch(`${BASE_URL}/api/backup/validate`, { method: 'POST', headers: session.authHeaders, body: valForm });
    assert.equal(valRes.status, 200);
    const valJson = (await valRes.json()) as { valid: boolean };
    assert.equal(valJson.valid, true);

    // Local AI Engine status + Offline policy
    const localAiRes = await fetch(`${BASE_URL}/api/ai/local-engine/status?probeOllama=false`, { headers: { Cookie: session.cookie } });
    assert.equal(localAiRes.status, 200);
    const localAi = (await localAiRes.json()) as { policy: { strictOfflineActive: boolean } };
    assert.equal(typeof localAi.policy.strictOfflineActive, 'boolean');

    // Database verify (Python script)
    const verifyRes = await fetch(`${BASE_URL}/api/database/verify`, { method: 'POST', headers: session.authHeaders });
    assert.equal(verifyRes.status, 200);
    const verifyJson = (await verifyRes.json()) as { verified?: boolean };
    assert.equal(verifyJson.verified, true);
  });
});

test('Controlled HTTP & WebSocket Performance Load Benchmark', async () => {
  const loadSession = await bootstrapSession();
  const endpoints = [
    '/api/health',
    '/api/database/stats',
    '/api/bible/search?q=' + encodeURIComponent('الله'),
    '/api/hymns',
    '/api/agent/v2/search?q=' + encodeURIComponent('مزمور'),
  ];

  const concurrency = 25;
  const requestsPerWorker = 10; // 250 total concurrent API requests
  const latencies: number[] = [];
  let errors = 0;

  const memBefore = process.memoryUsage();
  const tStart = performance.now();

  await Promise.all(
    Array.from({ length: concurrency }, async (_, workerIdx) => {
      for (let i = 0; i < requestsPerWorker; i++) {
        const ep = endpoints[(workerIdx + i) % endpoints.length];
        const s = performance.now();
        try {
          const r = await fetch(`${BASE_URL}${ep}`, { headers: { Cookie: loadSession.cookie } });
          await r.arrayBuffer();
          if (!r.ok) errors += 1;
        } catch {
          errors += 1;
        }
        latencies.push(performance.now() - s);
      }
    })
  );
  await loadSession.revoke().catch(() => {});

  const totalDurationMs = performance.now() - tStart;
  latencies.sort((a, b) => a - b);
  const avg = Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2));
  const metrics = {
    totalRequests: latencies.length,
    concurrency,
    errors,
    errorRatePct: Number(((errors / latencies.length) * 100).toFixed(2)),
    totalDurationMs: Number(totalDurationMs.toFixed(1)),
    throughputRps: Number(((latencies.length / totalDurationMs) * 1000).toFixed(1)),
    minMs: Number((latencies[0] || 0).toFixed(2)),
    medianP50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    maxMs: Number((latencies[latencies.length - 1] || 0).toFixed(2)),
  };

  // WebSocket security: bare /ws and unauthenticated operator WS must close 4001
  const unauthOpClose = await new Promise<number>((resolve) => {
    const ws = new WebSocket(`${WS_BASE}/ws?role=operator`);
    ws.on('close', (code) => resolve(code));
    ws.on('error', () => resolve(4001));
  });
  assert.equal(unauthOpClose, 4001, 'Unauthenticated operator WS must be rejected with 4001');

  const sessRes = await fetch(`${BASE_URL}/api/studio/session`, {
    headers: { Accept: 'application/json', 'Sec-Fetch-Site': 'same-origin' },
  });
  assert.equal(sessRes.status, 200);
  const setCookieList = sessRes.headers.getSetCookie?.() || [];
  const studioCookie = setCookieList.length
    ? setCookieList[0].split(';')[0]
    : (sessRes.headers.get('set-cookie') || '').split(';')[0];

  // WebSocket multi-client round-trip latency (5 clients: 1 operator, 4 projectors)
  const wsClients = await Promise.all(
    Array.from({ length: 5 }, (_, i) => {
      return new Promise<WebSocket>((resolve, reject) => {
        const role = i === 0 ? 'operator' : 'projector';
        const ws =
          role === 'operator'
            ? new WebSocket(`${WS_BASE}/ws?role=${role}`, { headers: { Cookie: studioCookie } })
            : new WebSocket(`${WS_BASE}/ws?role=${role}`);
        ws.once('open', () => resolve(ws));
        ws.once('error', reject);
      });
    })
  );

  const wsLatencies: number[] = [];
  for (let round = 0; round < 5; round++) {
    const start = performance.now();
    await new Promise<void>((resolve) => {
      let received = 0;
      const onMsg = (buf: Buffer) => {
        try {
          const parsed = JSON.parse(buf.toString());
          if (parsed.type === 'state:sync') {
            received += 1;
            if (received >= 4) {
              wsClients.forEach((c) => c.off('message', onMsg));
              resolve();
            }
          }
        } catch {
          // ignore
        }
      };
      wsClients.forEach((c) => c.on('message', onMsg));
      wsClients[0].send(JSON.stringify({ type: 'controls:update', payload: { isBlackScreen: false } }));
    });
    wsLatencies.push(performance.now() - start);
  }
  wsClients.forEach((c) => c.close());
  wsLatencies.sort((a, b) => a - b);

  const memAfter = process.memoryUsage();
  console.log(
    '[LOAD BENCHMARK METRICS]',
    JSON.stringify({
      http: metrics,
      wsBroadcast5Clients: {
        rounds: wsLatencies.length,
        avgMs: Number((wsLatencies.reduce((a, b) => a + b, 0) / wsLatencies.length).toFixed(2)),
        p95Ms: percentile(wsLatencies, 95),
      },
      testRunnerHeapDeltaMb: Number(((memAfter.heapUsed - memBefore.heapUsed) / (1024 * 1024)).toFixed(2)),
    })
  );

  assert.equal(errors, 0, 'Load benchmark must complete with 0 HTTP errors');
  assert.ok(metrics.p95Ms < 1500, `P95 latency too high: ${metrics.p95Ms}ms`);
});

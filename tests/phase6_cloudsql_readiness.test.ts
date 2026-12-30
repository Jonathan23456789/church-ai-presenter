// © 2026 Jonathan. All Rights Reserved.
// Phase 6 regression suite: Fail-Closed Cloud SQL Hydration & Single-Flight Recovery Gate.
import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import {
  createCloudHydrationCoordinator,
  createCloudReadinessMiddleware,
} from '../src/db/cloudBridge';

async function withMiddlewareServer(
  setup: (app: express.Express) => void,
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  setup(app);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('Phase 6: Cloud SQL transient hydration failure fails closed (503), deduplicates concurrent retries, and recovers cleanly', async () => {
  let shouldFail = true;
  let calls = 0;
  let onReadyFired = 0;

  const coordinator = createCloudHydrationCoordinator(
    async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 40));
      if (shouldFail) {
        throw new Error('ECONNREFUSED 127.0.0.1:5432');
      }
      return { tablesHydrated: 96, rowsHydrated: 62912 };
    },
    {
      retryCooldownMs: 120,
      onReady: () => {
        onReadyFired += 1;
      },
    }
  );

  // 1. Initial startup failure must leave status='failed', hydrated=false (NEVER ready)
  const first = await coordinator.ensureHydrated({ forceRetry: true });
  assert.equal(first.status, 'failed');
  assert.equal(first.hydrated, false);
  assert.equal(first.attemptCount, 1);
  assert.match(first.lastSyncError || '', /ECONNREFUSED/);
  assert.equal(onReadyFired, 0);

  await withMiddlewareServer(
    (app) => {
      app.use(
        '/api',
        createCloudReadinessMiddleware({
          isCloudActive: () => true,
          ensureHydrated: (opts) => coordinator.ensureHydrated(opts),
          getState: () => coordinator.getState(),
          bypassPaths: ['/health', '/health/details', '/studio/session', '/cloud/diagnostics'],
        })
      );
      app.get('/api/health', async (_req, res) => {
        let hyd = coordinator.getState();
        if (!hyd.hydrated || hyd.status !== 'ready') {
          hyd = await coordinator.ensureHydrated();
        }
        const ok = hyd.hydrated && hyd.status === 'ready' && !shouldFail;
        res.status(ok ? 200 : 503).json({
          ok,
          status: ok ? 'ready' : 'degraded',
          hydrated: hyd.hydrated,
          hydrationStatus: hyd.status,
        });
      });
      app.get('/api/studio/session', (_req, res) => {
        res.status(200).json({ authenticated: true });
      });
      app.get('/api/bible/books', (_req, res) => {
        res.status(200).json({ books: 66 });
      });
    },
    async (baseUrl) => {
      // 2. While within cooldown & failed, DB-dependent routes MUST return 503 (never serve stale partial cache)
      const dataDown = await fetch(`${baseUrl}/api/bible/books`);
      assert.equal(dataDown.status, 503);
      const dataDownBody = (await dataDown.json()) as { code: string; hydrationStatus: string };
      assert.equal(dataDownBody.code, 'CLOUDSQL_NOT_HYDRATED');
      assert.equal(dataDownBody.hydrationStatus, 'failed');

      const healthDown = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthDown.status, 503);
      const healthDownBody = (await healthDown.json()) as { ok: boolean; status: string; hydrationStatus: string };
      assert.equal(healthDownBody.ok, false);
      assert.equal(healthDownBody.status, 'degraded');
      assert.equal(healthDownBody.hydrationStatus, 'failed');

      // Non-DB session bootstrap route stays responsive
      const sessRes = await fetch(`${baseUrl}/api/studio/session`);
      assert.equal(sessRes.status, 200);
      assert.equal(calls, 1, 'Cooldown must prevent retry stampede');

      // 3. Recover Cloud SQL and wait for cooldown to expire
      shouldFail = false;
      await new Promise((r) => setTimeout(r, 140));

      // Fire 5 concurrent requests simultaneously — must coalesce onto ONE single-flight retry
      const burst = await Promise.all([
        fetch(`${baseUrl}/api/bible/books`),
        fetch(`${baseUrl}/api/bible/books`),
        fetch(`${baseUrl}/api/bible/books`),
        fetch(`${baseUrl}/api/health`),
        fetch(`${baseUrl}/api/bible/books`),
      ]);
      for (const r of burst) {
        assert.equal(r.status, 200, 'All concurrent requests after recovery must succeed cleanly with 200');
      }
      assert.equal(calls, 2, 'Concurrent burst must coalesce onto a single recovery hydration call');
      assert.equal(onReadyFired, 1);

      const finalHealth = await fetch(`${baseUrl}/api/health`);
      assert.equal(finalHealth.status, 200);
      const finalHealthBody = (await finalHealth.json()) as { ok: boolean; status: string; hydrated: boolean; hydrationStatus: string };
      assert.equal(finalHealthBody.ok, true);
      assert.equal(finalHealthBody.status, 'ready');
      assert.equal(finalHealthBody.hydrated, true);
      assert.equal(finalHealthBody.hydrationStatus, 'ready');

      // Subsequent requests do NOT re-trigger hydration
      await fetch(`${baseUrl}/api/bible/books`);
      assert.equal(calls, 2);
    }
  );
});

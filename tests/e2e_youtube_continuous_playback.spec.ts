import { expect, test } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:3000';
const PUBLIC_YT_URL = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';

interface TimelineEntry {
  tMs: number;
  lifecycle: string | null;
  initialized: string | null;
  mountCount: string | null;
  destroyCount: string | null;
  lastYtEvent: string | null;
  playerState: string | null;
  currentTime: string | null;
  duration: string | null;
  errorCode: string | null;
  lastCmdSeq: string | null;
  iframeCount: number;
}

test.describe('YouTube Continuous Playback & Lifecycle Stability Regression', () => {
  test.setTimeout(90_000);

  test('Player never self-destructs on telemetry/mute/volume/stage updates and handles real YouTube response cleanly', async ({
    page,
    context,
    request,
  }) => {
    let createdMediaId: number | null = null;
    let createdJobId: string | null = null;
    const reqFails: string[] = [];
    const consoleErrors: string[] = [];

    page.on('requestfailed', (req) => {
      const url = req.url();
      const reason = req.failure()?.errorText || 'unknown';
      if (!reason.includes('ERR_ABORTED') && !url.includes('favicon')) {
        reqFails.push(`${url} -> ${reason}`);
      }
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    try {
      // 1. Import public embeddable YouTube video
      const impRes = await request.post(`${BASE_URL}/api/media/import/execute`, {
        data: {
          url: PUBLIC_YT_URL,
          customTitle: 'E2E Continuous YT Stability',
          category: 'Online Videos',
          allowDuplicate: true,
        },
      });
      expect([200, 201]).toContain(impRes.status());
      const imp = await impRes.json();
      createdMediaId = imp.item?.id ?? null;
      createdJobId = imp.job?.id ?? null;
      expect(createdMediaId).toBeTruthy();

      // 2. Present on /present
      const presentRes = await request.post(`${BASE_URL}/api/media/${createdMediaId}/present`, {
        data: { slideIndex: 0 },
      });
      expect(presentRes.status()).toBe(200);

      // Start browser navigation and attach real MutationObserver before/right after load
      const navResp = await page.goto(`${BASE_URL}/present`, { waitUntil: 'domcontentloaded' });
      expect(navResp?.status()).toBe(200);
      expect(navResp?.headers()['cross-origin-embedder-policy']).toBeUndefined();
      expect(navResp?.headers()['content-security-policy']).toContain('https://www.youtube-nocookie.com');

      const player = page.getByTestId('official-embed-player');
      await expect(player).toBeVisible({ timeout: 10000 });

      // Install lightweight observer in browser context to record EVERY attribute/event transition
      await page.evaluate(() => {
        const start = performance.now();
        const timeline: unknown[] = [];
        (window as unknown as Record<string, unknown>).__ytTimeline = timeline;
        const capture = () => {
          const el = document.querySelector('[data-testid="official-embed-player"]');
          if (!el) return;
          timeline.push({
            tMs: Math.round(performance.now() - start),
            lifecycle: el.getAttribute('data-lifecycle'),
            initialized: el.getAttribute('data-player-initialized'),
            mountCount: el.getAttribute('data-mount-count'),
            destroyCount: el.getAttribute('data-destroy-count'),
            lastYtEvent: el.getAttribute('data-last-yt-event'),
            playerState: el.getAttribute('data-player-state'),
            currentTime: el.getAttribute('data-current-time'),
            duration: el.getAttribute('data-duration'),
            errorCode: el.getAttribute('data-error-code'),
            lastCmdSeq: el.getAttribute('data-last-cmd-seq'),
            iframeCount: document.querySelectorAll('iframe[src*="youtube-nocookie.com"]').length,
          });
        };
        capture();
        const el = document.querySelector('[data-testid="official-embed-player"]');
        if (el) {
          const obs = new MutationObserver(() => capture());
          obs.observe(el, { attributes: true });
        }
      });

      // Wait until player reaches READY, PLAYING, BUFFERING, BLOCKED, or ERROR
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="official-embed-player"]');
          if (!el) return false;
          const lc = el.getAttribute('data-lifecycle');
          return (
            lc === 'READY' ||
            lc === 'PLAYING' ||
            lc === 'BUFFERING' ||
            lc === 'PAUSED' ||
            lc === 'BLOCKED' ||
            lc === 'ERROR'
          );
        },
        null,
        { timeout: 15000 }
      );

      // Give YouTube a moment to process initial autoplay attempt or return error 150
      await page.waitForTimeout(2500);

      // 3. Fire real disruptive remote control updates (mute/unmute, volume, stage update)
      await request.post(`${BASE_URL}/api/presentation/video/control`, {
        data: { muted: true },
      });
      await page.waitForTimeout(350);
      await request.post(`${BASE_URL}/api/presentation/video/control`, {
        data: { volume: 0.7 },
      });
      await page.waitForTimeout(350);
      await request.post(`${BASE_URL}/api/presentation/video/control`, {
        data: { muted: false },
      });
      await page.waitForTimeout(350);

      // Stage display isolation check in a second tab
      const stagePage = await context.newPage();
      await stagePage.goto(`${BASE_URL}/stage`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(500);
      await stagePage.close();

      // Update presentation metadata/stage note if endpoint exists
      await request
        .post(`${BASE_URL}/api/stage/notes`, { data: { note: 'Stability test note' } })
        .catch(() => {});
      await page.waitForTimeout(400);

      // 4. Inspect real lifecycle state after disruption events
      const stateAfterDisruptions = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="official-embed-player"]');
        return {
          lifecycle: el?.getAttribute('data-lifecycle'),
          mountCount: Number(el?.getAttribute('data-mount-count') || '0'),
          destroyCount: Number(el?.getAttribute('data-destroy-count') || '0'),
          errorCode: el?.getAttribute('data-error-code'),
          duration: Number(el?.getAttribute('data-duration') || '0'),
          currentTime: Number(el?.getAttribute('data-current-time') || '0'),
          iframeCount: document.querySelectorAll('iframe[src*="youtube-nocookie.com"]').length,
        };
      });

      console.log('YT_AFTER_DISRUPTIONS:', JSON.stringify(stateAfterDisruptions));

      // CRITICAL LIFECYCLE ASSERTIONS:
      // The player MUST have mounted strictly ONCE and been destroyed ZERO times!
      expect(stateAfterDisruptions.mountCount).toBe(1);
      expect(stateAfterDisruptions.destroyCount).toBe(0);
      expect(stateAfterDisruptions.iframeCount).toBeLessThanOrEqual(1);

      // Capture full observer timeline BEFORE any reload clears window state
      const timeline = (await page.evaluate(
        () => (window as unknown as Record<string, unknown>).__ytTimeline || []
      )) as TimelineEntry[];
      console.log('YT_TIMELINE_COUNT:', timeline.length);
      for (const entry of timeline.slice(0, 25)) {
        console.log('YT_EVT:', JSON.stringify(entry));
      }

      // Verify zero ERR_BLOCKED_BY_RESPONSE
      expect(reqFails.filter((f) => f.includes('ERR_BLOCKED_BY_RESPONSE'))).toEqual([]);

      // 5. Real playback verification OR honest environment-block reporting
      if (stateAfterDisruptions.errorCode === '150' || stateAfterDisruptions.errorCode === '101') {
        console.log(
          `YT_ENV_BLOCKED_DETECTED: YouTube returned live onError CODE=${stateAfterDisruptions.errorCode} from container IP.`
        );
        // Verify clean fallback UI rendered
        const fallback = page.getByTestId('embed-player-fallback');
        await expect(fallback).toBeVisible({ timeout: 5000 });

        // CRITICAL: Verify SQLite was NOT permanently poisoned with EMBEDDING_DISABLED
        await page.waitForTimeout(500);
        const mediaRes = await request.get(`${BASE_URL}/api/media/${createdMediaId}`);
        expect(mediaRes.status()).toBe(200);
        const mediaData = await mediaRes.json();
        const dbStatus = mediaData.item?.compatibility_status || mediaData.compatibility_status;
        console.log(`YT_DB_STATUS_AFTER_ERROR_${stateAfterDisruptions.errorCode}=${dbStatus}`);
        expect(dbStatus).not.toBe('EMBEDDING_DISABLED');

        // CRITICAL: Reloading /present MUST still attempt to mount the real player (never permanently blocked!)
        await page.reload({ waitUntil: 'domcontentloaded' });
        const playerAfterReload = page.getByTestId('official-embed-player');
        await expect(playerAfterReload).toBeVisible({ timeout: 10000 });
        await page.waitForFunction(
          () => {
            const el = document.querySelector('[data-testid="official-embed-player"]');
            return Number(el?.getAttribute('data-mount-count') || '0') >= 1;
          },
          null,
          { timeout: 15000 }
        );
        const reloadMountCount = Number(await playerAfterReload.getAttribute('data-mount-count'));
        expect(reloadMountCount).toBe(1);
      } else {
        // Real YouTube playback is available in this environment! Run strict 32-second continuous playback proof.
        await request.post(`${BASE_URL}/api/presentation/video/control`, {
          data: { muted: true, playing: true },
        });
        const t0 = Number((await player.getAttribute('data-current-time')) || '0');
        await page.waitForTimeout(32000);
        const t1 = Number((await player.getAttribute('data-current-time')) || '0');
        const finalMount = Number((await player.getAttribute('data-mount-count')) || '0');
        const finalDestroy = Number((await player.getAttribute('data-destroy-count')) || '0');
        const finalLifecycle = await player.getAttribute('data-lifecycle');
        console.log(
          `YT_32S_PLAYBACK: t0=${t0} t1=${t1} delta=${(t1 - t0).toFixed(2)}s lifecycle=${finalLifecycle} mounts=${finalMount} destroys=${finalDestroy}`
        );
        expect(finalMount).toBe(1);
        expect(finalDestroy).toBe(0);
        expect(t1 - t0).toBeGreaterThanOrEqual(25);
        expect(finalLifecycle).toBe('PLAYING');
      }

      // 7. Switch to custom slide -> verify iframe unmounts completely (zero orphaned players)
      const switchRes = await request.post(`${BASE_URL}/api/presentation/custom`, {
        data: { title: 'Slide After YT', body: 'Clean teardown check.' },
      });
      expect(switchRes.status()).toBe(200);
      await expect(page.locator('iframe[src*="youtube-nocookie.com"]')).toHaveCount(0, { timeout: 10000 });

      // 8. Return to video -> verify clean re-mount with single iframe
      const returnRes = await request.post(`${BASE_URL}/api/media/${createdMediaId}/present`, {
        data: { slideIndex: 0 },
      });
      expect(returnRes.status()).toBe(200);
      await expect(page.getByTestId('official-embed-player')).toBeVisible({ timeout: 10000 });
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="official-embed-player"]');
          return Number(el?.getAttribute('data-mount-count') || '0') === 1;
        },
        null,
        { timeout: 15000 }
      );
      expect(await page.locator('iframe[src*="youtube-nocookie.com"]').count()).toBeLessThanOrEqual(1);

      // 9. Reset Projector to idle
      await request.post(`${BASE_URL}/api/presentation/hide`).catch(() => {});
      console.log('YT_CONSOLE_ERRORS_COUNT:', consoleErrors.length);
    } finally {
      if (createdJobId) await request.delete(`${BASE_URL}/api/media/import/jobs/${createdJobId}`).catch(() => {});
      if (createdMediaId) await request.delete(`${BASE_URL}/api/media/${createdMediaId}`).catch(() => {});
    }
  });
});

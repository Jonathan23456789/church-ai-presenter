import { expect, test } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:3000';
const PUBLIC_YT_URL = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';

test.describe('Phase 2: Official YouTube Playback & Embed Recovery', () => {
  test('Full workflow: Analyze -> Import -> Library -> Viewer -> Projector /present -> Switch Slide -> Return -> Cleanup', async ({
    page,
    request,
  }) => {
    const reqFails: string[] = [];
    const consoleErrors: string[] = [];
    const consoleWarnings: string[] = [];
    let createdMediaId: number | null = null;
    let createdJobId: string | null = null;

    page.on('requestfailed', (req) => {
      const url = req.url();
      const reason = req.failure()?.errorText || 'unknown';
      if (!reason.includes('ERR_ABORTED') && !url.includes('favicon')) {
        reqFails.push(`${url} -> ${reason}`);
      }
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
      if (msg.type() === 'warning' && msg.text().toLowerCase().includes('allowfullscreen')) {
        consoleWarnings.push(msg.text());
      }
    });

    try {
      // 1. Analyze via API to verify compatibilityStatus & playbackStrategy
      const analyzeRes = await request.post(`${BASE_URL}/api/media/import/analyze`, {
        data: { url: PUBLIC_YT_URL },
      });
      expect(analyzeRes.status()).toBe(200);
      const analysis = await analyzeRes.json();
      expect(analysis.ok).toBe(true);
      expect(analysis.provider).toBe('youtube');
      expect(analysis.playbackStrategy).toBe('OFFICIAL_EMBED');
      expect(analysis.providerContentId).toBe('aqz-KE-bpKQ');
      expect(analysis.embedConfig.embedUrl).toContain('youtube-nocookie.com/embed/aqz-KE-bpKQ');
      expect(analysis.embedConfig.embedUrl).toContain('enablejsapi=1');

      // 2. Execute Import into real SQLite DB
      const importRes = await request.post(`${BASE_URL}/api/media/import/execute`, {
        data: {
          url: PUBLIC_YT_URL,
          customTitle: 'E2E Phase2 Big Buck Bunny',
          category: 'Online Videos',
        },
      });
      expect([200, 201]).toContain(importRes.status());
      const outcome = await importRes.json();
      createdMediaId = outcome.item?.id ?? null;
      createdJobId = outcome.job?.id ?? null;
      expect(createdMediaId).toBeTruthy();
      expect(outcome.item.playback_strategy).toBe('OFFICIAL_EMBED');
      expect(outcome.item.provider_content_id).toBe('aqz-KE-bpKQ');

      // 3. Present on /present Projector Display
      const presentRes = await request.post(`${BASE_URL}/api/media/${createdMediaId}/present`, {
        data: { slideIndex: 0 },
      });
      expect(presentRes.status()).toBe(200);

      // 4. Open /present in real Chromium & verify HTTP headers + NO ERR_BLOCKED_BY_RESPONSE
      const navResp = await page.goto(`${BASE_URL}/present`, { waitUntil: 'domcontentloaded' });
      expect(navResp?.status()).toBe(200);
      expect(navResp?.headers()['cross-origin-embedder-policy']).toBeUndefined();
      expect(navResp?.headers()['content-security-policy']).toContain('frame-src');
      expect(navResp?.headers()['content-security-policy']).toContain('https://www.youtube-nocookie.com');

      const player = page.getByTestId('official-embed-player');
      await expect(player).toBeVisible({ timeout: 10000 });

      // Wait for official YouTube IFrame Player API iframe to mount and initialize
      const iframe = page.locator('iframe[src*="youtube-nocookie.com/embed/aqz-KE-bpKQ"]');
      await expect(iframe).toBeVisible({ timeout: 15000 });

      // Wait briefly for YT player onReady lifecycle transition
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="official-embed-player"]');
          if (!el) return false;
          const lc = el.getAttribute('data-lifecycle');
          return lc === 'READY' || lc === 'PLAYING' || lc === 'PAUSED' || lc === 'BUFFERING';
        },
        null,
        { timeout: 15000 }
      );

      const finalLifecycle = await player.getAttribute('data-lifecycle');
      const playerInit = await player.getAttribute('data-player-initialized');
      console.log(`PHASE2_YT_PRESENT: lifecycle=${finalLifecycle} initialized=${playerInit}`);

      // Verify zero chrome-error:// frames!
      const frameUrls = page.frames().map((f) => f.url());
      expect(frameUrls.some((u) => u.startsWith('chrome-error://'))).toBe(false);
      expect(frameUrls.some((u) => u.includes('youtube-nocookie.com/embed/aqz-KE-bpKQ'))).toBe(true);

      // Capture screenshot for visual inspection
      await page.screenshot({ path: 'test-results/phase2_youtube_present.png', fullPage: true });

      // Verify zero ERR_BLOCKED_BY_RESPONSE errors
      expect(reqFails.filter((f) => f.includes('ERR_BLOCKED_BY_RESPONSE'))).toEqual([]);
      // Log any warning emitted internally by YouTube's iframe_api constructor before onReady
      if (consoleWarnings.length > 0) {
        console.log('PHASE2_YT_INTERNAL_WARNINGS:', consoleWarnings);
      }

      // Attempt muted playback via real remote projector control API to observe real state event
      const muteRes = await request.post(`${BASE_URL}/api/presentation/video/control`, {
        data: { action: 'mute', muted: true },
      });
      expect(muteRes.status()).toBe(200);
      const playRes = await request.post(`${BASE_URL}/api/presentation/video/control`, {
        data: { action: 'play' },
      });
      expect(playRes.status()).toBe(200);
      await page.waitForTimeout(2000);
      const afterPlayState = await player.getAttribute('data-lifecycle');
      console.log(`PHASE2_YT_AFTER_PLAY_CMD: lifecycle=${afterPlayState}`);

      // 5. Switch away to a custom text slide -> verify iframe unmounts cleanly (no duplicate/stale player)
      const switchRes = await request.post(`${BASE_URL}/api/presentation/custom`, {
        data: { title: 'Clean Switch Slide', body: 'YouTube player should be unmounted.' },
      });
      expect(switchRes.status()).toBe(200);
      await expect(page.locator('iframe[src*="youtube-nocookie.com"]')).toHaveCount(0, { timeout: 10000 });

      // 6. Return to video -> verify player mounts cleanly again (iframe OR live Error 150 fallback from cloud IP without poisoning DB)
      const returnRes = await request.post(`${BASE_URL}/api/media/${createdMediaId}/present`, {
        data: { slideIndex: 0 },
      });
      expect(returnRes.status()).toBe(200);
      await expect(player).toBeVisible({ timeout: 10000 });
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="official-embed-player"]');
          return Number(el?.getAttribute('data-mount-count') || '0') === 1;
        },
        null,
        { timeout: 15000 }
      );
      const returnIframe = page.locator('iframe[src*="youtube-nocookie.com/embed/aqz-KE-bpKQ"]');
      if (afterPlayState === 'BLOCKED') {
        await page.waitForFunction(
          () => {
            const iframeEl = document.querySelector('iframe[src*="youtube-nocookie.com/embed/aqz-KE-bpKQ"]');
            const fallbackEl = document.querySelector('[data-testid="embed-player-fallback"][data-error-code="YOUTUBE_EMBED_DISABLED"]');
            return Boolean(iframeEl || fallbackEl);
          },
          null,
          { timeout: 15000 }
        );
        const mediaCheckRes = await request.get(`${BASE_URL}/api/media/${createdMediaId}`);
        expect(mediaCheckRes.status()).toBe(200);
        const mediaCheck = await mediaCheckRes.json();
        const dbStatus = mediaCheck.item?.compatibility_status || mediaCheck.compatibility_status;
        expect(dbStatus).not.toBe('EMBEDDING_DISABLED');
      } else {
        await expect(returnIframe).toBeVisible({ timeout: 15000 });
      }
      expect(page.frames().some((f) => f.url().startsWith('chrome-error://'))).toBe(false);

      // 7. Reset projector to idle
      await request.post(`${BASE_URL}/api/presentation/hide`).catch(() => {});

      console.log(`PHASE2_CONSOLE_ERRORS_COUNT=${consoleErrors.length}`);
      if (consoleErrors.length > 0) console.log('PHASE2_CONSOLE_ERRORS:', consoleErrors.slice(0, 5));
    } finally {
      if (createdJobId) await request.delete(`${BASE_URL}/api/media/import/jobs/${createdJobId}`).catch(() => {});
      if (createdMediaId) await request.delete(`${BASE_URL}/api/media/${createdMediaId}`).catch(() => {});
    }
  });

  test('Restricted/embedding-disabled YouTube record renders clean recovery fallback UI instead of browser error', async ({
    page,
    request,
  }) => {
    let createdMediaId: number | null = null;
    try {
      // Import and mark as EMBEDDING_DISABLED via playback-status endpoint
      const imp = await request.post(`${BASE_URL}/api/media/import/execute`, {
        data: {
          url: PUBLIC_YT_URL,
          customTitle: 'E2E Restricted Embed Test',
          allowDuplicate: true,
        },
      });
      const outcome = await imp.json();
      createdMediaId = outcome.item?.id ?? null;
      const jobId = outcome.job?.id ?? null;

      await request.post(`${BASE_URL}/api/media/${createdMediaId}/playback-status`, {
        data: {
          compatibilityStatus: 'EMBEDDING_DISABLED',
          error: { code: 'YOUTUBE_EMBED_DISABLED', providerCode: 101 },
        },
      });

      await request.post(`${BASE_URL}/api/media/${createdMediaId}/present`, {
        data: { slideIndex: 0 },
      });

      await page.goto(`${BASE_URL}/present`, { waitUntil: 'domcontentloaded' });
      const fallback = page.getByTestId('embed-player-fallback');
      await expect(fallback).toBeVisible({ timeout: 10000 });
      await expect(fallback).toHaveAttribute('data-error-code', 'YOUTUBE_EMBED_DISABLED');
      await expect(fallback.getByText('Embedding disabled by video owner')).toBeVisible();
      await expect(fallback.getByRole('button', { name: 'Open on YouTube' })).toBeVisible();
      await expect(fallback.getByRole('button', { name: 'Copy Original Link' })).toBeVisible();

      await page.screenshot({ path: 'test-results/phase2_youtube_fallback.png', fullPage: true });
      await request.post(`${BASE_URL}/api/presentation/hide`).catch(() => {});
      if (jobId) await request.delete(`${BASE_URL}/api/media/import/jobs/${jobId}`).catch(() => {});
    } finally {
      if (createdMediaId) await request.delete(`${BASE_URL}/api/media/${createdMediaId}`).catch(() => {});
    }
  });
});

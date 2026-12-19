import { test, expect } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:3000';

test.describe('Churchly Universal Media Library & Smart Link Import E2E', () => {
  test('Smart Link Import: blocks SSRF URL, analyzes & imports YouTube embed, opens Universal Viewer, projects authorized iframe, cleans up', async ({ page, request }) => {
    const consoleErrors: string[] = [];
    const serverErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore expected 400 console noise from deliberate SSRF rejection test
        if (!text.includes('status of 400') && !text.includes('Failed to load resource: the server responded with a status of 400')) {
          consoleErrors.push(text);
        }
      }
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    const ytUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    const testTitle = '__E2E_YT_SMART_IMPORT__';

    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });

      // Navigate to Media Library
      await page.getByTestId('nav-section-mediaLibrary').click();
      await expect(page.getByTestId('smart-import-url-input')).toBeVisible({ timeout: 10_000 });

      // 1. Deliberately submit SSRF URL and verify clear error card appears
      await page.getByTestId('smart-import-url-input').fill('http://169.254.169.254/latest/meta-data/');
      await page.getByTestId('smart-import-analyze-btn').click();
      await expect(page.getByTestId('smart-import-error-card')).toBeVisible({ timeout: 10_000 });

      // 2. Analyze valid YouTube URL
      await page.getByTestId('smart-import-url-input').fill(ytUrl);
      await page.getByTestId('smart-import-analyze-btn').click();
      const previewCard = page.getByTestId('smart-import-preview-card');
      await expect(previewCard).toBeVisible({ timeout: 15_000 });

      // Edit title before confirming
      const titleInput = previewCard.locator('input[type="text"]').first();
      await titleInput.fill(testTitle);

      // Confirm import
      await page.getByTestId('smart-import-confirm-btn').click();
      await expect(page.getByTestId('smart-import-status')).toBeVisible({ timeout: 15_000 });

      // 3. Verify item appears in Media Library with Embed badge
      const itemHeading = page.getByRole('heading', { name: testTitle });
      await expect(itemHeading).toBeVisible({ timeout: 10_000 });

      // 4. Open item in UniversalMediaViewer
      await page.getByRole('button', { name: `Open ${testTitle}` }).click();
      const viewer = page.getByTestId('universal-media-viewer');
      await expect(viewer).toBeVisible({ timeout: 10_000 });
      await expect(viewer).toHaveAttribute('data-viewer-kind', 'embed_video');
      await expect(viewer.locator('iframe')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);

      // 5. Send to Projector & verify authorized iframe renders in Audience Display (/present)
      await page.getByTestId('universal-viewer-project-btn').click();
      await page.waitForTimeout(400);

      const projectorPage = await page.context().newPage();
      await projectorPage.goto(`${BASE_URL}/present`, { waitUntil: 'domcontentloaded' });
      const projIframe = projectorPage.locator('iframe').first();
      await expect(projIframe).toBeVisible({ timeout: 10_000 });
      await expect(projIframe).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
      await projectorPage.close();

      // Screenshot of Universal Media Viewer open in Media Center
      await page.screenshot({ path: 'test-results/universal_media_viewer_e2e.png' });

      // Close viewer back to library
      await viewer.locator('header').getByRole('button', { name: /Back to Library|العودة للمكتبة/i }).click();
      await expect(viewer).toBeHidden();

      // Clean screenshot of Media Library with Smart Import Panel
      await page.screenshot({ path: 'test-results/universal_media_library_e2e.png' });

      expect(consoleErrors).toEqual([]);
      expect(serverErrors).toEqual([]);
    } finally {
      // Clean up test media items and test import jobs via API
      const mediaRes = await request.get(`${BASE_URL}/api/media`);
      if (mediaRes.ok()) {
        const list = await mediaRes.json();
        const items = Array.isArray(list) ? list : list.items || [];
        for (const it of items) {
          if (it.title === testTitle || it.source_url?.includes('dQw4w9WgXcQ')) {
            await request.delete(`${BASE_URL}/api/media/${it.id}`);
          }
        }
      }
      const jobsRes = await request.get(`${BASE_URL}/api/media/import/jobs?limit=50`);
      if (jobsRes.ok()) {
        const jobs = await jobsRes.json();
        for (const j of Array.isArray(jobs) ? jobs : []) {
          if (j.source_url?.includes('dQw4w9WgXcQ')) {
            await request.delete(`${BASE_URL}/api/media/import/jobs/${encodeURIComponent(j.id)}`);
          }
        }
      }
      await request.post(`${BASE_URL}/api/presentation/hide`).catch(() => {});
    }
  });
});

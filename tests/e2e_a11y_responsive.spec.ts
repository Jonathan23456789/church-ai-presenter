import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const BASE_URL = 'http://127.0.0.1:3000';

async function dismissRecoveryIfOpen(page: import('@playwright/test').Page) {
  const btn = page.getByTestId('recovery-start-new-btn');
  if (await btn.isVisible({ timeout: 1200 }).catch(() => false)) {
    await btn.click();
    await page.waitForTimeout(250);
  }
}

test.describe('Churchly Accessibility (axe-core WCAG 2.1 AA), 1024x768 Viewport & Full Workflow E2E', () => {
  test('A11Y-01: Run axe-core WCAG 2.1 AA audit across core routes and navigation views', async ({ page }) => {
    const sections = [
      { id: 'live', name: 'Live Control' },
      { id: 'bibleHymns', name: 'Bible & Hymns' },
      { id: 'presentations', name: 'Presentations' },
      { id: 'mediaLibrary', name: 'Media & Planner' },
      { id: 'aiAssistant', name: 'AI Assistant' },
      { id: 'liveStudio', name: 'Live Studio' },
      { id: 'settings', name: 'Settings' },
    ];

    const report: Array<{
      view: string;
      critical: number;
      serious: number;
      moderate: number;
      minor: number;
      rules: string[];
    }> = [];

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);

    for (const sec of sections) {
      await page.getByTestId(`nav-section-${sec.id}`).click();
      await page.waitForTimeout(350);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze();
      const counts = { critical: 0, serious: 0, moderate: 0, minor: 0 };
      for (const v of results.violations) {
        if (v.impact === 'critical') counts.critical += 1;
        else if (v.impact === 'serious') counts.serious += 1;
        else if (v.impact === 'moderate') counts.moderate += 1;
        else counts.minor += 1;
      }
      report.push({
        view: sec.name,
        ...counts,
        rules: results.violations.map((v) => `${v.impact}:${v.id}(${v.nodes.length})`),
      });
    }

    for (const route of ['/stage', '/remote']) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const counts = { critical: 0, serious: 0, moderate: 0, minor: 0 };
      for (const v of results.violations) {
        if (v.impact === 'critical') counts.critical += 1;
        else if (v.impact === 'serious') counts.serious += 1;
        else if (v.impact === 'moderate') counts.moderate += 1;
        else counts.minor += 1;
      }
      report.push({
        view: route,
        ...counts,
        rules: results.violations.map((v) => `${v.impact}:${v.id}(${v.nodes.length})`),
      });
    }

    console.log('[AXE-CORE WCAG REPORT]', JSON.stringify(report));
    const totalCritical = report.reduce((acc, r) => acc + r.critical, 0);
    expect(totalCritical).toBe(0);
  });

  test('RESP-1024: Small Desktop / Landscape Tablet (1024x768) layout & zero overflow + Ctrl+K keyboard flow', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);

    // Keyboard Ctrl+K shortcut opens Global Search modal, Escape closes it
    await page.keyboard.press('Control+k');
    const searchInput = page.locator('input[type="search"], input[placeholder*="بحث"], input[placeholder*="Search"]').first();
    await expect(searchInput).toBeVisible({ timeout: 5000 });
    await page.keyboard.press('Escape');

    // Measure browser Navigation & Paint timing metrics
    const perfMetrics = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      return {
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : 0,
        loadEventEndMs: nav ? Math.round(nav.loadEventEnd) : 0,
        ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : 0,
        fcpMs: fcp ? Math.round(fcp.startTime) : 0,
        transferSizeKb: nav ? Number((nav.transferSize / 1024).toFixed(1)) : 0,
      };
    });
    console.log('[BROWSER PERF METRICS]', JSON.stringify(perfMetrics));
    await page.screenshot({ path: 'test-results/resp_1024x768.png' });
  });

  test('E2E-BIBLE-PROJECTOR: Search John 3:16 in Bible Library -> Present Live -> /present shows verse text', async ({ page, context }) => {
    const projector = await context.newPage();
    await projector.goto(`${BASE_URL}/present`, { waitUntil: 'networkidle' });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await page.getByTestId('nav-section-bibleHymns').click();
    await page.getByTestId('bible-hymns-subtab-bible').click();

    const searchInput = page.locator('input[placeholder*="ابحث"], input[placeholder*="Search"]').first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('يوحنا 3:16');
    await searchInput.press('Enter');

    const presentBtn = page.getByRole('button', { name: /عرض الآيات المحددة|عرض مباشر|Present Live|Present Selected/i }).first();
    await expect(presentBtn).toBeVisible({ timeout: 10000 });
    await presentBtn.click();

    await expect(projector.locator('text=/يوحنا 3:16|John 3:16/i').first()).toBeVisible({ timeout: 10000 });
    await expect(projector.locator('text=/أَحَبَّ|أحب الله العالم|so loved the world/i').first()).toBeVisible({ timeout: 10000 });
    await projector.screenshot({ path: 'test-results/e2e_bible_projector_john3_16.png' });
    await projector.close();
  });

  test('E2E-PLANNER-CRUD: Service Planner create -> persist across reload -> delete cleanup', async ({ page, request }) => {
    const planTitle = `E2E Plan ${Date.now()}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await page.getByTestId('nav-section-mediaLibrary').click();
    await page.getByTestId('media-library-subtab-planner').click();

    const titleInput = page.getByTestId('planner-title-input');
    await expect(titleInput).toBeVisible({ timeout: 10000 });
    await titleInput.fill(planTitle);

    const saveBtn = page.getByRole('button', { name: /حفظ الخطة|Save Plan/i }).first();
    await saveBtn.click();
    await expect(page.locator(`text=${planTitle}`).first()).toBeVisible({ timeout: 10000 });

    // Clean up via API after reload verification
    await page.reload({ waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await page.getByTestId('nav-section-mediaLibrary').click();
    await page.getByTestId('media-library-subtab-planner').click();
    await expect(page.locator(`text=${planTitle}`).first()).toBeVisible({ timeout: 10000 });

    const listRes = await request.get(`${BASE_URL}/api/service-plans?q=${encodeURIComponent(planTitle)}`);
    const plans = (await listRes.json()) as Array<{ id: number }>;
    for (const p of plans) {
      await request.delete(`${BASE_URL}/api/service-plans/${p.id}`);
    }
  });
});

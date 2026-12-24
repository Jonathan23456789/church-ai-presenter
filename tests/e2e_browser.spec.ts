import { test, expect } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:3000';

async function dismissRecoveryIfOpen(page: import('@playwright/test').Page) {
  const btn = page.getByTestId('recovery-start-new-btn');
  if (await btn.isVisible({ timeout: 1200 }).catch(() => false)) {
    await btn.click();
    await page.waitForTimeout(250);
  }
}

test.describe('Churchly Real Browser E2E — Responsive Viewports & Core Shell', () => {
  test('TC-01: Desktop (1920x1080) boot, zero horizontal overflow, console/network clean, search & quick service work', async ({ page }) => {
    const consoleErrors: string[] = [];
    const serverErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);

    await expect(page.getByTestId('nav-section-live')).toBeVisible();
    await expect(page.getByTestId('nav-section-settings')).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);

    // Toggle Quick Service mode and back
    await page.getByTestId('toggle-quick-service').click();
    await page.waitForTimeout(250);
    await page.getByTestId('toggle-quick-service').click();

    // Open Global Search modal and type query
    await page.getByTestId('open-global-search').click();
    const searchInput = page.locator('input[type="search"], input[placeholder*="بحث"], input[placeholder*="Search"]').first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('الله');
    await page.waitForTimeout(350);
    await page.keyboard.press('Escape');

    // Toggle UI theme dark <-> light
    await page.getByTestId('topbar-toggle-theme').click();
    await page.waitForTimeout(150);
    await page.getByTestId('topbar-toggle-theme').click();

    await page.screenshot({ path: 'test-results/tc01_desktop_1920.png', fullPage: true });
    expect(consoleErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });

  test('TC-02: Laptop (1366x768) navigation & viewport integrity', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await expect(page.getByTestId('nav-section-bibleHymns')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);
    await page.screenshot({ path: 'test-results/tc02_laptop_1366.png' });
  });

  test('TC-03: Tablet (768x1024) responsive mobile bottom bar & More sheet', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();
    await page.getByTestId('mobile-nav-more').click();
    await expect(page.getByTestId('mobile-nav-settings')).toBeVisible();
    await page.getByTestId('mobile-nav-settings').click();
    await expect(page.getByTestId('settings-subtab-database')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);
    await page.screenshot({ path: 'test-results/tc03_tablet_768.png' });
  });

  test('TC-04: Mobile (390x844) layout & tab switching', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();
    await page.getByTestId('mobile-nav-bibleHymns').click();
    await expect(page.getByTestId('bible-hymns-subtab-bible')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);
    await page.screenshot({ path: 'test-results/tc04_mobile_390.png' });
  });

  test('TC-05: Compact Mobile (360x800) layout & zero horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();
    await page.getByTestId('mobile-nav-aiAssistant').click();
    await expect(page.locator('textarea, input[type="text"]').first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);
    await page.screenshot({ path: 'test-results/tc05_mobile_360.png' });
  });

  test('TC-06: Dedicated secondary routes (/present, /stage, /remote) render cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    for (const route of ['/present', '/stage', '/remote']) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
      const bodyLen = await page.evaluate(() => document.body.innerText.trim().length);
      if (route === '/present') {
        // Projector page shows black screen or current slide cleanly without crash
        await expect(page.locator('#root')).toBeAttached();
      } else {
        expect(bodyLen).toBeGreaterThan(0);
      }
    }
  });
});

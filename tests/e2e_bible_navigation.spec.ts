import { expect, test } from '@playwright/test';

const BASE = 'http://127.0.0.1:3000';

async function waitStudio(page: import('@playwright/test').Page) {
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      await page.goto(BASE, { waitUntil: 'domcontentloaded' });
      break;
    } catch {
      if (attempt === 7) throw new Error('Server did not respond in time');
      await page.waitForTimeout(1000);
    }
  }
  await Promise.race([
    page.waitForSelector('[data-testid="nav-section-bibleHymns"]', { timeout: 15_000 }),
    page.waitForSelector('[data-testid="mobile-bottom-nav"]', { timeout: 15_000 }),
  ]);
  const recoveryBtn = page.getByTestId('recovery-start-new-btn');
  if (await recoveryBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
    await recoveryBtn.click();
    await recoveryBtn.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }
}

test.describe('Universal Bible Navigation UX Suite', () => {
  test('Direct Book/Chapter/Verse switching & all Reading Modes after Genesis 5:3 lookup (no return to search)', async ({ page }) => {
    const serverErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await waitStudio(page);

    // Open Bible & Hymns workspace
    await page.getByTestId('nav-section-bibleHymns').click();
    await page.getByTestId('bible-hymns-subtab-bible').click();

    await expect(page.getByTestId('bible-nav-book-select')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('bible-nav-chapter-select')).toBeVisible();
    await expect(page.getByTestId('bible-nav-verse-select')).toBeVisible();

    // Verify all 66 books loaded
    const bookOptionCount = await page.getByTestId('bible-nav-book-select').locator('option').count();
    expect(bookOptionCount).toBe(66);

    // 1. Search "Genesis 5:3"
    await page.getByTestId('bible-search-input').fill('Genesis 5:3');
    await page.getByTestId('bible-search-submit').click();

    await expect(page.getByTestId('bible-nav-book-select')).toHaveValue('GEN', { timeout: 10_000 });
    await expect(page.getByTestId('bible-nav-chapter-select')).toHaveValue('5');
    await expect(page.getByTestId('bible-nav-verse-select')).toHaveValue('3');

    // 2. Immediately switch to Genesis 5:4 via Verse dropdown without returning to search
    await page.getByTestId('bible-nav-verse-select').selectOption('4');
    await expect(page.getByTestId('bible-nav-verse-select')).toHaveValue('4');
    await expect(page.getByTestId('bible-verse-row-4')).toBeVisible();

    // 3. Switch directly to Genesis 6 via Chapter dropdown
    await page.getByTestId('bible-nav-chapter-select').selectOption('6');
    await expect(page.getByTestId('bible-nav-chapter-select')).toHaveValue('6');
    await expect(page.getByTestId('bible-nav-verse-select')).toHaveValue('1');

    // 4. Switch directly to Exodus 1 via Book dropdown
    await page.getByTestId('bible-nav-book-select').selectOption('EXO');
    await expect(page.getByTestId('bible-nav-book-select')).toHaveValue('EXO');
    await expect(page.getByTestId('bible-nav-chapter-select')).toHaveValue('1');
    await expect(page.getByTestId('bible-nav-verse-select')).toHaveValue('1');

    // 5. Return to Genesis 5:32 and test Single-Verse mode + cross-chapter rollover
    await page.getByTestId('bible-nav-book-select').selectOption('GEN');
    await page.getByTestId('bible-nav-chapter-select').selectOption('5');
    await expect(page.getByTestId('bible-verse-row-32')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('bible-nav-verse-select').selectOption('32');

    await page.getByTestId('bible-nav-mode-single').click();
    await expect(page.getByTestId('bible-single-verse-card')).toBeVisible();
    await expect(page.getByTestId('bible-single-verse-card')).toContainText('5:32');

    // Next Verse steps cleanly across chapter boundary to Genesis 6:1
    await page.getByTestId('bible-nav-next').click();
    await expect(page.getByTestId('bible-nav-chapter-select')).toHaveValue('6', { timeout: 10_000 });
    await expect(page.getByTestId('bible-nav-verse-select')).toHaveValue('1');
    await expect(page.getByTestId('bible-single-verse-card')).toContainText('6:1');

    // Prev Verse rolls cleanly back to Genesis 5:32 (last verse of chapter 5)
    await page.getByTestId('bible-nav-prev').click();
    await expect(page.getByTestId('bible-nav-chapter-select')).toHaveValue('5', { timeout: 10_000 });
    await expect(page.getByTestId('bible-nav-verse-select')).toHaveValue('32');

    // 6. Test Verse-by-Verse mode
    await page.getByTestId('bible-nav-mode-verseByVerse').click();
    await expect(page.getByTestId('bible-verse-by-verse-list')).toBeVisible();
    await page.getByTestId('bible-nav-prev').click();
    await expect(page.getByTestId('bible-nav-verse-select')).toHaveValue('31');

    // Switch back to Full Chapter mode
    await page.getByTestId('bible-nav-mode-chapter').click();
    await expect(page.getByTestId('bible-verse-row-1')).toBeVisible();

    // 7. Test Reading Mode preserves active position (GEN 5:31) and provides full navigation
    await page.getByTestId('bible-reading-mode-tab').click();
    await expect(page.getByTestId('reading-nav-book-select')).toHaveValue('GEN', { timeout: 10_000 });
    await expect(page.getByTestId('reading-nav-chapter-select')).toHaveValue('5');
    await expect(page.getByTestId('reading-nav-verse-select')).toHaveValue('31');

    await page.getByTestId('reading-nav-mode-single').click();
    await expect(page.getByTestId('reading-mode-single-verse-card')).toBeVisible();
    await page.getByTestId('reading-nav-next').click();
    await expect(page.getByTestId('reading-nav-verse-select')).toHaveValue('32');

    await page.getByTestId('reading-nav-mode-verseByVerse').click();
    await expect(page.getByTestId('reading-mode-verse-by-verse-list')).toBeVisible();

    // 8. Test Study Drawer navigator updates reader without closing drawer
    await page.getByTestId('bible-study-toggle').click();
    await expect(page.getByTestId('bible-study-drawer')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('drawer-nav-book-select').selectOption('EXO');
    await expect(page.getByTestId('reading-nav-book-select')).toHaveValue('EXO');
    await page.getByTestId('bible-study-toggle').click();

    // 9. Test Parallel Compare View in Single-Verse & Chapter modes
    await page.getByTestId('bible-compare-toggle').click();
    await expect(page.getByTestId('parallel-bible-view')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('bible-nav-mode-single').click();
    await expect(page.getByTestId('parallel-single-verse-card')).toBeVisible();
    await page.getByTestId('bible-nav-mode-chapter').click();
    await page.getByTestId('bible-compare-toggle').click();

    // Return to Reader and check English LTR switch & RTL/LTR zero overflow
    await page.getByText(/Reader|القارئ/).first().click();

    // Verify no horizontal overflow in RTL and LTR
    const rtlOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(rtlOverflow).toBeLessThanOrEqual(2);

    const langToggle = page.locator('button[title="English Interface"], button[title="الواجهة العربية"]').first();
    if (await langToggle.isVisible().catch(() => false)) {
      await langToggle.click();
      await page.waitForTimeout(250);
      const ltrOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(ltrOverflow).toBeLessThanOrEqual(2);
      await langToggle.click();
    }

    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });

  test('Quick Service, Global Search Browse, Audience Bible, Mobile Remote Bible & Mobile Responsive layout', async ({ page }) => {
    const serverErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    // Mobile viewport check on Quick Service + Mobile Bottom Nav Bible tab
    await page.setViewportSize({ width: 390, height: 844 });
    await waitStudio(page);

    await page.getByTestId('mobile-nav-bibleHymns').click();
    await expect(page.getByTestId('bible-nav-book-select')).toBeVisible({ timeout: 10_000 });
    const mobileBibleOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(mobileBibleOverflow).toBeLessThanOrEqual(2);

    await page.getByTestId('toggle-quick-service').click();
    await page.getByTestId('quick-service-bible-browser-toggle').click();
    await expect(page.getByTestId('qs-bible-nav-book-select')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('qs-bible-nav-book-select').selectOption('GEN');
    await page.getByTestId('qs-bible-nav-chapter-select').selectOption('5');
    await page.getByTestId('qs-bible-nav-verse-select').selectOption('3');
    await expect(page.getByTestId('qs-bible-nav-panel')).toContainText('5:3');

    const mobileStudioOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(mobileStudioOverflow).toBeLessThanOrEqual(2);

    // Global Search modal -> Browse Bible directly
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('open-global-search').click();
    await page.getByTestId('global-search-browse-bible-btn').click();
    await expect(page.getByTestId('global-bible-nav-book-select')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('global-bible-nav-book-select').selectOption('GEN');
    await page.getByTestId('global-bible-nav-chapter-select').selectOption('5');
    await page.getByTestId('global-bible-nav-verse-select').selectOption('4');
    await expect(page.getByTestId('global-bible-nav-panel')).toContainText('5:4');
    await page.keyboard.press('Escape');

    // Public Audience Page (/audience) Bible tab
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/audience`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('audience-tab-bible').click();
    await expect(page.getByTestId('audience-nav-book-select')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('audience-nav-book-select').selectOption('GEN');
    await page.getByTestId('audience-nav-chapter-select').selectOption('5');
    await page.getByTestId('audience-nav-verse-select').selectOption('3');
    await page.getByTestId('audience-nav-mode-single').click();
    await expect(page.getByTestId('audience-single-verse-card')).toContainText('5:3');
    await page.getByTestId('audience-nav-next').click();
    await expect(page.getByTestId('audience-nav-verse-select')).toHaveValue('4');

    const audienceOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(audienceOverflow).toBeLessThanOrEqual(2);

    // Mobile Remote Page (/remote) Bible tab
    const infoRes = await page.request.get(`${BASE}/api/remote/info`);
    expect(infoRes.ok()).toBeTruthy();
    const infoJson = (await infoRes.json()) as { pairingCode: string };
    await page.goto(`${BASE}/remote?code=${encodeURIComponent(infoJson.pairingCode)}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('remote-nav-book-select')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('remote-nav-book-select').selectOption('GEN');
    await page.getByTestId('remote-nav-chapter-select').selectOption('5');
    await page.getByTestId('remote-nav-verse-select').selectOption('3');
    await page.getByTestId('remote-nav-mode-single').click();
    await expect(page.getByTestId('remote-single-verse-card')).toContainText('5:3');

    const remoteOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(remoteOverflow).toBeLessThanOrEqual(2);

    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});

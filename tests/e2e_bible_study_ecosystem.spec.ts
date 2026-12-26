import { expect, test } from '@playwright/test';

const BASE = 'http://127.0.0.1:3000';

async function waitStudio(page: import('@playwright/test').Page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await Promise.race([
    page.waitForSelector('[data-testid="nav-section-bibleHymns"]', { timeout: 15_000 }),
    page.waitForSelector('[data-testid="mobile-bottom-nav"]', { timeout: 15_000 }),
  ]);
  const recoveryBtn = page.getByTestId('recovery-start-new-btn');
  if (await recoveryBtn.isVisible({ timeout: 800 }).catch(() => false)) {
    await recoveryBtn.click();
    await recoveryBtn.waitFor({ state: 'hidden', timeout: 4000 }).catch(() => {});
  }
}

test.describe('Bible Study Ecosystem Upgrade E2E', () => {
  test('Plans CRUD, Flexible Unlinked/Multi-Passage Study Sessions, Commentary Center, Compare Modes & AI Assistant', async ({ page }) => {
    const serverErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await waitStudio(page);

    await page.getByTestId('nav-section-bibleHymns').click();
    await page.getByTestId('bible-hymns-subtab-bible').click();
    await expect(page.getByTestId('bible-plans-tab')).toBeVisible({ timeout: 10_000 });

    // 1. Reading Plans: Add custom plan, verify, and delete cleanly
    await page.getByTestId('bible-plans-tab').click();
    await expect(page.getByTestId('bible-reading-plans-view')).toBeVisible();
    await page.getByTestId('plan-add-btn').click();
    await expect(page.getByTestId('plan-builder-form')).toBeVisible();
    await page.getByTestId('plan-title-input').fill('E2E Study Plan');
    await page.getByTestId('plan-save-btn').click();
    await expect(page.getByText('E2E Study Plan').first()).toBeVisible({ timeout: 8_000 });
    // Delete created plan via inline confirm
    await page.getByTestId('plan-delete-btn').first().click();
    await page.getByTestId('plan-delete-confirm-btn').first().click();

    // 2. Study Sessions: Create unlinked session, attach Bible link & extra passage, then delete
    await page.getByTestId('bible-study-sessions-tab').click();
    await expect(page.getByTestId('bible-study-sessions-panel')).toBeVisible();
    await page.getByTestId('study-session-create-link-toggle').uncheck();
    await page.getByTestId('study-session-new-title').fill('E2E Unlinked Session');
    await page.getByTestId('study-session-create-btn').click();
    await expect(page.getByTestId('study-session-unlinked-label')).toBeVisible({ timeout: 8_000 });
    await page.getByTestId('study-session-toggle-link-editor').click();
    await page.getByTestId('study-session-save-primary-link-btn').click();
    await expect(page.getByTestId('study-session-primary-link')).toBeVisible({ timeout: 8_000 });
    // Cleanup session
    const deleteBtn = page.getByLabel('Delete study session E2E Unlinked Session');
    if (await deleteBtn.isVisible().catch(() => false)) {
      await deleteBtn.click();
    }

    // 3. Commentaries & Interpretation Center (curated JHN 3 + honest missing OBA 1)
    await page.getByTestId('bible-nav-book-select').selectOption('JHN');
    await page.getByTestId('bible-nav-chapter-select').selectOption('3');
    await page.getByTestId('bible-commentary-tab').click();
    await expect(page.getByTestId('bible-commentary-center')).toBeVisible();
    await expect(page.getByTestId('commentary-methods-list')).toBeVisible();
    await page.getByTestId('commentary-tab-traditions').click();
    await expect(page.getByTestId('commentary-traditions-list')).toBeVisible();
    await page.getByTestId('commentary-tab-patristic').click();
    await expect(page.getByTestId('commentary-patristic-list')).toBeVisible();
    await page.getByTestId('commentary-tab-differences').click();
    await expect(page.getByTestId('commentary-differences-list')).toBeVisible();

    // Unseeded book shows honest missing-source state
    await page.getByTestId('bible-nav-book-select').selectOption('OBA');
    await expect(page.getByTestId('research-missing-source-state')).toBeVisible({ timeout: 8_000 });

    // Switch back to JHN 3 for Compare & Research + AI Assistant
    await page.getByTestId('bible-nav-book-select').selectOption('JHN');
    await page.getByTestId('bible-nav-chapter-select').selectOption('3');

    // 4. Compare & Research Workspace (Translations, Interpretations, Perspectives)
    await page.getByTestId('bible-compare-research-tab').click();
    await expect(page.getByTestId('parallel-bible-view')).toBeVisible();
    await page.getByTestId('compare-mode-interpretations').click();
    await expect(page.getByTestId('compare-interpretations-panel')).toBeVisible();
    await page.getByTestId('compare-mode-perspectives').click();
    await expect(page.getByTestId('compare-perspectives-panel')).toBeVisible();
    await page.getByTestId('compare-mode-translations').click();

    // 5. AI Assistant with Method/Tradition context & explicit cloud guard
    await page.getByTestId('bible-ai-assistant-tab').click();
    await expect(page.getByTestId('bible-study-assistant-panel')).toBeVisible();
    await page.getByTestId('bible-ai-method-select').selectOption('typological');
    await page.getByTestId('bible-ai-tradition-select').selectOption('oriental_orthodox');
    await page.getByTestId('bible-ai-query-input').fill('Explain John 3:16');
    await page.getByTestId('bible-ai-submit-btn').click();
    await expect(page.getByTestId('bible-ai-verbatim-scripture-card')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('bible-ai-perspectives-section')).toBeVisible();

    // Explicit opt-in guard blocks Gemini without checkbox
    await page.getByTestId('ai-provider-gemini-btn').click();
    await page.getByTestId('bible-ai-submit-btn').click();
    await expect(page.getByTestId('bible-ai-error-banner')).toBeVisible();

    // Mobile overflow sanity check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('bible-compare-research-tab').click();
    await page.getByTestId('compare-mode-perspectives').click();
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    expect(hasOverflow).toBe(false);

    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });

  test('Projector /present renders true edge-to-edge fullscreen without outer black margins on 16:9 and 4:3', async ({ page }) => {
    // Present JHN 3:16 bilingual via API first
    await page.goto(`${BASE}/present`, { waitUntil: 'domcontentloaded' });
    await page.request.post(`${BASE}/api/presentation/bible/compare`, {
      data: { bookCode: 'JHN', chapter: 3, verseStart: 16, verseEnd: 16, groupSize: 1 },
    });

    for (const vp of [
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(400);
      const stage = page.getByTestId('projector-calibrated-stage');
      await expect(stage).toBeVisible({ timeout: 10_000 });
      const metrics = await stage.evaluate((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return {
          paddingTop: style.paddingTop,
          paddingRight: style.paddingRight,
          paddingBottom: style.paddingBottom,
          paddingLeft: style.paddingLeft,
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          vw: window.innerWidth,
          vh: window.innerHeight,
          scrollX: document.documentElement.scrollWidth > window.innerWidth + 1,
          scrollY: document.documentElement.scrollHeight > window.innerHeight + 1,
        };
      });
      expect(metrics.paddingTop).toBe('0px');
      expect(metrics.paddingRight).toBe('0px');
      expect(metrics.paddingBottom).toBe('0px');
      expect(metrics.paddingLeft).toBe('0px');
      expect(metrics.width).toBe(metrics.vw);
      expect(metrics.height).toBe(metrics.vh);
      expect(metrics.scrollX).toBe(false);
      expect(metrics.scrollY).toBe(false);
    }
  });
});

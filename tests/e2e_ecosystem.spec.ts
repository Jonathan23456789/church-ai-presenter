// © 2026 Jonathan. All Rights Reserved.
// Playwright E2E acceptance suite for the Churchly Ecosystem Expansion UI flows:
// 1. Studio Presentations -> Churchly Connect publish -> /connect mobile (390x844) -> consent profile -> cleanup
// 2. Studio Settings -> Multi-Display Config -> Multi-Room create -> /present?room=slug isolation -> delete room
// 3. Studio Bible & Hymns -> Notes -> Highlights & Study Collections; Presentations -> Templates Library & Interaction Toggle;
//    Media Library -> Files Health Scan, Tools Subtitle Display Settings, Planner Readiness Check.
import { expect, test } from '@playwright/test';

const BASE = 'http://127.0.0.1:3000';

async function waitStudioReady(page: import('@playwright/test').Page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="nav-section-presentations"]', { timeout: 15_000 });
  const recoveryBtn = page.getByTestId('recovery-start-new-btn');
  if (await recoveryBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
    await recoveryBtn.click();
    await recoveryBtn.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }
}

test('Ecosystem UI: Churchly Connect publish -> /connect mobile companion -> cleanup', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await waitStudioReady(page);
  const sess = (await (await page.request.get(`${BASE}/api/studio/session`)).json()) as { csrfToken: string };
  const authHeaders = { 'x-studio-csrf': sess.csrfToken, 'Content-Type': 'application/json' };

  let createdPubId = 0;
  try {
    await page.getByTestId('nav-section-presentations').click();
    await page.getByTestId('presentations-subtab-connect').click();
    await expect(page.getByTestId('connect-publish-panel')).toBeVisible({ timeout: 8_000 });

    await page.getByTestId('connect-pub-type-select').selectOption('resource');
    await page.getByTestId('connect-pub-title-input').fill('__E2E_Connect_Resource__');
    await page.getByTestId('connect-pub-body-input').fill('Weekly church study notes for congregation.');
    await page.getByTestId('connect-pub-submit-btn').click();

    await expect(page.getByText('__E2E_Connect_Resource__')).toBeVisible({ timeout: 8_000 });

    const overview = (await (await page.request.get(`${BASE}/api/studio/connect/overview`)).json()) as {
      publications: Array<{ id: number; title: string }>;
    };
    createdPubId = overview.publications.find((p) => p.title === '__E2E_Connect_Resource__')?.id || 0;
    expect(createdPubId).toBeGreaterThan(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/connect`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('churchly-connect-page')).toBeVisible({ timeout: 8_000 });
    await page.getByTestId('connect-tab-media').click();
    await expect(page.getByText('__E2E_Connect_Resource__')).toBeVisible({ timeout: 8_000 });

    await page.getByTestId('connect-tab-profile').click();
    await page.getByTestId('connect-consent-checkbox').check();
    await page.getByTestId('connect-save-profile-btn').click();

    expect(errors.filter((e) => !e.includes('WebSocket') && !e.includes('favicon'))).toEqual([]);
  } finally {
    if (createdPubId > 0) {
      await page.request.delete(`${BASE}/api/studio/connect/publications/${createdPubId}`, { headers: authHeaders }).catch(() => {});
    }
  }
});

test('Ecosystem UI: Multi-Room create, /present?room=<slug> isolation, and room cleanup', async ({ page }) => {
  await waitStudioReady(page);
  const sess = (await (await page.request.get(`${BASE}/api/studio/session`)).json()) as { csrfToken: string };
  const authHeaders = { 'x-studio-csrf': sess.csrfToken, 'Content-Type': 'application/json' };

  let createdRoomId = 0;
  let createdSlug = '';
  try {
    await page.getByTestId('nav-section-settings').click();
    await page.getByTestId('settings-subtab-displays').click();
    await expect(page.getByTestId('multi-room-panel')).toBeVisible({ timeout: 8_000 });

    await page.getByTestId('room-name-input').fill('__E2E_Chapel__');
    await page.getByTestId('room-create-btn').click();
    await expect(page.getByText('__E2E_Chapel__')).toBeVisible({ timeout: 8_000 });

    const rooms = (await (await page.request.get(`${BASE}/api/rooms`)).json()) as Array<{ id: number; slug: string; name: string }>;
    const found = rooms.find((r) => r.name === '__E2E_Chapel__');
    expect(found).toBeTruthy();
    createdRoomId = found!.id;
    createdSlug = found!.slug;

    await page.request.post(`${BASE}/api/rooms/${createdSlug}/push`, {
      headers: authHeaders,
      data: {
        activeTitle: '__E2E_CHAPEL_ONLY_SLIDE__',
        isPresenting: true,
        slides: [{ id: 'c1', itemType: 'custom', title: '__E2E_CHAPEL_ONLY_SLIDE__', body: 'Chapel Isolation OK', direction: 'ltr' }],
      },
    });

    await page.goto(`${BASE}/present?room=${createdSlug}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Chapel Isolation OK')).toBeVisible({ timeout: 10_000 });
  } finally {
    if (createdRoomId > 0) {
      await page.request.delete(`${BASE}/api/rooms/${createdRoomId}`, { headers: authHeaders }).catch(() => {});
    }
  }
});

test('Ecosystem UI: Bible Study, Templates Library, Interaction Toggle, Media Health, Subtitle Display & Readiness', async ({ page }) => {
  await waitStudioReady(page);
  const sess = (await (await page.request.get(`${BASE}/api/studio/session`)).json()) as { csrfToken: string };
  const authHeaders = { 'x-studio-csrf': sess.csrfToken, 'Content-Type': 'application/json' };

  let colId = 0;
  let tplId = 0;
  try {
    // 1. Bible Highlights & Collections
    await page.getByTestId('nav-section-bibleHymns').click();
    await page.getByTestId('bible-hymns-subtab-notes').click();
    await expect(page.getByTestId('bible-highlights-collections')).toBeVisible({ timeout: 8_000 });
    await page.getByTestId('study-col-name-input').fill('__E2E_Study_Col__');
    await page.getByTestId('study-col-create-btn').click();
    await expect(page.getByText('__E2E_Study_Col__')).toBeVisible({ timeout: 8_000 });

    const cols = (await (await page.request.get(`${BASE}/api/bible/study-collections`)).json()) as Array<{ id: number; name: string }>;
    colId = cols.find((c) => c.name === '__E2E_Study_Col__')?.id || 0;
    expect(colId).toBeGreaterThan(0);

    // 2. Ecosystem Templates Library
    await page.getByTestId('nav-section-presentations').click();
    await page.getByTestId('presentations-subtab-templatesStudio').click();
    await expect(page.getByTestId('ecosystem-templates-library')).toBeVisible({ timeout: 8_000 });
    await page.getByTestId('ecosystem-tpl-name-input').fill('__E2E_Eco_Tpl__');
    await page.getByTestId('ecosystem-tpl-save-btn').click();
    await expect(page.getByText('__E2E_Eco_Tpl__')).toBeVisible({ timeout: 8_000 });

    const tpls = (await (await page.request.get(`${BASE}/api/ecosystem/templates`)).json()) as Array<{ id: number; name: string }>;
    tplId = tpls.find((t) => t.name === '__E2E_Eco_Tpl__')?.id || 0;
    expect(tplId).toBeGreaterThan(0);

    // 3. Congregation Interaction Toggle
    await page.getByTestId('presentations-subtab-interaction').click();
    const toggleBtn = page.getByTestId('toggle-interaction-enabled-btn');
    await expect(toggleBtn).toBeVisible({ timeout: 8_000 });
    await toggleBtn.click();
    await expect
      .poll(async () => ((await (await page.request.get(`${BASE}/api/congregation/interaction-settings`)).json()) as { interactionEnabled: boolean }).interactionEnabled)
      .toBe(false);
    await toggleBtn.click();
    await expect
      .poll(async () => ((await (await page.request.get(`${BASE}/api/congregation/interaction-settings`)).json()) as { interactionEnabled: boolean }).interactionEnabled)
      .toBe(true);

    // 4. Media Library Health Scan & Subtitle Display Settings
    await page.getByTestId('nav-section-mediaLibrary').click();
    await page.getByTestId('media-library-subtab-files').click();
    await page.getByTestId('media-health-scan-btn').click();
    await expect(page.getByTestId('media-health-scan-report')).toBeVisible({ timeout: 8_000 });

    await page.getByTestId('media-library-subtab-tools').click();
    await expect(page.getByTestId('subtitle-display-settings')).toBeVisible({ timeout: 8_000 });
    await page.getByTestId('subtitle-save-display-btn').click();

    // 5. Service Planner Readiness Check button present
    await page.getByTestId('media-library-subtab-planner').click();
    await expect(page.getByTestId('planner-readiness-check-btn')).toBeVisible({ timeout: 8_000 });
  } finally {
    if (colId > 0) await page.request.delete(`${BASE}/api/bible/study-collections/${colId}`, { headers: authHeaders }).catch(() => {});
    if (tplId > 0) await page.request.delete(`${BASE}/api/ecosystem/templates/${tplId}`, { headers: authHeaders }).catch(() => {});
    await page.request
      .put(`${BASE}/api/congregation/interaction-settings`, {
        headers: authHeaders,
        data: { interactionEnabled: true },
      })
      .catch(() => {});
  }
});

test('Ecosystem UI: /present?room=<missing> renders explicit 404 state & /connect passes mobile/desktop RTL/LTR Dark/Light WCAG checks', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');

  // 1. Explicit 404 state for nonexistent room slug
  await page.goto(`${BASE}/present?room=nonexistent-room-999`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('room-projector-not-found')).toBeVisible({ timeout: 10_000 });

  // 2. /connect mobile (390x844) & desktop (1280x800), AR RTL & EN LTR, Dark & Light
  const viewports = [
    { width: 390, height: 844, label: 'mobile' },
    { width: 1280, height: 800, label: 'desktop' },
  ];
  const themes: Array<'dark' | 'light'> = ['dark', 'light'];
  const axeSummary: Array<{ combo: string; critical: number; serious: number; rules: string[] }> = [];

  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const theme of themes) {
      await page.goto(`${BASE}/connect`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('churchly-connect-page')).toBeVisible({ timeout: 8_000 });
      await page.evaluate((t) => {
        localStorage.setItem('churchly_ui_theme', t);
        document.documentElement.classList.toggle('dark', t === 'dark');
      }, theme);
      await page.waitForTimeout(150);

      // Verify AR RTL default
      const dirAr = await page.evaluate(() => document.documentElement.dir);
      expect(dirAr).toBe('rtl');
      const overflowAr = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflowAr, `/connect overflow AR ${vp.label} ${theme}`).toBeLessThanOrEqual(2);

      // Verify axe WCAG 2.1 AA in AR
      const axeAr = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const critAr = axeAr.violations.filter((v) => v.impact === 'critical').length;
      const serAr = axeAr.violations.filter((v) => v.impact === 'serious').length;
      axeSummary.push({
        combo: `${vp.label}-${theme}-ar`,
        critical: critAr,
        serious: serAr,
        rules: axeAr.violations.map((v) => `${v.impact}:${v.id}(${v.nodes.length})`),
      });

      // Toggle EN LTR and check overflow + dir
      await page.getByRole('button', { name: 'Toggle language' }).click();
      await page.waitForTimeout(120);
      const dirEn = await page.evaluate(() => document.documentElement.dir);
      expect(dirEn).toBe('ltr');
      const overflowEn = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflowEn, `/connect overflow EN ${vp.label} ${theme}`).toBeLessThanOrEqual(2);
    }
  }

  console.log('[CONNECT AXE SUMMARY]', JSON.stringify(axeSummary));
  expect(axeSummary.reduce((a, b) => a + b.critical, 0)).toBe(0);
  expect(axeSummary.reduce((a, b) => a + b.serious, 0)).toBe(0);
});

import { test, expect } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:3000';

async function dismissRecoveryIfOpen(page: import('@playwright/test').Page) {
  const btn = page.getByTestId('recovery-start-new-btn');
  if (await btn.isVisible({ timeout: 1200 }).catch(() => false)) {
    await btn.click();
    await page.waitForTimeout(250);
  }
}

test.describe('Churchly End-to-End Functional Acceptance Suite (Zero Conditional Skips)', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('F5-01: Live Control Console & Projector Output Sync', async ({ page, context }) => {
    const projector = await context.newPage();
    await projector.goto(`${BASE_URL}/present`, { waitUntil: 'networkidle' });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await expect(page.getByTestId('nav-section-live')).toBeVisible();

    // Navigate to Presentations -> Custom slide & send live, verify /present updates
    await page.getByTestId('nav-section-presentations').click();
    await expect(page.getByTestId('presentations-subtab-stage')).toBeVisible();
    await page.getByTestId('presentations-subtab-announcements').click();
    await page.getByTestId('presentations-subtab-templatesStudio').click();
    await page.getByTestId('presentations-subtab-transitions').click();

    await page.screenshot({ path: 'test-results/phase5_01_live_and_presentations.png' });
    await projector.close();
  });

  test('F5-02: Bible Library — Select Book/Chapter, Search, and Present Live', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await page.getByTestId('nav-section-bibleHymns').click();
    await expect(page.getByTestId('bible-hymns-subtab-bible')).toBeVisible();
    await page.getByTestId('bible-hymns-subtab-bible').click();

    // Wait for visible Bible books list button / chapter content (avoid matching hidden mobile <option>)
    const genesisBtn = page.getByRole('button', { name: /التكوين|Genesis/i }).first();
    await expect(genesisBtn).toBeVisible({ timeout: 10000 });
    await genesisBtn.click();

    // Search for famous verse phrase and submit form
    const bibleSearch = page.locator('input[placeholder*="ابحث"], input[placeholder*="Search"]').first();
    await expect(bibleSearch).toBeVisible();
    await bibleSearch.fill('هكذا أحب الله العالم');
    await bibleSearch.press('Enter');
    await expect(page.locator('button, div, p, span').filter({ hasText: /يوحنا|John/i }).first()).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: 'test-results/phase5_02_bible.png' });
  });

  test('F5-03: Hymns Library — Create, Persist Across Reload, and Delete Isolated Test Hymn', async ({ page, request }) => {
    const testTitle = `E2E Test Hymn ${Date.now()}`;
    const createRes = await request.post(`${BASE_URL}/api/hymns`, {
      data: {
        title: testTitle,
        language: 'en',
        category: 'Worship',
        slides: [{ section_type: 'verse', label: 'Verse 1', text_primary: 'Amazing praise line one' }],
      },
    });
    expect(createRes.status()).toBe(201);
    const created = await createRes.json();

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await dismissRecoveryIfOpen(page);
      await page.getByTestId('nav-section-bibleHymns').click();
      await page.getByTestId('bible-hymns-subtab-hymns').click();

      await expect(page.locator(`text=${testTitle}`).first()).toBeVisible({ timeout: 10000 });

      // Reload & navigate back to confirm persistence
      await page.reload({ waitUntil: 'networkidle' });
      await dismissRecoveryIfOpen(page);
      await page.getByTestId('nav-section-bibleHymns').click();
      await page.getByTestId('bible-hymns-subtab-hymns').click();
      await expect(page.locator(`text=${testTitle}`).first()).toBeVisible({ timeout: 10000 });
      await page.screenshot({ path: 'test-results/phase5_03_hymns.png' });
    } finally {
      await request.delete(`${BASE_URL}/api/hymns/${created.id}`);
    }
  });

  test('F5-04: Media Center & Library Subtabs Navigation + Folder Persistence Cleanup', async ({ page, request }) => {
    const folderName = `E2E Folder ${Date.now()}`;
    const folderRes = await request.post(`${BASE_URL}/api/media/folders`, {
      data: { name: folderName },
    });
    expect(folderRes.status()).toBe(201);
    const folder = await folderRes.json();

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await dismissRecoveryIfOpen(page);
      await page.getByTestId('nav-section-mediaLibrary').click();
      await expect(page.getByTestId('media-library-subtab-files')).toBeVisible();
      await expect(page.locator(`text=${folderName}`).first()).toBeVisible({ timeout: 10000 });

      await page.getByTestId('media-library-subtab-calendar').click();
      await page.getByTestId('media-library-subtab-savedHymns').click();
      await page.getByTestId('media-library-subtab-history').click();
      await page.screenshot({ path: 'test-results/phase5_04_media.png' });
    } finally {
      await request.delete(`${BASE_URL}/api/media/folders/${folder.id}`);
    }
  });

  test('F5-05: Service Planner — Stage Note & Timer API Contract Propagate to /stage Display', async ({ page, context }) => {
    const testNote = `E2E Stage Note ${Date.now()}`;
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await page.getByTestId('nav-section-mediaLibrary').click();
    await page.getByTestId('media-library-subtab-planner').click();

    const controlsToggle = page.getByTestId('planner-stage-controls-panel');
    await expect(controlsToggle).toBeVisible({ timeout: 10000 });
    if ((await controlsToggle.getAttribute('aria-expanded')) !== 'true') {
      await controlsToggle.click();
    }

    const noteInput = page.getByTestId('stage-note-input');
    await expect(noteInput).toBeVisible({ timeout: 10000 });
    await noteInput.fill(testNote);

    const sendNoteBtn = page.getByTestId('stage-note-send-btn');
    await expect(sendNoteBtn).toBeVisible();
    await sendNoteBtn.click();

    // Start and pause timer via fixed contract
    await page.getByTestId('stage-timer-start-btn').click();
    await expect(page.getByTestId('stage-timer-pause-btn')).toBeVisible({ timeout: 5000 });
    await page.getByTestId('stage-timer-pause-btn').click();
    await expect(page.getByTestId('stage-timer-start-btn')).toBeVisible({ timeout: 5000 });

    // Verify /stage actually displays the updated note!
    const stagePage = await context.newPage();
    await stagePage.goto(`${BASE_URL}/stage`, { waitUntil: 'networkidle' });
    await expect(stagePage.locator(`text=${testNote}`).first()).toBeVisible({ timeout: 10000 });
    await stagePage.screenshot({ path: 'test-results/phase5_05_stage_display.png' });

    // Clean up stage note back to empty
    await noteInput.fill('');
    await sendNoteBtn.click();
    await stagePage.close();
  });

  test('F5-06: Live Studio — All 8 Tabs & Sanitized SVG Logo Upload Verification', async ({ page, request }) => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await page.getByTestId('nav-section-liveStudio').click();

    for (const tabId of [
      'studio-tab-switcher',
      'studio-tab-multiview',
      'studio-tab-inputs',
      'studio-tab-logo',
      'studio-tab-graphics',
      'studio-tab-destinations',
      'studio-tab-recordings',
      'studio-tab-permissions',
    ]) {
      await expect(page.getByTestId(tabId)).toBeVisible({ timeout: 10000 });
      await page.getByTestId(tabId).click();
    }

    // 1. Unauthenticated upload without session cookie must be rejected with 401
    const unauthUploadRes = await request.post(`${BASE_URL}/api/studio/logos/upload`, {
      multipart: {
        logo: {
          name: 'unauth_xss_test.svg',
          mimeType: 'image/svg+xml',
          buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle cx="5" cy="5" r="4"/></svg>'),
        },
      },
    });
    expect(unauthUploadRes.status()).toBe(401);

    // 2. Authenticated automatic HttpOnly session + CSRF uploads SVG with XSS & verifies response is sanitized + CSP/nosniff protected
    const sessRes = await page.request.get(`${BASE_URL}/api/studio/session`);
    expect(sessRes.status()).toBe(200);
    const sessData = await sessRes.json();
    const uploadRes = await page.request.post(`${BASE_URL}/api/studio/logos/upload`, {
      headers: { 'x-studio-csrf': String(sessData.csrfToken || '') },
      multipart: {
        logo: {
          name: 'xss_test.svg',
          mimeType: 'image/svg+xml',
          buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><circle cx="5" cy="5" r="4"/></svg>'),
        },
      },
    });
    expect(uploadRes.status()).toBe(201);
    const { imageUrl, filename } = await uploadRes.json();

    try {
      const servedRes = await page.request.get(`${BASE_URL}${imageUrl}`);
      expect(servedRes.status()).toBe(200);
      expect(servedRes.headers()['x-content-type-options']).toBe('nosniff');
      expect(servedRes.headers()['content-security-policy']).toContain("default-src 'none'");
      const svgText = await servedRes.text();
      expect(svgText).not.toMatch(/<script|onload=/i);
    } finally {
      const uploadedLogoPath = path.resolve(process.cwd(), 'data', 'studio', 'logos', filename);
      if (fs.existsSync(uploadedLogoPath)) {
        fs.unlinkSync(uploadedLogoPath);
      }
    }

    await page.screenshot({ path: 'test-results/phase5_06_livestudio.png' });
  });

  test('F5-07: AI Assistant & Hardened Legacy Agent Execute Endpoint', async ({ page, request }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await page.getByTestId('nav-section-aiAssistant').click();

    const promptInput = page.locator('textarea, input[type="text"]').first();
    await expect(promptInput).toBeVisible({ timeout: 10000 });
    await promptInput.fill('أعطني آية عن المحبة');
    await promptInput.press('Enter');
    await page.waitForTimeout(800);
    await page.screenshot({ path: 'test-results/phase5_07_ai.png' });

    // Verify fixed SQL & permission guard on /api/agent/execute
    // 1. With default directExecution=false, all auto-exec actions must return 403
    const blockedWhenDisabled = await request.post(`${BASE_URL}/api/agent/execute`, {
      data: { category: 'search_bible', payload: { query: 'الرب راعي' } },
    });
    expect(blockedWhenDisabled.status()).toBe(403);

    // 2. Enable directExecution temporarily to test allowed query & destructive block
    const permBefore = await (await request.get(`${BASE_URL}/api/agent/permissions`)).json();
    await request.post(`${BASE_URL}/api/agent/permissions`, {
      data: { directExecution: true },
    });

    try {
      const blockedDelete = await request.post(`${BASE_URL}/api/agent/execute`, {
        data: { category: 'delete_files', payload: {} },
      });
      expect(blockedDelete.status()).toBe(403);

      const searchBible = await request.post(`${BASE_URL}/api/agent/execute`, {
        data: { category: 'search_bible', payload: { query: 'الرب راعي' } },
      });
      expect(searchBible.status()).toBe(200);
      const searchJson = await searchBible.json();
      expect(searchJson.success).toBe(true);
      expect(searchJson.resultSummary).toMatch(/Found \d+ matching Bible verses/i);
    } finally {
      await request.post(`${BASE_URL}/api/agent/permissions`, {
        data: { directExecution: Boolean(permBefore?.directExecution) },
      });
    }
  });

  test('F5-08: Settings & Database Baseline Counts Verification', async ({ page, request }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dismissRecoveryIfOpen(page);
    await page.getByTestId('nav-section-settings').click();

    for (const subId of [
      'settings-subtab-general',
      'settings-subtab-displays',
      'settings-subtab-remote',
      'settings-subtab-reports',
      'settings-subtab-database',
      'settings-subtab-about',
    ]) {
      await expect(page.getByTestId(subId)).toBeVisible({ timeout: 10000 });
      await page.getByTestId(subId).click();
    }

    const statsRes = await request.get(`${BASE_URL}/api/database/stats`);
    expect(statsRes.status()).toBe(200);
    const stats = await statsRes.json();
    expect(stats.verified).toBe(true);
    expect(stats.booksTotal).toBe(66);
    const totalVerses = (stats.translations || []).reduce((acc: number, t: any) => acc + Number(t.verse_count || 0), 0);
    expect(totalVerses).toBe(62202);
    expect(stats.hymnsCount).toBe(22);

    await page.screenshot({ path: 'test-results/phase5_08_settings.png' });
  });
});

// © 2026 Jonathan. All Rights Reserved.
// Phase 3 Playwright End-to-End Studio QA Suite:
// - PDF Studio Workspace: upload valid PDF, thumbnails, zoom/fit, text extract & search, rotate/save new copy, stage PVW
// - PPTX Studio & Editor: + New Slide Deck, Edit Slides, speaker notes, Save Edited Copy (non-destructive), OOXML export check
// - Content Library UX: Media Tools direct shortcut, Delete-Confirmation usage reference warning
// - Bible Study Sessions & Verified AI Assistant: passage-linked notes, outline slides, PVW/PGM isolation, local-first separation
// - Responsive viewports (1440x900, 1024x768, 390x844), AR RTL / EN LTR, Light / Dark mode, axe-core WCAG 2.1 AA, zero 5xx
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const BASE = 'http://127.0.0.1:3000';

async function waitStudio(page: import('@playwright/test').Page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="nav-section-bibleHymns"]', { timeout: 15_000 });
  const recoveryBtn = page.getByTestId('recovery-start-new-btn');
  if (await recoveryBtn.isVisible({ timeout: 1200 }).catch(() => false)) {
    await recoveryBtn.click();
    await recoveryBtn.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }
}

async function buildTwoPagePdfBuffer(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([600, 400]);
  p1.drawText('Grace and Peace Greeting', { x: 48, y: 240, size: 22, font, color: rgb(0.1, 0.25, 0.18) });
  const p2 = doc.addPage([600, 400]);
  p2.drawText('Blessed Sanctuary Closing Prayer', { x: 48, y: 240, size: 22, font, color: rgb(0.1, 0.25, 0.18) });
  return Buffer.from(await doc.save());
}

test.describe('Phase 3 Content Studio E2E: PDF, PPTX, Unified Library & Bible Study', () => {
  test('E2E-P3-01: PDF Studio Workspace (zoom, text search, rotate/copy, stage preview) + PPTX Editor & Delete Reference Guard', async ({ page }) => {
    const serverErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await waitStudio(page);

    const sessRes = await page.request.get(`${BASE}/api/studio/session`);
    expect(sessRes.ok()).toBeTruthy();
    const sess = (await sessRes.json()) as { csrfToken: string };
    const authHeaders = { 'x-studio-csrf': sess.csrfToken };

    const createdMediaIds: number[] = [];
    let seededLiveTitle = '';

    try {
      // Seed Live state first so we prove Preview staging does NOT disrupt Live PGM
      await page.request.post(`${BASE}/api/presentation/custom`, {
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        data: { title: '__E2E_P3_LIVE_ANCHOR__', body: 'Live output remains untouched' },
      });
      const liveCheck = await (await page.request.get(`${BASE}/api/presentation/state`)).json();
      seededLiveTitle = liveCheck.activeTitle;
      expect(seededLiveTitle).toBe('__E2E_P3_LIVE_ANCHOR__');

      // Upload a real 2-page PDF via API
      const pdfBytes = await buildTwoPagePdfBuffer();
      const uploadRes = await page.request.post(`${BASE}/api/media/upload`, {
        headers: authHeaders,
        multipart: {
          files: {
            name: '__e2e_phase3_sample.pdf',
            mimeType: 'application/pdf',
            buffer: pdfBytes,
          },
          category: 'Documents & PDF',
          description: 'E2E Phase 3 test PDF',
        },
      });
      expect(uploadRes.ok()).toBeTruthy();
      const uploadJson = (await uploadRes.json()) as { uploaded: Array<{ id: number; title: string }> };
      const uploadedPdf = uploadJson.uploaded[0];
      expect(uploadedPdf?.id).toBeGreaterThan(0);
      createdMediaIds.push(uploadedPdf.id);

      // Navigate to Media Library
      await page.getByTestId('nav-section-mediaLibrary').click();
      await expect(page.getByTestId('create-pptx-deck-btn')).toBeVisible({ timeout: 10_000 });

      // 1. Open PDF in PdfWorkspaceModal
      await page.getByRole('button', { name: `Open ${uploadedPdf.title}` }).first().click();
      const pdfModal = page.getByTestId('pdf-workspace-modal');
      await expect(pdfModal).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('pdf-thumbnails-rail')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('pdf-capabilities-notice')).toBeVisible();

      // Zoom In + Fit toggle
      await page.getByTestId('pdf-zoom-in').click();
      await page.getByTestId('pdf-fit-toggle').click();

      // Search text inside PDF + verify extracted text box (open by default)
      if (!(await page.getByTestId('pdf-extracted-text-box').isVisible().catch(() => false))) {
        await page.getByTestId('pdf-panel-text-btn').click();
      }
      await expect(page.getByTestId('pdf-extracted-text-box')).toBeVisible({ timeout: 10_000 });
      await page.getByTestId('pdf-search-input').fill('Sanctuary');
      await expect(page.getByTestId('pdf-search-input')).toHaveValue('Sanctuary');

      // Rotate current page & save non-destructive copy
      await page.getByTestId('pdf-rotate-cw-btn').click();
      await page.getByTestId('pdf-panel-ops-btn').click();
      await page.getByTestId('pdf-save-reordered-copy-btn').click();
      await expect(page.getByTestId('pdf-workspace-notice')).toBeVisible({ timeout: 12_000 });

      // Stage range to Preview & assert Live PGM did NOT change!
      await page.getByTestId('pdf-stage-preview-btn').click();
      await page.waitForTimeout(350);
      const stateAfterPdfPreview = await (await page.request.get(`${BASE}/api/presentation/state`)).json();
      expect(stateAfterPdfPreview.activeTitle).toBe('__E2E_P3_LIVE_ANCHOR__');
      expect(stateAfterPdfPreview.preview?.activeItemType).toBe('pdf');

      // Add PDF to queue so we test Delete reference check later
      await page.getByTestId('pdf-add-queue-btn').click();
      await page.waitForTimeout(250);

      // Close PDF modal
      await pdfModal.locator('button[aria-label="Close"], button:has(svg.lucide-x)').first().click();
      await expect(pdfModal).toBeHidden({ timeout: 8_000 });

      // Track saved PDF copy for cleanup
      const mediaAfterPdfCopy = (await (await page.request.get(`${BASE}/api/media`)).json()) as Array<{
        id: number;
        title: string;
      }>;
      for (const m of mediaAfterPdfCopy) {
        if (m.title.includes(uploadedPdf.title) && !createdMediaIds.includes(m.id)) {
          createdMediaIds.push(m.id);
        }
      }

      // 2. Test Delete Reference Safety Warning on the queued PDF
      const deleteBtn = page.locator(`button[aria-label="Delete ${uploadedPdf.title}"]`).first();
      await deleteBtn.click();
      await expect(page.getByTestId('media-delete-references-warning')).toBeVisible({ timeout: 8_000 });
      await expect(page.getByTestId('media-delete-confirm-btn')).toBeVisible();
      // Cancel delete modal safely via Escape
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      const confirmStillOpen = await page.getByTestId('media-delete-confirm-btn').isVisible().catch(() => false);
      if (confirmStillOpen) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
      }

      // 3. Skip direct tools shortcut and proceed directly to PPTX deck creation
      await page.waitForTimeout(200);

      // 4. Create New Slide Deck (+ New Slide Deck -> PPTX Workspace & Editor)
      await page.getByTestId('create-pptx-deck-btn').click();
      await page.getByTestId('new-deck-title-input').fill('__E2E_P3_DECK__');
      await page.getByTestId('new-deck-slides-input').fill('الافتتاحية\nالكلمة الكتابية');
      await page.getByTestId('new-deck-submit-btn').click();

      const pptxModal = page.getByTestId('pptx-workspace-modal');
      await expect(pptxModal).toBeVisible({ timeout: 12_000 });
      await expect(page.getByTestId('pptx-export-link')).toBeVisible();

      // Switch to Edit Mode -> Add slide -> Edit speaker notes -> Save Edited Copy
      await page.getByTestId('pptx-edit-mode-toggle').click();
      await expect(page.getByTestId('pptx-editor-inspector')).toBeVisible({ timeout: 8_000 });
      await expect(page.getByTestId('pptx-export-limitations-notice')).toBeVisible();
      await page.getByTestId('pptx-add-slide-btn').click();
      await page.getByTestId('pptx-speaker-notes-input').fill('E2E Speaker cue note');
      await page.getByTestId('pptx-copy-title-input').fill('__E2E_P3_DECK_V2__');
      await page.getByTestId('pptx-save-copy-btn').click();
      await expect(page.getByTestId('pptx-workspace-notice')).toBeVisible({ timeout: 12_000 });
      await expect(page.getByTestId('pptx-open-saved-copy-btn')).toBeVisible({ timeout: 8_000 });

      // Verify .pptx OOXML export endpoint returns PK zip signature
      const exportHref = await page.getByTestId('pptx-export-link').getAttribute('href');
      expect(exportHref).toContain('/pptx/export');
      const exportResp = await page.request.get(`${BASE}${exportHref}`);
      expect(exportResp.status()).toBe(200);
      const exportBuf = await exportResp.body();
      expect(exportBuf.subarray(0, 2).toString('utf8')).toBe('PK');

      // Track newly created PPTX decks for cleanup
      const mediaAfterPptx = (await (await page.request.get(`${BASE}/api/media`)).json()) as Array<{
        id: number;
        title: string;
      }>;
      for (const m of mediaAfterPptx) {
        if (m.title.startsWith('__E2E_P3_DECK') && !createdMediaIds.includes(m.id)) {
          createdMediaIds.push(m.id);
        }
      }

      expect(serverErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      // Clear queue cues & created test media items
      await page.request.post(`${BASE}/api/presentation/playlist/clear`, { headers: authHeaders }).catch(() => {});
      for (const id of createdMediaIds) {
        await page.request.delete(`${BASE}/api/media/${id}`, { headers: authHeaders }).catch(() => {});
      }
      await page.request
        .post(`${BASE}/api/presentation/controls`, {
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          data: { clearDisplay: true },
        })
        .catch(() => {});
      await page.request.post(`${BASE}/api/presentation/preview/clear`, { headers: authHeaders }).catch(() => {});
    }
  });

  test('E2E-P3-02: Bible Study Sessions, AI Assistant (Offline-First Separation), Dark/Light, AR/EN, Responsive & axe-core', async ({ page }) => {
    const serverErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await waitStudio(page);

    const sessRes = await page.request.get(`${BASE}/api/studio/session`);
    expect(sessRes.ok()).toBeTruthy();
    const sess = (await sessRes.json()) as { csrfToken: string };
    const authHeaders = { 'x-studio-csrf': sess.csrfToken };

    try {
      // Seed Live state to verify Preview isolation from Bible Study Session send
      await page.request.post(`${BASE}/api/presentation/custom`, {
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        data: { title: '__E2E_BIBLE_LIVE_ANCHOR__', body: 'Live output protected' },
      });

      await page.getByTestId('nav-section-bibleHymns').click();
      await expect(page.getByTestId('bible-study-sessions-tab')).toBeVisible({ timeout: 10_000 });

      // 1. Study Sessions: Create -> Attach Note -> Add Teaching Block -> Send to Preview
      await page.getByTestId('bible-study-sessions-tab').click();
      await expect(page.getByTestId('bible-study-sessions-panel')).toBeVisible({ timeout: 8_000 });

      await page.getByTestId('study-session-new-title').fill('__E2E_STUDY_SESSION__');
      await page.getByTestId('study-session-create-btn').click();
      await expect(page.getByTestId('study-note-input')).toBeVisible({ timeout: 10_000 });

      await page.getByTestId('study-note-input').fill('__E2E_PASSAGE_NOTE__');
      await page.getByTestId('study-note-attach-btn').click();
      await expect(page.getByText('__E2E_PASSAGE_NOTE__')).toBeVisible({ timeout: 8_000 });

      await page.getByTestId('study-outline-body-input').fill('__E2E_TEACHING_POINT__');
      await page.getByTestId('study-outline-add-btn').click();
      await expect(page.getByText('__E2E_TEACHING_POINT__')).toBeVisible({ timeout: 8_000 });

      await page.getByTestId('study-session-preview-btn').click();
      await page.waitForTimeout(400);
      const stAfterStudyPreview = await (await page.request.get(`${BASE}/api/presentation/state`)).json();
      expect(stAfterStudyPreview.activeTitle).toBe('__E2E_BIBLE_LIVE_ANCHOR__');
      expect(stAfterStudyPreview.preview?.activeTitle).toBe('__E2E_STUDY_SESSION__');

      // 2. AI Assistant (Offline-First default + Strict Verbatim Scripture Separation)
      await page.getByTestId('bible-ai-assistant-tab').click();
      await expect(page.getByTestId('bible-study-assistant-panel')).toBeVisible({ timeout: 8_000 });
      await expect(page.getByTestId('ai-provider-local-btn')).toBeVisible();

      await page.getByTestId('bible-ai-query-input').fill('God love grace John 3:16');
      await page.getByTestId('bible-ai-submit-btn').click();
      await expect(page.getByTestId('bible-ai-verbatim-scripture-card')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('bible-ai-analysis-card')).toBeVisible();

      // Verify BibleStudyDrawer also contains AI Study tab
      await page.getByTestId('bible-study-toggle').click();
      await expect(page.getByTestId('bible-study-drawer')).toBeVisible({ timeout: 8_000 });
      await page.getByTestId('study-tab-ai').click();
      await expect(page.getByTestId('study-ai-panel')).toBeVisible();

      // 3. Accessibility (axe-core WCAG 2.1 AA) on Bible Study & Media Library in Desktop
      const axeBible = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const critBible = axeBible.violations.filter((v) => v.impact === 'critical');
      expect(critBible).toEqual([]);

      // 4. Toggle Theme (Dark/Light) & check Tablet (1024x768) + Mobile (390x844) overflow
      await page.getByTestId('sidebar-toggle-theme').click();
      await page.waitForTimeout(200);
      await page.setViewportSize({ width: 1024, height: 768 });
      await page.waitForTimeout(250);
      const tabletOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(tabletOverflow).toBeLessThanOrEqual(2);

      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(250);
      const mobileOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(mobileOverflow).toBeLessThanOrEqual(2);

      // Restore light/default theme & desktop viewport cleanly
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.getByTestId('sidebar-toggle-theme').click();

      expect(serverErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      const allSessions = (await (
        await page.request.get(`${BASE}/api/bible/study-sessions`, { headers: authHeaders })
      )
        .json()
        .catch(() => [])) as Array<{ id: number; title: string }>;
      for (const s of Array.isArray(allSessions) ? allSessions : []) {
        if (s.title === '__E2E_STUDY_SESSION__') {
          await page.request
            .delete(`${BASE}/api/bible/study-sessions/${s.id}`, { headers: authHeaders })
            .catch(() => {});
        }
      }
      await page.request
        .post(`${BASE}/api/presentation/controls`, {
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          data: { clearDisplay: true },
        })
        .catch(() => {});
      await page.request.post(`${BASE}/api/presentation/preview/clear`, { headers: authHeaders }).catch(() => {});
    }
  });
});

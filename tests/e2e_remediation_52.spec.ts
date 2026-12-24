// © 2026 Jonathan. All Rights Reserved.
// Real behavioral Playwright E2E suite for Phase 5 remediation:
// A. Media Tools, B. Congregation & Audience, C. Notes & Reference Validator,
// D. Display Calibration & Profiles CRUD, E. Live Studio Permissions (zero PIN/password UI),
// F. User-initiated backup + disposable DB restore check.
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const BASE = 'http://127.0.0.1:3000';
const ARTIFACTS = path.resolve(process.cwd(), 'qa-artifacts');
fs.mkdirSync(ARTIFACTS, { recursive: true });

async function getApiSession(pageContext: import('@playwright/test').APIRequestContext) {
  const res = await pageContext.get(`${BASE}/api/studio/session`, {
    headers: { Accept: 'application/json', 'Sec-Fetch-Site': 'same-origin' },
  });
  expect(res.status()).toBe(200);
  const data = (await res.json()) as { csrfToken: string };
  return { csrfToken: data.csrfToken };
}

test.describe('Churchly Phase 5 — Real UI Behavioral Verification', () => {
  test('E. Live Studio: all tabs open cleanly, Permissions has zero PIN/password/role-switch UI', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    // Dismiss crash recovery modal if visible (may hydrate right after networkidle)
    const recoveryBtn = page.getByTestId('recovery-start-new-btn');
    await recoveryBtn.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {});
    if (await recoveryBtn.isVisible().catch(() => false)) {
      await recoveryBtn.click();
      await recoveryBtn.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
    }

    await page.getByTestId('nav-section-liveStudio').click();
    await page.waitForTimeout(400);

    // Click Permissions & Logs tab
    await page.getByTestId('studio-tab-permissions').click();
    await expect(page.getByTestId('studio-permissions-tab')).toBeVisible();

    // Assert zero password inputs, zero PIN buttons, zero role-switch form
    expect(await page.locator('input[type="password"]').count()).toBe(0);
    expect(await page.getByTestId('studio-actor-role-select').count()).toBe(0);
    expect(await page.getByTestId('studio-apply-role-btn').count()).toBe(0);
    const bodyText = await page.getByTestId('studio-permissions-tab').innerText();
    expect(bodyText).not.toMatch(/Set PIN|Clear PIN|Role PIN|Switch Operator Role/i);

    await page.screenshot({ path: path.join(ARTIFACTS, 'e2e_studio_permissions.png'), fullPage: false });
    expect(errors).toEqual([]);
  });

  test('B. Congregation: create poll, vote on mobile /audience, moderate Q&A, launch/answer/reveal quiz', async ({ browser }) => {
    const opCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const opPage = await opCtx.newPage();
    const mobPage = await mobCtx.newPage();
    const { csrfToken } = await getApiSession(opCtx.request);
    const headers = { 'x-studio-csrf': csrfToken, 'Content-Type': 'application/json' };

    const pollQuestion = `E2E_POLL_${Date.now()}`;
    const qText = `E2E_QA_${Date.now()}`;
    const quizPrompt = `E2E_QUIZ_${Date.now()}`;

    try {
      await opPage.goto(BASE, { waitUntil: 'networkidle' });
      const rb = opPage.getByTestId('recovery-start-new-btn');
      if (await rb.isVisible().catch(() => false)) await rb.click();

      await opPage.getByTestId('nav-section-presentations').click();
      await opPage.getByTestId('presentations-subtab-interaction').click();
      await expect(opPage.getByTestId('congregation-panel')).toBeVisible();

      // Create & launch poll via UI
      await opPage.getByPlaceholder(/Poll question|سؤال الاستطلاع/i).fill(pollQuestion);
      await opPage.getByRole('button', { name: /Create Poll|إنشاء استطلاع/i }).click();
      const pollRow = opPage.locator('[data-testid="congregation-panel"] .studio-well', { hasText: pollQuestion });
      await expect(pollRow).toBeVisible();
      await pollRow.getByRole('button', { name: /Launch|تفعيل/i }).click();

      // Mobile /audience votes
      await mobPage.goto(`${BASE}/audience`, { waitUntil: 'networkidle' });
      await mobPage.getByRole('button', { name: /Polls & Q&A|تفاعل/i }).click();
      await expect(mobPage.getByText(pollQuestion)).toBeVisible();
      await mobPage.getByRole('button', { name: 'نعم' }).first().click();
      await mobPage.waitForTimeout(300);
      await mobPage.screenshot({ path: path.join(ARTIFACTS, 'e2e_audience_mobile.png'), fullPage: false });

      // Submit question from mobile /audience
      await mobPage.getByPlaceholder(/question|سؤالك/i).fill(qText);
      await mobPage.getByRole('button', { name: /Send|إرسال/i }).first().click();
      await mobPage.waitForTimeout(300);

      // Operator refreshes -> sees pending question -> approves & presents
      await opPage.reload({ waitUntil: 'networkidle' });
      await opPage.getByTestId('nav-section-presentations').click();
      await opPage.getByTestId('presentations-subtab-interaction').click();
      const qCard = opPage.locator('[data-testid="congregation-panel"] .studio-well', { hasText: qText });
      await expect(qCard).toBeVisible();
      await qCard.getByRole('button', { name: /Approve|موافقة/i }).click();
      await expect(qCard).toContainText(/approved/i);
      await qCard.getByRole('button', { name: /Present|عرض/i }).click();

      // Create & launch quiz -> answer on mobile -> verify hidden answer before reveal -> reveal
      await opPage.getByPlaceholder(/Quiz prompt|السؤال\.\.\./i).fill(quizPrompt);
      await opPage.getByRole('button', { name: /^Add$|^إضافة$/i }).click();
      const zCard = opPage.locator('[data-testid="congregation-panel"] .studio-well', { hasText: quizPrompt });
      await expect(zCard).toBeVisible();
      await zCard.getByRole('button', { name: /Launch|تفعيل/i }).click();

      // Verify hidden answer before reveal via public state
      const pubBefore = (await (await mobCtx.request.get(`${BASE}/api/congregation/public/state`)).json()) as {
        activeQuiz?: { prompt: string; correctIndex: number };
      };
      expect(pubBefore.activeQuiz?.prompt).toBe(quizPrompt);
      expect(pubBefore.activeQuiz?.correctIndex).toBe(-1);

      await mobPage.reload({ waitUntil: 'networkidle' });
      await mobPage.getByRole('button', { name: /Quiz|مسابقة/i }).click();
      await expect(mobPage.getByText(quizPrompt)).toBeVisible();
      await mobPage.getByRole('button', { name: 'تكوين' }).first().click();

      await zCard.getByRole('button', { name: /Reveal|كشف/i }).click();
      await expect(zCard).toContainText(/revealed/i);
      await opPage.screenshot({ path: path.join(ARTIFACTS, 'e2e_congregation_operator.png'), fullPage: false });

      // Check /present received the quiz response slide
      const pubAfter = (await (await mobCtx.request.get(`${BASE}/api/congregation/public/state`)).json()) as {
        currentSlide?: { title?: string; body?: string };
      };
      expect(pubAfter.currentSlide?.title || '').toContain(quizPrompt);
      expect(pubAfter.currentSlide?.body || '').toContain('تكوين');

      // Regenerate QR -> verify URL updates -> old token URL shows recovery banner -> Reconnect works
      const oldHref = await opPage.getByTestId('audience-qr-url-link').getAttribute('href');
      await opPage.getByTestId('regenerate-qr-btn').click();
      await opPage.waitForTimeout(400);
      const newHref = await opPage.getByTestId('audience-qr-url-link').getAttribute('href');
      expect(newHref).toBeTruthy();
      expect(newHref).not.toBe(oldHref);
      if (oldHref) {
        await mobPage.goto(oldHref.startsWith('http') ? oldHref : `${BASE}${oldHref}`, { waitUntil: 'networkidle' });
        await expect(mobPage.getByTestId('audience-qr-expired-banner')).toBeVisible({ timeout: 6000 });
        await mobPage.getByRole('button', { name: /Reconnect|إعادة الاتصال/i }).click();
        await mobPage.waitForURL('**/audience');
      }

      // Stage announcement full UI lifecycle + isolation from /present + visible on /stage
      const stageMsgText = `E2E_STAGE_ONLY_${Date.now()}`;
      const stageMsgEdited = `${stageMsgText}_EDIT`;
      await opPage.getByTestId('stage-announcement-input').fill(stageMsgText);
      await opPage.getByTestId('stage-announcement-send-btn').click();
      const sRow = opPage.locator('[data-testid^="stage-alert-row-"]', { hasText: stageMsgText });
      await expect(sRow).toBeVisible();

      const stagePage = await opCtx.newPage();
      await stagePage.goto(`${BASE}/stage`, { waitUntil: 'networkidle' });
      await expect(stagePage.getByText(stageMsgText)).toBeVisible({ timeout: 8000 });

      const presPage = await mobCtx.newPage();
      await presPage.goto(`${BASE}/present`, { waitUntil: 'networkidle' });
      await expect(presPage.getByText(stageMsgText)).toHaveCount(0);

      // Edit -> Delete stage announcement
      await sRow.getByRole('button', { name: /Edit stage announcement|تعديل تنبيه المنصة/i }).click();
      const editInput = opPage.getByTestId('stage-alert-edit-input');
      await editInput.fill(stageMsgEdited);
      await opPage.getByRole('button', { name: /^Save$|^حفظ$/i }).last().click();
      const sEditedRow = opPage.locator('[data-testid^="stage-alert-row-"]', { hasText: stageMsgEdited });
      await expect(sEditedRow).toBeVisible();
      await sEditedRow.getByRole('button', { name: /Delete stage announcement|حذف تنبيه المنصة/i }).click();
      await expect(sEditedRow).toHaveCount(0);
      await stagePage.close();
      await presPage.close();
    } finally {
      // Cleanup exact test rows
      const db = new DatabaseSync(path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db'));
      db.prepare('DELETE FROM congregation_polls WHERE question = ?').run(pollQuestion);
      db.prepare('DELETE FROM congregation_questions WHERE question_text = ?').run(qText);
      db.prepare('DELETE FROM congregation_quizzes WHERE prompt = ?').run(quizPrompt);
      db.prepare("DELETE FROM stage_announcements WHERE message LIKE 'E2E_STAGE_ONLY_%'").run();
      db.close();
      await opCtx.request.post(`${BASE}/api/presentation/clear`, { headers }).catch(() => {});
      await opCtx.close();
      await mobCtx.close();
    }
  });

  test('C. Notes & AI: create, edit, pin toggle, search, and validate ref without mutating input', async ({ page }) => {
    const title1 = `E2E_NOTE_${Date.now()}`;
    const titleEdited = `${title1}_EDITED`;
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(BASE, { waitUntil: 'networkidle' });
      const rb = page.getByTestId('recovery-start-new-btn');
      if (await rb.isVisible().catch(() => false)) await rb.click();

      await page.getByTestId('nav-section-bibleHymns').click();
      await page.getByTestId('bible-hymns-subtab-notes').click();
      await expect(page.getByTestId('notes-library-card')).toBeVisible();

      // Create note
      await page.getByTestId('note-title-input').fill(title1);
      await page.getByTestId('note-category-select').selectOption('sermon');
      await page.getByTestId('note-body-input').fill('Study notes on hope and grace');
      await page.getByTestId('note-tags-input').fill('hope,e2e-tag');
      await page.getByTestId('note-pin-checkbox').check();
      await page.getByTestId('note-save-btn').click();
      await expect(page.getByText(title1)).toBeVisible();

      // Edit note
      const card = page.locator('[data-testid^="note-item-"]', { hasText: title1 });
      await card.getByRole('button', { name: /Edit note|تعديل الملاحظة/i }).click();
      await page.getByTestId('note-title-input').fill(titleEdited);
      await page.getByTestId('note-save-btn').click();
      await expect(page.getByText(titleEdited)).toBeVisible();

      // Toggle pin
      const editedCard = page.locator('[data-testid^="note-item-"]', { hasText: titleEdited });
      await editedCard.getByRole('button', { name: /Toggle pin|تثبيت أو إلغاء التثبيت/i }).click();

      // Search by tag
      await page.getByTestId('notes-search-input').fill('e2e-tag');
      await page.waitForTimeout(300);
      await expect(page.getByText(titleEdited)).toBeVisible();

      // Reference validator must NOT silently overwrite user input
      const refInput = page.getByTestId('ref-validator-input');
      await refInput.fill('jhn 3:16');
      await page.getByTestId('ref-validator-btn').click();
      await expect(page.getByTestId('ref-validator-result')).toBeVisible();
      expect(await refInput.inputValue()).toBe('jhn 3:16');

      await page.screenshot({ path: path.join(ARTIFACTS, 'e2e_notes_and_ref.png'), fullPage: false });
    } finally {
      const db = new DatabaseSync(path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db'));
      db.prepare('DELETE FROM live_service_notes WHERE segment_title IN (?, ?)').run(title1, titleEdited);
      db.close();
    }
  });

  test('D. Displays & Devices: adjust calibration, create/edit/delete display & hardware profiles', async ({ page }) => {
    const dpName = `E2E_DP_${Date.now()}`;
    const dpEdited = `${dpName}_EDIT`;
    const hwName = `E2E_HW_${Date.now()}`;
    const hwEdited = `${hwName}_EDIT`;
    const { csrfToken } = await getApiSession(page.request);
    const prevCal = await (await page.request.get(`${BASE}/api/displays/calibration`)).json();

    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(BASE, { waitUntil: 'networkidle' });
      const rb = page.getByTestId('recovery-start-new-btn');
      if (await rb.isVisible().catch(() => false)) await rb.click();

      await page.getByTestId('nav-section-settings').click();
      await page.getByTestId('settings-subtab-displays').click();
      await expect(page.getByTestId('display-calibration-panel')).toBeVisible();

      // Adjust calibration sliders (brightness, offsetX) + test pattern + verify real CSS transform on /present
      const presPage = await page.context().newPage();
      await presPage.goto(`${BASE}/present`, { waitUntil: 'networkidle' });
      await page.getByTestId('cal-slider-brightness').fill('112');
      await page.getByTestId('cal-slider-offsetX').fill('24');
      await page.getByTestId('cal-test-pattern-checkbox').check();
      await page.getByTestId('save-calibration-btn').click();
      await expect(page.getByTestId('calibration-status-notice')).toBeVisible();
      await expect(presPage.getByTestId('projector-test-pattern')).toBeVisible({ timeout: 5000 });
      const stageStyle = await presPage.getByTestId('projector-calibrated-stage').getAttribute('style');
      expect(stageStyle || '').toContain('translate(24px');
      await page.getByTestId('reset-calibration-btn').click();
      await expect(presPage.getByTestId('projector-test-pattern')).toHaveCount(0);
      await presPage.close();

      // Display Profile Create -> Edit -> Delete
      await page.getByTestId('display-profile-name-input').fill(dpName);
      await page.getByTestId('display-profile-save-btn').click();
      const dpRow = page.locator('[data-testid^="display-profile-row-"]', { hasText: dpName });
      await expect(dpRow).toBeVisible();
      await dpRow.getByRole('button', { name: /Edit display profile|تعديل ملف الشاشة/i }).click();
      await page.getByTestId('display-profile-name-input').fill(dpEdited);
      await page.getByTestId('display-profile-save-btn').click();
      const dpEditedRow = page.locator('[data-testid^="display-profile-row-"]', { hasText: dpEdited });
      await expect(dpEditedRow).toBeVisible();

      // Hardware Device Profile Create (with label) -> Set Default -> Edit -> Delete
      await page.getByTestId('device-profile-name-input').fill(hwName);
      await page.getByTestId('device-profile-kind-select').selectOption('audio_output');
      await page.getByTestId('device-profile-label-input').fill('USB-DAC-2CH');
      await page.getByTestId('device-profile-save-btn').click();
      const hwRow = page.locator('[data-testid^="device-profile-row-"]', { hasText: hwName });
      await expect(hwRow).toBeVisible();
      await expect(hwRow).toContainText('USB-DAC-2CH');
      const setDefBtn = hwRow.locator('[data-testid^="device-set-default-btn-"]');
      if (await setDefBtn.isVisible().catch(() => false)) {
        await setDefBtn.click();
        await expect(hwRow).toContainText(/Default|الافتراضي/i);
      }
      await hwRow.getByRole('button', { name: /Edit device profile|تعديل ملف الجهاز/i }).click();
      await page.getByTestId('device-profile-name-input').fill(hwEdited);
      await page.getByTestId('device-profile-save-btn').click();
      const hwEditedRow = page.locator('[data-testid^="device-profile-row-"]', { hasText: hwEdited });
      await expect(hwEditedRow).toBeVisible();

      // Performance card (#52) displays CPU / Loop Lag / API Avg/P95 & refreshes
      const perfCard = page.getByTestId('performance-monitoring-card');
      await expect(perfCard).toContainText('Loop Lag:');
      await expect(perfCard).toContainText('API Avg/P95:');
      await page.getByTestId('perf-refresh-btn').click();
      await expect(page.getByTestId('perf-history-list')).toBeVisible();

      await page.screenshot({ path: path.join(ARTIFACTS, 'e2e_display_calibration.png'), fullPage: false });

      await dpEditedRow.getByRole('button', { name: /Delete display profile|حذف ملف الشاشة/i }).click();
      await expect(dpEditedRow).toHaveCount(0);
      await hwEditedRow.getByRole('button', { name: /Delete device profile|حذف ملف الجهاز/i }).click();
      await expect(hwEditedRow).toHaveCount(0);
    } finally {
      await page.request.put(`${BASE}/api/displays/calibration`, {
        headers: { 'x-studio-csrf': csrfToken, 'Content-Type': 'application/json' },
        data: prevCal,
      });
      const db = new DatabaseSync(path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db'));
      db.prepare('DELETE FROM display_profiles WHERE name IN (?, ?)').run(dpName, dpEdited);
      db.prepare('DELETE FROM hardware_device_profiles WHERE name IN (?, ?)').run(hwName, hwEdited);
      db.close();
    }
  });

  test('A. Media Tools: editor sliders, FFmpeg trim & convert, WebVTT subtitles, ambient bg, version history', async ({ page }) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-e2e-media-'));
    const sampleMp4 = path.join(tmpDir, 'e2e_sample.mp4');
    execFileSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'color=c=#e84393:s=320x240:d=3',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
      '-c:v', 'libx264', '-c:a', 'aac', '-shortest', sampleMp4,
    ], { stdio: 'ignore' });

    const { csrfToken } = await getApiSession(page.request);
    const headers = { 'x-studio-csrf': csrfToken };
    const createdIds: number[] = [];
    let versionId = 0;

    try {
      // Upload sample MP4
      const uploadRes = await page.request.post(`${BASE}/api/media/upload`, {
        headers,
        multipart: {
          files: { name: 'e2e_sample.mp4', mimeType: 'video/mp4', buffer: fs.readFileSync(sampleMp4) },
        },
      });
      expect(uploadRes.status()).toBeLessThan(300);
      const uploaded = (await uploadRes.json()) as { uploaded?: Array<{ id: number }>; id?: number };
      const mediaId = uploaded.uploaded?.[0]?.id || uploaded.id || 0;
      expect(mediaId).toBeGreaterThan(0);
      createdIds.push(mediaId);

      // Create real announcement -> capture live snapshot -> mutate live announcement
      const annRes = await page.request.post(`${BASE}/api/announcements`, {
        headers: { ...headers, 'Content-Type': 'application/json' },
        data: { title: 'E2E_SNAP_ANN_V1', body: 'Version 1 body', eventDate: '2026-12-25' },
      });
      expect(annRes.status()).toBe(201);
      const annId = ((await annRes.json()) as { id: number }).id;

      const vRes = await page.request.post(`${BASE}/api/versions`, {
        headers: { ...headers, 'Content-Type': 'application/json' },
        data: { entityType: 'announcement', entityId: annId, captureCurrent: true, note: 'E2E live snap' },
      });
      expect(vRes.status()).toBe(201);
      versionId = ((await vRes.json()) as { id: number }).id;

      const patchAnn = await page.request.patch(`${BASE}/api/announcements/${annId}`, {
        headers: { ...headers, 'Content-Type': 'application/json' },
        data: { title: 'E2E_SNAP_ANN_V2', body: 'Version 2 mutated' },
      });
      expect(patchAnn.status()).toBe(200);

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(BASE, { waitUntil: 'networkidle' });
      const rb = page.getByTestId('recovery-start-new-btn');
      if (await rb.isVisible().catch(() => false)) await rb.click();

      await page.getByTestId('nav-section-mediaLibrary').click();
      await page.getByTestId('media-library-subtab-tools').click();
      await expect(page.getByTestId('media-tools-panel')).toBeVisible();

      // Select uploaded sample MP4 explicitly in Media Tools
      await page.getByTestId('media-tools-select').selectOption(String(mediaId));

      // Ambient background enable -> verify live on /present -> Turn Off removes it
      const presPage = await page.context().newPage();
      await presPage.goto(`${BASE}/present`, { waitUntil: 'networkidle' });
      const ambientToggle = page.getByLabel(/Enable on Projector|تفعيل على شاشة العرض/i);
      if (!(await ambientToggle.isChecked())) await ambientToggle.check();
      await expect(page.getByTestId('ambient-preview-card')).toBeVisible();
      await expect(presPage.getByTestId('projector-ambient-bg')).toBeVisible({ timeout: 5000 });
      await page.getByTestId('ambient-turn-off-btn').click();
      await expect(presPage.getByTestId('projector-ambient-bg')).toHaveCount(0, { timeout: 5000 });

      // Save non-destructive adjustments
      await page.getByRole('button', { name: /Save Adjustments|حفظ التعديل/i }).click();
      await expect(page.getByTestId('media-tools-panel')).toContainText(/saved|تم حفظ/i);

      // Real FFmpeg trim via UI
      await page.getByLabel('Trim start seconds').fill('0');
      await page.getByLabel('Trim end seconds').fill('2');
      await page.getByRole('button', { name: /Trim Clip|قص وإنشاء نسخة/i }).click();
      await expect(page.getByTestId('media-tools-panel')).toContainText(/trimmed|مقصوص/i, { timeout: 20_000 });

      // Real FFmpeg convert MP4 -> MP3 via UI
      await page.getByTestId('media-tools-panel').locator('select').nth(2).selectOption('mp3');
      await page.getByRole('button', { name: /^Convert$|^تحويل الآن$/i }).click();
      await expect(page.getByTestId('media-tools-panel')).toContainText(/MP3/i, { timeout: 25_000 });

      // Auto WebVTT subtitles via UI -> Cue editor -> Save Edited Cues -> Export link -> /present video subtitle overlay
      await expect(page.getByTestId('subtitle-asr-capability-banner')).toBeVisible();
      await page.getByPlaceholder(/Paste lyrics|ضع الكلمات/i).fill('أول سطر ترجمة\nSecond subtitle cue');
      await page.getByRole('button', { name: /Generate & Attach VTT|توليد ومحاذاة VTT/i }).click();
      await expect(page.getByTestId('subtitle-cue-editor')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('subtitle-export-vtt-link')).toBeVisible();
      await page.getByTestId('subtitle-save-cues-btn').click();

      // Present this video via real /api/media/:id/present endpoint and confirm WebVTT cue overlay renders on /present
      const presRes = await page.request.post(`${BASE}/api/media/${mediaId}/present`, {
        headers: { ...headers, 'Content-Type': 'application/json' },
        data: {},
      });
      expect(presRes.status()).toBe(200);
      await expect(presPage.getByTestId('projector-subtitle-overlay')).toBeVisible({ timeout: 8000 });
      await presPage.close();

      // Verify version snapshot is listed, Inspect opens snapshot vs live diff, Restore reverts live announcement + creates pre-restore safety backup
      await expect(page.getByTestId(`version-row-${versionId}`)).toBeVisible();
      await page.getByTestId(`version-inspect-btn-${versionId}`).click();
      await expect(page.getByTestId('version-inspect-panel')).toBeVisible();
      await expect(page.getByTestId('version-inspect-panel')).toContainText('E2E_SNAP_ANN_V1');
      await expect(page.getByTestId('version-inspect-panel')).toContainText('E2E_SNAP_ANN_V2');
      await page.screenshot({ path: path.join(ARTIFACTS, 'e2e_media_tools.png'), fullPage: false });

      await page.getByTestId(`version-restore-btn-${versionId}`).click();
      await expect(page.getByTestId('media-tools-panel')).toContainText(/restored|استرجاع/i, { timeout: 8000 });
      const annAfterRes = await page.request.get(`${BASE}/api/announcements`);
      const annAfter = ((await annAfterRes.json()) as Array<{ id: number; title: string }>).find((a) => a.id === annId);
      expect(annAfter?.title).toBe('E2E_SNAP_ANN_V1');
    } finally {
      // Disable ambient bg, clear /present, and clean synthetic DB/media rows
      await page.request.post(`${BASE}/api/presentation/clear`, {
        headers: { ...headers, 'Content-Type': 'application/json' },
      }).catch(() => {});
      await page.request.put(`${BASE}/api/backgrounds/ambient`, {
        headers: { ...headers, 'Content-Type': 'application/json' },
        data: { presetId: 'rose_sanctuary', enabled: false },
      }).catch(() => {});
      const db = new DatabaseSync(path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db'));
      db.prepare("DELETE FROM content_versions WHERE title LIKE '%E2E_SNAP_ANN_%' OR id = ?").run(versionId || -1);
      db.prepare("DELETE FROM announcements WHERE title LIKE 'E2E_SNAP_ANN_%'").run();
      const e2eRows = db.prepare("SELECT id FROM media_items WHERE title LIKE '%e2e_sample%' OR title LIKE '%E2E_SAMPLE%' OR title LIKE '%Trimmed%' OR title LIKE '%Converted%'").all() as Array<{ id: number }>;
      for (const r of e2eRows) {
        await page.request.delete(`${BASE}/api/media/${r.id}`, { headers }).catch(() => {});
      }
      for (const id of createdIds) {
        await page.request.delete(`${BASE}/api/media/${id}`, { headers }).catch(() => {});
      }
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('F. Backup & Restore: verified snapshot + disposable DB restore + failed restore preserves active DB', async ({ request }) => {
    const { csrfToken } = await getApiSession(request);
    const headers = { 'x-studio-csrf': csrfToken };

    // 1. User-initiated JSON snapshot
    const snapRes = await request.post(`${BASE}/api/backup/snapshot`, { headers });
    expect(snapRes.status()).toBeLessThan(300);

    // 2. Corrupt backup rejected without touching active DB
    const badRes = await request.post(`${BASE}/api/backup/restore`, {
      headers,
      multipart: {
        backup: { name: 'corrupt.db', mimeType: 'application/octet-stream', buffer: Buffer.from('NOT_A_VALID_SQLITE_DB') },
      },
    });
    expect(badRes.status()).toBeGreaterThanOrEqual(400);

    const activeStats = (await (await request.get(`${BASE}/api/offline/manifest`)).json()) as {
      databaseIntegrity: string;
      inventory: { books: number; verses: number; hymns: number };
    };
    expect(activeStats.databaseIntegrity).toBe('ok');
    expect(activeStats.inventory.books).toBe(66);
    expect(activeStats.inventory.verses).toBe(62202);
    expect(activeStats.inventory.hymns).toBe(22);

    // 3. Verify disposable restore copy under /tmp (never touches production DB)
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-restore-test-'));
    try {
      const disposableCopy = path.join(tmpDir, 'restored_copy.db');
      const srcDb = new DatabaseSync(path.resolve(process.cwd(), 'data', 'database', 'church_presenter.db'), { readOnly: true });
      srcDb.exec(`VACUUM INTO '${disposableCopy.replace(/'/g, "''")}'`);
      srcDb.close();
      const verifyDb = new DatabaseSync(disposableCopy, { readOnly: true });
      expect(verifyDb.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
      expect(verifyDb.prepare('PRAGMA foreign_key_check').all().length).toBe(0);
      expect((verifyDb.prepare('SELECT COUNT(*) c FROM books').get() as { c: number }).c).toBe(66);
      verifyDb.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('G. UI Database Backup & Restore: real browser .db/.churchly.json download, corrupt rejection & validated restore', async ({ page }) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-ui-backup-'));
    const createdSnapFilenames: string[] = [];

    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(BASE, { waitUntil: 'networkidle' });
      const rb = page.getByTestId('recovery-start-new-btn');
      if (await rb.isVisible().catch(() => false)) await rb.click();

      await page.getByTestId('nav-section-settings').click();
      await page.getByTestId('settings-subtab-database').click();
      await expect(page.getByTestId('backup-storage-notice')).toBeVisible();

      // 1. Download WAL-consistent .db backup through browser UI
      const dbDownloadPromise = page.waitForEvent('download');
      await page.getByTestId('database-download-db-btn').click();
      const dbDownload = await dbDownloadPromise;
      const downloadedDbPath = path.join(tmpDir, dbDownload.suggestedFilename() || 'backup.db');
      await dbDownload.saveAs(downloadedDbPath);

      const dbBuf = fs.readFileSync(downloadedDbPath);
      expect(dbBuf.length).toBeGreaterThan(100_000);
      expect(dbBuf.subarray(0, 15).toString('utf8')).toBe('SQLite format 3');

      const downloadedDb = new DatabaseSync(downloadedDbPath, { readOnly: true });
      expect(downloadedDb.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
      expect(downloadedDb.prepare('PRAGMA foreign_key_check').all().length).toBe(0);
      expect((downloadedDb.prepare('SELECT COUNT(*) AS c FROM books').get() as { c: number }).c).toBe(66);
      expect((downloadedDb.prepare('SELECT COUNT(*) AS c FROM verses').get() as { c: number }).c).toBe(62202);
      expect((downloadedDb.prepare('SELECT COUNT(*) AS c FROM hymns').get() as { c: number }).c).toBeGreaterThanOrEqual(22);
      downloadedDb.close();

      // 2. Download portable .churchly.json backup through browser UI
      const jsonDownloadPromise = page.waitForEvent('download');
      await page.getByTestId('backup-export-json-btn').click();
      const jsonDownload = await jsonDownloadPromise;
      const downloadedJsonPath = path.join(tmpDir, jsonDownload.suggestedFilename() || 'backup.churchly.json');
      await jsonDownload.saveAs(downloadedJsonPath);
      const parsedJson = JSON.parse(fs.readFileSync(downloadedJsonPath, 'utf8')) as {
        format?: string;
        checksumSha256?: string;
      };
      expect(parsedJson.format).toBe('churchly-backup-v1');
      expect(typeof parsedJson.checksumSha256).toBe('string');
      expect((parsedJson.checksumSha256 || '').length).toBeGreaterThanOrEqual(32);

      // 3. Create Local Snapshot via UI button
      const beforeSnaps = (await (await page.request.get(`${BASE}/api/backup/snapshots`)).json()) as Array<{ filename: string }>;
      await page.getByTestId('backup-create-snapshot-btn').click();
      await expect(page.getByTestId('backup-restore-status')).toContainText(/snapshot created|تم إنشاء لقطة/i, {
        timeout: 10_000,
      });
      const afterSnaps = (await (await page.request.get(`${BASE}/api/backup/snapshots`)).json()) as Array<{ filename: string }>;
      for (const s of afterSnaps) {
        if (!beforeSnaps.some((b) => b.filename === s.filename)) createdSnapFilenames.push(s.filename);
      }

      // 4. Reject corrupt backup file via UI upload (modal must stay closed & error banner shown)
      const corruptPath = path.join(tmpDir, 'corrupt_upload.db');
      fs.writeFileSync(corruptPath, 'CORRUPTED_NOT_SQLITE_OR_JSON_DATA', 'utf8');
      await page.getByTestId('backup-upload-input').setInputFiles(corruptPath);
      await expect(page.getByTestId('backup-restore-status')).toBeVisible({ timeout: 8000 });
      await expect(page.getByTestId('backup-confirm-restore-btn')).toHaveCount(0);

      // 5. Upload valid .churchly.json backup -> validation modal opens -> confirm & restore -> verify DB healthy
      await page.getByTestId('backup-upload-input').setInputFiles(downloadedJsonPath);
      const confirmBtn = page.getByTestId('backup-confirm-restore-btn');
      await expect(confirmBtn).toBeVisible({ timeout: 10_000 });
      await expect(confirmBtn).toBeDisabled();
      await page.getByTestId('backup-confirm-checkbox').check();
      await expect(confirmBtn).toBeEnabled();
      await confirmBtn.click();
      await expect(page.getByTestId('backup-restore-status')).toContainText(/restored successfully|تمت استعادة البيانات/i, {
        timeout: 15_000,
      });

      const manifestAfter = (await (await page.request.get(`${BASE}/api/offline/manifest`)).json()) as {
        databaseIntegrity: string;
        inventory: { books: number; verses: number; hymns: number };
      };
      expect(manifestAfter.databaseIntegrity).toBe('ok');
      expect(manifestAfter.inventory.books).toBe(66);
      expect(manifestAfter.inventory.verses).toBe(62202);
      expect(manifestAfter.inventory.hymns).toBeGreaterThanOrEqual(22);

      // Track any pre_restore snapshot created by step 5 for clean workspace hygiene
      const postRestoreSnaps = (await (await page.request.get(`${BASE}/api/backup/snapshots`)).json()) as Array<{ filename: string }>;
      for (const s of postRestoreSnaps) {
        if (!beforeSnaps.some((b) => b.filename === s.filename) && !createdSnapFilenames.includes(s.filename)) {
          createdSnapFilenames.push(s.filename);
        }
      }
    } finally {
      // Clean temporary test snapshot files/rows cleanly via server HTTP API (never open live WAL DB RW externally)
      try {
        const { csrfToken } = await getApiSession(page.request);
        for (const fn of createdSnapFilenames) {
          await page.request
            .delete(`${BASE}/api/backup/snapshot/${encodeURIComponent(fn)}`, {
              headers: { 'x-studio-csrf': csrfToken },
            })
            .catch(() => {});
        }
      } catch {
        // ignore cleanup session error
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

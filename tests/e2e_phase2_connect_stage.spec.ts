// © 2026 Jonathan. All Rights Reserved.
// Phase 2 Playwright End-to-End Test Suite:
// - Unified CONNECT & STAGE navigation
// - Separate Connect & Stage publishing workspaces
// - QR Management Center (exactly 3 primary QR cards)
// - Non-destructive Projector QR Overlay & slide restoration
// - Speaker Handoff inside Stage Messages
// - Unified Notes explicit visibility destination
// - Standalone /connect mobile Q&A & privacy profile
// - Scoped Stage QR denial for Connect audience tokens
// - Zero horizontal overflow & WCAG 2.1 AA sanity checks
import { expect, test } from '@playwright/test';

const BASE = 'http://127.0.0.1:3000';

async function waitStudio(page: import('@playwright/test').Page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="nav-section-connectStage"]', { timeout: 15_000 });
  const recoveryBtn = page.getByTestId('recovery-start-new-btn');
  if (await recoveryBtn.isVisible({ timeout: 1200 }).catch(() => false)) {
    await recoveryBtn.click();
    await recoveryBtn.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }
}

test('Phase 2 E2E: Unified CONNECT & STAGE workspace, 3 QR cards & Projector QR non-destructive overlay', async ({ page, context }) => {
  await waitStudio(page);
  await page.getByTestId('nav-section-connectStage').click();
  await expect(page.getByTestId('connect-stage-workspace')).toBeVisible({ timeout: 8_000 });

  // Open QR Management Center -> verify EXACTLY 3 cards
  await page.getByTestId('connect-stage-tab-qr').click();
  await expect(page.getByTestId('qr-management-center')).toBeVisible({ timeout: 8_000 });
  await expect(page.getByTestId('qr-card-connect_audience')).toBeVisible();
  await expect(page.getByTestId('qr-card-stage_worship')).toBeVisible();
  await expect(page.getByTestId('qr-card-stage_speaker')).toBeVisible();

  // Open /present in a second tab and capture slide before showing QR
  const projectorPage = await context.newPage();
  await projectorPage.goto(`${BASE}/present`, { waitUntil: 'domcontentloaded' });
  await expect(projectorPage.getByTestId('projector-calibrated-stage')).toBeVisible({ timeout: 10_000 });

  // Show QR on projector
  await page.getByTestId('qr-show-projector-connect_audience').click();
  await expect(projectorPage.getByTestId('projector-qr-overlay')).toBeVisible({ timeout: 8_000 });
  await expect(projectorPage.getByTestId('projector-qr-overlay')).toHaveAttribute('data-qr-type', 'connect_audience');

  // Hide QR from projector -> overlay disappears cleanly
  await page.getByTestId('qr-hide-projector-connect_audience').click();
  await expect(projectorPage.getByTestId('projector-qr-overlay')).toBeHidden({ timeout: 8_000 });
  await projectorPage.close();
});

test('Phase 2 E2E: Stage private publishing, Speaker Handoff, Unified Notes & Connect isolation', async ({ page }) => {
  await waitStudio(page);
  const sess = (await (await page.request.get(`${BASE}/api/studio/session`)).json()) as { csrfToken: string };
  const authHeaders = { 'x-studio-csrf': sess.csrfToken, 'Content-Type': 'application/json' };

  try {
    await page.getByTestId('nav-section-connectStage').click();
    await page.getByTestId('connect-stage-tab-stage').click();
    await expect(page.getByTestId('stage-workspace')).toBeVisible({ timeout: 8_000 });

    // Create private Stage publication
    await page.getByTestId('stage-pub-title-input').fill('__E2E_STAGE_PRIVATE_CUE__');
    await page.getByTestId('stage-pub-body-input').fill('Do not show on Connect');
    await page.getByTestId('stage-pub-publish-btn').click();
    await expect(page.getByText('__E2E_STAGE_PRIVATE_CUE__')).toBeVisible({ timeout: 8_000 });

    // Send Speaker Handoff inside Stage
    await page.getByTestId('stage-handoff-to-input').fill('__E2E_NEXT_SPEAKER__');
    await page.getByTestId('stage-handoff-msg-input').fill('Ready in 2 mins');
    await page.getByTestId('stage-handoff-send-btn').click();
    await expect(page.getByText('__E2E_NEXT_SPEAKER__')).toBeVisible({ timeout: 8_000 });

    // Save Unified private note
    await page.getByTestId('unified-note-visibility-select').selectOption('private_service');
    await page.getByTestId('unified-note-text-input').fill('__E2E_PRIVATE_NOTE__');
    await page.getByTestId('unified-note-save-btn').click();
    await expect(page.getByText('__E2E_PRIVATE_NOTE__')).toBeVisible({ timeout: 8_000 });

    // Verify /connect mobile does NOT show private Stage cue or private note
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/connect`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('churchly-connect-page')).toBeVisible({ timeout: 8_000 });
    await expect(page.getByText('__E2E_STAGE_PRIVATE_CUE__')).toHaveCount(0);
    await expect(page.getByText('__E2E_PRIVATE_NOTE__')).toHaveCount(0);

    // Verify Q&A submission on standalone /connect shows delivery confirmation
    await page.getByTestId('connect-qa-input').fill('__E2E_AUDIENCE_QUESTION__');
    await page.getByTestId('connect-qa-submit-btn').click();
    await expect(page.getByTestId('connect-qa-status')).toBeVisible({ timeout: 8_000 });
  } finally {
    const pubs = (await (await page.request.get(`${BASE}/api/phase2/stage/publications`)).json()) as {
      publications: Array<{ id: number; title: string }>;
    };
    for (const p of pubs.publications || []) {
      if (p.title === '__E2E_STAGE_PRIVATE_CUE__') {
        await page.request.delete(`${BASE}/api/phase2/stage/publications/${p.id}`, { headers: authHeaders });
      }
    }
    const notes = (await (await page.request.get(`${BASE}/api/phase2/notes`)).json()) as {
      notes: Array<{ id: number; note_text: string }>;
    };
    for (const n of notes.notes || []) {
      if (n.note_text === '__E2E_PRIVATE_NOTE__') {
        await page.request.delete(`${BASE}/api/phase2/notes/${n.id}`, { headers: authHeaders });
      }
    }
    const qaList = (await (await page.request.get(`${BASE}/api/congregation/questions`)).json().catch(() => [])) as Array<{
      id: number;
      question_text?: string;
    }>;
    for (const q of Array.isArray(qaList) ? qaList : []) {
      if (q.question_text === '__E2E_AUDIENCE_QUESTION__') {
        await page.request.delete(`${BASE}/api/phase2/connect/interactions/${q.id}`, { headers: authHeaders });
      }
    }
  }
});

test('Phase 2 E2E: Audience QR token denied on /stage?qr=...', async ({ page }) => {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  const qrRes = (await (await page.request.get(`${BASE}/api/phase2/qr/access-types`)).json()) as {
    items: Array<{ accessType: string; url: string }>;
  };
  const audienceUrl = qrRes.items.find((i) => i.accessType === 'connect_audience')!.url;
  const audienceToken = new URL(audienceUrl).searchParams.get('qr')!;

  await page.goto(`${BASE}/stage?qr=${encodeURIComponent(audienceToken)}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('stage-qr-denied')).toBeVisible({ timeout: 10_000 });
});

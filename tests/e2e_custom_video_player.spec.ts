import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE_URL = 'http://127.0.0.1:3000';

test.describe('Churchly Custom Video Player, Touch/Pointer, Keyboard Shortcuts & Provider Capability Gating E2E', () => {
  test.setTimeout(90_000);

  test('Local MP4 plays continuously with custom Churchly controls, pointer/touch scrub, speed 0.25x-2x, theater/fullscreen, keyboard shortcuts & input guard', async ({
    page,
    request,
    context,
  }) => {
    const tmpVideo = path.join(os.tmpdir(), `churchly_e2e_video_${Date.now()}.mp4`);
    let uploadedMediaId: number | null = null;
    const createdEmbedIds: number[] = [];
    const createdJobIds: string[] = [];
    const consoleErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (!txt.includes('status of 400') && !txt.includes('ERR_ABORTED')) {
          consoleErrors.push(txt);
        }
      }
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    try {
      // Synthesize a valid 16-second MP4 using system ffmpeg (testsrc + silent audio)
      execFileSync('ffmpeg', [
        '-y',
        '-f', 'lavfi',
        '-i', 'testsrc=size=640x360:rate=24:duration=16',
        '-f', 'lavfi',
        '-i', 'anullsrc=r=44100:cl=mono:d=16',
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-shortest',
        tmpVideo,
      ]);

      // Upload via API
      const fileBuffer = fs.readFileSync(tmpVideo);
      const uploadRes = await request.post(`${BASE_URL}/api/media/upload`, {
        multipart: {
          files: {
            name: 'churchly_custom_player_test.mp4',
            mimeType: 'video/mp4',
            buffer: fileBuffer,
          },
          category: 'Videos',
        },
      });
      expect([200, 201]).toContain(uploadRes.status());
      const uploadedJson = await uploadRes.json();
      uploadedMediaId = uploadedJson.uploaded?.[0]?.id ?? null;
      expect(uploadedMediaId).toBeTruthy();

      // Open Churchly Operator UI -> Media Library -> Videos tab
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.getByTestId('nav-section-mediaLibrary').click();

      const videosTab = page.getByRole('tab', { name: /Videos \(|مشغل الفيديو/i });
      await expect(videosTab).toBeVisible({ timeout: 10_000 });
      await videosTab.click();

      // Wait for custom Churchly Video Controls and <video> element
      const controls = page.getByTestId('churchly-video-controls');
      await expect(controls).toBeVisible({ timeout: 10_000 });
      await expect(controls).toHaveAttribute('data-seek-enabled', 'true');
      await expect(controls).toHaveAttribute('data-speed-enabled', 'true');

      const videoEl = page.locator('video').first();
      await expect(videoEl).toBeVisible({ timeout: 10_000 });
      await page.waitForFunction(() => {
        const v = document.querySelector('video');
        return Boolean(v && Number.isFinite(v.duration) && v.duration > 10);
      });

      // 1. Play & verify time actually advances continuously
      await page.getByTestId('cvp-play-pause').click();
      await page.waitForTimeout(1600);
      const playingTime = await videoEl.evaluate((v: HTMLVideoElement) => ({ paused: v.paused, t: v.currentTime }));
      expect(playingTime.paused).toBe(false);
      expect(playingTime.t).toBeGreaterThan(0.5);

      // 2. +10s and -10s buttons
      await page.getByTestId('cvp-fwd-10').click();
      await page.waitForTimeout(150);
      const afterFwd = await videoEl.evaluate((v: HTMLVideoElement) => v.currentTime);
      expect(afterFwd).toBeGreaterThanOrEqual(9.5);

      await page.getByTestId('cvp-back-10').click();
      await page.waitForTimeout(150);
      const afterBack = await videoEl.evaluate((v: HTMLVideoElement) => v.currentTime);
      expect(afterBack).toBeLessThan(afterFwd - 7);

      // 3. Pointer / Touch scrubbing along [data-testid="cvp-timeline"]
      const timeline = page.getByTestId('cvp-timeline');
      const box = await timeline.boundingBox();
      expect(box).toBeTruthy();
      if (box) {
        const y = box.y + box.height / 2;
        await page.mouse.move(box.x + box.width * 0.2, y);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.55, y, { steps: 6 });
        await page.mouse.up();
      }
      await page.waitForTimeout(200);
      const scrubbedTime = await videoEl.evaluate((v: HTMLVideoElement) => v.currentTime);
      expect(scrubbedTime).toBeGreaterThan(6);
      expect(scrubbedTime).toBeLessThan(12);

      // 4. Playback Speed menu (0.25x - 2x)
      await page.getByTestId('cvp-speed-btn').click();
      const speedMenu = page.getByTestId('cvp-speed-menu');
      await expect(speedMenu).toBeVisible();
      await speedMenu.getByRole('button', { name: '1.5x' }).click();
      const rateAfter = await videoEl.evaluate((v: HTMLVideoElement) => v.playbackRate);
      expect(rateAfter).toBe(1.5);

      // 5. Mute & Volume slider
      await page.getByTestId('cvp-mute').click();
      expect(await videoEl.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
      await page.getByTestId('cvp-mute').click();
      expect(await videoEl.evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);

      // 6. Loop toggle & Theater mode toggle
      await page.getByTestId('cvp-loop').click();
      expect(await videoEl.evaluate((v: HTMLVideoElement) => v.loop)).toBe(true);

      const stage = page.locator('[data-theater-mode]').first();
      await expect(stage).toHaveAttribute('data-theater-mode', 'false');
      await page.getByTestId('cvp-theater').click();
      await expect(stage).toHaveAttribute('data-theater-mode', 'true');

      // 7. Stop resets to 00:00 and pauses; Replay starts at 0 and plays
      await page.getByTestId('cvp-stop').click();
      await page.waitForTimeout(150);
      const stopped = await videoEl.evaluate((v: HTMLVideoElement) => ({ paused: v.paused, t: v.currentTime }));
      expect(stopped.paused).toBe(true);
      expect(stopped.t).toBeLessThan(0.5);

      await page.getByTestId('cvp-replay').click();
      await page.waitForTimeout(250);
      expect(await videoEl.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);

      // 8. Keyboard shortcuts (blur button focus first; Space/K/ArrowRight/Shift+ArrowLeft/M/T/Escape/5)
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('k'); // pause
      await page.waitForTimeout(120);
      expect(await videoEl.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);

      await page.keyboard.press('5'); // jump to 50% (~8s)
      await page.waitForTimeout(120);
      const pctTime = await videoEl.evaluate((v: HTMLVideoElement) => v.currentTime);
      expect(pctTime).toBeGreaterThan(6.5);
      expect(pctTime).toBeLessThan(10);

      await page.keyboard.press('ArrowRight'); // +5s
      await page.waitForTimeout(120);
      expect(await videoEl.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(pctTime + 3.5);

      await page.keyboard.press('Shift+ArrowLeft'); // -10s
      await page.waitForTimeout(120);
      expect(await videoEl.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeLessThan(6);

      await page.keyboard.press('m'); // mute toggle
      expect(await videoEl.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
      await page.keyboard.press('m');

      await page.keyboard.press('Escape'); // exits theater mode
      await expect(stage).toHaveAttribute('data-theater-mode', 'false');

      // Verify keyboard shortcuts DO NOT fire when typing inside an <input>
      const playlistInput = page.locator('input[placeholder*="playlist"], input[placeholder*="قائمة"]').first();
      await playlistInput.focus();
      const pausedBeforeTyping = await videoEl.evaluate((v: HTMLVideoElement) => v.paused);
      await page.keyboard.type('km 5');
      expect(await videoEl.evaluate((v: HTMLVideoElement) => v.paused)).toBe(pausedBeforeTyping);
      await playlistInput.fill('');

      // 9. Zero-chrome check on Audience Projector /present while remote strip controls playback
      await request.post(`${BASE_URL}/api/media/${uploadedMediaId}/present`, { data: { slideIndex: 0 } });
      const projectorPage = await context.newPage();
      await projectorPage.goto(`${BASE_URL}/present`, { waitUntil: 'domcontentloaded' });
      await expect(projectorPage.locator('video').first()).toBeVisible({ timeout: 10_000 });
      await expect(projectorPage.getByTestId('churchly-video-controls')).toHaveCount(0);
      await projectorPage.close();

      // 10. Provider capability gating check for Vimeo (seek/speed/stop disabled with bilingual explanation)
      const vimeoRes = await request.post(`${BASE_URL}/api/media/import/execute`, {
        data: {
          url: 'https://vimeo.com/76979871',
          customTitle: '__E2E_VIMEO_CAPS__',
          category: 'Online Videos',
          allowDuplicate: true,
        },
      });
      if (vimeoRes.ok()) {
        const vimeoData = await vimeoRes.json();
        if (vimeoData.item?.id) createdEmbedIds.push(vimeoData.item.id);
        if (vimeoData.job?.id) createdJobIds.push(vimeoData.job.id);
      }

      expect(createdEmbedIds.length).toBeGreaterThan(0);
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByTestId('nav-section-mediaLibrary').click();
      await page.getByRole('button', { name: 'Open __E2E_VIMEO_CAPS__' }).click();
      const viewer = page.getByTestId('universal-media-viewer');
      await expect(viewer).toBeVisible({ timeout: 10_000 });
      const umvControls = viewer.getByTestId('churchly-video-controls');
      await expect(umvControls).toHaveAttribute('data-seek-enabled', 'false');
      await expect(umvControls).toHaveAttribute('data-speed-enabled', 'false');
      await expect(viewer.getByTestId('cvp-speed-btn')).toBeDisabled();
      await expect(viewer.getByTestId('cvp-stop')).toBeDisabled();
      await expect(viewer.getByTestId('cvp-capability-note')).toBeVisible();

      expect(consoleErrors).toEqual([]);
      expect(serverErrors).toEqual([]);
    } finally {
      await request.post(`${BASE_URL}/api/presentation/controls`, { data: { isPresenting: false } }).catch(() => {});
      if (uploadedMediaId) {
        await request.delete(`${BASE_URL}/api/media/${uploadedMediaId}`).catch(() => {});
      }
      for (const id of createdEmbedIds) {
        await request.delete(`${BASE_URL}/api/media/${id}`).catch(() => {});
      }
      for (const jid of createdJobIds) {
        await request.delete(`${BASE_URL}/api/media/import/jobs/${encodeURIComponent(jid)}`).catch(() => {});
      }
      try { fs.unlinkSync(tmpVideo); } catch { /* ignore */ }
    }
  });
});

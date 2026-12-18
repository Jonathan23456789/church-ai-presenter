import { defineConfig } from '@playwright/test';
import fs from 'node:fs';

const fallbackHeadlessShell = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  (fs.existsSync(fallbackHeadlessShell) ? fallbackHeadlessShell : undefined);

export default defineConfig({
  testDir: './tests',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:3000',
    headless: true,
    launchOptions: executablePath ? { executablePath } : {},
  },
});

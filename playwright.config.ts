/**
 * The browser test (`pnpm run test:browser`, `server/test/browser/`): the built
 * web client in Chromium and Firefox against the real `serve`. One worker, as
 * each file boots a server; the first boot on a runner can take two minutes.
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: 'server/test/browser',
    testMatch: '**/*.browser.ts',
    fullyParallel: false,
    workers: 1,
    retries: 0,
    forbidOnly: !!process.env.CI,
    timeout: 120_000,
    reporter: process.env.CI ? [['list'], ['github']] : 'list',
    use: { trace: 'retain-on-failure' },
    projects: [
        { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
        { name: 'firefox', use: { ...devices['Desktop Firefox'] } }
    ]
});

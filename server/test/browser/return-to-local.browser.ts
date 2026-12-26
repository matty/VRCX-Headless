/**
 * Going back from headless to local mode, as the user does it in the
 * desktop's window: Settings > Advanced in the built renderer, the real
 * main-process code and the real `serve`. What becomes of the database at the
 * next start is `../return-to-local.integration.test.ts`'s.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { expect, test, type Page } from '@playwright/test';

import {
    checkoutVersion,
    prepareTemplateDatabase,
    startFakeVRChat,
    startServer,
    type FakeVRChat,
    type ServerUnderTest,
    type Template
} from '../harness/index.ts';
import { openDesktopApp, type DesktopApp } from './desktop-app.ts';

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;
let app: DesktopApp | undefined;

test.skip(({ browserName }) => browserName !== 'chromium', 'The desktop app is Electron, which is Chromium');

test.beforeAll(async () => {
    test.setTimeout(240_000);
    fake = await startFakeVRChat();
    template = await prepareTemplateDatabase(fake);
    // The welcome an account sees once would cover the status bar.
    const db = new DatabaseSync(template.scratch.databasePath);
    db.exec("INSERT INTO configs (`key`, `value`) VALUES ('config:vrcx_onboarding_welcome_seen', 'true')");
    db.close();
    server = await startServer({ template });
});

test.afterEach(() => {
    app?.close();
    app = undefined;
});

test.afterAll(async () => {
    await server?.stop();
    server?.scratch.remove();
    template?.scratch.remove();
    await fake?.close();
});

function makeLocalDatabase(file: string) {
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE configs (`key` TEXT PRIMARY KEY, `value` TEXT)');
    db.close();
}

async function openReturn(page: Page) {
    // The app opens its first page while it signs in, which can leave Settings again: until it stays.
    await expect(async () => {
        await page.evaluate(() => {
            window.location.hash = '#/settings';
        });
        await page.getByRole('tab', { name: 'Advanced' }).click({ timeout: 2000 });
        await page.getByRole('button', { name: 'Go back…' }).scrollIntoViewIfNeeded({ timeout: 2000 });
    }).toPass({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Go back…' }).click();
    await expect(page.getByText("Advanced: most people don't need this")).toBeVisible();
}

test('brings the server’s data to this computer and restarts', async ({ page }) => {
    app = await openDesktopApp(page, { server, version: checkoutVersion() });
    const database = path.join(server.scratch.dir, 'desktop', 'VRCX.sqlite3');
    makeLocalDatabase(database);

    await openReturn(page);
    await page.getByRole('button', { name: "Bring the server's data" }).click();
    const start = page.getByRole('button', { name: 'Bring data and restart' });
    await expect(page.getByText('You sign in to VRChat again on this computer')).toBeVisible();
    await expect(page.getByText('is kept in the "backups" folder')).toBeVisible();
    await expect(start).toBeDisabled();
    await page.getByText("I understand this replaces this computer's database").click();
    await start.click();

    await expect(page.getByText('Done. VRCX is restarting in local mode. Sign in to VRChat there.')).toBeVisible({
        timeout: 30_000
    });
    expect(app.modeRestarts()).toBe(1);
    expect(existsSync(`${database}.from-server`)).toBe(true);
});

test('goes back without the data, once it has said what that means', async ({ page }) => {
    const dataDir = path.join(server.scratch.dir, 'desktop-without-database');
    app = await openDesktopApp(page, { server, version: checkoutVersion(), dataDir });
    await openReturn(page);
    await page.getByRole('button', { name: 'Use the database already on this computer' }).click();
    await expect(page.getByText('There is no VRCX database on this computer')).toBeVisible();
    await page.getByText("I understand the server's data does not come with it").click();
    await page.getByRole('button', { name: 'Restart in local mode' }).click();
    await expect.poll(() => app.modeRestarts()).toBe(1);
});

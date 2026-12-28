/**
 * What the desktop's window shows when the app and its server are different
 * versions: the built renderer (`pnpm run prod-linux`) against the real
 * `serve`, over the real main-process connection (`desktop-app.ts`).
 *
 * An app older than its server used to open on a blank window. The link
 * refuses every request once the versions differ, and the app moves the table
 * layouts an earlier version left in `localStorage` to the server before it
 * mounts, so the first refused write ended it there. With nothing left over
 * it opened on a VRChat sign-in form that could not work, and said nothing.
 * Either way the message to update had nowhere to appear.
 *
 * The updater that runs before any window is tested in
 * `../desktop-upgrade.integration.test.ts`; these are the cases it leaves to
 * the window: its download failed, there was nothing it could install, or the
 * server was updated while the app was open.
 */
import { expect, test, type Page } from '@playwright/test';

import { PROTOCOL } from '../../../shared/protocol/version.ts';
import {
    checkoutVersion,
    fakeFriend,
    GITHUB_RELEASES,
    prepareTemplateDatabase,
    releaseAssets,
    releasesEnv,
    restartServer,
    startFakeVRChat,
    startServer,
    versionAt,
    type FakeVRChat,
    type ServerUnderTest,
    type Template
} from '../harness/index.ts';
import { openDesktopApp, type DesktopApp, type DesktopAppOptions } from './desktop-app.ts';

const FRIEND = fakeFriend(1);
const SERVER_VERSION = checkoutVersion();
const OLDER = { version: versionAt(-1), protocol: PROTOCOL - 1 };
const NEWER = { version: versionAt(1), protocol: PROTOCOL + 1 };
const RELEASED = { preloads: [GITHUB_RELEASES], env: releasesEnv([SERVER_VERSION, versionAt(-1)]) };

/** What a version that kept its table layouts in the renderer leaves behind. */
const LEFT_BY_OLD_VERSION = {
    VRCX_recentActions: '[]',
    'vrcx:table:friendLog': JSON.stringify({ sorting: [{ id: 'created_at', desc: true }] }),
    'reka:splitter': '{"layout":[20,80]}',
    VRCX_MutualGraphExcludedFriends: '[]'
};

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;
let app: DesktopApp | undefined;

test.skip(({ browserName }) => browserName !== 'chromium', 'The desktop app is Electron, which is Chromium');

test.beforeAll(async () => {
    test.setTimeout(240_000);
    fake = await startFakeVRChat({ friends: [FRIEND] });
    template = await prepareTemplateDatabase(fake);
    server = await startServer({ template, ...RELEASED });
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

async function open(page: Page, options: Omit<DesktopAppOptions, 'server'> & { server?: ServerUnderTest }) {
    app = await openDesktopApp(page, { server, ...options });
    return app;
}

const prompt = (page: Page) => page.getByRole('alertdialog');
const downloads = (desktop: DesktopApp) =>
    desktop.nativeCalls.filter((call) => call.name === 'AppApiElectron.DownloadUpdate').map((call) => call.args);

/** The AppImage or installer this machine takes: the page reads the OS from the browser. */
function expectedDownload() {
    const suffix = process.platform === 'win32' ? 'win-x64.exe' : '-x64.AppImage';
    const asset = releaseAssets(SERVER_VERSION).find(({ name }) => name.endsWith(suffix));
    return [asset.url, asset.hash, asset.size];
}

test('an app that matches its server opens, and takes over what an older version left', async ({ page }) => {
    await open(page, { version: SERVER_VERSION, localStorage: LEFT_BY_OLD_VERSION });
    await expect(page.getByText(FRIEND.displayName).first()).toBeVisible({ timeout: 30_000 });
    await expect(prompt(page)).toHaveCount(0);
    const left = await page.evaluate(() => Object.keys(localStorage));
    expect(left.filter((key) => key in LEFT_BY_OLD_VERSION)).toEqual([]);
});

for (const [name, localStorage] of [
    ['with table layouts an older version left behind', LEFT_BY_OLD_VERSION],
    ['with nothing left behind', {}]
] as const) {
    test(`an older app ${name} asks to update, and installs the server's release`, async ({ page }) => {
        const desktop = await open(page, { ...OLDER, localStorage });
        await expect(prompt(page)).toBeVisible();
        await expect(prompt(page)).toHaveAccessibleName('Update VRCX to continue');
        await expect(prompt(page)).toContainText('Your server runs a newer version than this app');
        await expect(prompt(page)).toContainText(OLDER.version);
        await expect(prompt(page)).toContainText(`Version ${SERVER_VERSION} is ready to install.`);
        // Asked, not done: nothing is downloaded until the user says so.
        expect(downloads(desktop)).toEqual([]);

        await page.getByRole('button', { name: 'Update and restart' }).click();
        await expect.poll(() => desktop.restarts).toEqual([true]);
        expect(downloads(desktop)).toEqual([expectedDownload()]);
    });
}

test('a failed download says why and can be tried again', async ({ page }) => {
    const desktop = await open(page, { ...OLDER, downloadError: 'The hash does not match' });
    await page.getByRole('button', { name: 'Update and restart' }).click();
    await expect(prompt(page)).toContainText('The update failed: ');
    await expect(prompt(page)).toContainText('The hash does not match');
    expect(desktop.restarts).toEqual([]);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('button', { name: 'Update and restart' })).toBeVisible();
});

test('an older app that cannot update itself points to the downloads', async ({ page }) => {
    const desktop = await open(page, { ...OLDER, canSelfUpdate: false, localStorage: LEFT_BY_OLD_VERSION });
    await expect(prompt(page)).toContainText('This copy of the app cannot update itself');
    await expect(page.getByRole('button', { name: 'Update and restart' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Open the downloads page' }).click();
    await expect
        .poll(() => desktop.nativeCalls.find((call) => call.name === 'AppApiElectron.OpenLink')?.args)
        .toEqual(['https://github.com/WentTheFox/VRCX-Headless/releases']);
});

test('a newer app says the server needs the update, and can leave it', async ({ page }) => {
    const desktop = await open(page, { ...NEWER, localStorage: LEFT_BY_OLD_VERSION });
    await expect(prompt(page)).toHaveAccessibleName('Your VRCX server is out of date');
    await expect(prompt(page)).toContainText(NEWER.version);
    await expect(prompt(page)).toContainText(SERVER_VERSION);
    await expect(prompt(page)).toContainText('docker compose pull');
    await expect(page.getByRole('button', { name: 'Update and restart' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Check again' }).click();
    await expect(prompt(page)).toContainText('docker compose pull');
    expect(desktop.restarts).toEqual([]);
    await page.getByRole('button', { name: 'Sign out of this server' }).click();
    await expect.poll(() => desktop.setupPageOpened()).toBe(true);
});

test('a server updated while the app is open asks for the update there and then', async ({ page }) => {
    test.setTimeout(240_000);
    const desktop = await open(page, { version: OLDER.version });
    await expect(page.getByText(FRIEND.displayName).first()).toBeVisible({ timeout: 30_000 });
    // One of the app's own dialogs is open under it, which must not keep it from being used.
    await expect(page.getByText('Welcome to VRCX')).toBeVisible();
    desktop.speakProtocol(OLDER.protocol);
    server = await restartServer(server, RELEASED);
    await expect(prompt(page)).toHaveAccessibleName('Update VRCX to continue', { timeout: 60_000 });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Update and restart' }).click();
    await expect.poll(() => desktop.restarts).toEqual([true]);
});

test('a server of a newer release with the same protocol asks too, and can be put off', async ({ page }) => {
    const desktop = await open(page, { version: OLDER.version });
    await expect(prompt(page)).toHaveAccessibleName('Update VRCX to match your server', { timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Update and restart' })).toBeVisible();
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(prompt(page)).toHaveCount(0);
    await expect(page.getByText(FRIEND.displayName).first()).toBeVisible({ timeout: 30_000 });
    expect(downloads(desktop)).toEqual([]);
});

test('an older app whose release is not published says so', async ({ page }) => {
    test.setTimeout(240_000);
    const unreleased = await startServer({ template, preloads: [GITHUB_RELEASES], env: releasesEnv([versionAt(-1)]) });
    try {
        await open(page, { ...OLDER, server: unreleased, localStorage: LEFT_BY_OLD_VERSION });
        await expect(prompt(page)).toContainText('found no published release that matches its version');
        await expect(page.getByRole('button', { name: 'Open the downloads page' })).toBeVisible();
    } finally {
        app?.close();
        await unreleased.stop();
        unreleased.scratch.remove();
    }
});

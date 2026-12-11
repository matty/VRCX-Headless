/**
 * The web client on a phone (the `android` and `iphone` projects): the
 * sign-in form fits a small screen, and the app signs in and loads with no
 * page error, console error or failed request at phone size.
 *
 * Then the phone shell (overlay/src/components/mobile/): one panel at a time with a bottom tab bar, the friends panel
 * full width behind the Friends tab, upstream's menu as a sheet behind More, an entity dialog as a sheet whose\n * tabs
 * can all be reached and which the back gesture closes, and no shared\n * setting written by any of it, since the panel
 * sizes and the menu state are the owner's other devices' too. docs/plans/mobile-support.md adds an assertion here with
 * each part it builds.
 */
import { expect, test, type Page } from '@playwright/test';

import {
    fakeFriend,
    prepareTemplateDatabase,
    startFakeVRChat,
    startServer,
    type FakeVRChat,
    type ServerUnderTest,
    type Template
} from '../harness/index.ts';
import { answerOffLoopbackRequests, seedSettings, serverOrigin, signIn, watchForProblems } from './session.ts';

const FRIEND = fakeFriend(1);

/** What opening the friend's dialog asks VRChat beyond the profile: no represented group, and no mutuals. */
const FRIEND_DIALOG_ROUTES = {
    [`GET /users/${FRIEND.id}/groups/represented`]: { body: {} },
    [`GET /users/${FRIEND.id}/mutuals`]: { body: { friends: 0, groups: 0 } }
};

/**
 * WebKit logs, as an error, that it does not know the viewport's `interactive-widget` key. The key is for Chrome on
 * Android, where it keeps the keyboard off the focused field; Safari already resizes for the keyboard.
 */
const SAFARI_VIEWPORT_NOTICE = /^console error: Viewport argument key "interactive-widget" not recognized/;

/** The narrowest phone the plan supports, and an older small one below it that should still not break. */
const NARROW_WIDTHS = [360, 320];

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;

test.beforeAll(async () => {
    test.setTimeout(240_000);
    fake = await startFakeVRChat({ friends: [FRIEND], routes: FRIEND_DIALOG_ROUTES });
    template = await prepareTemplateDatabase(fake);
    // Seen once on the first start: a real install has dismissed it.
    seedSettings(template.scratch.databasePath, { VRCX_onboarding_welcome_seen: 'true' });
    server = await startServer({ template });
});

test.afterAll(async () => {
    await server?.stop();
    server?.scratch.remove();
    template?.scratch.remove();
    await fake?.close();
});

/** How far the page scrolls sideways: 0 when nothing is wider than the screen. */
function horizontalOverflow(page: Page) {
    return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

test('the sign-in form fits on a phone screen', async ({ page, browserName }) => {
    await page.goto(serverOrigin(server, browserName));
    const form = page.locator('form').filter({ has: page.locator('input[autocomplete="one-time-code"]') });
    await expect(form).toBeVisible();

    for (const width of [page.viewportSize().width, ...NARROW_WIDTHS]) {
        await page.setViewportSize({ width, height: page.viewportSize().height });
        const box = await form.boundingBox();
        expect.soft(box.x, `form's left edge at ${width} px`).toBeGreaterThanOrEqual(0);
        expect.soft(box.x + box.width, `form's right edge at ${width} px`).toBeLessThanOrEqual(width);
        expect.soft(await horizontalOverflow(page), `sideways scroll at ${width} px`).toBe(0);
    }
});

/**
 * The controls of a table page's toolbar (the filters and search above upstream's DataTableLayout) that are out
 * of reach: past the right edge of the screen, and not inside a row that scrolls sideways itself.
 */
function toolbarControlsOffScreen(page: Page) {
    return page.evaluate(() => {
        const controls = document.querySelectorAll(
            '.data-table > .mb-2:first-child :is(button, input, [role="combobox"])'
        );
        return [...controls]
            .filter((control) => !control.closest('[data-slot="toggle-group"]'))
            .filter((control) => control.getBoundingClientRect().right > window.innerWidth + 1)
            .map(
                (control) =>
                    control.getAttribute('aria-label') || control.textContent.trim() || control.outerHTML.slice(0, 60)
            );
    });
}

/** The phone shell's tab bar (overlay/src/components/mobile/MobileTabBar.vue). */
const tab = (page: Page, key: string) => page.locator(`.vrcx-mobile-tab[data-tab="${key}"]`);

/** Upstream's menu, open as a sheet (overlay/src/components/mobile/navSheet.js). */
const OPEN_MENU_SHEET = '[data-slot="sidebar"][data-mobile="true"][data-state="open"]';

/** The layout settings a desktop keeps: the panel sizes, and the menu's width and collapsed state. */
const LAYOUT_SETTING = / (reka:|VRCX_nav)/;

const PANELS = '[data-slot="sidebar-inset"] > [data-slot="resizable-panel-group"] > [data-slot="resizable-panel"]';

/** Settings writes the page sends, by method and key: none may come from using the phone layout. */
function recordSettingWrites(page: Page) {
    const writes: string[] = [];
    page.on('request', (request) => {
        if (!request.url().endsWith('/api/rpc') || request.method() !== 'POST') {
            return;
        }
        const body = request.postDataJSON();
        if (body?.target === 'config' && typeof body.method === 'string' && body.method.startsWith('set')) {
            writes.push(`${body.method} ${body.args?.[0]}`);
        }
    });
    return writes;
}

test('signs in to the phone layout, and moves between its tabs without writing a setting', async ({
    page,
    browserName
}) => {
    const origin = serverOrigin(server, browserName);
    const watch = watchForProblems(page, origin);
    const unexpectedHosts: string[] = [];
    await answerOffLoopbackRequests(page, unexpectedHosts);

    await page.goto(origin);
    await signIn(page, server, watch);

    // Loaded: signed in to VRChat through the server, on the Feed, the friends panel out of sight.
    await expect(tab(page, 'feed')).toHaveAttribute('aria-current', 'page', { timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    const settingWrites = recordSettingWrites(page);
    const width = page.viewportSize().width;

    const pagePanel = page.locator(PANELS).first();
    const friendsPanel = page.locator(PANELS).last();
    expect((await pagePanel.boundingBox()).width).toBeGreaterThan(width - 2);
    await expect(friendsPanel).toBeHidden();
    expect(await horizontalOverflow(page)).toBe(0);
    // The Feed's toolbar wraps onto more lines rather than running off the screen.
    await expect(page.locator('.data-table').first()).toBeVisible();
    expect(await toolbarControlsOffScreen(page)).toEqual([]);

    // Friends: the friends panel, full width, with the friend list read.
    await tab(page, 'friends').click();
    await expect(tab(page, 'friends')).toHaveAttribute('aria-current', 'page');
    await expect(pagePanel).toBeHidden();
    await expect(page.getByText(FRIEND.displayName).first()).toBeVisible();
    expect((await friendsPanel.boundingBox()).width).toBeGreaterThan(width - 2);

    // The friend's dialog: a sheet as wide as the screen, with the profile above the tabs, every tab in reach.
    const address = page.url();
    await page.getByText(FRIEND.displayName).first().click();
    const dialog = page.locator('[data-slot="dialog-content"]');
    await expect(dialog).toBeVisible();
    // It opens with a zoom, so measure once that has finished.
    await expect.poll(async () => (await dialog.boundingBox()).width).toBeGreaterThan(width - 2);
    const dialogTabs = dialog.getByRole('tab');
    expect(await dialogTabs.count()).toBeGreaterThan(1);
    const lastTab = dialogTabs.last();
    await lastTab.scrollIntoViewIfNeeded();
    await lastTab.click();
    await expect(lastTab).toHaveAttribute('aria-selected', 'true');
    const tabBox = await lastTab.boundingBox();
    expect(tabBox.x + tabBox.width).toBeLessThanOrEqual(width + 1);
    expect(await horizontalOverflow(page)).toBe(0);

    // The back gesture closes it, and leaves the page and the Friends view where they were.
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    expect(page.url()).toBe(address);
    await expect(tab(page, 'friends')).toHaveAttribute('aria-current', 'page');

    // Back to a page, by a tab that changes the route.
    await tab(page, 'notification').click();
    await expect(page).toHaveURL(/#\/notification$/);
    await expect(friendsPanel).toBeHidden();
    await expect(pagePanel).toBeVisible();

    expect(settingWrites).toEqual([]);

    // More: upstream's menu as a sheet; choosing a page goes there and closes it.
    await tab(page, 'more').click();
    const sheet = page.locator(OPEN_MENU_SHEET);
    await expect(sheet).toBeVisible();
    await sheet.getByText('Game Log', { exact: true }).click();
    await expect(page).toHaveURL(/#\/game-log$/);
    await expect(sheet).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.data-table').first()).toBeVisible();
    expect(await toolbarControlsOffScreen(page)).toEqual([]);

    // The Friend List, whose search box ran off the screen.
    await page.goto(`${origin}/#/social/friend-list`);
    await expect(page.locator('.data-table').first()).toBeVisible();
    expect(await toolbarControlsOffScreen(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toBe(0);

    // The Game Log saves its own filters when it opens, as it does on a desktop; the layout is never saved.
    expect(settingWrites.filter((write) => LAYOUT_SETTING.test(write))).toEqual([]);
    await expect.soft(page.getByText('Something went wrong')).toHaveCount(0);
    expect(watch.problems.filter((problem) => !SAFARI_VIEWPORT_NOTICE.test(problem))).toEqual([]);
    expect(unexpectedHosts).toEqual([]);
});

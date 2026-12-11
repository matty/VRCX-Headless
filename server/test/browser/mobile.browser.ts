/**
 * The web client on a phone (the `android` and `iphone` projects): the
 * sign-in form fits a small screen, and the app signs in and loads with no
 * page error, console error or failed request at phone size.
 *
 * The phone layout itself is not asserted yet; docs/plans/mobile-support.md
 * adds an assertion here with each part it builds.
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
    fake = await startFakeVRChat({ friends: [FRIEND] });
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

test('signs in and loads the app with no error', async ({ page, browserName }) => {
    const origin = serverOrigin(server, browserName);
    const watch = watchForProblems(page, origin);
    const unexpectedHosts: string[] = [];
    await answerOffLoopbackRequests(page, unexpectedHosts);

    await page.goto(origin);
    await signIn(page, server, watch);

    // Loaded: signed in to VRChat through the server, with the friend list read. Attached rather than visible:
    // where the friend list sits on a phone is the shell's to decide.
    await expect(page.getByText(FRIEND.displayName).first()).toBeAttached({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');

    await expect.soft(page.getByText('Something went wrong')).toHaveCount(0);
    expect(watch.problems.filter((problem) => !SAFARI_VIEWPORT_NOTICE.test(problem))).toEqual([]);
    expect(unexpectedHosts).toEqual([]);
});

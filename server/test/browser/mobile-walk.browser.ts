/**
 * The phone audit behind docs/plans/mobile-support.md: signs in on a phone,
 * then screenshots every route and the user dialog at 360, 390 and 768 px,
 * and measures each screen. Not a check: it fails on nothing but a page that
 * cannot be opened, and is skipped unless asked for.
 *
 *     VRCX_MOBILE_WALK=1 pnpm run test:browser --project=android --project=iphone mobile-walk
 *
 * Writes `test-results/mobile-walk/<project>/<width>/<screen>.png` and a
 * `summary.md` per project beside them. Playwright clears `test-results/` at
 * the start of every run, so copy out what you keep.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import {
    fakeFriend,
    prepareTemplateDatabase,
    repoRoot,
    startFakeVRChat,
    startServer,
    type FakeVRChat,
    type ServerUnderTest,
    type Template
} from '../harness/index.ts';
import { answerOffLoopbackRequests, seedSettings, serverOrigin, signIn, watchForProblems } from './session.ts';

test.skip(!process.env.VRCX_MOBILE_WALK, 'The phone audit runs only when VRCX_MOBILE_WALK is set.');

const FRIENDS = Array.from({ length: 8 }, (_, i) => fakeFriend(i + 1));

const WIDTHS = [360, 390, 768];

/** The phone shell's tab bar buttons (overlay/src/components/mobile/MobileTabBar.vue). */
const FRIENDS_TAB = '.vrcx-mobile-tab[data-tab="friends"]';
const MORE_TAB = '.vrcx-mobile-tab[data-tab="more"]';

/** Every route a browser user reaches from the menu, by its path under `#/`. `dashboard/:id` needs a dashboard. */
const ROUTES = [
    'feed',
    'friends-locations',
    'game-log',
    'player-list',
    'explore-instances',
    'search',
    'favorites/friends',
    'favorites/worlds',
    'favorites/avatars',
    'social/friend-log',
    'social/moderation',
    'social/friend-list',
    'my-avatars',
    'notification',
    'charts/instance',
    'charts/mutual',
    'charts/hot-worlds',
    'tools',
    'tools/gallery',
    'tools/screenshot-metadata',
    'tools/current-instance',
    'tools/vrchat-store',
    'settings'
];

/** Smaller than this either way is hard to hit with a finger (WCAG 2.5.8 asks for 24 px; platforms ask for 44). */
const SMALL_TARGET_PX = 32;

type Measure = {
    screen: string;
    width: number;
    /** How far the page scrolls sideways. */
    overflow: number;
    /** Controls whose box ends past the right edge of the screen. */
    cutOff: number;
    /** Visible controls smaller than SMALL_TARGET_PX either way. */
    smallTargets: number;
    problems: string[];
};

function measure(page: Page, smallTarget: number) {
    return page.evaluate((small) => {
        const controls = document.querySelectorAll(
            'button, a[href], input, select, textarea, [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"]'
        );
        let cutOff = 0;
        let smallTargets = 0;
        for (const control of controls) {
            const box = control.getBoundingClientRect();
            if (box.width === 0 || box.height === 0 || getComputedStyle(control).visibility === 'hidden') {
                continue;
            }
            if (box.right > window.innerWidth + 1) {
                cutOff++;
            }
            if (box.width < small || box.height < small) {
                smallTargets++;
            }
        }
        return { overflow: document.documentElement.scrollWidth - window.innerWidth, cutOff, smallTargets };
    }, smallTarget);
}

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;

test.beforeAll(async () => {
    test.setTimeout(240_000);
    fake = await startFakeVRChat({ friends: FRIENDS });
    template = await prepareTemplateDatabase(fake);
    seedSettings(template.scratch.databasePath, { VRCX_onboarding_welcome_seen: 'true' });
    server = await startServer({ template });
});

test.afterAll(async () => {
    await server?.stop();
    server?.scratch.remove();
    template?.scratch.remove();
    await fake?.close();
});

test('walks every screen at phone and tablet widths', async ({ page, browserName }, testInfo) => {
    test.setTimeout(30 * 60_000);
    // A step that cannot happen on a phone (a control under another) is a finding, not a reason to wait forever.
    page.setDefaultTimeout(15_000);
    const outDir = path.join(repoRoot, 'test-results', 'mobile-walk', testInfo.project.name);
    const origin = serverOrigin(server, browserName);
    const watch = watchForProblems(page, origin);
    await answerOffLoopbackRequests(page, []);
    // Toasts hidden: most here are the fake VRChat's 404s for routes it does not script, which a real server
    // answers, and they cover the bottom of a phone screen. The problems column still lists them.
    await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
            const style = document.createElement('style');
            style.textContent = '[data-sonner-toaster] { display: none !important; }';
            document.head.append(style);
        });
    });
    const height = page.viewportSize().height;
    const results: Measure[] = [];

    const capture = async (screen: string, width: number) => {
        const dir = path.join(outDir, String(width));
        mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: path.join(dir, `${screen.replaceAll('/', '-')}.png`) });
        // First lines only, once each: the rest is a stack trace.
        const problems = [...new Set(watch.problems.splice(0).map((problem) => problem.split('\n')[0]))];
        results.push({ screen, width, ...(await measure(page, SMALL_TARGET_PX)), problems });
    };

    await page.goto(origin);
    for (const width of WIDTHS) {
        await page.setViewportSize({ width, height });
        await capture('sign-in', width);
    }
    await signIn(page, server, watch);
    await page.locator(FRIENDS_TAB).click({ timeout: 30_000 });
    await expect(page.getByText(FRIENDS[0].displayName).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');

    for (const width of WIDTHS) {
        await page.setViewportSize({ width, height });
        for (const route of ROUTES) {
            // A prompt a page opens (Charts' "Mutual Friend Network") would cover the pages after it.
            await page.keyboard.press('Escape');
            await page.goto(`${origin}/#/${route}`);
            // A page that keeps polling never goes idle; screenshot it anyway.
            await page.waitForLoadState('networkidle').catch(() => {});
            // Let transitions and lazy tables settle.
            await page.waitForTimeout(500);
            await capture(route, width);
        }

        // The phone shell's own screens: the menu sheet (More) and the friends panel (Friends). Reloaded first: a
        // page above leaves its prompt open (Charts' "Mutual Friend Network"), which would cover them.
        await page.goto(`${origin}/#/feed`);
        await page.reload();
        await page.waitForLoadState('networkidle').catch(() => {});
        await page.locator(MORE_TAB).click();
        await page.waitForTimeout(500);
        await capture('menu', width);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        await page.locator(FRIENDS_TAB).click();
        await page.waitForTimeout(500);
        await capture('friends', width);

        // The user dialog, opened from the friend list as a desktop user opens it.
        const friend = page.getByText(FRIENDS[0].displayName).first();
        const opened = await friend
            .click()
            .then(() => page.getByRole('dialog').first().waitFor())
            .then(
                () => null,
                (error: Error) => error.message.split('\n')[0]
            );
        if (opened === null) {
            await page.waitForTimeout(500);
            await capture('user-dialog', width);
            await page.keyboard.press('Escape');
        } else {
            await capture('user-dialog-not-opened', width);
            results.push({
                screen: 'user-dialog',
                width,
                overflow: 0,
                cutOff: 0,
                smallTargets: 0,
                problems: [`could not open it from the friend list: ${opened}`]
            });
        }
    }

    const rows = results.map(
        (r) =>
            `| ${r.screen} | ${r.width} | ${r.overflow} | ${r.cutOff} | ${r.smallTargets} | ${r.problems.join('; ').replaceAll('|', '\\|')} |`
    );
    writeFileSync(
        path.join(outDir, 'summary.md'),
        [
            `# Phone audit: ${testInfo.project.name}`,
            '',
            `Overflow: how far the page scrolls sideways (px). Cut off: controls past the right edge. Small: controls under ${SMALL_TARGET_PX} px either way.`,
            '',
            '| Screen | Width | Overflow | Cut off | Small | Problems |',
            '| --- | --- | --- | --- | --- | --- |',
            ...rows,
            ''
        ].join('\n')
    );
    writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(results, null, 2));
});

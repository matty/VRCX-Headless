/**
 * The year recap in the browser client, against the real `serve`: it opens by
 * itself in January, tells the year the database holds, is not shown again,
 * and plays from Settings. The page's clock is in 2027; the server's is not,
 * and does not matter, as the client names the year's midnights.
 */
import { DatabaseSync } from 'node:sqlite';

import { expect, test, type Page } from '@playwright/test';

import {
    fakeFriend,
    nextLoginCode,
    prepareTemplateDatabase,
    startFakeVRChat,
    startServer,
    userPrefixOf,
    type FakeVRChat,
    type ServerUnderTest,
    type Template
} from '../harness/index.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FRIENDS = Array.from({ length: 12 }, (_, n) => fakeFriend(n + 1));
const WORLDS = ['Lantern Lake', 'Rainy Train Home', 'Basement Cinema', 'Rooftop 88', 'Kelp Forest Café', 'Attic'];
const JANUARY = new Date('2027-01-02T12:00:00');

function seed(databasePath: string, userId: string) {
    const db = new DatabaseSync(databasePath);
    const prefix = userPrefixOf(userId);
    const start = new Date(2026, 0, 1, 18).getTime();
    const iso = (time: number) => new Date(time).toJSON();
    const visit = db.prepare(
        'INSERT INTO gamelog_location (created_at, location, world_id, world_name, time) VALUES (?, ?, ?, ?, ?)'
    );
    const left = db.prepare(
        "INSERT INTO gamelog_join_leave (created_at, type, display_name, location, user_id, time) VALUES (?, 'OnPlayerLeft', ?, ?, ?, ?)"
    );
    try {
        db.exec('BEGIN');
        for (let day = 0; day < 365; day++) {
            const n = [0, 0, 1, 0, 2, 1, 3, 0, 4, 5][day % 10];
            const world = `wrld_00000000-0000-4000-8000-00000000000${n}`;
            // The evening before runs an hour past midnight, so day 213 has 15.
            const hours = day === 213 ? 14 : 1 + ((day * 7) % 5) + (day > 210 && day < 240 ? 2 : 0);
            const at = start + day * DAY - (day === 213 ? 8 * HOUR : 0);
            visit.run(iso(at), `${world}:${day}`, world, WORLDS[n], hours * HOUR);
            for (let i = 0; i < 5; i++) {
                if (day % (i + 2) === 0) {
                    const { id, displayName } = FRIENDS[i];
                    left.run(iso(at + HOUR), displayName, `${world}:${day}`, id, HOUR);
                }
            }
            for (let i = 0; i < 6; i++) {
                const id = `usr_00000000-0000-4000-a000-${String(day * 6 + i).padStart(12, '0')}`;
                left.run(iso(at + HOUR), `Stranger ${day}-${i}`, `${world}:${day}`, id, HOUR / 6);
            }
        }
        for (const [n, { id, displayName }] of FRIENDS.entries()) {
            db.prepare(
                `INSERT INTO ${prefix}_friend_log_history (created_at, type, user_id, display_name) VALUES (?, 'Friend', ?, ?)`
            ).run(iso(start + n * 20 * DAY), id, displayName);
            db.prepare(`INSERT OR REPLACE INTO ${prefix}_friend_log_current VALUES (?, ?, 'User', 1)`).run(
                id,
                displayName
            );
        }
        db.prepare(
            "INSERT OR REPLACE INTO configs (key, value) VALUES ('config:vrcx_onboarding_welcome_seen', 'true')"
        ).run();
        db.exec('COMMIT');
    } finally {
        db.close();
    }
}

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;

test.skip(({ browserName }) => browserName !== 'chromium', 'The same page as in Chromium, drawn far slower');

test.beforeAll(async () => {
    test.setTimeout(240_000);
    fake = await startFakeVRChat({ friends: FRIENDS });
    template = await prepareTemplateDatabase(fake);
    seed(template.scratch.databasePath, fake.account.id);
    server = await startServer({ template });
});

test.afterAll(async () => {
    await server?.stop();
    server?.scratch.remove();
    template?.scratch.remove();
    await fake?.close();
});

async function connect(page: Page) {
    await page.goto(server.origin);
    await page.locator('input[autocomplete="one-time-code"]').fill(nextLoginCode(server));
    await page.getByRole('button', { name: 'Connect' }).click();
}

const shownChapter = (page: Page) => page.locator('.year-recap section.is-on');

test('opens at midnight for someone who never looks away', async ({ page }) => {
    // Nobody has been shown it yet: this runs before the test that uses it up, and must not use it up itself.
    await page.route('**/api/rpc', async (route) => {
        await (route.request().postData()?.includes('yearRecapSeen')
            ? route.fulfill({ json: { ok: true, result: null } })
            : route.continue());
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.setSystemTime(new Date('2026-12-31T23:59:00'));
    await connect(page);
    await expect(page.getByText(FRIENDS[0].displayName).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(5000);
    const recap = page.getByRole('dialog', { name: 'Your 2026 in VRChat' });
    await expect(recap).toBeHidden();
    await page.clock.setSystemTime(new Date('2027-01-01T00:00:01'));
    // A long history: the read is held back, and says that it is going on.
    let letGo = () => {};
    const held = new Promise<void>((done) => (letGo = done));
    await page.route('**/api/rpc', async (route) => {
        if (route.request().postData()?.includes('"recap"')) {
            await held;
        }
        await route.fallback();
    });
    // No focus, click or reload: only the check made every minute.
    await expect(page.getByText('Preparing your 2026 recap…').first()).toBeVisible({ timeout: 90_000 });
    await expect(recap).toBeHidden();
    await page.screenshot({ path: test.info().outputPath('preparing.png') });
    letGo();
    await expect(recap).toBeVisible({ timeout: 30_000 });
});

test('opens by itself in January, once, and plays again from Settings', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => /YearRecap|Year recap/.test(err.stack) && errors.push(err.message));
    // A shader that does not compile leaves the recap readable, without its pictures.
    page.on('console', (message) => message.text().includes('Year recap:') && errors.push(message.text()));
    await page.clock.setSystemTime(JANUARY);
    // No motion: what is said is checked, not how it moves, and a runner without a graphics card is slow to draw.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await connect(page);

    const recap = page.getByRole('dialog', { name: 'Your 2026 in VRChat' });
    await expect(recap).toBeVisible({ timeout: 60_000 });
    await expect(shownChapter(page)).toContainText('2026 is through here');
    await expect(recap).toBeFocused();
    await recap.getByRole('button', { name: 'Step into your year' }).click();

    const chapters: [string, (string | RegExp)[]][] = [
        ['hours', [/You spent\s*1,\d{3}\s*hours in VRChat/]],
        ['days', ['August was your biggest month', 'Longest day', '15 hours', 'August 2']],
        ['worlds', ['Out of 6 worlds', 'Lantern Lake', 'Rooftop 88']],
        ['people', ['2,195', 'one light here for each']],
        ['closest', [`${FRIENDS[0].displayName} stayed closest`, FRIENDS[4].displayName]],
        ['friends', ['12', 'new friends', FRIENDS[11].displayName]],
        ['end', ['2026', '2,195', 'Into 2027']]
    ];
    for (const [id, words] of chapters) {
        await expect(shownChapter(page)).toHaveAttribute('data-chapter', id);
        for (const text of words) {
            await expect(shownChapter(page)).toContainText(text);
        }
        await page.keyboard.press('ArrowRight');
    }
    await recap.getByRole('button', { name: 'Into 2027' }).click();
    await expect(recap).toBeHidden();
    // The app underneath is usable again.
    await expect(page.locator('body > [inert]')).toHaveCount(0);

    await page.reload();
    await expect(page.getByText(FRIENDS[0].displayName).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(5000);
    await expect(recap).toBeHidden();

    await page.evaluate(() => {
        window.location.hash = '#/settings';
    });
    await page.getByRole('tab', { name: 'Interface' }).click();
    let letGo = () => {};
    const held = new Promise<void>((done) => (letGo = done));
    await page.route('**/api/rpc', async (route) => {
        if (route.request().postData()?.includes('"recap"')) {
            await held;
        }
        await route.continue();
    });
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByText('Getting ready…')).toBeVisible();
    await expect(shownChapter(page)).toHaveCount(0);
    letGo();
    await expect(shownChapter(page)).toContainText('2026 is through here', { timeout: 30_000 });
    await expect(page.getByText('Getting ready…')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(recap).toBeHidden();
    expect(errors).toEqual([]);
});

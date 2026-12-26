/**
 * The Recap page in the three clients, on the same database: the browser
 * client and the desktop's headless mode ask the real `serve`, the desktop's
 * local mode reads the file itself (`desktop-app.ts`). All three must show
 * the same numbers.
 *
 * The page runs in Tokyo and the server elsewhere: a week starts at the
 * person's midnight, so a visit across that midnight tells whose clock was
 * used.
 */
import { DatabaseSync } from 'node:sqlite';

import { expect, test, type Page } from '@playwright/test';

import {
    checkoutVersion,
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
import { openDesktopApp, type DesktopApp } from './desktop-app.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const TOKYO = 9 * HOUR;

/** Midnight in Tokyo at the start of last week, a Monday. */
const LAST_WEEK = (() => {
    const today = Math.floor((Date.now() + TOKYO) / DAY);
    // 1 January 1970 was a Thursday.
    const monday = today - ((today + 3) % 7);
    return (monday - 7) * DAY - TOKYO;
})();

const FRIENDS = [1, 2, 3].map((n) => fakeFriend(n));
const [CLOSE, NEW, ABSENT] = FRIENDS;
const WORLDS = [
    ['wrld_00000000-0000-4000-8000-000000000001', 'Fixture Harbour'],
    ['wrld_00000000-0000-4000-8000-000000000002', 'Fixture Garden']
];

function seed(databasePath: string, userId: string) {
    const db = new DatabaseSync(databasePath);
    const prefix = userPrefixOf(userId);
    const iso = (time: number) => new Date(time).toJSON();
    const visit = db.prepare(
        'INSERT INTO gamelog_location (created_at, location, world_id, world_name, time) VALUES (?, ?, ?, ?, ?)'
    );
    const left = db.prepare(
        "INSERT INTO gamelog_join_leave (created_at, type, display_name, location, user_id, time) VALUES (?, 'OnPlayerLeft', ?, ?, ?, ?)"
    );
    try {
        // An hour before Tokyo's midnight and an hour after it.
        const [[harbour, harbourName], [garden, gardenName]] = WORLDS;
        visit.run(iso(LAST_WEEK - HOUR), `${harbour}:1`, harbour, harbourName, 2 * HOUR);
        visit.run(iso(LAST_WEEK + 2 * DAY), `${garden}:2`, garden, gardenName, 3 * HOUR);
        left.run(iso(LAST_WEEK + 2 * DAY + 2 * HOUR), CLOSE.displayName, `${garden}:2`, CLOSE.id, 2 * HOUR);
        left.run(iso(LAST_WEEK - 20 * DAY), ABSENT.displayName, `${garden}:3`, ABSENT.id, 5 * HOUR);
        db.prepare(
            `INSERT INTO ${prefix}_friend_log_history (created_at, type, user_id, display_name) VALUES (?, 'Friend', ?, ?)`
        ).run(iso(LAST_WEEK + DAY), NEW.id, NEW.displayName);
        for (const { id, displayName } of FRIENDS) {
            db.prepare(`INSERT OR REPLACE INTO ${prefix}_friend_log_current VALUES (?, ?, 'User', 1)`).run(
                id,
                displayName
            );
        }
        db.prepare(
            "INSERT OR REPLACE INTO configs (key, value) VALUES ('config:vrcx_onboarding_welcome_seen', 'true')"
        ).run();
    } finally {
        db.close();
    }
}

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;
let app: DesktopApp | undefined;

test.use({ timezoneId: 'Asia/Tokyo' });
test.skip(({ browserName }) => browserName !== 'chromium', 'The desktop app is Electron, which is Chromium');

test.beforeAll(async () => {
    test.setTimeout(240_000);
    fake = await startFakeVRChat({ friends: FRIENDS });
    template = await prepareTemplateDatabase(fake);
    seed(template.scratch.databasePath, fake.account.id);
    server = await startServer({ template, env: { TZ: 'America/New_York' } });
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

/** A session with the fake, as the native cookie jar holds it. */
async function vrchatCookie() {
    const { username, password } = fake.account;
    const response = await fetch(`${fake.apiBase}/auth/user`, {
        headers: { Authorization: `Basic ${btoa(`${username}:${password}`)}` }
    });
    return response.headers.get('set-cookie').split(';')[0];
}

async function checkRecap(page: Page) {
    await expect(page.getByText(CLOSE.displayName).first()).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => {
        window.location.hash = '#/tools';
    });
    await page.getByText('Your week, month or year in VRChat').click();
    const recap = page.locator('.recap-page');
    await recap.getByRole('button', { name: 'Previous period' }).click();
    const total = (label: string) => recap.locator('dl > div', { hasText: label }).locator('dd');
    // One of the two hours across midnight, and the three on Wednesday.
    await expect(total('Time in VRChat')).toHaveText('4h');
    await expect(total('Worlds visited')).toHaveText('2');
    await expect(total('People met')).toHaveText('1');
    await expect(total('New friends')).toHaveText('1');
    const panel = (name: string) => recap.getByRole('region', { name });
    await expect(panel('Top worlds').getByRole('listitem')).toHaveText([/Fixture Garden.*3h/, /Fixture Harbour.*1h/]);
    await expect(panel('People you spent').getByRole('listitem')).toHaveText([new RegExp(`${CLOSE.displayName}.*2h`)]);
    await expect(panel('New friends').getByRole('listitem')).toHaveText([new RegExp(NEW.displayName)]);
    await expect(panel('Friends you haven').getByRole('listitem')).toHaveText([
        new RegExp(`${ABSENT.displayName}.*5h`)
    ]);

    await panel('Friends you haven').getByRole('button').click();
    await expect(page.getByRole('dialog')).toContainText(ABSENT.displayName);
}

test('the browser client shows what the server works out', async ({ page }) => {
    await page.goto(server.origin);
    await page.locator('input[autocomplete="one-time-code"]').fill(nextLoginCode(server));
    await page.getByRole('button', { name: 'Connect' }).click();
    await checkRecap(page);
});

test('the desktop in headless mode does too', async ({ page }) => {
    app = await openDesktopApp(page, { server, version: checkoutVersion() });
    await checkRecap(page);
    expect(app.nativeCalls.filter(({ name }) => name.startsWith('SQLite.'))).toEqual([]);
});

test('the desktop in local mode reads its own database', async ({ page }) => {
    app = await openDesktopApp(page, {
        local: { databasePath: template.scratch.databasePath, cookie: await vrchatCookie() },
        version: checkoutVersion()
    });
    await checkRecap(page);
    expect(app.nativeCalls.some(({ name }) => name.startsWith('SQLite.'))).toBe(true);
});

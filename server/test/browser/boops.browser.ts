/**
 * Boops in the browser client's New UI, against the real `serve`: VRChat's own
 * notification frame plays over the page while the page has the focus, and
 * otherwise waits in the Notification Center, where it can be played. The
 * emoji is an uploaded one: a sheet of frames, as its file's record says.
 */
import { DatabaseSync } from 'node:sqlite';

import { expect, test, type Page } from '@playwright/test';

import {
    fakeFriend,
    nextLoginCode,
    prepareTemplateDatabase,
    startFakeVRChat,
    startServer,
    type FakeVRChat,
    type ServerUnderTest,
    type Template
} from '../harness/index.ts';

const FRIEND = fakeFriend(1);
const FILE_ID = 'file_00000000-0000-4000-8000-000000000001';
/** Four squares in a grid: a sheet of four frames. */
const SHEET = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">
<path fill="#ff4f7b" d="M10 10h80v80h-80z"/><path fill="#ffb13d" d="M110 10h80v80h-80z"/>
<path fill="#5ec46a" d="M10 110h80v80h-80z"/><path fill="#4f9dff" d="M110 110h80v80h-80z"/></svg>`;

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;
let sent = 0;

test.skip(({ browserName }) => browserName !== 'chromium', 'The same page as in Chromium');

test.beforeAll(async () => {
    test.setTimeout(240_000);
    fake = await startFakeVRChat({
        friends: [FRIEND],
        routes: {
            [`GET /file/${FILE_ID}`]: {
                body: { id: FILE_ID, frames: 4, framesOverTime: 8, loopStyle: 'linear', versions: [] }
            }
        }
    });
    const currentUser = fake.route('GET /auth/user');
    fake.setRoute('GET /auth/user', async (req) => {
        const reply = typeof currentUser === 'function' ? await currentUser(req) : currentUser;
        const body = reply.body as Record<string, unknown>;
        return 'id' in body ? { ...reply, body: { ...body, isBoopingEnabled: true } } : reply;
    });
    template = await prepareTemplateDatabase(fake);
    const db = new DatabaseSync(template.scratch.databasePath);
    db.prepare(
        "INSERT OR REPLACE INTO configs (key, value) VALUES ('config:vrcx_onboarding_welcome_seen', 'true')"
    ).run();
    db.close();
    server = await startServer({ template });
});

test.afterAll(async () => {
    await server?.stop();
    server?.scratch.remove();
    template?.scratch.remove();
    await fake?.close();
});

/** As VRChat sends one. */
function boop() {
    sent += 1;
    const now = new Date();
    fake.pushFrame({
        type: 'notification-v2',
        content: {
            id: `not_00000000-0000-4000-8000-${String(sent).padStart(12, '0')}`,
            version: 2,
            type: 'boop',
            category: 'social',
            title: `${FRIEND.displayName} booped you!`,
            message: '',
            imageUrl: '',
            senderUserId: FRIEND.id,
            senderUsername: FRIEND.displayName,
            receiverUserId: fake.account.id,
            link: `user:${FRIEND.id}`,
            responses: [],
            details: { emojiId: FILE_ID, emojiVersion: '1' },
            seen: false,
            createdAt: now.toJSON(),
            updatedAt: now.toJSON(),
            expiresAt: new Date(now.getTime() + 86_400_000).toJSON()
        }
    });
}

const setFocus = (page: Page, isFocused: boolean) =>
    page.evaluate((value) => {
        document.hasFocus = () => value;
    }, isFocused);

test('plays while the page has the focus, and from the notifications otherwise', async ({ page }) => {
    await page.route(new RegExp(`/file/${FILE_ID}/`), (route) =>
        route.fulfill({ contentType: 'image/svg+xml', body: SHEET })
    );
    await page.addInitScript(() => localStorage.setItem('VRCXHeadless_newUi', 'true'));
    await page.goto(server.origin);
    await page.locator('input[autocomplete="one-time-code"]').fill(nextLoginCode(server));
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator(`[data-friend="${FRIEND.id}"]`)).toBeVisible({ timeout: 60_000 });

    const stage = page.locator('.boop-stage');
    const card = page.locator('[data-popup]').filter({ hasText: FRIEND.displayName });

    await setFocus(page, true);
    boop();
    await expect(stage.locator('[style*="animated-emoji-4"]')).toBeVisible();
    await expect(card).toContainText('booped you');
    await expect(stage).toBeHidden();
    boop();
    await expect(card).toContainText('×2');
    await expect(stage).toBeHidden();
    await card.getByRole('button', { name: 'Boop back' }).click();
    await expect(card).toBeHidden();
    const dialog = page.getByRole('dialog').filter({ hasText: 'Boop' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await setFocus(page, false);
    boop();
    await page.locator('button:has(.lucide-bell)').last().click();
    const plays = page.getByRole('button', { name: 'Play', exact: true });
    await expect(plays).toHaveCount(3);
    await expect(stage).toBeHidden();
    await expect(card).toBeHidden();

    await plays.first().click();
    await expect(stage.locator('[style*="animated-emoji-4"]')).toBeVisible();
    await expect(stage).toBeHidden();
    await expect(card).toBeHidden();
});

/**
 * The instance queue's banner in the built web client (`pnpm run prod-web`), against the real `serve` and the fake
 * VRChat: the position while waiting, the place that is ready with its countdown, joining it, and its end. VRChat's
 * messages reach the page as they do in use, through the server's pipeline and the sync channel.
 */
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
const WORLD_ID = 'wrld_00000000-0000-4000-8000-000000000001';
const GROUP_ID = 'grp_00000000-0000-4000-8000-000000000001';
const INSTANCE_ID = `12345~group(${GROUP_ID})~groupAccessType(public)~region(eu)`;
const LOCATION = `${WORLD_ID}:${INSTANCE_ID}`;
const SELF_INVITE = `/invite/myself/to/${WORLD_ID}:`;

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;

test.beforeAll(async () => {
    test.setTimeout(240_000);
    fake = await startFakeVRChat({ friends: [FRIEND] });
    fake.setRoute(`GET /worlds/${WORLD_ID}`, { body: { id: WORLD_ID, name: 'The Harness Club', tags: [] } });
    fake.setRoute(`GET /groups/${GROUP_ID}`, { body: { id: GROUP_ID, name: 'Harness Group' } });
    template = await prepareTemplateDatabase(fake);
    server = await startServer({ template });
});

test.afterAll(async () => {
    await server?.stop();
    server?.scratch.remove();
    template?.scratch.remove();
    await fake?.close();
});

async function signIn(page: Page) {
    await page.goto(server.origin);
    await page.locator('input[autocomplete="one-time-code"]').fill(nextLoginCode(server));
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.getByText(FRIEND.displayName).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    // The first start's welcome, which covers the page.
    await page.getByRole('button', { name: 'Get Started' }).click();
}

const push = (type: string, content: Record<string, unknown>) =>
    fake.pushFrame({ type, content: { instanceLocation: LOCATION, ...content } });

test('shows the queue, then the place that is ready until it is lost or left', async ({ page }) => {
    await signIn(page);
    const banner = page.getByTestId('instance-queue');
    await expect(banner).toHaveCount(0);

    push('instance-queue-joined', { position: 5, queueSize: 12 });
    await expect(banner).toContainText('Position 5 of 12 in the queue');
    await expect(banner).toContainText('The Harness Club');
    push('instance-queue-position', { position: 2, queueSize: 11 });
    await expect(banner).toContainText('Position 2 of 11 in the queue');
    await expect(page.getByText('You are in position')).toHaveCount(0);

    push('instance-queue-ready', { expiry: new Date(Date.now() + 8_000).toISOString() });
    await expect(banner).toHaveAttribute('data-state', 'ready');
    await expect(banner.getByRole('timer')).toHaveText(/^0:0[4-8]$/);
    await expect(page.getByText('Instance ready to join')).toHaveCount(0);

    // On a phone, what it says still fits beside the time and the button.
    await page.setViewportSize({ width: 390, height: 844 });
    const title = banner.getByText('Your place is ready');
    expect(await title.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);

    await banner.getByRole('button', { name: 'Join' }).click();
    await expect.poll(() => fake.requests.filter(({ path }) => path.includes(SELF_INVITE)).length).toBe(1);

    await expect(banner).toHaveCount(0, { timeout: 12_000 });

    // Left, or joined, before the time is up.
    push('instance-queue-ready', { expiry: new Date(Date.now() + 60_000).toISOString() });
    await expect(banner).toHaveAttribute('data-state', 'ready');
    push('instance-queue-left', {});
    await expect(banner).toHaveCount(0);
});

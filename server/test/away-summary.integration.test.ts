/**
 * "While you were away" on the real server: the person leaves, things happen on VRChat, they come back, both of their
 * clients show the same summary, and dismissing it on one clears it on the other. Then the same over a restart.
 */
import { DatabaseSync } from 'node:sqlite';

import { expect, it } from 'vitest';

import { CLOCK_CONTROL, fakeFriend, passTime, userPrefixOf, waitFor, type ServerUnderTest } from './harness/index.ts';
import { scenarioServer } from './scenarios/setup.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const [INVITER, LEAVER, RENAMED] = [1, 2, 3].map((n) => fakeFriend(n));
const STRANGER = fakeFriend(9);

// Not in VRChat, which would have shown the invites itself.
const world = scenarioServer({
    fake: { account: { state: 'active' }, friends: [INVITER, LEAVER, RENAMED] },
    preloads: [CLOCK_CONTROL]
});

/** Hours of a server left alone, in steps short enough not to look like a host that slept. */
async function leaveAlone(server: ServerUnderTest, ms: number) {
    let putBack = () => {};
    for (let left = ms; left > 0; left -= 2 * MINUTE) {
        putBack = await passTime(server, Math.min(left, 2 * MINUTE));
    }
    return putBack;
}

const notification = (type: string, sender: { id: string; displayName: string }, id: string, details = {}) => ({
    type: 'notification',
    content: {
        id,
        type,
        senderUserId: sender.id,
        senderUsername: sender.displayName,
        receiverUserId: '',
        message: '',
        details,
        seen: false,
        created_at: new Date().toISOString()
    }
});

const named = (card: any) =>
    Object.fromEntries((card?.items ?? []).map((item: any) => [item.kind, item.name])) as Record<string, string>;

it('shows on two clients what happened, and one dismissal clears both', { timeout: 300_000 }, async () => {
    const { server, fake } = await world.get();
    const web = await world.headless(server, 'web');
    const desktop = await world.headless(server, 'desktop');
    const person = await world.client(server);
    for (const client of [web, desktop]) {
        await client.waitForState('watchState.isFriendsLoaded', (loaded) => loaded === true, 60_000);
    }
    await person.rpc('awaySummary', 'used', [0]);

    let putBack = await leaveAlone(server, 30 * MINUTE);
    try {
        // VRChat is asked before a friend counts as lost.
        fake.setRoute(`GET /user/${LEAVER.id}/friendStatus`, {
            body: { isFriend: false, incomingRequest: false, outgoingRequest: false }
        });
        fake.pushFrame({ type: 'friend-delete', content: { userId: LEAVER.id } });
        fake.pushFrame({
            type: 'friend-update',
            content: { userId: RENAMED.id, user: { ...RENAMED, displayName: 'Fixture Renamed' } }
        });
        fake.pushFrame(
            notification('invite', INVITER, 'not_invite', { worldId: 'wrld_1:1', worldName: 'Fixture Harbour' })
        );
        fake.pushFrame(notification('invite', STRANGER, 'not_stranger', { worldId: 'wrld_1:1', worldName: 'x' }));
        fake.pushFrame(notification('friendRequest', STRANGER, 'frq_1'));
        const db = new DatabaseSync(server.scratch.databasePath, { readOnly: true });
        const prefix = userPrefixOf(fake.account.id);
        const count = (sql: string) => Object.values(db.prepare(sql).get())[0];
        await waitFor(
            () =>
                Number(count(`SELECT COUNT(*) FROM ${prefix}_friend_log_history WHERE type = 'Unfriend'`)) === 1 &&
                Number(count(`SELECT COUNT(*) FROM ${prefix}_friend_log_history WHERE type = 'DisplayName'`)) === 1 &&
                Number(count(`SELECT COUNT(*) FROM ${prefix}_notifications`)) === 2,
            30_000
        );
        db.close();
        putBack = await leaveAlone(server, 2 * HOUR);
        expect((await person.rpc('awaySummary', 'get', [])).card).toBeNull();

        // Back, on any device: both clients are told.
        await person.rpc('awaySummary', 'used', [0]);
        const cards = await Promise.all(
            [web, desktop].map((client) => client.waitForState('awaySummary.awayCard.value', Boolean, 30_000))
        );
        for (const card of cards) {
            expect(named(card)).toEqual({
                unfriend: LEAVER.displayName,
                name: 'Fixture Renamed',
                invite: INVITER.displayName,
                request: STRANGER.displayName
            });
            expect(card.outages).toEqual([]);
        }

        await web.callFunction('awaySummary.dismissAwayCard');
        expect(await web.getState('awaySummary.awayCard.value')).toBeNull();
        await desktop.waitForState('awaySummary.awayCard.value', (card) => card === null, 30_000);

        // Nor does the same come back after the next absence.
        putBack = await leaveAlone(server, 2 * HOUR);
        await person.rpc('awaySummary', 'used', [0]);
        expect((await person.rpc('awaySummary', 'get', [])).card).toBeNull();
    } finally {
        putBack();
    }
});

it('goes on over a restart, and tells the outage', { timeout: 300_000 }, async () => {
    const { fake } = await world.get();
    const first = await world.own();
    const before = await world.client(first);
    await before.rpc('awaySummary', 'used', [0]);
    await first.stop();

    // As if it had stopped five hours after that, three hours ago.
    const db = new DatabaseSync(first.scratch.databasePath);
    const key = 'config:vrcxheadless_awaystate';
    const stored = JSON.parse(String(db.prepare('SELECT value FROM configs WHERE key = ?').get(key).value));
    expect(stored).toMatchObject({ userId: fake.account.id, stopped: true });
    const stoppedAt = Date.now() - 3 * HOUR;
    const state = { ...stored, lastUse: stoppedAt - 5 * HOUR, aliveAt: stoppedAt, quiet: [], outages: [] };
    db.prepare('UPDATE configs SET value = ? WHERE key = ?').run(JSON.stringify(state), key);
    db.prepare(
        `INSERT INTO ${userPrefixOf(fake.account.id)}_friend_log_history (created_at, type, user_id, display_name)
            VALUES (?, 'Unfriend', 'usr_gone', 'Gone Meanwhile')`
    ).run(new Date(stoppedAt - HOUR).toJSON());
    db.close();

    const second = await world.restart(first);
    const client = await world.headless(second, 'web');
    await client.waitForState('watchState.isFriendsLoaded', (loaded) => loaded === true, 60_000);
    const person = await world.client(second);
    await person.rpc('awaySummary', 'used', [0]);
    const card = await client.waitForState('awaySummary.awayCard.value', Boolean, 30_000);
    expect(card.items).toMatchObject([{ kind: 'unfriend', name: 'Gone Meanwhile' }]);
    expect(card.since).toBe(state.lastUse);
    expect(card.outages).toMatchObject([{ from: stoppedAt }]);
});

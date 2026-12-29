/**
 * "While you were away", on the server: what counts as an absence, the mark that only moves forward, restarts,
 * several devices, outages, the first run, another account, dismissing and expiry; and what is read of the friend log
 * and the notifications.
 */
import { DatabaseSync } from 'node:sqlite';

import { beforeEach, describe, expect, it } from 'vitest';

import { MAX_ITEMS, type AwaySources } from '../src/features/away-query.ts';
import { SAVE_EVERY_MS } from '../src/features/away-rules.ts';
import { AWAY_REVISION_KEY, AWAY_STATE_KEY, createAwaySummary, TICK_MS } from '../src/features/away-summary.ts';
import { isPublishedServerKey } from '../src/config-sync.ts';
import { checkConfigWrite, isServerOnlyKey } from '../src/rpc-access.ts';
import { isIgnoredConfigWrite } from '../../shared/protocol/access.ts';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const START = Date.UTC(2026, 11, 27, 23, 10);
const ME = 'usr_me';

let db: DatabaseSync;
let clock: { now: number };
let stored: Map<string, string>;
let writes: string[];
let settings: { enabled: boolean; hours: number; hideUnfriends: boolean };
let friends: Map<string, string>;
let favorites: Set<string>;
let requests: { userId: string; name: string; at: number }[];

beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec(`
        CREATE TABLE me_friend_log_history (id INTEGER PRIMARY KEY, created_at TEXT, type TEXT, user_id TEXT,
            display_name TEXT, previous_display_name TEXT);
        CREATE TABLE me_notifications (id TEXT PRIMARY KEY, created_at TEXT, type TEXT, sender_user_id TEXT,
            sender_username TEXT, world_name TEXT);
    `);
    clock = { now: START };
    stored = new Map();
    writes = [];
    settings = { enabled: true, hours: 1, hideUnfriends: false };
    friends = new Map([
        ['usr_kael', 'Kaelthorne'],
        ['usr_mochi', 'Mochi Wisp'],
        ['usr_fern', 'Dj Fernwave'],
        ['usr_lumi', 'Lumipaw']
    ]);
    favorites = new Set(['usr_kael']);
    requests = [];
});

const iso = (at: number) => new Date(at).toJSON();
let ids = 0;

function friendLog(type: string, userId: string, name: string, at: number, previous: string | null = null) {
    db.prepare('INSERT INTO me_friend_log_history VALUES (NULL, ?, ?, ?, ?, ?)').run(
        iso(at),
        type,
        userId,
        name,
        previous
    );
}

function notification(type: string, userId: string, at: number, world: string | null = null) {
    db.prepare('INSERT INTO me_notifications VALUES (?, ?, ?, ?, ?, ?)').run(
        `not_${++ids}`,
        iso(at),
        type,
        userId,
        friends.get(userId) ?? 'Stranger',
        world
    );
}

const sources: AwaySources = {
    async execute(onRow, sql, args = {}) {
        const statement = db.prepare(sql);
        statement.setReturnArrays(true);
        for (const row of statement.all(args as any) as unknown as any[][]) {
            onRow(row);
        }
    },
    prefix: () => 'me',
    friendName: (userId) => friends.get(userId) ?? null,
    isFavorite: (userId) => favorites.has(userId),
    friendRequests: () => requests,
    hideUnfriends: () => settings.hideUnfriends
};

/** A server on the stored state, signed in and connected unless told otherwise. */
async function startServer({ account = ME, connected = true } = {}) {
    let onTick = () => {};
    const summary = createAwaySummary({
        config: {
            getString: async (key, fallback) => stored.get(key) ?? fallback,
            setString: async (key, value) => {
                writes.push(key);
                stored.set(key, value);
            }
        },
        sources,
        enabled: () => settings.enabled,
        hours: () => settings.hours,
        now: () => clock.now,
        setInterval: (fn) => {
            onTick = fn;
            return 1;
        },
        clearInterval: () => {
            onTick = () => {};
        }
    });
    await summary.load();
    summary.setAccount(account);
    summary.setConnected(connected);
    return {
        ...summary,
        ...summary.target,
        /** Lets `ms` pass, the server running all the while. */
        async pass(ms: number) {
            const end = clock.now + ms;
            while (clock.now < end) {
                clock.now = Math.min(end, clock.now + TICK_MS);
                onTick();
            }
            // What it stored meanwhile.
            await new Promise((resolve) => setImmediate(resolve));
        },
        /** One tick after the clock jumped, as on a host that slept. */
        tick: () => onTick(),
        card: async () => (await summary.target.get()).card
    };
}

const state = () => JSON.parse(stored.get(AWAY_STATE_KEY));

describe('an absence', () => {
    it('shows what happened once somebody is back after an hour', async () => {
        const server = await startServer();
        await server.used();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR);
        await server.pass(9 * HOUR);
        expect(await server.card()).toBeNull();

        await server.used();
        expect(await server.card()).toMatchObject({
            since: START,
            until: START + 9 * HOUR,
            outages: [],
            counts: { friend: 1 },
            items: [{ kind: 'friend', userId: 'usr_lumi', name: 'Lumipaw', at: START + HOUR, favorite: false }]
        });
    });

    it('is none under the chosen time, and its events do not come back later', async () => {
        settings.hours = 4;
        const server = await startServer();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR);
        await server.pass(4 * HOUR - MINUTE);
        await server.used();
        expect(await server.card()).toBeNull();
        await server.pass(5 * HOUR);
        await server.used();
        expect(await server.card()).toBeNull();
    });

    it('shows nothing when nothing listed happened', async () => {
        const server = await startServer();
        friendLog('TrustLevel', 'usr_lumi', 'Lumipaw', START + HOUR);
        notification('boop', 'usr_kael', START + HOUR);
        await server.pass(3 * HOUR);
        await server.used();
        expect(await server.card()).toBeNull();
    });

    it('ends for all devices when one of them is used', async () => {
        const server = await startServer();
        // The phone every half hour, the PC untouched: nobody was away.
        for (let i = 0; i < 6; i++) {
            await server.pass(30 * MINUTE);
            await server.used();
        }
        friendLog('Friend', 'usr_lumi', 'Lumipaw', clock.now - 10 * MINUTE);
        await server.used();
        expect(await server.card()).toBeNull();
    });

    it('keeps what a page that opened by itself shows until somebody touches it', async () => {
        const server = await startServer();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR);
        await server.pass(2 * HOUR);
        await server.seen();
        expect((await server.card()).items).toHaveLength(1);
        friendLog('Unfriend', 'usr_osk', 'Oskarvind', START + 5 * HOUR);
        await server.pass(6 * HOUR);
        await server.seen();
        await server.used();
        expect(await server.card()).toMatchObject({ since: START, counts: { friend: 1, unfriend: 1 } });
    });

    it('adds up while nothing is dismissed', async () => {
        const server = await startServer();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR);
        await server.pass(2 * HOUR);
        await server.used();
        await server.pass(30 * MINUTE);
        await server.used();
        // Seen live, between the two absences.
        friendLog('Friend', 'usr_seen', 'Seen Live', clock.now);
        await server.pass(2 * MINUTE);
        await server.used();
        friendLog('Unfriend', 'usr_osk', 'Oskarvind', clock.now + HOUR);
        await server.pass(2 * HOUR);
        await server.used();
        const card = await server.card();
        expect(card.items.map((item) => item.name)).toEqual(['Oskarvind', 'Lumipaw']);
        expect(card.since).toBe(START);
    });
});

describe('the mark', () => {
    it('believes how long ago only within a limit, and never a later time or nonsense', async () => {
        const server = await startServer();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR);
        await server.pass(2 * HOUR);
        // "A day ago" counts as ten minutes ago, which is a return.
        await server.used(24 * HOUR);
        expect((await server.card()).until).toBe(START + 2 * HOUR - 10 * MINUTE);
        for (const ago of [-1, Number.NaN, Infinity, '5', null, {}]) {
            await expect(server.used(ago)).rejects.toThrow(TypeError);
        }
        await server.stop();
        expect(state().lastUse).toBe(START + 2 * HOUR - 10 * MINUTE);
    });

    it('never moves back for a late report', async () => {
        const server = await startServer();
        await server.pass(5 * MINUTE);
        await server.used();
        await server.used(4 * MINUTE);
        await server.stop();
        expect(state().lastUse).toBe(START + 5 * MINUTE);
    });

    it('is not written for every report', async () => {
        const server = await startServer();
        await server.pass(MINUTE);
        writes.length = 0;
        for (let i = 0; i < 60; i++) {
            await server.used();
            await server.pass(MINUTE);
        }
        expect(writes.length).toBeLessThanOrEqual(HOUR / SAVE_EVERY_MS + 1);
    });

    it('starts from now on the first run, whatever the history holds', async () => {
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START - 100 * HOUR);
        const server = await startServer();
        await server.used();
        await server.seen();
        expect(await server.card()).toBeNull();
        await server.pass(2 * HOUR);
        await server.used();
        expect(await server.card()).toBeNull();
    });

    it('starts from now when what is stored cannot be read', async () => {
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START - HOUR);
        for (const raw of ['', 'null', '[]', '{"userId":"usr_me"}', '{"userId":"usr_me","lastUse":"0","aliveAt":1}']) {
            stored.set(AWAY_STATE_KEY, raw);
            const server = await startServer();
            await server.used();
            expect(await server.card()).toBeNull();
        }
    });

    it('does not wait in the future after the clock was set back', async () => {
        const first = await startServer();
        await first.pass(HOUR);
        await first.used();
        await first.stop();
        clock.now = START;
        const server = await startServer();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR);
        await server.pass(2 * HOUR);
        await server.used();
        expect((await server.card()).items).toHaveLength(1);
    });
});

describe('a restart', () => {
    it('in the middle of an absence loses nothing', async () => {
        const first = await startServer();
        await first.used();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR);
        await first.pass(2 * HOUR);
        await first.stop();
        clock.now += 30 * 1000;
        const second = await startServer();
        friendLog('Unfriend', 'usr_osk', 'Oskarvind', clock.now + HOUR);
        await second.pass(6 * HOUR);
        await second.used();
        // A restart of half a minute is not worth a line.
        expect(await second.card()).toMatchObject({ since: START, counts: { friend: 1, unfriend: 1 }, outages: [] });
    });

    it('after a crash still knows when the absence began', async () => {
        const first = await startServer();
        await first.pass(20 * MINUTE);
        await first.used();
        await first.pass(HOUR);
        clock.now += MINUTE;
        const second = await startServer();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', clock.now);
        await second.pass(HOUR);
        await second.used();
        expect(await second.card()).toMatchObject({ since: START + 20 * MINUTE, outages: [] });
    });

    it('keeps a summary nobody dismissed', async () => {
        const first = await startServer();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR);
        await first.pass(2 * HOUR);
        await first.used();
        await first.stop();
        clock.now += MINUTE;
        const second = await startServer();
        expect((await second.card()).items).toHaveLength(1);
    });
});

describe('an outage', () => {
    it('of the server is told, with what was found after it', async () => {
        const first = await startServer();
        await first.pass(3 * HOUR);
        const offline = clock.now;
        await first.stop();
        clock.now += 3 * HOUR;
        const second = await startServer({ account: null, connected: false });
        clock.now += 10 * 1000;
        const back = clock.now;
        second.setAccount(ME);
        second.setConnected(true);
        friendLog('Friend', 'usr_lumi', 'Lumipaw', back + 1000);
        await second.pass(3 * HOUR);
        await second.used();
        expect(await second.card()).toMatchObject({
            outages: [{ from: offline, to: back, kind: 'server' }],
            items: [{ name: 'Lumipaw', at: back + 1000 }]
        });
    });

    it('of VRChat alone, or of both, says so', async () => {
        const first = await startServer();
        await first.pass(HOUR);
        first.setConnected(false);
        await first.pass(HOUR);
        first.setConnected(true);
        await first.pass(HOUR);
        first.setConnected(false);
        await first.pass(MINUTE);
        await first.stop();
        clock.now += HOUR;
        const second = await startServer({ connected: false });
        await second.pass(HOUR);
        second.setConnected(true);
        friendLog('Friend', 'usr_lumi', 'Lumipaw', clock.now);
        await second.pass(MINUTE);
        await second.used();
        expect((await second.card()).outages).toEqual([
            { from: START + HOUR, to: START + 2 * HOUR, kind: 'vrchat' },
            { from: START + 3 * HOUR, to: START + 5 * HOUR + MINUTE, kind: 'both' }
        ]);
    });

    it('still running has no end', async () => {
        const server = await startServer();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR);
        await server.pass(2 * HOUR);
        server.setConnected(false);
        await server.pass(HOUR);
        await server.used();
        expect((await server.card()).outages).toEqual([{ from: START + 2 * HOUR, to: null, kind: 'vrchat' }]);
    });

    it('is not told when it was before the person left', async () => {
        const server = await startServer();
        server.setConnected(false);
        await server.pass(10 * MINUTE);
        server.setConnected(true);
        await server.pass(10 * MINUTE);
        await server.used();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', clock.now + MINUTE);
        await server.pass(2 * HOUR);
        await server.used();
        expect(await server.card()).toMatchObject({ outages: [], counts: { friend: 1 } });
    });

    it('is noticed when the host slept', async () => {
        const server = await startServer();
        await server.pass(HOUR);
        const asleep = clock.now;
        clock.now += 3 * HOUR;
        server.tick();
        const awake = clock.now;
        friendLog('Friend', 'usr_lumi', 'Lumipaw', awake + 1000);
        await server.pass(HOUR);
        await server.used();
        expect((await server.card()).outages).toEqual([{ from: asleep, to: awake, kind: 'server' }]);
    });

    it('hands what its catch-up finds with somebody there to the summary on the screen', async () => {
        const first = await startServer();
        await first.used();
        await first.pass(HOUR);
        await first.stop();
        clock.now += 8 * HOUR;
        // The person is back a moment before the server has caught up.
        const second = await startServer();
        await second.pass(30 * 1000);
        await second.used();
        const { revision } = await second.used();
        friendLog('Unfriend', 'usr_osk', 'Oskarvind', clock.now + 30 * 1000);
        await second.pass(3 * MINUTE);
        await second.used();
        // Told again once the catch-up is over.
        expect((await second.get()).revision).toBeGreaterThan(revision);
        expect((await second.card()).items).toMatchObject([{ name: 'Oskarvind' }]);
    });

    it('goes with the absence it was told with, though a later one stays', async () => {
        const server = await startServer();
        const useFor = async (hours: number) => {
            for (let i = 0; i < hours * 2; i++) {
                await server.pass(30 * MINUTE);
                await server.used();
            }
        };
        server.setConnected(false);
        for (let i = 0; i < 10; i++) {
            await server.pass(MINUTE);
            await server.used();
        }
        server.setConnected(true);
        friendLog('Unfriend', 'usr_osk', 'Oskarvind', clock.now + 1000);
        await server.pass(MINUTE);
        await server.used();
        await useFor(1);
        await server.pass(2 * HOUR);
        await server.used();
        await useFor(20);
        friendLog('Friend', 'usr_lumi', 'Lumipaw', clock.now + HOUR);
        await server.pass(2 * HOUR);
        await server.used();
        expect((await server.card()).items.map((item) => item.name)).toEqual(['Lumipaw', 'Oskarvind']);
        await useFor(3);
        expect(await server.card()).toMatchObject({ outages: [], items: [{ name: 'Lumipaw' }] });
        expect((await server.card()).items).toHaveLength(1);
    });

    it('while somebody uses VRCX waits for the next absence', async () => {
        const server = await startServer();
        server.setConnected(false);
        for (let i = 0; i < 10; i++) {
            await server.pass(MINUTE);
            await server.used();
        }
        server.setConnected(true);
        friendLog('Unfriend', 'usr_osk', 'Oskarvind', clock.now + 1000);
        await server.pass(MINUTE);
        await server.used();
        expect(await server.card()).toBeNull();
        await server.pass(20 * MINUTE);
        await server.used();
        await server.pass(2 * HOUR);
        await server.used();
        const card = await server.card();
        expect(card.items).toMatchObject([{ name: 'Oskarvind' }]);
        // And says which outage it was found after.
        expect(card.outages).toEqual([{ from: START, to: START + 10 * MINUTE, kind: 'vrchat' }]);
        await server.dismiss(card.asOf);
        await server.pass(2 * HOUR);
        await server.used();
        expect(await server.card()).toBeNull();
    });
});

describe('dismissing', () => {
    async function withSummary() {
        const server = await startServer();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR);
        await server.pass(2 * HOUR);
        await server.used();
        return { server, card: await server.card() };
    }

    it('takes the summary away for good, on a second device and after a restart', async () => {
        const { server, card } = await withSummary();
        const before = (await server.get()).revision;
        const answer = await server.dismiss(card.asOf);
        expect(answer.card).toBeNull();
        expect(answer.revision).toBeGreaterThan(before);
        expect(Number(stored.get(AWAY_REVISION_KEY))).toBe(answer.revision);
        await server.dismiss(card.asOf);
        await server.stop();
        const second = await startServer();
        await second.pass(3 * HOUR);
        await second.used();
        expect(await second.card()).toBeNull();
    });

    it('leaves what came after the summary the click was on', async () => {
        const { server, card } = await withSummary();
        await server.pass(MINUTE);
        await server.used();
        friendLog('Unfriend', 'usr_osk', 'Oskarvind', clock.now + HOUR);
        await server.pass(2 * HOUR);
        await server.used();
        // A phone that slept with the first summary open.
        expect((await server.dismiss(card.asOf)).card.items).toMatchObject([{ name: 'Oskarvind' }]);
    });

    it('leaves what came after an old summary on a page nobody touched', async () => {
        const server = await startServer();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR);
        await server.pass(2 * HOUR);
        await server.seen();
        const old = await server.card();
        friendLog('DisplayName', 'usr_fern', 'Dj Fernwave', clock.now + MINUTE, 'Fernwave');
        await server.pass(10 * MINUTE);
        await server.dismiss(old.asOf);
        await server.used();
        expect((await server.card()).items.map((item) => item.name)).toEqual(['Dj Fernwave']);
        await server.dismiss(clock.now);
        expect(await server.card()).toBeNull();
    });

    it('works on a page nobody touched yet, whichever arrives first', async () => {
        const server = await startServer();
        friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR);
        await server.pass(2 * HOUR);
        await server.seen();
        const card = await server.card();
        clock.now += 5000;
        await server.dismiss(card.asOf);
        await server.used();
        expect(await server.card()).toBeNull();
    });

    it('does not take a time in the future or nonsense', async () => {
        const { server } = await withSummary();
        await server.dismiss(clock.now + 100 * HOUR);
        friendLog('Unfriend', 'usr_osk', 'Oskarvind', clock.now + HOUR);
        await server.pass(2 * HOUR);
        await server.used();
        expect((await server.card()).items).toMatchObject([{ name: 'Oskarvind' }]);
        for (const asOf of [undefined, null, '1', -1, Number.NaN]) {
            await expect(server.dismiss(asOf)).rejects.toThrow(TypeError);
        }
    });

    it('is not needed: after a day the summary goes by itself', async () => {
        const { server } = await withSummary();
        const { revision } = await server.get();
        for (let i = 0; i < 23; i++) {
            await server.pass(HOUR - MINUTE);
            await server.used();
        }
        expect((await server.card()).items).toHaveLength(1);
        for (let i = 0; i < 2; i++) {
            await server.pass(HOUR - MINUTE);
            await server.used();
        }
        expect(await server.get()).toEqual({ revision: expect.any(Number), card: null });
        expect((await server.get()).revision).toBeGreaterThan(revision);
        expect(state().spans).toEqual([]);
    });
});

describe('who and what', () => {
    async function after(fill: () => void) {
        const server = await startServer();
        fill();
        await server.pass(12 * HOUR);
        await server.used();
        return server;
    }

    it('answers nobody but the account it is about, and starts another from now', async () => {
        const server = await after(() => friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR));
        expect(await server.card()).not.toBeNull();
        server.setAccount(null);
        expect(await server.card()).toBeNull();
        server.setAccount('usr_other');
        expect(await server.card()).toBeNull();
        await server.used();
        server.setAccount(ME);
        expect(await server.card()).toBeNull();
    });

    it('is off with the setting, and what happened then is not kept for later', async () => {
        const server = await after(() => friendLog('Friend', 'usr_lumi', 'Lumipaw', START + HOUR));
        settings.enabled = false;
        server.changed();
        expect(await server.card()).toBeNull();
        friendLog('Unfriend', 'usr_osk', 'Oskarvind', clock.now + HOUR);
        await server.pass(3 * HOUR);
        await server.used();
        settings.enabled = true;
        server.changed();
        expect(await server.card()).toBeNull();
    });

    it('tells one entry per person and kind', async () => {
        const server = await after(() => {
            notification('invite', 'usr_kael', START + HOUR, 'Emberpine Cabin');
            notification('invite', 'usr_kael', START + 2 * HOUR, 'Club Halcyon');
            notification('invite', 'usr_kael', START + 3 * HOUR, 'Lanternfall Rooftop');
            notification('requestInvite', 'usr_kael', START + 4 * HOUR);
            friendLog('DisplayName', 'usr_fern', 'Fern', START + HOUR, 'Fernwave');
            friendLog('DisplayName', 'usr_fern', 'Dj Fernwave', START + 2 * HOUR, 'Fern');
            // Back to the name it was.
            friendLog('DisplayName', 'usr_mochi', 'Mochi', START + HOUR, 'Mochi Wisp');
            friendLog('DisplayName', 'usr_mochi', 'Mochi Wisp', START + 2 * HOUR, 'Mochi');
            friendLog('Unfriend', 'usr_lumi', 'Lumipaw', START + HOUR);
            friendLog('Friend', 'usr_lumi', 'Lumipaw', START + 2 * HOUR);
        });
        const items = (await server.card()).items;
        expect(items).toHaveLength(4);
        expect(items).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ kind: 'invite', count: 3, worldName: 'Lanternfall Rooftop', favorite: true }),
                expect.objectContaining({ kind: 'join', count: 1, name: 'Kaelthorne' }),
                expect.objectContaining({ kind: 'name', name: 'Dj Fernwave', oldName: 'Fernwave' }),
                expect.objectContaining({ kind: 'friend', name: 'Lumipaw' })
            ])
        );
    });

    it('leaves out strangers, other notifications and invites that came during VRChat', async () => {
        const server = await startServer();
        await server.pass(HOUR);
        server.setPlaying(true);
        notification('invite', 'usr_kael', clock.now + MINUTE, 'Club Halcyon');
        await server.pass(HOUR);
        server.setPlaying(false);
        notification('invite', 'usr_stranger', clock.now + MINUTE, 'Club Halcyon');
        notification('group.announcement', 'usr_kael', clock.now + MINUTE);
        notification('requestInvite', 'usr_mochi', clock.now + MINUTE);
        await server.pass(HOUR);
        await server.used();
        expect((await server.card()).items).toMatchObject([{ kind: 'join', name: 'Mochi Wisp' }]);
    });

    it('leaves out invites from a game that ran before the account was known', async () => {
        const server = await startServer({ account: null, connected: false });
        server.setPlaying(true);
        server.setAccount(ME);
        server.setConnected(true);
        notification('invite', 'usr_kael', clock.now + HOUR);
        await server.pass(2 * HOUR);
        server.setPlaying(false);
        notification('invite', 'usr_mochi', clock.now + HOUR);
        await server.pass(2 * HOUR);
        await server.used();
        expect((await server.card()).items.map((item) => item.name)).toEqual(['Mochi Wisp']);
    });

    it('has friend requests only while they wait', async () => {
        requests = [
            { userId: 'usr_quill', name: 'Quillfinch', at: START + HOUR },
            { userId: 'usr_old', name: 'Old One', at: START - HOUR }
        ];
        const server = await after(() => {});
        expect((await server.card()).items).toMatchObject([{ kind: 'request', name: 'Quillfinch' }]);
        const { revision } = await server.get();
        requests = [];
        server.changed();
        expect(await server.get()).toMatchObject({ card: null });
        expect((await server.get()).revision).toBeGreaterThan(revision);
    });

    it('hides lost friends with the setting that hides them everywhere', async () => {
        const server = await after(() => friendLog('Unfriend', 'usr_osk', 'Oskarvind', START + HOUR));
        expect((await server.card()).counts).toEqual({ unfriend: 1 });
        settings.hideUnfriends = true;
        expect(await server.card()).toBeNull();
    });

    it('sends no more than a page can use, favourites first, and counts them all', async () => {
        const server = await after(() => {
            notification('invite', 'usr_kael', START + MINUTE, 'Club Halcyon');
            for (let i = 0; i < 400; i++) {
                friendLog('Unfriend', `usr_${i}`, `Person ${i}`, START + HOUR + i * 1000);
            }
        });
        const card = await server.card();
        expect(card.items).toHaveLength(MAX_ITEMS);
        expect(card.items[0]).toMatchObject({ name: 'Kaelthorne' });
        expect(card.counts).toEqual({ invite: 1, unfriend: 400 });
    });
});

describe('its config keys', () => {
    it('keep the state on the server, and let clients read but not write the revision', () => {
        expect(isServerOnlyKey(AWAY_STATE_KEY)).toBe(true);
        expect(checkConfigWrite('setString', AWAY_STATE_KEY)).not.toBe('allow');
        expect(isPublishedServerKey(AWAY_REVISION_KEY)).toBe(true);
        expect(isIgnoredConfigWrite(AWAY_REVISION_KEY)).toBe(true);
        // The two shared settings are not caught by either rule.
        for (const key of ['VRCXHeadless_awaySummary', 'VRCXHeadless_awaySummaryHours']) {
            expect(isServerOnlyKey(key)).toBe(false);
            expect(isIgnoredConfigWrite(key)).toBe(false);
        }
    });
});

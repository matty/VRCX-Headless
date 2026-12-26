/**
 * The Recap page's numbers (`src/services/recap.js`, an overlay module) on a
 * real scratch database made by upstream's own tables and writers, and the
 * three ways a client reaches them: the server's `recap` target, the browser
 * client's shim and the desktop's dispatcher in both modes.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const game = vi.hoisted(() => ({ isGameRunning: false, lastLocation: { location: '', date: 0 } }));
vi.mock('../../vrcx-patched/src/stores/game.js', () => ({ useGameStore: () => game }));
vi.mock('../../vrcx-patched/src/stores/location.js', () => ({ useLocationStore: () => game }));

import { getRecap } from '../../vrcx-patched/src/services/recap.js';
import { migrate, openDatabase, type DatabaseHandle } from '../src/db/database.ts';
import { dispatchRpc } from '../src/rpc.ts';

const ME = 'usr_00000000-0000-4000-8000-0000000000aa';
const user = (n: number) => `usr_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const world = (n: number) => `wrld_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const inst = (n: number, id = '1') => `${world(n)}:${id}~region(eu)`;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const FROM = Date.parse('2026-06-01T00:00:00Z');
const TO = FROM + 7 * DAY;
const RANGE = { from: FROM, to: TO };
/** Long after the period, so it is a closed one. */
const LATER = { now: TO + 100 * DAY, openVisit: null };
const iso = (time: number) => new Date(time).toJSON();

let dir: string;
let handle: DatabaseHandle;

beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'vrcx-recap-'));
    handle = await openDatabase({ databasePath: path.join(dir, 'VRCX.sqlite3'), create: true });
    await migrate(handle, { userId: ME });
    await handle.database.initUserTables(ME);
    Object.assign(game, { isGameRunning: false, lastLocation: { location: '', date: 0 } });
});

afterEach(async () => {
    await handle?.close();
    rmSync(dir, { recursive: true, force: true });
});

function visit(start: number, time: number, n = 1, { name = `World ${n}`, location = inst(n), id = world(n) } = {}) {
    return handle.database.addGamelogLocationToDatabase({
        created_at: iso(start),
        location,
        worldId: id,
        worldName: name,
        time,
        groupName: ''
    });
}

function row(type: string, at: number, n: number, time: number, extra: Record<string, unknown> = {}) {
    return handle.database.addGamelogJoinLeaveToDatabase({
        created_at: iso(at),
        type,
        displayName: `Person ${n}`,
        location: inst(1),
        userId: user(n),
        time,
        ...extra
    });
}
const left = (end: number, n: number, time: number, extra = {}) => row('OnPlayerLeft', end, n, time, extra);
const joined = (at: number, n: number, extra = {}) => row('OnPlayerJoined', at, n, 0, extra);

async function befriend(n: number, at: number, { isStill = true } = {}) {
    handle.database.addFriendLogHistory({
        created_at: iso(at),
        type: 'Friend',
        userId: user(n),
        displayName: `Person ${n}`,
        friendNumber: n
    });
    if (isStill) {
        handle.database.setFriendLogCurrent({
            userId: user(n),
            displayName: `Person ${n}`,
            trustLevel: '',
            friendNumber: n
        });
    }
    // Upstream drops the promises of both.
    await delay(0);
}

describe('the visits', () => {
    it('sums the time per world, longest first, with its newest name', async () => {
        await visit(FROM + HOUR, HOUR, 1, { name: 'Old name' });
        await visit(FROM + DAY, 2 * HOUR, 1, { location: inst(1, '2'), name: 'New name' });
        await visit(FROM + 2 * DAY, 4 * HOUR, 2);
        const recap = await getRecap(RANGE, LATER);
        expect(recap).toMatchObject({ timeMs: 7 * HOUR, visits: 3, unendedVisits: 0, worldCount: 2 });
        expect(recap.worlds).toEqual([
            { worldId: world(2), worldName: 'World 2', timeMs: 4 * HOUR, visits: 1 },
            { worldId: world(1), worldName: 'New name', timeMs: 3 * HOUR, visits: 2 }
        ]);
    });

    it('counts only the part of a visit inside the period, at both ends', async () => {
        await visit(FROM - 2 * HOUR, 3 * HOUR, 1);
        await visit(TO - HOUR, 5 * HOUR, 2);
        await visit(FROM - 5 * HOUR, HOUR, 3);
        await visit(TO, HOUR, 4);
        const recap = await getRecap(RANGE, LATER);
        expect(recap).toMatchObject({ timeMs: 2 * HOUR, visits: 2, worldCount: 2 });
        const before = await getRecap({ from: FROM - 7 * DAY, to: FROM }, LATER);
        expect(before).toMatchObject({ timeMs: 3 * HOUR, visits: 2 });
    });

    it('covers a period that lies wholly inside one visit', async () => {
        await visit(FROM - HOUR, 4 * HOUR, 1);
        expect(await getRecap({ from: FROM, to: FROM + HOUR }, LATER)).toMatchObject({ timeMs: HOUR, visits: 1 });
    });

    it('counts a visit without an end, or with an impossible one, but not its time', async () => {
        await visit(FROM + HOUR, 0, 1);
        await visit(FROM + 2 * HOUR, 400 * DAY, 2);
        await visit(FROM + 3 * HOUR, -5, 3);
        expect(await getRecap(RANGE, LATER)).toMatchObject({ timeMs: 0, visits: 3, unendedVisits: 3, worldCount: 3 });
    });

    it('counts the visit in progress up to now, and no other one left open', async () => {
        await visit(FROM + HOUR, 0, 1);
        await visit(FROM + DAY, 0, 2);
        const now = FROM + DAY + 30 * MIN;
        const openVisit = { location: inst(2), startedAt: FROM + DAY, now };
        expect(await getRecap(RANGE, { now, openVisit })).toMatchObject({ timeMs: 30 * MIN, unendedVisits: 1 });
    });

    it('takes the visit in progress from the running game', async () => {
        const start = Date.now() - 10 * MIN;
        await visit(start, 0, 1);
        const range = { from: start - DAY, to: start + DAY };
        Object.assign(game, { isGameRunning: true, lastLocation: { location: inst(1), date: start } });
        const open = await getRecap(range);
        // The server's clock stops at the last a desktop was heard of: here, when this test's process started.
        expect(open.unendedVisits).toBe(0);
        game.isGameRunning = false;
        expect(await getRecap(range)).toMatchObject({ timeMs: 0, unendedVisits: 1 });
    });

    it('reads the world from the location, and leaves a nameless name blank', async () => {
        await visit(FROM + HOUR, HOUR, 1, { name: '', id: '' });
        await visit(FROM + 3 * HOUR, HOUR, 0, { name: 'Test', id: 'local:abc', location: 'local:abc' });
        const recap = await getRecap(RANGE, LATER);
        expect(recap).toMatchObject({ timeMs: 2 * HOUR, visits: 2, worldCount: 1 });
        expect(recap.worlds).toEqual([{ worldId: world(1), worldName: '', timeMs: HOUR, visits: 1 }]);
    });

    it('answers ten worlds at most, and counts them all', async () => {
        for (let n = 1; n <= 14; n++) {
            await visit(FROM + n * HOUR, n * MIN, n);
        }
        const recap = await getRecap(RANGE, LATER);
        expect(recap.worldCount).toBe(14);
        expect(recap.worlds).toHaveLength(10);
        expect(recap.timeMs).toBe(105 * MIN);
    });
});

describe('the days', () => {
    const DAYS = [0, 1, 2, 3, 4, 5, 6].map((n) => FROM + n * DAY);
    const daysOf = async (range: object, clock = LATER) => (await getRecap(range as any, clock)).days;

    it('are left out unless asked for', async () => {
        await visit(FROM + HOUR, HOUR);
        expect(await getRecap(RANGE, LATER)).not.toHaveProperty('days');
    });

    it('split a visit at each midnight it crosses, and add up to the total', async () => {
        await visit(FROM - 2 * HOUR, 3 * HOUR, 1);
        await visit(FROM + DAY - HOUR, 26 * HOUR, 2);
        await visit(FROM + 3 * DAY, 2 * HOUR, 1);
        await visit(FROM + 3 * DAY + 5 * HOUR, HOUR, 1);
        await visit(TO - HOUR, 4 * HOUR, 1);
        const recap = await getRecap({ ...RANGE, days: DAYS }, LATER);
        expect(recap.days).toEqual([2 * HOUR, DAY, HOUR, 3 * HOUR, 0, 0, HOUR]);
        expect(recap.days.reduce((sum, time) => sum + time, 0)).toBe(recap.timeMs);
    });

    it("follow the person's own midnights, a day of 23 hours included", async () => {
        const days = [FROM, FROM + 23 * HOUR, FROM + 47 * HOUR];
        await visit(FROM + 22 * HOUR, 2 * HOUR);
        expect(await daysOf({ from: FROM, to: FROM + 71 * HOUR, days })).toEqual([HOUR, HOUR, 0]);
    });

    it('count the visit in progress up to now, and one without an end not at all', async () => {
        await visit(FROM + HOUR, 0);
        await visit(FROM + DAY, 0, 2);
        const openVisit = { location: inst(2), startedAt: FROM + DAY, now: FROM + DAY + 3 * HOUR };
        expect(await daysOf({ ...RANGE, days: DAYS }, { now: openVisit.now, openVisit } as any)).toEqual([
            0,
            3 * HOUR,
            0,
            0,
            0,
            0,
            0
        ]);
    });

    it.each([
        ['no list', 'all'],
        ['an empty list', []],
        ['too many', Array.from({ length: 367 }, (_, i) => FROM + i)],
        ['a fraction', [FROM + 0.5]],
        ['days out of order', [FROM + DAY, FROM]],
        ['a day before the period', [FROM - DAY]],
        ['a day after it', [TO]]
    ])('refuse %s', async (_name, days) => {
        await expect(daysOf({ ...RANGE, days })).rejects.toThrow(/recap/);
    });
});

describe('the people', () => {
    it('sums the time together, without me, and counts each person once', async () => {
        await joined(FROM + HOUR, 1);
        await left(FROM + 2 * HOUR, 1, HOUR);
        await left(FROM + DAY, 1, HOUR, { location: inst(2), displayName: 'Person 1 renamed' });
        await left(FROM + 2 * HOUR, 2, 3 * HOUR);
        await joined(FROM + 3 * HOUR, 3);
        await left(FROM + 2 * HOUR, 9, HOUR, { userId: ME, displayName: 'Me' });
        const recap = await getRecap(RANGE, LATER);
        expect(recap.peopleCount).toBe(3);
        expect(recap.people).toEqual([
            { userId: user(1), displayName: 'Person 1 renamed', timeMs: 2 * HOUR, instances: 2 },
            { userId: user(2), displayName: 'Person 2', timeMs: 2 * HOUR, instances: 1 },
            { userId: user(3), displayName: 'Person 3', timeMs: 0, instances: 1 }
        ]);
    });

    it('counts a stay that ends after the period for its part inside it', async () => {
        await left(TO + 2 * HOUR, 1, 3 * HOUR);
        await left(TO + 5 * HOUR, 2, HOUR);
        const recap = await getRecap(RANGE, LATER);
        expect(recap.people).toEqual([{ userId: user(1), displayName: 'Person 1', timeMs: HOUR, instances: 1 }]);
    });

    it('leaves out a stay that ended as the period starts, and keeps a join at that moment', async () => {
        await left(FROM, 1, HOUR);
        await joined(FROM, 2);
        const recap = await getRecap(RANGE, LATER);
        expect(recap.peopleCount).toBe(1);
        expect(recap.people).toMatchObject([{ userId: user(2), timeMs: 0 }]);
        const before = await getRecap({ from: FROM - 7 * DAY, to: FROM }, LATER);
        expect(before.people).toMatchObject([{ userId: user(1), timeMs: HOUR }]);
    });

    it('puts a row without a user id with the person of that name, and keeps an unknown name apart', async () => {
        await left(FROM + HOUR, 1, HOUR, { userId: '' });
        await left(FROM + 3 * HOUR, 1, HOUR);
        await left(FROM + 4 * HOUR, 2, MIN, { userId: '' });
        await left(FROM + 4 * HOUR, 3, 2 * MIN, { userId: '' });
        const recap = await getRecap(RANGE, LATER);
        expect(recap.people).toEqual([
            { userId: user(1), displayName: 'Person 1', timeMs: 2 * HOUR, instances: 1 },
            { userId: '', displayName: 'Person 3', timeMs: 2 * MIN, instances: 1 },
            { userId: '', displayName: 'Person 2', timeMs: MIN, instances: 1 }
        ]);
    });

    it('counts someone who left and came back within the same second as still here', async () => {
        const start = FROM + DAY;
        await visit(start, 0, 1);
        await joined(start, 1);
        await left(start + 10 * MIN, 1, 10 * MIN);
        await joined(start + 10 * MIN, 1);
        // In and out again within a second: gone.
        await joined(start + 10 * MIN, 2);
        await left(start + 10 * MIN, 2, 0);
        const now = start + 30 * MIN;
        const recap = await getRecap(RANGE, { now, openVisit: { location: inst(1), startedAt: start, now } });
        expect(recap.people.map(({ userId, timeMs }) => [userId, timeMs])).toEqual([
            [user(1), 30 * MIN],
            [user(2), 0]
        ]);
    });

    it('counts those still in the instance with me up to now', async () => {
        const start = FROM + DAY;
        await visit(start, 0, 1);
        await joined(start, 1);
        await joined(start, 2);
        await left(start + 10 * MIN, 2, 10 * MIN);
        // Seen joining twice, with the first leave missed: only the last stay is known to go on.
        await joined(start, 3);
        await joined(start + 20 * MIN, 3);
        const now = start + 30 * MIN;
        const recap = await getRecap(RANGE, { now, openVisit: { location: inst(1), startedAt: start, now } });
        expect(recap.people.map(({ userId, timeMs }) => [userId, timeMs])).toEqual([
            [user(1), 30 * MIN],
            [user(3), 10 * MIN],
            [user(2), 10 * MIN]
        ]);
    });
});

describe('the friends', () => {
    it('lists the friends made in the period who still are, newest first', async () => {
        await befriend(1, FROM + HOUR);
        await befriend(2, FROM + DAY);
        await befriend(3, FROM + DAY, { isStill: false });
        await befriend(4, FROM - DAY);
        await befriend(5, TO);
        const recap = await getRecap(RANGE, LATER);
        expect(recap.newFriendCount).toBe(2);
        expect(recap.newFriends).toEqual([
            { userId: user(2), displayName: 'Person 2', since: FROM + DAY },
            { userId: user(1), displayName: 'Person 1', since: FROM + HOUR }
        ]);
    });

    it('lists friends met in the year before and not since, the ones you met most first', async () => {
        for (const n of [1, 2, 3, 4, 5, 6]) {
            await befriend(n, FROM - 500 * DAY, { isStill: n !== 6 });
        }
        await left(FROM - 3 * DAY, 1, HOUR);
        await left(FROM - 9 * DAY, 2, 2 * HOUR, { userId: '' });
        await left(FROM - 9 * DAY, 3, 5 * HOUR);
        await joined(FROM + DAY, 3);
        await left(FROM - 400 * DAY, 4, HOUR);
        await left(FROM - 9 * DAY, 6, HOUR);
        const recap = await getRecap(RANGE, LATER);
        expect(recap).toMatchObject({ notSeenSince: FROM, notSeenCount: 2 });
        expect(recap.notSeen).toEqual([
            { userId: user(2), displayName: 'Person 2', lastSeen: FROM - 9 * DAY, timeMs: 2 * HOUR },
            { userId: user(1), displayName: 'Person 1', lastSeen: FROM - 3 * DAY, timeMs: HOUR }
        ]);
    });

    it('does not list a friend who was there from before the period until after it', async () => {
        const day = { from: FROM, to: FROM + DAY };
        for (const n of [1, 2, 3]) {
            await befriend(n, FROM - 500 * DAY);
            await joined(FROM - HOUR, n, n === 2 ? { userId: '' } : {});
        }
        await left(FROM + DAY + HOUR, 1, DAY + 2 * HOUR);
        await left(FROM + DAY + HOUR, 2, DAY + 2 * HOUR, { userId: '' });
        // Met again only after it.
        await left(FROM + DAY + HOUR, 3, MIN);
        expect((await getRecap(day, LATER)).notSeen).toMatchObject([{ userId: user(3), lastSeen: FROM - HOUR }]);
    });

    it('looks back a whole period from now while the period is still running', async () => {
        await befriend(1, FROM - 500 * DAY);
        await left(FROM - DAY, 1, HOUR);
        const now = FROM + HOUR;
        const recap = await getRecap(RANGE, { now, openVisit: null });
        expect(recap).toMatchObject({ notSeenSince: now - 7 * DAY, notSeenCount: 0 });
    });
});

describe('what is not there', () => {
    it('answers zeros for an empty database', async () => {
        expect(await getRecap(RANGE, LATER)).toEqual({
            from: FROM,
            to: TO,
            firstRecordedAt: null,
            timeMs: 0,
            visits: 0,
            unendedVisits: 0,
            worldCount: 0,
            worlds: [],
            peopleCount: 0,
            people: [],
            newFriendCount: 0,
            newFriends: [],
            notSeenSince: FROM,
            notSeenCount: 0,
            notSeen: []
        });
    });

    it('answers the game log for an account with no tables yet, and nothing without any table', async () => {
        await visit(FROM + HOUR, HOUR);
        const { userPrefix } = handle.dbVars;
        for (const prefix of ['', 'usrnobody', 'x; DROP TABLE memos']) {
            handle.dbVars.userPrefix = prefix;
            expect(await getRecap(RANGE, LATER)).toMatchObject({ timeMs: HOUR, newFriendCount: 0 });
        }
        handle.dbVars.userPrefix = userPrefix;
        handle.sqlite.ExecuteNonQuery('DROP TABLE gamelog_location');
        expect(await getRecap(RANGE, LATER)).toMatchObject({ visits: 0, firstRecordedAt: null });
    });

    it('says when the records start', async () => {
        await visit(FROM + HOUR, HOUR);
        expect((await getRecap(RANGE, LATER)).firstRecordedAt).toBe(FROM + HOUR);
        await befriend(1, FROM - DAY);
        expect((await getRecap(RANGE, LATER)).firstRecordedAt).toBe(FROM - DAY);
    });

    it('never answers NULL, which the desktop binding cannot say', async () => {
        await visit(FROM + HOUR, HOUR, 1, { name: null });
        await left(FROM + HOUR, 1, null, { displayName: null, location: null });
        handle.sqlite.ExecuteNonQuery(
            `INSERT INTO gamelog_location (created_at, location, time) VALUES ('2026-06-02 broken', 'x:1', NULL)`
        );
        const rows: unknown[] = [];
        const execute = vi.spyOn(globalThis.SQLite, 'Execute');
        await getRecap(RANGE, LATER);
        for (const [i, result] of execute.mock.results.entries()) {
            // The server's entity-cache backfill reads the same tables in the background.
            if (!String(execute.mock.calls[i][0]).includes('rowid > @cursor')) {
                rows.push(...((await result.value) as unknown[][]).flat());
            }
        }
        execute.mockRestore();
        expect(rows.length).toBeGreaterThan(10);
        expect(rows).not.toContain(null);
    });
});

const BAD_RANGES: [string, unknown][] = [
    ['nothing', undefined],
    ['null', null],
    ['text', { from: '0', to: '1' }],
    ['a fraction', { from: 0.5, to: 10 }],
    ['not a number', { from: Number.NaN, to: 1 }],
    ['a time before 1970', { from: -1, to: 1 }],
    ['a date past what one can be', { from: 9e15 - 1, to: 9e15 }],
    ['an end before its start', { from: TO, to: FROM }],
    ['an empty period', { from: FROM, to: FROM }],
    ['more than a year', { from: FROM, to: FROM + 368 * DAY }]
];

describe('the period', () => {
    it.each(BAD_RANGES)('refuses %s', async (_name, range) => {
        await expect(getRecap(range as any)).rejects.toThrow(/A recap/);
    });

    it('takes a leap year with an hour more', async () => {
        await expect(getRecap({ from: FROM, to: FROM + 366 * DAY + HOUR }, LATER)).resolves.toBeTruthy();
    });
});

describe('the recap RPC target', () => {
    const call = (...args: unknown[]) => dispatchRpc(handle, { target: 'recap', method: 'get', args });

    it('answers what the module does', async () => {
        await visit(FROM + HOUR, HOUR);
        await left(FROM + 2 * HOUR, 1, HOUR);
        const reply = await call(RANGE);
        expect(reply.ok).toBe(true);
        expect(reply.result).toEqual(await getRecap(RANGE));
        expect(reply.result).toMatchObject({ timeMs: HOUR, peopleCount: 1 });
    });

    it.each(BAD_RANGES)('refuses %s', async (_name, range) => {
        expect(await call(range)).toMatchObject({ ok: false, error: expect.stringMatching(/A recap/) });
    });

    it('takes the period only: a client cannot name another clock or open visit', async () => {
        expect(await call(RANGE, { now: 0 })).toMatchObject({ ok: false, error: 'recap.get takes one period' });
        expect(await call()).toMatchObject({ ok: false, error: 'recap.get takes one period' });
    });
});

describe('the clients', () => {
    const rpcCall = vi.fn(async () => ({ from: 'the server' }));
    beforeEach(() => {
        vi.resetModules();
        rpcCall.mockClear();
        vi.doMock('../../client-web/shims/rpc-client.ts', () => ({ rpcCall }));
        vi.doMock('../../client-desktop/shims/agent-rpc.ts', () => ({ rpcCall }));
    });
    afterEach(() => {
        delete globalThis.vrcxDesktopAgent;
    });

    it('the browser asks the server', async () => {
        const shim = await import('../../client-web/shims/recap.ts');
        expect(await shim.getRecap(RANGE)).toEqual({ from: 'the server' });
        expect(rpcCall).toHaveBeenCalledWith('recap', 'get', [RANGE]);
        await shim.getRecap({ ...RANGE, days: [FROM] });
        expect(rpcCall).toHaveBeenLastCalledWith('recap', 'get', [{ ...RANGE, days: [FROM] }]);
    });

    it('the desktop asks the server in headless mode', async () => {
        const shim = await import('../../client-desktop/shims/recap-dispatch.ts');
        expect(await shim.getRecap(RANGE)).toEqual({ from: 'the server' });
        expect(rpcCall).toHaveBeenCalledWith('recap', 'get', [RANGE]);
        await shim.getRecap({ ...RANGE, days: [FROM] });
        expect(rpcCall).toHaveBeenLastCalledWith('recap', 'get', [{ ...RANGE, days: [FROM] }]);
    });

    it('the desktop reads its own database in local mode', async () => {
        await visit(FROM + HOUR, HOUR);
        globalThis.vrcxDesktopAgent = { mode: 'local' } as any;
        const shim = await import('../../client-desktop/shims/recap-dispatch.ts');
        expect(await shim.getRecap(RANGE)).toMatchObject({ timeMs: HOUR, visits: 1 });
        expect(rpcCall).not.toHaveBeenCalled();
    });

    it.each(['../../client-web/shims/recap.ts', '../../client-desktop/shims/recap-dispatch.ts'])(
        '%s has every export of the module',
        async (file) => {
            const module = await import('../../vrcx-patched/src/services/recap.js');
            expect(Object.keys(await import(file)).toSorted()).toEqual(Object.keys(module).toSorted());
        }
    );
});

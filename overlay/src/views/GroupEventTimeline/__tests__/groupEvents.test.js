import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    getGroupCalendars: vi.fn(),
    getFollowingGroupCalendars: vi.fn(),
    getFeaturedGroupCalendars: vi.fn(),
    followGroupEvent: vi.fn(),
    groupStore: { groupEventRevision: 0, applyGroupEvent: (event) => ({ ...event, isApplied: true }) },
    userStore: { currentUser: { id: 'usr_1' } }
}));

vi.mock('../../../api', () => ({ groupRequest: mocks }));
vi.mock('../../../stores', () => ({
    useGroupStore: () => mocks.groupStore,
    useUserStore: () => mocks.userStore
}));
// VRCX's own paging, without the app behind it.
vi.mock('../../../services/request', () => ({
    async processBulk({ fn, params: first, handle, done }) {
        const params = { ...first };
        try {
            for (let hasNext = true; hasNext;) {
                const page = await fn({ ...params });
                handle(page);
                params.offset += page.results.length;
                hasNext = page.hasNext;
            }
            done(true);
        } catch {
            done(false);
        }
    }
}));

const { followedElsewhere, forgetGroupEvents, loadGroupEvents, monthsOf, noteFollowing, setFollowing } =
    await import('../groupEvents');

const MID_MONTH = { from: new Date(2026, 11, 10), to: new Date(2026, 11, 17) };
const page = (...ids) => ({ results: ids.map((id) => ({ id, ownerId: 'grp_1' })), hasNext: false });
const idsOf = ({ events }) => events.map(({ id }) => id);

beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 12), toFake: ['Date'] });
    vi.clearAllMocks();
    forgetGroupEvents();
    mocks.groupStore.groupEventRevision = 0;
    mocks.userStore.currentUser = { id: 'usr_1' };
    mocks.getGroupCalendars.mockImplementation(async () => page('a', 'b'));
    mocks.getFollowingGroupCalendars.mockImplementation(async () => page('b'));
    mocks.getFeaturedGroupCalendars.mockImplementation(async () => page('f'));
    mocks.followGroupEvent.mockResolvedValue({});
});
afterEach(() => vi.useRealTimers());

describe('the months of a range', () => {
    it('are the ones it touches, with a day to spare on each side', () => {
        expect(monthsOf(MID_MONTH)).toEqual(['2026-12']);
        expect(monthsOf({ from: new Date(2026, 11, 28), to: new Date(2027, 0, 4) })).toEqual(['2026-12', '2027-01']);
        expect(monthsOf({ from: new Date(2026, 11, 1), to: new Date(2026, 11, 8) })).toEqual(['2026-11', '2026-12']);
        expect(monthsOf({ from: new Date(2026, 11, 24), to: new Date(2026, 11, 31) })).toEqual(['2026-12']);
    });
});

describe('loading the events', () => {
    it('asks for each month shown, and gives every event once', async () => {
        const answer = await loadGroupEvents(MID_MONTH);
        expect(mocks.getGroupCalendars.mock.calls).toEqual([[{ n: 100, offset: 0, date: '2026-12-15T00:00:00Z' }]]);
        expect(idsOf(answer)).toEqual(['a', 'b']);
        expect(answer.events[0].isApplied).toBe(true);
        expect([...answer.followedIds]).toEqual(['b']);
        expect(answer.hasFailed).toBe(false);
        expect(mocks.getFeaturedGroupCalendars).not.toHaveBeenCalled();
    });

    it('adds the featured ones when they are wanted', async () => {
        expect(idsOf(await loadGroupEvents(MID_MONTH, { withFeatured: true }))).toEqual(['a', 'b', 'f']);
    });

    it('reads every page', async () => {
        mocks.getGroupCalendars.mockImplementation(async ({ offset }) =>
            offset ? page('c') : { ...page('a', 'b'), hasNext: true }
        );
        expect(idsOf(await loadGroupEvents(MID_MONTH))).toEqual(['a', 'b', 'c']);
        expect(mocks.getGroupCalendars.mock.calls.map(([{ offset }]) => offset)).toEqual([0, 2]);
    });

    it('does not ask again for a month it has, until it is old or a refresh is asked for', async () => {
        await loadGroupEvents(MID_MONTH);
        await loadGroupEvents(MID_MONTH);
        expect(mocks.getGroupCalendars).toHaveBeenCalledTimes(1);
        await loadGroupEvents(MID_MONTH, { isForced: true });
        expect(mocks.getGroupCalendars).toHaveBeenCalledTimes(2);
        vi.setSystemTime(Date.now() + 6 * 60_000);
        await loadGroupEvents(MID_MONTH);
        expect(mocks.getGroupCalendars).toHaveBeenCalledTimes(3);
    });

    describe('of months seen before', () => {
        const NEXT_MONTH = { from: new Date(2027, 0, 10), to: new Date(2027, 0, 17) };
        const byMonth =
            (answers) =>
            async ({ date }) =>
                page(...(answers[date.slice(0, 7)] ?? []));

        beforeEach(() => {
            mocks.getGroupCalendars.mockImplementation(byMonth({ '2026-12': ['a', 'both'], '2027-01': ['c', 'both'] }));
            mocks.getFollowingGroupCalendars.mockImplementation(byMonth({ '2026-12': ['a', 'both'] }));
        });

        it('gives them too, however long ago, without asking for them', async () => {
            await loadGroupEvents(MID_MONTH);
            vi.setSystemTime(Date.now() + 60 * 60_000);
            const answer = await loadGroupEvents(NEXT_MONTH);
            expect(idsOf(answer)).toEqual(['c', 'both', 'a']);
            // The month shown is newer, and says that one is not followed any more.
            expect([...answer.followedIds]).toEqual(['a']);
            expect(mocks.getGroupCalendars).toHaveBeenCalledTimes(2);
        });

        it('replaces only the months that are refreshed', async () => {
            await loadGroupEvents(MID_MONTH);
            await loadGroupEvents(NEXT_MONTH);
            mocks.getGroupCalendars.mockImplementation(byMonth({ '2027-01': ['d'] }));
            const answer = await loadGroupEvents(NEXT_MONTH, { isForced: true });
            expect(idsOf(answer)).toEqual(['d', 'a', 'both']);
        });

        it('leaves out the featured ones once they are not wanted', async () => {
            await loadGroupEvents(MID_MONTH, { withFeatured: true });
            expect(idsOf(await loadGroupEvents(NEXT_MONTH))).not.toContain('f');
        });

        it('does not wait for one that is still loading', async () => {
            let finish;
            mocks.getGroupCalendars.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
            const slow = loadGroupEvents(MID_MONTH);
            expect(idsOf(await loadGroupEvents(NEXT_MONTH))).toEqual(['c', 'both', 'a']);
            finish(page('late'));
            await slow;
            expect(idsOf(await loadGroupEvents(NEXT_MONTH))).toContain('late');
        });

        it("forgets another account's and those from before an edit", async () => {
            await loadGroupEvents(MID_MONTH);
            mocks.groupStore.groupEventRevision = 1;
            expect(idsOf(await loadGroupEvents(NEXT_MONTH))).toEqual(['c', 'both']);
            mocks.userStore.currentUser = { id: 'usr_2' };
            expect(idsOf(await loadGroupEvents(MID_MONTH))).toEqual(['a', 'both']);
        });
    });

    it('shares a request that is still going on', async () => {
        await Promise.all([loadGroupEvents(MID_MONTH), loadGroupEvents(MID_MONTH)]);
        expect(mocks.getGroupCalendars).toHaveBeenCalledTimes(1);
    });

    it("asks again after an event was edited here, and never shows another account's", async () => {
        await loadGroupEvents(MID_MONTH);
        mocks.groupStore.groupEventRevision = 1;
        await loadGroupEvents(MID_MONTH);
        mocks.userStore.currentUser = { id: 'usr_2' };
        await loadGroupEvents(MID_MONTH);
        expect(mocks.getGroupCalendars).toHaveBeenCalledTimes(3);
    });

    it('gives what it has when a part fails, and tries that part again', async () => {
        mocks.getFollowingGroupCalendars.mockRejectedValueOnce(new Error('429'));
        const answer = await loadGroupEvents(MID_MONTH);
        expect(idsOf(answer)).toEqual(['a', 'b']);
        expect(answer.hasFailed).toBe(true);
        const next = await loadGroupEvents(MID_MONTH);
        expect(next.hasFailed).toBe(false);
        expect([...next.followedIds]).toEqual(['b']);
        expect(mocks.getGroupCalendars).toHaveBeenCalledTimes(1);
    });

    it('still shows what it had when a refresh fails, until a later one works', async () => {
        await loadGroupEvents(MID_MONTH);
        mocks.getGroupCalendars.mockRejectedValueOnce(new Error('500')).mockRejectedValueOnce(new Error('500'));
        for (const isForced of [true, false]) {
            const answer = await loadGroupEvents(MID_MONTH, { isForced });
            expect(new Set(idsOf(answer))).toEqual(new Set(['a', 'b']));
            expect(answer.hasFailed).toBe(true);
        }
        mocks.getGroupCalendars.mockResolvedValueOnce(page('c'));
        const answer = await loadGroupEvents(MID_MONTH);
        expect(idsOf(answer)).toEqual(['c', 'b']);
        expect(answer.hasFailed).toBe(false);
    });
});

describe('following an event', () => {
    it('tells VRChat, and is remembered without asking again', async () => {
        const { events } = await loadGroupEvents(MID_MONTH);
        await setFollowing(events[0], true);
        expect(mocks.followGroupEvent).toHaveBeenCalledWith({ groupId: 'grp_1', eventId: 'a', isFollowing: true });
        expect((await loadGroupEvents(MID_MONTH)).followedIds).toEqual(new Set(['a', 'b']));
        await setFollowing(events[1], false);
        expect([...(await loadGroupEvents(MID_MONTH)).followedIds]).toEqual(['a']);
        expect(mocks.getFollowingGroupCalendars).toHaveBeenCalledTimes(1);
    });

    it('from another place in the app is remembered, and told', async () => {
        const { events } = await loadGroupEvents(MID_MONTH);
        const before = followedElsewhere.value;
        noteFollowing(events[0], true);
        expect(followedElsewhere.value).toBe(before + 1);
        expect((await loadGroupEvents(MID_MONTH)).followedIds).toEqual(new Set(['a', 'b']));
        expect(mocks.followGroupEvent).not.toHaveBeenCalled();
        expect(mocks.getFollowingGroupCalendars).toHaveBeenCalledTimes(1);
    });

    it('changes nothing when VRChat refuses', async () => {
        const { events } = await loadGroupEvents(MID_MONTH);
        mocks.followGroupEvent.mockRejectedValueOnce(new Error('403'));
        await expect(setFollowing(events[0], true)).rejects.toThrow('403');
        expect([...(await loadGroupEvents(MID_MONTH)).followedIds]).toEqual(['b']);
    });
});

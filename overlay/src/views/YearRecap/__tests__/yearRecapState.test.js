import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    getRecap: vi.fn(),
    config: new Map(),
    game: { isGameRunning: false },
    toast: { loading: vi.fn(() => 'preparing'), dismiss: vi.fn() }
}));
vi.mock('vue-sonner', () => ({ toast: mocks.toast }));
vi.mock('../YearRecapPlayer.vue', () => ({ default: {} }));
vi.mock('../../../services/recap.js', () => ({ getRecap: mocks.getRecap }));
vi.mock('../../../plugins/i18n', () => ({ i18n: { global: { t: (key) => key } } }));
vi.mock('../../../stores', () => ({ useGameStore: () => mocks.game }));
vi.mock('../../../services/watchState', () => ({ watchState: { isLoggedIn: true, isFriendsLoaded: true } }));
vi.mock('../../../services/config', () => {
    const get = async (key, fallback) => mocks.config.get(key) ?? fallback;
    const set = async (key, value) => void mocks.config.set(key, value);
    return { default: { getBool: get, getInt: get, setBool: set, setInt: set } };
});

const RECAP = { visits: 1, peopleCount: 0, newFriendCount: 0 };
let state;
let watchState;

beforeEach(async () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 2, 12), toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    mocks.config.clear();
    localStorage.clear();
    mocks.game.isGameRunning = false;
    mocks.getRecap.mockReset().mockResolvedValue(RECAP);
    vi.resetModules();
    state = await import('../yearRecapState');
    ({ watchState } = await import('../../../services/watchState'));
    Object.assign(watchState, { isLoggedIn: true, isFriendsLoaded: true });
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
});

describe('by itself', () => {
    it('opens once for a new year', async () => {
        await state.offerYear();
        expect(state.playing.value).toMatchObject({ year: 2026, recap: RECAP });
        await state.markShown(2026);
        expect(mocks.config.get('VRCXHeadless_yearRecapSeen')).toBe(2026);
        state.stopPlaying();
        await state.offerYear();
        expect(state.playing.value).toBeNull();
        vi.setSystemTime(new Date(2028, 0, 2));
        await state.offerYear();
        expect(state.playing.value).toMatchObject({ year: 2027 });
    });

    it.each([
        ['switched off', () => mocks.config.set('VRCXHeadless_yearRecap', false)],
        ['shown on another device', () => mocks.config.set('VRCXHeadless_yearRecapSeen', 2026)],
        ['in summer', () => vi.setSystemTime(new Date(2027, 6, 1))],
        ['VRChat is running', () => (mocks.game.isGameRunning = true)],
        ['VRCX is in the background', () => document.hasFocus.mockReturnValue(false)],
        ['the friends are still loading', () => (watchState.isFriendsLoaded = false)],
        ['a dialog is open', () => (document.body.innerHTML = '<div role="dialog" data-state="open"></div>')]
    ])('stays closed: %s', async (_name, arrange) => {
        arrange();
        await state.offerYear();
        expect(state.playing.value).toBeNull();
        expect(mocks.getRecap).not.toHaveBeenCalled();
    });

    it('waits when something came up while it was loading, and is not used up', async () => {
        mocks.getRecap.mockImplementationOnce(async () => {
            mocks.game.isGameRunning = true;
            return RECAP;
        });
        await state.offerYear();
        expect(state.playing.value).toBeNull();
        mocks.game.isGameRunning = false;
        await state.offerYear();
        expect(state.playing.value).not.toBeNull();
        // What was read is kept: a long history would otherwise never be read to its end.
        expect(mocks.getRecap).toHaveBeenCalledTimes(1);
    });

    it('opens while VRChat is running once VRCX is clicked', async () => {
        mocks.game.isGameRunning = true;
        state.noteClick();
        vi.setSystemTime(new Date(2027, 0, 2, 12, 1));
        await state.offerYear();
        expect(state.playing.value).toBeNull();
        state.noteClick();
        await state.offerYear();
        expect(state.playing.value).not.toBeNull();
    });

    it('opens at midnight, and not before', async () => {
        vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59));
        await state.offerYear();
        expect(state.playing.value).toBeNull();
        vi.setSystemTime(new Date(2027, 0, 1));
        await state.offerYear();
        expect(state.playing.value).toMatchObject({ year: 2026 });
    });

    it('is not used up by a player that fails, and gives up after three', async () => {
        for (let hour = 13; hour < 16; hour++) {
            await state.offerYear();
            expect(state.playing.value).not.toBeNull();
            state.failOpening();
            expect(mocks.config.has('VRCXHeadless_yearRecapSeen')).toBe(false);
            await state.offerYear();
            expect(state.playing.value).toBeNull();
            vi.setSystemTime(new Date(2027, 0, 2, hour));
        }
        await state.offerYear();
        expect(state.playing.value).toBeNull();
        // Other devices still may.
        expect(mocks.config.has('VRCXHeadless_yearRecapSeen')).toBe(false);
    });

    it('does not open when the player cannot be loaded', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.doMock('../YearRecapPlayer.vue', () => {
            throw new Error('gone');
        });
        vi.resetModules();
        state = await import('../yearRecapState');
        Object.assign((await import('../../../services/watchState')).watchState, { isFriendsLoaded: true });
        await state.offerYear();
        vi.doMock('../YearRecapPlayer.vue', () => ({ default: {} }));
        expect(mocks.getRecap).toHaveBeenCalledTimes(1);
        expect(state.playing.value).toBeNull();
        expect(localStorage.length).toBe(0);
        expect(mocks.config.has('VRCXHeadless_yearRecapSeen')).toBe(false);
    });

    it('drops what was read for someone who signed out meanwhile', async () => {
        mocks.getRecap.mockImplementationOnce(async () => {
            state.stopPlaying();
            return RECAP;
        });
        await state.offerYear();
        expect(state.playing.value).toBeNull();
        await state.offerYear();
        expect(mocks.getRecap).toHaveBeenCalledTimes(2);
    });

    it('does not open after it was played from Settings', async () => {
        await state.playYear();
        await state.markShown(2026);
        state.stopPlaying();
        await state.offerYear();
        expect(state.playing.value).toBeNull();
    });

    it('says that it is preparing a long history, until it has been read', async () => {
        mocks.toast.loading.mockClear();
        mocks.toast.dismiss.mockClear();
        await state.offerYear();
        await vi.advanceTimersByTimeAsync(5000);
        expect(mocks.toast.loading).not.toHaveBeenCalled();
        state.stopPlaying();

        for (const end of ['done', 'fail']) {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            const read = {};
            mocks.getRecap.mockImplementationOnce(
                () => new Promise((done, fail) => Object.assign(read, { done, fail }))
            );
            const offered = state.offerYear();
            await vi.advanceTimersByTimeAsync(1500);
            expect(mocks.toast.loading).toHaveBeenLastCalledWith('year_recap.preparing', expect.anything());
            expect(mocks.toast.dismiss).not.toHaveBeenCalled();
            read[end](RECAP);
            await offered;
            expect(mocks.toast.dismiss).toHaveBeenCalledWith('preparing');
            expect(state.playing.value === null).toBe(end === 'fail');
            state.stopPlaying();
            mocks.toast.dismiss.mockClear();
        }
    });

    it('asks to be called again while a dialog is open, and opens once it has closed', async () => {
        const dialog = '<div role="dialog" data-state="open"></div>';
        document.body.innerHTML = dialog;
        expect(await state.offerYear()).toBe(true);
        document.body.innerHTML = '';
        mocks.getRecap.mockImplementationOnce(async () => {
            document.body.innerHTML = dialog;
            return RECAP;
        });
        expect(await state.offerYear()).toBe(true);
        expect(state.playing.value).toBeNull();
        document.body.innerHTML = '';
        expect(await state.offerYear()).toBe(false);
        expect(state.playing.value).not.toBeNull();
    });

    it('stays closed when it is switched off while it was loading', async () => {
        mocks.getRecap.mockImplementationOnce(async () => {
            mocks.config.set('VRCXHeadless_yearRecap', false);
            return RECAP;
        });
        expect(await state.offerYear()).toBe(false);
        expect(state.playing.value).toBeNull();
        expect(mocks.config.has('VRCXHeadless_yearRecapSeen')).toBe(false);
    });

    it('leaves the database alone for a while after an empty year or a failure', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.getRecap.mockResolvedValueOnce({ ...RECAP, visits: 0 }).mockRejectedValueOnce(new Error('offline'));
        await state.offerYear();
        await state.offerYear();
        expect(mocks.getRecap).toHaveBeenCalledTimes(1);
        vi.setSystemTime(new Date(2027, 0, 2, 13));
        await state.offerYear();
        await state.offerYear();
        expect(mocks.getRecap).toHaveBeenCalledTimes(2);
        expect(state.playing.value).toBeNull();
        vi.setSystemTime(new Date(2027, 0, 2, 14));
        await state.offerYear();
        expect(state.playing.value).not.toBeNull();
    });
});

describe('from Settings', () => {
    /** A read that ends when told to. */
    function slowRead() {
        const read = {};
        mocks.getRecap.mockImplementationOnce(() => new Promise((done, fail) => Object.assign(read, { done, fail })));
        return read;
    }

    it('gets ready at once, and plays the finished year again, whatever was shown', async () => {
        mocks.config.set('VRCXHeadless_yearRecapSeen', 2026);
        const read = slowRead();
        const played = state.playYear();
        expect(state.opening.value).toEqual({ year: 2026, problem: '' });
        expect(state.playing.value).toBeNull();
        read.done(RECAP);
        await played;
        expect(state.playing.value).toMatchObject({ year: 2026 });
        expect(mocks.getRecap.mock.calls[0][0].days).toHaveLength(365);
        // It stays until the player has opened over it.
        expect(state.opening.value).not.toBeNull();
        state.stopOpening();
        expect(state.playing.value).not.toBeNull();
    });

    it('says when there is nothing to play', async () => {
        mocks.getRecap.mockResolvedValue({ ...RECAP, visits: 0 });
        await state.playYear();
        expect(state.opening.value).toEqual({ year: 2026, problem: 'empty' });
        expect(state.playing.value).toBeNull();
    });

    it('says when it failed, and can be tried again', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.getRecap.mockRejectedValueOnce(new Error('offline'));
        await state.playYear();
        expect(state.opening.value).toEqual({ year: 2026, problem: 'failed' });
        const again = state.playYear(2026);
        expect(state.opening.value).toEqual({ year: 2026, problem: '' });
        await again;
        expect(state.playing.value).not.toBeNull();
    });

    it.each(['done', 'fail'])('stays closed when it was closed while loading: %s', async (end) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const read = slowRead();
        const played = state.playYear();
        state.stopPlaying();
        read[end](RECAP);
        await played;
        expect(state.playing.value).toBeNull();
        expect(state.opening.value).toBeNull();
    });

    it('ignores the first read when it was closed and asked for again', async () => {
        const first = slowRead();
        const second = slowRead();
        const plays = [state.playYear()];
        state.stopPlaying();
        plays.push(state.playYear());
        first.done({ ...RECAP, visits: 0 });
        await plays[0];
        expect(state.opening.value).toEqual({ year: 2026, problem: '' });
        second.done(RECAP);
        await plays[1];
        expect(state.playing.value).toMatchObject({ recap: RECAP });
    });

    it('says it failed when the player cannot be loaded', async () => {
        await state.playYear();
        state.failOpening();
        expect(state.playing.value).toBeNull();
        expect(state.opening.value).toEqual({ year: 2026, problem: 'failed' });
    });

    it('is not interrupted by the one that opens by itself', async () => {
        slowRead();
        void state.playYear();
        await state.offerYear();
        expect(mocks.getRecap).toHaveBeenCalledTimes(1);
        expect(mocks.config.has('VRCXHeadless_yearRecapSeen')).toBe(false);
    });
});

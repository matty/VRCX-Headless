import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getRecap: vi.fn(), config: new Map(), game: { isGameRunning: false } }));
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
    vi.useFakeTimers({ now: new Date(2027, 0, 2, 12), toFake: ['Date'] });
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    mocks.config.clear();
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
    it('plays the finished year again, whatever was shown', async () => {
        mocks.config.set('VRCXHeadless_yearRecapSeen', 2026);
        expect(await state.playYear()).toBe(true);
        expect(state.playing.value).toMatchObject({ year: 2026 });
        expect(mocks.getRecap.mock.calls[0][0].days).toHaveLength(365);
    });

    it('says when there is nothing to play', async () => {
        mocks.getRecap.mockResolvedValue({ ...RECAP, visits: 0 });
        expect(await state.playYear()).toBe(false);
        expect(state.playing.value).toBeNull();
    });
});

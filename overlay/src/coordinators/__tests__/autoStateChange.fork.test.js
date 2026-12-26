import { beforeEach, describe, expect, test, vi } from 'vitest';

// Fork: upstream's loop asks for the automatic status every 3 seconds, and used to send it again, and announce it
// twice, while VRChat had not answered the first request yet.

const mocks = vi.hoisted(() => ({
    settings: {
        autoStateChangeEnabled: true,
        autoStateChangeInstanceTypes: [],
        autoStateChangeNoFriends: false,
        autoStateChangeCompanyStatus: 'busy',
        autoStateChangeAloneStatus: 'join me'
    },
    user: { currentUser: { status: 'join me' } },
    location: { lastLocation: { location: 'wrld_1:1', playerList: new Map([['a'], ['b']]), friendList: new Map() } },
    saveCurrentUser: vi.fn(),
    info: vi.fn()
}));

vi.mock('vue-sonner', () => ({ toast: { info: mocks.info, dismiss: vi.fn(), error: vi.fn(), success: vi.fn() } }));
vi.mock('../../plugins/router.js', () => ({ router: { beforeEach: vi.fn(), push: vi.fn() }, initRouter: vi.fn() }));
vi.mock('../../stores/settings/general', () => ({ useGeneralSettingsStore: () => mocks.settings }));
vi.mock('../../stores/game', () => ({ useGameStore: () => ({ isGameRunning: true }) }));
vi.mock('../../stores/location', () => ({ useLocationStore: () => mocks.location }));
vi.mock('../../stores/favorite', () => ({ useFavoriteStore: () => ({ cachedFavorites: new Map() }) }));
vi.mock('../../stores/user', () => ({ useUserStore: () => mocks.user }));
vi.mock('../../api', () => ({
    avatarRequest: {},
    queryRequest: {},
    userRequest: { saveCurrentUser: mocks.saveCurrentUser }
}));

import { updateAutoStateChange } from '../userCoordinator';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the automatic status', () => {
    beforeEach(() => {
        mocks.saveCurrentUser.mockReset();
        mocks.info.mockReset();
        mocks.user.currentUser.status = 'join me';
        vi.spyOn(console, 'log').mockImplementation(() => {});
    });

    test('is sent and announced once while VRChat is slow to answer', async () => {
        let answer;
        mocks.saveCurrentUser.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
        updateAutoStateChange();
        updateAutoStateChange();
        expect(mocks.saveCurrentUser).toHaveBeenCalledTimes(1);
        mocks.user.currentUser.status = 'busy';
        answer();
        await settle();
        expect(mocks.info.mock.calls).toEqual([['Status automatically changed to busy']]);
    });

    test('is tried again after VRChat refused it', async () => {
        const refused = Promise.reject(new Error('500'));
        // The caller's own chain rejects, as upstream's does.
        const ignore = () => {};
        process.on('unhandledRejection', ignore);
        mocks.saveCurrentUser.mockReturnValueOnce(refused).mockResolvedValue(undefined);
        updateAutoStateChange();
        await settle();
        updateAutoStateChange();
        await settle();
        process.off('unhandledRejection', ignore);
        expect(mocks.saveCurrentUser).toHaveBeenCalledTimes(2);
        expect(mocks.info).toHaveBeenCalledTimes(1);
    });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the friend log holds: the rows survive a restart, the view's table does not.
const mocks = vi.hoisted(() => ({
    rows: [],
    userStore: { currentUser: { id: 'usr_me' } },
    friendStore: { friends: new Map(), friendLogTable: { data: [] } }
}));

vi.mock('../../plugins/i18n', () => ({ i18n: { global: { t: (key) => key } } }));
vi.mock('../../services/database', () => ({
    database: {
        getFriendLogHistoryForUserId: vi.fn(async (userId) => mocks.rows.filter((row) => row.userId === userId)),
        addFriendLogHistory: vi.fn(async (row) => void mocks.rows.push({ ...row }))
    }
}));
vi.mock('../../services/config', () => ({ default: {} }));
vi.mock('../../services/watchState', () => ({ watchState: {} }));
vi.mock('../../shared/utils', () => ({ getNameColour: vi.fn() }));
vi.mock('../../api', () => ({ friendRequest: {}, userRequest: {} }));
vi.mock('../favoriteCoordinator', () => ({ handleFavoriteDelete: vi.fn() }));
vi.mock('../searchIndexCoordinator', () => ({ removeFriendSearchIndex: vi.fn(), syncFriendSearchIndex: vi.fn() }));
vi.mock('../../stores/user', () => ({ useUserStore: () => mocks.userStore }));
vi.mock('../../stores/friend', () => ({ useFriendStore: () => mocks.friendStore }));
vi.mock('../../stores/settings/appearance', () => ({ useAppearanceSettingsStore: () => ({}) }));
vi.mock('../../stores/modal', () => ({ useModalStore: () => ({}) }));
vi.mock('../../stores/notification', () => ({ useNotificationStore: () => ({}) }));
vi.mock('../../stores/sharedFeed', () => ({ useSharedFeedStore: () => ({}) }));
vi.mock('../../stores/ui', () => ({ useUiStore: () => ({}) }));

import { database } from '../../services/database';
import { logPendingFriendRequestImport } from '../friendRelationshipCoordinator';

const RECEIVED = '2024-12-05T19:20:11.291Z';
const imported = (created_at = RECEIVED) => ({
    created_at,
    type: 'PendingFriendRequestImport',
    userId: 'usr_a',
    displayName: 'A'
});

describe('logPendingFriendRequestImport', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.rows = [];
        mocks.userStore.currentUser = { id: 'usr_me' };
        mocks.friendStore.friends = new Map();
        mocks.friendStore.friendLogTable.data = [];
    });

    it('stores a request once, though the view’s table is empty at every start', async () => {
        await logPendingFriendRequestImport('usr_a', 'A', RECEIVED);
        mocks.friendStore.friendLogTable.data = [];
        await logPendingFriendRequestImport('usr_a', 'A', RECEIVED);
        expect(mocks.rows).toEqual([imported()]);
    });

    it('adds nothing beside duplicates an older version stored, and deletes none', async () => {
        mocks.rows = [imported(), imported()];
        await logPendingFriendRequestImport('usr_a', 'A', RECEIVED);
        expect(mocks.rows).toEqual([imported(), imported()]);
    });

    it('stores one row for two calls at the same time', async () => {
        await Promise.all([
            logPendingFriendRequestImport('usr_a', 'A', RECEIVED),
            logPendingFriendRequestImport('usr_a', 'A', RECEIVED)
        ]);
        expect(mocks.rows).toEqual([imported()]);
    });

    it('logs a request of another time, and one that came back after it was declined', async () => {
        mocks.rows = [imported('2023-01-01T00:00:00.000Z')];
        await logPendingFriendRequestImport('usr_a', 'A', RECEIVED);
        expect(mocks.rows).toHaveLength(2);

        // Received time unknown: the last entry decides.
        await logPendingFriendRequestImport('usr_a', 'A');
        expect(mocks.rows).toHaveLength(2);
        mocks.rows.push({ ...imported(), type: 'PendingFriendRequestDeclined' });
        await logPendingFriendRequestImport('usr_a', 'A');
        expect(mocks.rows).toHaveLength(4);
    });

    it('writes nothing into the log of an account signed in to meanwhile', async () => {
        database.getFriendLogHistoryForUserId.mockImplementationOnce(async () => {
            mocks.userStore.currentUser = { id: 'usr_other' };
            return [];
        });
        await logPendingFriendRequestImport('usr_a', 'A', RECEIVED);
        expect(mocks.rows).toEqual([]);
    });

    it('goes on to the next request after one could not be checked', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        database.getFriendLogHistoryForUserId.mockRejectedValueOnce(new Error('locked'));
        await logPendingFriendRequestImport('usr_a', 'A', RECEIVED);
        expect(mocks.rows).toEqual([]);
        await logPendingFriendRequestImport('usr_a', 'A', RECEIVED);
        expect(mocks.rows).toHaveLength(1);
        error.mockRestore();
    });
});

import { beforeEach, describe, expect, test, vi } from 'vitest';

// Fork: a friend's change applied while alerts are muted (a resync, or the server's catch-up) raises no alert, even
// when its flow waits for the world's name until after the mute has ended.

const mocks = vi.hoisted(() => ({
    /** Answers the world-name lookups waiting. */
    answer: [],
    queueFeedNoty: vi.fn(),
    queueFriendLogNoty: vi.fn(),
    getFriendStatus: vi.fn(),
    friendStore: {},
    userStore: {},
    friendLogTable: { value: { data: [] } }
}));

vi.mock('../../plugins/i18n', () => ({ i18n: { global: { t: (key) => key } } }));
vi.mock('../../shared/utils', () => ({
    getWorldName: () => new Promise((resolve) => mocks.answer.push(() => resolve('World'))),
    getGroupName: async () => '',
    getNameColour: vi.fn(),
    isRealInstance: () => false,
    parseLocation: (tag) => ({ tag, worldId: '', groupId: '' })
}));
vi.mock('../../services/appConfig', () => ({ AppDebug: {} }));
vi.mock('../../services/config', () => ({ default: { setInt: vi.fn() } }));
vi.mock('../../services/watchState', () => ({ watchState: { isFriendsLoaded: true } }));
vi.mock('../../services/database', () => ({
    database: {
        addGPSToDatabase: async () => null,
        addOnlineOfflineToDatabase: async () => null,
        addFriendLogHistory: vi.fn(),
        setFriendLogCurrent: vi.fn(),
        deleteFriendLogCurrent: vi.fn()
    }
}));
vi.mock('../../api', () => ({
    friendRequest: { getFriendStatus: (...args) => mocks.getFriendStatus(...args) },
    userRequest: { getUser: vi.fn(async () => ({})) }
}));
vi.mock('../avatarCoordinator', () => ({ getAvatarName: vi.fn() }));
vi.mock('../favoriteCoordinator', () => ({ handleFavoriteDelete: vi.fn() }));
vi.mock('../searchIndexCoordinator', () => ({ removeFriendSearchIndex: vi.fn(), syncFriendSearchIndex: vi.fn() }));
vi.mock('../../stores/feed', () => ({ useFeedStore: () => ({ addFeedEntry: vi.fn() }) }));
vi.mock('../../stores/friend', () => ({ useFriendStore: () => mocks.friendStore }));
vi.mock('../../stores/group', () => ({ useGroupStore: () => ({ groupDialog: { id: 'none' } }) }));
vi.mock('../../stores/instance', () => ({ useInstanceStore: () => ({}) }));
vi.mock('../../stores/modal', () => ({ useModalStore: () => ({}) }));
vi.mock('../../stores/notification', () => ({
    useNotificationStore: () => ({
        queueFeedNoty: mocks.queueFeedNoty,
        queueFriendLogNoty: mocks.queueFriendLogNoty,
        notificationTable: { data: [] }
    })
}));
vi.mock('../../stores/settings/appearance', () => ({ useAppearanceSettingsStore: () => ({}) }));
vi.mock('../../stores/sharedFeed', () => ({ useSharedFeedStore: () => ({ addEntry: vi.fn() }) }));
vi.mock('../../stores/ui', () => ({ useUiStore: () => ({ notifyMenu: vi.fn() }) }));
vi.mock('../../stores/user', () => ({ useUserStore: () => mocks.userStore }));
vi.mock('../../stores/world', () => ({ useWorldStore: () => ({ worldDialog: { id: 'none' } }) }));
vi.mock('pinia', () => ({ storeToRefs: () => ({ friendLogTable: mocks.friendLogTable }) }));

import { setResyncing, withResync } from '../../shared/utils/resyncState';
import { runPendingOfflineTickFlow, runUpdateFriendFlow } from '../friendPresenceCoordinator';
import { addFriendship } from '../friendRelationshipCoordinator';
import { runHandleUserUpdateFlow } from '../userEventCoordinator';

const ID = 'usr_a';
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function answerLookups() {
    await settle();
    mocks.answer.splice(0).forEach((answer) => answer());
    await settle();
}

const move = () => runHandleUserUpdateFlow({ id: ID, displayName: 'A' }, { location: ['wrld_b:1', 'wrld_a:1', 1000] });

function setFriend(state, location) {
    const ref = { id: ID, displayName: 'A', state: 'online', location, $location_at: 0, $lastFetch: Infinity };
    const ctx = { id: ID, name: 'A', state, ref };
    mocks.friendStore = {
        friends: new Map([[ID, ctx]]),
        friendLog: new Map(),
        localFavoriteFriends: new Set(),
        pendingOfflineMap: new Map(),
        pendingOfflineDelay: 170_000,
        state: { friendNumber: 1 },
        addFriend: vi.fn(),
        updateOnlineFriendCounter: vi.fn(),
        reindexSortedFriend: vi.fn()
    };
    mocks.userStore = {
        currentUser: { id: 'usr_me' },
        cachedUsers: new Map([[ID, ref]]),
        state: { instancePlayerCount: new Map() },
        userDialog: { visible: false, $location: { tag: 'none' } },
        applyUserDialogLocation: vi.fn(),
        checkNote: vi.fn()
    };
}

describe('alerts for changes applied while muted', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.answer.length = 0;
        setResyncing(false);
        setFriend('online', 'wrld_b:1');
    });

    test('a move raises its alert, but not one applied during a mute that ended before the world name came', async () => {
        void move();
        await answerLookups();
        expect(mocks.queueFeedNoty).toHaveBeenCalledOnce();

        await withResync(() => {
            void move();
        });
        await answerLookups();
        expect(mocks.queueFeedNoty).toHaveBeenCalledOnce();
    });

    test('a friend coming online during a mute raises no alert', async () => {
        setFriend('offline', 'wrld_b:1');
        await withResync(() => {
            void runUpdateFriendFlow(ID, 'online');
        });
        await answerLookups();
        expect(mocks.friendStore.friends.get(ID).state).toBe('online');
        expect(mocks.queueFeedNoty).not.toHaveBeenCalled();

        setFriend('offline', 'wrld_b:1');
        void runUpdateFriendFlow(ID, 'online');
        await answerLookups();
        expect(mocks.queueFeedNoty).toHaveBeenCalledOnce();
    });

    test('a friend who went offline during a mute raises no alert when the offline delay ends', async () => {
        await withResync(() => runUpdateFriendFlow(ID, 'offline', { now: () => 0 }));
        void runPendingOfflineTickFlow({ now: () => 170_000 });
        await answerLookups();
        expect(mocks.friendStore.friends.get(ID).state).toBe('offline');
        expect(mocks.queueFeedNoty).not.toHaveBeenCalled();

        setFriend('online', 'wrld_b:1');
        await runUpdateFriendFlow(ID, 'offline', { now: () => 0 });
        void runPendingOfflineTickFlow({ now: () => 170_000 });
        await answerLookups();
        expect(mocks.queueFeedNoty).toHaveBeenCalledOnce();
    });

    test('a friend added during a mute raises no alert once VRChat confirms it', async () => {
        const status = { params: { userId: ID, currentUserId: 'usr_me' }, json: { isFriend: true } };
        mocks.getFriendStatus.mockImplementation(async () => status);
        await withResync(() => addFriendship(ID));
        await settle();
        expect(mocks.friendStore.friendLog.has(ID)).toBe(true);
        expect(mocks.queueFriendLogNoty).not.toHaveBeenCalled();

        mocks.friendStore.friendLog.clear();
        addFriendship(ID);
        await settle();
        expect(mocks.queueFriendLogNoty).toHaveBeenCalledOnce();
    });
});

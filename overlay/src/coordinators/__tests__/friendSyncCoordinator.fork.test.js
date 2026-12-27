import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ onlineOffline: vi.fn(), location: vi.fn() }));

vi.mock('../../services/database', () => ({
    database: { getLatestOnlineOfflineForUsers: db.onlineOffline, getLatestLocationForUsers: db.location }
}));
vi.mock('../../services/config', () => ({ default: {} }));
vi.mock('../../services/websocket', () => ({ reconnectWebSocket: vi.fn() }));
vi.mock('../../stores/auth', () => ({ useAuthStore: vi.fn() }));
vi.mock('../../stores/friend', () => ({ useFriendStore: vi.fn() }));
vi.mock('../../stores/updateLoop', () => ({ useUpdateLoopStore: vi.fn() }));
vi.mock('../../stores/user', () => ({ useUserStore: vi.fn() }));
vi.mock('../memoCoordinator', () => ({ migrateMemos: vi.fn() }));
vi.mock('../searchIndexCoordinator', () => ({ syncFriendSearchIndex: vi.fn() }));
vi.mock('../userCoordinator', () => ({ getCurrentUser: vi.fn() }));

const { seedFriendOnlineSince } = await import('../friendSyncCoordinator');

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 20, 12);
const HERE = 'wrld_1:1';
const rowAt = (ms, fields) => new Map([['usr_f', { created_at: new Date(ms).toJSON(), ...fields }]]);

/** @returns {any} */
const friend = (since) => ({ state: 'online', location: HERE, $online_for: since, $location_at: since });
const seed = (ref) =>
    seedFriendOnlineSince(/** @type {any} */ ({ friends: new Map([['usr_f', { id: 'usr_f', ref }]]) }));

beforeEach(() => {
    db.onlineOffline.mockResolvedValue(rowAt(NOW - HOUR, { type: 'Online' }));
    db.location.mockResolvedValue(rowAt(NOW - HOUR, { location: HERE }));
});

describe('since when a friend is online and in their instance', () => {
    it.each([
        ['loaded just now', NOW],
        ['held from before they left and came back', NOW - 5 * HOUR]
    ])('is the newest feed row for a time %s', async (_name, held) => {
        const ref = friend(held);
        await seed(ref);
        expect(ref).toMatchObject({ $online_for: NOW - HOUR, $location_at: NOW - HOUR });
    });

    it('is left alone when they came online while the feed was read', async () => {
        const ref = friend(NOW - 5 * HOUR);
        db.onlineOffline.mockImplementation(async () => {
            ref.$online_for = NOW;
            return rowAt(NOW - HOUR, { type: 'Online' });
        });
        db.location.mockImplementation(async () => {
            ref.$location_at = NOW;
            return rowAt(NOW - HOUR, { location: HERE });
        });
        await seed(ref);
        expect(ref).toMatchObject({ $online_for: NOW, $location_at: NOW });
    });
});

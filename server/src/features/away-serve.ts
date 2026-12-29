/**
 * Runs the "While you were away" summary (`away-summary.ts`) on `serve`'s own stores: who is signed in, whether
 * VRChat's events arrive, who is a friend and a favourite, which friend requests wait, and the shared settings.
 */
import { watch } from 'vue';

import sqliteService from '../../../vrcx-patched/src/services/sqlite.js';
import { dbVars } from '../../../vrcx-patched/src/services/database/index.js';
import { watchState } from '../../../vrcx-patched/src/services/watchState.js';
import { wsState } from '../../../vrcx-patched/src/services/websocket.js';
import {
    awaySummaryHours,
    useAwaySummarySettingsStore
} from '../../../vrcx-patched/src/stores/settings/awaySummary.js';
import type { DatabaseHandle } from '../db/database.ts';
import { log } from '../log.ts';
import { createAwaySummary, installAwaySummary } from './away-summary.ts';

type Stores = Record<'user' | 'friend' | 'favorite' | 'notification' | 'game' | 'appearanceSettings', any>;

let stopWatching: (() => void) | null = null;

/** Starts it before anything signs in, so the outage the restart was ends when VRChat is there again. */
export async function startAwaySummary(stores: Stores, handle: Pick<DatabaseHandle, 'configRepository'>) {
    const settings = useAwaySummarySettingsStore();
    const { user, friend, favorite, notification, game, appearanceSettings } = stores;

    const friendRequests = () =>
        notification.notificationTable.data
            .filter((row: any) => row.type === 'friendRequest' && !row.$isExpired)
            .map((row: any) => ({
                userId: row.senderUserId,
                name: row.senderUsername ?? '',
                at: Date.parse(row.created_at ?? row.createdAt)
            }));

    const summary = createAwaySummary({
        config: handle.configRepository,
        sources: {
            execute: (onRow, sql, args) => sqliteService.execute(onRow, sql, args),
            prefix: () => dbVars.userPrefix,
            friendName: (userId) => (friend.friends.has(userId) ? (friend.friends.get(userId).name ?? '') : null),
            isFavorite: (userId) =>
                favorite.getCachedFavoritesByObjectId(userId) !== undefined || favorite.isInAnyLocalFriendGroup(userId),
            friendRequests,
            hideUnfriends: () => appearanceSettings.hideUnfriends
        },
        enabled: () => settings.enabled,
        hours: () => awaySummaryHours(settings.hours)
    });
    await summary.load();
    await installAwaySummary(summary);

    const stops = [
        watch(
            // Its friends too: until they are loaded nobody is known to be one.
            () => (watchState.isLoggedIn && watchState.isFriendsLoaded ? (user.currentUser?.id ?? null) : null),
            (userId) => summary.setAccount(userId),
            { immediate: true }
        ),
        watch(
            () => watchState.isLoggedIn && watchState.isFriendsLoaded && wsState.connected,
            (connected) => summary.setConnected(connected),
            { immediate: true }
        ),
        watch(
            // `online` is in a world, on any platform; the website and VRCX itself are `active`.
            () => game.isGameRunning || user.currentUser?.state === 'online',
            (playing) => summary.setPlaying(playing),
            { immediate: true }
        ),
        watch(
            () => [
                settings.enabled,
                appearanceSettings.hideUnfriends,
                friendRequests()
                    .map(({ userId }: { userId: string }) => userId)
                    .join()
            ],
            () => summary.changed()
        )
    ];
    stopWatching = () => stops.forEach((stop) => stop());
}

/** Before the server closes the event stream itself, which would look like VRChat going away. */
export async function stopAwaySummary(): Promise<void> {
    stopWatching?.();
    stopWatching = null;
    await installAwaySummary(null).catch((err) => log.warn('Could not store when the server stopped', { err }));
}

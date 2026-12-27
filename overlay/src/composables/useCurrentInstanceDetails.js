import { computed, onActivated, onDeactivated, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useIntervalFn, useNow } from '@vueuse/core';

import { instanceRequest, queryRequest } from '../api';
import { orderPlayers, useCurrentInstanceStore } from '../stores/currentInstance';
import { parseLocation, timeToText } from '../shared/utils';
import { useFriendStore, useUserStore } from '../stores';

/**
 * Fork-owned: what the Current Instance page shows, from the published snapshot.
 */
export function useCurrentInstanceDetails() {
    const { snapshot } = storeToRefs(useCurrentInstanceStore());
    const { cachedUsers, currentUser } = storeToRefs(useUserStore());
    const { friends } = storeToRefs(useFriendStore());

    const L = computed(() => parseLocation(snapshot.value?.location ?? ''));

    // MainLayout keeps visited views alive (KeepAlive), so a hidden view is
    // still mounted and its watchers still run. Everything that talks to the
    // API waits for the tab to actually be looked at. Joins and leaves are
    // tracked regardless, by `stores/currentInstance.js`, and cost no requests.
    const active = ref(true);
    onActivated(() => {
        active.value = true;
    });
    onDeactivated(() => {
        active.value = false;
    });

    // Same role as `userDialog.instance.ref`: the instance's capacity, platform
    // counts, languages, owner and world. Fetched once per location, the first
    // time the tab is shown for it, and again from the pill's refresh button;
    // kept as the last result if VRChat can't answer (a closed instance after
    // the game exited).
    const instance = ref({});
    let fetchedFor = '';
    async function refreshInstance() {
        const location = L.value;
        if (!location.isRealInstance) {
            return;
        }
        try {
            const args = await instanceRequest.getInstance({
                worldId: location.worldId,
                instanceId: location.instanceId
            });
            // Ignore an answer for a location we've since left.
            if (L.value.tag !== location.tag) {
                return;
            }
            instance.value = { ...args.ref };
            // `applyInstance` fills the world in asynchronously, after this
            // copy is taken, so ask for it directly if it's still incomplete.
            if (args.ref.world?.id && !args.ref.world.thumbnailImageUrl) {
                const world = await queryRequest.fetch('world', { worldId: args.ref.world.id });
                if (L.value.tag === location.tag && world?.ref) {
                    instance.value = { ...instance.value, world: world.ref };
                }
            }
        } catch {
            // keep whatever we already have
        }
    }
    function loadInstanceIfNeeded() {
        if (active.value && fetchedFor !== L.value.tag) {
            fetchedFor = L.value.tag;
            refreshInstance();
        }
    }
    watch(
        () => snapshot.value?.location,
        () => {
            // A new instance: drop the old one's details at once (the header
            // falls back to the snapshot's own world name), fetch when shown.
            instance.value = {};
            fetchedFor = '';
            loadInstanceIfNeeded();
        },
        { immediate: true }
    );
    watch(active, loadInstanceIfNeeded);

    const now = useNow({ scheduler: (cb) => useIntervalFn(cb, 10_000) });
    const lastSeen = computed(() =>
        // The snapshot may be newer than the last tick.
        snapshot.value?.updatedAt ? timeToText(Math.max(0, now.value.getTime() - snapshot.value.updatedAt)) : ''
    );

    // The creator, as the profile works it out: the instance owner when it's a
    // person (not a group).
    const creatorId = computed(() => {
        const ownerId = instance.value.ownerId;
        return L.value.userId || (ownerId && !ownerId.startsWith('grp_') ? ownerId : '');
    });
    const creator = computed(() => (creatorId.value ? (cachedUsers.value.get(creatorId.value) ?? null) : null));
    const cardLocation = computed(() => ({
        ...L.value,
        userId: creatorId.value,
        user: creator.value ?? undefined
    }));
    watch(
        [creatorId, active],
        ([id, isActive]) => {
            if (isActive && id && !cachedUsers.value.has(id)) {
                queryRequest.fetch('user', { userId: id }).catch(() => {});
            }
        },
        { immediate: true }
    );

    // Every player, not only friends, in the shape InstanceUserList takes: a
    // user object with the join time as `$location_at`. A player this client has
    // never held is a bare object until its profile loads (see `loadUser`).
    // `$frozenAt` is when their time stopped: they left, or we did.
    const users = computed(() => {
        const current = snapshot.value;
        const rows = (current?.players ?? []).map((player) => ({
            leftTime: player.leftTime,
            user: {
                ...(cachedUsers.value.get(player.userId) ?? { displayName: player.displayName }),
                id: player.userId,
                $location_at: player.joinTime,
                $frozenAt: player.leftTime || (current.gameRunning ? 0 : current.updatedAt)
            }
        }));
        return orderPlayers(rows).map((row) => row.user);
    });

    // The pill counts and lists who is in the instance, not who has left it.
    const presentPlayers = computed(() => (snapshot.value?.players ?? []).filter((p) => !p.leftTime));
    const barPlayers = computed(() => (snapshot.value ? presentPlayers.value : null));
    const friendCount = computed(
        () =>
            presentPlayers.value.filter((p) => p.userId !== currentUser.value.id && friends.value.has(p.userId)).length
    );

    // A player this client has never held is shown from the snapshot at once
    // (name and join time); the full profile is requested lazily, when the
    // tile scrolls into view. The `user` query asks the server's persistent
    // cache first and only then VRChat, and VRChat calls are rate limited
    // (src/api/userCache.ts), so a 60-person instance can't burst the API.
    const requested = new Set();
    function loadUser(userId) {
        if (!active.value || cachedUsers.value.has(userId) || requested.has(userId)) {
            return;
        }
        requested.add(userId);
        queryRequest.fetch('user', { userId }).catch(() => {
            // leave the snapshot's own display name in place
        });
    }

    return {
        snapshot,
        currentUser,
        friends,
        instance,
        refreshInstance,
        lastSeen,
        cardLocation,
        users,
        barPlayers,
        friendCount,
        loadUser
    };
}

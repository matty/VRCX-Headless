<template>
    <section
        v-if="rooms.length"
        :aria-label="t('new_ui.feed.rooms')"
        class="grid shrink-0 auto-cols-[minmax(230px,1fr)] grid-flow-col overflow-x-auto border-b border-border">
        <article
            v-for="room in rooms"
            :key="room.location"
            class="flex min-w-0 flex-col border-r border-border last:border-r-0">
            <button
                type="button"
                class="block w-full cursor-pointer text-left"
                :aria-label="t('new_ui.feed.open_world', { world: room.worldName })"
                @click="showWorldDialog(room.location)">
                <WorldCover :world-id="room.worldId" class="h-28 max-md:h-20" />
            </button>
            <div class="flex min-h-14 items-center gap-2 px-3 py-2">
                <div class="min-w-0 flex-1">
                    <div class="truncate text-sm font-semibold" :title="room.worldName">{{ room.worldName }}</div>
                    <div class="truncate text-xs text-muted-foreground">{{ room.accessType }}</div>
                </div>
                <span v-if="room.isHere" class="shrink-0 text-xs font-semibold text-primary">
                    {{ t('new_ui.feed.you_are_here') }}
                </span>
                <Button v-else-if="room.canJoin" size="sm" variant="secondary" @click="join(room.location)">
                    {{ canOpenInstanceInGame ? t('new_ui.feed.join') : t('new_ui.feed.invite_me') }}
                </Button>
            </div>
            <ul class="flex items-center gap-1 px-3 pb-3">
                <li v-for="friend in room.shown" :key="friend.id" class="size-8">
                    <button
                        type="button"
                        class="block size-8 cursor-pointer"
                        :title="friend.ref.displayName"
                        :aria-label="friend.ref.displayName"
                        @click="showUserDialog(friend.id)">
                        <UserPicture :user="friend.ref" class="size-8" />
                    </button>
                </li>
                <li v-if="room.friends.length > room.shown.length" class="pl-1 text-xs text-muted-foreground">
                    +{{ room.friends.length - room.shown.length }}
                </li>
            </ul>
        </article>
    </section>
</template>

<script setup>
    /** Where your friends are, one panel per instance, above the Feed. */
    import { computed } from 'vue';
    import { storeToRefs } from 'pinia';
    import { toast } from 'vue-sonner';
    import { useI18n } from 'vue-i18n';

    import {
        useFriendStore,
        useInstanceStore,
        useInviteStore,
        useLaunchStore,
        useLocationStore,
        useWorldStore
    } from '../../stores';
    import { parseLocation, translateAccessType } from '../../shared/utils';
    import { Button } from '../../components/ui/button';
    import { accessTypeLocaleKeyMap } from '../../shared/constants';
    import { groupFriendRooms } from '../friendRooms';
    import { instanceRequest } from '../../api';
    import { showUserDialog } from '../../coordinators/userCoordinator';
    import { showWorldDialog } from '../../coordinators/worldCoordinator';
    import { useInviteChecks } from '../../composables/useInviteChecks';

    import UserPicture from './UserPicture.vue';
    import WorldCover from './WorldCover.vue';

    const MAX_ROOMS = 8;
    const MAX_PICTURES = 5;

    const { t } = useI18n();
    const { friends } = storeToRefs(useFriendStore());
    const { lastLocation } = storeToRefs(useLocationStore());
    const { canOpenInstanceInGame } = storeToRefs(useInviteStore());
    const { cachedWorlds } = useWorldStore();
    const { cachedInstances } = useInstanceStore();
    const { checkCanInviteSelf } = useInviteChecks();
    const launchStore = useLaunchStore();

    const rooms = computed(() =>
        groupFriendRooms(friends.value.values(), lastLocation.value)
            .slice(0, MAX_ROOMS)
            .map((room) => {
                const L = parseLocation(room.location);
                return {
                    ...room,
                    shown: room.friends.slice(0, MAX_PICTURES),
                    worldId: L.worldId,
                    worldName:
                        cachedWorlds.get(L.worldId)?.name ||
                        cachedInstances.get(room.location)?.world?.name ||
                        room.friends.find((friend) => friend.ref.$location?.worldName)?.ref.$location.worldName ||
                        t('new_ui.feed.unnamed_world'),
                    accessType: translateAccessType(L.accessTypeName, t, accessTypeLocaleKeyMap),
                    canJoin: !room.isHere && checkCanInviteSelf(room.location)
                };
            })
    );

    // As upstream's InstanceActionBar does it: into the running game where that works, else an invite to yourself.
    async function join(location) {
        const L = parseLocation(location);
        if (canOpenInstanceInGame.value) {
            launchStore.tryOpenInstanceInVrc(L.tag, L.shortName);
            return;
        }
        await instanceRequest.selfInvite({
            instanceId: L.instanceId,
            worldId: L.worldId,
            shortName: L.shortName
        });
        toast.success(t('message.invite.self_sent'));
    }
</script>

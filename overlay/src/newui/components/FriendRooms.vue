<template>
    <section
        v-if="rooms.length"
        :aria-label="t('new_ui.feed.rooms')"
        class="grid shrink-0 auto-cols-[minmax(230px,1fr)] grid-flow-col gap-3 overflow-x-auto px-4 pt-2 max-md:px-3">
        <article
            v-for="room in rooms"
            :key="room.location"
            class="flex min-w-0 flex-col overflow-hidden rounded-[6px] bg-card">
            <RoomHeading :room="room" />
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
    import { useI18n } from 'vue-i18n';

    import { useFriendStore, useLocationStore } from '../../stores';
    import { groupFriendRooms } from '../friendRooms';
    import { showUserDialog } from '../../coordinators/userCoordinator';
    import { useRooms } from '../useRooms';

    import RoomHeading from './RoomHeading.vue';
    import UserPicture from './UserPicture.vue';

    const MAX_ROOMS = 8;
    const MAX_PICTURES = 5;

    const { t } = useI18n();
    const { friends } = storeToRefs(useFriendStore());
    const { lastLocation } = storeToRefs(useLocationStore());
    const { describeRoom } = useRooms();

    const rooms = computed(() =>
        groupFriendRooms(friends.value.values(), lastLocation.value)
            .slice(0, MAX_ROOMS)
            .map((room) => ({ ...describeRoom(room), shown: room.friends.slice(0, MAX_PICTURES) }))
    );
</script>

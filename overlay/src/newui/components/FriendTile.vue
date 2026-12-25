<template>
    <UserContextMenu :user-id="friend.id" :state="friend.state" :location="friend.ref.location">
        <button
            type="button"
            class="flex min-h-13 w-full min-w-0 cursor-pointer items-center gap-3 border-t border-border px-3 py-1.5 text-left hover:bg-accent"
            @click="showUserDialog(friend.id)">
            <UserPicture :user="friend.ref" :pending-offline="friend.pendingOffline" class="size-9" />
            <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-semibold" :style="readableNameStyle(friend.ref.$userColour)">
                    {{ friend.ref.displayName || friend.name }}
                    <template v-if="!hideNicknames && friend.$nickName">({{ friend.$nickName }})</template>
                </span>
                <span class="block h-4 truncate text-xs text-muted-foreground">
                    <Location
                        v-if="isTraveling"
                        :location="friend.ref.location"
                        :traveling="friend.ref.travelingToLocation"
                        :link="false" />
                    <template v-else>{{ friend.ref.statusDescription }}</template>
                </span>
            </span>
            <Timer
                v-if="showTime && friend.ref.$location_at"
                class="shrink-0 text-xs text-muted-foreground tabular-nums"
                :epoch="friend.ref.$location_at" />
        </button>
    </UserContextMenu>
</template>

<script setup>
    /** A friend in Friends Locations: upstream's context menu, and the profile on a click. */
    import { computed } from 'vue';
    import { storeToRefs } from 'pinia';

    import { readableNameStyle } from '../nameColour';
    import { showUserDialog } from '../../coordinators/userCoordinator';
    import { useAppearanceSettingsStore } from '../../stores';

    import Location from '../../components/Location.vue';
    import Timer from '../../components/Timer.vue';
    import UserContextMenu from '../../components/UserContextMenu.vue';
    import UserPicture from './UserPicture.vue';

    const props = defineProps({
        /** The friend store's entry. */
        friend: { type: Object, required: true },
        /** How long they have been where they are. */
        showTime: { type: Boolean, default: false }
    });

    const { hideNicknames } = storeToRefs(useAppearanceSettingsStore());
    const isTraveling = computed(() => props.friend.state === 'online' && props.friend.ref.location === 'traveling');
</script>

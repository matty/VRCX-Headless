<template>
    <button
        v-if="isNewUi && room"
        type="button"
        class="nav-room"
        :data-size="isCollapsed ? 'icon' : isInGame ? 'full' : 'row'"
        :title="isCollapsed ? room.worldName : undefined"
        :aria-label="[room.worldName, detail].join(', ')"
        :aria-current="isOpen ? 'page' : undefined"
        @click="router.push({ name: 'current-instance' })">
        <WorldCover :world-id="room.worldId" class="nav-room__picture" />
        <span v-if="!isCollapsed" class="nav-room__text">
            <span class="nav-room__name" :title="room.worldName">{{ room.worldName }}</span>
            <span class="nav-room__detail">{{ detail }}</span>
        </span>
    </button>
</template>

<script setup>
    /**
     * The instance you are in, at the top of the menu, and the way to its page. Out of the game it shrinks to the
     * last one you were in.
     */
    import { computed } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';

    import { useFriendStore, useInstanceStore, useUserStore, useWorldStore } from '../../stores';
    import { isNewUi } from '../newUi';
    import { useCurrentInstanceStore } from '../../stores/currentInstance';
    import { useRooms } from '../useRooms';

    import WorldCover from './WorldCover.vue';

    defineProps({
        isCollapsed: { type: Boolean, default: false }
    });

    const { t } = useI18n();
    const router = useRouter();
    const { snapshot } = storeToRefs(useCurrentInstanceStore());
    const { friends } = storeToRefs(useFriendStore());
    const { currentUser } = storeToRefs(useUserStore());
    const { cachedInstances } = useInstanceStore();
    const { cachedWorlds } = useWorldStore();
    const { describeRoom } = useRooms();

    const isOpen = computed(() => router.currentRoute.value.name === 'current-instance');
    const isInGame = computed(() => snapshot.value?.gameRunning === true);
    const room = computed(() => {
        if (!snapshot.value) {
            return null;
        }
        const { location, worldName } = snapshot.value;
        const described = describeRoom({ location, friends: [], isHere: true });
        return { ...described, worldName: worldName || described.worldName };
    });
    const detail = computed(() => {
        if (!isInGame.value) {
            return t('new_ui.menu.last_instance');
        }
        const { location, players } = snapshot.value;
        const present = players.filter((player) => !player.leftTime);
        // No request for the number: what this client already holds, or how many people alone.
        const capacity = cachedInstances.get(location)?.capacity || cachedWorlds.get(room.value.worldId)?.capacity;
        const friendCount = present.filter(
            ({ userId }) => userId !== currentUser.value.id && friends.value.has(userId)
        ).length;
        return [
            room.value.accessType,
            capacity ? `${present.length}/${capacity}` : present.length,
            friendCount && t('new_ui.menu.friends', { count: friendCount }, friendCount)
        ]
            .filter(Boolean)
            .join(' · ');
    });
</script>

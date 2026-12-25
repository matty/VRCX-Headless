<template>
    <button v-if="parsed.worldId" type="button" class="notice-world" @click.stop="showWorldDialog(location)">
        <WorldCover :world-id="parsed.worldId" large class="notice-world__picture" />
        <span class="notice-world__text">
            <span class="notice-world__name">{{ worldName || room.worldName }}</span>
            <span class="notice-world__detail">{{ detail }}</span>
        </span>
    </button>
</template>

<script setup>
    /** Where an invite goes to, across the top of its card in the Notification Center. */
    import { computed } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { parseLocation } from '../../shared/utils';
    import { showWorldDialog } from '../../coordinators/worldCoordinator';
    import { useFriendStore, useInstanceStore } from '../../stores';
    import { useRooms } from '../useRooms';

    import WorldCover from './WorldCover.vue';

    const props = defineProps({
        location: { type: String, default: '' },
        worldName: { type: String, default: '' }
    });

    const { t } = useI18n();
    const { cachedInstances } = useInstanceStore();
    const friendStore = useFriendStore();
    const { describeRoom } = useRooms();

    const parsed = computed(() => parseLocation(props.location));
    const room = computed(() => describeRoom(props.location));
    const detail = computed(() => {
        // No request for the number: only if this client holds the instance.
        const people = cachedInstances.get(props.location)?.userCount;
        let friends = 0;
        for (const { ref } of friendStore.friends.values()) {
            if (parsed.value.isRealInstance && ref?.location === props.location) {
                friends += 1;
            }
        }
        return [
            room.value.accessType,
            people && t('new_ui.notifications.people', { count: people }, people),
            friends && t('new_ui.menu.friends', { count: friends }, friends)
        ]
            .filter(Boolean)
            .join(' · ');
    });
</script>

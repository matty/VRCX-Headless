<template>
    <span v-if="count" class="nav-count" :class="{ 'nav-count--new': page === 'notification' }">
        <span aria-hidden="true">{{ count > 99 ? '99+' : count }}</span>
        <span class="sr-only">{{ count }} {{ label }}</span>
    </span>
</template>

<script setup>
    /** Friends online, people in your instance, or notifications you haven't seen. */
    import { computed } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import { useFriendStore, useNotificationStore, useUiStore } from '../../stores';
    import { useCurrentInstanceStore } from '../../stores/currentInstance';

    const props = defineProps({
        page: { type: String, required: true }
    });

    const { t } = useI18n();
    const { onlineFriendCount } = storeToRefs(useFriendStore());
    const { unseenNotifications } = storeToRefs(useNotificationStore());
    const { notifiedMenus } = storeToRefs(useUiStore());
    const { snapshot } = storeToRefs(useCurrentInstanceStore());

    const count = computed(() => {
        switch (props.page) {
            case 'friends-locations':
                return onlineFriendCount.value;
            case 'player-list':
                return snapshot.value?.gameRunning
                    ? snapshot.value.players.filter((player) => !player.leftTime).length
                    : 0;
            case 'notification':
                // Opening the page or "Mark all as read" clears the menu's mark but leaves the bell's list.
                return notifiedMenus.value.includes('notification') ? unseenNotifications.value.length : 0;
            default:
                return 0;
        }
    });
    const label = computed(
        () =>
            ({
                'friends-locations': t('new_ui.menu.friends_online'),
                'player-list': t('new_ui.menu.people_here'),
                notification: t('new_ui.menu.unread')
            })[props.page]
    );
</script>

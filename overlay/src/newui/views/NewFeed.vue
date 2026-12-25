<template>
    <div class="flex h-full min-h-0 flex-col bg-background">
        <PageHeader
            :title="t('nav_tooltip.feed')"
            :detail="t('new_ui.feed.friends_online', { count: onlineFriendCount })" />
        <FriendRooms />
        <Feed class="new-ui-fill" />
    </div>
</template>

<script setup>
    /** Upstream's Feed, whole (its filters, columns and row details), under where your friends are now. */
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import { useFriendStore } from '../../stores';

    import Feed from '../../views/Feed/Feed.vue';
    import FriendRooms from '../components/FriendRooms.vue';
    import PageHeader from '../components/PageHeader.vue';

    const { t } = useI18n();
    const { onlineFriendCount } = storeToRefs(useFriendStore());
</script>

<template>
    <WorldCover v-if="worldId" :world-id="worldId" />
    <button v-else type="button" tabindex="-1" aria-hidden="true" @click.stop="showUserDialog(userId)">
        <img v-if="src && !failed" :src="src" alt="" loading="lazy" @error="failed = true" />
        <User v-else class="size-5 text-muted-foreground" />
    </button>
</template>

<script setup>
    /**
     * The picture of who a row is about, a friend's as this client holds it, or of the world. The name beside it is the
     * control a keyboard and a screen reader get.
     */
    import { computed, ref } from 'vue';
    import { User } from 'lucide-vue-next';

    import { showUserDialog } from '../../coordinators/userCoordinator';
    import { useFriendStore, useUserStore } from '../../stores';
    import { useUserDisplay } from '../../composables/useUserDisplay';

    import WorldCover from '../../newui/components/WorldCover.vue';

    const props = defineProps({
        userId: { type: String, default: '' },
        worldId: { type: String, default: '' }
    });

    const { friends } = useFriendStore();
    const { cachedUsers } = useUserStore();
    const { userImage } = useUserDisplay();

    const failed = ref(false);
    const src = computed(() => {
        const user = friends.get(props.userId)?.ref ?? cachedUsers.get(props.userId);
        return user ? userImage(user, true) : '';
    });
</script>

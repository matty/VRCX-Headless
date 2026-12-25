<template>
    <NavCountValue v-if="isNewUi && COUNTED.includes(page)" :page="page" />
</template>

<script setup>
    /** The number beside a page in the menu; not loaded with the switch off. */
    import { defineAsyncComponent } from 'vue';

    import { isNewUi } from '../newUi';

    const COUNTED = ['friends-locations', 'player-list', 'notification'];
    const NavCountValue = defineAsyncComponent(() => import('./NavCountValue.vue'));

    defineProps({
        /** The menu entry's key. */
        page: { type: String, default: '' }
    });
</script>

<template>
    <WorldCover v-if="isNewUi && worldId" :world-id="worldId" class="room-picture" />
</template>

<script setup>
    /** The world's picture beside an instance's name on upstream's pages; not loaded with the switch off. */
    import { computed, defineAsyncComponent, h } from 'vue';

    import { isNewUi } from '../newUi';
    import { parseLocation } from '../../shared/utils';

    /** Its box is there from the start: the heading would grow, and its words move aside, once the picture loads. */
    const WorldCover = defineAsyncComponent({
        loader: () => import('./WorldCover.vue'),
        delay: 0,
        loadingComponent: () => h('span', { class: 'block bg-muted' })
    });

    const props = defineProps({
        /** The instance's location tag. */
        location: { type: String, default: '' }
    });

    const worldId = computed(() => parseLocation(props.location).worldId);
</script>

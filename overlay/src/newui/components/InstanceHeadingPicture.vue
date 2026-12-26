<template>
    <span v-if="isNewUi && worldId" class="room-picture block bg-muted">
        <WorldCover :world-id="worldId" class="size-full" />
    </span>
</template>

<script setup>
    /**
     * The world's picture beside an instance's name on upstream's pages; not loaded with the switch off. Its box is
     * there before it loads: a heading that grows later makes a virtual list measure and build its rows again.
     */
    import { computed, defineAsyncComponent } from 'vue';

    import { isNewUi } from '../newUi';
    import { parseLocation } from '../../shared/utils';

    const WorldCover = defineAsyncComponent(() => import('./WorldCover.vue'));

    const props = defineProps({
        /** The instance's location tag. */
        location: { type: String, default: '' }
    });

    const worldId = computed(() => parseLocation(props.location).worldId);
</script>

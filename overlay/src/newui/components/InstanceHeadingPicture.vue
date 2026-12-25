<template>
    <WorldCover v-if="isNewUi && worldId" :world-id="worldId" class="h-12 w-16 shrink-0" />
</template>

<script setup>
    /** The world's picture beside an instance's name in upstream's Friends Locations; not loaded with the switch off. */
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

<template>
    <button
        type="button"
        class="new-ui-panel-heading"
        :data-kind="kind"
        :aria-expanded="expanded"
        :style="kind === 'favorite-group' ? undefined : padding">
        <ChevronDown
            class="transition-transform duration-200 ease-in-out"
            :class="{ '-rotate-90': !expanded }"
            aria-hidden="true" />
        <span class="new-ui-panel-heading__label" :title="kind === 'section' ? undefined : row.label">{{
            row.label
        }}</span>
        <span v-if="count !== null" class="new-ui-panel-heading__count">{{ count }}</span>
    </button>
</template>

<script setup>
    // A heading of the friends panel or its Groups tab, drawn from the row upstream builds for it.
    import { ChevronDown } from 'lucide-vue-next';
    import { computed } from 'vue';

    import { headingCount, headingKind } from '../panelHeading';

    const props = defineProps({
        row: { type: Object, required: true },
        // The row under it, which tells whether "Favorites" is showing its groups.
        next: { type: Object, default: undefined }
    });

    const kind = computed(() => headingKind(props.row));
    const count = computed(() => headingCount(props.row, props.next));
    const expanded = computed(() => props.row.expanded ?? !props.row.isCollapsed);
    const padding = computed(() => ({
        padding: props.row.headerPadding || undefined,
        paddingTop: props.row.headerPaddingTop || undefined
    }));
</script>

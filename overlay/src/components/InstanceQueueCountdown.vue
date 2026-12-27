<template>
    <span class="flex shrink-0 items-center gap-2">
        <svg viewBox="0 0 24 24" class="text-status-online size-6 -rotate-90" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="3" class="opacity-25" />
            <circle
                cx="12"
                cy="12"
                r="9"
                stroke="currentColor"
                stroke-width="3"
                pathLength="1"
                class="transition-[stroke-dasharray] duration-250 ease-linear"
                data-testid="queue-countdown-ring"
                :stroke-dasharray="`${share} 1`" />
        </svg>
        <span role="timer" class="text-xl font-bold tracking-tight tabular-nums">{{ text }}</span>
    </span>
</template>

<script setup>
    /** Fork: how long VRChat still holds the place, as a time and as a ring that empties. */
    import { computed } from 'vue';
    import { useIntervalFn, useNow } from '@vueuse/core';

    const props = defineProps({
        /** When the place became ready, and when it is lost, in ms. */
        from: { type: Number, required: true },
        until: { type: Number, required: true }
    });

    const now = useNow({ scheduler: (cb) => useIntervalFn(cb, 250) });
    const left = computed(() => Math.max(0, props.until - now.value.getTime()));
    const share = computed(() => Math.min(1, left.value / Math.max(1, props.until - props.from)));
    const text = computed(() => {
        const seconds = Math.ceil(left.value / 1000);
        return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    });
</script>

<template>
    <span role="timer" class="shrink-0 text-2xl font-bold max-sm:text-xl tabular-nums" data-testid="queue-countdown">{{
        text
    }}</span>
    <span
        class="pointer-events-none absolute inset-y-0 left-0 -z-10 bg-current/15 transition-[width] duration-250 ease-linear"
        aria-hidden="true"
        data-testid="queue-countdown-bar"
        :style="{ width: `${share * 100}%` }" />
</template>

<script setup>
    /** Fork: how long VRChat still holds the place, as a time and as a tint that drains from the banner. */
    import { computed } from 'vue';
    import { useNow } from '@vueuse/core';

    const props = defineProps({
        /** When the place became ready, and when it is lost, in ms. */
        from: { type: Number, required: true },
        until: { type: Number, required: true }
    });

    const now = useNow({ interval: 250 });
    const left = computed(() => Math.max(0, props.until - now.value.getTime()));
    const share = computed(() => Math.min(1, left.value / Math.max(1, props.until - props.from)));
    const text = computed(() => {
        const seconds = Math.ceil(left.value / 1000);
        return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    });
</script>

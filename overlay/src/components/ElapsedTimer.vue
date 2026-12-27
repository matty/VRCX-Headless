<template>
    <span>{{ text }}</span>
</template>
<script setup>
    import { computed } from 'vue';
    import { useIntervalFn, useNow } from '@vueuse/core';

    const props = defineProps({
        since: {
            type: Number,
            required: true
        }
    });

    const now = useNow({ scheduler: (cb) => useIntervalFn(cb, 1000) });
    const text = computed(() => {
        const total = Math.max(0, Math.floor((now.value.getTime() - props.since) / 1000));
        const minutes = Math.floor(total / 60);
        const seconds = String(total % 60).padStart(2, '0');
        return `${minutes}:${seconds}`;
    });
</script>

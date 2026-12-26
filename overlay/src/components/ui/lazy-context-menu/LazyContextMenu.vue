<template>
    <slot />
</template>

<script setup>
    /** Joins a trigger to its content: `request` holds the event that last asked for the menu. */
    import { provide, shallowRef } from 'vue';

    import { LAZY_CONTEXT_MENU } from './context';

    provide(LAZY_CONTEXT_MENU, { request: shallowRef(null) });
</script>

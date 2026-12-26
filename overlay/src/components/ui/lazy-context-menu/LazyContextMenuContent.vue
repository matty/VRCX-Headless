<template>
    <ContextMenu v-if="request">
        <ContextMenuTrigger as-child>
            <span ref="trigger" hidden></span>
        </ContextMenuTrigger>
        <ContextMenuContent v-bind="$attrs">
            <slot />
        </ContextMenuContent>
    </ContextMenu>
</template>

<script setup>
    /** The real menu, from the first request on. Each request is replayed on its own trigger, which places the menu. */
    import { inject, useTemplateRef, watch } from 'vue';

    import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '../context-menu';
    import { LAZY_CONTEXT_MENU } from './context';

    defineOptions({ inheritAttrs: false });

    const { request } = inject(LAZY_CONTEXT_MENU);
    const trigger = useTemplateRef('trigger');

    watch(
        request,
        ({ clientX, clientY }) => {
            trigger.value?.dispatchEvent(new MouseEvent('contextmenu', { clientX, clientY, cancelable: true }));
        },
        { flush: 'post' }
    );
</script>

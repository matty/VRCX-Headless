<template>
    <Slot
        data-slot="context-menu-trigger"
        :style="{ WebkitTouchCallout: 'none', pointerEvents: 'auto' }"
        @contextmenu="handleContextMenu"
        @pointerdown="handlePointerDown"
        @pointermove="cancelLongPress"
        @pointercancel="cancelLongPress"
        @pointerup="cancelLongPress">
        <slot />
    </Slot>
</template>

<script setup>
    /**
     * Listens on the element in its slot, as Reka's trigger does with `as-child`: a right click, or a long press
     * where the browser reports none (iOS). Of nested triggers, the innermost opens its menu.
     */
    import { inject, onBeforeUnmount } from 'vue';
    import { Slot } from 'reka-ui';

    import { LAZY_CONTEXT_MENU } from './context';

    defineProps({
        /** Always so here; declared for the call sites, which name it. */
        asChild: { type: Boolean, required: false }
    });

    /** Reka's `pressOpenDelay`. */
    const LONG_PRESS_MS = 700;

    const { request } = inject(LAZY_CONTEXT_MENU);
    let longPress;

    function cancelLongPress() {
        clearTimeout(longPress);
    }

    function open({ clientX, clientY }) {
        request.value = { clientX, clientY };
    }

    function handleContextMenu(event) {
        cancelLongPress();
        if (event.defaultPrevented) {
            return;
        }
        event.preventDefault();
        open(event);
    }

    function handlePointerDown(event) {
        cancelLongPress();
        if (event.pointerType === 'mouse' || event.lazyContextMenuClaimed) {
            return;
        }
        event.lazyContextMenuClaimed = true;
        longPress = setTimeout(open, LONG_PRESS_MS, event);
    }

    onBeforeUnmount(cancelLongPress);
</script>

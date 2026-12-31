<template>
    <section
        ref="root"
        :aria-label="t('new_ui.popups.label')"
        aria-live="polite"
        class="popups"
        @pointerover="onPointerOver"
        @pointerleave="onPointerLeave"
        @focusin.stop="onFocusIn"
        @focusout="onFocusOut"
        @pointerdown.stop
        @keydown.esc="onEscape">
        <div
            v-for="position in POSITIONS"
            :key="position"
            class="popups__edge"
            :data-y-position="position.split('-')[0]"
            :data-x-position="position.split('-')[1]">
            <TransitionGroup name="popup">
                <NotificationCard
                    v-for="card in groupAt(position)?.shown ?? []"
                    :key="card.key"
                    :card="card"
                    :details="describe(card)"
                    :paused="stack.state.paused"
                    :open="opened.has(card.key)"
                    class="popup"
                    @touch="onTouch"
                    @close="close(card)"
                    @done="finish(card)" />
                <div
                    v-if="groupAt(position)?.waiting"
                    key="waiting"
                    class="popup w-fit self-center rounded-[12px] border bg-popover px-3 py-1 text-xs font-medium text-popover-foreground tabular-nums">
                    {{ t('new_ui.popups.waiting', { count: groupAt(position).waiting }) }}
                </div>
            </TransitionGroup>
        </div>
        <BoopStage />
    </section>
</template>

<script setup>
    /**
     * The New UI's pop-up notifications, in place of vue-sonner's `<Toaster>`. Which cards are up and for how long is
     * `notificationStack.js`; what each says is `useNotificationDetails.js`.
     */
    import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
    import { toast, useVueSonner } from 'vue-sonner';
    import { useDocumentVisibility, useEventListener, useIntervalFn } from '@vueuse/core';
    import { useI18n } from 'vue-i18n';

    import { createNotificationStack } from '../notificationStack';
    import { useNotificationDetails } from '../useNotificationDetails';

    import BoopStage from './BoopStage.vue';
    import NotificationCard from './NotificationCard.vue';

    const POSITIONS = ['top-center', 'top-left', 'top-right', 'bottom-center', 'bottom-left', 'bottom-right'];
    const TICK_MS = 100;

    const props = defineProps({
        position: { type: String, default: 'top-center' }
    });

    const { t } = useI18n();
    const { describe, remember } = useNotificationDetails();

    const stack = createNotificationStack({
        dismiss: (id) => toast.dismiss(id),
        defaultPosition: props.position
    });
    const groups = computed(() => new Map(stack.groups().map((group) => [group.position, group])));
    const groupAt = (position) => groups.value.get(position);

    // vue-sonner's own list, which also has what was raised before this was on screen. `activeToasts` says when to look
    // again, and is the only one that knows of a `toast.dismiss()` that closes everything.
    const { activeToasts } = useVueSonner();
    let active = new Set();
    const closed = new Set();
    function takeToasts() {
        const current = new Set(activeToasts.value.map((item) => item.id));
        for (const id of active) {
            if (!current.has(id)) {
                closed.add(id);
            }
        }
        for (const id of current) {
            closed.delete(id);
        }
        active = current;
        stack.sync(
            toast
                .getToasts()
                .filter((item) => !closed.has(item.id))
                .toReversed()
        );
        for (const card of stack.state.cards) {
            remember(card.toast);
        }
    }
    watch(activeToasts, takeToasts, { immediate: true });

    // Reading a card holds the time of all of them: the one under the pointer must not move or go.
    const root = ref(/** @type {HTMLElement | null} */ (null));
    const visibility = useDocumentVisibility();
    const hovered = ref(false);
    const focused = ref(false);
    const touched = ref(false);
    /** Cards showing their details; one stays open until the pointer has left them all, so nothing jumps under it. */
    const opened = ref(/** @type {Set<string>} */ (new Set()));

    const isRead = computed(() => hovered.value || focused.value || touched.value);
    watch(
        () => isRead.value || visibility.value === 'hidden',
        (paused) => stack.setPaused(paused),
        { immediate: true }
    );
    watch(isRead, (reading) => {
        if (!reading) {
            opened.value = new Set();
        }
    });

    function openCardAt(target) {
        const key = target instanceof Element ? target.closest('[data-popup]')?.getAttribute('data-popup') : null;
        if (key && !opened.value.has(key)) {
            opened.value = new Set([...opened.value, key]);
        }
    }

    function onPointerOver(event) {
        if (event.pointerType === 'touch') {
            return;
        }
        hovered.value = true;
        openCardAt(event.target);
    }

    function onPointerLeave(event) {
        if (event.pointerType !== 'touch') {
            hovered.value = false;
        }
    }

    function onFocusIn(event) {
        // Not for a click, which leaves its focus behind when the pointer goes.
        if (event.target.matches(':focus-visible')) {
            focused.value = true;
            openCardAt(event.target);
        }
    }

    function onFocusOut(event) {
        if (!root.value?.contains(event.relatedTarget)) {
            focused.value = false;
        }
    }

    function onEscape(event) {
        event.stopPropagation();
        event.target.blur();
    }

    /** A tap opens a card and holds it; the next one, there or elsewhere, lets go. */
    function onTouch(key) {
        if (touched.value && opened.value.has(key)) {
            touched.value = false;
            return;
        }
        touched.value = true;
        opened.value = new Set([key]);
    }
    useEventListener(document, 'pointerdown', () => {
        touched.value = false;
    });

    // As vue-sonner has it: Alt+T goes to the newest one, also from inside a dialog.
    useEventListener(document, 'keydown', (event) => {
        if (event.altKey && event.code === 'KeyT') {
            root.value?.querySelector('button')?.focus();
        }
    });

    function afterClosing() {
        // An element that goes takes its focus and its pointer along without a word.
        if (focused.value) {
            nextTick(() => {
                const next = root.value?.querySelector('[data-popup]:not(.popup-leave-active) button');
                if (next) {
                    next.focus({ focusVisible: true });
                } else {
                    focused.value = false;
                }
            });
        }
        if (stack.state.cards.length === 0) {
            hovered.value = false;
            touched.value = false;
        }
    }

    function close(card) {
        stack.close(card);
        afterClosing();
    }

    /** One of its buttons was used. */
    function finish(card) {
        stack.remove(card);
        afterClosing();
    }

    let last = Date.now();
    const clock = useIntervalFn(
        () => {
            const now = Date.now();
            // A machine that slept, or a throttled window, does not count as time to read.
            stack.tick(Math.min(now - last, 1000));
            last = now;
        },
        TICK_MS,
        { immediate: false }
    );
    watch(
        () => stack.state.cards.length > 0 && !stack.state.paused,
        (running) => {
            last = Date.now();
            if (running) {
                clock.resume();
            } else {
                clock.pause();
            }
        }
    );
    watch(
        () => stack.state.cards.length,
        (count) => {
            if (count === 0) {
                hovered.value = false;
                touched.value = false;
            }
        }
    );

    onMounted(() => {
        if (stack.state.cards.length > 0 && !stack.state.paused) {
            clock.resume();
        }
    });
    onBeforeUnmount(() => clock.pause());
</script>

<style scoped>
    /* Over everything, dialogs included, as vue-sonner's are. A dialog turns the pointer off for the page behind it. */
    .popups__edge {
        position: fixed;
        z-index: 999999999;
        display: flex;
        width: min(440px, calc(100% - 24px));
        gap: 8px;
        pointer-events: none;
    }

    .popup {
        pointer-events: auto;
        -webkit-app-region: no-drag;
    }

    /* The gap between two cards still counts as being on them. */
    .popup + .popup::before {
        content: '';
        position: absolute;
        inset: -8px 0 auto;
        height: 8px;
    }

    .popups__edge[data-y-position='bottom'] .popup + .popup::before {
        inset: auto 0 -8px;
    }

    .popups__edge[data-y-position='top'] {
        top: calc(16px + env(safe-area-inset-top));
        flex-direction: column;
    }

    .popups__edge[data-y-position='bottom'] {
        bottom: calc(16px + env(safe-area-inset-bottom));
        flex-direction: column-reverse;
    }

    .popups__edge[data-x-position='center'] {
        left: 50%;
        transform: translateX(-50%);
    }

    .popups__edge[data-x-position='left'] {
        left: 12px;
    }

    .popups__edge[data-x-position='right'] {
        right: 12px;
    }

    .popup-enter-active,
    .popup-leave-active {
        transition:
            opacity 160ms ease-out,
            transform 160ms ease-out;
    }

    .popup-move {
        transition: transform 200ms ease-out;
    }

    .popup-enter-from,
    .popup-leave-to {
        opacity: 0;
        transform: translateY(-12px);
    }

    .popups__edge[data-y-position='bottom'] .popup-enter-from,
    .popups__edge[data-y-position='bottom'] .popup-leave-to {
        transform: translateY(12px);
    }

    /* Out of the column at once, so the others close up while it fades. */
    .popup-leave-active {
        position: absolute;
        right: 0;
        left: 0;
        pointer-events: none;
    }

    @media (prefers-reduced-motion: reduce) {
        .popup-enter-active,
        .popup-leave-active,
        .popup-move {
            transition: none;
        }
    }
</style>

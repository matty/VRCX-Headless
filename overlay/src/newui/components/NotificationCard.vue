<template>
    <article
        :data-popup="card.key"
        :data-tone="details.tone"
        :class="[
            'relative rounded-[12px] border bg-popover text-sm text-popover-foreground shadow-lg shadow-black/20 touch-pan-y',
            card.toast.class
        ]"
        :style="swipeStyle"
        @click="onClick"
        @pointerdown="onSwipeStart"
        @pointermove="onSwipeMove"
        @pointerup="onSwipeEnd"
        @pointercancel="onSwipeCancel">
        <component
            :is="card.toast.component"
            v-if="card.toast.component"
            v-bind="card.toast.componentProps"
            @close-toast="emit('close')" />
        <template v-else>
            <div class="flex items-center gap-3 py-2.5 pr-2.5 pl-3">
                <span
                    v-if="details.boop"
                    :data-boop-slot="details.boop.id"
                    class="relative grid size-14 shrink-0 place-items-center">
                    <BoopPicture
                        :class="{ 'opacity-0': inFlight.has(details.boop.id) }"
                        :notification="details.boop"
                        :size="56" />
                    <img
                        v-if="picture"
                        :src="picture"
                        alt=""
                        class="absolute -right-1.5 -bottom-1 size-5.5 rounded-[4px] border-2 border-popover object-cover"
                        @error="brokenPicture = picture" />
                </span>
                <span v-else class="relative grid size-10 shrink-0 place-items-center rounded-[6px] bg-secondary">
                    <img
                        v-if="picture"
                        :src="picture"
                        alt=""
                        class="size-10 rounded-[6px] object-cover"
                        @error="brokenPicture = picture" />
                    <span
                        :class="[
                            toneClass,
                            picture &&
                                'absolute -right-1.5 -bottom-1.5 grid size-5 place-items-center rounded-full bg-popover'
                        ]">
                        <component
                            :is="card.toast.icon ?? icon"
                            :class="[picture ? 'size-3!' : 'size-5!', details.tone === 'loading' && 'animate-spin']"
                            aria-hidden="true" />
                    </span>
                </span>
                <div class="min-w-0 flex-1">
                    <div class="flex items-start gap-2">
                        <component :is="titleSlot" v-if="titleSlot" class="min-w-0" />
                        <span
                            v-else
                            class="min-w-0 font-semibold wrap-break-word whitespace-pre-line"
                            :class="{ 'line-clamp-3': !isOpen }"
                            >{{ details.title }}</span
                        >
                        <span
                            v-if="count > 1"
                            :aria-label="t('new_ui.popups.repeated', { count })"
                            class="mt-0.5 shrink-0 rounded-sm bg-foreground px-1.5 text-xs leading-4 font-semibold text-background tabular-nums"
                            >×{{ count }}</span
                        >
                    </div>
                    <component :is="descriptionSlot" v-if="descriptionSlot" />
                    <div
                        v-else-if="details.line"
                        class="text-[13px] wrap-break-word whitespace-pre-line text-muted-foreground tabular-nums"
                        :class="{ 'line-clamp-2': !isOpen }">
                        {{ details.line }}
                    </div>
                </div>
                <Button v-if="details.reply" size="sm" variant="secondary" class="text-[13px]" @click.stop="reply">{{
                    details.reply.name
                }}</Button>
                <button
                    v-if="card.toast.dismissible !== false"
                    type="button"
                    :aria-label="t('new_ui.popups.close')"
                    class="-my-0.5 grid size-11 shrink-0 cursor-pointer place-items-center rounded-md outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    @click.stop="emit('close')">
                    <svg viewBox="0 0 32 32" class="size-8" fill="none" stroke-linecap="round" aria-hidden="true">
                        <circle cx="16" cy="16" r="13" stroke-width="2" class="stroke-input" />
                        <circle
                            v-if="isTimed"
                            cx="16"
                            cy="16"
                            r="13"
                            stroke-width="2"
                            stroke="currentColor"
                            :class="toneClass"
                            :stroke-dasharray="RING"
                            :stroke-dashoffset="RING * (1 - card.left / card.total)"
                            transform="rotate(-90 16 16)" />
                        <path d="M12 12L20 20M20 12L12 20" stroke="currentColor" stroke-width="1.8" />
                    </svg>
                </button>
            </div>
            <div v-if="details.progress !== null" class="mr-3 mb-3 ml-16 h-1 rounded-full bg-input" aria-hidden="true">
                <div
                    class="h-1 rounded-full bg-foreground transition-[width] duration-300"
                    :style="{ width: `${Math.round(details.progress * 100)}%` }" />
            </div>
            <div
                v-if="hasMore"
                class="grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none"
                :class="isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'"
                :inert="isOpen ? undefined : true"
                aria-live="off">
                <div class="min-h-0 overflow-hidden">
                    <div class="flex flex-col gap-3 pt-0.5 pr-3 pb-3 pl-16">
                        <dl
                            v-if="details.facts.length"
                            class="m-0 grid max-h-48 grid-cols-[84px_minmax(0,1fr)] gap-x-3 gap-y-1 overflow-y-auto text-[13px]">
                            <template v-for="fact in details.facts" :key="fact.name">
                                <dt class="text-muted-foreground">{{ fact.name }}</dt>
                                <dd class="m-0 wrap-break-word whitespace-pre-line select-text">{{ fact.value }}</dd>
                            </template>
                        </dl>
                        <div class="flex flex-wrap items-center gap-2">
                            <Button
                                v-for="action in actions"
                                :key="action.name"
                                size="sm"
                                :variant="action.main ? 'default' : 'secondary'"
                                class="max-w-full text-[13px]"
                                @click.stop="action.run">
                                <component :is="action.label" v-if="action.label" />
                                <span v-else class="truncate">{{ action.name }}</span>
                            </Button>
                            <span class="ml-auto text-xs text-muted-foreground tabular-nums">{{ note }}</span>
                        </div>
                    </div>
                </div>
            </div>
        </template>
    </article>
</template>

<script setup>
    /** One pop-up notification of the New UI, with the ring that shows how long it has left. */
    import { computed, ref } from 'vue';
    import { Check, Info, LoaderCircle, OctagonX, Send, TriangleAlert } from 'lucide-vue-next';
    import { Button } from '@/components/ui/button';
    import { useI18n } from 'vue-i18n';

    import { inFlight } from '../boops';
    import { isComponent, textOf } from '../notificationStack';

    import BoopPicture from './BoopPicture.vue';

    /** The length of the ring: 2πr. */
    const RING = 81.68;
    const SWIPE_PX = 60;

    const ICONS = { success: Check, info: Info, warning: TriangleAlert, error: OctagonX, loading: LoaderCircle };
    const TONES = {
        success: 'text-(--status-online)',
        info: 'text-foreground',
        warning: 'text-amber-700 dark:text-amber-400',
        error: 'text-destructive',
        loading: 'text-foreground'
    };

    const props = defineProps({
        card: {
            type: /** @type {import('vue').PropType<import('../notificationStack').StackCard>} */ (Object),
            required: true
        },
        details: {
            type: /** @type {import('vue').PropType<import('../useNotificationDetails').Details>} */ (Object),
            required: true
        },
        open: { type: Boolean, default: false },
        paused: { type: Boolean, default: false }
    });
    const emit = defineEmits(['close', 'done', 'touch']);

    const { t } = useI18n();

    const brokenPicture = ref('');
    const picture = computed(() =>
        props.details.picture && props.details.picture !== brokenPicture.value ? props.details.picture : ''
    );
    const icon = computed(() => (props.details.icon === 'send' ? Send : ICONS[props.details.tone]));
    const toneClass = computed(() => TONES[props.details.tone]);
    const titleSlot = computed(() => (isComponent(props.card.toast.title) ? props.card.toast.title : null));
    const descriptionSlot = computed(() =>
        isComponent(props.card.toast.description) ? props.card.toast.description : null
    );

    /** The buttons the toast was raised with, then those its details add. */
    const own = computed(() => [props.card.toast.action, props.card.toast.cancel].filter((action) => action?.onClick));
    const actions = computed(() => [
        ...own.value.map((action) => ({
            name: textOf(action.label),
            label: isComponent(action.label) ? action.label : null,
            main: action === props.card.toast.action,
            run: (event) => {
                action.onClick(event);
                // As with vue-sonner, the handler can keep the card up.
                if (!event.defaultPrevented) {
                    emit('done');
                }
            }
        })),
        ...props.details.actions.map(({ name, run }) => ({
            name,
            label: null,
            main: false,
            run: () => {
                run();
                emit('done');
            }
        }))
    ]);
    /** How often it has come: the same toast again, or boops from one friend, which share a toast. */
    const count = computed(() => props.card.toast.boops ?? props.card.ids.length);

    function reply() {
        props.details.reply.run();
        emit('done');
    }
    const hasMore = computed(() => actions.value.length > 0 || props.details.facts.length > 0);
    // What it asks for must not wait for the pointer.
    const isOpen = computed(() => props.open || own.value.length > 0);

    const isTimed = computed(() => Number.isFinite(props.card.total));
    const note = computed(() => {
        if (props.details.tone === 'loading') {
            return t('new_ui.popups.until_done');
        }
        if (!isTimed.value) {
            return t('new_ui.popups.until_closed');
        }
        const count = Math.max(1, Math.ceil(props.card.left / 1000));
        return t(props.paused ? 'new_ui.popups.paused' : 'new_ui.popups.seconds_left', { count });
    });

    // On a touch screen: a tap opens it, a swipe to either side closes it.
    const swipe = ref(/** @type {{ from: number; by: number } | null} */ (null));
    let swiped = false;
    const swipeStyle = computed(() =>
        swipe.value?.by
            ? {
                  transform: `translateX(${swipe.value.by}px)`,
                  opacity: Math.max(0.2, 1 - Math.abs(swipe.value.by) / 240)
              }
            : undefined
    );

    function onSwipeStart(event) {
        swiped = false;
        if (event.pointerType === 'touch' && props.card.toast.dismissible !== false) {
            swipe.value = { from: event.clientX, by: 0 };
        }
    }

    function onSwipeMove(event) {
        if (swipe.value) {
            swipe.value = { ...swipe.value, by: event.clientX - swipe.value.from };
        }
    }

    function onSwipeEnd() {
        const by = Math.abs(swipe.value?.by ?? 0);
        swipe.value = null;
        swiped = by > 8;
        if (by > SWIPE_PX) {
            emit('close');
        }
    }

    function onSwipeCancel() {
        swipe.value = null;
    }

    function onClick(event) {
        if (event.pointerType === 'touch' && !swiped) {
            emit('touch', props.card.key);
        }
    }
</script>

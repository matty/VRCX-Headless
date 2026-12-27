<template>
    <section
        ref="scroller"
        tabindex="0"
        :aria-label="t('view.group_event_timeline.header')"
        class="event-timeline relative isolate flex min-h-0 flex-1 cursor-grab flex-col overflow-auto rounded-md border bg-background outline-none focus-visible:ring-2 focus-visible:ring-ring/50 active:cursor-grabbing"
        @scroll.passive="readView"
        @wheel="onWheel"
        @pointerdown="startDrag"
        @click.capture="endDragClick">
        <div class="relative flex shrink-0 grow flex-col" :style="{ width: `${canvasWidth}px` }">
            <div data-ruler class="sticky top-0 z-20 h-12 shrink-0 border-b bg-background select-none">
                <div
                    v-for="day in days"
                    :key="day.ms"
                    class="absolute top-0 h-6 border-l"
                    :style="{ left: `${day.left}px`, width: `${day.width}px` }">
                    <span class="sticky left-0 inline-block px-1.5 text-xs leading-6 font-semibold whitespace-nowrap">{{
                        day.label
                    }}</span>
                </div>
                <span
                    v-for="tick in ticks"
                    :key="tick.ms"
                    class="absolute bottom-0 h-6 border-l pl-1.5 text-xs leading-6 whitespace-nowrap text-muted-foreground tabular-nums"
                    :style="{ left: `${x(tick.ms)}px` }"
                    ><template v-if="!isUnderNow(tick)">{{ tick.label }}</template></span
                >
                <span
                    v-if="isNowShown"
                    class="absolute bottom-0.5 z-10 rounded-sm bg-primary px-1.5 text-xs leading-5 font-semibold whitespace-nowrap text-primary-foreground tabular-nums"
                    :style="{ left: `${x(nowMs)}px` }"
                    >{{ nowLabel }}</span
                >
            </div>

            <div class="relative flex-1 py-2">
                <i
                    v-for="tick in ticks"
                    :key="tick.ms"
                    aria-hidden="true"
                    class="pointer-events-none absolute inset-y-0 border-l"
                    :class="tick.isMidnight ? 'border-border' : 'border-border/40'"
                    :style="{ left: `${x(tick.ms)}px` }" />
                <!-- Over the events, so it can be followed through all of them. -->
                <i
                    v-if="isNowShown"
                    aria-hidden="true"
                    data-now-line
                    class="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-primary"
                    :style="{ left: `${x(nowMs)}px` }" />
                <ul v-for="(lane, index) in shownLanes" :key="index" class="relative mb-1.5 h-19">
                    <li
                        v-for="{ item, left, width, realWidth, sets } in lane"
                        :key="item.event.id"
                        class="absolute inset-y-0"
                        :style="{ left: `${left}px`, width: `${width}px` }">
                        <button
                            type="button"
                            data-event-block
                            :data-event-id="item.event.id"
                            :aria-label="describe(item)"
                            :title="describe(item)"
                            class="relative flex size-full cursor-pointer flex-col items-start justify-start overflow-clip rounded-md border bg-card text-left text-card-foreground transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                            :data-live="isLive(item) || undefined"
                            :class="{ 'border-primary': isLive(item), '*:opacity-60': item.endMs <= nowMs }"
                            @click="emit('select', item.event)">
                            <!-- Stays in view while a long event is scrolled through. -->
                            <span
                                class="sticky left-0 flex w-fit max-w-full items-center"
                                :class="sets.length ? 'h-[calc(100%-1.25rem)]' : 'h-full'">
                                <img
                                    v-if="width >= PICTURE_FROM_PX && pictureOf(item.event)"
                                    :src="pictureOf(item.event)"
                                    alt=""
                                    loading="lazy"
                                    draggable="false"
                                    class="h-full w-18 shrink-0 object-cover"
                                    @error="brokenPictures.add(item.event.id)" />
                                <span class="flex min-w-0 flex-col px-2">
                                    <span class="flex items-center gap-1 text-sm font-semibold">
                                        <Star
                                            v-if="item.isFollowing"
                                            class="size-3.5 shrink-0"
                                            fill="currentColor"
                                            aria-hidden="true" />
                                        <span class="truncate">{{ item.event.title }}</span>
                                    </span>
                                    <span class="truncate text-xs text-muted-foreground tabular-nums">{{
                                        timesOf(item)
                                    }}</span>
                                    <span v-if="item.groupName" class="truncate text-xs text-muted-foreground">{{
                                        item.groupName
                                    }}</span>
                                </span>
                            </span>
                            <!-- Who plays when, under the hours of the ruler. -->
                            <span v-if="sets.length" class="absolute inset-x-0 bottom-0 h-5 border-t bg-muted/50">
                                <span
                                    v-for="{ set, left: setLeft, width: setWidth } in sets"
                                    :key="set.startMs"
                                    data-set
                                    :data-now="isLive(set) || undefined"
                                    :title="titleOf(set)"
                                    class="absolute inset-y-0 overflow-clip border-r text-[11px] leading-5 text-muted-foreground data-now:bg-accent data-now:font-semibold data-now:text-foreground"
                                    :style="{ left: `${setLeft}px`, width: `${setWidth}px` }">
                                    <span class="sticky left-0 block w-fit max-w-full truncate px-1.5"
                                        >{{ set.name
                                        }}<span v-if="set.note" class="font-normal opacity-80">
                                            · {{ set.note }}</span
                                        ></span
                                    >
                                </span>
                            </span>
                            <!-- How long it takes, where the block is wider than that to be readable. -->
                            <i
                                v-if="realWidth < width"
                                aria-hidden="true"
                                class="absolute bottom-0 left-0 h-0.5 bg-muted-foreground"
                                :style="{ width: `${Math.max(realWidth, 2)}px` }" />
                        </button>
                    </li>
                </ul>
            </div>
        </div>
    </section>
</template>

<script setup>
    /** The canvas of the event timeline: a ruler, the lanes and the now line, dragged or scrolled through. */
    import { Star } from 'lucide-vue-next';
    import {
        computed,
        nextTick,
        onActivated,
        onBeforeUnmount,
        onDeactivated,
        onMounted,
        reactive,
        useTemplateRef,
        watch
    } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { convertFileUrlToImageUrl, formatDateFilter } from '../../shared/utils';
    import { blockPosition, buildTicks, daysAround, midnightAfter, packLanes, setPositions } from './timelineLayout';

    const MINUTE = 60_000;
    const DAY = 24 * 60 * MINUTE;
    const PICTURE_FROM_PX = 200;
    const SETS_FROM_PX = 220;
    const DRAG_FROM_PX = 4;
    /** About how wide a label of the ruler is, with the space at its sides. */
    const labelWidth = (label) => label.length * 7.5 + 12;

    const props = defineProps({
        /** @type {import('vue').PropType<(import('./timelineLayout').TimelineItem & { groupName: string })[]>} */
        items: { type: Array, required: true },
        /** @type {import('vue').PropType<{ from: Date; to: Date }>} */
        range: { type: Object, required: true },
        /** @type {import('vue').PropType<{ minutes: number; ppm: number }>} */
        zoom: { type: Object, required: true },
        nowMs: { type: Number, required: true }
    });
    const emit = defineEmits(['select', 'view']);

    const { t, locale } = useI18n();
    const scroller = useTemplateRef('scroller');
    const brokenPictures = reactive(new Set());

    const x = (ms) => ((ms - props.range.from.getTime()) / MINUTE) * props.zoom.ppm;
    const canvasWidth = computed(() => x(props.range.to.getTime()));
    /** What the window shows of the canvas; only what is around it is drawn. */
    const view = reactive({ left: 0, width: 0 });
    const drawn = computed(() => daysAround(view, props.range, props.zoom.ppm));
    const drawnFromMs = computed(() => drawn.value.fromMs);
    const drawnToMs = computed(() => drawn.value.toMs);
    const timeAt = (px) => props.range.from.getTime() + (px / props.zoom.ppm) * MINUTE;
    const firstDayMs = computed(() => midnightAfter(new Date(timeAt(view.left)), 0).getTime());
    const lastDayMs = computed(() =>
        midnightAfter(new Date(Math.max(timeAt(view.left), timeAt(view.left + view.width) - 1)), 0).getTime()
    );
    watch(
        [drawnFromMs, drawnToMs, firstDayMs, lastDayMs],
        () =>
            emit('view', {
                drawn: { from: new Date(drawnFromMs.value), to: new Date(drawnToMs.value) },
                firstDay: new Date(firstDayMs.value),
                lastDay: new Date(lastDayMs.value)
            }),
        { flush: 'post' }
    );

    const ticks = computed(() =>
        buildTicks({ from: new Date(drawnFromMs.value), to: new Date(drawnToMs.value) }, props.zoom.minutes).map(
            (tick) => ({ ...tick, label: formatDateFilter(tick.ms, 'time') })
        )
    );
    const nowLabel = computed(() =>
        t('view.group_event_timeline.now', { time: formatDateFilter(props.nowMs, 'time') })
    );
    /** Whether the label of now would cover a part of this one, which could then be read as another hour. */
    function isUnderNow({ ms, label }) {
        const [left, nowLeft] = [x(ms), x(props.nowMs)];
        return isNowShown.value && left < nowLeft + labelWidth(nowLabel.value) && nowLeft < left + labelWidth(label);
    }
    const days = computed(() => {
        const format = new Intl.DateTimeFormat(locale.value, { weekday: 'short', day: 'numeric', month: 'short' });
        return ticks.value
            .filter(({ isMidnight }) => isMidnight)
            .map(({ ms }) => ({
                ms,
                left: x(ms),
                width: x(midnightAfter(new Date(ms), 1).getTime()) - x(ms),
                label: format.format(ms)
            }));
    });
    const lanes = computed(() => packLanes(props.items, (item) => blockPosition(item, props.range, props.zoom.ppm)));
    const shownLanes = computed(() => {
        const [from, to] = [x(drawnFromMs.value), x(drawnToMs.value)];
        const shown = lanes.value.map((lane) =>
            lane
                .filter(({ left, width }) => left < to && left + width > from)
                .map((block) => ({
                    ...block,
                    sets:
                        block.realWidth >= SETS_FROM_PX
                            ? setPositions(block.item.sets, block, props.range, props.zoom.ppm)
                            : []
                }))
        );
        return shown.slice(0, shown.findLastIndex((lane) => lane.length > 0) + 1);
    });
    const isNowShown = computed(
        () => props.nowMs >= props.range.from.getTime() && props.nowMs < props.range.to.getTime()
    );
    const isLive = ({ startMs, endMs }) => startMs <= props.nowMs && props.nowMs < endMs;

    const titleOf = ({ startMs, name, note }) =>
        [formatDateFilter(startMs, 'time'), name, note].filter(Boolean).join(' · ');

    function timesOf({ startMs, endMs }) {
        // An end a day or more later needs its date to be read right.
        const endFormat = endMs - startMs >= DAY ? 'short' : 'time';
        return `${formatDateFilter(startMs, 'time')} – ${formatDateFilter(endMs, endFormat)}`;
    }

    function describe(item) {
        return [
            item.event.title,
            item.groupName,
            `${formatDateFilter(item.startMs, 'short')} – ${formatDateFilter(item.endMs, 'short')}`,
            isLive(item) && t('view.group_event_timeline.live'),
            item.isFollowing && t('view.group_event_timeline.following')
        ]
            .filter(Boolean)
            .join(', ');
    }

    function pictureOf(event) {
        const url = event.imageUrl || event.ownerIconUrl;
        return url && !brokenPictures.has(event.id) ? convertFileUrlToImageUrl(url, 256) : '';
    }

    /** Unset while the page was hidden again before it had scrolled, as when signing in redirects. */
    let lastScroll = null;
    let sawNow = false;
    function readView() {
        const el = scroller.value;
        // A page put away reads as scrolled to 0, and its last scroll event may come after that.
        if (!el?.isConnected || !el.clientWidth) {
            return;
        }
        view.left = el.scrollLeft;
        view.width = el.clientWidth;
        lastScroll = { left: el.scrollLeft, top: el.scrollTop };
        sawNow = isInView(props.nowMs);
    }
    const isInView = (ms) => x(ms) >= view.left && x(ms) < view.left + view.width;

    /** @param {ScrollBehavior} [behavior] Smooth only for a short way, as everything passed would be loaded */
    function scrollToTime(ms, behavior = 'auto') {
        const el = scroller.value;
        if (!el) {
            return;
        }
        const left = Math.max(0, x(ms) - el.clientWidth / 3);
        const isFar = Math.abs(left - el.scrollLeft) > 5 * el.clientWidth;
        el.scrollTo({ left, top: 0, behavior: isFar ? 'auto' : behavior });
        readView();
    }

    /** @param {-1 | 1} direction */
    function page(direction) {
        scroller.value.scrollBy({ left: direction * scroller.value.clientWidth * 0.8, behavior: 'smooth' });
    }

    /** Goes to the event nearest to what is in view, unless one is in it. */
    function scrollToNearest() {
        const middle = timeAt(view.left + view.width / 2);
        const distance = ({ startMs, endMs }) => Math.max(startMs - middle, middle - endMs, 0);
        const isShown = ({ startMs, endMs }) => x(startMs) < view.left + view.width && x(endMs) > view.left;
        if (props.items.length && !props.items.some(isShown)) {
            scrollToTime(props.items.toSorted((a, b) => distance(a) - distance(b))[0].startMs);
        }
    }

    const resizeObserver = new ResizeObserver(readView);
    onMounted(() => {
        resizeObserver.observe(scroller.value);
        scrollToTime(props.nowMs);
    });
    onBeforeUnmount(() => resizeObserver.disconnect());
    // The page is kept while another is open, but a browser forgets how far it was scrolled.
    let wasHidden = false;
    onDeactivated(() => {
        wasHidden = true;
    });
    onActivated(() => {
        if (!wasHidden) {
            return;
        }
        // Left at now, it opens at now, however long ago that was. `nowMs` is not up to date yet.
        const now = Date.now();
        if (lastScroll && (!sawNow || isInView(now))) {
            scroller.value.scrollTo(lastScroll);
            readView();
        } else {
            scrollToTime(now);
        }
    });
    // The moment in the middle stays there.
    watch(
        () => props.zoom.ppm,
        (ppm, oldPpm) => {
            const el = scroller.value;
            const middle = el.clientWidth / 2;
            const minutes = (el.scrollLeft + middle) / oldPpm;
            void nextTick(() => {
                el.scrollLeft = minutes * ppm - middle;
                readView();
            });
        }
    );

    /** A plain wheel moves through time while there are no lanes to scroll to. */
    function onWheel(event) {
        const el = scroller.value;
        const canScrollDown = el.scrollHeight > el.clientHeight;
        if (canScrollDown || event.shiftKey || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
            return;
        }
        event.preventDefault();
        el.scrollLeft += event.deltaY;
    }

    let drag = null;
    let wasDragged = false;
    /** A finger scrolls by itself; only the mouse needs this. */
    function startDrag(event) {
        wasDragged = false;
        if (event.pointerType !== 'mouse' || event.button !== 0) {
            return;
        }
        const { scrollLeft, scrollTop } = scroller.value;
        drag = { x: event.clientX, y: event.clientY, scrollLeft, scrollTop };
        window.addEventListener('pointermove', moveDrag);
        window.addEventListener('pointerup', stopDrag);
        window.addEventListener('pointercancel', stopDrag);
    }
    function moveDrag(event) {
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        wasDragged = wasDragged || Math.hypot(dx, dy) >= DRAG_FROM_PX;
        if (wasDragged) {
            scroller.value?.scrollTo({ left: drag.scrollLeft - dx, top: drag.scrollTop - dy });
        }
    }
    function stopDrag() {
        window.removeEventListener('pointermove', moveDrag);
        window.removeEventListener('pointerup', stopDrag);
        window.removeEventListener('pointercancel', stopDrag);
    }
    /** Letting go of a drag over an event must not open it. */
    function endDragClick(event) {
        if (wasDragged) {
            wasDragged = false;
            event.stopPropagation();
        }
    }
    onBeforeUnmount(stopDrag);

    defineExpose({ page, scrollToNearest, scrollToTime });
</script>

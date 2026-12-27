<template>
    <div
        class="group-event-timeline flex flex-col"
        :class="isWidget ? 'h-full min-h-0' : 'x-container gap-3 overflow-hidden!'">
        <TimelineWidgetHeader
            v-if="isWidget"
            :zoom="zoom.key"
            :only-followed="onlyFollowed"
            :with-featured="withFeatured"
            :is-loading="isLoading"
            :can-choose="Boolean(configUpdater)"
            @now="goToNow"
            @refresh="load({ isForced: true })"
            @choose="keepInPanel" />

        <!-- The New UI's page header says this instead (newui.css). -->
        <div v-if="!isWidget" class="flex shrink-0 items-center gap-2">
            <Button variant="ghost" size="sm" class="mr-1" @click="router.push({ name: 'tools' })">
                <ArrowLeft />
                {{ t('nav_tooltip.tools') }}
            </Button>
            <span class="header">{{ t('view.group_event_timeline.header') }}</span>
        </div>

        <div v-if="!isWidget" class="flex shrink-0 flex-wrap items-center gap-2">
            <div class="flex items-center gap-1">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :aria-label="t('view.group_event_timeline.previous')"
                    @click="timeline.page(-1)">
                    <ChevronLeft />
                </Button>
                <span class="min-w-44 text-center text-sm font-semibold tabular-nums" aria-live="polite">{{
                    rangeName
                }}</span>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :aria-label="t('view.group_event_timeline.next')"
                    @click="timeline.page(1)">
                    <ChevronRight />
                </Button>
            </div>
            <Button variant="outline" size="sm" @click="goToNow">{{
                t('view.group_event_timeline.jump_to_now')
            }}</Button>
            <div class="ml-auto flex items-center gap-2 max-md:ml-0">
                <ToggleGroup
                    variant="outline"
                    size="sm"
                    type="single"
                    :model-value="zoom.key"
                    :aria-label="t('view.group_event_timeline.zoom')"
                    @update:model-value="setZoom">
                    <ToggleGroupItem v-for="{ key } in ZOOM_LEVELS" :key="key" :value="key">{{ key }}</ToggleGroupItem>
                </ToggleGroup>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :aria-label="t('view.group_event_timeline.refresh')"
                    :disabled="isLoading"
                    @click="load({ isForced: true })">
                    <Spinner v-if="isLoading" />
                    <RefreshCw v-else />
                </Button>
            </div>
        </div>

        <div v-if="!isWidget" class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
            <InputGroupSearch
                v-model="search"
                size="sm"
                class="w-56 max-md:w-full"
                :placeholder="t('dialog.group_calendar.search_placeholder')" />
            <div class="flex items-center gap-2 text-sm">
                <Switch id="event-timeline-followed" v-model="onlyFollowed" />
                <label for="event-timeline-followed">{{ t('view.group_event_timeline.only_followed') }}</label>
            </div>
            <div class="flex items-center gap-2 text-sm">
                <Switch
                    id="event-timeline-featured"
                    :model-value="withFeatured"
                    @update:model-value="setWithFeatured" />
                <label for="event-timeline-featured">{{ t('dialog.group_calendar.featured_events') }}</label>
            </div>
            <ToggleGroup
                v-if="categories.length > 1"
                v-model="pickedCategories"
                variant="outline"
                size="sm"
                type="multiple"
                :spacing="1"
                class="scrollbar-none max-w-full flex-wrap max-md:flex-nowrap max-md:justify-start max-md:overflow-x-auto"
                :aria-label="t('dialog.group_event_edit.category')">
                <ToggleGroupItem v-for="name in categories" :key="name" :value="name">
                    {{ categoryName(name) }}
                </ToggleGroupItem>
            </ToggleGroup>
        </div>

        <div
            v-if="hasFailed"
            role="alert"
            class="flex shrink-0 flex-wrap items-center gap-3 rounded-md bg-(--profile-card) p-3 text-sm">
            <span class="text-muted-foreground">{{ t('view.group_event_timeline.failed') }}</span>
            <Button variant="outline" size="sm" :disabled="isLoading" @click="load()">{{
                t('view.group_event_timeline.retry')
            }}</Button>
        </div>

        <div class="relative flex min-h-0 flex-1 flex-col" :aria-busy="isLoading">
            <EventTimeline
                ref="timeline"
                :class="{ 'rounded-none! border-0!': isWidget }"
                :items="shownItems"
                :range="range"
                :zoom="zoom"
                :now-ms="nowMs"
                @view="view = $event"
                @select="selectedEvent = $event" />
            <div
                v-if="!shownItems.some(isNear)"
                class="pointer-events-none absolute inset-x-0 top-12 bottom-0 flex flex-col items-center justify-center gap-3 p-4 text-center text-sm text-muted-foreground">
                <output v-if="isLoading || isWaiting" :aria-label="t('view.group_event_timeline.loading')">
                    <Spinner class="size-6" />
                </output>
                <template v-else-if="items.some(isNear)">
                    <span>{{ t('view.group_event_timeline.no_match') }}</span>
                    <Button variant="outline" size="sm" class="pointer-events-auto" @click="clearFilters">{{
                        t('view.group_event_timeline.clear_filters')
                    }}</Button>
                </template>
                <span v-else-if="!hasFailed">{{ t('view.group_event_timeline.empty') }}</span>
            </div>
        </div>

        <EventSheet
            :event="selectedEvent"
            :group-name="selectedEvent ? groupNameOf(selectedEvent) : ''"
            :is-following="followedIds.has(selectedEvent?.id)"
            :is-saving="isSaving"
            :now-ms="nowMs"
            @close="selectedEvent = null"
            @open-group="openGroup"
            @follow="follow" />
    </div>
</template>

<script setup>
    /**
     * Your groups' VRChat events on a timeline that scrolls on as far as you like, a lane for each one that overlaps
     * another. The page of the Tools, and with a `config` the widget of a dashboard.
     */
    import { ArrowLeft, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-vue-next';
    import {
        computed,
        onActivated,
        onBeforeUnmount,
        onDeactivated,
        onMounted,
        ref,
        shallowRef,
        useTemplateRef,
        watch
    } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';

    import { Button } from '@/components/ui/button';
    import { InputGroupSearch } from '@/components/ui/input-group';
    import { Spinner } from '@/components/ui/spinner';
    import { Switch } from '@/components/ui/switch';
    import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

    import { showGroupDialog } from '../../coordinators/groupCoordinator';
    import configRepository from '../../services/config';
    import { createOptimisticSetting } from '../../shared/utils/optimisticSetting';
    import { useGroupStore } from '../../stores';
    import { followedElsewhere, loadGroupEvents, monthsOf, setFollowing } from './groupEvents';
    import { setsOf } from './setTimes';
    import { eventSpan, isInRange, midnightAfter, rangeAround, ZOOM_LEVELS } from './timelineLayout';

    import EventSheet from './EventSheet.vue';
    import EventTimeline from './EventTimeline.vue';
    import TimelineWidgetHeader from './TimelineWidgetHeader.vue';

    /** The Group Calendar dialog's own setting: both show the same events. */
    const FEATURED_KEY = 'VRCX_groupCalendarShowFeaturedEvents';
    const CLOCK_STEP_MS = 30_000;
    /** Scrolled past quickly, a month is not asked for. */
    const LOAD_AFTER_MS = 250;

    const props = defineProps({
        /** What the panel of a dashboard keeps for its widget. */
        config: {
            /** @type {import('vue').PropType<{ zoom?: string; onlyFollowed?: boolean; withFeatured?: boolean }>} */
            type: Object,
            default: null
        },
        configUpdater: { type: Function, default: null }
    });
    const isWidget = computed(() => props.config !== null);

    const { t, te, locale } = useI18n();
    const router = useRouter();
    const groupStore = useGroupStore();
    const { groupEventRevision } = storeToRefs(groupStore);
    const timeline = useTemplateRef('timeline');

    const nowMs = ref(Date.now());
    /** Everything that can be scrolled to. */
    const range = shallowRef(rangeAround(new Date()));
    /** What is in view; from the start, today. */
    const view = shallowRef({
        drawn: { from: midnightAfter(new Date(), -1), to: midnightAfter(new Date(), 2) },
        firstDay: new Date(),
        lastDay: new Date()
    });
    const zoom = shallowRef(ZOOM_LEVELS[1]);

    const events = shallowRef([]);
    /** @type {import('vue').ShallowRef<Set<string>>} */
    const followedIds = shallowRef(new Set());
    const isLoading = ref(false);
    /** Scrolled to a month that is asked for in a moment. */
    const isWaiting = ref(false);
    const hasFailed = ref(false);
    const selectedEvent = shallowRef(null);
    const isSaving = ref(false);

    const search = ref('');
    const onlyFollowed = ref(false);
    const withFeatured = ref(false);
    const pickedCategories = ref([]);

    const rangeName = computed(() =>
        new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(
            view.value.firstDay,
            view.value.lastDay
        )
    );
    const months = computed(() => monthsOf(view.value.drawn).join());

    function groupNameOf(event) {
        const group = groupStore.currentUserGroups.get(event.ownerId) ?? groupStore.cachedGroups.get(event.ownerId);
        return event.ownerName || group?.name || '';
    }

    function categoryName(name) {
        const key = `dialog.group_event_edit.categories.${name}`;
        return te(key) || te(key, 'en') ? t(key) : name;
    }

    const items = computed(() =>
        events.value
            .map((event) => ({ event, ...eventSpan(event) }))
            .filter((item) => item.startMs !== undefined && isInRange(item, range.value))
            .map((item) => ({
                ...item,
                groupName: groupNameOf(item.event),
                isFollowing: followedIds.value.has(item.event.id),
                sets: setsOf(item.event, item)
            }))
    );
    /** Each one seen so far, so the choice does not change while scrolling. */
    const seenCategories = shallowRef([]);
    watch(items, (list) => {
        const names = new Set([...seenCategories.value, ...list.map(({ event }) => event.category).filter(Boolean)]);
        if (names.size > seenCategories.value.length) {
            seenCategories.value = [...names];
        }
    });
    const categories = computed(() =>
        seenCategories.value.toSorted((a, b) => categoryName(a).localeCompare(categoryName(b), locale.value))
    );
    const shownItems = computed(() => {
        const words = search.value.trim().toLowerCase();
        return items.value.filter(
            ({ event, groupName, isFollowing }) =>
                (!onlyFollowed.value || isFollowing) &&
                (!pickedCategories.value.length || pickedCategories.value.includes(event.category)) &&
                [event.title, groupName, event.description].some((text) => text?.toLowerCase().includes(words))
        );
    });

    /** Whether it is in the months around the view: those further away are there for the search. */
    function isNear(item) {
        const { from, to } = view.value.drawn;
        return isInRange(item, {
            from: new Date(from.getFullYear(), from.getMonth(), 1),
            to: new Date(to.getFullYear(), to.getMonth() + 1, 1)
        });
    }

    function clearFilters() {
        search.value = '';
        pickedCategories.value = [];
        if (isWidget.value) {
            keepInPanel({ onlyFollowed: false });
        } else {
            onlyFollowed.value = false;
        }
    }

    /** Not while another page is. */
    let isOpen = false;
    let latest = 0;
    /** @param {{ isForced?: boolean }} [options] */
    async function load({ isForced = false } = {}) {
        const request = ++latest;
        isLoading.value = true;
        isWaiting.value = false;
        if (isForced) {
            timeline.value?.retryPictures();
        }
        try {
            const answer = await loadGroupEvents(view.value.drawn, { withFeatured: withFeatured.value, isForced });
            if (request === latest) {
                events.value = answer.events;
                followedIds.value = answer.followedIds;
                hasFailed.value = answer.hasFailed;
                // The open one may have been edited.
                const selectedId = selectedEvent.value?.id;
                selectedEvent.value = answer.events.find(({ id }) => id === selectedId) ?? selectedEvent.value;
            } else if (!isLoading.value) {
                // Scrolled past before it was there; the newest answer came without it.
                void load();
            }
        } finally {
            if (request === latest) {
                isLoading.value = false;
            }
        }
    }

    function goToNow() {
        nowMs.value = Date.now();
        timeline.value.scrollToTime(nowMs.value, 'smooth');
    }

    /** @param {unknown} key Empty when the picked one is clicked again */
    function setZoom(key) {
        zoom.value = ZOOM_LEVELS.find((level) => level.key === key) ?? zoom.value;
    }

    const readWithFeatured = () => configRepository.getBool(FEATURED_KEY, false);
    const setWithFeatured = createOptimisticSetting({
        name: 'whether featured events are shown',
        show: (value) => {
            withFeatured.value = value;
            void load();
        },
        write: (value) => configRepository.setBool(FEATURED_KEY, value),
        readStored: readWithFeatured
    });

    /** A widget's choices are its panel's own, so two of them can differ. They come back as its `config`. */
    function keepInPanel(change) {
        props.configUpdater?.({ ...props.config, ...change });
    }
    watch(
        () => props.config,
        (config) => {
            if (!config) {
                return;
            }
            setZoom(config.zoom);
            onlyFollowed.value = Boolean(config.onlyFollowed);
            if (withFeatured.value !== Boolean(config.withFeatured)) {
                withFeatured.value = Boolean(config.withFeatured);
                if (isOpen) {
                    void load();
                }
            }
        },
        { immediate: true }
    );

    function openGroup(event) {
        selectedEvent.value = null;
        showGroupDialog(event.ownerId);
    }

    async function follow(event, isFollowing) {
        isSaving.value = true;
        try {
            await setFollowing(event, isFollowing);
            await load();
        } catch (err) {
            // The request has said so in a toast.
            console.error('Event timeline: could not change following', err);
        } finally {
            isSaving.value = false;
        }
    }

    let loading = null;
    watch(months, () => {
        clearTimeout(loading);
        isWaiting.value = true;
        loading = setTimeout(load, LOAD_AFTER_MS);
    });
    watch([groupEventRevision, followedElsewhere], () => load());
    // What is looked for may be further on.
    watch([search, onlyFollowed, pickedCategories], () => timeline.value?.scrollToNearest(), { flush: 'post' });

    let clock = null;
    async function start() {
        if (isOpen) {
            return;
        }
        isOpen = true;
        nowMs.value = Date.now();
        clock = setInterval(() => {
            nowMs.value = Date.now();
        }, CLOCK_STEP_MS);
        if (!isWidget.value) {
            try {
                withFeatured.value = await readWithFeatured();
            } catch (err) {
                // The events are worth asking for all the same; if that fails too, the page says so.
                console.error('Event timeline: could not read whether featured events are shown', err);
            }
        }
        await load();
    }
    function stop() {
        isOpen = false;
        clearInterval(clock);
        clearTimeout(loading);
    }
    // The layout keeps pages alive: opened again, the clock has moved on. A widget that is put on a dashboard while that
    // is open is only mounted.
    onMounted(start);
    onActivated(start);
    onDeactivated(() => {
        stop();
        selectedEvent.value = null;
    });
    onBeforeUnmount(stop);
</script>

<template>
    <div class="flex h-full min-h-0 flex-col bg-background">
        <PageHeader :title="t('nav_tooltip.game_log')">
            <ToggleGroup
                type="single"
                size="sm"
                :model-value="sessionsViewMode"
                @update:model-value="(mode) => mode && gameLogStore.setSessionsViewMode(mode)">
                <ToggleGroupItem value="sessions">{{ t('new_ui.game_log.sessions') }}</ToggleGroupItem>
                <ToggleGroupItem value="table">{{ t('new_ui.game_log.table') }}</ToggleGroupItem>
            </ToggleGroup>
            <template v-if="!isTable">
                <InputGroupSearch
                    size="sm"
                    class="w-64 max-md:w-auto max-md:flex-1"
                    :model-value="sessionsSearch"
                    :placeholder="t('view.game_log.search_placeholder')"
                    clearable
                    @update:model-value="onSearchInput"
                    @keyup.enter="gameLogStore.setSessionsSearch(sessionsSearch)"
                    @change="gameLogStore.setSessionsSearch(sessionsSearch)" />
                <DateRangeFilter
                    :is-active="sessionsDateRangeActive"
                    :maximum-days="gameLogStore.sessionsDateRangeMaxDays"
                    @apply="gameLogStore.setSessionsDateRange"
                    @clear="gameLogStore.clearSessionsDateRange" />
            </template>
        </PageHeader>

        <GameLog v-if="isTable" class="new-ui-fill" />
        <div v-else class="flex min-h-0 flex-1 max-md:flex-col">
            <nav
                ref="listRef"
                :aria-label="t('new_ui.game_log.session_list')"
                class="w-80 shrink-0 overflow-y-auto border-r border-border bg-card max-lg:w-64 max-md:h-44 max-md:w-full max-md:border-r-0 max-md:border-b">
                <section v-for="day in days" :key="day.key">
                    <h2
                        class="flex justify-between border-b border-border px-4 py-1.5 text-[13px] text-muted-foreground max-md:px-3">
                        <span>{{ day.label }}</span>
                        <span v-if="day.total" class="tabular-nums">{{ timeToText(day.total) }}</span>
                    </h2>
                    <button
                        v-for="session in day.sessions"
                        :key="session.id"
                        type="button"
                        class="block w-full cursor-pointer border-b border-border text-left"
                        :class="session.id === selected?.id ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'"
                        :aria-current="session.id === selected?.id ? 'true' : undefined"
                        @click="selectedId = session.id">
                        <WorldCover :world-id="session.worldId" class="h-24 max-md:hidden" />
                        <span class="flex min-h-13 items-center gap-3 px-4 py-1.5 max-md:min-h-11 max-md:px-3">
                            <span class="min-w-0 flex-1">
                                <span class="block truncate text-sm font-semibold">{{ session.worldName }}</span>
                                <span class="block text-xs tabular-nums opacity-80">{{ timeRange(session) }}</span>
                            </span>
                            <span v-if="lengthOf(session)" class="shrink-0 text-sm font-semibold tabular-nums">
                                {{ timeToText(lengthOf(session)) }}
                            </span>
                        </span>
                    </button>
                </section>
                <p v-if="sessionsLoading" class="flex justify-center py-4"><Spinner /></p>
            </nav>

            <div class="flex min-h-0 min-w-0 flex-1 flex-col">
                <div v-if="selected" class="shrink-0 border-b border-border max-md:max-h-[45%] max-md:overflow-y-auto">
                    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 pt-3 pb-2 max-md:px-3">
                        <h2 class="text-lg font-bold">
                            <button
                                type="button"
                                class="cursor-pointer text-left hover:underline"
                                @click="showWorldDialog(selected.location)">
                                {{ selected.worldName }}
                            </button>
                        </h2>
                        <span class="min-w-0 truncate text-sm text-muted-foreground">{{ accessLabel }}</span>
                        <span v-if="presence.people.length && !isNarrowed" class="text-sm text-muted-foreground">
                            {{ t('new_ui.game_log.people', { count: presence.people.length })
                            }}<template v-if="presence.friendCount">
                                · {{ t('new_ui.game_log.friends', { count: presence.friendCount }) }}</template
                            >
                        </span>
                        <RouterLink
                            v-if="isCurrent(selected)"
                            :to="{ name: 'current-instance' }"
                            class="ml-auto text-sm font-semibold text-primary hover:underline">
                            {{ t('new_ui.game_log.open_current') }}
                        </RouterLink>
                    </div>
                    <!-- A filter or search leaves out some joins and leaves, which would draw false times. -->
                    <SessionPresence
                        v-if="!isNarrowed"
                        class="max-h-[40vh] overflow-y-auto max-md:max-h-none"
                        :presence="presence"
                        :session-id="selected.id"
                        :is-current="isCurrent(selected)" />
                </div>
                <div class="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2 max-md:px-3">
                    <ToggleGroup
                        type="multiple"
                        size="sm"
                        :model-value="sessionsEventFilterSelection"
                        @update:model-value="gameLogStore.handleSessionsEventFilterChange">
                        <ToggleGroupItem value="All">{{ t('view.search.avatar.all') }}</ToggleGroupItem>
                        <ToggleGroupItem
                            v-for="type in gameLogStore.sessionsEventFilterTypes"
                            :key="type"
                            :value="type">
                            {{ t(`view.game_log.filters.${type}`) }}
                        </ToggleGroupItem>
                    </ToggleGroup>
                    <Toggle
                        size="sm"
                        class="ml-auto"
                        :model-value="sessionsVipFilter"
                        @update:model-value="gameLogStore.toggleSessionsVipFilter()">
                        <Star :fill="sessionsVipFilter ? 'currentColor' : 'none'" />
                        {{ t('view.feed.favorites_only_tooltip') }}
                    </Toggle>
                </div>
                <div v-if="selected" class="min-h-0 flex-1 overflow-y-auto">
                    <GameLogSessionsEvent
                        v-for="event in selected.events"
                        :key="eventKey(event)"
                        :event="event"
                        class="border-b border-border px-2 py-1 max-md:px-1" />
                    <p v-if="!selected.events.length" class="px-4 py-6 text-sm text-muted-foreground">
                        {{ t('new_ui.game_log.nothing_logged') }}
                    </p>
                </div>
                <p v-else-if="!sessionsLoading" class="px-4 py-8 text-sm text-muted-foreground">
                    {{ t('new_ui.game_log.empty') }}
                </p>
            </div>
        </div>
    </div>
</template>

<script setup>
    /**
     * The Game Log by visit: the worlds on the left, and for the one picked, who was there and what was logged. It
     * reads the same sessions the store builds for upstream's sessions view; the table view is upstream's page.
     */
    import { computed, ref } from 'vue';
    import { useInfiniteScroll, useIntervalFn, useNow } from '@vueuse/core';
    import { Star } from 'lucide-vue-next';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import dayjs from 'dayjs';

    import { formatDateFilter, parseLocation, timeToText, translateAccessType } from '../../shared/utils';
    import { ToggleGroup, ToggleGroupItem } from '../../components/ui/toggle-group';
    import { useGameLogStore, useGameStore, useUserStore } from '../../stores';
    import { InputGroupSearch } from '../../components/ui/input-group';
    import { Spinner } from '../../components/ui/spinner';
    import { Toggle } from '../../components/ui/toggle';
    import { accessTypeLocaleKeyMap } from '../../shared/constants';
    import { buildPresence } from '../presence';
    import { showWorldDialog } from '../../coordinators/worldCoordinator';

    import DateRangeFilter from '../components/DateRangeFilter.vue';
    import GameLog from '../../views/GameLog/GameLog.vue';
    import GameLogSessionsEvent from '../../views/GameLog/components/GameLogSessionsEvent.vue';
    import PageHeader from '../components/PageHeader.vue';
    import SessionPresence from '../components/SessionPresence.vue';
    import WorldCover from '../components/WorldCover.vue';

    const { t } = useI18n();
    const gameLogStore = useGameLogStore();
    const {
        sessionsViewMode,
        sessionsSegments,
        sessionsLoading,
        sessionsHasMore,
        sessionsSearch,
        sessionsVipFilter,
        sessionsEventFilters,
        sessionsEventFilterSelection,
        sessionsDateRangeActive
    } = storeToRefs(gameLogStore);
    const { isGameRunning } = storeToRefs(useGameStore());
    const { currentUser } = storeToRefs(useUserStore());

    // Minutes are all that is shown, so the session you are in grows every 15 seconds, as upstream's Timer does.
    const now = useNow({ scheduler: (cb) => useIntervalFn(cb, 15000) });

    const isTable = computed(() => sessionsViewMode.value === 'table');

    const selectedId = ref(null);
    const selected = computed(
        () => sessionsSegments.value.find((session) => session.id === selectedId.value) ?? sessionsSegments.value[0]
    );
    const accessLabel = computed(() => {
        const L = parseLocation(selected.value.location);
        const access = translateAccessType(L.accessTypeName, t, accessTypeLocaleKeyMap);
        return [access, selected.value.groupName].filter(Boolean).join(' · ');
    });
    const isNarrowed = computed(
        () =>
            sessionsVipFilter.value ||
            sessionsEventFilters.value.length > 0 ||
            String(sessionsSearch.value ?? '').trim() !== ''
    );

    // The newest visit has no stored duration until you leave it. A search or date range can put an older one first.
    const isCurrent = (session) =>
        isGameRunning.value &&
        !(session.duration > 0) &&
        !isNarrowed.value &&
        !sessionsDateRangeActive.value &&
        session === sessionsSegments.value[0];
    const lengthOf = (session) =>
        session.duration > 0
            ? session.duration
            : isCurrent(session)
              ? Math.max(0, now.value.getTime() - Date.parse(session.created_at))
              : 0;

    const presence = computed(() =>
        buildPresence(selected.value, {
            endsAt: isCurrent(selected.value) ? now.value.getTime() : 0,
            currentUserId: currentUser.value.id
        })
    );

    const clock = (value) => formatDateFilter(value, 'time');
    function timeRange(session) {
        const from = clock(session.created_at);
        if (isCurrent(session)) {
            return `${from} – ${t('new_ui.game_log.now')}`;
        }
        return session.duration > 0
            ? `${from} – ${clock(new Date(Date.parse(session.created_at) + session.duration).toISOString())}`
            : from;
    }

    const days = computed(() => {
        const groups = new Map();
        for (const session of sessionsSegments.value) {
            const day = dayjs(session.created_at);
            const key = day.format('YYYY-MM-DD');
            if (!groups.has(key)) {
                groups.set(key, { key, label: dayLabel(day), total: 0, sessions: [] });
            }
            const group = groups.get(key);
            group.sessions.push(session);
            group.total += lengthOf(session);
        }
        return [...groups.values()];
    });

    function dayLabel(day) {
        const today = dayjs(now.value);
        if (day.isSame(today, 'day')) {
            return t('new_ui.game_log.today');
        }
        if (day.isSame(today.subtract(1, 'day'), 'day')) {
            return t('new_ui.game_log.yesterday');
        }
        return formatDateFilter(day.toISOString(), 'date');
    }

    const eventKey = (event) =>
        `${event.type}:${event.created_at}:${event.userId || event.displayName || event.videoUrl || event.count}`;

    function onSearchInput(value) {
        sessionsSearch.value = value;
        if (!String(value ?? '').trim()) {
            gameLogStore.setSessionsSearch('');
        }
    }

    const listRef = ref(null);
    useInfiniteScroll(listRef, () => gameLogStore.loadMoreSessionsSegments(), {
        distance: 320,
        canLoadMore: () => sessionsHasMore.value && !sessionsLoading.value && sessionsSegments.value.length > 0
    });
</script>

<style scoped>
    /* Upstream's own switch between the two views: the page header has it. */
    .new-ui-fill :deep([data-slot='toggle-group']:has(.lucide-logs)) {
        display: none;
    }
</style>

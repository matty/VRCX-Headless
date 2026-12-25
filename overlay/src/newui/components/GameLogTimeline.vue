<template>
    <div ref="root" class="log-timeline">
        <section v-for="(day, index) in days" :key="day.key">
            <h2 class="log-day">
                {{ dayName(day.date, locale) }}
                <span v-if="isWhole(index)" class="log-day__sum">{{ summary(day) }}</span>
            </h2>
            <GameLogVisit
                v-for="visit in day.visits"
                :key="visit.id"
                :visit="visit"
                :is-latest="visit === segments[0]"
                :is-filtered="isFiltered" />
        </section>
    </div>
</template>

<script setup>
    /** The Game Log's visits down a line, newest first, under a heading per day. */
    import { computed, ref, watch } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import { dayName, groupVisitsByDay } from '../gameLogDays';
    import { timeToText } from '../../shared/utils';
    import { useGameLogStore } from '../../stores';

    import GameLogVisit from './GameLogVisit.vue';

    const props = defineProps({
        segments: { type: /** @type {import('vue').PropType<any[]>} */ (Array), required: true }
    });

    const { t, locale } = useI18n();
    const gameLogStore = useGameLogStore();
    const { sessionsLoading, sessionsHasMore, sessionsVipFilter, sessionsSearch, sessionsEventFilterSelection } =
        storeToRefs(gameLogStore);

    const root = ref(null);
    const days = computed(() => groupVisitsByDay(props.segments));
    const isFiltered = computed(
        () =>
            sessionsVipFilter.value ||
            Boolean(String(sessionsSearch.value ?? '').trim()) ||
            !sessionsEventFilterSelection.value.includes('All')
    );

    /** A day is summed up only once all of it is there: not while a filter hides visits or older ones are to come. */
    const isWhole = (index) => !isFiltered.value && (index < days.value.length - 1 || !sessionsHasMore.value);

    const summary = (day) =>
        [
            t('new_ui.game_log.visits', { count: day.visits.length }, day.visits.length),
            day.duration && timeToText(day.duration)
        ]
            .filter(Boolean)
            .join(' · ');

    // Upstream loads more as its list scrolls. Folded visits may not fill the window, and then nothing scrolls.
    let filledWith = 0;
    watch(
        [() => props.segments.length, sessionsLoading],
        ([count, loading]) => {
            const list = root.value?.parentElement;
            if (!list || loading || isFiltered.value || !sessionsHasMore.value || count === filledWith) {
                return;
            }
            if (list.clientHeight > 0 && list.scrollHeight <= list.clientHeight + 16) {
                filledWith = count;
                gameLogStore.loadMoreSessionsSegments();
            }
        },
        { immediate: true, flush: 'post' }
    );
</script>

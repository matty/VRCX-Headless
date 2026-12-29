<template>
    <section v-if="isShown" class="new-ui-away" :aria-label="t('new_ui.away.title')">
        <div class="flex items-stretch">
            <button type="button" class="new-ui-away__head" :aria-expanded="isOpen" @click="isOpen = !isOpen">
                <ChevronRight class="new-ui-away__chevron" aria-hidden="true" />
                <span class="flex min-w-0 flex-1 flex-col gap-px">
                    <span class="text-[13px] leading-[18px] font-semibold">{{ t('new_ui.away.title') }}</span>
                    <span class="truncate text-xs leading-[17px] text-muted-foreground">{{
                        awayLine(awayCard, t)
                    }}</span>
                </span>
            </button>
            <button
                type="button"
                class="new-ui-away__dismiss"
                :aria-label="t('new_ui.away.dismiss')"
                :title="t('new_ui.away.dismiss')"
                @click="dismiss">
                <X class="size-4" aria-hidden="true" />
            </button>
        </div>
        <div v-if="isOpen" class="pb-2">
            <p v-if="note" class="mx-2.5 mt-0.5 mb-1.5 rounded-sm bg-secondary px-2.5 py-2 text-xs leading-[17px]">
                {{ note }}
            </p>
            <AwayRow v-for="item in layout.rows" :key="keyOf(item)" :item="item" :time="timeOf(item.at)" />
            <div v-for="group in layout.groups" :key="group.kind">
                <button
                    type="button"
                    class="new-ui-away__group"
                    :aria-expanded="openGroup === group.kind"
                    @click="openGroup = openGroup === group.kind ? '' : group.kind">
                    <ChevronRight class="new-ui-away__chevron" aria-hidden="true" />
                    <span>{{ t(`new_ui.away.group.${group.kind}`) }}</span>
                    <span class="text-muted-foreground tabular-nums">{{ group.count }}</span>
                </button>
                <template v-if="openGroup === group.kind">
                    <AwayRow v-for="item in group.rows" :key="keyOf(item)" :item="item" :time="timeOf(item.at)" />
                    <button
                        v-if="group.count > group.rows.length"
                        type="button"
                        class="new-ui-away__all"
                        @click="router.push({ name: group.page })">
                        {{ t('new_ui.away.see_all', { count: group.count, page: pageName(group.page) }) }}
                    </button>
                </template>
            </div>
            <p class="mx-3 mt-2 mb-0.5 text-xs leading-[17px] text-muted-foreground">
                {{ t('new_ui.away.since', { time: timeOf(awayCard.since), length: awayLength(awayCard, t) }) }}
            </p>
        </div>
    </section>
</template>

<script setup>
    /**
     * "While you were away", the first row of the friends panel: one folded line until it is clicked. It never opens
     * by itself, and only the cross takes it away.
     */
    import { ChevronRight, X } from 'lucide-vue-next';
    import { computed } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';

    import { awayLength, awayLine, isInDays, layoutAway, outageNote } from '../awaySummary';
    import { awayCard, dismissAwayCard } from '../../services/awaySummary';
    import { formatDate } from '../../shared/utils/dateFormatters';
    import { formatDateFilter } from '../../shared/utils';
    import { isShown, isOpen, openGroup } from '../useAwayCard';

    import AwayRow from './AwayRow.vue';

    const { t, locale } = useI18n();
    const router = useRouter();

    const layout = computed(() => layoutAway(awayCard.value));
    const note = computed(() => outageNote(awayCard.value, t, timeOf));

    const keyOf = (item) => `${item.kind}:${item.userId}`;
    const pageName = (page) => t(page === 'friend-log' ? 'nav_tooltip.friend_log' : 'nav_tooltip.notification');

    /** The time of day, or the day once the absence is longer than one. */
    function timeOf(time) {
        return isInDays(awayCard.value)
            ? formatDate(new Date(time), locale.value, { day: 'numeric', month: 'short' })
            : formatDateFilter(time, 'time');
    }

    function dismiss() {
        isOpen.value = false;
        openGroup.value = '';
        void dismissAwayCard();
    }
</script>

<template>
    <div class="recap-page x-container flex flex-col gap-3">
        <!-- The New UI's page header says this instead (newui.css). -->
        <div class="flex items-center gap-2">
            <Button variant="ghost" size="sm" class="mr-1" @click="router.push({ name: 'tools' })">
                <ArrowLeft />
                {{ t('nav_tooltip.tools') }}
            </Button>
            <span class="header">{{ t('view.recap.header') }}</span>
        </div>

        <div class="flex flex-wrap items-center gap-2">
            <ToggleGroup
                variant="outline"
                type="single"
                :model-value="period"
                :aria-label="t('view.recap.period')"
                @update:model-value="setPeriod">
                <ToggleGroupItem v-for="name in RECAP_PERIODS" :key="name" :value="name">
                    {{ t(`view.recap.${name}`) }}
                </ToggleGroupItem>
            </ToggleGroup>
            <div class="flex items-center gap-1">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :aria-label="t('view.recap.previous')"
                    :disabled="isFirst"
                    @click="step(-1)">
                    <ChevronLeft />
                </Button>
                <span class="min-w-36 text-center text-sm font-semibold tabular-nums" aria-live="polite">{{
                    periodName(period, range, locale)
                }}</span>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :aria-label="t('view.recap.next')"
                    :disabled="followsNow"
                    @click="step(1)">
                    <ChevronRight />
                </Button>
            </div>
        </div>

        <div
            v-if="hasFailed"
            role="alert"
            class="flex flex-wrap items-center gap-3 rounded-xl bg-(--profile-card) p-6 text-sm">
            <span class="text-muted-foreground">{{ t('view.recap.failed') }}</span>
            <Button variant="outline" size="sm" @click="load">{{ t('view.recap.retry') }}</Button>
        </div>
        <div
            v-else-if="!recap"
            class="flex flex-col items-center gap-3 p-10 text-center text-sm"
            role="status"
            :aria-label="isSlow ? undefined : t('view.recap.loading')">
            <Spinner class="size-6" />
            <div v-if="isSlow">
                <p class="font-semibold">{{ t('view.recap.preparing') }}</p>
                <p class="text-muted-foreground">{{ t('view.recap.preparing_detail') }}</p>
            </div>
        </div>

        <div
            v-if="recap && !hasFailed && isSlow"
            role="status"
            class="flex items-center gap-3 rounded-xl bg-(--profile-card) px-4 py-3 text-sm">
            <Spinner class="size-4 shrink-0" />
            <span>
                <span class="font-semibold">{{ t('view.recap.preparing') }}</span>
                <span class="ml-2 text-muted-foreground">{{ t('view.recap.preparing_detail') }}</span>
            </span>
        </div>
        <!-- The period before stays, faded, until the new numbers are there, so stepping through does not flicker. -->
        <div
            v-if="recap && !hasFailed"
            class="flex flex-col gap-3"
            :class="{ 'opacity-50': isLoading }"
            :aria-busy="isLoading">
            <div v-if="isEmpty" class="rounded-xl bg-(--profile-card) p-6 text-sm text-muted-foreground">
                {{ t('view.recap.empty') }}
            </div>
            <template v-else>
                <dl class="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <div v-for="total in totals" :key="total.label" class="rounded-xl bg-(--profile-card) p-3 px-4">
                        <dt class="text-xs text-muted-foreground">{{ total.label }}</dt>
                        <dd class="text-xl font-bold tabular-nums">{{ total.value }}</dd>
                    </div>
                </dl>
            </template>

            <div v-if="!isEmpty || lists.notSeen.length" class="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
                <template v-if="!isEmpty">
                    <RecapPanel
                        :title="t('view.recap.worlds')"
                        :empty="t('view.recap.worlds_empty')"
                        :rows="lists.worlds" />
                    <RecapPanel
                        :title="t('view.recap.people')"
                        :empty="t('view.recap.people_empty')"
                        :rows="lists.people" />
                    <RecapPanel
                        :title="t('view.recap.new_friends')"
                        :hint="t('view.recap.new_friends_hint')"
                        :empty="t('view.recap.new_friends_empty')"
                        :more="moreThan(recap.newFriendCount, lists.newFriends)"
                        :rows="lists.newFriends" />
                </template>
                <RecapPanel
                    :title="t('view.recap.not_seen')"
                    :count="recap.notSeenCount ? number(recap.notSeenCount) : ''"
                    :hint="t('view.recap.not_seen_hint', { date: dateOf(recap.notSeenSince) })"
                    :empty="t('view.recap.not_seen_empty')"
                    :rows="lists.notSeen" />
            </div>

            <ul class="flex flex-col gap-1 px-1 pb-2 text-xs text-muted-foreground">
                <li>{{ t('view.recap.note') }}</li>
                <li v-if="isPartlyRecorded">
                    {{ t('view.recap.note_first', { date: dateOf(recap.firstRecordedAt) }) }}
                </li>
                <li v-if="recap.unendedVisits">
                    {{ t('view.recap.note_unended', { count: number(recap.unendedVisits) }, recap.unendedVisits) }}
                </li>
            </ul>
        </div>
    </div>
</template>

<script setup>
    /**
     * Your week, month or year in VRChat, from what VRCX has recorded: the time, the worlds, the people, new friends
     * and friends you have not met lately. The numbers come from `getRecap` (`src/services/recap.js`), which asks
     * this computer's database in local mode and the VRCX server everywhere else.
     */
    import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-vue-next';
    import { computed, onActivated, ref, shallowRef, watch } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';

    import { Button } from '@/components/ui/button';
    import { Spinner } from '@/components/ui/spinner';
    import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

    import { showUserDialog } from '../../coordinators/userCoordinator';
    import { showWorldDialog } from '../../coordinators/worldCoordinator';
    import { getRecap } from '../../services/recap.js';
    import { timeToText } from '../../shared/utils';
    import { useAppearanceSettingsStore, useUserStore } from '../../stores';
    import { useUserDisplay } from '../../composables/useUserDisplay';
    import { periodAt, periodName, RECAP_PERIODS, stepPeriod } from './recapPeriod';

    import RecapPanel from './RecapPanel.vue';

    const { t, locale } = useI18n();
    const router = useRouter();
    const { weekStartsOn } = storeToRefs(useAppearanceSettingsStore());
    const { cachedUsers } = useUserStore();
    const { userImage } = useUserDisplay();

    /** @type {import('vue').Ref<import('./recapPeriod').RecapPeriod>} */
    const period = ref('week');
    /** A moment in the period shown. */
    const anchor = shallowRef(new Date());
    /** Whether it is the running one, which moves on with the clock when the page is opened again. */
    const followsNow = ref(true);
    /** @type {import('vue').ShallowRef<import('../../services/recap.js').Recap | null>} */
    const recap = shallowRef(null);
    const isLoading = ref(false);
    const hasFailed = ref(false);
    /** Whether the read takes long enough to say so. */
    const isSlow = ref(false);

    const range = computed(() => periodAt(period.value, anchor.value, weekStartsOn.value));
    const isFirst = computed(
        () => !!recap.value?.firstRecordedAt && range.value.from.getTime() <= recap.value.firstRecordedAt
    );
    const isEmpty = computed(() => !recap.value.visits && !recap.value.peopleCount && !recap.value.newFriendCount);
    const isPartlyRecorded = computed(
        () => recap.value.firstRecordedAt > recap.value.from && recap.value.firstRecordedAt < recap.value.to
    );

    const number = (value) => value.toLocaleString(locale.value);
    const dateOf = (time) => new Date(time).toLocaleDateString(locale.value, { dateStyle: 'medium' });
    /** How long, or nothing where no end was seen: "0s" would read as a measurement. */
    const time = (value) => (value > 0 ? timeToText(value) : '');

    const totals = computed(() => [
        { label: t('view.recap.total_time'), value: time(recap.value.timeMs) || '–' },
        { label: t('view.recap.total_worlds'), value: number(recap.value.worldCount) },
        { label: t('view.recap.total_people'), value: number(recap.value.peopleCount) },
        { label: t('view.recap.new_friends'), value: number(recap.value.newFriendCount) }
    ]);

    function personRow({ userId, displayName }, extra) {
        return {
            key: userId || `name:${displayName}`,
            name: displayName || userId,
            image: userImage(cachedUsers.get(userId), true),
            // A log from before VRChat wrote user ids has a name only, and nobody to open.
            open: userId ? () => showUserDialog(userId) : undefined,
            ...extra
        };
    }

    const lists = computed(() => ({
        worlds: recap.value.worlds.map(({ worldId, worldName, timeMs, visits }) => ({
            key: worldId,
            worldId,
            name: worldName || t('view.recap.unknown_world'),
            detail: t('view.recap.visits', { count: number(visits) }, visits),
            value: time(timeMs),
            open: () => showWorldDialog(worldId)
        })),
        people: recap.value.people.map((person) =>
            personRow(person, {
                detail: t('view.recap.instances', { count: number(person.instances) }, person.instances),
                value: time(person.timeMs)
            })
        ),
        newFriends: recap.value.newFriends.map((friend) => personRow(friend, { value: dateOf(friend.since) })),
        notSeen: recap.value.notSeen.map((friend) =>
            personRow(friend, {
                detail: t('view.recap.last_seen', { date: dateOf(friend.lastSeen) }),
                value: time(friend.timeMs)
            })
        )
    }));

    function moreThan(count, rows) {
        return count > rows.length ? t('view.recap.more', { count: number(count - rows.length) }) : '';
    }

    /** A read that is over sooner says nothing. */
    const QUIET_MS = 1000;

    let latest = 0;
    let slowTimer;
    async function load() {
        const request = ++latest;
        isLoading.value = true;
        clearTimeout(slowTimer);
        slowTimer = setTimeout(() => (isSlow.value = true), QUIET_MS);
        try {
            const answer = await getRecap({ from: range.value.from.getTime(), to: range.value.to.getTime() });
            if (request === latest) {
                recap.value = answer;
                hasFailed.value = false;
            }
        } catch (err) {
            console.error('Recap: could not load the numbers', err);
            if (request === latest) {
                hasFailed.value = true;
            }
        } finally {
            if (request === latest) {
                isLoading.value = false;
                clearTimeout(slowTimer);
                isSlow.value = false;
            }
        }
    }

    function showAt(date) {
        const now = new Date();
        followsNow.value = periodAt(period.value, date, weekStartsOn.value).to > now;
        anchor.value = followsNow.value ? now : date;
    }

    /** @param {unknown} name Empty when the picked one is clicked again */
    function setPeriod(name) {
        const picked = RECAP_PERIODS.find((item) => item === name);
        if (picked) {
            period.value = picked;
            showAt(anchor.value);
        }
    }

    /** @param {-1 | 1} direction */
    function step(direction) {
        showAt(stepPeriod(range.value, direction));
    }

    watch(() => `${range.value.from.getTime()}-${range.value.to.getTime()}`, load);
    // The layout keeps pages alive: opened again, the running period has moved on.
    onActivated(() => {
        if (followsNow.value) {
            anchor.value = new Date();
        }
        void load();
    });
</script>

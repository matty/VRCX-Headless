<template>
    <div class="flex h-full min-h-0 flex-col bg-background">
        <template v-if="!snapshot">
            <PageHeader :title="t('view.current_instance.header')" />
            <p class="px-4 py-8 text-sm text-muted-foreground">{{ t('view.current_instance.empty') }}</p>
        </template>
        <div v-else class="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
            <div class="flex min-w-0 flex-1 flex-col lg:overflow-y-auto">
                <button
                    type="button"
                    class="block w-full shrink-0 cursor-pointer"
                    :aria-label="t('new_ui.feed.open_world', { world: worldName })"
                    @click="showWorldDialog(cardLocation.tag)">
                    <WorldCover :world-id="cardLocation.worldId" large class="h-[34vh] min-h-40 max-md:h-44" />
                </button>
                <header
                    class="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-3 max-md:px-3">
                    <div class="min-w-0 flex-1 max-md:basis-full">
                        <h1 class="truncate text-xl font-bold tracking-tight" :title="worldName">{{ worldName }}</h1>
                        <p v-if="!snapshot.gameRunning" class="text-sm text-muted-foreground">
                            {{ t('view.current_instance.last_known', { time: lastSeen }) }}
                        </p>
                        <InstanceName
                            v-else
                            class="text-sm"
                            :location-object="cardLocation"
                            :display-name="instance.displayName"
                            :current-user-id="currentUser.id" />
                    </div>
                    <InstanceInfo
                        class="text-sm"
                        :location="cardLocation.tag"
                        :instance="instance"
                        :friendcount="friendCount"
                        :players="barPlayers" />
                    <InstanceActionBar
                        :location="cardLocation.tag"
                        :shortname="cardLocation.shortName"
                        :instance="instance"
                        :refresh-tooltip="t('dialog.user.info.refresh_instance_info')"
                        :on-refresh="refreshInstance" />
                </header>
                <div
                    class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 max-md:px-3">
                    <h2 class="text-sm font-semibold">
                        {{
                            t(
                                snapshot.gameRunning
                                    ? 'new_ui.current_instance.people_here'
                                    : 'new_ui.current_instance.people_last_known',
                                { count: here.length }
                            )
                        }}
                    </h2>
                    <ToggleGroup
                        type="single"
                        size="sm"
                        :aria-label="t('new_ui.current_instance.sort')"
                        :model-value="order"
                        @update:model-value="(value) => (order = value || order)">
                        <ToggleGroupItem v-for="key in PEOPLE_ORDERS" :key="key" :value="key">
                            {{ t(`new_ui.current_instance.sort_${key}`) }}
                        </ToggleGroupItem>
                    </ToggleGroup>
                </div>
                <div class="grid shrink-0 grid-cols-[repeat(auto-fill,minmax(min(250px,100%),1fr))]">
                    <PersonTile
                        v-for="person in here"
                        :key="person.user.id"
                        :user="person.user"
                        :relation="person.relation"
                        :is-creator="person.user.id === cardLocation.userId"
                        @visible="loadUser" />
                </div>
                <template v-if="gone.length">
                    <h2
                        class="shrink-0 border-b border-border bg-card px-4 py-1.5 text-[13px] text-muted-foreground max-md:px-3">
                        {{ t('new_ui.current_instance.already_left') }}
                    </h2>
                    <div class="grid shrink-0 grid-cols-[repeat(auto-fill,minmax(min(250px,100%),1fr))]">
                        <PersonTile
                            v-for="person in gone"
                            :key="person.user.id"
                            has-left
                            :user="person.user"
                            :relation="person.relation"
                            :is-creator="person.user.id === cardLocation.userId"
                            @visible="loadUser" />
                    </div>
                </template>
            </div>

            <aside
                class="w-80 shrink-0 overflow-y-auto border-l border-border bg-card max-xl:w-64 max-lg:w-full max-lg:overflow-visible max-lg:border-t max-lg:border-l-0">
                <section v-if="snapshot.gameRunning && nowPlaying.name" class="border-b border-border p-4">
                    <h2 class="text-[13px] text-muted-foreground">{{ t('new_ui.current_instance.now_playing') }}</h2>
                    <p class="mt-0.5 font-semibold break-words">{{ nowPlaying.name }}</p>
                    <p v-if="nowPlaying.remainingText" class="text-[13px] text-muted-foreground tabular-nums">
                        {{ nowPlaying.remainingText }}
                    </p>
                </section>
                <section v-if="snapshot.gameRunning && capacity" class="border-b border-border p-4">
                    <h2 class="mb-2.5 font-bold">
                        {{
                            capacity > here.length
                                ? t('new_ui.current_instance.room_for', { count: capacity - here.length })
                                : t('new_ui.current_instance.full')
                        }}
                    </h2>
                    <div
                        role="img"
                        :aria-label="t('new_ui.current_instance.taken', { taken: here.length, capacity })"
                        class="grid grid-cols-12 gap-[3px]">
                        <span v-for="(seat, index) in seats" :key="index" class="h-4" :class="seat" />
                    </div>
                </section>
                <dl class="border-b border-border px-4 py-2 text-sm">
                    <div v-for="fact in facts" :key="fact.label" class="flex justify-between gap-4 py-1.5">
                        <dt class="shrink-0 text-muted-foreground">{{ fact.label }}</dt>
                        <dd class="min-w-0 truncate text-right">
                            <Timer v-if="fact.since" :epoch="fact.since" />
                            <template v-else>{{ fact.value }}</template>
                        </dd>
                    </div>
                    <div v-if="cardLocation.userId || cardLocation.groupId" class="flex justify-between gap-4 py-1.5">
                        <dt class="shrink-0 text-muted-foreground">{{ t('new_ui.current_instance.opened_by') }}</dt>
                        <dd class="flex min-w-0 justify-end">
                            <InstanceCreator
                                v-if="cardLocation.userId"
                                :user-id="cardLocation.userId"
                                :user="cardLocation.user" />
                            <InstanceGroup v-else :group-id="cardLocation.groupId" />
                        </dd>
                    </div>
                </dl>
                <RouterLink
                    :to="{ name: 'game-log' }"
                    class="flex min-h-11 items-center justify-between px-4 text-sm hover:bg-accent">
                    {{ t('new_ui.current_instance.open_game_log') }}
                    <ArrowRight class="size-4 text-muted-foreground" />
                </RouterLink>
            </aside>
        </div>
    </div>
</template>

<script setup>
    /** Everyone in your instance, from the same snapshot as the current page (`useCurrentInstanceDetails`). */
    import { computed, ref } from 'vue';
    import { ArrowRight } from 'lucide-vue-next';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import { accessTypeLocaleKeyMap, regionLocaleKeyMap } from '../../shared/constants';
    import { PEOPLE_ORDERS, orderPeople } from '../orderPeople';
    import { timeToText, translateAccessType } from '../../shared/utils';
    import { ToggleGroup, ToggleGroupItem } from '../../components/ui/toggle-group';
    import { showWorldDialog } from '../../coordinators/worldCoordinator';
    import { useCurrentInstanceDetails } from '../../composables/useCurrentInstanceDetails';
    import { useGameLogStore } from '../../stores';

    import InstanceActionBar from '../../components/InstanceActionBar.vue';
    import InstanceCreator from '../../components/InstanceCreator.vue';
    import InstanceGroup from '../../components/InstanceGroup.vue';
    import InstanceInfo from '../../components/InstanceInfo.vue';
    import InstanceName from '../../components/InstanceName.vue';
    import PageHeader from '../components/PageHeader.vue';
    import PersonTile from '../components/PersonTile.vue';
    import Timer from '../../components/Timer.vue';
    import WorldCover from '../components/WorldCover.vue';

    // Past this the seats would be too many to read; the player count in the header still says it.
    const MAX_SEATS = 96;

    const { t } = useI18n();
    const {
        snapshot,
        currentUser,
        friends,
        instance,
        refreshInstance,
        lastSeen,
        cardLocation,
        users,
        barPlayers,
        friendCount,
        loadUser
    } = useCurrentInstanceDetails();
    const { nowPlaying } = storeToRefs(useGameLogStore());

    const order = ref(PEOPLE_ORDERS[0]);

    const worldName = computed(
        () => instance.value.world?.name || snapshot.value?.worldName || cardLocation.value.worldId
    );

    const relationOf = (userId) =>
        userId === currentUser.value.id ? 'you' : friends.value.has(userId) ? 'friend' : '';
    const leftIds = computed(
        () => new Set((snapshot.value?.players ?? []).filter((p) => p.leftTime).map((p) => p.userId))
    );
    const people = computed(() => users.value.map((user) => ({ user, relation: relationOf(user.id) })));
    const here = computed(() =>
        orderPeople(
            people.value.filter(({ user }) => !leftIds.value.has(user.id)),
            order.value
        )
    );
    // `users` already lists those who left with the latest first.
    const gone = computed(() => people.value.filter(({ user }) => leftIds.value.has(user.id)));

    const capacity = computed(() => Number(instance.value.capacity || instance.value.world?.capacity) || 0);
    const seats = computed(() => {
        if (capacity.value > MAX_SEATS) {
            return [];
        }
        const known = here.value.filter((person) => person.relation).length;
        return Array.from({ length: Math.max(capacity.value, here.value.length) }, (_, index) =>
            index < known ? 'bg-primary' : index < here.value.length ? 'bg-muted-foreground/70' : 'bg-muted'
        );
    });

    const facts = computed(() => {
        const L = cardLocation.value;
        const platforms = instance.value.platforms ?? {};
        const you = here.value.find((person) => person.relation === 'you')?.user;
        const label = (key) => t(`new_ui.current_instance.${key}`);
        return [
            you && {
                label: label('your_time'),
                since: you.$frozenAt ? 0 : you.$location_at,
                value: you.$frozenAt ? timeToText(Math.max(0, you.$frozenAt - you.$location_at)) : ''
            },
            {
                label: label('who_can_join'),
                value: translateAccessType(L.accessTypeName, t, accessTypeLocaleKeyMap)
            },
            regionLocaleKeyMap[L.region || 'us'] && {
                label: label('region'),
                value: t(regionLocaleKeyMap[L.region || 'us'])
            },
            platforms.standalonewindows && { label: label('on_pc'), value: platforms.standalonewindows },
            platforms.android && { label: label('on_android'), value: platforms.android },
            platforms.ios && { label: label('on_ios'), value: platforms.ios }
        ].filter(Boolean);
    });
</script>

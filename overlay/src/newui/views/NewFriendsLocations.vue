<template>
    <div class="flex h-full min-h-0 flex-col bg-background">
        <PageHeader
            :title="t('nav_tooltip.friends_locations')"
            :detail="t('new_ui.friends_locations.summary', { rooms: rooms.length }, rooms.length)">
            <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                class="max-md:w-full"
                :aria-label="t('new_ui.friends_locations.show')"
                :model-value="needle ? '' : segment"
                @update:model-value="pickSegment">
                <ToggleGroupItem
                    v-for="option in segments"
                    :key="option.value"
                    :value="option.value"
                    class="gap-1.5 px-3 max-md:flex-1 max-md:px-1">
                    {{ option.label }}
                    <span class="text-xs tabular-nums opacity-75">{{ option.count }}</span>
                </ToggleGroupItem>
            </ToggleGroup>
            <InputGroupSearch
                v-model="search"
                size="sm"
                clearable
                class="w-60 max-md:w-full"
                :placeholder="t('view.friends_locations.search_placeholder')" />
        </PageHeader>

        <div ref="scroller" class="min-h-0 flex-1 overflow-y-auto">
            <!-- Each panel's shadow is its right and bottom line, so panels in a row share one. -->
            <div
                v-if="rooms.length"
                class="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] border-b border-border">
                <article
                    v-for="room in rooms"
                    :key="room.location"
                    class="flex min-w-0 flex-col shadow-[1px_0_0_var(--border),0_1px_0_var(--border)]">
                    <RoomHeading :room="room" />
                    <FriendTile v-for="friend in room.friends" :key="friend.id" :friend="friend" show-time />
                </article>
            </div>
            <FriendGrid :title="t('new_ui.friends_locations.elsewhere')" :friends="sections.elsewhere" />
            <FriendGrid :title="t('new_ui.friends_locations.active')" :friends="sections.active" />
            <FriendGrid :title="t('new_ui.friends_locations.offline')" :friends="sections.offline" />
            <p v-if="!shown.length" class="px-4 py-10 text-center text-sm text-muted-foreground">
                {{ needle ? t('new_ui.friends_locations.no_match') : t('new_ui.friends_locations.nobody') }}
            </p>
        </div>
    </div>
</template>

<script setup>
    /**
     * Who is where: a panel for each instance friends are in, then friends whose instance is hidden or who are not in
     * one.
     */
    import { computed, ref, watch } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import { arrangeFriends, friendMatches, pickedFavoriteIds } from '../friendSections';
    import { useAppearanceSettingsStore, useFavoriteStore, useFriendStore, useLocationStore } from '../../stores';
    import { ToggleGroup, ToggleGroupItem } from '../../components/ui/toggle-group';
    import { InputGroupSearch } from '../../components/ui/input-group';
    import { useRooms } from '../useRooms';

    import FriendGrid from '../components/FriendGrid.vue';
    import FriendTile from '../components/FriendTile.vue';
    import PageHeader from '../components/PageHeader.vue';
    import RoomHeading from '../components/RoomHeading.vue';

    const { t } = useI18n();
    const { onlineFriends, allFavoriteOnlineFriends, allFavoriteFriendIds, activeFriends, offlineFriends } =
        storeToRefs(useFriendStore());
    const { groupedByGroupKeyFavoriteFriends, localFriendFavorites } = storeToRefs(useFavoriteStore());
    const { sidebarFavoriteGroups } = storeToRefs(useAppearanceSettingsStore());
    const { lastLocation } = storeToRefs(useLocationStore());
    const { describeRoom, worldNameOf } = useRooms();

    const segment = ref('online');
    const search = ref('');
    const scroller = ref(null);
    const needle = computed(() => search.value.trim().toLowerCase());

    // The two lists overlap or not depending on the friends panel's settings; arrangeFriends drops repeats.
    const online = computed(() => [
        ...new Map(
            [...allFavoriteOnlineFriends.value, ...onlineFriends.value].map((friend) => [friend.id, friend])
        ).values()
    ]);
    const favorites = computed(() => {
        const ids = pickedFavoriteIds(
            sidebarFavoriteGroups.value,
            allFavoriteFriendIds.value,
            groupedByGroupKeyFavoriteFriends.value,
            localFriendFavorites.value
        );
        return online.value.filter((friend) => ids.has(friend.id));
    });
    const lists = computed(() => ({
        online: online.value,
        favorites: favorites.value,
        active: activeFriends.value,
        offline: offlineFriends.value
    }));
    const segments = computed(() =>
        Object.entries(lists.value).map(([value, list]) => ({
            value,
            label: t(`new_ui.friends_locations.segments.${value}`),
            count: list.length
        }))
    );

    // A search looks through every friend, whichever list is picked.
    const shown = computed(() => {
        const list = needle.value
            ? [...online.value, ...activeFriends.value, ...offlineFriends.value].filter((friend) =>
                  friendMatches(friend, worldNameOf(friend.ref?.$location?.tag ?? '', []), needle.value)
              )
            : lists.value[segment.value];
        return list.filter((friend) => friend.ref);
    });
    const sections = computed(() => arrangeFriends(shown.value, lastLocation.value));
    const rooms = computed(() => sections.value.rooms.map(describeRoom));

    // Unpicking the open list, or picking one during a search, both mean "show that list".
    function pickSegment(value) {
        search.value = '';
        segment.value = value || segment.value;
    }

    watch([segment, needle], () => {
        scroller.value?.scrollTo({ top: 0 });
    });
</script>

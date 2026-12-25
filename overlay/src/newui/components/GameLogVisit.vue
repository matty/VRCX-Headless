<template>
    <div class="log-visit" :data-open="isOpen && hasEvents ? '' : undefined" :data-live="isLive ? '' : undefined">
        <span class="log-visit__time" :title="formatDateFilter(visit.created_at, 'long')">
            {{ formatDateFilter(visit.created_at, 'time') }}
        </span>
        <div class="log-visit__body">
            <div class="log-visit__heading" @click="toggle">
                <WorldCover :world-id="isHidden ? '' : room.worldId" class="log-visit__picture" />
                <ContextMenu>
                    <ContextMenuTrigger as-child :disabled="isHidden || !room.worldId">
                        <span class="log-visit__text">
                            <span v-if="isHidden" class="log-visit__name">
                                {{ t('dialog.user.info.instance_age_restricted') }}
                            </span>
                            <button
                                v-else
                                type="button"
                                class="log-visit__name"
                                :title="worldName"
                                @click.stop="showWorldDialog(visit.location)">
                                {{ worldName }}
                            </button>
                            <span class="log-visit__detail">
                                <i v-if="region && !isHidden" class="flags" :class="region" />
                                <button
                                    v-if="groupName"
                                    type="button"
                                    class="log-visit__group"
                                    :title="groupName"
                                    @click.stop="showGroupDialog(parsed.groupId)">
                                    {{ groupName }}
                                </button>
                                <span class="shrink-0">{{ groupName ? `· ${detail}` : detail }}</span>
                            </span>
                        </span>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                        <WorldActionMenuItems
                            :can-open-instance-in-game="canOpenInstanceInGame"
                            :show-share="true"
                            :show-previous-instances="true"
                            @view-details="showWorldDialog(visit.location)"
                            @share="shareWorld"
                            @new-instance="showWorldDialog(parsed.tag, parsed.shortName)"
                            @self-invite="runNewInstanceSelfInviteFlow(parsed.worldId)"
                            @show-previous-instances="showPreviousInstancesInfoDialog(visit.location)" />
                    </ContextMenuContent>
                </ContextMenu>
                <span class="log-visit__counts">
                    <span
                        v-for="{ type, count, icon } in counts"
                        :key="type"
                        :title="t(`view.game_log.filters.${type}`)">
                        <component :is="icon" class="size-3.5" />{{ count }}
                    </span>
                </span>
                <span class="log-visit__duration">{{ isLive ? t('common.current_session') : durationText }}</span>
                <button
                    type="button"
                    class="log-visit__fold"
                    :class="{ invisible: !hasEvents }"
                    :aria-expanded="isOpen"
                    :aria-label="worldName"
                    @click.stop="toggle">
                    <ChevronRight class="size-4 transition-transform" :class="{ 'rotate-90': isOpen }" />
                </button>
            </div>
            <div v-if="isOpen && hasEvents" class="log-visit__events">
                <GameLogSessionsEvent v-for="(event, index) in visit.events" :key="index" :event="event" />
            </div>
        </div>
    </div>
</template>

<script setup>
    /** One visit on the Game Log's timeline: where and for how long, and unfolded, upstream's rows of what happened. */
    import { ChevronRight, Play, UserMinus, UserPlus } from 'lucide-vue-next';
    import { computed, ref, watch } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import {
        copyToClipboard,
        formatDateFilter,
        getGroupName,
        parseLocation,
        resolveRegion,
        timeToText
    } from '../../shared/utils';
    import { useAppearanceSettingsStore, useGameStore, useInstanceStore, useInviteStore } from '../../stores';
    import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '../../components/ui/context-menu';
    import { runNewInstanceSelfInviteFlow } from '../../coordinators/inviteCoordinator';
    import { showGroupDialog } from '../../coordinators/groupCoordinator';
    import { showWorldDialog } from '../../coordinators/worldCoordinator';
    import { useRooms } from '../useRooms';

    import GameLogSessionsEvent from '../../views/GameLog/components/GameLogSessionsEvent.vue';
    import WorldActionMenuItems from '../../components/WorldActionMenuItems.vue';
    import WorldCover from './WorldCover.vue';

    const props = defineProps({
        visit: { type: Object, required: true },
        isLatest: { type: Boolean, default: false },
        /** Whether a filter or a search chose these visits, so what it found is shown unfolded. */
        isFiltered: { type: Boolean, default: false }
    });

    const { t } = useI18n();
    const { isGameRunning } = storeToRefs(useGameStore());
    const { isAgeGatedInstancesVisible, showInstanceIdInLocation } = storeToRefs(useAppearanceSettingsStore());
    const { showPreviousInstancesInfoDialog } = useInstanceStore();
    const { canOpenInstanceInGame } = useInviteStore();
    const { describeRoom } = useRooms();

    const parsed = computed(() => parseLocation(props.visit.location));
    const room = computed(() => describeRoom(props.visit.location));
    const worldName = computed(() => props.visit.worldName || room.value.worldName);
    const region = computed(() => resolveRegion(parsed.value));
    const isHidden = computed(() => parsed.value.ageGate && !isAgeGatedInstancesVisible.value);
    const detail = computed(() =>
        [
            room.value.accessType,
            showInstanceIdInLocation.value && parsed.value.instanceName && `#${parsed.value.instanceName}`
        ]
            .filter(Boolean)
            .join(' · ')
    );

    const groupName = ref('');
    watch(
        () => [props.visit.location, props.visit.groupName],
        async ([location, name]) => {
            groupName.value = name || '';
            if (!name && parsed.value.groupId) {
                const found = await getGroupName(location);
                if (location === props.visit.location) {
                    groupName.value = found || '';
                }
            }
        },
        { immediate: true }
    );

    const durationText = computed(() => (props.visit.duration > 0 ? timeToText(props.visit.duration) : ''));
    const isLive = computed(() => props.isLatest && isGameRunning.value && !durationText.value);

    const hasEvents = computed(() => props.visit.events?.length > 0);
    /** What someone chose; until then the latest visit is open, and every one that a filter found. */
    const chosen = ref(null);
    const isOpen = computed(() => chosen.value ?? (props.isLatest || props.isFiltered));
    function toggle() {
        if (hasEvents.value) {
            chosen.value = !isOpen.value;
        }
    }

    const COUNTED = [
        { type: 'OnPlayerJoined', group: 'JoinGroup', icon: UserPlus },
        { type: 'OnPlayerLeft', group: 'LeftGroup', icon: UserMinus },
        { type: 'VideoPlay', icon: Play }
    ];
    const counts = computed(() =>
        COUNTED.map(({ type, group, icon }) => {
            let count = 0;
            for (const event of props.visit.events ?? []) {
                if (event.type === type) {
                    count += 1;
                } else if (group && event.type === group) {
                    count += event.count;
                }
            }
            return { type, icon, count };
        }).filter(({ count }) => count > 0)
    );

    function shareWorld() {
        copyToClipboard(`https://vrchat.com/home/world/${parsed.value.worldId}`, t('message.world.url_copied'));
    }
</script>

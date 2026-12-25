<template>
    <button
        type="button"
        class="block w-full cursor-pointer text-left"
        :aria-label="t('new_ui.feed.open_world', { world: room.worldName })"
        @click="showWorldDialog(room.location)">
        <WorldCover :world-id="room.worldId" class="h-28 max-md:h-20" />
    </button>
    <div class="flex min-h-14 items-center gap-2 px-3 py-2">
        <div class="min-w-0 flex-1">
            <div class="truncate text-sm font-semibold" :title="room.worldName">{{ room.worldName }}</div>
            <div class="truncate text-xs text-muted-foreground">{{ room.accessType }}</div>
        </div>
        <span v-if="room.isHere" class="shrink-0 text-xs font-semibold text-primary">
            {{ t('new_ui.feed.you_are_here') }}
        </span>
        <Button v-else-if="room.canJoin" size="sm" variant="secondary" @click="join(room.location)">
            {{ canOpenInstanceInGame ? t('new_ui.feed.join') : t('new_ui.feed.invite_me') }}
        </Button>
    </div>
</template>

<script setup>
    /** The top of an instance's panel: the world's picture and name, who may join, and the way in. */
    import { useI18n } from 'vue-i18n';

    import { Button } from '../../components/ui/button';
    import { showWorldDialog } from '../../coordinators/worldCoordinator';
    import { useRooms } from '../useRooms';

    import WorldCover from './WorldCover.vue';

    defineProps({
        /** From `useRooms().describeRoom`. */
        room: { type: Object, required: true }
    });

    const { t } = useI18n();
    const { canOpenInstanceInGame, join } = useRooms();
</script>

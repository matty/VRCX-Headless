<template>
    <button type="button" class="new-ui-away__row" @click="showUserDialog(item.userId)">
        <Avatar class="size-8 shrink-0 rounded-sm">
            <AvatarImage v-if="picture" :src="picture" class="object-cover" />
            <AvatarFallback class="rounded-sm">
                <User class="size-4 text-muted-foreground" />
            </AvatarFallback>
        </Avatar>
        <span class="flex min-w-0 flex-1 flex-col">
            <span class="flex items-center gap-[5px] text-[13px] leading-[18px]">
                <span class="truncate font-semibold">{{ item.name }}</span>
                <span
                    v-if="item.favorite"
                    role="img"
                    :aria-label="t('new_ui.away.favorite')"
                    :title="t('new_ui.away.favorite')"
                    class="flex shrink-0 text-muted-foreground">
                    <Star class="size-[11px] fill-current" aria-hidden="true" />
                </span>
                <span class="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{{ time }}</span>
            </span>
            <span class="truncate text-xs leading-[17px] text-muted-foreground">{{ awayText(item, t) }}</span>
        </span>
    </button>
</template>

<script setup>
    /** One person in the "While you were away" card; opens their profile. */
    import { Star, User } from 'lucide-vue-next';
    import { computed } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { Avatar, AvatarFallback, AvatarImage } from '../../components/ui/avatar';
    import { awayText } from '../awaySummary';
    import { showUserDialog } from '../../coordinators/userCoordinator';
    import { useUserDisplay } from '../../composables/useUserDisplay';
    import { useUserStore } from '../../stores';

    const props = defineProps({
        item: { type: Object, required: true },
        time: { type: String, required: true }
    });

    const { t } = useI18n();
    const { userImage } = useUserDisplay();
    const userStore = useUserStore();

    // Only what is known already: looking somebody up here would ask VRChat about people nobody clicked on.
    const picture = computed(() => {
        const user = userStore.cachedUsers.get(props.item.userId);
        return user ? userImage(user) : '';
    });
</script>

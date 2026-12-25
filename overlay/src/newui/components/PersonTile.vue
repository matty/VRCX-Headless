<template>
    <button
        ref="root"
        type="button"
        class="flex min-h-15 w-full min-w-0 cursor-pointer items-center gap-3 border-b border-border px-4 py-1.5 text-left hover:bg-accent max-md:px-3"
        @click="showUserDialog(user.id)">
        <UserPicture :user="user" class="size-10" :class="{ 'opacity-50': hasLeft }" />
        <span class="min-w-0 flex-1">
            <span class="flex items-center gap-1.5 text-sm font-semibold" :class="{ 'text-muted-foreground': hasLeft }">
                <span class="truncate" :style="nameStyle">
                    {{ user.displayName || user.id }}
                </span>
                <Crown
                    v-if="isCreator"
                    class="size-3.5 shrink-0 text-yellow-500"
                    :aria-label="t('new_ui.current_instance.opened_by_them')" />
            </span>
            <span class="block truncate text-xs text-muted-foreground">{{ detail }}</span>
        </span>
        <span class="shrink-0 text-xs text-muted-foreground tabular-nums">
            <template v-if="hasLeft">{{ t('new_ui.current_instance.stayed', { time: frozenTime }) }}</template>
            <template v-else-if="user.$frozenAt">{{ frozenTime }}</template>
            <Timer v-else :epoch="user.$location_at" />
        </span>
    </button>
</template>

<script setup>
    import { computed, ref } from 'vue';
    import { Crown } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';
    import { useIntersectionObserver } from '@vueuse/core';

    import { showUserDialog } from '../../coordinators/userCoordinator';
    import { timeToText } from '../../shared/utils';

    import Timer from '../../components/Timer.vue';
    import UserPicture from './UserPicture.vue';

    const props = defineProps({
        /** A user with `$location_at` (joined) and `$frozenAt` (when their time stopped, or 0). */
        user: { type: Object, required: true },
        hasLeft: { type: Boolean, default: false },
        isCreator: { type: Boolean, default: false },
        /** '', 'you' or 'friend'. */
        relation: { type: String, default: '' }
    });
    const emit = defineEmits(['visible']);

    const { t } = useI18n();

    const detail = computed(() =>
        [
            props.relation && t(`new_ui.current_instance.${props.relation}`),
            props.isCreator && t('new_ui.current_instance.opened_by_them'),
            props.user.statusDescription
        ]
            .filter(Boolean)
            .join(' · ')
    );
    // The rank colour the person set, pulled towards the text colour: a pale one is unreadable on a light page.
    const nameStyle = computed(() =>
        props.hasLeft || !props.user.$userColour
            ? undefined
            : { color: `color-mix(in srgb, ${props.user.$userColour} 45%, var(--foreground))` }
    );
    const frozenTime = computed(() =>
        props.user.$frozenAt && props.user.$location_at
            ? timeToText(Math.max(0, props.user.$frozenAt - props.user.$location_at))
            : '-'
    );

    // The profile of someone this client has never held is loaded when their row is first seen.
    const root = ref(null);
    const { stop } = useIntersectionObserver(root, ([entry]) => {
        if (entry?.isIntersecting) {
            stop();
            emit('visible', props.user.id);
        }
    });
</script>

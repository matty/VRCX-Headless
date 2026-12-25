<template>
    <section
        v-if="presence.people.length"
        :aria-label="t('new_ui.game_log.who_was_there')"
        class="px-4 pb-3 max-md:px-3">
        <ul>
            <li v-for="person in shown" :key="person.key" class="flex h-6 items-center gap-3">
                <button
                    type="button"
                    class="w-28 shrink-0 cursor-pointer truncate text-left text-[13px] hover:underline max-md:w-20"
                    :class="person.isFriend ? 'font-semibold' : 'text-muted-foreground'"
                    :title="person.displayName"
                    @click="lookupUser(person)">
                    {{ person.displayName }}
                </button>
                <span class="relative h-4 flex-1 overflow-hidden bg-card" aria-hidden="true">
                    <span
                        v-for="(span, index) in person.spans"
                        :key="index"
                        class="absolute inset-y-0 min-w-0.5"
                        :class="person.isFriend ? 'bg-primary' : 'bg-muted-foreground/45'"
                        :style="spanStyle(span, presence)" />
                </span>
                <span class="w-14 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                    {{ timeToText(person.total) }}
                </span>
            </li>
        </ul>
        <div class="flex items-center gap-3 pt-1 text-xs text-muted-foreground tabular-nums">
            <span class="w-28 shrink-0 max-md:w-20">
                <button
                    v-if="presence.people.length > COLLAPSED"
                    type="button"
                    class="cursor-pointer text-left hover:text-foreground hover:underline"
                    :aria-expanded="expanded"
                    @click="expanded = !expanded">
                    {{
                        expanded
                            ? t('new_ui.game_log.show_fewer')
                            : t('new_ui.game_log.show_everyone', { count: presence.people.length })
                    }}
                </button>
            </span>
            <span class="flex flex-1 justify-between">
                <span v-for="(tick, index) in ticks" :key="index">{{ tick }}</span>
            </span>
            <span class="w-14 shrink-0" />
        </div>
    </section>
</template>

<script setup>
    /** One bar per person for the time they were in the session: friends in the accent colour, others grey. */
    import { computed, ref, watch } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { formatDateFilter, timeToText } from '../../shared/utils';
    import { lookupUser } from '../../coordinators/userCoordinator';
    import { spanStyle } from '../presence';

    const COLLAPSED = 10;

    const props = defineProps({
        /** What `buildPresence` returns. */
        presence: { type: Object, required: true },
        sessionId: { type: [Number, String], required: true },
        isCurrent: { type: Boolean, default: false }
    });

    const { t } = useI18n();

    const expanded = ref(false);
    watch(
        () => props.sessionId,
        () => {
            expanded.value = false;
        }
    );

    const shown = computed(() => (expanded.value ? props.presence.people : props.presence.people.slice(0, COLLAPSED)));
    const ticks = computed(() => {
        const { start, end } = props.presence;
        return [0, 1 / 3, 2 / 3, 1].map((part) =>
            part === 1 && props.isCurrent
                ? t('new_ui.game_log.now')
                : formatDateFilter(new Date(start + (end - start) * part).toISOString(), 'time')
        );
    });
</script>

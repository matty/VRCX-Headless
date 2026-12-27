<template>
    <!-- Upstream shows the buttons under the mouse only: a finger, the keyboard and an open menu need them too. -->
    <WidgetHeader
        class="[@media(hover:none)]:[&>:last-child]:opacity-100 [&>:last-child:focus-within]:opacity-100 [&>:last-child:has([data-state=open])]:opacity-100"
        :title="t('view.group_event_timeline.header')"
        icon="ri-calendar-schedule-line"
        route-name="group-event-timeline">
        <div class="flex items-center">
            <Button variant="ghost" size="sm" class="h-7 px-2 text-xs" @click="emit('now')">{{
                t('view.group_event_timeline.jump_to_now')
            }}</Button>
            <Button
                variant="ghost"
                size="icon-sm"
                :aria-label="t('view.group_event_timeline.refresh')"
                :disabled="isLoading"
                @click="emit('refresh')">
                <Spinner v-if="isLoading" class="size-3.5" />
                <RefreshCw v-else class="size-3.5" />
            </Button>
            <DropdownMenu v-if="canChoose">
                <DropdownMenuTrigger as-child>
                    <Button variant="ghost" size="icon-sm" :aria-label="t('view.group_event_timeline.options')">
                        <Settings class="size-3.5" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" class="w-56">
                    <DropdownMenuLabel>{{ t('view.group_event_timeline.zoom') }}</DropdownMenuLabel>
                    <DropdownMenuRadioGroup :model-value="zoom" @update:model-value="emit('choose', { zoom: $event })">
                        <DropdownMenuRadioItem v-for="{ key } in ZOOM_LEVELS" :key="key" :value="key" @select.prevent>
                            {{ key }}
                        </DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuCheckboxItem
                        :model-value="onlyFollowed"
                        @select.prevent
                        @update:model-value="emit('choose', { onlyFollowed: $event })">
                        {{ t('view.group_event_timeline.only_followed') }}
                    </DropdownMenuCheckboxItem>
                    <DropdownMenuCheckboxItem
                        :model-value="withFeatured"
                        @select.prevent
                        @update:model-value="emit('choose', { withFeatured: $event })">
                        {{ t('dialog.group_calendar.featured_events') }}
                    </DropdownMenuCheckboxItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    </WidgetHeader>
</template>

<script setup>
    /** What stands over the event timeline on a dashboard, where the page's own toolbars have no room. */
    import { RefreshCw, Settings } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';

    import { Button } from '@/components/ui/button';
    import {
        DropdownMenu,
        DropdownMenuCheckboxItem,
        DropdownMenuContent,
        DropdownMenuLabel,
        DropdownMenuRadioGroup,
        DropdownMenuRadioItem,
        DropdownMenuSeparator,
        DropdownMenuTrigger
    } from '@/components/ui/dropdown-menu';
    import { Spinner } from '@/components/ui/spinner';

    import { ZOOM_LEVELS } from './timelineLayout';

    import WidgetHeader from '../Dashboard/widgets/WidgetHeader.vue';

    defineProps({
        zoom: { type: String, required: true },
        onlyFollowed: { type: Boolean, required: true },
        withFeatured: { type: Boolean, required: true },
        isLoading: { type: Boolean, required: true },
        /** Whether the panel can keep a choice. */
        canChoose: { type: Boolean, required: true }
    });
    const emit = defineEmits(['now', 'refresh', 'choose']);

    const { t } = useI18n();
</script>

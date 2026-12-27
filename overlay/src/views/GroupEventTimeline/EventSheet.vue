<template>
    <Sheet :open="!!event" @update:open="(open) => !open && emit('close')">
        <!-- The close button stays while the rest scrolls, and has a ground to be seen on any picture. -->
        <SheetContent
            class="gap-0 overflow-hidden p-0 max-sm:w-full sm:max-w-md [&>button]:top-3 [&>button]:right-3 [&>button]:rounded-md [&>button]:bg-background/85 [&>button]:p-2 [&>button]:opacity-100">
            <div v-if="event" class="flex min-h-0 flex-1 flex-col overflow-y-auto">
                <img
                    v-if="picture && !isPictureBroken"
                    :src="picture"
                    alt=""
                    class="h-44 w-full shrink-0 object-cover"
                    @error="isPictureBroken = true" />
                <div class="flex flex-col gap-3 p-4">
                    <SheetHeader class="p-0 pr-8">
                        <SheetTitle class="text-lg font-bold break-words">{{ event.title }}</SheetTitle>
                        <SheetDescription class="tabular-nums">{{ when }}</SheetDescription>
                    </SheetHeader>
                    <div class="flex flex-wrap items-center gap-2">
                        <Button size="sm" @click="emit('open-group', event)">
                            <Users />
                            <span class="max-w-60 truncate">{{
                                groupName || t('view.group_event_timeline.open_group')
                            }}</span>
                        </Button>
                        <Button
                            size="sm"
                            variant="outline"
                            :disabled="isSaving"
                            @click="emit('follow', event, !isFollowing)">
                            <Star :fill="isFollowing ? 'currentColor' : 'none'" />
                            {{ t(`view.group_event_timeline.${isFollowing ? 'following' : 'follow'}`) }}
                        </Button>
                        <Button size="sm" variant="outline" @click="copyLink">
                            <Share2 />
                            {{ t('view.group_event_timeline.copy_link') }}
                        </Button>
                    </div>
                    <section v-if="sets.length" aria-labelledby="event-timeline-sets">
                        <h3 id="event-timeline-sets" class="mb-1 text-sm font-semibold">
                            {{ t('view.group_event_timeline.set_times') }}
                        </h3>
                        <!-- The ground of the one that is on runs past the text, which starts where the rest does. -->
                        <ol class="-mx-2 grid grid-cols-[auto_1fr] gap-x-3">
                            <li
                                v-for="set in sets"
                                :key="set.startMs"
                                :aria-current="isOn(set) || undefined"
                                class="col-span-2 grid grid-cols-subgrid border-b px-2 py-1.5 text-sm last:border-b-0 aria-[current]:bg-accent">
                                <time
                                    :datetime="new Date(set.startMs).toISOString()"
                                    class="whitespace-nowrap text-muted-foreground tabular-nums"
                                    >{{ formatDateFilter(set.startMs, 'time') }}</time
                                >
                                <span class="flex min-w-0 flex-col">
                                    <span class="font-semibold wrap-anywhere">{{ set.name }}</span>
                                    <span v-if="set.note" class="text-xs wrap-anywhere text-muted-foreground">{{
                                        set.note
                                    }}</span>
                                </span>
                            </li>
                        </ol>
                    </section>
                    <!-- Its first row is the title and the time, which are above. -->
                    <div class="[&>:first-child]:hidden">
                        <GroupCalendarEventDetails :event="event" />
                    </div>
                </div>
            </div>
        </SheetContent>
    </Sheet>
</template>

<script setup>
    /** One event of the timeline at the side of the window, with upstream's own details of a calendar event. */
    import { Share2, Star, Users } from 'lucide-vue-next';
    import { computed, ref, watch } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { Button } from '@/components/ui/button';
    import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';

    import { copyToClipboard, formatDateFilter } from '../../shared/utils';
    import { parseSetTimes } from './setTimes';
    import { eventSpan } from './timelineLayout';

    import GroupCalendarEventDetails from '../Tools/components/GroupCalendarEventDetails.vue';

    const props = defineProps({
        /** The event to show; without one the sheet is closed. */
        event: { type: Object, default: null },
        groupName: { type: String, default: '' },
        isFollowing: { type: Boolean, default: false },
        isSaving: { type: Boolean, default: false },
        nowMs: { type: Number, required: true }
    });
    const emit = defineEmits(['close', 'open-group', 'follow']);

    const { t, locale } = useI18n();
    const isPictureBroken = ref(false);
    const picture = computed(() => props.event?.imageUrl);
    watch(picture, () => {
        isPictureBroken.value = false;
    });

    const when = computed(() => {
        const format = new Intl.DateTimeFormat(locale.value, { dateStyle: 'full' });
        const [startDay, endDay] = [props.event.startsAt, props.event.endsAt].map((at) => format.format(new Date(at)));
        const [start, end] = [props.event.startsAt, props.event.endsAt].map((at) => formatDateFilter(at, 'time'));
        return startDay === endDay ? `${startDay}, ${start} – ${end}` : `${startDay}, ${start} – ${endDay}, ${end}`;
    });

    const sets = computed(() => {
        const span = eventSpan(props.event);
        return span ? parseSetTimes(props.event.description, span) : [];
    });
    const isOn = ({ startMs, endMs }) => startMs <= props.nowMs && props.nowMs < endMs;

    function copyLink() {
        copyToClipboard(
            `https://vrchat.com/home/group/${props.event.ownerId}/calendar/${props.event.id}`,
            t('dialog.group_calendar.event_card.copied_event_link')
        );
    }
</script>

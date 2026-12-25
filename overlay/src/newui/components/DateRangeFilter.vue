<template>
    <Popover v-model:open="isOpen">
        <PopoverTrigger as-child>
            <Button
                :variant="isActive ? 'default' : 'secondary'"
                size="icon-sm"
                :aria-label="t('view.feed.date_filter_tooltip')"
                :title="t('view.feed.date_filter_tooltip')">
                <CalendarDays />
            </Button>
        </PopoverTrigger>
        <PopoverContent class="w-auto" side="bottom" align="end">
            <RangeCalendar
                v-model="range"
                :locale="locale"
                :max-value="today(timeZone)"
                :maximum-days="maximumDays"
                :number-of-months="2"
                :week-starts-on="weekStartsOn" />
            <div class="mt-3 flex justify-end gap-2">
                <Button variant="outline" size="sm" @click="clear">{{ t('common.actions.clear') }}</Button>
                <Button size="sm" @click="apply">{{ t('common.actions.confirm') }}</Button>
            </div>
        </PopoverContent>
    </Popover>
</template>

<script setup>
    import { getLocalTimeZone, today } from '@internationalized/date';
    import { ref } from 'vue';
    import { CalendarDays } from 'lucide-vue-next';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import dayjs from 'dayjs';

    import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
    import { Button } from '../../components/ui/button';
    import { RangeCalendar } from '../../components/ui/range-calendar';
    import { useAppearanceSettingsStore } from '../../stores';

    defineProps({
        isActive: { type: Boolean, default: false },
        maximumDays: { type: Number, default: undefined }
    });
    const emit = defineEmits(['apply', 'clear']);

    const { t, locale } = useI18n();
    const { weekStartsOn } = storeToRefs(useAppearanceSettingsStore());
    const timeZone = getLocalTimeZone();
    const isOpen = ref(false);
    const range = ref(undefined);

    function clear() {
        range.value = undefined;
        isOpen.value = false;
        emit('clear');
    }

    function apply() {
        const from = range.value?.start ?? range.value?.end;
        const to = range.value?.end ?? range.value?.start;
        if (!from || !to) {
            clear();
            return;
        }
        isOpen.value = false;
        emit(
            'apply',
            dayjs(from.toDate(timeZone)).startOf('day').toISOString(),
            dayjs(to.toDate(timeZone)).endOf('day').toISOString()
        );
    }
</script>

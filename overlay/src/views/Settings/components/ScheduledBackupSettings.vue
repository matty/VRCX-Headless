<template>
    <SettingsGroup v-if="store" :title="t('scheduled_backups.title')" data-testid="scheduled-backups">
        <template #description>{{ t('scheduled_backups.description') }}</template>

        <SettingsItem :label="t('scheduled_backups.enabled')" :description="t('scheduled_backups.enabled_hint')" toggle>
            <Switch
                :model-value="store.enabled"
                :ariaLabel="t('scheduled_backups.enabled')"
                @update:modelValue="store.setEnabled" />
        </SettingsItem>

        <SettingsItem :label="t('scheduled_backups.hours')">
            <Select :model-value="String(store.hours)" @update:modelValue="store.setHours">
                <SelectTrigger class="w-40" :aria-label="t('scheduled_backups.hours')">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectGroup>
                        <SelectItem v-for="hours in BACKUP_HOURS" :key="hours" :value="String(hours)">{{
                            t(`scheduled_backups.every_${hours}`)
                        }}</SelectItem>
                    </SelectGroup>
                </SelectContent>
            </Select>
        </SettingsItem>

        <SettingsItem :label="t('scheduled_backups.keep')" :description="t('scheduled_backups.keep_hint')">
            <NumberField
                :key="keepField"
                :model-value="store.keep"
                :min="BACKUP_KEEP_MIN"
                :max="BACKUP_KEEP_MAX"
                :step="1"
                :format-options="{ maximumFractionDigits: 0 }"
                class="w-32"
                @update:modelValue="setKeep">
                <NumberFieldContent>
                    <NumberFieldDecrement />
                    <NumberFieldInput :aria-label="t('scheduled_backups.keep')" />
                    <NumberFieldIncrement />
                </NumberFieldContent>
            </NumberField>
        </SettingsItem>

        <SettingsItem :label="t('scheduled_backups.last')">
            <span class="text-sm text-muted-foreground tabular-nums">{{ last }}</span>
        </SettingsItem>
        <p v-if="failure" class="m-0 py-2 text-sm text-destructive" role="status">{{ failure }}</p>
    </SettingsGroup>
</template>

<script setup>
    /**
     * Fork-owned: the backups the server makes of its database on a schedule, in Settings > Advanced. The server
     * makes them and says how the last one went; without a server there is nothing to show.
     */
    import { computed, ref } from 'vue';
    import { useI18n } from 'vue-i18n';

    import {
        NumberField,
        NumberFieldContent,
        NumberFieldDecrement,
        NumberFieldIncrement,
        NumberFieldInput
    } from '@/components/ui/number-field';
    import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
    import { BACKUP_HOURS, BACKUP_KEEP_MAX, BACKUP_KEEP_MIN } from '@/shared/utils/scheduledBackups';
    import { Switch } from '@/components/ui/switch';
    import { formatDateFilter } from '@/shared/utils';
    import { isServerAttached } from '@/shared/utils/serverAttached.js';
    import { useScheduledBackupSettingsStore } from '@/stores/settings/scheduledBackups';

    import SettingsGroup from './SettingsGroup.vue';
    import SettingsItem from './SettingsItem.vue';

    const { t } = useI18n();

    // Local mode is upstream's app: it does not even read the settings.
    const store = isServerAttached() ? useScheduledBackupSettingsStore() : null;

    const date = (time) => formatDateFilter(new Date(time).toISOString(), 'long');

    const last = computed(() =>
        store.status.lastAt === null ? t('scheduled_backups.none') : date(store.status.lastAt)
    );

    const failure = computed(() => {
        const { failedAt, noSpace } = store.status;
        if (!store.enabled || failedAt === null) {
            return '';
        }
        return t(noSpace ? 'scheduled_backups.failed_no_space' : 'scheduled_backups.failed', { date: date(failedAt) });
    });

    /** Changed to draw the field again. */
    const keepField = ref(0);

    /** An emptied field is not a number to keep: the stored one stays, and is shown again. */
    function setKeep(value) {
        if (Number.isFinite(value)) {
            store.setKeep(value);
        } else {
            keepField.value++;
        }
    }
</script>

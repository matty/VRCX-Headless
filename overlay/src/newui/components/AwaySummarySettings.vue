<template>
    <SettingsGroup v-if="isNewUi && isServerAttached()" :title="t('new_ui.away.title')">
        <SettingsItem
            :label="t('new_ui.away.settings.show')"
            :description="t('new_ui.away.settings.show_description')"
            toggle>
            <Switch
                :aria-label="t('new_ui.away.settings.show')"
                :model-value="settings.enabled"
                @update:model-value="settings.setAwaySummaryEnabled" />
        </SettingsItem>
        <SettingsItem :label="t('new_ui.away.settings.after')" :class="{ 'opacity-50': !settings.enabled }">
            <Select
                :model-value="String(settings.hours)"
                :disabled="!settings.enabled"
                @update:model-value="settings.setAwaySummaryHours">
                <SelectTrigger size="sm" :aria-label="t('new_ui.away.settings.after')">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem v-for="hours in AWAY_SUMMARY_HOURS" :key="hours" :value="String(hours)">
                        {{ hours < 24 ? t('new_ui.away.hours', { count: hours }, hours) : t('new_ui.away.days', 1) }}
                    </SelectItem>
                </SelectContent>
            </Select>
        </SettingsItem>
    </SettingsGroup>
</template>

<script setup>
    /** Settings > Notifications: the "While you were away" card. A server keeps it, so local mode has none. */
    import { useI18n } from 'vue-i18n';

    import { AWAY_SUMMARY_HOURS, useAwaySummarySettingsStore } from '../../stores/settings/awaySummary';
    import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
    import { isNewUi } from '../newUi';
    import { isServerAttached } from '../../shared/utils/serverAttached';
    import { Switch } from '../../components/ui/switch';

    import SettingsGroup from '../../views/Settings/components/SettingsGroup.vue';
    import SettingsItem from '../../views/Settings/components/SettingsItem.vue';

    const { t } = useI18n();
    const settings = useAwaySummarySettingsStore();
</script>

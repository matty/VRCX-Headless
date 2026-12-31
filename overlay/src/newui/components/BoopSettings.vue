<template>
    <SettingsGroup v-if="isNewUi" :title="t('new_ui.boops.title')">
        <SettingsItem :label="t('new_ui.boops.settings.when')" :description="t('new_ui.boops.settings.description')">
            <Select :model-value="boopMode" @update:model-value="setBoopMode">
                <SelectTrigger size="sm" :aria-label="t('new_ui.boops.settings.when')">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem v-for="mode in BOOP_MODES" :key="mode" :value="mode">
                        {{ t(`new_ui.boops.settings.${mode}`) }}
                    </SelectItem>
                </SelectContent>
            </Select>
        </SettingsItem>
    </SettingsGroup>
</template>

<script setup>
    /** Settings > Notifications: when a boop plays over the page by itself. */
    import { useI18n } from 'vue-i18n';

    import { BOOP_MODES, boopMode, setBoopMode } from '../boopMode';
    import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
    import { isNewUi } from '../newUi';

    import SettingsGroup from '../../views/Settings/components/SettingsGroup.vue';
    import SettingsItem from '../../views/Settings/components/SettingsItem.vue';

    const { t } = useI18n();
</script>

<template>
    <SettingsItem :label="t('new_ui.toggle')" :description="t('new_ui.toggle_description')" toggle>
        <Switch :aria-label="t('new_ui.toggle')" :model-value="isNewUi" @update:model-value="setNewUi" />
    </SettingsItem>
    <PageStyle />
</template>

<script setup>
    import { useI18n } from 'vue-i18n';

    import { Switch } from '../../components/ui/switch';
    import { isNewUi, setNewUi } from '../newUi';

    import PageStyle from './PageStyle.vue';
    import SettingsItem from '../../views/Settings/components/SettingsItem.vue';

    const { t } = useI18n();
</script>

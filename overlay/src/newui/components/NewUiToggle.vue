<template>
    <SettingsItem :label="t('new_ui.toggle')" :description="description" toggle>
        <Switch :aria-label="t('new_ui.toggle')" :model-value="isNewUi" @update:model-value="setNewUi" />
    </SettingsItem>
    <PageStyle />
</template>

<script setup>
    import { computed } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { Switch } from '../../components/ui/switch';
    import { isFramePending, isNewUi, setNewUi } from '../newUi';

    import PageStyle from './PageStyle.vue';
    import SettingsItem from '../../views/Settings/components/SettingsItem.vue';

    const { t } = useI18n();

    const description = computed(() =>
        isNewUi.value !== null && isFramePending() ? t('new_ui.toggle_restart') : t('new_ui.toggle_description')
    );
</script>

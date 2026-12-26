<template>
    <SettingsItem :label="t('app_icon.dark')" :description="description" toggle>
        <Switch :aria-label="t('app_icon.dark')" :model-value="isDarkIcon" @update:model-value="setDarkIcon" />
    </SettingsItem>
</template>

<script setup>
    /** Fork-owned: the dark app icon's switch, in Settings > Interface. */
    import { useI18n } from 'vue-i18n';

    import { isDarkIcon, setDarkIcon } from '../../../shared/utils/darkIcon';
    import { Switch } from '../../../components/ui/switch';

    import SettingsItem from './SettingsItem.vue';

    const { t } = useI18n();

    const description = t(LINUX ? 'app_icon.dark_description_desktop' : 'app_icon.dark_description');
</script>

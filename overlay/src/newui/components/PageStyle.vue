<template>
    <!-- A phone shows one panel at a time, so there is nothing to set apart. -->
    <SettingsItem
        v-if="isNewUi"
        class="max-md:hidden"
        :label="t('new_ui.page_style.label')"
        :description="t('new_ui.page_style.description')">
        <ToggleGroup
            type="single"
            required
            variant="outline"
            size="sm"
            :aria-label="t('new_ui.page_style.label')"
            :model-value="pageStyle"
            @update:model-value="setPageStyle">
            <ToggleGroupItem v-for="style in PAGE_STYLES" :key="style" :value="style">
                {{ t(`new_ui.page_style.${style}`) }}
            </ToggleGroupItem>
        </ToggleGroup>
    </SettingsItem>
</template>

<script setup>
    /** How the page is set apart from the panels beside it, in Settings > Interface under the switch. */
    import { useI18n } from 'vue-i18n';

    import { PAGE_STYLES, pageStyle, setPageStyle } from '../pageStyle';
    import { ToggleGroup, ToggleGroupItem } from '../../components/ui/toggle-group';
    import { isNewUi } from '../newUi';

    import SettingsItem from '../../views/Settings/components/SettingsItem.vue';

    const { t } = useI18n();
</script>

<template>
    <SettingsGroup :title="t('year_recap.settings.header')">
        <SettingsItem
            :label="t('year_recap.settings.play_label', { year })"
            :description="t('year_recap.settings.play_description')">
            <Button size="sm" variant="outline" @click="playYear(year)">
                {{ t('year_recap.settings.play') }}
            </Button>
        </SettingsItem>
        <SettingsItem
            :label="t('year_recap.settings.offer')"
            :description="t('year_recap.settings.offer_description')"
            toggle>
            <Switch
                :aria-label="t('year_recap.settings.offer')"
                :model-value="isEnabled"
                @update:model-value="setEnabled" />
        </SettingsItem>
    </SettingsGroup>
</template>

<script setup>
    import { onMounted, onUnmounted, ref } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { Button } from '../../components/ui/button';
    import { Switch } from '../../components/ui/switch';
    import { finishedYear } from './yearRecap';
    import { createOfferSwitch, isOfferEnabled, playYear } from './yearRecapState';

    import SettingsGroup from '../Settings/components/SettingsGroup.vue';
    import SettingsItem from '../Settings/components/SettingsItem.vue';

    const { t } = useI18n();

    const year = ref(finishedYear(new Date()));
    const isEnabled = ref(true);

    const setEnabled = createOfferSwitch((value) => {
        isEnabled.value = value;
    });

    async function showStored() {
        year.value = finishedYear(new Date());
        isEnabled.value = await isOfferEnabled();
    }
    // Another device may have changed it since this page was last looked at.
    onMounted(() => {
        void showStored();
        window.addEventListener('focus', showStored);
    });
    onUnmounted(() => window.removeEventListener('focus', showStored));
</script>

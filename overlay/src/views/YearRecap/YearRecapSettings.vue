<template>
    <SettingsGroup :title="t('year_recap.settings.header')">
        <SettingsItem :label="t('year_recap.settings.play_label', { year })" :description="description">
            <Button size="sm" variant="outline" :disabled="isLoading" @click="play">
                <Spinner v-if="isLoading" />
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
    import { computed, onMounted, onUnmounted, ref } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { Button } from '../../components/ui/button';
    import { Spinner } from '../../components/ui/spinner';
    import { Switch } from '../../components/ui/switch';
    import { finishedYear } from './yearRecap';
    import { createOfferSwitch, isOfferEnabled, playYear } from './yearRecapState';

    import SettingsGroup from '../Settings/components/SettingsGroup.vue';
    import SettingsItem from '../Settings/components/SettingsItem.vue';

    const { t } = useI18n();

    const year = String(finishedYear(new Date()));
    const isLoading = ref(false);
    const isEnabled = ref(true);
    /** @type {import('vue').Ref<'' | 'empty' | 'failed'>} */
    const problem = ref('');
    const description = computed(() =>
        problem.value ? t(`year_recap.settings.${problem.value}`, { year }) : t('year_recap.settings.play_description')
    );

    async function play() {
        isLoading.value = true;
        problem.value = '';
        try {
            problem.value = (await playYear()) ? '' : 'empty';
        } catch (err) {
            console.error('Year recap: could not load the year', err);
            problem.value = 'failed';
        } finally {
            isLoading.value = false;
        }
    }

    const setEnabled = createOfferSwitch((value) => {
        isEnabled.value = value;
    });

    async function showStored() {
        isEnabled.value = await isOfferEnabled();
    }
    // Another device may have changed it since this page was last looked at.
    onMounted(() => {
        void showStored();
        window.addEventListener('focus', showStored);
    });
    onUnmounted(() => window.removeEventListener('focus', showStored));
</script>

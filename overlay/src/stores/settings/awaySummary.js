import { ref } from 'vue';
import { defineStore } from 'pinia';

import configRepository from '../../services/config';
import { createOptimisticSetting } from '../../shared/utils/optimisticSetting';

/**
 * Fork-owned: whether the friends panel says what friends did while you were away, and after how many hours away. A
 * VRCX server keeps the summary (`server/src/features/away-summary.ts`) and reads both, like every shared setting.
 */
export const AWAY_SUMMARY_HOURS = [1, 4, 12, 24];

/**
 * @param {unknown} value
 * @returns {number} One of {@link AWAY_SUMMARY_HOURS}; the default for anything else
 */
export function awaySummaryHours(value) {
    const hours = parseInt(String(value), 10);
    return AWAY_SUMMARY_HOURS.includes(hours) ? hours : 1;
}

export const useAwaySummarySettingsStore = defineStore('AwaySummarySettings', () => {
    const enabled = ref(true);
    const hours = ref(1);

    const readStoredEnabled = () => configRepository.getBool('VRCXHeadless_awaySummary', true);
    const readStoredHours = async () =>
        awaySummaryHours(await configRepository.getInt('VRCXHeadless_awaySummaryHours', 1));

    async function initAwaySummarySettings() {
        enabled.value = await configRepository.getBool('VRCXHeadless_awaySummary', true);
        hours.value = awaySummaryHours(await configRepository.getInt('VRCXHeadless_awaySummaryHours', 1));
    }

    const saveEnabled = createOptimisticSetting({
        name: 'the "While you were away" setting',
        show: (value) => {
            enabled.value = value;
        },
        write: (value) => configRepository.setBool('VRCXHeadless_awaySummary', value),
        readStored: readStoredEnabled
    });
    const saveHours = createOptimisticSetting({
        name: 'the "While you were away" time',
        show: (value) => {
            hours.value = value;
        },
        write: (value) => configRepository.setInt('VRCXHeadless_awaySummaryHours', value),
        readStored: readStoredHours
    });

    /** @param {unknown} next */
    async function setAwaySummaryEnabled(next) {
        await saveEnabled(Boolean(next));
    }

    /** @param {unknown} next */
    async function setAwaySummaryHours(next) {
        await saveHours(awaySummaryHours(next));
    }

    initAwaySummarySettings();

    return { enabled, hours, initAwaySummarySettings, setAwaySummaryEnabled, setAwaySummaryHours };
});

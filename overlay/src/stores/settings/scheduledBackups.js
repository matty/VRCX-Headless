import { ref } from 'vue';
import { defineStore } from 'pinia';

import {
    BACKUP_HOURS_DEFAULT,
    BACKUP_KEEP_DEFAULT,
    clampBackupKeep,
    normalizeBackupHours,
    parseBackupStatus
} from '../../shared/utils/scheduledBackups';
import { createOptimisticSetting } from '../../shared/utils/optimisticSetting';

import configRepository from '../../services/config';

/**
 * Fork-owned: the scheduled backups the server makes of its database
 * (`server/src/db/scheduled-backup.ts`). Shared settings, like every other one
 * stored through `configRepository`. `status` is the server's to write; a
 * client only shows it.
 */
export const useScheduledBackupSettingsStore = defineStore('ScheduledBackupSettings', () => {
    const enabled = ref(false);
    const hours = ref(BACKUP_HOURS_DEFAULT);
    const keep = ref(BACKUP_KEEP_DEFAULT);
    const status = ref(parseBackupStatus(null));

    const readEnabled = () => configRepository.getBool('VRCXHeadless_scheduledBackups', false);
    const readHours = async () =>
        normalizeBackupHours(await configRepository.getInt('VRCXHeadless_scheduledBackupHours', 24));
    const readKeep = async () => clampBackupKeep(await configRepository.getInt('VRCXHeadless_scheduledBackupKeep', 7));

    async function initScheduledBackupSettings() {
        enabled.value = await readEnabled();
        hours.value = await readHours();
        keep.value = await readKeep();
        status.value = parseBackupStatus(
            await configRepository.getString('VRCXHeadless_scheduledBackupStatus', 'null')
        );
    }

    const saveEnabled = createOptimisticSetting({
        name: 'the scheduled backups switch',
        show: (value) => {
            enabled.value = value;
        },
        write: (value) => configRepository.setBool('VRCXHeadless_scheduledBackups', value),
        readStored: readEnabled
    });

    const saveHours = createOptimisticSetting({
        name: 'how often to back up',
        show: (value) => {
            hours.value = value;
        },
        write: (value) => configRepository.setInt('VRCXHeadless_scheduledBackupHours', value),
        readStored: readHours
    });

    const saveKeep = createOptimisticSetting({
        name: 'the number of backups to keep',
        show: (value) => {
            keep.value = value;
        },
        write: (value) => configRepository.setInt('VRCXHeadless_scheduledBackupKeep', value),
        readStored: readKeep
    });

    // Each shows its value at once; a write that fails or is refused shows the stored value again.

    /** @param {boolean} next */
    const setEnabled = (next) => saveEnabled(next === true);

    /** @param {unknown} next */
    const setHours = (next) => saveHours(normalizeBackupHours(next));

    /** @param {unknown} next */
    const setKeep = (next) => saveKeep(clampBackupKeep(next));

    initScheduledBackupSettings();

    return { enabled, hours, keep, status, initScheduledBackupSettings, setEnabled, setHours, setKeep };
});

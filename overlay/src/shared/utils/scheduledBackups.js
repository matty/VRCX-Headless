/**
 * Fork-owned: the values of the server's scheduled database backups
 * (`server/src/db/scheduled-backup.ts`), as the Settings page offers them and
 * as the server holds every stored value to them, whatever a client wrote.
 */

/** How often a backup can be made, in hours. */
export const BACKUP_HOURS = Object.freeze([1, 6, 12, 24, 168]);
export const BACKUP_HOURS_DEFAULT = 24;

export const BACKUP_KEEP_DEFAULT = 7;
export const BACKUP_KEEP_MIN = 1;
export const BACKUP_KEEP_MAX = 100;

/**
 * @param {unknown} value
 * @returns {number} One of {@link BACKUP_HOURS}; the default for anything else
 */
export function normalizeBackupHours(value) {
    const hours = Number(value);
    return BACKUP_HOURS.includes(hours) ? hours : BACKUP_HOURS_DEFAULT;
}

/**
 * @param {unknown} value
 * @returns {number} A whole number within the allowed range; the default for anything that is not a number
 */
export function clampBackupKeep(value) {
    const keep = parseInt(String(value), 10);
    if (Number.isNaN(keep)) {
        return BACKUP_KEEP_DEFAULT;
    }
    return Math.min(BACKUP_KEEP_MAX, Math.max(BACKUP_KEEP_MIN, keep));
}

/**
 * What the server last did, times in epoch milliseconds. `failedAt` is null
 * once a later backup succeeded.
 *
 * @typedef {object} BackupStatus
 * @property {number | null} lastAt When the newest scheduled backup was made
 * @property {number | null} failedAt When the last attempt failed
 * @property {boolean} noSpace Whether it failed for want of disk space
 */

/** @param {unknown} value */
const time = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/**
 * @param {unknown} raw The stored JSON text
 * @returns {BackupStatus}
 */
export function parseBackupStatus(raw) {
    let value = null;
    try {
        value = JSON.parse(String(raw));
    } catch {
        // Reads as no backup yet.
    }
    return { lastAt: time(value?.lastAt), failedAt: time(value?.failedAt), noSpace: value?.noSpace === true };
}

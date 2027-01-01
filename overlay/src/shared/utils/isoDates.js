/**
 * Fork-owned: the shorter dates of the "Force ISO Date Format" setting. Upstream formats only the long one as ISO, and
 * shows the others as day/month.
 */
const pad = (number) => String(number).padStart(2, '0');

/**
 * @param {Date} date
 * @param {string} format
 * @returns {string | null} Null for a format with no date in it, or one that is not known here
 */
export function formatIsoDate(date, format) {
    const monthDay = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    if (format === 'short') {
        return `${monthDay} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }
    if (format === 'date') {
        return `${date.getFullYear()}-${monthDay}`;
    }
    return null;
}

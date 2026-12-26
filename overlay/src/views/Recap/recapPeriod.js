/**
 * The periods of the Recap page. Their limits are this device's midnights, which the server cannot work out: its
 * time zone may be another. A day is stepped with the calendar rather than by 24 hours, so a week or month with a
 * clock change in it still ends at midnight.
 *
 * @typedef {'week' | 'month' | 'year'} RecapPeriod
 */

/** @type {RecapPeriod[]} */
export const RECAP_PERIODS = ['week', 'month', 'year'];

/** @param {Date} date */
function calendar(date) {
    return /** @type {const} */ ([date.getFullYear(), date.getMonth(), date.getDate()]);
}

/**
 * @param {RecapPeriod} period
 * @param {Date} date Any moment inside it
 * @param {number} weekStartsOn 0 (Sunday) to 6, as upstream's setting has it
 * @returns {{ from: Date; to: Date }} `to` is the start of the next period
 */
export function periodAt(period, date, weekStartsOn) {
    const [year, month, day] = calendar(date);
    switch (period) {
        case 'year':
            return { from: new Date(year, 0, 1), to: new Date(year + 1, 0, 1) };
        case 'month':
            return { from: new Date(year, month, 1), to: new Date(year, month + 1, 1) };
        default: {
            const first = day - ((date.getDay() - weekStartsOn + 7) % 7);
            return { from: new Date(year, month, first), to: new Date(year, month, first + 7) };
        }
    }
}

/**
 * @param {{ from: Date; to: Date }} range
 * @param {-1 | 1} step
 * @returns {Date} A moment in the period before or after
 */
export function stepPeriod({ from, to }, step) {
    if (step > 0) {
        return to;
    }
    const [year, month, day] = calendar(from);
    return new Date(year, month, day - 1);
}

/**
 * @param {RecapPeriod} period
 * @param {{ from: Date; to: Date }} range
 * @param {string} locale
 */
export function periodName(period, { from, to }, locale) {
    if (period === 'year') {
        return new Intl.DateTimeFormat(locale, { year: 'numeric' }).format(from);
    }
    if (period === 'month') {
        return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' }).format(from);
    }
    const [year, month, day] = calendar(to);
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).formatRange(from, new Date(year, month, day - 1));
}

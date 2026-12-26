/**
 * Fork-owned: `toLocaleDateString` and `toLocaleTimeString` with their formatters kept.
 *
 * The built-ins build a new `Intl.DateTimeFormat` on every call, which costs far more than the formatting. A table
 * draws two dates per row each time it renders.
 */
const formatters = new Map();

/** A formatter stays in the time zone it was made in. Asking for the current one costs as much as making one. */
const ZONE_CHECK_MS = 1000;
let zone = '';
let zoneCheckedAt = -Infinity;

/** Drops the formatters when the computer has moved to another time zone, as a laptop on a journey does. */
function followTimeZone() {
    const now = Date.now();
    // Both ways, as the clock itself can be set back.
    if (Math.abs(now - zoneCheckedAt) < ZONE_CHECK_MS) {
        return;
    }
    zoneCheckedAt = now;
    const current = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (current !== zone) {
        zone = current;
        formatters.clear();
    }
}

/**
 * @param {Date} date
 * @param {string | string[] | undefined} locale
 * @param {Intl.DateTimeFormatOptions} options For a date they must name a day, month or year: `toLocaleDateString` adds
 *   them to options that name none, and this does not
 * @returns {string}
 */
export function formatDate(date, locale, options) {
    // The built-ins answer "Invalid Date", where a formatter throws.
    if (Number.isNaN(date.getTime())) {
        return String(date);
    }
    followTimeZone();
    const key = `${locale}|${JSON.stringify(options)}`;
    let formatter = formatters.get(key);
    if (!formatter) {
        formatter = new Intl.DateTimeFormat(locale, options);
        formatters.set(key, formatter);
    }
    return formatter.format(date);
}

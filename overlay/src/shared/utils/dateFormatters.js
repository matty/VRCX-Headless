/**
 * Fork-owned: `toLocaleDateString` and `toLocaleTimeString` with their formatters kept.
 *
 * The built-ins build a new `Intl.DateTimeFormat` on every call, which costs far more than the formatting. A table
 * draws two dates per row each time it renders.
 */
const formatters = new Map();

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
    const key = `${locale}|${JSON.stringify(options)}`;
    let formatter = formatters.get(key);
    if (!formatter) {
        formatter = new Intl.DateTimeFormat(locale, options);
        formatters.set(key, formatter);
    }
    return formatter.format(date);
}

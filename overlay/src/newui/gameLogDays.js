/** The Game Log's visits by the day they began on (`GameLogTimeline.vue`). */

const DAY_MS = 86_400_000;

function startOfDay(value) {
    const date = new Date(value);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * @template {{ created_at: string; duration?: number | null }} T
 * @param {T[]} visits Newest first
 * @returns {{ key: string; date: Date; visits: T[]; duration: number }[]} In the same order, with the time spent
 */
export function groupVisitsByDay(visits) {
    const days = [];
    for (const visit of visits) {
        const date = startOfDay(visit.created_at);
        const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
        if (days.at(-1)?.key !== key) {
            days.push({ key, date, visits: [], duration: 0 });
        }
        const day = days.at(-1);
        day.visits.push(visit);
        day.duration += Math.max(0, visit.duration || 0);
    }
    return days;
}

/**
 * @param {Date} date The start of a day
 * @param {string} locale
 * @param {number} [now]
 * @returns {string} Today, Yesterday or the date, in that language
 */
export function dayName(date, locale, now = Date.now()) {
    // Rounded: the day the clocks change is an hour longer or shorter.
    const age = Math.round((startOfDay(now).getTime() - date.getTime()) / DAY_MS);
    if (age === 0 || age === 1) {
        const name = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-age, 'day');
        return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
    }
    const isThisYear = date.getFullYear() === new Date(now).getFullYear();
    return new Intl.DateTimeFormat(locale, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: isThisYear ? undefined : 'numeric'
    }).format(date);
}

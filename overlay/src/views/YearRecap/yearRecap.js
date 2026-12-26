/**
 * The year recap: which year it is about, when it opens by itself, and what each of its chapters says. The page that
 * plays it is YearRecapPlayer.vue; this file has no DOM and no stores, so its rules can be tested on their own.
 */

/** The last year whose recap was offered. Shared by the account's devices, so it opens on one of them, once. */
export const SEEN_KEY = 'VRCXHeadless_yearRecapSeen';
export const ENABLED_KEY = 'VRCXHeadless_yearRecap';

/** The first year to open by itself. An older one can be played from Settings. */
const FIRST_YEAR = 2026;
/** January and February: someone who first opens VRCX in the summer is not looking back at last year. */
const OFFERED_MONTHS = 2;

const HOUR = 3600000;
const DAY = 24 * HOUR;

/** @param {Date} now */
export function finishedYear(now) {
    return now.getFullYear() - 1;
}

/** @param {Date} now */
export function isSeason(now) {
    return now.getMonth() < OFFERED_MONTHS && finishedYear(now) >= FIRST_YEAR;
}

/**
 * @param {number} year
 * @returns {{ from: number; to: number; days: number[] }} The year and each of its midnights, on this device's clock
 */
export function yearRange(year) {
    const to = new Date(year + 1, 0, 1).getTime();
    const days = [];
    for (let day = 1; ; day++) {
        const start = new Date(year, 0, day).getTime();
        if (start >= to) {
            return { from: days[0], to, days };
        }
        days.push(start);
    }
}

/** @param {import('../../services/recap.js').Recap} recap */
export function hasYear(recap) {
    return recap.visits > 0 || recap.peopleCount > 0 || recap.newFriendCount > 0;
}

/** The words' colour in every chapter: they are always over the dark. */
export const INK = '#f2fff8';

/**
 * The chapters, each with the colour of its light, and what the shader draws: the portal, the inside of it, or the
 * ring of days in there. The colours are VRChat's; its logo and art are not used.
 */
const CHAPTERS = {
    portal: { light: '#2bcf5c', draws: 'portal' },
    hours: { light: '#2bcf5c', draws: 'inside' },
    days: { light: '#22b8c9', draws: 'ring' },
    worlds: { light: '#ffc83b', draws: 'inside' },
    people: { light: '#2f6bff', draws: 'inside' },
    closest: { light: '#2f6bff', draws: 'inside' },
    friends: { light: '#ff7f54', draws: 'inside' },
    end: { light: '#2bcf5c', draws: 'portal' }
};

/** @typedef {{ id: keyof typeof CHAPTERS; light: string; draws: string }} Chapter */

/**
 * The chapters this year has something to say in. A server older than this client leaves the days out.
 *
 * @param {import('../../services/recap.js').Recap} recap
 * @returns {Chapter[]}
 */
export function chaptersOf(recap) {
    const has = {
        portal: true,
        hours: recap.timeMs >= HOUR,
        days: recap.timeMs >= HOUR && !!recap.days?.some((time) => time > 0),
        worlds: recap.worlds.some(({ timeMs }) => timeMs > 0),
        people: recap.peopleCount > 1,
        closest: closestOf(recap).length > 0,
        friends: recap.newFriendCount > 0,
        end: true
    };
    return /** @type {Chapter[]} */ (
        Object.entries(CHAPTERS)
            .filter(([id]) => has[id])
            .map(([id, look]) => ({ id, ...look }))
    );
}

/** @param {import('../../services/recap.js').Recap} recap */
export function closestOf(recap) {
    return recap.people.filter(({ timeMs, displayName }) => timeMs > 0 && displayName).slice(0, 5);
}

/** @param {import('../../services/recap.js').Recap} recap */
export function topWorldsOf(recap) {
    return recap.worlds.filter(({ timeMs }) => timeMs > 0).slice(0, 5);
}

/**
 * @param {number[]} starts The year's midnights
 * @param {number[]} times The time in each day
 */
export function daysOf(starts, times) {
    const months = Array.from({ length: 12 }, () => 0);
    let longest = 0;
    times.forEach((time, i) => {
        months[new Date(starts[i]).getMonth()] += time;
        if (time > times[longest]) {
            longest = i;
        }
    });
    return { longest, biggestMonth: months.indexOf(Math.max(...months)), months };
}

/**
 * How far from the middle each of the closest friends goes round, 0 to 1: nearer for more time together.
 *
 * @param {{ timeMs: number }[]} people Longest first
 */
export function orbitsOf(people) {
    const most = people[0]?.timeMs ?? 0;
    const range = most - (people.at(-1)?.timeMs ?? 0);
    return people.map(({ timeMs }, i) => 0.2 + 0.78 * (range > 0 ? (most - timeMs) / range : i / 5));
}

/** @param {number} ms Whole hours from an hour on */
export const hoursIn = (ms) => Math.round(ms / HOUR);
/** @param {number} ms In days, to a tenth */
export const daysIn = (ms) => Math.round((ms / DAY) * 10) / 10;

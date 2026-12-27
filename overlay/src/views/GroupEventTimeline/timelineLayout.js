/** Where things go on the event timeline: its days, its marks and the lane of each event. No Vue, no requests. */

const MINUTE = 60_000;
/** Free space kept after an event before the next one may share its lane. */
const LANE_GAP_PX = 6;
/** Narrower than this an event's name cannot be read, so it is drawn this wide however short it is. */
export const MIN_BLOCK_PX = 136;
/** So far can be scrolled each way: to the eye without end, as groups do not plan further ahead. */
export const DAYS_EACH_WAY = 365;

/** `minutes` apart are the ruler's labels; `ppm` is pixels per minute. */
export const ZOOM_LEVELS = [
    { key: '15m', minutes: 15, ppm: 6 },
    { key: '1h', minutes: 60, ppm: 2.4 },
    { key: '3h', minutes: 180, ppm: 0.9 },
    { key: '6h', minutes: 360, ppm: 0.3 }
];

/**
 * @typedef {object} TimelineItem
 * @property {any} event VRChat's calendar event
 * @property {number} startMs
 * @property {number} endMs
 * @property {boolean} isFollowing
 * @property {import('./setTimes').SetTime[]} [sets] Who plays when, where the description says so
 */

/** Midnight `days` after the day `date` is in, by this device's clock, whatever daylight saving does in between. */
export function midnightAfter(date, days) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/**
 * @param {Date} anchor
 * @returns {{ from: Date; to: Date }} A year on each side of a day, from midnight to midnight
 */
export function rangeAround(anchor) {
    return { from: midnightAfter(anchor, -DAYS_EACH_WAY), to: midnightAfter(anchor, DAYS_EACH_WAY + 1) };
}

/**
 * The whole days that are worth drawing: those in view, and as much again on each side.
 *
 * @param {{ left: number; width: number }} view In pixels
 * @param {{ from: Date; to: Date }} range
 * @param {number} ppm
 * @returns {{ fromMs: number; toMs: number }}
 */
export function daysAround({ left, width }, range, ppm) {
    const day = (px, days) => midnightAfter(new Date(range.from.getTime() + (px / ppm) * MINUTE), days).getTime();
    return {
        fromMs: Math.max(range.from.getTime(), day(left - width, 0)),
        toMs: Math.min(range.to.getTime(), day(left + 2 * width, 1))
    };
}

/**
 * @param {any} event
 * @returns {{ startMs: number; endMs: number } | null} Nothing for an event without a readable start
 */
export function eventSpan(event) {
    const startMs = Date.parse(event.startsAt);
    if (Number.isNaN(startMs)) {
        return null;
    }
    const endMs = Date.parse(event.endsAt);
    return { startMs, endMs: endMs > startMs ? endMs : startMs };
}

/** Whether an event is on in a range; one that takes no time counts at its start. */
export function isInRange({ startMs, endMs }, { from, to }) {
    return startMs < to.getTime() && (endMs > from.getTime() || startMs >= from.getTime());
}

/**
 * The ruler's marks, by the wall clock: after a change to or from daylight saving they are on the same hours as
 * before. An hour that comes twice has its marks twice, where it is long enough for them.
 *
 * @param {{ from: Date; to: Date }} range
 * @param {number} minutes Between two marks
 * @returns {{ ms: number; isMidnight: boolean }[]}
 */
export function buildTicks({ from, to }, minutes) {
    const ticks = [];
    for (let day = from; day < to; day = midnightAfter(day, 1)) {
        for (let minute = 0; minute < 24 * 60; minute += minutes) {
            const ms = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minute).getTime();
            // A clock time that comes twice is read as its first: the marks of the second are missing before this one.
            while (ticks.length && ms - ticks.at(-1).ms >= 2 * minutes * MINUTE) {
                ticks.push({ ms: ticks.at(-1).ms + minutes * MINUTE, isMidnight: false });
            }
            // The hour that daylight saving skips would give two marks at one moment.
            if (!ticks.length || ms > ticks.at(-1).ms) {
                ticks.push({ ms, isMidnight: minute === 0 });
            }
        }
    }
    return ticks;
}

/**
 * Where an event is drawn: cut off at the edges of the range, and never too narrow to read.
 *
 * @param {{ startMs: number; endMs: number }} span
 * @param {{ from: Date; to: Date }} range
 * @param {number} ppm
 * @returns {{ left: number; width: number; realWidth: number }} In pixels; `realWidth` is how long it takes
 */
export function blockPosition({ startMs, endMs }, { from, to }, ppm) {
    const x = (ms) => ((ms - from.getTime()) / MINUTE) * ppm;
    const canvasWidth = x(to.getTime());
    const start = Math.max(0, x(startMs));
    const realWidth = Math.max(0, Math.min(canvasWidth, x(endMs)) - start);
    const width = Math.max(realWidth, MIN_BLOCK_PX);
    // One late on the last day is moved back rather than drawn past the edge.
    return { left: Math.max(0, Math.min(start, canvasWidth - width)), width, realWidth };
}

/**
 * The sets of an event under its block, cut off where the block is.
 *
 * @template {{ startMs: number; endMs: number }} T
 * @param {T[]} sets
 * @param {{ left: number; realWidth: number }} block
 * @param {{ from: Date }} range
 * @param {number} ppm
 * @returns {{ set: T; left: number; width: number }[]} In pixels from the left of the block
 */
export function setPositions(sets, block, { from }, ppm) {
    const x = (ms) => Math.min(block.realWidth, Math.max(0, ((ms - from.getTime()) / MINUTE) * ppm - block.left));
    return sets
        .map((set) => ({ set, left: x(set.startMs), width: x(set.endMs) - x(set.startMs) }))
        .filter(({ width }) => width > 0);
}

const areApart = (a, b) => a.left + a.width + LANE_GAP_PX <= b.left || b.left + b.width + LANE_GAP_PX <= a.left;

/** Events that overlap each other, directly or through others between them. */
function clustersOf(blocks) {
    const clusters = [];
    let end = -Infinity;
    for (const block of blocks.toSorted((a, b) => a.left - b.left || b.width - a.width)) {
        if (block.left >= end + LANE_GAP_PX) {
            clusters.push([]);
        }
        clusters.at(-1).push(block);
        end = Math.max(end, block.left + block.width);
    }
    return clusters;
}

/**
 * Puts events in as few lanes as they need without covering each other, the ones you follow above those they overlap.
 * An event's lane depends only on the ones it overlaps, so it stays put while events further away come and go.
 *
 * @template {TimelineItem} T
 * @param {T[]} items
 * @param {(item: T) => { left: number; width: number; realWidth: number }} position
 * @returns {{ item: T; left: number; width: number; realWidth: number }[][]}
 */
export function packLanes(items, position) {
    const lanes = [];
    for (const cluster of clustersOf(items.map((item) => ({ item, ...position(item) })))) {
        for (const block of cluster.toSorted((a, b) => Number(b.item.isFollowing) - Number(a.item.isFollowing))) {
            const lastFollowed = block.item.isFollowing
                ? -1
                : lanes.findLastIndex((lane) =>
                      lane.some((other) => other.item.isFollowing && !areApart(block, other))
                  );
            const free = lanes.find(
                (lane, index) => index > lastFollowed && lane.every((other) => areApart(block, other))
            );
            if (free) {
                free.push(block);
            } else {
                lanes.push([block]);
            }
        }
    }
    return lanes;
}

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    blockPosition,
    buildTicks,
    daysAround,
    DAYS_EACH_WAY,
    eventSpan,
    isInRange,
    MIN_BLOCK_PX,
    packLanes,
    rangeAround,
    setPositions,
    ZOOM_LEVELS
} from '../timelineLayout';

const HOUR = 3_600_000;
const FROM = new Date(2026, 11, 25);
const RANGE = { from: FROM, to: new Date(2027, 0, 1) };
const at = (hour) => FROM.getTime() + hour * HOUR;

function item(id, startHour, endHour, isFollowing = false) {
    return { event: { id }, startMs: at(startHour), endMs: at(endHour), isFollowing };
}
/** At 200 px an hour nothing needs widening. */
const position = (entry) => blockPosition(entry, RANGE, 200 / 60);
const ids = (lanes) => lanes.map((lane) => lane.map(({ item: { event } }) => event.id));

afterEach(() => vi.unstubAllEnvs());

describe('the days', () => {
    it('that can be scrolled to are a year each way, from midnight to midnight', () => {
        vi.stubEnv('TZ', 'Europe/Budapest');
        const { from, to } = rangeAround(new Date(2026, 11, 26, 21, 30));
        expect([from, to]).toEqual([new Date(2025, 11, 26), new Date(2027, 11, 27)]);
        expect(DAYS_EACH_WAY).toBe(365);
    });

    it('that are drawn are those in view and as much on each side, to the ends of the range', () => {
        const drawn = (left, width) => {
            const { fromMs, toMs } = daysAround({ left, width }, RANGE, 1);
            return [(fromMs - at(0)) / HOUR / 24, (toMs - at(0)) / HOUR / 24];
        };
        expect(drawn(3 * 1440, 600)).toEqual([2, 4]);
        expect(drawn(3 * 1440 + 900, 600)).toEqual([3, 5]);
        expect(drawn(0, 600)).toEqual([0, 1]);
        expect(drawn(6.9 * 1440, 600)).toEqual([6, 7]);
    });
});

describe('the marks of the ruler', () => {
    it.each(ZOOM_LEVELS)('are $minutes minutes apart at $key', ({ minutes }) => {
        const ticks = buildTicks(RANGE, minutes);
        expect(ticks).toHaveLength((7 * 24 * 60) / minutes);
        expect(ticks[1].ms - ticks[0].ms).toBe(minutes * 60_000);
        expect(ticks.filter(({ isMidnight }) => isMidnight)).toHaveLength(7);
    });

    it('stay on the same hours when the clocks change, without two at one moment', () => {
        vi.stubEnv('TZ', 'Europe/Budapest');
        const range = { from: new Date(2027, 2, 28), to: new Date(2027, 2, 30) };
        const hours = buildTicks(range, 180).map(({ ms }) => new Date(ms).getHours());
        expect(hours).toEqual([0, 3, 6, 9, 12, 15, 18, 21, 0, 3, 6, 9, 12, 15, 18, 21]);
        const hourly = buildTicks(range, 60).map(({ ms }) => ms);
        expect(hourly).toHaveLength(47);
        expect(new Set(hourly).size).toBe(47);
    });
});

describe('the marks of an hour that comes twice', () => {
    const marks = (minutes) => {
        vi.stubEnv('TZ', 'Europe/Budapest');
        return buildTicks({ from: new Date(2027, 9, 31), to: new Date(2027, 10, 1) }, minutes).map(({ ms }) => ms);
    };

    it.each([
        [15, 100],
        [60, 25]
    ])('are there twice, %i minutes apart', (minutes, count) => {
        const ticks = marks(minutes);
        expect(ticks).toHaveLength(count);
        expect(new Set(ticks.slice(1).map((ms, index) => ms - ticks[index]))).toEqual(new Set([minutes * 60_000]));
    });

    it('stay on the same hours when they are further apart than that', () => {
        expect(marks(180).map((ms) => new Date(ms).getHours())).toEqual([0, 3, 6, 9, 12, 15, 18, 21]);
    });
});

describe('the time of an event', () => {
    it('is read from VRChat, and never ends before it starts', () => {
        const startsAt = '2026-12-26T18:00:00.000Z';
        const startMs = Date.parse(startsAt);
        expect(eventSpan({ startsAt, endsAt: '2026-12-26T20:00:00.000Z' })).toEqual({
            startMs,
            endMs: startMs + 2 * HOUR
        });
        expect(eventSpan({ startsAt, endsAt: '2026-12-26T17:00:00.000Z' })).toEqual({ startMs, endMs: startMs });
        expect(eventSpan({ startsAt })).toEqual({ startMs, endMs: startMs });
        expect(eventSpan({ endsAt: startsAt })).toBeNull();
    });

    it('counts as in the range while any of it is', () => {
        const inRange = (start, end) => isInRange({ startMs: at(start), endMs: at(end) }, RANGE);
        expect(inRange(-2, 0)).toBe(false);
        expect(inRange(-2, 1)).toBe(true);
        expect(inRange(0, 0)).toBe(true);
        expect(inRange(167, 170)).toBe(true);
        expect(inRange(168, 170)).toBe(false);
    });
});

describe('the block of an event', () => {
    const block = (start, end, ppm = 1) => blockPosition({ startMs: at(start), endMs: at(end) }, RANGE, ppm);

    it('is as wide as the event is long', () => {
        expect(block(2, 5)).toEqual({ left: 120, width: 180, realWidth: 180 });
    });

    it('is widened to be readable, and still says how long the event is', () => {
        expect(block(2, 3)).toEqual({ left: 120, width: MIN_BLOCK_PX, realWidth: 60 });
    });

    it('stops at both edges of the range', () => {
        expect(block(-5, 5)).toEqual({ left: 0, width: 300, realWidth: 300 });
        expect(block(160, 200)).toEqual({ left: 9600, width: 480, realWidth: 480 });
        expect(block(167.5, 168)).toEqual({ left: 7 * 1440 - MIN_BLOCK_PX, width: MIN_BLOCK_PX, realWidth: 30 });
    });
});

describe('the lanes', () => {
    const pack = (items, place = position) => ids(packLanes(items, place));

    it('are as few as the overlaps need', () => {
        expect(pack([item(1, 0, 2), item(2, 1, 3), item(3, 2.1, 4), item(4, 3.1, 5)])).toEqual([
            [1, 3],
            [2, 4]
        ]);
    });

    it('put the events you follow above those they overlap', () => {
        expect(pack([item(1, 0, 3), item(2, 1, 4, true), item(3, 6, 7)])).toEqual([[2, 3], [1]]);
    });

    it('keep an event below each one you follow that it overlaps, also when a lane above is free again', () => {
        const items = [item(1, 0, 2, true), item(2, 1, 4, true), item(3, 2.2, 3.2), item(4, 5, 6)];
        expect(pack(items)).toEqual([[1, 4], [2], [3]]);
    });

    it('stay the same while events further away come and go', () => {
        const near = [item(1, 10, 13), item(2, 11, 14, true), item(3, 12, 15)];
        const far = [item(4, 0, 9, true), item(5, 1, 9, true), item(6, 2, 9, true), item(7, 20, 30, true)];
        const laneOf = (items) => {
            const lanes = pack(items);
            return [1, 2, 3].map((id) => lanes.findIndex((lane) => lane.includes(id)));
        };
        expect(laneOf([...far, ...near])).toEqual(laneOf(near));
    });

    it('keep short events apart where their blocks are wider than their time', () => {
        const items = [item(1, 0, 1), item(2, 1.5, 2.5)];
        expect(pack(items)).toEqual([[1, 2]]);
        expect(pack(items, (entry) => blockPosition(entry, RANGE, 0.3))).toEqual([[1], [2]]);
    });

    it('are none without events', () => {
        expect(pack([])).toEqual([]);
    });
});

describe('the sets under an event', () => {
    it('are at their hours, cut off where the block is', () => {
        const range = { from: new Date(2026, 11, 26), to: new Date(2026, 11, 27) };
        const hour = (h) => new Date(2026, 11, 26, h).getTime();
        const sets = [
            { startMs: hour(-3), endMs: hour(-1) },
            { startMs: hour(-1), endMs: hour(1) },
            { startMs: hour(1), endMs: hour(3) }
        ];
        const block = blockPosition({ startMs: hour(-3), endMs: hour(3) }, range, 2);
        expect(setPositions(sets, block, range, 2)).toEqual([
            { set: sets[1], left: 0, width: 120 },
            { set: sets[2], left: 120, width: 240 }
        ]);
    });
});

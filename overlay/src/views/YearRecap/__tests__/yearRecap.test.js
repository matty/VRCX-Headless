import { describe, expect, it } from 'vitest';

import {
    chaptersOf,
    closestOf,
    daysIn,
    daysOf,
    finishedYear,
    hasYear,
    isSeason,
    orbitsOf,
    yearRange
} from '../yearRecap';
import { lightsFor } from '../stage';

const HOUR = 3600000;
const person = (n, timeMs) => ({ userId: `usr_${n}`, displayName: `Person ${n}`, timeMs, instances: 1 });
const EMPTY = { timeMs: 0, visits: 0, worldCount: 0, worlds: [], peopleCount: 0, people: [], newFriendCount: 0 };
const FULL = {
    ...EMPTY,
    timeMs: 100 * HOUR,
    visits: 9,
    worldCount: 1,
    worlds: [{ worldId: 'wrld_1', worldName: 'Quiet Pier', timeMs: HOUR, visits: 9 }],
    peopleCount: 40,
    people: [person(1, HOUR)],
    newFriendCount: 2,
    days: [0, HOUR]
};
const ids = (recap) => chaptersOf(recap).map(({ id }) => id);

describe('when it opens by itself', () => {
    it.each([
        ['New Year 2027', new Date(2027, 0, 1), true],
        ['the end of February', new Date(2027, 1, 28, 23), true],
        ['March', new Date(2027, 2, 1), false],
        ['31 December', new Date(2026, 11, 31, 23, 59), false],
        ['the January before the first recap', new Date(2026, 0, 5), false],
        ['a later January', new Date(2030, 0, 5), true]
    ])('%s: %s', (_name, now, expected) => {
        expect(isSeason(now)).toBe(expected);
    });

    it('is about the last finished year', () => {
        expect(finishedYear(new Date(2027, 0, 1))).toBe(2026);
        expect(finishedYear(new Date(2026, 11, 31))).toBe(2025);
    });
});

it('has every midnight of the year', () => {
    const { from, to, days } = yearRange(2026);
    expect(days).toHaveLength(365);
    expect(yearRange(2028).days).toHaveLength(366);
    expect([from, to]).toEqual([new Date(2026, 0, 1).getTime(), new Date(2027, 0, 1).getTime()]);
    expect(days.every((day) => new Date(day).getHours() === 0)).toBe(true);
});

describe('the chapters', () => {
    it('are all there for a full year', () => {
        expect(ids(FULL)).toEqual(['portal', 'hours', 'days', 'worlds', 'people', 'closest', 'friends', 'end']);
    });

    it('leave out what the year has nothing to say about', () => {
        expect(ids({ ...EMPTY, newFriendCount: 1 })).toEqual(['portal', 'friends', 'end']);
        expect(ids({ ...FULL, people: [person(1, 0)] })).not.toContain('closest');
    });

    it('do without the days when an older server does not send them', () => {
        const { days: _days, ...older } = FULL;
        expect(ids(older)).not.toContain('days');
        expect(ids(older)).toContain('hours');
    });
});

it('tells an empty year from one with something in it', () => {
    expect(hasYear(EMPTY)).toBe(false);
    expect(hasYear({ ...EMPTY, visits: 1 })).toBe(true);
    expect(hasYear({ ...EMPTY, newFriendCount: 1 })).toBe(true);
});

it('finds the longest day and the biggest month', () => {
    const { days } = yearRange(2026);
    const times = days.map(() => 0);
    times[40] = 5 * HOUR;
    times[200] = 3 * HOUR;
    times[201] = 3 * HOUR;
    expect(daysOf(days, times)).toMatchObject({ longest: 40, biggestMonth: 6 });
});

describe('the closest friends', () => {
    it('are five at most, with time together', () => {
        const people = [9, 8, 7, 6, 5, 4].map((hours) => person(hours, hours * HOUR));
        expect(closestOf({ ...EMPTY, people })).toEqual(people.slice(0, 5));
        expect(closestOf({ ...EMPTY, people: [person(1, 0)] })).toEqual([]);
    });

    it('go round nearer for more time, also when it is the same or there is one', () => {
        const [first, second, third] = orbitsOf([person(1, 10), person(2, 5), person(3, 0)]);
        expect([first, second, third]).toEqual([0.2, 0.2 + 0.39, 0.98]);
        expect(orbitsOf([person(1, 5), person(2, 5)])[1]).toBeCloseTo(0.356);
        expect(orbitsOf([person(1, 5)])).toEqual([0.2]);
    });
});

it('says there is a light for each person only when there is', () => {
    expect(lightsFor(4312)).toEqual({ count: 4312, isOneEach: true });
    expect(lightsFor(12)).toMatchObject({ isOneEach: false });
    expect(lightsFor(90000)).toMatchObject({ isOneEach: false });
});

it('gives days to a tenth', () => {
    expect(daysIn(1284 * HOUR)).toBe(53.5);
});

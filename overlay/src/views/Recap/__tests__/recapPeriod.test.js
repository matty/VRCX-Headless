import { describe, expect, it } from 'vitest';

import { periodAt, periodName, RECAP_PERIODS, stepPeriod } from '../recapPeriod';

const DAY = 24 * 60 * 60 * 1000;
const at = (...parts) => new Date(...parts);

describe('periodAt', () => {
    // 23 December 2026 is a Wednesday.
    it.each([
        ['Monday', 1, at(2026, 11, 21)],
        ['Sunday', 0, at(2026, 11, 20)],
        ['Saturday', 6, at(2026, 11, 19)]
    ])('starts a week on %s when the setting says so', (_name, weekStartsOn, from) => {
        const range = periodAt('week', at(2026, 11, 23, 15, 30), weekStartsOn);
        expect(range.from).toEqual(from);
        expect(range.to).toEqual(at(2026, 11, from.getDate() + 7));
    });

    it('keeps the first and last moment of a week in it', () => {
        const { from, to } = periodAt('week', at(2026, 11, 21), 1);
        expect(from).toEqual(at(2026, 11, 21));
        expect(periodAt('week', new Date(to.getTime() - 1), 1).from).toEqual(from);
        expect(periodAt('week', to, 1).from).toEqual(to);
    });

    it('gives whole months and years', () => {
        expect(periodAt('month', at(2028, 1, 29, 12), 1)).toEqual({ from: at(2028, 1, 1), to: at(2028, 2, 1) });
        expect(periodAt('month', at(2026, 11, 31), 1).to).toEqual(at(2027, 0, 1));
        expect(periodAt('year', at(2026, 5, 1), 1)).toEqual({ from: at(2026, 0, 1), to: at(2027, 0, 1) });
    });

    it('ends every period at midnight across a year of clock changes, within what a recap may cover', () => {
        for (const period of RECAP_PERIODS) {
            for (let day = 0; day < 366; day++) {
                const { from, to } = periodAt(period, at(2028, 0, 1 + day, 12), 1);
                expect([from.getHours(), to.getHours()]).toEqual([0, 0]);
                expect(to - from).toBeLessThanOrEqual(367 * DAY);
            }
        }
    });
});

describe('stepPeriod', () => {
    it.each(RECAP_PERIODS)('steps back and forward through each %s without a gap', (period) => {
        let range = periodAt(period, at(2026, 2, 31, 12), 1);
        for (let i = 0; i < 60; i++) {
            const before = periodAt(period, stepPeriod(range, -1), 1);
            expect(before.to).toEqual(range.from);
            expect(periodAt(period, stepPeriod(before, 1), 1)).toEqual(range);
            range = before;
        }
    });
});

describe('periodName', () => {
    it('names the last day of a week, not the first of the next', () => {
        expect(periodName('week', periodAt('week', at(2026, 11, 23), 1), 'en')).toMatch(/Dec 21.+27, 2026/);
        expect(periodName('month', periodAt('month', at(2026, 11, 23), 1), 'en')).toBe('December 2026');
        expect(periodName('year', periodAt('year', at(2026, 11, 23), 1), 'en')).toBe('2026');
    });
});

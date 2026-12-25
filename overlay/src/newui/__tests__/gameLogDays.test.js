import { describe, expect, it } from 'vitest';

import { dayName, groupVisitsByDay } from '../gameLogDays';

const at = (day, hour) => new Date(2026, 2, day, hour).toISOString();

describe('the Game Log by day', () => {
    it('puts a visit under the day it began on, and adds up the time', () => {
        const days = groupVisitsByDay([
            { created_at: at(5, 20), duration: null },
            { created_at: at(5, 1), duration: 600 },
            { created_at: at(4, 23), duration: 7_200_000 }
        ]);
        expect(days.map(({ key, visits, duration }) => [key, visits.length, duration])).toEqual([
            ['2026-3-5', 2, 600],
            ['2026-3-4', 1, 7_200_000]
        ]);
    });

    it('names the last two days, and dates the others', () => {
        const now = new Date(2026, 2, 5, 0, 30).getTime();
        const name = (year, month, day) => dayName(new Date(year, month, day), 'en', now);
        expect(name(2026, 2, 5)).toBe('Today');
        expect(name(2026, 2, 4)).toBe('Yesterday');
        expect(name(2026, 2, 3)).toBe('Tuesday, March 3');
        expect(name(2025, 11, 31)).toBe('Wednesday, December 31, 2025');
    });
});

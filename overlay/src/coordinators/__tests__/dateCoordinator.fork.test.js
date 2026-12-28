import { beforeEach, describe, expect, test, vi } from 'vitest';

const appearance = vi.hoisted(() => ({ dtIsoFormat: true, dtHour12: false, currentCulture: 'en-us' }));
vi.mock('../../stores', () => ({ useAppearanceSettingsStore: () => appearance }));

import { formatDateFilter } from '../dateCoordinator';

describe('Force ISO Date Format', () => {
    const date = new Date(2026, 1, 3, 4, 5, 6).toJSON();

    beforeEach(() => {
        appearance.dtIsoFormat = true;
        appearance.dtHour12 = false;
    });

    test('puts the month before the day in every format with a date', () => {
        expect(formatDateFilter(date, 'long')).toBe('2026-02-03 04:05:06');
        expect(formatDateFilter(date, 'short')).toBe('02-03 04:05');
        expect(formatDateFilter(date, 'date')).toBe('2026-02-03');
    });

    test('leaves a time without a date to the 12 or 24 hour setting', () => {
        expect(formatDateFilter(date, 'time')).toBe('04:05');
        appearance.dtHour12 = true;
        expect(formatDateFilter(date, 'time')).toMatch(/^4:05\s?am$/i);
    });

    test('changes nothing while it is off', () => {
        appearance.dtIsoFormat = false;
        expect(formatDateFilter(date, 'short')).toBe('02/03 04:05');
        expect(formatDateFilter(date, 'date')).toBe('02/03/2026');
    });
});

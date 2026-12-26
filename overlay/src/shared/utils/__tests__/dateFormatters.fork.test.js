import { expect, test } from 'vitest';

import { formatDate } from '../dateFormatters';

const DATE = new Date('2026-03-04T15:06:07Z');
const LONG = { month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: 'numeric' };
const TIME = { hour: 'numeric', minute: 'numeric' };

test.each(['en-gb', 'en-US', 'ja', 'de'])('formats as the built-ins do (%s)', (locale) => {
    for (const hourCycle of ['h12', 'h23']) {
        for (let i = 0; i < 2; i++) {
            expect(formatDate(DATE, locale, { ...LONG, hourCycle })).toBe(
                DATE.toLocaleDateString(locale, { ...LONG, hourCycle })
            );
            expect(formatDate(DATE, locale, { ...TIME, hourCycle })).toBe(
                DATE.toLocaleTimeString(locale, { ...TIME, hourCycle })
            );
        }
    }
});

test('an invalid date is words, not an error', () => {
    expect(formatDate(new Date(NaN), 'en-gb', LONG)).toBe('Invalid Date');
});

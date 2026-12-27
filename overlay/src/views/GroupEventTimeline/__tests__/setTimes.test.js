import { describe, expect, it } from 'vitest';

import { parseSetTimes } from '../setTimes';

const at = (iso) => Date.parse(iso);
const span = (from, to) => ({ startMs: at(from), endMs: at(to) });
// 23:30 to 06:00 in Central Europe, in winter.
const NIGHT = span('2026-12-26T22:30Z', '2026-12-27T05:00Z');
const short = (sets) => sets.map((set) => [new Date(set.startMs).toISOString().slice(0, 16), set.name, set.note]);
const names = (text, when = NIGHT) => parseSetTimes(text, when).map(({ name }) => name);

describe('reading set times from a description', () => {
    it('reads a time, a name and a genre a line, over midnight', () => {
        const sets = parseSetTimes(
            [
                'Our monthly night out',
                '',
                '6:00PM EST - _fixture - Jersey/140',
                '7:00PM EST -  W A V E S   -   Downtempo ',
                '10:30PM EST - Half-Moon - Bass / top 40 - live'
            ].join('\n'),
            NIGHT
        );
        expect(short(sets)).toEqual([
            ['2026-12-26T23:00', '_fixture', 'Jersey/140'],
            ['2026-12-27T00:00', 'W A V E S', 'Downtempo'],
            ['2026-12-27T03:30', 'Half-Moon', 'Bass / top 40 - live']
        ]);
        // Each until the next one, the last until the event ends.
        expect(sets.map(({ endMs }) => endMs)).toEqual([sets[1].startMs, sets[2].startMs, NIGHT.endMs]);
    });

    it('reads one moment given in several zones', () => {
        const text =
            '23:30 CET / 22:30 UTC / 17:30 EST - One\n01:00 CET (00:00 UTC) | 7PM EST - Two\n02:00 CET – Three';
        expect(short(parseSetTimes(text, NIGHT))).toEqual([
            ['2026-12-26T22:30', 'One', ''],
            ['2026-12-27T00:00', 'Two', ''],
            ['2026-12-27T01:00', 'Three', '']
        ]);
    });

    it('takes the winter name of a zone for its clock in summer', () => {
        const summer = span('2026-07-04T18:00Z', '2026-07-04T23:00Z');
        const text = '8:00 PM CET One\n9:00 PM CEST Two\n4PM EST/EDT Three\n21:00 UTC Four\n19:00 UTC-3 Five';
        expect(short(parseSetTimes(text, summer))).toEqual([
            ['2026-07-04T18:00', 'One', ''],
            ['2026-07-04T19:00', 'Two', ''],
            ['2026-07-04T20:00', 'Three', ''],
            ['2026-07-04T21:00', 'Four', ''],
            ['2026-07-04T22:00', 'Five', '']
        ]);
    });

    it('reads when a set ends, bullets and Discord times', () => {
        const start = NIGHT.startMs / 1000;
        const sets = parseSetTimes(
            `• 23:30 - 00:15 CET: One\n🎧 1am-2am CET Two\n<t:${start + 3 * 3600}:t> Three`,
            NIGHT
        );
        expect(sets.map(({ startMs, endMs, name }) => [name, (endMs - startMs) / 60_000])).toEqual([
            ['One', 45],
            ['Two', 60],
            ['Three', 210]
        ]);
    });

    it('takes a zone named once for every line, and none when several are named', () => {
        expect(short(parseSetTimes('Set times (EST)\n18:00 One\n19:00 Two', NIGHT))[0][0]).toBe('2026-12-26T23:00');
        expect(names('EST or CET?\n18:00 One\n19:00 Two')).toEqual([]);
        expect(names('23:30 One\n00:30 Two')).toEqual([]);
    });

    it.each([
        ['UTC+00:30', '2026-12-26T22:30'],
        ['UTC-00:30', '2026-12-26T23:30'],
        ['UTC-3:30', '2026-12-27T02:30']
    ])('reads the minutes of %s', (zone, first) => {
        const evening = span('2026-12-26T22:00Z', '2026-12-27T05:00Z');
        const sets = parseSetTimes(`23:00 ${zone} One\n23:30 ${zone} Two`, evening);
        expect(short(sets)[0]).toEqual([first, 'One', '']);
    });

    describe('on the night daylight saving changes', () => {
        const starts = (text, from, to) => parseSetTimes(text, span(from, to)).map(({ startMs }) => iso(startMs));
        const iso = (ms) => new Date(ms).toISOString().slice(11, 16);

        it('takes the time that is in the event when the hour comes twice', () => {
            const text = '1:30 AM ET - One\n2:30 AM ET - Two';
            expect(starts(text, '2026-11-01T06:00Z', '2026-11-01T09:00Z')).toEqual(['06:30', '07:30']);
            expect(starts(text, '2026-11-01T05:00Z', '2026-11-01T09:00Z')).toEqual(['05:30', '07:30']);
        });

        it('goes through the hour twice when the sets do', () => {
            const text = '1:00 AM ET - One\n1:30 AM ET - Two\n1:00 AM ET - Three\n1:30 AM - 1:45 AM ET - Four';
            const sets = parseSetTimes(text, span('2026-11-01T05:00Z', '2026-11-01T08:00Z'));
            expect(sets.map(({ startMs }) => iso(startMs))).toEqual(['05:00', '05:30', '06:00', '06:30']);
            expect(iso(sets[3].endMs)).toBe('06:45');
        });

        it('still reads a time that is skipped', () => {
            const text = '2:30 AM ET - One\n4:00 AM ET - Two';
            expect(starts(text, '2027-03-14T06:00Z', '2027-03-14T10:00Z')).toEqual(['07:30', '08:00']);
        });
    });

    it('is quick with any text', () => {
        const start = performance.now();
        for (const text of [' ', '- ', '1:00 ', 'EST/', '1am-', '(']) {
            const line = `23:30 CET ${text.repeat(20_000)}x`;
            parseSetTimes(`${line}\n${line}\n${text.repeat(20_000)}`, NIGHT);
        }
        expect(performance.now() - start).toBeLessThan(2000);
    });

    it('joins sets at one time, and puts two stages in order', () => {
        expect(names('00:00 UTC One\n02:00 UTC Two\nStage 2\n00:00 UTC Three\n01:00 UTC Four')).toEqual([
            'One & Three',
            'Four',
            'Two'
        ]);
    });

    it('finds the day in an event longer than one', () => {
        const long = span('2026-12-24T00:55Z', '2026-12-25T01:00Z');
        expect(short(parseSetTimes('19:30 CET One\n00:00 CET Two\n01:00 CET Three', long))).toEqual([
            ['2026-12-24T18:30', 'One', ''],
            ['2026-12-24T23:00', 'Two', ''],
            ['2026-12-25T00:00', 'Three', '']
        ]);
    });

    it.each([
        ['no description', undefined],
        ['one time', 'Doors at 8\n23:30 CET start'],
        ['times of other days', 'every:\nThursday 7:30 pm EST/EDT\nFriday 7 pm EST\n7pm CET Sunday\n8pm CET Monday'],
        ['numbers', '1.000 members\n18+ only\n30min after the start\n2h long\n4 DJs\n99:99 CET what\n25:00 CET what'],
        ['times without a name', '23:30 CET\n00:30 CET -']
    ])('finds none in %s', (_, text) => {
        expect(parseSetTimes(text, NIGHT)).toEqual([]);
    });
});

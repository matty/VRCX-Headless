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

    it('leaves out a time in a zone it does not know, and does not take another for it', () => {
        const evening = span('2026-12-26T12:00Z', '2026-12-27T04:00Z');
        const known = '7:00PM EST B\n8:00PM EST C';
        for (const line of ['6:00PM IST A', '6:00PM IST - A', '6:00-6:30PM (AKST) A', '6PM IST/HST A']) {
            expect(names(`${line}\n${known}`, evening)).toEqual(['B', 'C']);
        }
        expect(names('Times in IST, EST viewers welcome\n6:00PM A\n7:00PM B', evening)).toEqual([]);
        // Given in one that is known too, it is read.
        expect(names(`6:00PM EST / 4:30AM IST - A\n${known}`, evening)).toEqual(['A', 'B', 'C']);
    });

    it('lets a set go on until the next one when its end is in a zone it does not know', () => {
        const evening = span('2026-12-26T17:00Z', '2026-12-26T23:00Z');
        const sets = parseSetTimes('18:00 UTC - 19:00 IST A\n20:00 UTC B', evening);
        expect(short(sets).map(([start, name]) => [start.slice(11), name])).toEqual([
            ['18:00', 'A'],
            ['20:00', 'B']
        ]);
        expect(sets[0].endMs).toBe(sets[1].startMs);
        // An end without any zone, after a start that needs none.
        const discord = evening.startMs / 1000;
        const [first, second] = parseSetTimes(`<t:${discord}> - 17:30 A\n<t:${discord + 7200}> B`, evening);
        expect(first.endMs).toBe(second.startMs);
    });

    it('gives both ends of a span the AM or PM that only one has', () => {
        const day = span('2026-12-26T14:00Z', '2026-12-27T14:00Z');
        const times = (text) =>
            parseSetTimes(text, day).map(({ startMs, endMs }) =>
                [startMs, endMs].map((ms) => new Date(ms).toISOString().slice(11, 16)).join('-')
            );
        expect(times('10:00-11:00PM UTC A\n11:00-12:00AM UTC B\n12:00-1:00AM UTC C')).toEqual([
            '22:00-23:00',
            '23:00-00:00',
            '00:00-01:00'
        ]);
        expect(times('3PM-4:30 UTC A\n11:00PM-12:30 UTC B')).toEqual(['15:00-16:30', '23:00-00:30']);
        expect(times('20:00-9:00PM UTC A\n11:00-1:00PM UTC B')).toEqual(['20:00-21:00', '11:00-13:00']);
    });

    it('takes WEST for a zone only after a time', () => {
        expect(names('Instance: US WEST\n23:30 One\n00:30 Two')).toEqual([]);
        expect(names('Times in EST, instance US WEST\n6:00PM One\n7:00PM Two')).toEqual(['One', 'Two']);
        const summer = span('2026-07-04T18:00Z', '2026-07-04T23:00Z');
        expect(short(parseSetTimes('20:00 WEST One\n21:00 Two', summer))).toEqual([
            ['2026-07-04T19:00', 'One', ''],
            ['2026-07-04T20:00', 'Two', '']
        ]);
    });

    it('takes a time with a dot only with a zone or AM or PM of its own', () => {
        const dates = 'Doors 23:30 CET\nNext dates:\n01.12 - House\n02.12 - Techno\n03.12 - Trance';
        expect(names(dates)).toEqual([]);
        expect(names('23.30 CET One\n00.30 - 01.30 CET Two\n7.30pm EST Three')).toEqual(['One', 'Two', 'Three']);
    });

    describe('in an event of several days', () => {
        const DAYS = span('2026-12-26T18:00Z', '2026-12-28T06:00Z');
        const days = (text) => short(parseSetTimes(text, DAYS)).map(([start, name]) => `${name} ${start.slice(8)}`);

        it('starts again for another stage', () => {
            expect(days('Main\n20:00 UTC A\n22:00 UTC B\n\nSecond\n21:00 UTC C\n23:00 UTC D')).toEqual([
                'A 26T20:00',
                'C 26T21:00',
                'B 26T22:00',
                'D 26T23:00'
            ]);
        });

        it('goes on for the next day, with or without a heading that says so', () => {
            const two = ['A 26T20:00', 'B 26T22:00', 'C 27T20:00', 'D 27T22:00'];
            for (const heading of ['', 'Day 2', 'Sunday', '27 December', 'Dec 27th', '27.12.']) {
                expect(days(`20:00 UTC A\n22:00 UTC B\n${heading}\n20:00 UTC C\n22:00 UTC D`)).toEqual(two);
            }
        });

        it('goes on a day later when the next day starts at a later hour', () => {
            const one = '20:00 UTC A\n22:00 UTC B';
            expect(days(`${one}\nDay 2\n23:00 UTC C\n23:30 UTC D`)).toEqual([
                'A 26T20:00',
                'B 26T22:00',
                'C 27T23:00',
                'D 27T23:30'
            ]);
            expect(days(`Day 1\n${one}\n01:00 UTC C\nDay 2\n02:00 UTC D\nDay 3\n03:00 UTC E`)).toEqual([
                'A 26T20:00',
                'B 26T22:00',
                'C 27T01:00',
                'D 27T02:00',
                'E 28T03:00'
            ]);
        });

        it('does not start again after a remark about a set', () => {
            const text = '20:00 UTC A\nlive\n01:00 UTC B\nvinyl only\n20:00 UTC C\nall night\n01:00 UTC D';
            expect(days(text)).toEqual(['A 26T20:00', 'B 27T01:00', 'C 27T20:00', 'D 28T01:00']);
        });
    });

    it('takes a remark for no other stage once a list is past its first day', () => {
        const long = span('2026-12-26T18:00Z', '2026-12-28T06:00Z');
        const starts = (text) => short(parseSetTimes(text, long)).map(([start, name]) => `${name} ${start.slice(8)}`);
        const days = '20:00 UTC A\n22:00 UTC B\n01:00 UTC C\n20:00 UTC D\n22:00 UTC E';
        const inOrder = ['A 26T20:00', 'B 26T22:00', 'C 27T01:00', 'D 27T20:00', 'E 27T22:00'];
        expect(starts(`${days}\nvinyl only\n01:00 UTC F\n03:00 UTC G`)).toEqual([
            ...inOrder,
            'F 28T01:00',
            'G 28T03:00'
        ]);
        expect(starts(`${days}\nlive\n23:00 UTC F\nvinyl only\n01:00 UTC G\n03:00 UTC H`).slice(5)).toEqual([
            'F 27T23:00',
            'G 28T01:00',
            'H 28T03:00'
        ]);
        // A stage after two days with a heading each does start again.
        const twoDays = '20:00 UTC A\n22:00 UTC B\nDay 2\n20:00 UTC C\n22:00 UTC D';
        expect(starts(`${twoDays}\nSecond stage\n19:00 UTC E\n21:00 UTC F`).slice(0, 4)).toEqual([
            'E 26T19:00',
            'A 26T20:00',
            'F 26T21:00',
            'B 26T22:00'
        ]);
    });

    it('starts again after a list of more than a day when a line names a stage', () => {
        const long = span('2026-12-26T18:00Z', '2026-12-28T23:00Z');
        const starts = (text) => short(parseSetTimes(text, long)).map(([start, name]) => `${name} ${start.slice(8)}`);
        const days = 'Main stage\n20:00 UTC A\n22:00 UTC B\n01:00 UTC C\n20:00 UTC D\n22:00 UTC E';
        const sets = '19:00 UTC F\n21:00 UTC G';
        for (const heading of ['Second stage', '** ROOM 2 **', 'Techno Floor:', 'Stage 2 - Techno']) {
            expect(starts(`${days}\n${heading}\n${sets}`)).toEqual([
                'F 26T19:00',
                'A 26T20:00',
                'G 26T21:00',
                'B 26T22:00',
                'C 27T01:00',
                'D 27T20:00',
                'E 27T22:00'
            ]);
        }
        // Also when its first set is later in the day than the last one before it.
        expect(starts(`${days}\nSecond stage\n23:00 UTC F\n23:30 UTC G`).slice(0, 4)).toEqual([
            'A 26T20:00',
            'B 26T22:00',
            'F 26T23:00',
            'G 26T23:30'
        ]);
        for (const remark of [
            'live from the main stage',
            'on stage 2',
            'Room for everyone here',
            'Day 3 - Main stage'
        ]) {
            expect(starts(`${days}\n${remark}\n${sets}`).slice(-2)).toEqual(['F 28T19:00', 'G 28T21:00']);
        }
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

        it('finds the next day after the night that is an hour shorter', () => {
            const text = 'Day 1\n01:30 CET One\n03:30 CET Two\nDay 2\n00:00 CET Three\n01:00 CET Four';
            const sets = parseSetTimes(text, span('2027-03-28T00:00Z', '2027-03-31T00:00Z'));
            expect(sets.map(({ startMs }) => new Date(startMs).toISOString().slice(8, 16))).toEqual([
                '28T00:30',
                '28T01:30',
                '28T22:00',
                '28T23:00'
            ]);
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

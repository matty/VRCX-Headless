import { createI18n } from 'vue-i18n';
import { describe, expect, it } from 'vitest';

import { awayLength, awayLine, awayText, isInDays, layoutAway, outageNote } from '../awaySummary';

import en from '../../localization/fork/en.json';

const { t } = createI18n({ legacy: false, locale: 'en', messages: { en } }).global;
const HOUR = 60 * 60 * 1000;

let at = 1000;
const entry = (kind, name, more = {}) => ({
    kind,
    userId: `usr_${name}`,
    name,
    at: --at,
    count: 1,
    favorite: false,
    ...more
});
function card(items, more = {}) {
    const counts = {};
    for (const { kind } of items) counts[kind] = (counts[kind] ?? 0) + 1;
    return { since: 0, until: 9 * HOUR, asOf: 9 * HOUR, outages: [], counts, items, ...more };
}
const many = (kind, count) => Array.from({ length: count }, (_, i) => entry(kind, `${kind} ${i}`));
const names = (items) => items.map((item) => item.name);

describe('the folded line', () => {
    it('names a favourite and counts the rest', () => {
        const others = [entry('request', 'Quillfinch'), entry('friend', 'Lumipaw')];
        const line = (kind) => awayLine(card([...others, entry(kind, 'Kaelthorne', { favorite: true })]), t);
        expect(line('invite')).toBe('Kaelthorne invited you, 2 more');
        expect(line('join')).toBe('Kaelthorne wanted to join you, 2 more');
        expect(line('name')).toBe('Kaelthorne has a new name, 2 more');
        expect(line('friend')).toBe('Kaelthorne is a new friend, 2 more');
        expect(awayLine(card([entry('invite', 'Kaelthorne', { favorite: true })]), t)).toBe('Kaelthorne invited you');
    });

    it('counts the first kind when there is no favourite', () => {
        expect(awayLine(card(many('friend', 1)), t)).toBe('1 new friend');
        expect(awayLine(card([...many('unfriend', 2), ...many('name', 1)]), t)).toBe('2 no longer friends, 1 more');
        expect(awayLine(card(many('unfriend', 1)), t)).toBe('1 no longer a friend');
        expect(awayLine(card([...many('invite', 2), ...many('join', 1)]), t)).toBe('3 invites');
    });
});

describe('the rows', () => {
    it('are flat up to six, favourites first', () => {
        const items = [
            entry('invite', 'Ashrook'),
            entry('unfriend', 'Oskarvind'),
            entry('name', 'Mochi Wisp', { favorite: true }),
            entry('friend', 'Lumipaw'),
            entry('request', 'Quillfinch'),
            entry('name', 'Dj Fernwave')
        ];
        const { rows, groups } = layoutAway(card(items));
        expect(names(rows)).toEqual(['Mochi Wisp', 'Quillfinch', 'Lumipaw', 'Oskarvind', 'Dj Fernwave', 'Ashrook']);
        expect(groups).toEqual([]);
    });

    it('are favourites and groups of five beyond that, with the whole count', () => {
        const items = [
            entry('invite', 'Kaelthorne', { favorite: true }),
            ...many('name', 7),
            ...many('invite', 4),
            ...many('join', 2)
        ];
        const { rows, groups } = layoutAway(card(items, { counts: { invite: 5, join: 2, name: 407 } }));
        expect(names(rows)).toEqual(['Kaelthorne']);
        expect(groups.map(({ kind, page, count, rows: shown }) => [kind, page, count, shown.length])).toEqual([
            ['name', 'friend-log', 407, 5],
            ['invite', 'notification', 6, 5]
        ]);
    });

    it('put favourites beyond the first five in the groups', () => {
        const favorites = many('invite', 8).map((item) => ({ ...item, favorite: true }));
        const { rows, groups } = layoutAway(card(favorites));
        expect(rows).toHaveLength(5);
        expect(groups).toMatchObject([{ kind: 'invite', count: 3 }]);
    });

    it('say what happened, and never who ended a friendship', () => {
        const text = (kind, more) => awayText(entry(kind, 'X', more), t);
        expect(text('invite', { worldName: 'Club Halcyon' })).toBe('Invited you to Club Halcyon');
        expect(text('invite', { worldName: 'Club Halcyon', count: 3 })).toBe('Invited you 3 times');
        expect(text('invite')).toBe('Invited you');
        expect(text('join')).toBe('Wanted to join you');
        expect(text('join', { count: 2 })).toBe('Wanted to join you 2 times');
        expect(text('request')).toBe('Friend request, not answered');
        expect(text('friend')).toBe('New friend');
        expect(text('unfriend')).toBe('No longer your friend');
        expect(text('name', { oldName: 'Fernwave' })).toBe('Was Fernwave');
    });
});

it('counts a short absence in hours and a long one in days', () => {
    const length = (hours) => awayLength(card([], { until: hours * HOUR }), t);
    expect([1, 9, 26, 6 * 24].map(length)).toEqual(['1 hour', '9 hours', '26 hours', '6 days']);
    expect(isInDays(card([]))).toBe(false);
    expect(isInDays(card([], { until: 24 * HOUR }))).toBe(true);
});

it('says when the server could not look', () => {
    const note = (outages) => outageNote(card([], { outages }), t, (time) => `${time}h`);
    const missing = 'Invites from then may be missing. What it found afterwards shows the time it was found.';
    expect(note([])).toBe('');
    expect(note([{ from: 2, to: 5, kind: 'server' }])).toBe(`The server was offline from 2h to 5h. ${missing}`);
    expect(note([{ from: 2, to: 5, kind: 'vrchat' }])).toBe(
        `The server had no connection to VRChat from 2h to 5h. ${missing}`
    );
    expect(note([{ from: 2, to: null, kind: 'vrchat' }])).toBe(
        `The server has had no connection to VRChat since 2h. ${missing}`
    );
    expect(
        note([
            { from: 2, to: 3, kind: 'server' },
            { from: 4, to: 5, kind: 'vrchat' }
        ])
    ).toBe(`The server was offline or without VRChat 2 times from 2h to 5h. ${missing}`);
});

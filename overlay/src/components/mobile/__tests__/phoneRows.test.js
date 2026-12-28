import { describe, expect, it } from 'vitest';

import { groupRowsByDay, hasFact, rowParts, rowSubject } from '../phoneRows';

describe('rowParts', () => {
    it("reads the Feed's columns", () => {
        expect(rowParts(['expander', 'created_at', 'type', 'displayName', 'detail', 'trailing'])).toEqual({
            time: 'created_at',
            kind: 'type',
            title: 'displayName',
            detail: 'detail',
            facts: []
        });
    });

    it('keeps a column it does not know as a fact, so that nothing a table shows is lost', () => {
        expect(rowParts(['displayName', 'somethingNew']).facts).toEqual(['somethingNew']);
    });

    it("puts the Friend List's status beside the name, and its long facts away until sorted by", () => {
        const ids = ['friendNumber', 'avatar', 'displayName', 'rank', 'status', 'joinCount', 'unfriend'];
        expect(rowParts(ids)).toMatchObject({ picture: 'avatar', mark: 'status', facts: ['rank'] });
        expect(rowParts(ids)).not.toHaveProperty('detail');
        expect(rowParts(ids, 'joinCount').facts).toEqual(['rank', 'joinCount']);
    });

    it('goes by the date the list is sorted by', () => {
        const ids = ['name', 'updated_at', 'created_at'];
        expect(rowParts(ids).time).toBe('created_at');
        expect(rowParts(ids, 'updated_at')).toMatchObject({ time: 'updated_at', facts: ['created_at'] });
    });
});

describe('hasFact', () => {
    const cell = (value, accessorFn = () => {}) => ({ column: { accessorFn }, getValue: () => value });

    it('is false for an empty value, and true for a column that has none to read', () => {
        expect(hasFact(cell('x'))).toBe(true);
        expect(hasFact(cell(''))).toBe(false);
        expect(hasFact(cell([]))).toBe(false);
        expect(hasFact({ column: {} })).toBe(true);
    });
});

describe('rowSubject', () => {
    it('is the user, else the world, else nothing', () => {
        const worldId = 'wrld_00000000-0000-4000-8000-000000000001';
        expect(rowSubject({ userId: 'usr_a', location: worldId })).toEqual({ userId: 'usr_a' });
        expect(rowSubject({ senderUserId: 'usr_b' })).toEqual({ userId: 'usr_b' });
        expect(rowSubject({ userId: '', location: `${worldId}:123~region(eu)` })).toEqual({ worldId });
        expect(rowSubject({ location: 'private' })).toBeNull();
    });
});

describe('groupRowsByDay', () => {
    const day = (rows) => groupRowsByDay(rows, (time) => time).map((group) => group.rows);

    it('starts a group at each day, whichever way the dates run', () => {
        const [a, b, c] = ['2026-03-02T10:00:00', '2026-03-02T09:00:00', '2026-03-01T23:00:00'];
        expect(day([a, b, c])).toEqual([[a, b], [c]]);
        expect(day([c, b, a])).toEqual([[c], [b, a]]);
    });

    it('has one group without a date when the dates are in no order, or missing', () => {
        const mixed = ['2026-03-02T10:00:00', '2026-03-04T09:00:00', '2026-03-01T23:00:00'];
        expect(groupRowsByDay(mixed, (time) => time)).toEqual([{ key: 'all', date: null, rows: mixed }]);
        expect(groupRowsByDay(['x'], () => null)[0].date).toBeNull();
        expect(groupRowsByDay([], () => null)).toEqual([]);
    });
});

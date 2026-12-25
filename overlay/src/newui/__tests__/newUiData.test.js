import { describe, expect, it } from 'vitest';

import { roomPart } from '../roomParts';

describe('roomPart', () => {
    const parts = (...types) =>
        types.map((type, index, all) =>
            roomPart(
                all.map((type) => ({ type })),
                index
            )
        );

    it('joins a heading and its lines of cards into one panel', () => {
        expect(parts('header', 'cards', 'cards', 'header', 'cards')).toEqual([
            'instance start',
            'instance',
            'instance end',
            'instance start',
            'instance end'
        ]);
    });

    it('gives cards under no heading a panel of their own, and a divider none', () => {
        expect(parts('header', 'cards', 'divider', 'cards', 'cards')).toEqual([
            'instance start',
            'instance end',
            undefined,
            'loose start',
            'loose end'
        ]);
    });

    it('closes the panel of a folded group', () => {
        expect(parts('group-header', 'group-header', 'cards')).toEqual(['group start end', 'group start', 'group end']);
    });

    it('survives a row that is gone', () => {
        expect(roomPart([], 0)).toBeUndefined();
    });
});

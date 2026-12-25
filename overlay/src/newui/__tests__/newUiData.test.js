import { describe, expect, it } from 'vitest';

import { groupFriendRooms } from '../friendRooms';
import { roomPart } from '../roomParts';

describe('groupFriendRooms', () => {
    const HERE = 'wrld_1:1';
    const THERE = 'wrld_2:2';
    const friend = (id, location, state = 'online') => ({ id, state, ref: { $location: { tag: location } } });
    const nowhere = { location: '', friendList: new Map() };

    it('groups by instance, fullest first, one friend alone included', () => {
        const rooms = groupFriendRooms([friend('a', HERE), friend('b', THERE), friend('c', THERE)], nowhere);
        expect(rooms.map((room) => [room.location, room.friends.length])).toEqual([
            [THERE, 2],
            [HERE, 1]
        ]);
    });

    it('puts your own instance first', () => {
        const rooms = groupFriendRooms([friend('a', THERE), friend('b', THERE), friend('c', HERE)], {
            location: HERE,
            friendList: new Map()
        });
        expect(rooms[0]).toMatchObject({ location: HERE, isHere: true });
    });

    it('leaves out private, travelling and offline friends', () => {
        const friends = [
            friend('a', 'private'),
            friend('b', 'traveling'),
            friend('c', HERE, 'offline'),
            friend('d', HERE, 'active')
        ];
        expect(groupFriendRooms(friends, nowhere)).toEqual([]);
    });

    it('places a friend with a hidden location in your instance when the game log saw them join', () => {
        const rooms = groupFriendRooms([friend('a', 'private')], {
            location: HERE,
            friendList: new Map([['a', {}]])
        });
        expect(rooms).toMatchObject([{ location: HERE, isHere: true }]);
    });
});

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

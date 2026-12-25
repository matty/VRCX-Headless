import { describe, expect, it } from 'vitest';

import { arrangeFriends, friendMatches, pickedFavoriteIds } from '../friendSections';
import { buildPresence, spanStyle } from '../presence';
import { groupFriendRooms } from '../friendRooms';
import { orderPeople } from '../orderPeople';

const at = (minute) => new Date(Date.UTC(2026, 0, 1, 20, minute)).toISOString();
const ms = (minute) => Date.parse(at(minute));
const MINUTE = 60_000;

describe('buildPresence', () => {
    const join = (minute, displayName, extra = {}) => ({
        type: 'OnPlayerJoined',
        created_at: at(minute),
        displayName,
        userId: `usr_${displayName}`,
        ...extra
    });
    const leave = (minute, displayName, extra = {}) => ({
        ...join(minute, displayName, extra),
        type: 'OnPlayerLeft'
    });
    const segment = (events, duration = 60 * MINUTE) => ({ created_at: at(0), duration, events });

    it('turns joins and leaves into spans, a return being a second one', () => {
        const { people, start, end } = buildPresence(segment([join(40, 'a'), leave(20, 'a'), join(10, 'a')]));
        expect([start, end]).toEqual([ms(0), ms(60)]);
        expect(people[0].spans).toEqual([
            { from: ms(10), to: ms(20) },
            { from: ms(40), to: ms(60) }
        ]);
        expect(people[0].total).toBe(30 * MINUTE);
    });

    it('counts someone seen only leaving as there from the start', () => {
        const { people } = buildPresence(segment([leave(15, 'a')]));
        expect(people[0].spans).toEqual([{ from: ms(0), to: ms(15) }]);
    });

    it('ignores a second leave with no join between', () => {
        const { people } = buildPresence(segment([leave(30, 'a'), leave(20, 'a'), join(10, 'a')]));
        expect(people[0].spans).toEqual([{ from: ms(10), to: ms(20) }]);
    });

    it('reads the members of a grouped burst', () => {
        const { people } = buildPresence(
            segment([{ type: 'JoinGroup', created_at: at(5), members: [join(5, 'a'), join(6, 'b')] }])
        );
        expect(people.map((person) => person.displayName)).toEqual(['a', 'b']);
    });

    it('leaves you out and puts friends first', () => {
        const { people, friendCount } = buildPresence(
            segment([join(30, 'friend', { isFriend: true }), join(10, 'stranger'), join(0, 'me')]),
            { currentUserId: 'usr_me' }
        );
        expect(people.map((person) => person.displayName)).toEqual(['friend', 'stranger']);
        expect(friendCount).toBe(1);
    });

    it('ends an unfinished session now, or at its last event', () => {
        const open = segment([join(10, 'a'), join(25, 'b')], null);
        expect(buildPresence(open, { endsAt: ms(50) }).end).toBe(ms(50));
        expect(buildPresence(open).end).toBe(ms(25));
    });

    it('survives a session with nothing in it', () => {
        const presence = buildPresence(segment([], 0));
        expect(presence.people).toEqual([]);
        expect(presence.end).toBeGreaterThan(presence.start);
    });

    it('places a span in percent', () => {
        expect(spanStyle({ from: 25, to: 75 }, { start: 0, end: 100 })).toEqual({ left: '25%', width: '50%' });
    });
});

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

describe('orderPeople', () => {
    const person = (displayName, relation, joinedAt) => ({ relation, user: { displayName, $location_at: joinedAt } });
    const people = [person('d', '', 5), person('c', 'friend', 20), person('b', 'you', 30), person('a', '', 0)];
    const names = (order) => orderPeople(people, order).map(({ user }) => user.displayName);

    it('puts you, then friends, then everyone else by time there', () => {
        expect(names('friends')).toEqual(['b', 'c', 'd', 'a']);
    });

    it('sorts by time there, with an unknown time last either way', () => {
        expect(names('longest')).toEqual(['d', 'c', 'b', 'a']);
        expect(names('newest')).toEqual(['b', 'c', 'd', 'a']);
    });

    it('does not reorder its argument', () => {
        orderPeople(people, 'newest');
        expect(people[0].user.displayName).toBe('d');
    });
});

describe('Friends Locations sections', () => {
    const nowhere = { location: '', friendList: new Map() };
    const at = (id, state, location = '') => ({
        id,
        state,
        ref: { displayName: id, location, $location: { tag: location } }
    });
    const ids = (list) => list.map((friend) => friend.id);

    it('puts each friend in one section, once, in the order given', () => {
        const room = 'wrld_1:123';
        const both = at('b', 'online', room);
        const sections = arrangeFriends(
            [
                both,
                at('p', 'online', 'private'),
                both,
                at('t', 'online', 'traveling'),
                at('a', 'active'),
                at('o', 'offline'),
                at('u')
            ],
            nowhere
        );
        expect(sections.rooms.map((entry) => ids(entry.friends))).toEqual([['b']]);
        expect(ids(sections.elsewhere)).toEqual(['p', 't']);
        expect(ids(sections.active)).toEqual(['a']);
        expect(ids(sections.offline)).toEqual(['o', 'u']);
    });

    it('keeps a friend with a hidden location in your room when your game log saw them', () => {
        const here = { location: 'wrld_1:123', friendList: new Map([['p', {}]]) };
        const sections = arrangeFriends([at('p', 'online', 'private')], here);
        expect(ids(sections.rooms[0].friends)).toEqual(['p']);
        expect(sections.elsewhere).toEqual([]);
    });

    it('takes the favourites from the picked groups, or all of them', () => {
        const all = new Set(['a', 'b', 'c']);
        const remote = { 'friend:group_0': [{ id: 'a' }] };
        const local = { Crew: ['c'] };
        expect(pickedFavoriteIds([], all, remote, local)).toBe(all);
        expect(pickedFavoriteIds(['friend:group_0', 'local:Crew', 'local:Gone'], all, remote, local)).toEqual(
            new Set(['a', 'c'])
        );
    });

    it('searches name, nickname, status and world', () => {
        const friend = { $nickName: 'Bee', ref: { displayName: 'Mika', statusDescription: 'Building' } };
        for (const needle of ['mik', 'bee', 'build', 'pug']) {
            expect(friendMatches(friend, 'The Great Pug', needle)).toBe(true);
        }
        expect(friendMatches({ name: 'Mika' }, '', 'pug')).toBe(false);
    });
});

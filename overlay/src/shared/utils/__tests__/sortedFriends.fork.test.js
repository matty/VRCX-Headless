import { describe, expect, test } from 'vitest';
import { reactive, shallowRef } from 'vue';

import { moveSortedFriend } from '../sortedFriends';

const byName = (a, b) => a.name.localeCompare(b.name);
const setup = (...names) => {
    const friends = reactive(new Map(names.map((name) => [name, { id: name, name }])));
    return { friends, list: shallowRef([...friends.values()]) };
};
const names = (list) => list.value.map((friend) => friend.name);

describe('moveSortedFriend', () => {
    test('leaves the list alone while the order holds', () => {
        const { friends, list } = setup('a', 'c', 'e');
        const before = list.value;
        friends.get('c').name = 'd';
        expect(moveSortedFriend(list, friends.get('c'), byName)).toBe(true);
        expect(list.value).toBe(before);
    });

    test.each([
        ['a', 'z', ['c', 'e', 'g', 'z']],
        ['g', 'b', ['a', 'b', 'c', 'e']],
        ['c', 'f', ['a', 'e', 'f', 'g']]
    ])('moves %s when it becomes %s', (id, name, expected) => {
        const { friends, list } = setup('a', 'c', 'e', 'g');
        friends.get(id).name = name;
        expect(moveSortedFriend(list, friends.get(id), byName)).toBe(true);
        expect(names(list)).toEqual(expected);
        expect(list.value).toContain(friends.get(id));
    });

    test('says so when the friend is not listed', () => {
        const { list } = setup('a');
        expect(moveSortedFriend(list, { id: 'b', name: 'b' }, byName)).toBe(false);
        expect(names(list)).toEqual(['a']);
    });
});

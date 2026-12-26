import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { computed, effectScope, nextTick, ref, shallowRef } from 'vue';

import { CALM_MS, calmFriendLists } from '../calmFriendLists';

let scope;
beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'], now: 1000 });
    scope = effectScope();
});
afterEach(() => {
    scope.stop();
    vi.useRealTimers();
});

const calm = (refs) => scope.run(() => calmFriendLists(refs));

describe('calmFriendLists', () => {
    test('passes the first change on at once and the following ones together', async () => {
        vi.advanceTimersByTime(CALM_MS);
        const source = shallowRef([1]);
        const { onlineFriends } = calm({ onlineFriends: source });
        expect(onlineFriends.value).toEqual([1]);

        source.value = [1, 2];
        await nextTick();
        expect(onlineFriends.value).toEqual([1, 2]);

        source.value = [1, 2, 3];
        await nextTick();
        source.value = [1, 2, 3, 4];
        await nextTick();
        expect(onlineFriends.value).toEqual([1, 2]);

        vi.advanceTimersByTime(CALM_MS);
        await nextTick();
        expect(onlineFriends.value).toEqual([1, 2, 3, 4]);
    });

    test('a list made anew with the same friends is not a change', async () => {
        vi.advanceTimersByTime(CALM_MS);
        const made = ref(0);
        const [a, b] = [{}, {}];
        const source = computed(() => (made.value, [[a, b]]));
        const { friendsInSameInstance } = calm({ friendsInSameInstance: source });
        const before = friendsInSameInstance.value;
        made.value++;
        await nextTick();
        vi.advanceTimersByTime(CALM_MS);
        await nextTick();
        expect(friendsInSameInstance.value).toBe(before);
    });

    test('hands on everything but the lists as it is', () => {
        const count = ref(1);
        expect(calm({ onlineFriendCount: count }).onlineFriendCount).toBe(count);
    });
});

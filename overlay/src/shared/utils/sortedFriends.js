/**
 * Fork-owned: keeps the friend store's sorted list in order without reading it through Vue's proxies.
 *
 * Upstream copies the list and looks the friend up in it for every update of any friend, mostly to put them back where
 * they were. Every list drawn from it (the sidebar, Friends Locations) is then filtered, sorted and measured again.
 */
import { reactive, toRaw } from 'vue';

/**
 * Puts a friend already in the list where the sort order now wants them. The list is replaced only when that is
 * somewhere else.
 *
 * @param {import('vue').ShallowRef<any[]>} sortedFriends
 * @param {any} ctx The friend
 * @param {(a: any, b: any) => number} compare
 * @returns {boolean} False when the friend is not in the list
 */
export function moveSortedFriend(sortedFriends, ctx, compare) {
    const list = sortedFriends.value;
    const target = toRaw(ctx);
    // The list holds the store's proxies, one per friend, so this compares references.
    const index = list.indexOf(reactive(ctx));
    if (index === -1) {
        return false;
    }
    const isAfterPrevious = index === 0 || compare(toRaw(list[index - 1]), target) <= 0;
    const isBeforeNext = index === list.length - 1 || compare(target, toRaw(list[index + 1])) <= 0;
    if (isAfterPrevious && isBeforeNext) {
        return true;
    }
    const next = list.slice();
    next.splice(index, 1);
    let low = 0;
    let high = next.length;
    while (low < high) {
        const mid = (low + high) >> 1;
        if (compare(toRaw(next[mid]), target) <= 0) {
            low = mid + 1;
        } else {
            high = mid;
        }
    }
    next.splice(low, 0, ctx);
    sortedFriends.value = next;
    return true;
}

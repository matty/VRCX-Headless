/**
 * Fork-owned: the friend store's lists, for a page that lays out everyone on them.
 *
 * The store makes the lists anew with every event of any friend, mostly with the same friends in the same order, and
 * such a page then groups and lays out all its rows again. Here a list that came out the same is not a change, and
 * changes that follow each other quickly (a world closing, a reconnect) arrive together. The first one is not delayed.
 */
import { effect, ref, shallowRef, watch } from 'vue';

/** The least time between two changes of one list. */
export const CALM_MS = 150;

const LISTS = new Set([
    'vipFriends',
    'onlineFriends',
    'activeFriends',
    'offlineFriends',
    'allFavoriteOnlineFriends',
    'friendsInSameInstance'
]);

/** Whether two lists hold the same friends in the same order; `friendsInSameInstance` is a list of lists. */
function isSameList(a, b) {
    return (
        a === b ||
        (Array.isArray(a) &&
            Array.isArray(b) &&
            a.length === b.length &&
            a.every((item, index) => item === b[index] || (Array.isArray(item) && isSameList(item, b[index]))))
    );
}

/**
 * One list, for one the page makes itself.
 *
 * @template T
 * @param {import('vue').Ref<T>} source
 * @returns {import('vue').ShallowRef<T>}
 */
export function calmFriendList(source) {
    const list = shallowRef(source.value);
    const due = ref(0);
    let lastRead = 0;
    let timer = null;

    const read = effect(
        () => {
            const next = source.value;
            if (!isSameList(list.value, next)) {
                list.value = next;
            }
        },
        {
            scheduler: () => {
                if (timer !== null) {
                    return;
                }
                const wait = lastRead + CALM_MS - performance.now();
                if (wait <= 0) {
                    due.value++;
                    return;
                }
                timer = setTimeout(() => {
                    timer = null;
                    due.value++;
                }, wait);
            }
        }
    );
    // Before the page renders, and once however many changes there were.
    watch(due, () => {
        lastRead = performance.now();
        read();
    });
    return list;
}

/**
 * @template {Record<string, import('vue').Ref<any>>} T
 * @param {T} refs `storeToRefs()` of the friend store
 * @returns {T} The same refs, the lists among them calmed as they are taken out
 */
export function calmFriendLists(refs) {
    return new Proxy(refs, {
        get: (target, name) => (LISTS.has(String(name)) ? calmFriendList(target[name]) : target[name])
    });
}

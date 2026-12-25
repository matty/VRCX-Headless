const RANK = { you: 0, friend: 1 };
const rankOf = (person) => RANK[person.relation] ?? 2;
const byName = (a, b) => (a.user.displayName ?? '').localeCompare(b.user.displayName ?? '');
// No known join time sorts last, whichever way the times run.
const joined = (person, unknown) => person.user.$location_at || unknown;
const byLongest = (a, b) => joined(a, Infinity) - joined(b, Infinity) || byName(a, b);

const ORDERS = {
    friends: (a, b) => rankOf(a) - rankOf(b) || byLongest(a, b),
    longest: byLongest,
    newest: (a, b) => joined(b, 0) - joined(a, 0) || byName(a, b)
};

export const PEOPLE_ORDERS = Object.keys(ORDERS);

/**
 * @template {{ relation: string; user: { displayName?: string; $location_at?: number } }} T
 * @param {T[]} people
 * @param {string} order One of {@link PEOPLE_ORDERS}
 * @returns {T[]} A new, sorted array
 */
export function orderPeople(people, order) {
    return [...people].sort(ORDERS[order] ?? ORDERS.friends);
}

import { groupFriendRooms } from './friendRooms';

/**
 * Friends Locations' sections: the instances friends are in, then everyone who is not in one you can see.
 *
 * @param {any[]} friends The friend store's entries (`{ id, state, ref }`), in the order to keep inside a section
 * @param {{ location: string; friendList: Map<string, any> }} lastLocation
 */
export function arrangeFriends(friends, lastLocation) {
    const unique = [...new Map(friends.map((friend) => [friend.id, friend])).values()];
    const rooms = groupFriendRooms(unique, lastLocation);
    const inRoom = new Set(rooms.flatMap((room) => room.friends.map((friend) => friend.id)));
    const elsewhere = [];
    const active = [];
    const offline = [];
    for (const friend of unique) {
        if (friend.state === 'online') {
            if (!inRoom.has(friend.id)) {
                elsewhere.push(friend);
            }
        } else {
            (friend.state === 'active' ? active : offline).push(friend);
        }
    }
    return { rooms, elsewhere, active, offline };
}

/**
 * The favourites the friends panel is set to show: all of them, or those in the groups picked there.
 *
 * @param {string[]} groups Picked groups; a local one is `local:<name>`
 * @param {Set<string>} allIds
 * @param {Record<string, { id: string }[]>} remoteByGroup
 * @param {Record<string, string[]>} localByGroup
 * @returns {Set<string>}
 */
export function pickedFavoriteIds(groups, allIds, remoteByGroup, localByGroup) {
    if (!groups.length) {
        return allIds;
    }
    return new Set(
        groups.flatMap((key) =>
            key.startsWith('local:')
                ? (localByGroup[key.slice('local:'.length)] ?? [])
                : (remoteByGroup[key] ?? []).map((friend) => friend.id)
        )
    );
}

/** Whether a friend's name, nickname, status or world has the text. `needle` is lower case. */
export function friendMatches(friend, worldName, needle) {
    return [friend.ref?.displayName ?? friend.name, friend.$nickName, friend.ref?.statusDescription, worldName].some(
        (text) => text?.toLowerCase().includes(needle)
    );
}

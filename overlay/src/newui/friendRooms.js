import { isRealInstance } from '../shared/utils/instance';

/**
 * The instances friends are in, for the strip above the Feed: yours first, then the fullest of friends.
 *
 * @param {Iterable<any>} friends The friend store's entries (`{ id, state, ref }`)
 * @param {{ location: string; friendList: Map<string, any> }} lastLocation Where you are, and which friends are there
 * @returns {{ location: string; friends: any[]; isHere: boolean }[]}
 */
export function groupFriendRooms(friends, lastLocation) {
    const rooms = new Map();
    for (const friend of friends) {
        if (friend.state !== 'online') {
            continue;
        }
        let location = friend.ref?.$location?.tag ?? friend.ref?.location ?? '';
        // A friend whose location VRChat hides is still known to be with you when your game log saw them join.
        if (!isRealInstance(location) && lastLocation.friendList?.has(friend.id)) {
            location = lastLocation.location;
        }
        if (!isRealInstance(location)) {
            continue;
        }
        if (!rooms.has(location)) {
            rooms.set(location, []);
        }
        rooms.get(location).push(friend);
    }
    return [...rooms]
        .map(([location, inRoom]) => ({
            location,
            friends: inRoom,
            isHere: location === lastLocation.location
        }))
        .sort((a, b) => Number(b.isHere) - Number(a.isHere) || b.friends.length - a.friends.length);
}

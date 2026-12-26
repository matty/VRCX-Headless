/**
 * Fork-owned: the state of each friend on a page of `/auth/user/friends`, which does not say it.
 *
 * Upstream worked it out again for the whole page before each friend on it, searching the account's lists of ids
 * through Vue's proxies: about a second of start-up for a few thousand friends.
 */
import { toRaw } from 'vue';

/**
 * @param {{ id: string; state?: string }[]} friends
 * @param {{ activeFriends: string[]; onlineFriends: string[] }} currentUser
 */
export function setBulkFriendStates(friends, currentUser) {
    const active = new Set(toRaw(currentUser.activeFriends));
    const online = new Set(toRaw(currentUser.onlineFriends));
    for (const friend of friends) {
        friend.state = active.has(friend.id) ? 'active' : online.has(friend.id) ? 'online' : 'offline';
    }
}

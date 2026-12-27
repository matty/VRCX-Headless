/**
 * The buttons of a profile's card: the one thing you would most likely do for this person, of those the profile's menu
 * has, and for an online friend the other way as well. The rest stay in the menu.
 */

/** Someone's request for an invite is about now, so it stops coming first after a while. */
export const ASK_MS = 3_600_000;

/**
 * What to do about an online friend: go to them, or bring them here.
 *
 * @param {{
 *     canJoin: boolean;
 *     isHere?: boolean;
 *     isInGame?: boolean;
 *     canInvite?: boolean;
 *     askedForInvite?: boolean;
 *     sent?: string[];
 * }} friend
 *   `isHere`: in your own instance; `sent`: the commands sent to them moments ago
 * @returns {{ command: string; isSent: boolean; isOff: boolean }[]} The likeliest first, then the other way, if there
 *   is one
 */
export function inviteActions(friend) {
    if (friend.isHere) {
        return [];
    }
    const action = (command, isOff = false) => ({ command, isSent: Boolean(friend.sent?.includes(command)), isOff });
    const go = action(friend.canJoin ? 'Join' : 'Request Invite');
    if (!friend.isInGame) {
        return [go];
    }
    const bring = action('Invite', !friend.canInvite);
    return friend.askedForInvite && !bring.isOff && !bring.isSent ? [bring, go] : [go, bring];
}

/**
 * @param {any[]} notifications
 * @param {number} now
 * @returns {Map<string, any>} By person, the request for an invite that you have not answered yet
 */
export function openInviteRequests(notifications, now) {
    const requests = new Map();
    for (const notification of notifications) {
        if (notification.type !== 'requestInvite' || notification.$isExpired) {
            continue;
        }
        const at = new Date(notification.created_at ?? notification.createdAt).getTime();
        const other = requests.get(notification.senderUserId);
        if (now - at < ASK_MS && !(other?.at > at)) {
            requests.set(notification.senderUserId, { id: notification.id, at });
        }
    }
    return requests;
}

/**
 * @param {{
 *     isSelf: boolean;
 *     isFriend: boolean;
 *     isBlock: boolean;
 *     incomingRequest: boolean;
 *     outgoingRequest: boolean;
 *     isOnline: boolean;
 *     canBoop: boolean;
 * }} person
 * @returns {{ command: string; label: string; quiet?: boolean } | null} `command` is what the profile's menu calls
 *   it. Null for an online friend, whose buttons are `inviteActions`
 */
export function profileAction(person) {
    if (person.isSelf) {
        return { command: 'Edit Profile', label: 'dialog.user.actions.edit_profile', quiet: true };
    }
    if (person.isFriend) {
        if (person.isOnline) {
            return null;
        }
        return person.canBoop ? { command: 'Send Boop', label: 'dialog.user.actions.send_boop', quiet: true } : null;
    }
    if (person.isBlock) {
        return null;
    }
    if (person.incomingRequest) {
        return { command: 'Accept Friend Request', label: 'dialog.user.actions.accept_friend_request' };
    }
    if (person.outgoingRequest) {
        return {
            command: 'Cancel Friend Request',
            label: 'dialog.user.actions.cancel_friend_request',
            quiet: true
        };
    }
    return { command: 'Send Friend Request', label: 'dialog.user.actions.send_friend_request' };
}

/**
 * The labelled button of a profile's card: the one thing you would most likely do for this person, of those the
 * profile's menu has. The rest stay in the menu.
 */

/**
 * @param {{
 *     isSelf: boolean;
 *     isFriend: boolean;
 *     isBlock: boolean;
 *     incomingRequest: boolean;
 *     outgoingRequest: boolean;
 *     isOnline: boolean;
 *     canJoin: boolean;
 *     canBoop: boolean;
 * }} person
 * @returns {{ command: string; label: string; quiet?: boolean } | null} `command` is what the profile's menu calls
 *   it, or `Join` for the launch dialog
 */
export function profileAction(person) {
    if (person.isSelf) {
        return { command: 'Edit Profile', label: 'dialog.user.actions.edit_profile', quiet: true };
    }
    if (person.isFriend) {
        if (person.isOnline) {
            return person.canJoin
                ? { command: 'Join', label: 'dialog.user.info.launch_invite_tooltip' }
                : { command: 'Request Invite', label: 'dialog.user.actions.request_invite' };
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

import { toast } from 'vue-sonner';

/**
 * Fork-owned: shows the message VRChat sends with a successful answer
 * (`{ success: { message } }`), unless the action already has a confirmation
 * of its own.
 *
 * `request()` shows that message for every request, and many callers then
 * show their own ("Transfer cancelled"), so one click raised two toasts. The
 * caller's is translated and says what was done, so it is the one kept.
 */

/** Closing an answered notification: it tidies up after an action whose confirmation is already on screen. */
const HIDES_NOTIFICATION = /^(auth\/user\/notifications\/[^/]+\/hide|notifications\/[^/]+)$/;

/** The toasts this module showed: a message from VRChat never hides another one. */
const fromVRChat = new Set();

/** The ids of the confirmations on screen that a caller raised itself. */
function ownConfirmations() {
    // The server's stand-in for vue-sonner keeps no toasts, and only logs.
    const shown = toast.getToasts?.() ?? [];
    return shown
        .filter(({ id, type }) => (type === 'success' || type === 'default') && !fromVRChat.has(id))
        .map(({ id }) => id);
}

/**
 * @param {string} endpoint
 * @returns {(text: string, customMsg?: string) => void} Shows the message; `customMsg`, the caller's own wording, is
 *   always shown
 */
export function successToastFor(endpoint) {
    return (text, customMsg) => {
        if (customMsg) {
            toast.success(customMsg);
            return;
        }
        // What is up when the answer arrives belongs to something else, such as a link copied while it was awaited.
        const before = new Set(HIDES_NOTIFICATION.test(endpoint) ? [] : ownConfirmations());
        // The caller's own `.then` runs after this, in the same turn.
        setTimeout(() => {
            if (!ownConfirmations().some((id) => !before.has(id))) {
                fromVRChat.add(toast.success(text));
            }
        }, 0);
    };
}

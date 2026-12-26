import { toast } from 'vue-sonner';

/**
 * Fork-owned: shows why a request failed, once.
 *
 * `$throw` shows every failed request at the bottom left, and many callers
 * catch the error and show their own message ("Failed to get group bans") at
 * the top, so one failure raised two toasts. The caller's says what failed,
 * so it is the one kept, with the reason under it.
 */

/**
 * @typedef {object} RequestError What `$throw` leaves on its error as `toast`
 * @property {string} reason The status, VRChat's message and the endpoint
 * @property {string | number} [id] Its toast, once shown
 * @property {boolean} settled Whether the reason has been shown, or given up to the caller
 */

/** The toasts on screen that already say why a request failed: each speaks for one failure. */
const explained = new Set();

/** The error toasts on screen that say nothing about a request yet, oldest first. Forgets the ones that have gone. */
function unexplained() {
    const onScreen = toast.getToasts();
    const ids = new Set(onScreen.map(({ id }) => id));
    for (const id of explained) {
        if (!ids.has(id)) {
            explained.delete(id);
        }
    }
    return onScreen.filter(({ id, type }) => type === 'error' && !explained.has(id));
}

/**
 * Puts the reason under the caller's message, which keeps its other options.
 *
 * @param {any} own
 * @param {string} reason
 */
function explain(own, reason) {
    explained.add(own.id);
    let title = own.title;
    const at = typeof title === 'string' ? title.indexOf(reason) : -1;
    if (at === 0) {
        return;
    }
    if (at > 0) {
        // "Failed to ban group member: Error: <reason>": the reason moves to its own lines.
        title = title.slice(0, at).replace(/:\s*(Error:\s*)?$/, '');
    }
    const description = own.description ? `${own.description}\n${reason}` : reason;
    toast.error(title, { ...own, description });
}

/**
 * Shows a failed request, unless its caller shows an error of its own as soon as it has the failure.
 *
 * @param {string} title
 * @param {{ description: string; position?: any; id?: string }} options
 * @returns {RequestError}
 */
export function showRequestError(title, options) {
    /** @type {RequestError} */
    const shown = { reason: [title, options.description].filter(Boolean).join('\n'), settled: false };
    const show = () => {
        shown.settled = true;
        shown.id = toast.error(title, options);
        explained.add(shown.id);
    };
    if (!toast.getToasts) {
        // The server's stand-in for vue-sonner keeps no toasts, and only logs.
        show();
        return shown;
    }
    const before = new Set(toast.getToasts().map(({ id }) => id));
    // The caller's own `catch` runs before this, in the same turn.
    setTimeout(() => {
        if (shown.settled) {
            return;
        }
        const own = unexplained().find(({ id }) => !before.has(id));
        if (own) {
            shown.settled = true;
            explain(own, shown.reason);
        } else {
            show();
        }
    }, 0);
    return shown;
}

/**
 * For a caller that shows its message only after more work, such as signing out: takes down the request's own toast
 * and hands over the reason.
 *
 * @param {any} err
 * @returns {{ description?: string }} Options for the caller's toast; empty when the reason is already under another
 *   one
 */
export function takeRequestError(err) {
    /** @type {RequestError | undefined} */
    const shown = err?.toast;
    if (!shown || (shown.settled && shown.id === undefined)) {
        return {};
    }
    shown.settled = true;
    if (shown.id !== undefined) {
        toast.dismiss(shown.id);
        shown.id = undefined;
    }
    return { description: shown.reason };
}

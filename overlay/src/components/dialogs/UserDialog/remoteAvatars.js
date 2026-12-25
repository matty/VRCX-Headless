/**
 * What the external avatar database last returned for each user, for the
 * profile's Avatars tab. The app skips the lookup when the same user's
 * Avatars tab is opened again, also after the dialog was closed and its
 * components unmounted, so the results are kept outside them.
 */

/** Users remembered; the one looked up longest ago is dropped first. */
const MAX_USERS = 20;

/** @type {Map<string, object[]>} */
const remoteByUser = new Map();

/**
 * @param {string} userId
 * @returns {object[]}
 */
export function remoteAvatarsOf(userId) {
    return remoteByUser.get(userId) ?? [];
}

/**
 * Every avatar by this user the lookup returned, those already listed included. An empty answer, which is also what
 * a failed lookup gives, keeps the earlier one.
 *
 * @param {string} userId
 * @param {object[]} avatars
 */
export function rememberRemoteAvatars(userId, avatars) {
    if (avatars.length === 0) {
        return;
    }
    remoteByUser.delete(userId);
    remoteByUser.set(userId, avatars);
    if (remoteByUser.size > MAX_USERS) {
        remoteByUser.delete(remoteByUser.keys().next().value);
    }
}

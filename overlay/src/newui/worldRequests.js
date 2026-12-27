/** How long a world is left alone once asked for: a deleted one would otherwise be asked for at every scroll. */
export const RETRY_DELAY_MS = 60_000;

/** When each world may be asked for again. */
const askAgainAt = new Map();

/**
 * @param {string} worldId
 * @returns {boolean} Whether the caller should ask for this world: nobody has, or the last answer was a while ago
 */
export function claimWorld(worldId) {
    if (Date.now() < (askAgainAt.get(worldId) ?? 0)) {
        return false;
    }
    askAgainAt.set(worldId, Infinity);
    return true;
}

/**
 * After an answer the world may be asked for again at once: its cache is emptied at a sign-out and by hand.
 *
 * @param {string} worldId A world whose request has ended
 * @param {boolean} answered Whether VRChat gave the world
 */
export function releaseWorld(worldId, answered) {
    if (answered) {
        askAgainAt.delete(worldId);
    } else {
        askAgainAt.set(worldId, Date.now() + RETRY_DELAY_MS);
    }
}

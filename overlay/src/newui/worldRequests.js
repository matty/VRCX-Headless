/** How long a world whose request failed is left alone: a deleted one would otherwise be asked for at every scroll. */
export const RETRY_DELAY_MS = 60_000;

/** When each world may be asked for again. */
const askAgainAt = new Map();

/**
 * @param {string} worldId
 * @returns {boolean} Whether the caller should ask for this world: nobody has, or it failed a while ago
 */
export function claimWorld(worldId) {
    if (Date.now() < (askAgainAt.get(worldId) ?? 0)) {
        return false;
    }
    askAgainAt.set(worldId, Infinity);
    return true;
}

/** @param {string} worldId A world whose request failed */
export function releaseWorld(worldId) {
    askAgainAt.set(worldId, Date.now() + RETRY_DELAY_MS);
}

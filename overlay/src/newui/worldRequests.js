const asked = new Set();

/**
 * @param {string} worldId
 * @returns {boolean} Whether the caller is the first to ask for this world since the app started
 */
export function claimWorld(worldId) {
    if (asked.has(worldId)) {
        return false;
    }
    asked.add(worldId);
    return true;
}

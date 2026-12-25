/** Fork (VRCX-Headless): the status bar's server update notice. */

/**
 * A server version and the one it could be updated to, as they are shown:
 * `25.0` and `26.0` on the same VRCX version, else in full.
 *
 * @param {string} from E.g. `20261114.25.0`
 * @param {string} to E.g. `20261114.26.0`
 * @returns {{ from: string; to: string }}
 */
export function shortServerVersions(from, to) {
    const [base, ...fork] = from.split('.');
    const [newBase, ...newFork] = to.split('.');
    return base === newBase ? { from: fork.join('.'), to: newFork.join('.') } : { from, to };
}

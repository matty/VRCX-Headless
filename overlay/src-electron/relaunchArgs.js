/**
 * Fork-only. The arguments the app comes back with after an update: the ones
 * it was started with (`--x11`, `--startup`, `--no-desktop`, ...), plus the
 * ones a relaunch adds. `tryRelaunchWithArgs()` (main.js) adds the first two
 * of those itself when they are missing, by starting the app a second time.
 *
 * Kept free of Electron imports so it can be unit-tested.
 */
const ADDED = ['--appimage-extract-and-run', '--ozone-platform-hint=auto', '--post-update'];

/**
 * @param {string[]} args What the app was started with
 * @returns {string[]}
 */
function relaunchArgsAfterUpdate(args) {
    const [extract, ozone, postUpdate] = ADDED;
    return [
        extract,
        ...(args.includes('--x11') ? [] : [ozone]),
        ...args.filter((arg) => !ADDED.includes(arg)),
        postUpdate
    ];
}

module.exports = { relaunchArgsAfterUpdate };

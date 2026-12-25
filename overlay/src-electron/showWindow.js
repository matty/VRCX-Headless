/**
 * Fork-only. Starting VRCX while it is already running brings its window back,
 * also from the tray and from a minimised state.
 *
 * Kept free of Electron imports so it can be unit-tested.
 */

/**
 * @param {Electron.BrowserWindow | undefined} win Undefined until the app has opened its window
 * @param {string[]} [commandLine] The second launch's. One made at system or SteamVR start (`--startup`) is nobody
 *   asking for the window.
 */
function showWindow(win, commandLine = []) {
    if (!win || win.isDestroyed() || commandLine.includes('--startup')) {
        return;
    }
    if (win.isMinimized()) {
        win.restore();
    }
    win.show();
    win.focus();
}

module.exports = { showWindow };

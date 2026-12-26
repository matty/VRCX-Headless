/**
 * Fork-only. How far the move of the database between this computer and a
 * server has come, in either direction (`headlessTransfer.js`,
 * `returnToLocal.js`). It lives in the main process because the page that
 * started the move is replaced by `client-desktop/transfer.html`, which reads
 * it from here.
 */
const { ipcMain } = require('electron');

/**
 * @typedef {{
 *     direction: 'to-server' | 'to-local';
 *     phase: 'idle' | 'snapshot' | 'upload' | 'download' | 'checking' | 'waiting' | 'error';
 *     sent: number;
 *     total: number;
 *     error: string | null;
 * }} TransferState
 */

/** @type {TransferState} */
let state = { direction: 'to-server', phase: 'idle', sent: 0, total: 0, error: null };

/** @type {() => any} */
let getMainWindow = () => null;

/** @param {Partial<TransferState>} patch */
function setState(patch) {
    state = { ...state, ...patch };
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
        win.webContents.send('vrcx-transfer-progress', state);
    }
}

/**
 * Starts over without telling the window, which is about to be replaced or
 * has nothing to show.
 *
 * @param {TransferState['direction']} direction
 * @param {TransferState['phase']} phase
 */
function reset(direction, phase) {
    state = { direction, phase, sent: 0, total: 0, error: null };
}

const getState = () => state;

/** @returns {boolean} Whether a move is under way */
const isRunning = () => !['idle', 'error'].includes(state.phase);

/** @param {() => any} mainWindow */
function install(mainWindow) {
    getMainWindow = mainWindow;
    ipcMain.handle('vrcx-transfer-state', getState);
}

module.exports = { install, setState, reset, getState, isRunning };

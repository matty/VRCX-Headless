/**
 * Which way this desktop install runs (main process). Opt-in headless mode
 * keeps upstream's desktop app as the default:
 *
 * - `local`: VRCX.sqlite3 and the VRChat session live on this machine, in the .NET `SQLite`/`WebApi` upstream's `main.js`
 *   initialises. No server.
 * - `headless`: a headless server owns both and this client relays to it (`serverConnection.js`).
 *
 * The mode is `VRCX_DesktopMode` in VRCX.json. An install without the key keeps
 * what it was: headless if it has a server on record, otherwise local. A new
 * install, with no database either, is asked first (`firstRun.js`). The
 * renderer gets it as `--vrcx-mode=` (see `rendererArguments`) and cannot
 * change it; changing it relaunches the app. `headlessTransfer.js` moves an
 * install to headless mode, `returnToLocal.js` back.
 */
const {
    applyIncoming,
    describeLocalDatabase,
    discardIncoming,
    hasIncoming,
    localDatabasePath
} = require('./localDatabase');

const { FRAME_STORAGE_KEY } = require('./windowFrame');

const MODE_KEY = 'VRCX_DesktopMode';

/** Whether this start is a new install's first: nothing is stored yet that says which way it runs. */
let firstRun = false;

const isFirstRun = () => firstRun;

/** @typedef {'local' | 'headless'} DesktopMode */

/**
 * @param {{ Get(key: string): string }} storage VRCXStorage
 * @returns {DesktopMode}
 */
function getDesktopMode(storage) {
    const stored = storage.Get(MODE_KEY);
    if (stored === 'local' || stored === 'headless') {
        return stored;
    }
    if (storage.Get('VRCX_ServerUrl')) {
        return 'headless';
    }
    try {
        const servers = JSON.parse(storage.Get('VRCX_Servers') || '[]');
        if (Array.isArray(servers) && servers.length > 0) {
            return 'headless';
        }
    } catch {
        // A corrupt list is no server on record.
    }
    // Not chosen yet: with no server to connect to, headless mode shows the screen that asks.
    return firstRun ? 'headless' : 'local';
}

/**
 * @param {{ Set(key: string, value: string): void; Save(): void }} storage VRCXStorage
 * @param {DesktopMode} mode
 */
function setDesktopMode(storage, mode) {
    storage.Set(MODE_KEY, mode);
    storage.Save();
}

/** @type {string | null} */
let returnFailure = null;

/**
 * Why the server's copy could not be put in place at this start, once.
 *
 * @returns {string | null}
 */
function takeReturnFailure() {
    const failure = returnFailure;
    returnFailure = null;
    return failure;
}

/**
 * The end of a return from headless mode with the server's data
 * (`returnToLocal.js`): its copy takes the database's place, if one waits.
 * When it cannot, the install goes back to headless mode, so the app never
 * opens on data the user did not choose.
 *
 * @param {{ Get(key: string): string; Set(key: string, value: string): void; Save(): void }} storage VRCXStorage
 * @param {string} vrcxPath VRCX's data folder
 * @returns {boolean} Whether the local database may be opened
 */
function finishReturnToLocal(storage, vrcxPath) {
    const file = localDatabasePath(storage, vrcxPath);
    if (!hasIncoming(file)) {
        return true;
    }
    // `main.js` has taken the lock before this (singleInstance.js). Asking twice is harmless.
    if (!require('electron').app.requestSingleInstanceLock()) {
        return false;
    }
    try {
        const { backup } = applyIncoming(file);
        console.log("The server's data is now this computer's database.", backup ? `The old one: ${backup}` : '');
        return true;
    } catch (err) {
        console.error("Could not put the server's data in place:", err);
        returnFailure = err instanceof Error ? err.message : String(err);
        setDesktopMode(storage, 'headless');
        try {
            discardIncoming(file);
        } catch (discardErr) {
            // The next start tries again.
            console.error('Could not remove the unused copy:', discardErr);
        }
        return false;
    }
}

/**
 * Upstream's own startup, in local mode: open the database and the VRChat
 * session. The fork's `main.js` hook calls this where upstream called the two
 * `Init()`s.
 *
 * @param {{ getDotNetObject(name: string): { Init(): void } }} interopApi
 * @param {{ Get(key: string): string; Set(key: string, value: string): void; Save(): void }} storage
 * @param {string} vrcxPath VRCX's data folder
 */
function initLocalNative(interopApi, storage, vrcxPath) {
    firstRun = false;
    firstRun =
        !storage.Get(MODE_KEY) &&
        getDesktopMode(storage) === 'local' &&
        !describeLocalDatabase(localDatabasePath(storage, vrcxPath)).exists;
    if (firstRun && !storage.Get(FRAME_STORAGE_KEY)) {
        // New installs start with the New UI, and a window's frame is fixed when it is created.
        storage.Set(FRAME_STORAGE_KEY, 'true');
    }
    if (getDesktopMode(storage) !== 'local' || !finishReturnToLocal(storage, vrcxPath)) {
        return;
    }
    interopApi.getDotNetObject('SQLite').Init();
    interopApi.getDotNetObject('WebApi').Init();
    moveSqliteOffMainThread(interopApi);
}

/** How long quitting waits for writes; `forceExitFallback.js` ends a process still running after 3 s. */
const DRAIN_TIMEOUT_MS = 2000;

/**
 * From here on, calls to `SQLite` go to `Dotnet/SQLiteWorker.cs`, which runs
 * them on a thread of its own: a slow query run on the main process's thread
 * froze every window until it was done. Writes still queued when the app
 * quits are finished first.
 *
 * @param {{ createdObjects: Record<string, any>; getDotNetObject(name: string): any }} interopApi
 */
function moveSqliteOffMainThread(interopApi) {
    const worker = interopApi.getDotNetObject('SQLiteWorker');
    interopApi.createdObjects.SQLite = worker;
    // `app.exit()`, how main.js quits, skips `before-quit` and `will-quit`.
    process.once('exit', () => worker.Drain(DRAIN_TIMEOUT_MS));
}

/**
 * What `createWindow` waits for before loading the app: nothing in local mode,
 * the default server's session in headless mode.
 *
 * @param {{ connectDefaultServer(): Promise<boolean> }} serverConnection
 * @param {{ Get(key: string): string }} storage
 * @returns {Promise<boolean>}
 */
function connectForMode(serverConnection, storage) {
    if (getDesktopMode(storage) === 'local') {
        return Promise.resolve(true);
    }
    return serverConnection.connectDefaultServer();
}

/**
 * `webPreferences.additionalArguments`, read by the preload.
 *
 * @param {{ Get(key: string): string }} storage
 * @returns {string[]}
 */
function rendererArguments(storage) {
    return [`--vrcx-mode=${getDesktopMode(storage)}`];
}

module.exports = {
    MODE_KEY,
    getDesktopMode,
    isFirstRun,
    setDesktopMode,
    initLocalNative,
    takeReturnFailure,
    connectForMode,
    rendererArguments
};

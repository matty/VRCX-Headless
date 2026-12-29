'use strict';
/**
 * The first start of a desktop install (main process): before anything is stored, the connection screen
 * (`client-desktop/setup.js`) asks whether VRCX runs on this computer or on a server, and offers a server that
 * already runs here.
 *
 * Until the person has chosen, `desktopMode.js` treats the install as headless without a server: that is what shows
 * the screen, and what keeps .NET from creating an empty database.
 */
const { ipcMain } = require('electron');

const { getDesktopMode, isFirstRun, setDesktopMode } = require('./desktopMode');

const DEFAULT_SERVER = 'http://127.0.0.1:9000';
/** The screen waits for the answer, so that its buttons do not change under the pointer. */
const PROBE_TIMEOUT_MS = 800;

/**
 * Whether a VRCX server answers at `url`. `/api/oidc/config` needs no session and is answered at once, where
 * `/api/update-info` may wait for GitHub.
 *
 * @param {string} url
 * @returns {Promise<boolean>}
 */
async function isServer(url) {
    try {
        const response = await fetch(`${url}/api/oidc/config`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
        const body = response.ok ? await response.json() : null;
        return body?.ok === true && typeof body.totp === 'boolean';
    } catch {
        return false;
    }
}

/**
 * A server on this computer: the one our installer put here, else one at the default port (Docker, or by hand).
 *
 * @param {string | null} installed The address the installer left
 * @returns {Promise<string | null>}
 */
async function findServer(installed) {
    const urls = [...new Set([installed?.replace(/\/+$/, ''), DEFAULT_SERVER].filter(Boolean))];
    const answers = await Promise.all(urls.map(isServer));
    return urls.find((_url, index) => answers[index]) ?? null;
}

/**
 * @param {any} host As `headlessTransfer.js`'s
 * @param {() => string | null} installedUrl `localServer.js`'s
 */
function install(host, installedUrl) {
    ipcMain.handle('vrcx-first-run', async () => ({
        firstRun: isFirstRun(),
        serverUrl: await findServer(installedUrl())
    }));

    // From the VRChat sign-in in local mode, for someone who wanted a server after all. The database stays.
    ipcMain.handle('vrcx-choose-server', () => {
        const storage = host.getVRCXStorage();
        if (getDesktopMode(storage) === 'local') {
            setDesktopMode(storage, 'headless');
            host.restartApp();
        }
    });
}

module.exports = { findServer, install };

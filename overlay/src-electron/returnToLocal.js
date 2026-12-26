/**
 * Main-process half of the switch back from headless mode to local mode (the
 * "Go back to local mode" dialog of `ReturnToLocalMode.vue`, in Settings > Advanced, and a link on
 * the connection screen for a server that is gone):
 *
 * - `vrcx-return-with-server-data`: the server's data comes along. Its `GET /api/export` (`server/src/db/export.ts`) is
 *   downloaded beside this computer's database, checked, and put in its place at the next start (`localDatabase.js`).
 *   The copy has no VRChat login in it, so the user signs in again.
 * - `vrcx-return-keep-local`: just the mode changes; whatever database is here is opened again.
 *
 * Neither changes anything on the server, and the saved servers and their
 * sessions stay, for another move there.
 *
 * As for the other direction (`headlessTransfer.js`), the window shows
 * `client-desktop/transfer.html` while the data is on its way, so nothing is
 * changed on the server that the copy would miss.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');

const { app, dialog, ipcMain } = require('electron');

const { getDesktopMode, setDesktopMode, takeReturnFailure } = require('./desktopMode');
const {
    describeLocalDatabase,
    discardIncoming,
    localDatabasePath,
    partialPath,
    stageIncoming
} = require('./localDatabase');
const progress = require('./transferProgress');

/** The server says something at least every ten seconds while it prepares the copy. */
const SILENCE_MS = 90_000;
/** Longer than any line the server sends before the data. */
const MAX_LINE = 64 * 1024;
const PROGRESS_INTERVAL_MS = 250;

/** @type {any} */
let host;
/** @type {any} */
let serverConnection;
/** @type {AbortController | null} */
let running = null;

const databasePath = () => localDatabasePath(host.getVRCXStorage(), host.vrcxPath);

/**
 * @param {{ url: string; token: string }} login
 * @param {AbortSignal} signal
 * @returns {Promise<http.IncomingMessage>}
 */
function requestExport(login, signal) {
    return new Promise((resolve, reject) => {
        const target = new URL(`${login.url}/api/export`);
        const transport = target.protocol === 'https:' ? https : http;
        const request = transport.request(target, { headers: { Authorization: `Bearer ${login.token}` }, signal });
        request.setTimeout(SILENCE_MS, () => request.destroy(new Error('The server stopped answering.')));
        request.on('error', reject);
        request.on('response', resolve);
        request.end();
    });
}

/**
 * Why the server turned the request down, for the user.
 *
 * @param {http.IncomingMessage} response
 * @returns {Promise<string>}
 */
async function refusalReason(response) {
    if (response.statusCode === 404) {
        response.resume();
        return 'This server is too old to hand its data over. Update the server, then try again.';
    }
    if (response.statusCode === 401) {
        response.resume();
        return "The server no longer accepts this app's sign-in. Sign in to it again, then try again.";
    }
    let text = '';
    for await (const chunk of response) {
        text += chunk;
        if (text.length > MAX_LINE) {
            break;
        }
    }
    const fallback = `The server answered ${response.statusCode}.`;
    try {
        return JSON.parse(text).error ?? fallback;
    } catch {
        return fallback; // a proxy's own error page
    }
}

/**
 * @param {string} folder
 * @param {number} size
 */
function assertFreeSpace(folder, size) {
    const { bavail, bsize } = fs.statfsSync(folder);
    if (bavail * bsize < size) {
        throw new Error("There is not enough free disk space on this computer for the server's data.");
    }
}

/**
 * Reads the server's answer (its shape is described in
 * `server/src/http/export-route.ts`) into `file`.
 *
 * @param {http.IncomingMessage} response
 * @param {string} file
 */
async function receive(response, file) {
    /** @type {{ size: number; sha256: string } | null} */
    let expected = null;
    let line = Buffer.alloc(0);
    let received = 0;
    let reported = 0;
    const hash = crypto.createHash('sha256');
    // Everything the server knows about the account is in it: for this user only.
    const out = await fs.promises.open(file, 'w', 0o600);
    try {
        for await (let chunk of response) {
            while (!expected && chunk.length > 0) {
                const end = chunk.indexOf(0x0a);
                line = Buffer.concat([line, end === -1 ? chunk : chunk.subarray(0, end)]);
                chunk = end === -1 ? Buffer.alloc(0) : chunk.subarray(end + 1);
                if (line.length > MAX_LINE) {
                    throw new Error('The server sent an answer this app does not understand.');
                }
                if (end !== -1) {
                    expected = readLine(line.toString('utf8'));
                    line = Buffer.alloc(0);
                    if (expected) {
                        assertFreeSpace(path.dirname(file), expected.size);
                        progress.setState({ phase: 'download', total: expected.size });
                    }
                }
            }
            if (!expected || chunk.length === 0) {
                continue;
            }
            received += chunk.length;
            // Before it is written: a server that sends more than it announced could fill the disk.
            if (received > expected.size) {
                throw new Error('The server sent more data than it announced.');
            }
            hash.update(chunk);
            await out.writeFile(chunk);
            if (Date.now() - reported > PROGRESS_INTERVAL_MS) {
                reported = Date.now();
                progress.setState({ sent: received });
            }
        }
    } finally {
        await out.close();
    }
    if (!expected || received !== expected.size || hash.digest('hex') !== expected.sha256) {
        throw new Error('The copy did not arrive complete. Try again.');
    }
}

/**
 * @param {string} text One line of the server's answer
 * @returns {{ size: number; sha256: string } | null} What follows it, or null while the copy is still being made
 */
function readLine(text) {
    let message;
    try {
        message = JSON.parse(text);
    } catch {
        message = null;
    }
    if (message?.status === 'preparing') {
        return null;
    }
    if (message?.status === 'error') {
        throw new Error(message.error);
    }
    const { status, size, sha256 } = message ?? {};
    if (status !== 'ready' || !Number.isSafeInteger(size) || size <= 0 || typeof sha256 !== 'string') {
        throw new Error('The server sent an answer this app does not understand.');
    }
    return message;
}

/** @param {any} err */
function describeError(err) {
    if (err?.code === 'ENOSPC') {
        return "There is not enough free disk space on this computer for the server's data.";
    }
    // An error over several addresses (IPv4 and IPv6) has a code and an empty message.
    return err?.message || err?.code || String(err);
}

/**
 * @param {{ url: string; token: string }} login
 */
async function bringServerData(login) {
    const controller = new AbortController();
    running = controller;
    const { signal } = controller;
    const file = databasePath();
    try {
        discardIncoming(file);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const response = await requestExport(login, signal);
        if (response.statusCode !== 200) {
            throw new Error(await refusalReason(response));
        }
        await receive(response, partialPath(file));
        signal.throwIfAborted();
        progress.setState({ phase: 'checking' });
        // The check holds this process: let the window hear of it first.
        await new Promise((resolve) => setTimeout(resolve, 50));
        signal.throwIfAborted();
        stageIncoming(file);
        // The next start, now in local mode, puts it in place before anything opens the database.
        setDesktopMode(host.getVRCXStorage(), 'local');
        progress.setState({ phase: 'waiting' });
        host.restartApp();
    } catch (err) {
        discardIncoming(file);
        // Cancelled: the app is on its way back already.
        if (!signal.aborted) {
            progress.setState({ phase: 'error', error: describeError(err) });
        }
    } finally {
        running = null;
    }
}

/** @returns {{ ok: false; error: string } | null} */
function refusal() {
    if (getDesktopMode(host.getVRCXStorage()) === 'local') {
        return { ok: false, error: 'Already in local mode.' };
    }
    return running ? { ok: false, error: 'The data is already on its way.' } : null;
}

/**
 * @param {any} hostDeps As for `headlessTransfer.js`
 * @param {any} connection The object `serverConnection.install()` returned
 */
function install(hostDeps, connection) {
    host = hostDeps;
    serverConnection = connection;

    app.whenReady().then(async () => {
        if (!app.hasSingleInstanceLock()) {
            return;
        }
        const failure = takeReturnFailure();
        if (getDesktopMode(host.getVRCXStorage()) === 'headless') {
            // From a download that was cut off with the app.
            discardIncoming(databasePath());
        }
        if (failure) {
            await dialog.showMessageBox({
                type: 'warning',
                title: 'VRCX',
                message: 'VRCX could not go back to local mode',
                detail: `${failure}\n\nThe database on this computer was not changed, and VRCX is still connected to your server.`
            });
        }
    });

    ipcMain.handle('vrcx-return-info', () => describeLocalDatabase(databasePath()));

    ipcMain.handle('vrcx-return-with-server-data', () => {
        const refused = refusal();
        if (refused) {
            return refused;
        }
        const url = serverConnection.getServerUrl();
        const token = serverConnection.getServerToken();
        if (!url || !token) {
            return { ok: false, error: 'Not signed in to a server.' };
        }
        progress.reset('to-local', 'snapshot');
        host.getMainWindow().loadFile(path.join(host.rootDir, 'client-desktop/transfer.html'));
        // Not awaited: the page that asked is replaced; transfer.html follows the progress.
        void bringServerData({ url, token });
        return { ok: true };
    });

    ipcMain.handle('vrcx-return-keep-local', () => {
        const refused = refusal();
        if (refused) {
            return refused;
        }
        discardIncoming(databasePath());
        setDesktopMode(host.getVRCXStorage(), 'local');
        host.restartApp();
        return { ok: true };
    });

    // From transfer.html, while the data is on its way.
    ipcMain.handle('vrcx-return-cancel', () => {
        if (!running) {
            return;
        }
        running.abort(new Error('Cancelled.'));
        progress.reset('to-local', 'idle');
        host.loadRealApp();
    });
}

module.exports = { install };

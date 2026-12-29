'use strict';
/**
 * "Run a server on this computer" (main process): installs a headless server on this machine and moves the local
 * database to it, so the server records while the app is closed.
 *
 * The app never runs a server itself. It downloads the release's own installer, the one people use by hand on another
 * machine (`packaging/server/`), and runs it silently: a Windows service, or a systemd service of this user on Linux.
 * From then on it is a server like any other, and stays when the app closes, updates or is removed.
 *
 * The page is `client-desktop/local-server.html`. It replaces the app's window, as the move that ends it does.
 */
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const { app, ipcMain } = require('electron');

const { UPDATE_REPO } = require('./localUpdateSource');

/** Who may connect to the new server: this computer only, or other devices too. */
/** @typedef {'local' | 'network'} Access */

const DEFAULT_PORT = 9000;
/** How many ports after the default are tried when another program has it. */
const PORT_TRIES = 20;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
/** Longer than the installers wait for the server themselves. */
const INSTALL_TIMEOUT_MS = 30 * 60_000;

/** @type {any} */
let host;
/** @type {any} */
let serverConnection;
/** @type {any} */
let move;
/** The installed server's address, once it runs. */
let serverUrl = '';
let installing = false;

/**
 * The installer among a release's assets.
 *
 * @param {string} platform Process.platform
 * @param {string} arch Process.arch
 * @param {string} version
 * @returns {string | null} Null where there is none
 */
function installerName(platform, arch, version) {
    if (arch !== 'x64' && arch !== 'arm64') {
        return null;
    }
    if (platform === 'win32') {
        return `VRCX-Headless-Server-Setup_${version}_${arch}.exe`;
    }
    return platform === 'linux' ? 'install-server.sh' : null;
}

/** Where the installers leave the server's address (`install-server.sh`, `wait-for-server.mjs`). */
function urlFile() {
    return process.platform === 'win32'
        ? path.join(process.env.ProgramW6432 || process.env.ProgramFiles || '', 'VRCX-Headless-Server', 'url')
        : path.join(os.homedir(), '.local/share/vrcx-headless-server/program/url');
}

/** @returns {string | null} The address of a server installed here before, or null */
function installedUrl() {
    try {
        return fs.readFileSync(urlFile(), 'utf8').trim() || null;
    } catch {
        return null;
    }
}

/**
 * @param {number} port
 * @returns {Promise<boolean>}
 */
function isPortFree(port) {
    return new Promise((resolve) => {
        const probe = net.createServer();
        probe.once('error', () => resolve(false));
        probe.listen(port, '0.0.0.0', () => probe.close(() => resolve(true)));
    });
}

async function findPort() {
    for (let port = DEFAULT_PORT; port < DEFAULT_PORT + PORT_TRIES; port++) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- the first free one, in order
        if (await isPortFree(port)) {
            return port;
        }
    }
    throw new Error(`Ports ${DEFAULT_PORT} to ${DEFAULT_PORT + PORT_TRIES - 1} are all in use.`);
}

/**
 * Downloads this version's installer, so that the server fits the app, and checks it.
 *
 * @param {string} directory
 * @returns {Promise<string>} Its path
 */
async function downloadInstaller(directory) {
    const version = app.getVersion();
    const name = installerName(process.platform, process.arch, version);
    if (!name) {
        throw new Error('There is no server for this kind of computer.');
    }
    const headers = { 'User-Agent': 'vrcx-headless-desktop' };
    const release = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/tags/v${version}`, {
        headers: { ...headers, Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(30_000)
    });
    if (!release.ok) {
        throw new Error(`Could not find the server for version ${version} (GitHub answered ${release.status}).`);
    }
    const asset = (await release.json()).assets?.find((candidate) => candidate.name === name);
    const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(asset?.digest ?? '')?.[1].toLowerCase();
    if (!sha256) {
        throw new Error(`Release ${version} has no server installer for this computer.`);
    }
    const download = await fetch(asset.browser_download_url, {
        headers,
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
    });
    if (!download.ok) {
        throw new Error(`The download failed (GitHub answered ${download.status}).`);
    }
    const bytes = Buffer.from(await download.arrayBuffer());
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== sha256) {
        throw new Error('The download is damaged. Try again.');
    }
    const file = path.join(directory, name);
    fs.writeFileSync(file, bytes, { mode: 0o700 });
    return file;
}

/**
 * This process's environment without what is meant for the app alone: an AppImage points the libraries and programs
 * it starts at its own.
 *
 * @returns {NodeJS.ProcessEnv}
 */
function installerEnvironment() {
    const env = { ...process.env };
    for (const name of ['LD_LIBRARY_PATH', 'LD_PRELOAD', 'NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE', 'DOTNET_ROOT']) {
        delete env[name];
    }
    const mount = env.APPDIR;
    if (mount) {
        env.PATH = (env.PATH ?? '')
            .split(path.delimiter)
            .filter((entry) => !entry.startsWith(mount))
            .join(path.delimiter);
    }
    return env;
}

/**
 * The program that runs `installer`, and its arguments.
 *
 * @param {string} platform
 * @param {string} installer
 * @param {{ access: Access; port: number | null; version: string }} options `port` is null to keep a server's own
 * @returns {{ file: string; args: string[]; env: Record<string, string> }}
 */
function installerCommand(platform, installer, { access, port, version }) {
    if (platform === 'win32') {
        const args = ['/S', access === 'network' ? '/NETWORK' : '/LOCAL', ...(port ? [`/PORT=${port}`] : [])];
        // Only a program started with the "RunAs" verb gets Windows' permission prompt.
        const script =
            "$ErrorActionPreference = 'Stop'; " +
            "$p = Start-Process -FilePath $env:VRCX_INSTALLER -ArgumentList ($env:VRCX_INSTALLER_ARGS -split ' ') " +
            '-Verb RunAs -PassThru; $null = $p.Handle; $p.WaitForExit(); exit $p.ExitCode';
        return {
            file: 'powershell.exe',
            args: ['-NoProfile', '-NonInteractive', '-Command', script],
            env: { VRCX_INSTALLER: installer, VRCX_INSTALLER_ARGS: args.join(' ') }
        };
    }
    return {
        file: 'bash',
        args: [
            installer,
            '--user',
            '--yes',
            `--${access}`,
            `--version=${version}`,
            ...(port ? [`--port=${port}`] : [])
        ],
        env: {}
    };
}

/**
 * @param {string} installer
 * @param {{ access: Access; port: number | null; version: string }} options
 * @returns {Promise<void>}
 */
function runInstaller(installer, options) {
    const { file, args, env } = installerCommand(process.platform, installer, options);
    return new Promise((resolve, reject) => {
        execFile(
            file,
            args,
            {
                env: { ...installerEnvironment(), ...env },
                timeout: INSTALL_TIMEOUT_MS,
                windowsHide: true,
                maxBuffer: 16 * 1024 * 1024
            },
            (err, _stdout, stderr) => {
                if (!err) {
                    resolve();
                    return;
                }
                console.error('The server installer failed:', stderr || err.message);
                reject(new Error(installerFailure(process.platform, String(stderr))));
            }
        );
    });
}

/**
 * @param {string} platform
 * @param {string} stderr
 * @returns {string}
 */
function installerFailure(platform, stderr) {
    if (platform === 'win32') {
        return 'The server was not installed. Windows asks for permission first: choose Yes. If you did, run the server Setup from the release page by hand to see what is wrong.';
    }
    // `die` in install-server.sh.
    const reason = stderr
        .split('\n')
        .findLast((line) => line.startsWith('Error: '))
        ?.slice('Error: '.length);
    return reason ?? 'The server was not installed.';
}

/**
 * Installs the server, or updates the one already here, and asks it for its sign-in.
 *
 * @param {Access} access
 * @returns {Promise<
 *     { ok: true; url: string; needed: boolean; secret?: string; uri?: string } | { ok: false; error: string }
 * >}
 */
async function installServer(access) {
    if (installing) {
        return { ok: false, error: 'The server is already being installed.' };
    }
    installing = true;
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vrcx-server-'));
    try {
        const installer = await downloadInstaller(directory);
        const port = installedUrl() ? null : await findPort();
        await runInstaller(installer, { access, port, version: app.getVersion() });
        const url = installedUrl();
        if (!url) {
            throw new Error('The server was installed, but its address is not known.');
        }
        serverUrl = url;
        return { ok: true, url, ...(await serverConnection.checkTotpSetupNeeded(url)) };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    } finally {
        installing = false;
        // A virus scanner may still have the Setup open. What is left then is only a file in the temporary folder.
        await fs.promises
            .rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
            .catch(() => {});
    }
}

/**
 * Signs in to the installed server and hands over to the move (`headlessTransfer.js`).
 *
 * @param {{ secret?: string; code: string; keepServerData?: boolean }} answer `secret` for a server that has no code
 *   yet; `keepServerData` to use what the server already has instead of replacing it
 * @returns {Promise<{ ok: true } | { ok: false; error: string }>}
 */
async function finish({ secret, code, keepServerData = false }) {
    if (!serverUrl) {
        return { ok: false, error: 'The server is not installed yet.' };
    }
    const action = keepServerData ? 'use-server' : 'transfer';
    const refused = move.refusal(action);
    if (refused) {
        return refused;
    }
    const login = secret
        ? await serverConnection.requestTotpEnrolment(serverUrl, secret, code)
        : await serverConnection.requestLoginToken(serverUrl, code);
    if (!login.ok) {
        return login;
    }
    if (keepServerData) {
        move.joinServer(login);
    } else {
        move.beginTransfer(login);
    }
    return { ok: true };
}

/**
 * @param {any} hostDeps As `headlessTransfer.js`'s
 * @param {any} connection The object `serverConnection.install()` returned
 * @param {any} moves `headlessTransfer.js`'s `refusal`, `beginTransfer` and `joinServer`
 */
function install(hostDeps, connection, moves) {
    host = hostDeps;
    serverConnection = connection;
    move = moves;
    ipcMain.handle('vrcx-local-server-open', () => {
        const refused = move.refusal('use-server');
        if (!refused) {
            host.getMainWindow().loadFile(path.join(host.rootDir, 'client-desktop/local-server.html'));
        }
        return refused ?? { ok: true };
    });
    ipcMain.handle('vrcx-local-server-install', (_event, access) =>
        installServer(access === 'network' ? 'network' : 'local')
    );
    ipcMain.handle('vrcx-local-server-finish', (_event, answer) => finish(answer));
    ipcMain.handle('vrcx-local-server-cancel', () => host.loadRealApp());
}

module.exports = { install, installedUrl, installerCommand, installerFailure, installerName };

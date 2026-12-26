/**
 * The desktop client in a browser, for tests of what its window shows: the
 * built Electron renderer (`pnpm run prod-linux`), and a main process made
 * of the real `src-electron/serverConnection.js` with `electron` replaced,
 * signed in to a real `serve`. Only the native (.NET) objects are inert.
 *
 * With `local` it is the app in local mode instead: no server, its own
 * database behind the native `SQLite`, and VRChat (the fake) behind the
 * native `WebApi`.
 *
 * The app's version and sync protocol are the caller's to choose, so one
 * build can stand in for an app older or newer than its server.
 */
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import type { Page } from '@playwright/test';

import { PROTOCOL } from '../../../shared/protocol/version.ts';
import { SQLiteShim } from '../../src/db/connection.ts';
import { mintSession, nextLoginCode, repoRoot, type ServerUnderTest } from '../harness/index.ts';

const RENDERER = path.join(repoRoot, 'vrcx-patched', 'build', 'html');
const APP_ORIGIN = 'http://vrcx-desktop.test';

const CONTENT_TYPES: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.wasm': 'application/wasm'
};

export type DesktopAppOptions = {
    /** The server it is paired with, unless `local`. */
    server?: ServerUnderTest;
    /** Local mode on this database, signed in to the fake, whose session `cookie` is. */
    local?: { databasePath: string; cookie: string };
    /** The app's own version, as `app.getVersion()` answers. */
    version: string;
    /** The sync protocol the app speaks; this build's own by default. */
    protocol?: number;
    /** False for an unpacked run, which has no installer to update. */
    canSelfUpdate?: boolean;
    /** Makes the native download fail with this message. */
    downloadError?: string;
    /** What an earlier version of the app left in this renderer's `localStorage`. */
    localStorage?: Record<string, string>;
};

export type DesktopApp = {
    /** Every native call, as `Class.Method` with its arguments. */
    nativeCalls: { name: string; args: unknown[] }[];
    /** Each restart the page asked for: true to start an installed update. */
    restarts: boolean[];
    /** The setup page was opened, as signing out of the server does. */
    setupPageOpened: () => boolean;
    pageErrors: string[];
    /** The protocol of the next connection: how the app comes to be older than a server updated under it. */
    speakProtocol: (protocol: number) => void;
    close: () => void;
};

type Handler = (event: unknown, ...args: any[]) => unknown;

/** Loads `serverConnection.js` afresh with its own `electron`, as each start of the app does. */
function loadMainProcess(version: string) {
    const require = createRequire(import.meta.url);
    const handlers = new Map<string, Handler>();
    const listeners = new Map<string, Handler>();
    const electronId = require.resolve(path.join(repoRoot, 'vrcx-patched', 'node_modules', 'electron'));
    const moduleId = require.resolve(path.join(repoRoot, 'vrcx-patched', 'src-electron', 'serverConnection.js'));
    const previous = require.cache[electronId];
    require.cache[electronId] = {
        id: electronId,
        filename: electronId,
        loaded: true,
        exports: {
            app: { getVersion: () => version },
            ipcMain: {
                handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
                on: (channel: string, handler: Handler) => listeners.set(channel, handler)
            },
            shell: {}
        }
    } as any;
    delete require.cache[moduleId];
    try {
        return { handlers, listeners, module: require(moduleId) };
    } finally {
        if (previous) {
            require.cache[electronId] = previous;
        } else {
            delete require.cache[electronId];
        }
    }
}

async function signIn(server: ServerUnderTest): Promise<string> {
    const code = nextLoginCode(server);
    if (code === null) {
        return mintSession(server);
    }
    const response = await fetch(`${server.origin}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
    });
    const { token } = (await response.json()) as { token?: string };
    if (!token) {
        throw new Error(`The test server refused the desktop's sign-in (${response.status})`);
    }
    return token;
}

/** The .NET classes local mode uses and headless mode does not. */
function localNatives({ databasePath, cookie }: DesktopAppOptions['local']) {
    const sqlite = new SQLiteShim();
    sqlite.open(databasePath);
    const answers: Record<string, (...args: any[]) => unknown> = {
        'SQLite.ExecuteJson': (sql, args) => sqlite.ExecuteJson(sql, new Map(args ?? [])),
        'SQLite.ExecuteNonQuery': (sql, args) => sqlite.ExecuteNonQuery(sql, new Map(args ?? [])),
        'SQLite.ExecuteInsert': (sql, args) => sqlite.ExecuteInsert(sql, new Map(args ?? [])),
        'WebApi.ExecuteJson': async (request) => {
            const { url, method = 'GET', headers = {}, body } = JSON.parse(request);
            const target = new URL(url);
            if (target.hostname !== '127.0.0.1') {
                return JSON.stringify({ status: 404, message: '{}' });
            }
            const response = await fetch(target, { method, headers: { ...headers, Cookie: cookie }, body });
            return JSON.stringify({ status: response.status, message: await response.text() });
        }
    };
    return { answers, close: () => sqlite.close() };
}

/** Opens the desktop app in `page`, already paired with `server`. Call once per page. */
export async function openDesktopApp(page: Page, options: DesktopAppOptions): Promise<DesktopApp> {
    if (!existsSync(path.join(RENDERER, 'index.html'))) {
        throw new Error('The desktop renderer is not built: run `pnpm run prod-linux`');
    }
    const { server, version, canSelfUpdate = true } = options;
    const native = options.local ? localNatives(options.local) : null;
    const nativeCalls: DesktopApp['nativeCalls'] = [];
    const restarts: boolean[] = [];
    const pageErrors: string[] = [];
    let setupOpened = false;
    page.on('pageerror', (error) => pageErrors.push(error.message));

    // `VRCX.json`, holding the paired server as the app stores it.
    const servers = server ? [{ url: server.origin, token: await signIn(server), isDefault: true }] : [];
    const storage = new Map([['VRCX_Servers', JSON.stringify(servers)]]);
    const { handlers, listeners, module } = loadMainProcess(version);
    const ownProtocol = `protocol=${PROTOCOL}`;
    let spokenProtocol = `protocol=${options.protocol ?? PROTOCOL}`;

    const deliver = (channel: string, payload: any) => {
        // The renderer knows its socket by the query it asked for.
        const query = payload?.query?.replace(spokenProtocol, ownProtocol);
        const event = query === undefined ? payload : { ...payload, query };
        page.evaluate(([name, value]) => (window as any).deliverToRenderer(name, value), [channel, event]).catch(
            () => {} // The page closed or is loading.
        );
    };
    const connection = module.install({
        getMainWindow: () => ({ isDestroyed: () => page.isClosed(), webContents: { send: deliver } }),
        getVRCXStorage: () => ({
            Get: (key: string) => storage.get(key) ?? '',
            Set: (key: string, value: string) => storage.set(key, value),
            Save() {}
        }),
        loadRealApp() {},
        loadServerSetup() {
            setupOpened = true;
        },
        restartApp() {}
    });
    if (server && !(await connection.connectDefaultServer())) {
        throw new Error('The desktop could not refresh its session with the test server');
    }

    const nativeAnswers: Record<string, (...args: any[]) => unknown> = {
        'AppApiElectron.GetVersion': () => `VRCX ${version}`,
        'AppApiElectron.CheckUpdateProgress': () => 100,
        'AppApiElectron.DownloadUpdate': () => {
            if (options.downloadError) {
                throw new Error(options.downloadError);
            }
        },
        'VRCXStorage.Get': (key: string) => storage.get(key) ?? '',
        'LogWatcher.Get': () => [],
        'LogWatcher.GetLogLines': () => [],
        'LogWatcher.GetNotificationLog': () => [],
        ...native?.answers
    };
    await page.exposeFunction('mainInvoke', async (channel: string, args: any[]) => {
        if (channel === 'callDotNetMethod') {
            const [className, methodName, methodArgs] = args;
            const name = `${className}.${methodName}`;
            nativeCalls.push({ name, args: methodArgs });
            return (await nativeAnswers[name]?.(...methodArgs)) ?? null;
        }
        if (channel === 'app:restart') {
            restarts.push(Boolean(args[0]?.isUpgrade));
            return null;
        }
        if (channel === 'app:getCanSelfUpdate') {
            return canSelfUpdate;
        }
        if (channel === 'app:getArch') {
            return 'x64';
        }
        if (channel === 'app:getNoUpdater') {
            return true;
        }
        return (await handlers.get(channel)?.({}, ...args)) ?? null;
    });
    await page.exposeFunction('mainSend', (channel: string, args: any[]) => {
        const sent = channel === 'vrcx-sync-connect' ? [String(args[0]).replace(ownProtocol, spokenProtocol)] : args;
        void listeners.get(channel)?.({}, ...sent);
    });

    await page.addInitScript((items) => {
        // The first load only: a reload finds what the app has made of it.
        if (!sessionStorage.getItem('test:seeded')) {
            sessionStorage.setItem('test:seeded', '1');
            Object.entries(items).forEach(([key, value]) => localStorage.setItem(key, value));
        }
    }, options.localStorage ?? {});

    // The real preload, given a `require('electron')` that reaches the functions above.
    const preload = readFileSync(path.join(repoRoot, 'vrcx-patched', 'src-electron', 'preload.js'), 'utf8');
    await page.addInitScript(`(() => {
        const listeners = new Map();
        window.deliverToRenderer = (channel, payload) =>
            (listeners.get(channel) ?? []).forEach((listener) => listener({}, payload));
        const electron = {
            contextBridge: { exposeInMainWorld: (name, api) => { window[name] = api; } },
            ipcRenderer: {
                // Electron's IPC carries a Map, Playwright's does not: SQL arguments go as entries.
                invoke: (channel, ...args) =>
                    window.mainInvoke(
                        channel,
                        args.map((arg) =>
                            Array.isArray(arg) ? arg.map((item) => (item instanceof Map ? [...item] : item)) : arg
                        )
                    ),
                send: (channel, ...args) => void window.mainSend(channel, args),
                on: (channel, listener) => listeners.set(channel, [...(listeners.get(channel) ?? []), listener]),
                removeListener: (channel, listener) =>
                    listeners.set(channel, (listeners.get(channel) ?? []).filter((item) => item !== listener))
            }
        };
        const process = { argv: ['--vrcx-mode=${server ? 'headless' : 'local'}'] };
        ((require, process) => { ${preload}\n })(() => electron, process);
    })();`);

    // Everything the page asks for itself: the built files, and nothing off this machine.
    await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        const file = path.join(RENDERER, decodeURIComponent(url.pathname));
        if (url.origin !== APP_ORIGIN || !existsSync(file)) {
            await route.abort();
            return;
        }
        await route.fulfill({
            contentType: CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream',
            body: readFileSync(file)
        });
    });
    await page.goto(`${APP_ORIGIN}/index.html`);
    return {
        nativeCalls,
        restarts,
        pageErrors,
        setupPageOpened: () => setupOpened,
        speakProtocol: (protocol) => {
            spokenProtocol = `protocol=${protocol}`;
        },
        close: () => {
            void listeners.get('vrcx-sync-close')?.({});
            native?.close();
        }
    };
}

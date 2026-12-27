/**
 * Updating a desktop app from an older version to its server's, before any
 * window opens: the real `src-electron/forkUpdater.js` and download guard
 * against `/api/update-info` of the real `serve`, for the versions a user can
 * be coming from. Only Electron, the native download and the relaunch are
 * replaced.
 *
 * Every path that ends without an update goes on to open the window, and what
 * that shows is tested in `browser/desktop-upgrade.browser.ts`.
 */
import childProcess from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    checkoutVersion,
    GITHUB_RELEASES,
    prepareTemplateDatabase,
    releaseAssets,
    releasesEnv,
    startFakeVRChat,
    startServer,
    versionAt,
    type FakeVRChat,
    type ServerUnderTest,
    type Template
} from './harness/index.ts';

const require = createRequire(import.meta.url);
const UPDATER = require.resolve('../../vrcx-patched/src-electron/forkUpdater.js');
const { assertUpdateDownloadAllowed } = require('../../vrcx-patched/src-electron/updateDownloadGuard.js');

const SERVER_VERSION = checkoutVersion();
const NEWEST_PATCH = versionAt(0, 7);

/** Versions a user can be updating from: each is a release of this fork, or this checkout's neighbour. */
const OLDER_VERSIONS = [
    ['a client-only release behind', versionAt(0, 6)],
    ['one server release behind', versionAt(-1)],
    // .9 and .10 sort the other way round as text.
    ['a single-digit release', '20261114.9.0'],
    ['the last release on the old settings format', '20261114.18.0'],
    ['the previous VRCX base', '20260718.24.10']
];

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;
let dir: string;
const spawn = vi.fn((..._args: any[]) => ({ pid: 1, on() {}, unref() {} }));
const exit = vi.fn();
const realSpawn = childProcess.spawn;
const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

beforeAll(async () => {
    fake = await startFakeVRChat();
    template = await prepareTemplateDatabase(fake);
    server = await startServer({
        template,
        preloads: [GITHUB_RELEASES],
        // The newest of the server's own MINOR is the target, not the newest there is.
        env: releasesEnv([versionAt(1), versionAt(0, 3), NEWEST_PATCH, SERVER_VERSION, versionAt(-1, 9)])
    });
});

afterAll(async () => {
    await server?.stop();
    server?.scratch.remove();
    template?.scratch.remove();
    await fake?.close();
});

beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'vrcx-upgrade-'));
});

afterEach(() => {
    Object.defineProperty(process, 'platform', realPlatform);
    delete require.cache[UPDATER];
    delete require.cache[require.resolve('electron')];
    vi.clearAllMocks();
    rmSync(dir, { recursive: true, force: true });
});

/** Starts the app's updater as `main.js` does, for an app of `version` on `platform`. */
async function startApp(
    version: string,
    {
        platform = 'linux',
        url = server.origin,
        download = async () => {}
    }: { platform?: 'linux' | 'win32'; url?: string; download?: (...args: unknown[]) => Promise<void> } = {}
) {
    Object.defineProperty(process, 'platform', { ...realPlatform, value: platform });
    require.cache[require.resolve('electron')] = {
        loaded: true,
        exports: {
            app: { getVersion: () => version, exit },
            BrowserWindow: function BrowserWindow() {},
            ipcMain: { handle() {} }
        }
    } as any;
    // The updater takes `spawn` as it loads; the relaunch must not run.
    childProcess.spawn = spawn as any;
    syncBuiltinESMExports();
    let updater;
    try {
        updater = require(UPDATER);
    } finally {
        childProcess.spawn = realSpawn;
        syncBuiltinESMExports();
    }
    const downloadUpdate = vi.fn(download);
    const native = {
        DownloadUpdate: downloadUpdate,
        CheckUpdateProgress: async () => 0,
        Init() {},
        // VRCXStorage, as every version named above left it: a server, and no mode chosen.
        Get: (key: string) => (key === 'VRCX_ServerUrl' ? url : '')
    };
    const updated = await updater
        .install({
            getAppImagePath: () => (platform === 'linux' ? path.join(dir, 'VRCX.AppImage') : undefined),
            getVRCXPath: () => dir,
            rootDir: dir,
            x11: false,
            interopApi: { getDotNetObject: () => native },
            scheduleForceExitFallback() {},
            assertUpdateDownload: (downloadUrl: unknown, serverUrl: string) =>
                assertUpdateDownloadAllowed({
                    downloadUrl,
                    serverUrl,
                    installedVersion: version,
                    platform,
                    arch: process.arch
                }),
            serverConnection: {
                loadServers() {},
                getDefaultServer: () => ({ url }),
                fetchJson: async (input: string, init: RequestInit) => {
                    const response = await fetch(input, init);
                    return { status: response.status, body: await response.json() };
                }
            }
        })
        .checkAndInstallForkUpdate();
    const log = readFileSync(path.join(dir, 'fork-update.log'), 'utf8');
    return { updated, downloads: downloadUpdate.mock.calls, log };
}

function assetOf(version: string, suffix: string) {
    const asset = releaseAssets(version).find(({ name }) => name.endsWith(suffix));
    return [asset.url, asset.hash, asset.size];
}

describe('an app older than its server updates before it opens', () => {
    it.each(OLDER_VERSIONS)('on Linux, from %s (%s)', async (_name, version) => {
        const { updated, downloads } = await startApp(version);
        expect(downloads).toEqual([assetOf(NEWEST_PATCH, `${process.arch}.AppImage`)]);
        // True: main.js opens no window for the process that is on its way out.
        expect(updated).toBe(true);
        expect(exit).toHaveBeenCalledWith(0);
        expect(spawn).toHaveBeenCalledOnce();
        expect(spawn.mock.calls[0][1].join(' ')).toContain('VRCX.AppImage');
    });

    it.each(OLDER_VERSIONS)('on Windows, from %s (%s)', async (_name, version) => {
        const { updated, downloads } = await startApp(version, { platform: 'win32' });
        expect(downloads).toEqual([assetOf(NEWEST_PATCH, `win-${process.arch}.exe`)]);
        expect(updated).toBe(true);
        expect(existsSync(path.join(dir, 'apply-update.vbs'))).toBe(true);
        expect(spawn).toHaveBeenCalledWith('wscript.exe', expect.any(Array), expect.any(Object));
    });
});

describe('an app with nothing to update to opens as it is', () => {
    it.each([
        ['already on the newest release', NEWEST_PATCH],
        ['newer than its server', versionAt(1)]
    ])('%s (%s)', async (_name, version) => {
        const { updated, downloads } = await startApp(version);
        expect(updated).toBe(false);
        expect(downloads).toEqual([]);
        expect(exit).not.toHaveBeenCalled();
    });

    it('when the download fails, and logs why', async () => {
        const { updated, log } = await startApp(versionAt(-1), {
            download: async () => {
                throw new Error('The hash does not match');
            }
        });
        expect(updated).toBe(false);
        expect(log).toContain('The hash does not match');
        expect(exit).not.toHaveBeenCalled();
        expect(spawn).not.toHaveBeenCalled();
    });

    it('when the server cannot be reached', async () => {
        const { updated, downloads } = await startApp(versionAt(-1), { url: 'http://127.0.0.1:9' });
        expect(updated).toBe(false);
        expect(downloads).toEqual([]);
    });
});

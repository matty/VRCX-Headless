/**
 * The desktop client's opt-in headless mode, main-process side
 * (`src-electron/desktopMode.js`, `headlessTransfer.js`): which mode an
 * install is in, and the one-time move of the local database to a server.
 */
import { createHash } from 'node:crypto';
import http from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// CommonJS, loaded by the Electron main process.
const require = createRequire(import.meta.url);

const handlers: Map<string, (...args: any[]) => any> = new Map();
require.cache[require.resolve('electron')] = {
    id: 'electron',
    filename: 'electron',
    loaded: true,
    exports: {
        app: { whenReady: () => Promise.resolve(), hasSingleInstanceLock: () => true },
        ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) }
    }
} as any;

const desktopMode = require('../../vrcx-patched/src-electron/desktopMode.js');
const firstRun = require('../../vrcx-patched/src-electron/firstRun.js');
const headlessTransfer = require('../../vrcx-patched/src-electron/headlessTransfer.js');

function fakeStorage(initial: Record<string, string> = {}) {
    const values = new Map(Object.entries(initial));
    return {
        values,
        Get: (key) => values.get(key) ?? '',
        Set: (key, value) => values.set(key, value),
        Save: vi.fn()
    };
}

describe('getDesktopMode', () => {
    it('is local for a fresh install', () => {
        expect(desktopMode.getDesktopMode(fakeStorage())).toBe('local');
    });

    it('keeps an install that already has a server headless, without the key', () => {
        expect(desktopMode.getDesktopMode(fakeStorage({ VRCX_Servers: '[{"url":"https://a"}]' }))).toBe('headless');
        expect(desktopMode.getDesktopMode(fakeStorage({ VRCX_ServerUrl: 'https://a' }))).toBe('headless');
    });

    it('treats an empty or corrupt server list as no server', () => {
        expect(desktopMode.getDesktopMode(fakeStorage({ VRCX_Servers: '[]' }))).toBe('local');
        expect(desktopMode.getDesktopMode(fakeStorage({ VRCX_Servers: '{nope' }))).toBe('local');
    });

    it('lets the stored mode win', () => {
        const storage = fakeStorage({ VRCX_Servers: '[{"url":"https://a"}]' });
        desktopMode.setDesktopMode(storage, 'local');
        expect(desktopMode.getDesktopMode(storage)).toBe('local');
        expect(storage.Save).toHaveBeenCalled();
    });
});

describe('mode hooks', () => {
    it("opens upstream's database and VRChat session only in local mode", () => {
        const init = { SQLite: vi.fn(), WebApi: vi.fn() };
        const worker = { Drain: vi.fn() };
        const interop: any = {
            createdObjects: {},
            getDotNetObject: (name) => (name === 'SQLiteWorker' ? worker : { Init: init[name] })
        };
        desktopMode.initLocalNative(interop, fakeStorage({ VRCX_DesktopMode: 'headless' }), tmpdir());
        expect(init.SQLite).not.toHaveBeenCalled();
        desktopMode.initLocalNative(
            interop,
            fakeStorage({ VRCX_DesktopMode: 'local' }),
            path.join(tmpdir(), 'vrcx-no-such-folder')
        );
        expect(init.SQLite).toHaveBeenCalledOnce();
        expect(init.WebApi).toHaveBeenCalledOnce();
        // What the app calls `SQLite` from here on runs off the main thread, and is finished on the way out.
        expect(interop.createdObjects.SQLite).toBe(worker);
        const drain = process.listeners('exit').at(-1) as () => void;
        drain();
        expect(worker.Drain).toHaveBeenCalledOnce();
        process.removeListener('exit', drain);
    });

    it('waits for a server session only in headless mode', async () => {
        const connection = { connectDefaultServer: vi.fn().mockResolvedValue(false) };
        expect(await desktopMode.connectForMode(connection, fakeStorage())).toBe(true);
        expect(connection.connectDefaultServer).not.toHaveBeenCalled();
        expect(await desktopMode.connectForMode(connection, fakeStorage({ VRCX_DesktopMode: 'headless' }))).toBe(false);
    });

    it('hands the renderer the mode', () => {
        expect(desktopMode.rendererArguments(fakeStorage())).toEqual(['--vrcx-mode=local']);
    });
});

describe('the first start of a new install', () => {
    const FRAME = 'VRCXHeadless_CustomFrame';
    const native = { getDotNetObject: vi.fn() };
    let dir: string;

    beforeEach(() => {
        native.getDotNetObject.mockReset().mockReturnValue({ Init: vi.fn(), Drain: vi.fn() });
        dir = mkdtempSync(path.join(tmpdir(), 'vrcx-first-run-'));
    });

    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
        // The module remembers it for the process.
        desktopMode.initLocalNative(native, fakeStorage({ VRCX_DesktopMode: 'headless' }), tmpdir());
    });

    it('opens no database and shows the connection screen until the person has chosen', async () => {
        const storage = fakeStorage();
        desktopMode.initLocalNative(native, storage, dir);
        expect(native.getDotNetObject).not.toHaveBeenCalled();
        expect(desktopMode.isFirstRun()).toBe(true);
        expect(storage.values.get(FRAME)).toBe('true');
        const connection = { connectDefaultServer: vi.fn().mockResolvedValue(false) };
        expect(await desktopMode.connectForMode(connection, storage)).toBe(false);
        expect(desktopMode.rendererArguments(storage)).toEqual(['--vrcx-mode=headless']);

        desktopMode.setDesktopMode(storage, 'local');
        expect(desktopMode.getDesktopMode(storage)).toBe('local');
    });

    it('is not asked of an install with a database, a mode or a server', () => {
        const before = process.listeners('exit');
        writeFileSync(path.join(dir, 'VRCX.sqlite3'), '');
        const withDatabase = fakeStorage();
        desktopMode.initLocalNative({ ...native, createdObjects: {} }, withDatabase, dir);
        expect(desktopMode.isFirstRun()).toBe(false);
        expect(desktopMode.getDesktopMode(withDatabase)).toBe('local');
        expect(withDatabase.values.has(FRAME)).toBe(false);
        rmSync(path.join(dir, 'VRCX.sqlite3'));
        for (const stored of [{ VRCX_DesktopMode: 'headless' }, { VRCX_Servers: '[{"url":"https://a"}]' }]) {
            desktopMode.initLocalNative(native, fakeStorage(stored), dir);
            expect(desktopMode.isFirstRun()).toBe(false);
        }
        for (const listener of process.listeners('exit').filter((one) => !before.includes(one))) {
            process.removeListener('exit', listener);
        }
    });

    it('finds the server on this computer, and nothing else that answers', async () => {
        let body: any = { ok: true, enabled: false, totp: true };
        const server = http.createServer((_req, res) => res.end(JSON.stringify(body)));
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const url = `http://127.0.0.1:${(server.address() as any).port}`;
        try {
            expect(await firstRun.findServer(`${url}/`)).toBe(url);
            body = { hello: 'world' };
            expect(await firstRun.findServer(url)).not.toBe(url);
        } finally {
            server.close();
        }
    });

    it('leads back to the question from the sign-in of local mode', () => {
        const storage = fakeStorage({ VRCX_DesktopMode: 'local' });
        const restartApp = vi.fn();
        firstRun.install({ getVRCXStorage: () => storage, restartApp }, () => null);
        handlers.get('vrcx-choose-server')?.();
        expect(desktopMode.getDesktopMode(storage)).toBe('headless');
        expect(restartApp).toHaveBeenCalledOnce();
    });
});

describe('the move to a server', () => {
    let dir: string;
    let server: http.Server;
    let origin = '';
    let received: { headers: http.IncomingHttpHeaders; body: Buffer } | null;
    let answer: { status: number; body: any } = { status: 200, body: { ok: true } };
    let host;
    let storage;
    let connection;
    let snapshot;
    let snapshotDirMode;

    beforeEach(async () => {
        handlers.clear();
        dir = mkdtempSync(path.join(tmpdir(), 'vrcx-headless-mode-'));
        received = null;
        answer = { status: 200, body: { ok: true } };
        server = http.createServer((req, res) => {
            const chunks = [];
            req.on('data', (chunk) => chunks.push(chunk));
            req.on('end', () => {
                received = { headers: req.headers, body: Buffer.concat(chunks) };
                res.writeHead(answer.status, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(answer.body));
            });
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
        origin = `http://127.0.0.1:${(server.address() as any).port}`;

        // The local database: what .NET's SQLite would VACUUM INTO a file.
        const local = new DatabaseSync(path.join(dir, 'local.sqlite3'));
        local.exec('CREATE TABLE configs (`key` TEXT PRIMARY KEY, `value` TEXT)');
        local.exec("INSERT INTO configs VALUES ('config:vrcx_databaseversion', '18')");

        storage = fakeStorage();
        connection = {
            requestLoginToken: vi.fn().mockResolvedValue({ ok: true, url: origin, token: 'tok' }),
            oidcDeviceStart: vi.fn().mockResolvedValue({
                ok: true,
                deviceCode: 'dev',
                userCode: 'AB-12',
                link: 'https://id.example/device',
                interval: 5,
                expiresIn: 600
            }),
            oidcDevicePoll: vi.fn().mockResolvedValue({ ok: true, status: 'ok', url: origin, token: 'tok' }),
            loadServers: vi.fn(),
            upsertServer: vi.fn()
        };
        host = {
            getMainWindow: () => ({
                isDestroyed: () => false,
                webContents: { send: vi.fn() },
                loadFile: vi.fn()
            }),
            getVRCXStorage: () => storage,
            loadRealApp: vi.fn(),
            restartApp: vi.fn(),
            rootDir: dir,
            vrcxPath: dir,
            callDotNetMethodChecked: vi.fn(async (className, method, args) => {
                if (className === 'SQLite') {
                    // What node-api-dotnet needs for the IDictionary parameter.
                    if (!(args[1] instanceof Map)) {
                        throw new Error('JSValue cannot be casted to target type JSMap.');
                    }
                    local.exec(args[0]);
                    snapshot = /'(.*)'/.exec(args[0])[1];
                    // Windows has no such modes; the user's own folder is what keeps others out there.
                    snapshotDirMode = process.platform === 'win32' ? 0 : statSync(path.dirname(snapshot)).mode;
                }
            })
        };
        headlessTransfer.install(host, connection);
        host.local = local;
    });

    afterEach(async () => {
        host.local.close();
        await new Promise((resolve) => server.close(resolve));
        rmSync(dir, { recursive: true, force: true });
    });

    it('uploads a snapshot with its checksum, then becomes the headless client', async () => {
        const result = await handlers.get('vrcx-mode-transfer')({}, origin, '123456');
        expect(result).toEqual({ ok: true });
        await vi.waitFor(() => expect(host.restartApp).toHaveBeenCalled());

        expect(host.callDotNetMethodChecked).toHaveBeenCalledWith('WebApi', 'SaveCookies', []);
        expect(received.headers.authorization).toBe('Bearer tok');
        expect(received.headers['x-vrcx-sha256']).toBe(createHash('sha256').update(received.body).digest('hex'));
        // It holds the VRChat session, so no other user may open its folder, and nothing stays behind.
        expect(path.dirname(path.dirname(snapshot))).toBe(dir);
        expect(snapshotDirMode & 0o077).toBe(0);
        await vi.waitFor(() => expect(existsSync(path.dirname(snapshot))).toBe(false));
        // What arrived is the database, not a stand-in.
        const copy = path.join(dir, 'received.sqlite3');
        writeFileSync(copy, received.body);
        const check = new DatabaseSync(copy, { readOnly: true });
        expect(check.prepare("SELECT value FROM configs WHERE key = 'config:vrcx_databaseversion'").get()).toEqual({
            value: '18'
        });
        check.close();

        // Read first: adding to a list local mode never read would drop the servers saved before a return from headless.
        expect(connection.loadServers).toHaveBeenCalledBefore(connection.upsertServer);
        expect(connection.upsertServer).toHaveBeenCalledWith(origin, 'tok', { isDefault: true });
        expect(storage.values.get('VRCX_DesktopMode')).toBe('headless');
    });

    it('stays local, and reports why, when the server turns the upload down', async () => {
        answer = { status: 409, body: { ok: false, error: 'Update the server first.' } };
        await handlers.get('vrcx-mode-transfer')({}, origin, '123456');
        await vi.waitFor(async () => expect((await handlers.get('vrcx-transfer-state')()).phase).toBe('error'));

        expect((await handlers.get('vrcx-transfer-state')()).error).toBe('Update the server first.');
        expect(host.restartApp).not.toHaveBeenCalled();
        expect(connection.upsertServer).not.toHaveBeenCalled();
        expect(storage.values.has('VRCX_DesktopMode')).toBe(false);

        await handlers.get('vrcx-transfer-abort')();
        expect(host.loadRealApp).toHaveBeenCalled();
    });

    it('does not start without a valid login', async () => {
        connection.requestLoginToken.mockResolvedValue({ ok: false, error: 'Invalid code' });
        expect(await handlers.get('vrcx-mode-transfer')({}, origin, '000000')).toEqual({
            ok: false,
            error: 'Invalid code'
        });
        expect(host.callDotNetMethodChecked).not.toHaveBeenCalled();
    });

    it('joins a server that has its data without sending anything', async () => {
        expect(await handlers.get('vrcx-mode-use-server')({}, origin, '123456')).toEqual({ ok: true });
        expect(received).toBeNull();
        expect(connection.upsertServer).toHaveBeenCalledWith(origin, 'tok', { isDefault: true });
        expect(storage.values.get('VRCX_DesktopMode')).toBe('headless');
        expect(host.restartApp).toHaveBeenCalled();
    });

    describe('with a server that signs in through an identity provider', () => {
        it('moves the data after the approval, and never hands the token to the page', async () => {
            const started = await handlers.get('vrcx-mode-oidc-start')({}, origin, 'transfer');
            expect(started).toMatchObject({ ok: true, deviceCode: 'dev', userCode: 'AB-12' });
            expect(connection.oidcDeviceStart).toHaveBeenCalledWith(origin);

            connection.oidcDevicePoll.mockResolvedValueOnce({ ok: true, status: 'pending' });
            const waiting = await handlers.get('vrcx-mode-oidc-poll')({}, origin, 'dev', 'transfer');
            expect(waiting).toEqual({ ok: true, status: 'pending' });
            expect(host.callDotNetMethodChecked).not.toHaveBeenCalled();
            expect(received).toBeNull();

            const approved = await handlers.get('vrcx-mode-oidc-poll')({}, origin, 'dev', 'transfer');
            expect(approved).toEqual({ ok: true, status: 'ok' });
            expect(JSON.stringify(approved)).not.toContain('tok');
            await vi.waitFor(() => expect(host.restartApp).toHaveBeenCalled());

            expect(connection.oidcDevicePoll).toHaveBeenCalledWith(origin, 'dev');
            expect(received.headers.authorization).toBe('Bearer tok');
            expect(received.headers['x-vrcx-sha256']).toBe(createHash('sha256').update(received.body).digest('hex'));
            expect(connection.upsertServer).toHaveBeenCalledWith(origin, 'tok', { isDefault: true });
            expect(storage.values.get('VRCX_DesktopMode')).toBe('headless');
            expect(connection.requestLoginToken).not.toHaveBeenCalled();
        });

        it('joins a server that has its data, sending nothing', async () => {
            expect(await handlers.get('vrcx-mode-oidc-poll')({}, origin, 'dev', 'use-server')).toEqual({
                ok: true,
                status: 'ok'
            });
            expect(received).toBeNull();
            expect(connection.upsertServer).toHaveBeenCalledWith(origin, 'tok', { isDefault: true });
            expect(storage.values.get('VRCX_DesktopMode')).toBe('headless');
            expect(host.restartApp).toHaveBeenCalled();
        });

        it('changes nothing when the approval is refused', async () => {
            connection.oidcDevicePoll.mockResolvedValue({ ok: false, error: 'Sign-in was denied' });
            expect(await handlers.get('vrcx-mode-oidc-poll')({}, origin, 'dev', 'transfer')).toEqual({
                ok: false,
                error: 'Sign-in was denied'
            });
            expect(host.callDotNetMethodChecked).not.toHaveBeenCalled();
            expect(connection.upsertServer).not.toHaveBeenCalled();
            expect(storage.values.has('VRCX_DesktopMode')).toBe(false);
            expect(host.restartApp).not.toHaveBeenCalled();
        });

        it('passes a server that cannot start a login through', async () => {
            connection.oidcDeviceStart.mockResolvedValue({ ok: false, error: 'Could not reach the server' });
            expect(await handlers.get('vrcx-mode-oidc-start')({}, origin, 'use-server')).toEqual({
                ok: false,
                error: 'Could not reach the server'
            });
        });

        it('refuses once headless, and an action it does not know', async () => {
            expect(await handlers.get('vrcx-mode-oidc-start')({}, origin, 'wipe')).toMatchObject({ ok: false });
            expect(await handlers.get('vrcx-mode-oidc-poll')({}, origin, 'dev', 'wipe')).toMatchObject({ ok: false });
            expect(connection.oidcDevicePoll).not.toHaveBeenCalled();

            storage.Set('VRCX_DesktopMode', 'headless');
            expect(await handlers.get('vrcx-mode-oidc-start')({}, origin, 'transfer')).toMatchObject({ ok: false });
            expect(await handlers.get('vrcx-mode-oidc-poll')({}, origin, 'dev', 'use-server')).toMatchObject({
                ok: false
            });
            expect(connection.oidcDeviceStart).not.toHaveBeenCalled();
            expect(connection.oidcDevicePoll).not.toHaveBeenCalled();
        });
    });

    it('refuses to run again once headless', async () => {
        storage.Set('VRCX_DesktopMode', 'headless');
        expect(await handlers.get('vrcx-mode-transfer')({}, origin, '123456')).toMatchObject({ ok: false });
        expect(await handlers.get('vrcx-mode-use-server')({}, origin, '123456')).toMatchObject({ ok: false });
    });
});

/**
 * The desktop client's way back from headless to local mode, main-process
 * side: `src-electron/returnToLocal.js` (the download), `localDatabase.js`
 * (putting it in the database's place) and the start-up hook in
 * `desktopMode.js`. What matters most is that this computer's own database
 * survives every way this can fail. The round trip through a real server is
 * `return-to-local.integration.test.ts`.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    renameSync,
    rmSync,
    statSync,
    symlinkSync,
    writeFileSync
} from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readTargetDatabaseVersion } from '../src/db/database.ts';

// CommonJS, loaded by the Electron main process.
const require = createRequire(import.meta.url);
const fs = require('node:fs');

const handlers: Map<string, (...args: any[]) => any> = new Map();
const app = {
    whenReady: vi.fn(() => Promise.resolve()),
    hasSingleInstanceLock: () => true,
    requestSingleInstanceLock: vi.fn(() => true)
};
const dialog = { showMessageBox: vi.fn(() => Promise.resolve({ response: 0 })) };
require.cache[require.resolve('electron')] = {
    id: 'electron',
    filename: 'electron',
    loaded: true,
    exports: { app, dialog, ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) } }
} as any;

const localDatabase = require('../../vrcx-patched/src-electron/localDatabase.js');
const desktopMode = require('../../vrcx-patched/src-electron/desktopMode.js');
const headlessTransfer = require('../../vrcx-patched/src-electron/headlessTransfer.js');

let dir: string;
let database: string;

beforeEach(() => {
    dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'vrcx-return-')));
    database = path.join(dir, 'VRCX.sqlite3');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
});

function fakeStorage(initial: Record<string, string> = {}) {
    const values = new Map(Object.entries(initial));
    return {
        values,
        Get: (key) => values.get(key) ?? '',
        Set: (key, value) => values.set(key, value),
        Save: vi.fn()
    };
}

/** A VRCX database that says whose it is. */
function makeDatabase(file: string, owner: string, version = '18') {
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE configs (`key` TEXT PRIMARY KEY, `value` TEXT)');
    db.exec(`INSERT INTO configs VALUES ('config:vrcx_databaseversion', '${version}'), ('config:owner', '${owner}')`);
    db.close();
}

function ownerOf(file: string): unknown {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
        return db.prepare("SELECT value FROM configs WHERE key = 'config:owner'").get()?.value;
    } finally {
        db.close();
    }
}

const backups = () => {
    const folder = path.join(path.dirname(database), 'backups');
    return existsSync(folder) ? readdirSync(folder).map((name) => path.join(folder, name)) : [];
};

/** Leaves the database as a killed app does: its last write only in the `-wal`. */
function makeCrashedDatabase(file: string, owner: string) {
    const live = `${file}.live`;
    makeDatabase(live, 'before the log');
    const db = new DatabaseSync(live);
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA wal_autocheckpoint = 0');
    db.exec(`UPDATE configs SET value = '${owner}' WHERE key = 'config:owner'`);
    writeFileSync(file, readFileSync(live));
    writeFileSync(`${file}-wal`, readFileSync(`${live}-wal`));
    db.close();
    rmSync(live);
    expect(statSync(`${file}-wal`).size).toBeGreaterThan(0);
}

describe('the schema version the app says it can open', () => {
    it("is the renderer's own", () => {
        expect(localDatabase.NEWEST_SCHEMA_VERSION).toBe(readTargetDatabaseVersion());
    });
});

describe('where the local database is', () => {
    const at = (values: Record<string, string>, argv: string[] = []) =>
        localDatabase.localDatabasePath(fakeStorage(values), dir, argv);

    it("is VRCX's folder, the --config folder, or the custom location, as .NET decides it", () => {
        const custom = path.join(dir, 'elsewhere', 'mine.sqlite3');
        expect(at({})).toBe(database);
        expect(at({}, ['app', `--config=${dir}/other`])).toBe(path.join(dir, 'other', 'VRCX.sqlite3'));
        expect(at({ VRCX_DatabaseLocation: custom }, [`--config=${dir}/other`])).toBe(custom);
    });

    it.skipIf(process.platform === 'win32')('is the file behind a link, so the link stays', () => {
        const real = path.join(dir, 'disk', 'VRCX.sqlite3');
        mkdirSync(path.dirname(real));
        makeDatabase(real, 'local');
        symlinkSync(real, database);
        expect(at({})).toBe(real);
    });
});

describe('putting the copy in place', () => {
    const incoming = () => localDatabase.incomingPath(database);

    it('keeps the old database, what its log held included', () => {
        makeCrashedDatabase(database, 'local');
        makeDatabase(incoming(), 'server');
        const { backup } = localDatabase.applyIncoming(database);
        expect(ownerOf(database)).toBe('server');
        expect(backups()).toEqual([backup]);
        expect(ownerOf(backup)).toBe('local');
        for (const suffix of ['-wal', '-shm', '.from-server']) {
            expect(existsSync(`${database}${suffix}`)).toBe(false);
        }
    });

    it('works on a computer that has no database yet', () => {
        makeDatabase(incoming(), 'server');
        expect(localDatabase.applyIncoming(database)).toEqual({ backup: null });
        expect(ownerOf(database)).toBe('server');
        expect(backups()).toEqual([]);
    });

    it('copies the old one where the disk has no hard links', () => {
        makeDatabase(database, 'local');
        makeDatabase(incoming(), 'server');
        vi.spyOn(fs, 'linkSync').mockImplementation(() => {
            throw Object.assign(new Error('not supported'), { code: 'EPERM' });
        });
        const { backup } = localDatabase.applyIncoming(database);
        expect(ownerOf(backup)).toBe('local');
        expect(backups()).toEqual([backup]);
        expect(ownerOf(database)).toBe('server');
    });

    it('keeps a database SQLite cannot open as it is, its log beside it', () => {
        writeFileSync(database, 'not a database, but the only one there is'.repeat(100));
        writeFileSync(`${database}-wal`, 'its log');
        makeDatabase(incoming(), 'server');
        const { backup } = localDatabase.applyIncoming(database);
        expect(readFileSync(backup, 'utf8')).toMatch(/^not a database/);
        expect(readFileSync(`${backup}-wal`, 'utf8')).toBe('its log');
        expect(ownerOf(database)).toBe('server');
    });

    it('leaves everything alone while another program has the database open', () => {
        makeDatabase(database, 'local');
        const other = new DatabaseSync(database);
        other.exec('PRAGMA journal_mode = WAL');
        other.prepare('SELECT * FROM configs').all();
        makeDatabase(incoming(), 'server');
        try {
            expect(() => localDatabase.applyIncoming(database)).toThrow(/Another program/);
        } finally {
            other.close();
        }
        expect(ownerOf(database)).toBe('local');
        expect(backups()).toEqual([]);
    });

    it('keeps the newest three of the databases it replaced, and no other file', () => {
        mkdirSync(path.join(dir, 'backups'));
        writeFileSync(path.join(dir, 'backups', 'mine.sqlite3'), '');
        for (let day = 1; day <= 5; day++) {
            makeDatabase(incoming(), `day ${day}`);
            localDatabase.applyIncoming(database, new Date(Date.UTC(2026, 0, day)));
        }
        const kept = backups().filter((file) => !file.endsWith('mine.sqlite3'));
        expect(new Set(kept.map(ownerOf))).toEqual(new Set(['day 2', 'day 3', 'day 4']));
        expect(kept).toHaveLength(3);
        expect(existsSync(path.join(dir, 'backups', 'mine.sqlite3'))).toBe(true);
    });

    it('survives being killed before any of its steps, and the next start finishes', () => {
        // Runs the real thing in a process that kills itself at its nth change to the disk.
        const script = `
            const fs = require('node:fs');
            let left = Number(process.argv[2]);
            for (const name of ['mkdirSync', 'copyFileSync', 'linkSync', 'rmSync', 'renameSync', 'fsyncSync']) {
                const real = fs[name];
                fs[name] = (...args) => {
                    if (left-- === 0) process.kill(process.pid, 'SIGKILL');
                    return real(...args);
                };
            }
            require(process.argv[1]).applyIncoming(process.argv[3]);
        `;
        const module = require.resolve('../../vrcx-patched/src-electron/localDatabase.js');
        let step = 0;
        const survivors: unknown[] = [];
        for (; ; step++) {
            rmSync(path.join(dir, 'backups'), { recursive: true, force: true });
            for (const suffix of ['', '-wal', '-shm']) {
                rmSync(`${database}${suffix}`, { force: true });
            }
            makeCrashedDatabase(database, 'local');
            makeDatabase(incoming(), 'server');
            const run = spawnSync(process.execPath, ['-e', script, module, String(step), database]);
            if (run.status === 0) {
                break;
            }
            expect(run.signal, run.stderr.toString()).toBe('SIGKILL');
            const now = ownerOf(database);
            survivors.push(now);
            expect(['local', 'server'], `killed at step ${step}`).toContain(now);
            expect(localDatabase.hasIncoming(database)).toBe(now === 'local');
            if (now === 'local') {
                localDatabase.applyIncoming(database);
            }
            expect(ownerOf(database)).toBe('server');
            const kept = backups().filter((file) => file.endsWith('.sqlite3'));
            expect(new Set(kept.map(ownerOf)), `killed at step ${step}`).toEqual(new Set(['local']));
        }
        // Both sides of the swap were seen.
        expect(survivors[0]).toBe('local');
        expect(survivors.at(-1)).toBe('server');
        expect(step).toBeGreaterThan(5);
    });
});

describe('the start-up hook', () => {
    const interop = () => {
        const opened: unknown[] = [];
        return {
            opened,
            createdObjects: {},
            getDotNetObject: (name) => ({
                Drain() {},
                Init: () => {
                    if (name === 'SQLite') {
                        opened.push(existsSync(database) ? ownerOf(database) : null);
                    }
                }
            })
        };
    };

    it('puts the copy in place before the database is opened', () => {
        makeDatabase(database, 'local');
        makeDatabase(localDatabase.incomingPath(database), 'server');
        const native = interop();
        desktopMode.initLocalNative(native, fakeStorage({ VRCX_DesktopMode: 'local' }), dir);
        expect(native.opened).toEqual(['server']);
        expect(desktopMode.takeReturnFailure()).toBeNull();
    });

    it('goes back to headless mode, saying why, when it cannot', () => {
        makeDatabase(database, 'local');
        makeDatabase(localDatabase.incomingPath(database), 'server', '999');
        const native = interop();
        const storage = fakeStorage({ VRCX_DesktopMode: 'local' });
        desktopMode.initLocalNative(native, storage, dir);
        expect(native.opened).toEqual([]);
        expect(storage.values.get('VRCX_DesktopMode')).toBe('headless');
        expect(ownerOf(database)).toBe('local');
        expect(localDatabase.hasIncoming(database)).toBe(false);
        expect(desktopMode.takeReturnFailure()).toMatch(/newer VRCX/);
        expect(desktopMode.takeReturnFailure()).toBeNull();
    });

    it('does nothing in a second instance, which is about to quit', () => {
        makeDatabase(database, 'local');
        makeDatabase(localDatabase.incomingPath(database), 'server');
        app.requestSingleInstanceLock.mockReturnValueOnce(false);
        const native = interop();
        desktopMode.initLocalNative(native, fakeStorage({ VRCX_DesktopMode: 'local' }), dir);
        expect(native.opened).toEqual([]);
        expect(ownerOf(database)).toBe('local');
        expect(localDatabase.hasIncoming(database)).toBe(true);
    });
});

describe('the download', () => {
    let server: http.Server;
    let origin = '';
    let answer: (req: http.IncomingMessage, res: http.ServerResponse) => void;
    let copy: Buffer;
    let storage;
    let host;

    const state = () => handlers.get('vrcx-transfer-state')();
    const start = () => handlers.get('vrcx-return-with-server-data')();
    const partial = () => existsSync(localDatabase.partialPath(database));

    /** What `server/src/http/export-route.ts` sends. */
    function send(res: http.ServerResponse, body: Buffer, header: object = {}) {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        res.write('{"status":"preparing"}\n{"status":"prepar');
        const sha256 = createHash('sha256').update(body).digest('hex');
        const ready = JSON.stringify({ status: 'ready', size: body.length, sha256, schemaVersion: 18, ...header });
        res.end(Buffer.concat([Buffer.from(`ing"}\n${ready}\n`), body]));
    }

    beforeEach(async () => {
        const file = path.join(dir, 'copy.sqlite3');
        makeDatabase(file, 'server');
        copy = readFileSync(file);
        rmSync(file);
        answer = (_req, res) => send(res, copy);
        server = http.createServer((req, res) => answer(req, res));
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
        origin = `http://127.0.0.1:${(server.address() as any).port}`;
        storage = fakeStorage({ VRCX_DesktopMode: 'headless' });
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
            vrcxPath: dir
        };
        install();
    });

    function install() {
        handlers.clear();
        dialog.showMessageBox.mockClear();
        headlessTransfer.install(host, { getServerUrl: () => origin, getServerToken: () => 'tok' });
    }

    afterEach(async () => {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    });

    /** Runs a download that fails, checks nothing changed, and returns what the user is told. */
    async function failure(): Promise<string> {
        makeDatabase(database, 'local');
        expect(await start()).toEqual({ ok: true });
        await vi.waitFor(() => expect(state().phase).toBe('error'));
        expect(host.restartApp).not.toHaveBeenCalled();
        expect(storage.values.get('VRCX_DesktopMode')).toBe('headless');
        expect(ownerOf(database)).toBe('local');
        expect(partial()).toBe(false);
        expect(localDatabase.hasIncoming(database)).toBe(false);
        return state().error;
    }

    it("asks with this desktop's session, checks the copy, and restarts in local mode", async () => {
        makeDatabase(database, 'local');
        let authorization = '';
        answer = (req, res) => {
            authorization = `${req.method} ${req.url} ${req.headers.authorization}`;
            send(res, copy);
        };
        expect(await start()).toEqual({ ok: true });
        await vi.waitFor(() => expect(host.restartApp).toHaveBeenCalledOnce());
        expect(authorization).toBe('GET /api/export Bearer tok');
        expect(storage.values.get('VRCX_DesktopMode')).toBe('local');
        expect(state()).toMatchObject({ direction: 'to-local', phase: 'waiting' });
        // Nothing replaced yet: that is the next start's.
        expect(ownerOf(database)).toBe('local');
        expect(partial()).toBe(false);
        // For this user only; Windows has no such modes.
        const { mode } = statSync(localDatabase.incomingPath(database));
        expect(process.platform === 'win32' ? 0 : mode & 0o077).toBe(0);

        desktopMode.initLocalNative(
            { createdObjects: {}, getDotNetObject: () => ({ Init() {}, Drain() {} }) },
            storage,
            dir
        );
        expect(ownerOf(database)).toBe('server');
    });

    it('puts the copy beside a database in a custom place', async () => {
        const custom = path.join(dir, 'new folder', 'mine.sqlite3');
        storage.Set('VRCX_DatabaseLocation', custom);
        await start();
        await vi.waitFor(() => expect(host.restartApp).toHaveBeenCalledOnce());
        desktopMode.initLocalNative(
            { createdObjects: {}, getDotNetObject: () => ({ Init() {}, Drain() {} }) },
            storage,
            dir
        );
        expect(ownerOf(custom)).toBe('server');
        expect(existsSync(database)).toBe(false);
    });

    it('changes nothing when the copy is not what the server made', async () => {
        answer = (_req, res) => send(res, copy, { sha256: '0'.repeat(64) });
        expect(await failure()).toMatch(/did not arrive complete/);
    });

    it('stops a server that sends more than it announced, before it fills the disk', async () => {
        let hungUp = false;
        answer = (_req, res) => {
            res.writeHead(200);
            res.write('{"status":"ready","size":4096,"sha256":"0","schemaVersion":18}\n');
            const flood = setInterval(() => res.write(Buffer.alloc(4096)), 1);
            res.once('close', () => {
                clearInterval(flood);
                hungUp = true;
            });
        };
        expect(await failure()).toMatch(/more data than it announced/);
        await vi.waitFor(() => expect(hungUp).toBe(true));
    });

    it('refuses a copy announced as empty', async () => {
        answer = (_req, res) => send(res, Buffer.alloc(0));
        expect(await failure()).toMatch(/does not understand/);
    });

    it('changes nothing when the copy is cut short', async () => {
        answer = (_req, res) => send(res, copy.subarray(0, 4096), { size: copy.length });
        expect(await failure()).toMatch(/did not arrive complete/);
    });

    it('changes nothing when the connection breaks half-way', async () => {
        answer = (_req, res) => {
            res.writeHead(200);
            res.write(`{"status":"ready","size":${copy.length},"sha256":"0","schemaVersion":18}\n`);
            res.write(copy.subarray(0, 4096), () => res.destroy());
        };
        expect(await failure()).toMatch(/.+/);
    });

    it('changes nothing when the copy is no database, or one from a newer VRCX', async () => {
        answer = (_req, res) => send(res, Buffer.from('x'.repeat(5000)));
        expect(await failure()).toMatch(/damaged/);
        rmSync(database);
        const file = path.join(dir, 'newer.sqlite3');
        makeDatabase(file, 'server', '999');
        answer = (_req, res) => send(res, readFileSync(file));
        expect(await failure()).toMatch(/Update this app first/);
    });

    it('says what to do about a server without the route, and one that refuses', async () => {
        const json = (status: number, error: string) => (_req, res) => {
            res.writeHead(status, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error }));
        };
        answer = json(404, 'Not found');
        expect(await failure()).toMatch(/too old.*Update the server/);
        rmSync(database);
        answer = json(401, 'Not authenticated');
        expect(await failure()).toMatch(/Sign in to it again/);
        rmSync(database);
        answer = json(409, 'Another copy of the database is being made.');
        expect(await failure()).toMatch(/Another copy/);
        rmSync(database);
        answer = (_req, res) => res.writeHead(502).end('<html>Bad gateway</html>');
        expect(await failure()).toMatch(/answered 502/);
        rmSync(database);
        answer = (_req, res) => res.writeHead(200).end('{"status":"error","error":"the disk is full"}\n');
        expect(await failure()).toMatch(/the disk is full/);
        rmSync(database);
        answer = (_req, res) => res.writeHead(200).end('<html>Sign in to the network\n</html>');
        expect(await failure()).toMatch(/does not understand/);
    });

    it('checks for room before it writes the copy', async () => {
        vi.spyOn(fs, 'statfsSync').mockReturnValue({ bavail: 1, bsize: 1 });
        expect(await failure()).toMatch(/free disk space on this computer/);
    });

    it('stops when cancelled, and goes back to the app', async () => {
        makeDatabase(database, 'local');
        let hungUp = false;
        answer = (req, res) => {
            res.writeHead(200);
            res.write('{"status":"preparing"}\n');
            req.on('close', () => (hungUp = true));
        };
        await start();
        expect(await start()).toMatchObject({ ok: false });
        await vi.waitFor(() => expect(partial()).toBe(true));
        handlers.get('vrcx-return-cancel')();
        expect(host.loadRealApp).toHaveBeenCalledOnce();
        await vi.waitFor(() => expect(partial()).toBe(false));
        await vi.waitFor(() => expect(hungUp).toBe(true));
        expect(state()).toMatchObject({ phase: 'idle', error: null });
        expect(storage.values.get('VRCX_DesktopMode')).toBe('headless');

        // And it can be started again.
        answer = (_req, res) => send(res, copy);
        await start();
        await vi.waitFor(() => expect(host.restartApp).toHaveBeenCalledOnce());
    });

    it('goes back without the data, dropping a copy that was not used', async () => {
        makeDatabase(database, 'local');
        makeDatabase(localDatabase.incomingPath(database), 'server');
        expect(handlers.get('vrcx-return-info')()).toMatchObject({ exists: true, modified: expect.any(String) });
        expect(handlers.get('vrcx-return-keep-local')()).toEqual({ ok: true });
        expect(storage.values.get('VRCX_DesktopMode')).toBe('local');
        expect(host.restartApp).toHaveBeenCalledOnce();
        desktopMode.initLocalNative(
            { createdObjects: {}, getDotNetObject: () => ({ Init() {}, Drain() {} }) },
            storage,
            dir
        );
        expect(ownerOf(database)).toBe('local');

        // Already there: neither way applies any more.
        expect(await start()).toMatchObject({ ok: false });
        expect(handlers.get('vrcx-return-keep-local')()).toMatchObject({ ok: false });
    });

    it('says there is no database when there is none', () => {
        expect(handlers.get('vrcx-return-info')()).toEqual({ exists: false, modified: null });
    });

    it('removes a download the app was killed in, when it starts in headless mode', async () => {
        writeFileSync(localDatabase.partialPath(database), 'half');
        makeDatabase(localDatabase.incomingPath(database), 'server');
        install();
        await vi.waitFor(() => expect(partial()).toBe(false));
        expect(localDatabase.hasIncoming(database)).toBe(false);
        expect(dialog.showMessageBox).not.toHaveBeenCalled();
    });

    it('tells the user when the last start could not put the copy in place', async () => {
        makeDatabase(database, 'local');
        writeFileSync(`${database}.tmp`, 'damaged');
        renameSync(`${database}.tmp`, localDatabase.incomingPath(database));
        storage.Set('VRCX_DesktopMode', 'local');
        desktopMode.initLocalNative(
            { createdObjects: {}, getDotNetObject: () => ({ Init() {}, Drain() {} }) },
            storage,
            dir
        );
        install();
        await vi.waitFor(() => expect(dialog.showMessageBox).toHaveBeenCalledOnce());
        expect(dialog.showMessageBox.mock.calls[0]).toMatchObject([{ detail: expect.stringMatching(/damaged/) }]);
    });
});

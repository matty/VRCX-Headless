/**
 * A desktop's data to a server and back, through the real `serve` and the
 * main process's own code for both ways: nothing is lost on the way, the
 * server's secrets and VRChat session stay where they are, and the way to the
 * server is open again afterwards.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import {
    nextLoginCode,
    prepareTemplateDatabase,
    restartServer,
    startFakeVRChat,
    startServer,
    makeScratchDir,
    type FakeVRChat,
    type ServerUnderTest,
    type Template
} from './harness/index.ts';

// CommonJS, loaded by the Electron main process.
const require = createRequire(import.meta.url);
const handlers: Map<string, (...args: any[]) => any> = new Map();
require.cache[require.resolve('electron')] = {
    id: 'electron',
    filename: 'electron',
    loaded: true,
    exports: {
        app: {
            whenReady: () => Promise.resolve(),
            hasSingleInstanceLock: () => true,
            requestSingleInstanceLock: () => true
        },
        dialog: {},
        ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) }
    }
} as any;
const desktopMode = require('../../vrcx-patched/src-electron/desktopMode.js');
const headlessTransfer = require('../../vrcx-patched/src-electron/headlessTransfer.js');

const FRIEND = 'usr_00000000-0000-4000-8000-00000000beef';

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;
const desktop = makeScratchDir('vrcx-return-desktop-');
const databasePath = path.join(desktop.dataDir, 'VRCX.sqlite3');

beforeAll(async () => {
    fake = await startFakeVRChat();
    template = await prepareTemplateDatabase(fake);
    server = await startServer({ template });
});

afterAll(async () => {
    await server?.stop();
    server?.scratch.remove();
    template?.scratch.remove();
    desktop.remove();
    await fake?.close();
});

function open(file: string) {
    return new DatabaseSync(file, { timeout: 5000 });
}

function worldsIn(file: string): unknown[] {
    const db = open(file);
    try {
        return db
            .prepare('SELECT world_name FROM gamelog_location ORDER BY created_at')
            .all()
            .map((row) => row.world_name);
    } finally {
        db.close();
    }
}

function visit(file: string, at: string, world: string) {
    const db = open(file);
    try {
        db.prepare(
            'INSERT INTO gamelog_location (created_at, location, world_id, world_name, time, group_name) VALUES (?, ?, ?, ?, 0, ?)'
        ).run(at, 'wrld_x:1', 'wrld_x', world, '');
    } finally {
        db.close();
    }
}

const configKeys = (file: string) => {
    const db = open(file);
    try {
        return db
            .prepare('SELECT key FROM configs')
            .all()
            .map((row) => String(row.key));
    } finally {
        db.close();
    }
};

async function signIn(): Promise<string> {
    const response = await fetch(`${server.origin}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: nextLoginCode(server) })
    });
    return (await response.json()).token;
}

it('brings the data back with nothing lost, and can take it to the server again', async () => {
    const values = new Map([['VRCX_DesktopMode', 'headless']]);
    const storage = {
        Get: (key: string) => values.get(key) ?? '',
        Set: (key: string, value: string) => values.set(key, value),
        Save() {}
    };
    const token = await signIn();
    const restartApp = vi.fn();
    headlessTransfer.install(
        {
            getMainWindow: () => ({ isDestroyed: () => false, webContents: { send() {} }, loadFile() {} }),
            getVRCXStorage: () => storage,
            loadRealApp() {},
            restartApp,
            rootDir: desktop.dir,
            vrcxPath: desktop.dataDir,
            // What .NET's SQLite does with the transfer's one statement.
            callDotNetMethodChecked: async (className: string, _method: string, args: any[]) => {
                if (className === 'SQLite') {
                    const db = open(databasePath);
                    db.exec(args[0]);
                    db.close();
                }
            }
        },
        {
            getServerUrl: () => server.origin,
            getServerToken: () => token,
            requestLoginToken: async () => ({ ok: true, url: server.origin, token }),
            loadServers() {},
            upsertServer() {}
        }
    );
    const moved = async () => {
        await vi.waitFor(() => expect(handlers.get('vrcx-transfer-state')().phase).toMatch(/waiting|error/), 60_000);
        expect(handlers.get('vrcx-transfer-state')()).toMatchObject({ phase: 'waiting', error: null });
    };

    // While the server runs, as its own writer would.
    visit(server.scratch.databasePath, '2026-01-01T00:00:00.000Z', 'Seen by the server');
    const serverKeys = configKeys(server.scratch.databasePath);
    expect(serverKeys).toEqual(expect.arrayContaining(['config:vrcx_serversessionsecret', 'config:savedcredentials']));

    expect(await handlers.get('vrcx-return-with-server-data')()).toEqual({ ok: true });
    await moved();
    const opened = vi.fn();
    desktopMode.initLocalNative(
        { createdObjects: {}, getDotNetObject: () => ({ Init: opened, Drain() {} }) },
        storage,
        desktop.dataDir
    );
    expect(opened).toHaveBeenCalledTimes(2);
    expect(worldsIn(databasePath)).toEqual(['Seen by the server']);
    const localKeys = configKeys(databasePath);
    expect(localKeys.filter((key) => /vrcx_server|savedcredentials/.test(key))).toEqual([]);
    expect(localKeys).toContain('config:lastuserloggedin');
    const feedTable = open(databasePath);
    expect(feedTable.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name LIKE '%_feed_gps'").get().n).toBe(1);
    feedTable.close();

    // The server is as it was, and still serves.
    expect(configKeys(server.scratch.databasePath).filter((key) => serverKeys.includes(key))).toHaveLength(
        serverKeys.length
    );
    expect((await fetch(`${server.origin}/api/health`, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(
        200
    );

    // Some time later, local mode has recorded more, and moves to the server again.
    visit(databasePath, '2026-01-02T00:00:00.000Z', `Seen locally with ${FRIEND}`);
    expect(await handlers.get('vrcx-mode-transfer')({}, server.origin, '123456')).toEqual({ ok: true });
    await moved();
    expect(values.get('VRCX_DesktopMode')).toBe('headless');
    server = await restartServer(server);
    expect(worldsIn(server.scratch.databasePath)).toEqual(['Seen by the server', `Seen locally with ${FRIEND}`]);
    // The server kept its own secrets, so this desktop is still signed in to it.
    const refresh = await fetch(`${server.origin}/api/session/refresh`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
    });
    expect(refresh.status).toBe(200);
});

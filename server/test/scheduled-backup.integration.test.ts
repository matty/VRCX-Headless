/**
 * The scheduled backups through the real `serve`: a client turns them on, a
 * restorable backup appears with no restart, every client hears of it, and a
 * restart neither loses nor repeats one.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';

import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import {
    CLOCK_CONTROL,
    connect,
    passTime,
    prepareTemplateDatabase,
    restartServer,
    startFakeVRChat,
    startServer,
    type FakeVRChat,
    type ServerUnderTest,
    type Template
} from './harness/index.ts';

const MINUTE = 60_000;
const STATUS = 'VRCXHeadless_scheduledBackupStatus';

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;
let resetClock = () => {};

const folder = () => path.join(server.scratch.dataDir, 'backups');
const backups = () => (existsSync(folder()) ? readdirSync(folder()).toSorted() : []);

async function pass(ms: number) {
    resetClock = await passTime(server, ms);
}

beforeAll(async () => {
    fake = await startFakeVRChat();
    template = await prepareTemplateDatabase(fake);
    server = await startServer({ template, preloads: [CLOCK_CONTROL] });
});

afterEach(() => resetClock());

afterAll(async () => {
    await server?.stop();
    server?.scratch.remove();
    template?.scratch.remove();
    await fake?.close();
});

it('makes a restorable backup once a client turns it on, and tells the others', async () => {
    const client = await connect(server);
    const other = await connect(server);
    const messages = await other.connectSync({ client: 'another-client' });
    await pass(MINUTE);
    expect(backups()).toEqual([]);

    await client.rpc('config', 'setString', ['a_marker', 'in the backup']);
    // A client cannot say how the backups went.
    await client.rpc('config', 'setString', [STATUS, '{"lastAt":1}']);
    expect(await client.rpc('config', 'getString', [STATUS, 'unset'])).toMatchObject({ value: 'unset' });
    // Out of range, so the server keeps to its default, a day.
    await client.rpc('config', 'setInt', ['VRCXHeadless_scheduledBackupHours', 0]);
    await client.rpc('config', 'setInt', ['VRCXHeadless_scheduledBackupKeep', 1]);
    await client.rpc('config', 'setBool', ['VRCXHeadless_scheduledBackups', true]);
    await pass(MINUTE);
    await vi.waitFor(() => expect(backups()).toEqual([expect.stringMatching(/Z-scheduled\.sqlite3\.gz$/)]), 30_000);
    const [first] = backups();

    const restored = path.join(server.scratch.dir, 'restored.sqlite3');
    writeFileSync(restored, gunzipSync(readFileSync(path.join(folder(), first))));
    const db = new DatabaseSync(restored, { readOnly: true });
    expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
    expect(db.prepare("SELECT value FROM configs WHERE key LIKE '%a_marker'").get()).toEqual({
        value: 'in the backup'
    });
    expect(db.prepare('SELECT COUNT(*) AS n FROM rpc_request').get()).toEqual({ n: 0 });
    db.close();

    const reported = await vi.waitFor(() => {
        const found = messages.frames.find((frame) => frame.t === 'config' && frame.key === STATUS);
        expect(found).toBeDefined();
        return found;
    }, 30_000);
    expect(JSON.parse(reported.value)).toEqual({ lastAt: expect.any(Number), failedAt: null, noSpace: false });

    // Not due again for a day, a restart included.
    await pass(MINUTE);
    server = await restartServer(server, { preloads: [CLOCK_CONTROL] });
    await pass(2 * MINUTE);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(backups()).toEqual([first]);

    // Due while it was down: made at the first look, and the one above the number to keep goes.
    await pass(24 * 60 * MINUTE);
    await vi.waitFor(() => {
        expect(backups()).toHaveLength(1);
        expect(backups()[0]).toMatch(/Z-scheduled\.sqlite3\.gz$/);
        expect(backups()[0]).not.toBe(first);
    }, 30_000);
    expect(server.logs()).not.toMatch(/backup failed/i);
});

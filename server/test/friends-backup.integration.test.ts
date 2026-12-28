/**
 * With `VRCX_FRIENDS_BACKUPS` set, `serve` writes the friends list once it has loaded, as a real start does:
 * sign-in restored from the stored session, the list fetched from VRChat.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { afterAll, beforeAll, expect, onTestFinished, test, vi } from 'vitest';

import { friendsBackupDirectoryFor } from '../src/features/friends-backup.ts';
import { fakeFriend } from './harness/fake-vrchat.ts';
import {
    CLOCK_CONTROL,
    passTime,
    prepareTemplateDatabase,
    startFakeVRChat,
    startServer,
    type FakeVRChat,
    type ServerUnderTest,
    type Template
} from './harness/index.ts';

const FRIENDS = Array.from({ length: 150 }, (_, i) => fakeFriend(100 + i));

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;

beforeAll(async () => {
    fake = await startFakeVRChat({ friends: FRIENDS });
    template = await prepareTemplateDatabase(fake);
    server = await startServer({ template, preloads: [CLOCK_CONTROL], env: { VRCX_FRIENDS_BACKUPS: '30' } });
});

afterAll(async () => {
    await server?.stop();
    server?.scratch.remove();
    template?.scratch.remove();
    await fake?.close();
});

test('writes the friends VRChat answered', async () => {
    const directory = friendsBackupDirectoryFor(server.scratch.databasePath);
    // Two ticks: one sees the list loaded, the next writes it.
    const resetClock = await passTime(server, 61_000);
    onTestFinished(resetClock);
    await passTime(server, 61_000);
    const [name] = await vi.waitFor(
        () => {
            const names = readdirSync(directory).filter((file) => file.endsWith('.csv'));
            expect(names).toHaveLength(1);
            return names;
        },
        { timeout: 20_000, interval: 100 }
    );
    const lines = readFileSync(path.join(directory, name), 'utf8').trimEnd().split('\r\n');
    expect(name).toMatch(/^friends_usr_[\w-]+_\d{4}-\d{2}-\d{2}_150\.csv$/);
    expect(new Set(lines.slice(1).map((line) => line.split(',')[0]))).toEqual(new Set(FRIENDS.map(({ id }) => id)));
});

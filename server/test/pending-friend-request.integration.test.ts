/**
 * An ignored friend request, which VRChat goes on listing as hidden, is
 * logged once in the friend log, however often the server starts: nothing
 * the server remembers survives a restart but the database. Rows an older
 * version stored twice stay as they are.
 */
import { DatabaseSync } from 'node:sqlite';

import { afterAll, beforeAll, expect, it } from 'vitest';

import {
    prepareTemplateDatabase,
    restartServer,
    startFakeVRChat,
    startServer,
    userPrefixOf,
    waitFor,
    type FakeVRChat,
    type ServerUnderTest,
    type Template
} from './harness/index.ts';

const HIDDEN = [1, 2].map((n) => ({
    id: `frq_${n}`,
    type: 'friendRequest',
    senderUserId: `usr_00000000-0000-4000-9000-00000000000${n}`,
    senderUsername: `Stranger ${n}`,
    message: '',
    details: {},
    seen: true,
    created_at: `2026-11-0${n}T10:00:00.000Z`
}));

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;

beforeAll(async () => {
    fake = await startFakeVRChat({
        routes: {
            'GET /auth/user/notifications': (request) => ({
                body: request.query.hidden === 'true' && !Number(request.query.offset ?? 0) ? HIDDEN : []
            })
        }
    });
    template = await prepareTemplateDatabase(fake);
});

afterAll(async () => {
    await server?.stop();
    server?.scratch.remove();
    template?.scratch.remove();
    await fake?.close();
});

const table = () => `${userPrefixOf(fake.account.id)}_friend_log_history`;

function imports(): { id: number; user_id: string; created_at: string }[] {
    const db = new DatabaseSync(server.scratch.databasePath, { readOnly: true });
    try {
        return db
            .prepare(
                `SELECT id, user_id, created_at FROM ${table()} WHERE type = 'PendingFriendRequestImport' ORDER BY id`
            )
            .all() as any;
    } finally {
        db.close();
    }
}

/** Waits until the server has read the hidden requests after `mark` and had time to store them. */
async function afterRefresh(mark: number) {
    await waitFor(() => fake.requests.slice(mark).some((r) => r.query.hidden === 'true'), 120_000);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
}

it('stores each ignored request once across restarts, and leaves rows already stored twice alone', async () => {
    let mark = fake.requests.length;
    server = await startServer({ template });
    await afterRefresh(mark);
    expect(imports().map((row) => row.user_id)).toEqual(HIDDEN.map((request) => request.senderUserId));

    const db = new DatabaseSync(server.scratch.databasePath);
    try {
        db.exec('PRAGMA busy_timeout = 5000');
        db.exec(
            `INSERT INTO ${table()} (created_at, type, user_id, display_name) ` +
                `SELECT created_at, type, user_id, display_name FROM ${table()} WHERE user_id = '${HIDDEN[0].senderUserId}'`
        );
    } finally {
        db.close();
    }
    const stored = imports();
    expect(stored).toHaveLength(3);

    for (let restart = 0; restart < 2; restart++) {
        mark = fake.requests.length;
        server = await restartServer(server);
        await afterRefresh(mark);
        expect(imports()).toEqual(stored);
    }
});

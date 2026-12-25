/**
 * The indexes the server adds (`server/src/db/read-indexes.ts`), the reads
 * they are for, and the bounded instance activity read.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { migrate, openDatabase } from '../src/db/database.ts';
import { ShutdownError } from '../src/db/gateway.ts';
import { createReadIndexes, installReadIndexes, READ_INDEXES, readIndexName } from '../src/db/read-indexes.ts';
import { log } from '../src/log.ts';
import { recordStatementScopes } from './helpers/statement-scopes.ts';
import { gameLog } from '../../vrcx-patched/src/services/database/gameLog.js';

const USER_ID = 'usr_12345678-1234-1234-1234-123456789abc';

describe('read indexes', () => {
    let dir: string;
    let handle: Awaited<ReturnType<typeof openDatabase>>;
    let prefix: string;

    beforeAll(async () => {
        dir = mkdtempSync(path.join(tmpdir(), 'vrcx-headless-read-indexes-'));
        handle = await openDatabase({ databasePath: path.join(dir, 'VRCX.sqlite3'), create: true });
        await migrate(handle, { userId: USER_ID });
        prefix = handle.dbVars.userPrefix;
    });

    afterAll(async () => {
        await handle?.close();
        rmSync(dir, { recursive: true, force: true });
    });

    const names = () =>
        handle.sqlite
            .Execute("SELECT name FROM sqlite_schema WHERE type = 'index' AND name LIKE 'vrcxh%'")
            .map((row) => String(row[0]))
            .toSorted();
    const plan = (sql: string) =>
        handle.sqlite
            .Execute(`EXPLAIN QUERY PLAN ${sql}`)
            .map((row) => String(row[3]))
            .join('\n');

    it('are created by a login, and creating them again changes nothing', async () => {
        const expected = READ_INDEXES.map(([table, suffix]) => readIndexName(prefix, table, suffix)).toSorted();
        await vi.waitFor(() => expect(names()).toEqual(expected));
        await createReadIndexes(prefix);
        expect(names()).toEqual(expected);
    });

    it('replace the ones an earlier version defined differently, and drop those it no longer has', async () => {
        const schema = () =>
            handle.sqlite.Execute("SELECT name, sql FROM sqlite_schema WHERE name LIKE 'vrcxh%' ORDER BY name");
        const before = schema();
        const search = readIndexName(prefix, 'feed_gps', 'search');
        const other = 'vrcxh_usrother_feed_gps_search_idx';
        handle.sqlite.ExecuteNonQuery(`DROP INDEX ${search}`);
        handle.sqlite.ExecuteNonQuery(`CREATE INDEX ${search} ON ${prefix}_feed_gps (created_at, location)`);
        handle.sqlite.ExecuteNonQuery(
            `CREATE INDEX ${readIndexName(prefix, 'feed_online_offline', 'user_id')} ON ${prefix}_feed_online_offline (user_id)`
        );
        // Another account's are left for that account's own sign-in.
        handle.sqlite.ExecuteNonQuery(`CREATE INDEX ${other} ON ${prefix}_feed_gps (id)`);
        await createReadIndexes(prefix);
        expect(schema().filter(([name]) => name !== other)).toEqual(before);
        expect(names()).toContain(other);
        handle.sqlite.ExecuteNonQuery(`DROP INDEX ${other}`);
    });

    it("look up a friend's newest online/offline row in upstream's own index", () => {
        expect(
            plan(
                `SELECT id FROM ${prefix}_feed_online_offline WHERE user_id = 'a' ORDER BY created_at DESC, id DESC LIMIT 1`
            )
        ).toContain('_feed_online_offline_user_created_idx (user_id=?)');
    });

    it('serve a lookup by user and the search, but not a GROUP BY over the whole table', () => {
        const byUser = readIndexName(prefix, 'feed_gps', 'user_id');
        const search = readIndexName(prefix, 'feed_gps', 'search');
        const table = `${prefix}_feed_gps`;
        expect(plan(`SELECT * FROM ${table} WHERE user_id IN ('a', 'b') ORDER BY id DESC LIMIT 5`)).toContain(byUser);
        expect(
            plan(`SELECT * FROM ${table} WHERE display_name LIKE '%a%' ORDER BY created_at DESC, id DESC`)
        ).toContain(search);
        expect(plan(`SELECT user_id, COUNT(*) FROM ${table} WHERE time > 1 GROUP BY user_id`)).not.toContain(byUser);
    });

    it('finds the newest feed rows per friend', async () => {
        const insertGps = (user: string, at: string, location: string) =>
            handle.sqlite.ExecuteNonQuery(
                `INSERT INTO ${prefix}_feed_gps (created_at, user_id, display_name, location) VALUES (@at, @user, 'x', @location)`,
                { '@at': at, '@user': user, '@location': location }
            );
        const insertOnline = (user: string, at: string, type: string, location: string) =>
            handle.sqlite.ExecuteNonQuery(
                `INSERT INTO ${prefix}_feed_online_offline (created_at, user_id, display_name, type, location) VALUES (@at, @user, 'x', @type, @location)`,
                { '@at': at, '@user': user, '@type': type, '@location': location }
            );
        insertGps('usr_a', '2026-01-01T00:00:00.000Z', 'wrld_1:1');
        insertGps('usr_a', '2026-01-03T00:00:00.000Z', 'wrld_2:1');
        insertOnline('usr_a', '2026-01-02T00:00:00.000Z', 'Online', 'wrld_3:1');
        insertOnline('usr_b', '2026-01-02T00:00:00.000Z', 'Online', 'wrld_4:1');
        insertGps('usr_b', '2026-01-01T00:00:00.000Z', 'wrld_5:1');
        insertOnline('usr_c', '2026-01-01T00:00:00.000Z', 'Online', 'wrld_6:1');
        insertOnline('usr_c', '2026-01-02T00:00:00.000Z', 'Offline', '');
        const ids = ['usr_a', 'usr_b', 'usr_c', 'usr_none', 'usr_a'];
        expect(await handle.database.getLatestLocationForUsers(ids)).toEqual(
            new Map([
                ['usr_a', { location: 'wrld_2:1', created_at: '2026-01-03T00:00:00.000Z' }],
                ['usr_b', { location: 'wrld_4:1', created_at: '2026-01-02T00:00:00.000Z' }]
            ])
        );
        expect(await handle.database.getLatestOnlineOfflineForUsers(ids)).toEqual(
            new Map([
                ['usr_a', { type: 'Online', created_at: '2026-01-02T00:00:00.000Z' }],
                ['usr_b', { type: 'Online', created_at: '2026-01-02T00:00:00.000Z' }],
                ['usr_c', { type: 'Offline', created_at: '2026-01-02T00:00:00.000Z' }]
            ])
        );
    });

    it('finds them in a database without the server indexes, reading no table once per friend', async () => {
        const ids = ['usr_a', 'usr_b', 'usr_c', 'usr_none'];
        const read = async () => [
            await handle.database.getLatestLocationForUsers(ids),
            await handle.database.getLatestOnlineOfflineForUsers(ids)
        ];
        const indexed = await read();
        // The desktop's local mode, and the server until its first sign-in has built them.
        for (const name of names()) {
            handle.sqlite.ExecuteNonQuery(`DROP INDEX ${name}`);
        }
        const recorded = recordStatementScopes();
        try {
            expect(await read()).toEqual(indexed);
        } finally {
            recorded.restore();
        }
        const statements = recorded.statements.filter(({ sql }) => sql.includes('@userIds'));
        expect(statements).toHaveLength(2);
        for (const { sql } of statements) {
            const steps = new Map(
                handle.sqlite
                    .Execute(`EXPLAIN QUERY PLAN ${sql}`)
                    .map((row) => [row[0], { parent: row[1], text: row[3] }])
            );
            for (const step of steps.values()) {
                if (!/^SCAN .*_feed_/.test(step.text)) {
                    continue;
                }
                for (let above = steps.get(step.parent); above; above = steps.get(above.parent)) {
                    expect(above.text, sql).not.toContain('CORRELATED');
                }
            }
        }
        await createReadIndexes(prefix);
    });

    it("answers the instance activity of a day as upstream's own function does", async () => {
        const HOUR = 3_600_000;
        const rows: [string, string, string, number | null, string][] = [
            ['2026-02-01T23:00:00.000Z', 'OnPlayerLeft', 'before', HOUR, 'wrld_1:1'],
            ['2026-02-02T01:00:00.000Z', 'OnPlayerLeft', 'across the start', 2 * HOUR, 'wrld_1:1'],
            ['2026-02-02T12:00:00.000Z', 'OnPlayerLeft', 'inside', HOUR, 'wrld_1:1'],
            ['2026-02-02T12:00:01.000Z', 'OnPlayerLeft', 'no time', null, 'wrld_1:2'],
            ['2026-02-02T12:00:02.000Z', 'OnPlayerJoined', 'a join', 0, 'wrld_1:1'],
            ['2026-02-02T12:00:03.000Z', 'OnPlayerLeft', 'travelling', HOUR, 'traveling'],
            ['2026-02-04T01:00:00.000Z', 'OnPlayerLeft', 'left days later', 30 * HOUR, 'wrld_1:3'],
            ['2026-02-04T02:00:00.000Z', 'OnPlayerLeft', 'after', HOUR, 'wrld_1:1'],
            // Upstream's arithmetic has no answer for a negative time, so it does not match either.
            ['2026-02-01T23:30:00.000Z', 'OnPlayerLeft', 'clock set back', -HOUR, 'wrld_1:4'],
            // The join time is compared without its milliseconds.
            ['2026-02-01T23:59:59.600Z', 'OnPlayerLeft', 'just before', 100, 'wrld_1:5']
        ];
        for (const [at, type, name, time, location] of rows) {
            handle.sqlite.ExecuteNonQuery(
                'INSERT INTO gamelog_join_leave (created_at, type, display_name, location, user_id, time) VALUES (@at, @type, @name, @location, @user, @time)',
                { '@at': at, '@type': type, '@name': name, '@location': location, '@user': USER_ID, '@time': time }
            );
        }
        const day = ['2026-02-02T00:00:00.000Z', '2026-02-02T23:59:59.000Z'] as const;
        const upstream = await gameLog.getInstanceActivity(...day);
        expect(upstream.currentUserData.map((row) => row.display_name)).toEqual([
            'across the start',
            'inside',
            'no time',
            'left days later'
        ]);
        expect(await handle.database.getInstanceActivity(...day)).toEqual(upstream);
    });
});

describe('a failed index creation', () => {
    const savedSQLite = globalThis.SQLite;
    const login = async (failure: Error) => {
        const refuse = async () => {
            throw failure;
        };
        globalThis.SQLite = { Execute: refuse, ExecuteJson: refuse, ExecuteNonQuery: refuse, ExecuteInsert: refuse };
        const database = { initUserTables: async () => 'done' } as Record<string, Function>;
        installReadIndexes(database, { userPrefix: 'usrtest' });
        // The login itself goes on either way.
        expect(await database.initUserTables('usr_test')).toBe('done');
    };

    it('is logged as a warning, or at debug when shutdown cut it short', async () => {
        const warn = vi.spyOn(log, 'warn').mockImplementation(() => {});
        const debug = vi.spyOn(log, 'debug').mockImplementation(() => {});
        try {
            await login(new ShutdownError());
            await vi.waitFor(() => expect(debug).toHaveBeenCalledWith(expect.stringContaining('stopped by shutdown')));
            expect(warn).not.toHaveBeenCalled();
            await login(new Error('disk full'));
            await vi.waitFor(() => expect(warn).toHaveBeenCalledWith('Read index creation failed: disk full'));
        } finally {
            globalThis.SQLite = savedSQLite;
            vi.restoreAllMocks();
        }
    });
});

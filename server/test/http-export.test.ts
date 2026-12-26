/**
 * `GET /api/export` (server/src/http/export-route.ts, db/export.ts) over real
 * HTTP: who may ask, what the copy holds and leaves out, one at a time, and
 * nothing left on the disk however a request ends.
 */
import { createHash } from 'node:crypto';
import http from 'node:http';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApiKey } from '../src/api-keys.ts';
import {
    EXPORT_DROPPED_CONFIG_KEYS,
    EXPORT_DROPPED_TABLES,
    EXPORT_KEPT_TABLES,
    removeLeftoverExports,
    startExport
} from '../src/db/export.ts';
import { configRowKey } from '../src/db/import.ts';
import { signedInServer } from './device/fixtures.ts';

const disk = vi.hoisted(() => ({ full: false }));
vi.mock('node:fs', async (importOriginal) => {
    const fs = await importOriginal<typeof import('node:fs')>();
    return {
        ...fs,
        statfsSync: (target: string) => (disk.full ? { bavail: 1, bsize: 1 } : fs.statfsSync(target))
    };
});

const SERVER_SRC = path.resolve(import.meta.dirname, '../src');

let app: Awaited<ReturnType<typeof signedInServer>>;
let directory: string;

/** Marks no part of the copy may contain, one per thing left out. Long, so SQLite puts some on overflow pages. */
const secrets = new Map<string, string>();
function secret(name: string): string {
    const value = `SECRET-${name}-`.padEnd(9000, 'x');
    secrets.set(name, `SECRET-${name}-`);
    return value;
}

const folders = () => readdirSync(directory).filter((name) => name.includes('.export-'));
const bearer = () => ({ Authorization: `Bearer ${app.token}` });
const get = (headers: Record<string, string> = bearer()) => fetch(`${app.origin}/api/export`, { headers });

/** Splits the answer into its lines and the bytes after the `ready` one. */
function parse(body: Buffer) {
    const lines: any[] = [];
    let at = 0;
    while (at < body.length) {
        const end = body.indexOf('\n', at);
        const line = JSON.parse(body.subarray(at, end).toString());
        lines.push(line);
        at = end + 1;
        if (line.status !== 'preparing') {
            break;
        }
    }
    return { lines, last: lines.at(-1), file: body.subarray(at) };
}

async function download() {
    const response = await get();
    expect(response.status).toBe(200);
    return parse(Buffer.from(await response.arrayBuffer()));
}

beforeAll(async () => {
    app = await signedInServer({ apiEnabled: true });
    directory = path.dirname(app.handle.databasePath);
    const { sql } = app.handle;
    for (const [table, columns] of Object.entries({
        cookies: '`key` TEXT PRIMARY KEY, `value` TEXT',
        revoked_session: 'jti TEXT PRIMARY KEY, exp INTEGER',
        rpc_request: '`id` TEXT PRIMARY KEY, `digest` TEXT, `reply` TEXT',
        device: '`id` TEXT PRIMARY KEY, `name` TEXT'
    })) {
        await sql.ExecuteNonQuery(`CREATE TABLE IF NOT EXISTS ${table} (${columns})`);
    }
    const put = (key: string, value: string) =>
        sql.ExecuteNonQuery('INSERT OR REPLACE INTO configs (`key`, `value`) VALUES (@key, @value)', {
            '@key': configRowKey(key),
            '@value': value
        });
    // The secrets in use stay as they are; the tests need the session. Their own values are searched for below.
    for (const key of EXPORT_DROPPED_CONFIG_KEYS.filter((name) => !name.startsWith('VRCX_Server'))) {
        await put(key, secret(key));
    }
    await createApiKey(app.handle, { name: 'SECRET-apikey-', scopes: ['profile:read'] });
    secrets.set('apikey', 'SECRET-apikey-');
    await sql.ExecuteNonQuery('INSERT OR REPLACE INTO cookies (`key`, `value`) VALUES (@key, @value)', {
        '@key': 'default',
        '@value': secret('cookies')
    });
    await sql.ExecuteNonQuery('INSERT INTO revoked_session (jti, exp) VALUES (@jti, 9999999999)', {
        '@jti': secret('revoked')
    });
    await sql.ExecuteNonQuery('INSERT INTO rpc_request (`id`, `reply`) VALUES (@id, @reply)', {
        '@id': 'r1',
        '@reply': secret('reply')
    });
    // Freed in the server's own database, where secure_delete is off.
    await put('gone', secret('freed'));
    await sql.ExecuteNonQuery("DELETE FROM configs WHERE `key` = 'config:gone'");
    await put('VRCX_databaseVersion', '18');
    await put('VRCX_ThemeMode', 'KEPT-setting');
    for (const row of await sql.Execute("SELECT `key`, `value` FROM configs WHERE `key` LIKE 'config:vrcx_server%'")) {
        secrets.set(String(row[0]), String(row[1]));
    }
});

afterAll(async () => {
    await app.close();
});

describe('who may ask', () => {
    it('refuses the browser cookie, a stranger and an external API key', async () => {
        expect((await get({ Cookie: app.cookie })).status).toBe(403);
        expect((await get({})).status).toBe(401);
        expect((await get({ Authorization: 'Bearer nonsense' })).status).toBe(401);
        const { key } = await createApiKey(app.handle, { name: 'tool', scopes: ['profile:read'] });
        expect((await get({ Authorization: `Bearer ${key}` })).status).toBe(401);
        expect((await get({ 'X-Api-Key': key })).status).toBe(401);
        expect(folders()).toEqual([]);
    });
});

describe('the copy', () => {
    it('arrives whole, matches its size and checksum, and opens as a database with the data in it', async () => {
        const { lines, last, file } = await download();
        expect(lines[0]).toEqual({ status: 'preparing' });
        expect(last).toMatchObject({ status: 'ready', schemaVersion: 18, size: file.length });
        expect(createHash('sha256').update(file).digest('hex')).toBe(last.sha256);

        const received = path.join(directory, 'received.sqlite3');
        writeFileSync(received, file);
        const db = new DatabaseSync(received, { readOnly: true });
        try {
            expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
            expect(db.prepare("SELECT value FROM configs WHERE key = 'config:vrcx_thememode'").get()).toEqual({
                value: 'KEPT-setting'
            });
            const tables = db
                .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
                .all()
                .map((row) => row.name);
            expect(tables).toContain('discord_ids');
            expect(tables.filter((name) => String(name) in EXPORT_DROPPED_TABLES)).toEqual([]);
            const keys = db
                .prepare('SELECT key FROM configs')
                .all()
                .map((row) => row.key);
            expect(keys.filter((key) => EXPORT_DROPPED_CONFIG_KEYS.map(configRowKey).includes(String(key)))).toEqual(
                []
            );
        } finally {
            db.close();
        }
    });

    it('holds none of the secrets anywhere in its bytes', async () => {
        const source = Buffer.concat(
            ['', '-wal'].map((suffix) => readFileSync(`${app.handle.databasePath}${suffix}`))
        ).toString('latin1');
        const copy = (await download()).file.toString('latin1');
        // The TOTP secret, the session secret and the API keys are among them.
        expect([...secrets.keys()].filter((name) => name.startsWith('config:vrcx_server')).length).toBeGreaterThan(2);
        for (const [name, value] of secrets) {
            // Proves the search would find it.
            expect(source.includes(value), `${name} is in the server's database`).toBe(true);
            expect(copy.includes(value), `${name} is in the copy`).toBe(false);
        }
    });

    it('leaves the server able to write, and unchanged by it', async () => {
        const run = startExport(app.handle.databasePath);
        try {
            await app.handle.sql.ExecuteNonQuery("INSERT INTO configs (`key`, `value`) VALUES ('config:during', '1')");
            await run.ready;
        } finally {
            await run.end();
        }
        expect(await app.handle.sql.Execute('SELECT `value` FROM cookies')).toHaveLength(1);
        expect(folders()).toEqual([]);
    });
});

describe('one at a time, and nothing left behind', () => {
    it('refuses a second export while one runs, and takes the next', async () => {
        const run = startExport(app.handle.databasePath);
        const refused = await get();
        expect(refused.status).toBe(409);
        expect(await refused.json()).toMatchObject({ ok: false });
        await run.end();
        expect((await download()).last.status).toBe('ready');
        await vi.waitFor(() => expect(folders()).toEqual([]));
    });

    it('stops and cleans up when the client hangs up', async () => {
        await new Promise<void>((resolve, reject) => {
            const request = http.get(`${app.origin}/api/export`, { headers: bearer() }, (response) => {
                response.once('data', () => {
                    request.destroy();
                    resolve();
                });
            });
            request.on('error', reject);
        });
        await vi.waitFor(() => expect(folders()).toEqual([]), 10_000);
        await vi.waitFor(async () => expect((await download()).last.status).toBe('ready'), 10_000);
    });

    it('says so when the disk is too full, before writing anything', async () => {
        disk.full = true;
        try {
            const response = await get();
            expect(response.status).toBe(507);
            expect((await response.json()).error).toMatch(/disk space/);
        } finally {
            disk.full = false;
        }
        expect(folders()).toEqual([]);
    });

    it('reports a copy that fails half-way on the line, and cleans up', async () => {
        await app.handle.sql.ExecuteNonQuery("DELETE FROM configs WHERE `key` = 'config:vrcx_databaseversion'");
        try {
            const { last, file } = await download();
            expect(last).toMatchObject({ status: 'error' });
            expect(last.error).toMatch(/schema version/);
            expect(file).toHaveLength(0);
        } finally {
            await app.handle.sql.ExecuteNonQuery(
                "INSERT INTO configs (`key`, `value`) VALUES ('config:vrcx_databaseversion', '18')"
            );
        }
        await vi.waitFor(() => expect(folders()).toEqual([]));
    });

    it('removes what a killed server left, and nothing else', () => {
        const leftover = path.join(directory, 'VRCX.sqlite3.export-AbC123');
        const other = path.join(directory, 'Other.sqlite3.export-AbC123');
        mkdirSync(leftover);
        mkdirSync(other);
        writeFileSync(path.join(leftover, 'scrubbed.sqlite3'), 'x');
        removeLeftoverExports(app.handle.databasePath);
        expect(folders()).toEqual([path.basename(other)]);
    });
});

describe('a new table', () => {
    it('is decided: every table the server creates is either left out or kept, with why', () => {
        const created = new Set<string>();
        for (const name of readdirSync(SERVER_SRC, { recursive: true, encoding: 'utf8' })) {
            if (!name.endsWith('.ts')) {
                continue;
            }
            const source = readFileSync(path.join(SERVER_SRC, name), 'utf8');
            for (const match of source.matchAll(/CREATE TABLE(?: IF NOT EXISTS)? `?([a-z_]+)`?/g)) {
                created.add(match[1]);
            }
        }
        const decided = [...Object.keys(EXPORT_DROPPED_TABLES), ...Object.keys(EXPORT_KEPT_TABLES)];
        expect(created).toEqual(new Set(decided));
    });
});

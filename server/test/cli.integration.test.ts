/** The real CLI process: which database it touches, prompts with no input, upgrades that fail, stops during start-up. */
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { acquireLock, releaseLock } from '../src/lock.ts';
import {
    fakeFriend,
    freePort,
    harnessEnv,
    makeScratchDir,
    prepareTemplateDatabase,
    repoRoot,
    runCli,
    startFakeVRChat,
    userPrefixOf,
    waitFor,
    type FakeVRChat,
    type ScratchDir,
    type Template
} from './harness/index.ts';

const USER = 'usr_11111111-1111-4111-8111-111111111111';
const FRIEND = fakeFriend(1);

let fake: FakeVRChat;
let template: Template;
let scratch: ScratchDir;

beforeAll(async () => {
    fake = await startFakeVRChat({ friends: [FRIEND] });
    template = await prepareTemplateDatabase(fake);
});

afterAll(async () => {
    template?.scratch.remove();
    await fake?.close();
});

/** Each test starts with the signed-in template as the server's own database. */
beforeEach(() => {
    scratch = makeScratchDir();
    // A file of its own, with nothing left in a write-ahead log.
    const db = new DatabaseSync(template.scratch.databasePath);
    db.exec(`VACUUM INTO '${scratch.databasePath}'`);
    db.close();
});

afterEach(() => scratch.remove());

const cli = (args: string[], extra: NodeJS.ProcessEnv = {}) =>
    runCli(args, harnessEnv(scratch, extra, fake.origin), 120_000);

function edit<T>(file: string, run: (db: DatabaseSync) => T): T {
    const db = new DatabaseSync(file);
    try {
        return run(db);
    } finally {
        db.close();
    }
}

const hasTablesOf = (file: string, userId: string) =>
    edit(
        file,
        (db) =>
            db.prepare('SELECT 1 FROM sqlite_schema WHERE name = ?').get(`${userPrefixOf(userId)}_feed_gps`) !==
            undefined
    );

const configValue = (file: string, key: string) =>
    edit(file, (db) => db.prepare('SELECT value FROM configs WHERE key = ?').get(key)?.value);

/** Has the upgrade's first step fire a slow trigger, so that it outlasts a sign-in, as a large database's does. */
function slowUpgrade(db: DatabaseSync) {
    const history = `${userPrefixOf(fake.account.id)}_friend_log_history`;
    db.exec(`CREATE VIEW slow AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000000)
        SELECT count(*) AS total FROM n`);
    db.exec(`CREATE TRIGGER slow_upgrade BEFORE DELETE ON ${history} BEGIN SELECT total FROM slow; END`);
    db.prepare(
        `INSERT INTO ${history} (created_at, type, user_id, trust_level, previous_trust_level)
        VALUES ('2026-01-01T00:00:00.000Z', 'TrustLevel', 'usr_x', 'Trusted User', 'Veteran User')`
    ).run();
}

describe('which database a command runs on', () => {
    it('is the one --db names, also as an argument of its own', async () => {
        const copy = path.join(scratch.dataDir, 'copy=1.sqlite3');
        copyFileSync(scratch.databasePath, copy);
        expect(await cli(['migrate', `--user=${USER}`, '--db', copy])).toMatchObject({ code: 0 });
        expect(hasTablesOf(copy, USER)).toBe(true);
        expect(hasTablesOf(scratch.databasePath, USER)).toBe(false);
        expect((await cli(['info', `--db=${copy}`])).stdout).toContain(copy);
    });

    it('is none when --db has no value', async () => {
        const result = await cli(['migrate', `--user=${USER}`, '--db=']);
        expect(result.code).toBe(2);
        expect(result.stderr).toContain('--db needs a value');
        expect(hasTablesOf(scratch.databasePath, USER)).toBe(false);
    });

    it.skipIf(process.platform === 'win32')('is locked under every name a symbolic link gives it', async () => {
        const link = path.join(scratch.dataDir, 'link.sqlite3');
        symlinkSync(scratch.databasePath, link);
        acquireLock(scratch.databasePath);
        try {
            const result = await cli(['migrate', `--db=${link}`]);
            expect(result.code).toBe(1);
            expect(result.stderr).toContain('currently held by pid');
        } finally {
            releaseLock(scratch.databasePath);
        }
    });

    it('is created by an import into a data directory that does not exist yet', async () => {
        const target = path.join(scratch.dir, 'new', 'VRCX', 'VRCX.sqlite3');
        const env = { VRCX_DATA_DIR: path.dirname(target), VRCX_DATABASE: target };
        expect(await cli(['import', scratch.databasePath], env)).toMatchObject({ code: 0 });
        expect(existsSync(target)).toBe(true);
    });
});

it("clears a lost TOTP secret with the README's statement", () => {
    const readme = readFileSync(path.join(repoRoot, 'server', 'README.md'), 'utf8');
    const statement = /^sqlite3 \S+ "(DELETE FROM configs [^"]+)"$/m.exec(readme)?.[1];
    expect(statement).toBeDefined();
    edit(scratch.databasePath, (db) => {
        db.exec("INSERT INTO configs (key, value) VALUES ('config:vrcx_servertotpsecret', 'SECRET')");
        expect(db.prepare(statement).run().changes).toBe(1);
    });
});

describe('a prompt with no input left', () => {
    /** Runs a command with stdin closed, as `docker run` without `-it` does. */
    async function withoutInput(args: string[], input = '') {
        const child = spawn(
            process.execPath,
            ['--import', './server/register-hooks.mts', 'server/src/cli.ts', ...args],
            { cwd: repoRoot, env: harnessEnv(scratch), stdio: 'pipe' }
        );
        let output = '';
        child.stdout.on('data', (chunk) => (output += chunk));
        child.stderr.on('data', (chunk) => (output += chunk));
        child.stdin.end(input);
        const timer = setTimeout(() => child.kill('SIGKILL'), 60_000);
        const code = await new Promise((resolve) => child.once('exit', resolve));
        clearTimeout(timer);
        return { code, output };
    }

    it.each([[['login']], [['login', '--username=x']], [['setup-totp']]])('fails %j', async (args) => {
        const { code, output } = await withoutInput(args);
        expect(output).toContain('No input to answer');
        expect(code).toBe(1);
    });

    it('fails setup-totp after a wrong code too, saving nothing', async () => {
        const { code } = await withoutInput(['setup-totp'], 'wrong\n');
        expect(code).toBe(1);
        expect(configValue(scratch.databasePath, 'config:vrcx_servertotpsecret')).toBeUndefined();
    });
});

describe('a database that needs its schema upgraded', () => {
    const setVersion = (version: number) =>
        edit(scratch.databasePath, (db) =>
            db.prepare("UPDATE configs SET value = ? WHERE key = 'config:vrcx_databaseversion'").run(String(version))
        );
    /** Fails the write that ends the upgrade, as a full disk would. */
    const breakUpgrade = () =>
        edit(scratch.databasePath, (db) =>
            db.exec(`CREATE TRIGGER full_disk BEFORE INSERT ON configs WHEN NEW.key = 'config:vrcx_databaseversion'
                BEGIN SELECT RAISE(ABORT, 'simulated full disk'); END`)
        );
    const login = () =>
        cli(
            [
                'login',
                `--username=${fake.account.username}`,
                `--endpoint=${fake.apiBase}`,
                `--websocket=${fake.wsBase}`
            ],
            { VRCHAT_PASSWORD: fake.account.password }
        );

    it('stops serve when the upgrade fails, so a supervisor starts it again', async () => {
        setVersion(1);
        breakUpgrade();
        const env = { VRCX_SERVER_HOST: '127.0.0.1', VRCX_SERVER_PORT: String(await freePort()) };
        const result = await cli(['serve'], env);
        expect(result.code).toBe(1);
        expect(result.stderr).toMatch(/The database upgrade from schema version 1 to \d+ failed/);
        expect(result.stdout).not.toContain('Serving on');
        expect(existsSync(`${scratch.databasePath}.lock`)).toBe(false);
    });

    it('fails login when the upgrade fails', async () => {
        setVersion(1);
        breakUpgrade();
        const result = await login();
        expect(result.code).toBe(1);
        expect(result.stdout).not.toContain('Logged in as');
    });

    it('is upgraded before login loads the account', async () => {
        const table = `${userPrefixOf(fake.account.id)}_friend_log_current`;
        setVersion(1);
        edit(scratch.databasePath, (db) => {
            db.exec(`ALTER TABLE ${table} DROP COLUMN friend_number`);
            db.exec(`DELETE FROM ${table}`);
            slowUpgrade(db);
        });
        const result = await login();
        expect(result.code).toBe(0);
        expect(result.stdout + result.stderr).not.toContain('friend_number');
        const numbers = edit(scratch.databasePath, (db) => db.prepare(`SELECT friend_number FROM ${table}`).all());
        expect(numbers).toEqual([{ friend_number: expect.any(Number) }]);
        expect(numbers[0].friend_number).toBeGreaterThan(0);
    });
});

describe('a database a newer server has migrated', () => {
    const NEWER = '999';
    const backups = () => path.join(scratch.dataDir, 'backups');

    beforeEach(() => {
        edit(scratch.databasePath, (db) => {
            db.prepare("UPDATE configs SET value = ? WHERE key = 'config:vrcx_databaseversion'").run(NEWER);
            // What opening it to write would create.
            db.exec('DROP TABLE IF EXISTS config_version');
        });
        mkdirSync(backups());
        writeFileSync(path.join(backups(), 'VRCX-2026-01-01T00-00-00-000Z.sqlite3.gz'), 'the good copy');
    });

    it.each(['serve', 'pipeline', 'login'])('is refused by %s, untouched, its backups too', async (command) => {
        const before = readFileSync(scratch.databasePath);
        const env = {
            VRCX_DB_BACKUPS: '1',
            VRCX_SERVER_HOST: '127.0.0.1',
            VRCX_SERVER_PORT: String(await freePort())
        };
        const result = await cli([command], env);
        expect(result.code).toBe(1);
        expect(result.stderr).toContain(`used by a newer server: it is at schema version ${NEWER}`);
        expect(result.stderr).toContain('Update the server, or restore a start-up backup');
        expect(result.stdout).not.toContain('Serving on');
        expect(readFileSync(scratch.databasePath).equals(before)).toBe(true);
        expect(readdirSync(backups())).toEqual(['VRCX-2026-01-01T00-00-00-000Z.sqlite3.gz']);
        expect(existsSync(`${scratch.databasePath}.lock`)).toBe(false);
    });

    it('can still be looked at, and replaced by an import', async () => {
        const info = await cli(['info']);
        expect(info).toMatchObject({ code: 0, stdout: expect.stringContaining(NEWER) });
        expect(await cli(['tables'])).toMatchObject({ code: 0 });
        expect(await cli(['query', 'SELECT 1'])).toMatchObject({ code: 0 });
        expect(await cli(['migrate'])).toMatchObject({ code: 0 });
        expect(await cli(['import', template.scratch.databasePath])).toMatchObject({ code: 0 });
        expect(configValue(scratch.databasePath, 'config:vrcx_databaseversion')).not.toBe(NEWER);
    });
});

describe.skipIf(process.platform === 'win32')('SIGTERM during start-up', () => {
    async function stopDuringStart(command: string, ready: (output: string) => boolean) {
        const env = harnessEnv(
            scratch,
            {
                VRCX_LOG_LEVEL: 'info',
                VRCX_SERVER_HOST: '127.0.0.1',
                VRCX_SERVER_PORT: String(await freePort())
            },
            fake.origin
        );
        const child = spawn(
            process.execPath,
            ['--import', './server/register-hooks.mts', 'server/src/cli.ts', command],
            { cwd: repoRoot, env, stdio: 'pipe' }
        );
        let output = '';
        child.stdout.on('data', (chunk) => (output += chunk));
        child.stderr.on('data', (chunk) => (output += chunk));
        const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve(code ?? signal)));
        try {
            await waitFor(() => ready(output), 60_000);
            const from = Date.now();
            child.kill('SIGTERM');
            const code = await exited;
            return { code, ms: Date.now() - from, output };
        } finally {
            child.kill('SIGKILL');
        }
    }

    it.each(['serve', 'pipeline'])('stops %s cleanly while VRChat does not answer', async (command) => {
        let asked = false;
        const silent = await startFakeVRChat({ friends: [FRIEND], account: fake.account });
        silent.setRoute('GET /api/1/auth/user', () => {
            asked = true;
            return new Promise(() => {});
        });
        // The stored session belongs to the first fake's address.
        edit(scratch.databasePath, (db) => {
            for (const table of ['configs', 'cookies']) {
                db.prepare(`UPDATE ${table} SET value = replace(value, ?, ?)`).run(
                    new URL(fake.origin).host,
                    new URL(silent.origin).host
                );
            }
        });
        try {
            const { code, ms } = await stopDuringStart(command, () => asked);
            expect(code).toBe(0);
            expect(ms).toBeLessThan(9_000);
            expect(existsSync(`${scratch.databasePath}.lock`)).toBe(false);
        } finally {
            await silent.close();
        }
    });

    it('stops serve in the middle of a schema upgrade, which the next start repeats', async () => {
        edit(scratch.databasePath, (db) => {
            db.exec("UPDATE configs SET value = '1' WHERE key = 'config:vrcx_databaseversion'");
            slowUpgrade(db);
        });
        const { code } = await stopDuringStart('serve', (output) => output.includes('Updating database from 1'));
        expect(code).toBe(0);
        expect(existsSync(`${scratch.databasePath}.lock`)).toBe(false);
        expect(configValue(scratch.databasePath, 'config:vrcx_databaseversion')).toBe('1');
        edit(scratch.databasePath, (db) => db.exec('DROP TRIGGER slow_upgrade'));
        expect(await cli(['migrate'])).toMatchObject({ code: 0, stdout: expect.stringContaining('Migrated 1 ->') });
    });

    it("stops serve while it waits for another container's lock, and leaves that lock alone", async () => {
        const lock = `${scratch.databasePath}.lock`;
        writeFileSync(
            lock,
            JSON.stringify({ pid: 1, startedAt: '', ns: 'elsewhere/pid:[1]', token: 'theirs', heartbeat: true })
        );
        const { code } = await stopDuringStart('serve', (output) => output.includes('Waiting up to'));
        expect(code).toBe(0);
        expect(JSON.parse(readFileSync(lock, 'utf8')).token).toBe('theirs');
    });
});

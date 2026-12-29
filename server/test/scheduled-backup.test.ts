/**
 * `server/src/db/scheduled-backup.ts` - the backups a running server makes of
 * its database. When one is due, what is deleted, and what a failure or a
 * shutdown leaves; the worker that makes the copy runs for real, against a
 * database another connection has open.
 */
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statfsSync,
    truncateSync,
    writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BackupWorkerReply } from '../src/db/backup-worker.ts';
import { backupDatabaseBeforeStartup, backupDirectoryFor, backupFileName } from '../src/db/backup.ts';
import { reserveCopySpace } from '../src/db/copy-space.ts';
import {
    BACKUP_RETRY_MS,
    backupsToDelete,
    isBackupDue,
    startScheduledBackups,
    type BackupStatus,
    type ScheduledBackupDeps,
    type ScheduledBackups
} from '../src/db/scheduled-backup.ts';

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-12-04T19:30:00.000Z');

let dir: string;
let databasePath: string;
let folder: string;
let clock: number;
let settings: { enabled: boolean; hours: number; keep: number };
let status: BackupStatus;
let started: ScheduledBackups[];

beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'vrcx-headless-scheduled-'));
    databasePath = path.join(dir, 'VRCX.sqlite3');
    folder = backupDirectoryFor(databasePath);
    clock = NOW;
    settings = { enabled: true, hours: 24, keep: 3 };
    status = { lastAt: null, failedAt: null, noSpace: false };
    started = [];
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
    await Promise.all(started.map((backups) => backups.stop()));
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
});

const nameAt = (time: number) => backupFileName(new Date(time), 'scheduled');
const filesIn = () => (existsSync(folder) ? readdirSync(folder).toSorted() : []);

/** A finished backup, or any other file, without making one. */
function placeFiles(...names: string[]) {
    mkdirSync(folder, { recursive: true });
    for (const name of names) {
        writeFileSync(path.join(folder, name), 'x');
    }
}

function start(deps: Partial<ScheduledBackupDeps> = {}): ScheduledBackups {
    const backups = startScheduledBackups(databasePath, {
        settings: () => settings,
        readStatus: async () => status,
        writeStatus: async (next) => {
            status = next;
        },
        now: () => clock,
        ...deps
    });
    started.push(backups);
    return backups;
}

/** In place of the worker: writes the file at once. */
const quickRun = () =>
    vi.fn(async ({ destination }: { destination: string }): Promise<BackupWorkerReply> => {
        writeFileSync(destination, 'x');
        return { ok: true, bytes: 1, snapshotBytes: 1 };
    });

/** In place of the worker: runs until it is let go or aborted. */
function heldRun() {
    let release: (reply: BackupWorkerReply) => void = () => {};
    const run = vi.fn(
        (_job: unknown, signal: AbortSignal) =>
            new Promise<BackupWorkerReply>((resolve, reject) => {
                release = resolve;
                signal.addEventListener('abort', () => reject(new Error('stopped')));
            })
    );
    return { run, release: (reply: BackupWorkerReply) => release(reply) };
}

/** The live database, left open with rows still in its write-ahead log. */
function liveDatabase(): DatabaseSync {
    const db = new DatabaseSync(databasePath);
    db.exec('PRAGMA journal_mode=WAL');
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
    db.exec("INSERT INTO t (v) VALUES ('one'), ('two')");
    return db;
}

function restore(name: string): DatabaseSync {
    const restored = path.join(dir, `restored-${name}`);
    writeFileSync(restored, gunzipSync(readFileSync(path.join(folder, name))));
    return new DatabaseSync(restored, { readOnly: true });
}

describe('isBackupDue', () => {
    it('is due with no backup, and once the newest is as old as the interval', () => {
        expect(isBackupDue(NOW, [], null, 24)).toBe(true);
        expect(isBackupDue(NOW, [NOW - 24 * HOUR], null, 24)).toBe(true);
        expect(isBackupDue(NOW, [NOW - 24 * HOUR + 1], null, 24)).toBe(false);
        expect(isBackupDue(NOW, [NOW - 90 * HOUR, NOW - HOUR], null, 24)).toBe(false);
        expect(isBackupDue(NOW, [NOW - 90 * HOUR, NOW - HOUR], null, 1)).toBe(true);
    });

    it('waits at most one more interval after the clock is set back, and not for a file dated far ahead', () => {
        expect(isBackupDue(NOW, [NOW + HOUR], null, 24)).toBe(false);
        expect(isBackupDue(NOW, [NOW + 24 * HOUR], null, 24)).toBe(true);
        expect(isBackupDue(NOW, [NOW + 9999 * HOUR], null, 24)).toBe(true);
    });

    it('waits after a failure', () => {
        expect(isBackupDue(NOW, [], NOW - BACKUP_RETRY_MS + 1, 1)).toBe(false);
        expect(isBackupDue(NOW, [], NOW - BACKUP_RETRY_MS, 1)).toBe(true);
        expect(isBackupDue(NOW, [], NOW + 9999 * HOUR, 1)).toBe(true);
    });
});

describe('backupsToDelete', () => {
    it('keeps the newest', () => {
        expect(backupsToDelete(['a', 'b', 'c', 'd'], 'd', 2)).toEqual(['a', 'b']);
        expect(backupsToDelete(['a', 'b'], 'b', 5)).toEqual([]);
        expect(backupsToDelete(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b']);
    });

    it('never deletes the one just made, though a wrong clock sorts it first', () => {
        expect(backupsToDelete(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'c']);
        expect(backupsToDelete(['a', 'b', 'c'], 'a', 2)).toEqual(['b']);
    });
});

describe('the backup itself', () => {
    it('copies a database in use, restorable and without the request record', async () => {
        const db = liveDatabase();
        try {
            db.exec('CREATE TABLE rpc_request (id TEXT PRIMARY KEY, reply TEXT)');
            db.exec("INSERT INTO rpc_request VALUES ('one', 'a stored reply')");
            await start().check();
            expect(filesIn()).toEqual([nameAt(NOW)]);
            expect(status).toEqual({ lastAt: NOW, failedAt: null, noSpace: false });

            const bytes = gunzipSync(readFileSync(path.join(folder, nameAt(NOW))));
            expect(bytes.includes(Buffer.from('a stored reply'))).toBe(false);
            const copy = restore(nameAt(NOW));
            expect(copy.prepare('SELECT v FROM t ORDER BY id').all()).toEqual([{ v: 'one' }, { v: 'two' }]);
            expect(copy.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
            copy.close();
            expect(db.prepare('SELECT COUNT(*) AS n FROM rpc_request').get()).toEqual({ n: 1 });
        } finally {
            db.close();
        }
    });

    it('lets the database be written meanwhile', async () => {
        const db = liveDatabase();
        try {
            db.exec(
                'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200000) ' +
                    "INSERT INTO t (v) SELECT 'row ' || i FROM n"
            );
            const progress = { done: false };
            const check = start()
                .check()
                .finally(() => {
                    progress.done = true;
                });
            let writes = 0;
            const insert = db.prepare("INSERT INTO t (v) VALUES ('later')");
            while (!progress.done) {
                insert.run();
                writes++;
                // oxlint-disable-next-line eslint/no-await-in-loop -- writes for as long as the backup takes
                await new Promise((resolve) => setImmediate(resolve));
            }
            await check;
            expect(writes).toBeGreaterThan(1);
            expect(status.lastAt).toBe(NOW);
            const copy = restore(nameAt(NOW));
            expect(copy.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
            copy.close();
        } finally {
            db.close();
        }
    });

    it('leaves no file when the database cannot be read, and never a raw copy of it', async () => {
        writeFileSync(databasePath, 'not a database, at all'.repeat(500));
        placeFiles(nameAt(NOW - 48 * HOUR));
        await start().check();
        expect(filesIn()).toEqual([nameAt(NOW - 48 * HOUR)]);
        expect(status).toEqual({ lastAt: NOW - 48 * HOUR, failedAt: NOW, noSpace: false });
        expect(console.error).toHaveBeenCalledWith(
            expect.stringMatching(/The scheduled database backup failed.*not a database/)
        );
    });

    // A sparse file: on Windows it would take the space for real.
    it.skipIf(process.platform === 'win32')('does not start when it could fill the disk', async () => {
        writeFileSync(databasePath, '');
        truncateSync(databasePath, 2 ** 43);
        const run = quickRun();
        await start({ run }).check();
        expect(run).not.toHaveBeenCalled();
        expect(status).toEqual({ lastAt: null, failedAt: NOW, noSpace: true });
    });

    it.skipIf(process.platform === 'win32')(
        'counts the space an export has reserved, until it is given back',
        async () => {
            // Two copies take two thirds of what is free: room for one job, not for two.
            const { bavail, bsize } = statfsSync(dir);
            writeFileSync(databasePath, '');
            truncateSync(databasePath, Math.floor((bavail * bsize) / 3));
            const release = reserveCopySpace(databasePath, dir);
            const run = quickRun();
            const backups = start({ run });
            await backups.check();
            expect(run).not.toHaveBeenCalled();
            expect(status.noSpace).toBe(true);
            release?.();
            clock += BACKUP_RETRY_MS;
            await backups.check();
            expect(run).toHaveBeenCalledOnce();
            expect(status).toEqual({ lastAt: clock, failedAt: null, noSpace: false });
            // The backup gave its own back too.
            const again = reserveCopySpace(databasePath, dir);
            expect(again).not.toBeNull();
            again?.();
        }
    );
});

describe('the schedule', () => {
    beforeEach(() => writeFileSync(databasePath, 'x'));

    it('does nothing while it is off, and applies being turned on without a restart', async () => {
        settings.enabled = false;
        placeFiles(nameAt(NOW - 99 * HOUR));
        const run = quickRun();
        const backups = start({ run });
        await backups.check();
        expect(run).not.toHaveBeenCalled();
        expect(filesIn()).toHaveLength(1);
        // What is there is still shown.
        expect(status.lastAt).toBe(NOW - 99 * HOUR);
        settings.enabled = true;
        await backups.check();
        expect(run).toHaveBeenCalledOnce();
    });

    it('goes by the newest file, so restarts neither skip a backup nor add one', async () => {
        const run = quickRun();
        await start({ run }).check();
        for (let hour = 5; hour < 24; hour += 5) {
            clock = NOW + hour * HOUR;
            // oxlint-disable-next-line eslint/no-await-in-loop -- one restart after another
            await start({ run }).check();
        }
        expect(run).toHaveBeenCalledOnce();
        clock = NOW + 24 * HOUR;
        await start({ run }).check();
        expect(run).toHaveBeenCalledTimes(2);
    });

    it('looks at the schedule every minute', async () => {
        vi.useFakeTimers();
        try {
            const run = quickRun();
            start({ run });
            await vi.advanceTimersByTimeAsync(59_000);
            expect(run).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1_000);
            await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps the newest, and rotates apart from the start-up copies', async () => {
        const startup = [1, 2, 3].map((hour) => backupFileName(new Date(NOW - hour * HOUR), 'startup'));
        placeFiles(...startup);
        const backups = start({ run: quickRun() });
        for (let day = 0; day < 5; day++) {
            clock = NOW + day * 24 * HOUR;
            // oxlint-disable-next-line eslint/no-await-in-loop -- one day after another
            await backups.check();
        }
        const scheduled = [2, 3, 4].map((day) => nameAt(NOW + day * 24 * HOUR));
        expect(filesIn()).toEqual([...startup, ...scheduled].toSorted());

        // And a start-up copy leaves the scheduled ones alone.
        rmSync(databasePath);
        liveDatabase().close();
        await backupDatabaseBeforeStartup(databasePath, { keep: 1, now: new Date(clock + HOUR) });
        expect(filesIn().filter((name) => name.includes('scheduled'))).toEqual(scheduled);
        expect(filesIn()).toHaveLength(4);
    });

    it('deletes for a lower number only when the next backup is made', async () => {
        const old = [3, 2, 1].map((day) => nameAt(NOW - day * 24 * HOUR + HOUR));
        placeFiles(...old);
        settings.keep = 1;
        const backups = start({ run: quickRun() });
        await backups.check();
        expect(filesIn()).toEqual(old);
        clock = NOW + HOUR;
        await backups.check();
        expect(filesIn()).toEqual([nameAt(clock)]);
    });

    it('deletes nothing when it is turned off during a backup', async () => {
        const old = [5, 4, 3, 2].map((day) => nameAt(NOW - day * 24 * HOUR));
        placeFiles(...old);
        await start({
            run: async ({ destination }) => {
                settings.enabled = false;
                writeFileSync(destination, 'x');
                return { ok: true, bytes: 1, snapshotBytes: 1 };
            }
        }).check();
        expect(filesIn()).toEqual([...old, nameAt(NOW)]);
    });

    it('makes one backup at a time', async () => {
        const { run, release } = heldRun();
        const backups = start({ run });
        const first = backups.check();
        await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
        const second = backups.check();
        release({ ok: true, bytes: 1, snapshotBytes: 1 });
        await Promise.all([first, second]);
        expect(run).toHaveBeenCalledOnce();
    });

    it('tries again an hour after a failure, also after a restart, and clears it on success', async () => {
        const run = vi.fn(async (): Promise<BackupWorkerReply> => ({ ok: false, error: 'broken', noSpace: false }));
        const backups = start({ run });
        await backups.check();
        clock = NOW + 60_000;
        await backups.check();
        await start({ run }).check();
        expect(run).toHaveBeenCalledOnce();
        expect(status.failedAt).toBe(NOW);
        clock = NOW + BACKUP_RETRY_MS;
        await backups.check();
        expect(run).toHaveBeenCalledTimes(2);
        clock += BACKUP_RETRY_MS;
        await start({ run: quickRun() }).check();
        expect(status).toEqual({ lastAt: clock, failedAt: null, noSpace: false });
    });

    it('makes none when the folder cannot be read, and says so', async () => {
        writeFileSync(folder, 'a file, not a folder');
        const run = quickRun();
        const backups = start({ run });
        await backups.check();
        clock += 60_000;
        await backups.check();
        expect(run).not.toHaveBeenCalled();
        expect(status).toEqual({ lastAt: null, failedAt: NOW, noSpace: false });
        expect(console.error).toHaveBeenCalledWith(
            expect.stringMatching(/The scheduled database backup failed.*ENOTDIR/)
        );
        rmSync(folder);
    });

    it('waits a full hour from the failure, however long the attempt took', async () => {
        const run = vi.fn(async (): Promise<BackupWorkerReply> => {
            clock += 2 * HOUR;
            return { ok: false, error: 'stopped', noSpace: false };
        });
        const backups = start({ run });
        await backups.check();
        expect(status.failedAt).toBe(NOW + 2 * HOUR);
        clock += BACKUP_RETRY_MS - 1;
        await backups.check();
        expect(run).toHaveBeenCalledOnce();
        clock += 1;
        await backups.check();
        expect(run).toHaveBeenCalledTimes(2);
    });

    // On a full disk the server cannot store that the backup failed either.
    it('waits after a failure that could not be stored, and stores it later', async () => {
        const run = vi.fn(async (): Promise<BackupWorkerReply> => ({ ok: false, error: 'full', noSpace: true }));
        const writeStatus = vi.fn(async (_status: BackupStatus) => {});
        writeStatus.mockRejectedValueOnce(new Error('database or disk is full'));
        const backups = start({ run, writeStatus });
        await backups.check();
        clock = NOW + 60_000;
        await backups.check();
        expect(run).toHaveBeenCalledOnce();
        expect(writeStatus).toHaveBeenLastCalledWith({ lastAt: null, failedAt: NOW, noSpace: true });
        clock = NOW + 120_000;
        await backups.check();
        expect(writeStatus).toHaveBeenCalledTimes(2);
    });

    it('removes what a killed server left, even while it is off', async () => {
        settings.enabled = false;
        const name = nameAt(NOW - HOUR);
        placeFiles(`${name}.work`, `${name}.work-journal`, `${name}.part`, 'notes.txt');
        await start().check();
        expect(filesIn()).toEqual(['notes.txt']);
    });
});

describe('shutdown', () => {
    it('ends a backup under way, leaves none of its files and says nothing of a failure', async () => {
        liveDatabase().close();
        const { run } = heldRun();
        const writeStatus = vi.fn(async (_status: BackupStatus) => {});
        const backups = start({ run, writeStatus });
        const check = backups.check();
        await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
        placeFiles(`${nameAt(NOW)}.work`);
        await backups.stop();
        await check;
        expect(filesIn()).toEqual([]);
        expect(writeStatus).not.toHaveBeenCalled();
        expect(console.error).not.toHaveBeenCalled();
        clock += 48 * HOUR;
        await backups.check();
        expect(run).toHaveBeenCalledOnce();
    });

    it('stops the real worker', async () => {
        const db = liveDatabase();
        try {
            db.exec(
                'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 300000) ' +
                    'INSERT INTO t (v) SELECT hex(randomblob(50)) FROM n'
            );
            const backups = start();
            const check = backups.check();
            await vi.waitFor(() => expect(filesIn().some((name) => name.endsWith('.work'))).toBe(true), {
                interval: 1
            });
            await backups.stop();
            await check;
            expect(filesIn()).toEqual([]);
            expect(status.failedAt).toBeNull();
        } finally {
            db.close();
        }
    });
});

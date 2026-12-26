/**
 * The write lock: only one `serve` (or an `import` swapping the file) may own
 * a database at a time. SQLite's own locking keeps two of them from corrupting
 * the file, but not from storing every row twice, nor from writing to a
 * database an import has just replaced.
 *
 * It is an exclusive SQLite transaction on an empty file of its own,
 * `<database>-lock`, held for the life of the process. The operating system
 * drops it when the process dies, however it dies, so there is nothing stale
 * to detect, and nobody can take it from a process that is only paused. It
 * works between containers on one machine. It is not relied on between
 * machines sharing a network drive (docs/decisions/0021).
 *
 * What would drop the lock without a word:
 *
 * - Reading or copying `<database>-lock` from this process: POSIX locks go when any descriptor of the file closes.
 *   SQLite's own connections are safe.
 * - Losing the last reference to the connection, which `held` keeps.
 * - Deleting the file: the next process would lock a new one. It is never deleted, not even on release.
 *
 * Servers from before this lock know only `<database>.lock`, a JSON file its
 * holder touches every 10 s and others believe for 60 s. So that an old and a
 * new server never run together across an upgrade or a rollback, this one
 * honours an old server's file and keeps one of its own, which also names the
 * holder in messages.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { DatabaseSync } from 'node:sqlite';

import { log } from '../log.ts';

/** How often a holder touches `<database>.lock`. */
const RECORD_REFRESH_MS = 10_000;
/** How long servers go on believing a `<database>.lock` nobody touches. */
export const RECORD_STALE_MS = 60_000;
/** Long enough to outlast another command's `isLocked`, which holds the lock for an instant. */
const ACQUIRE_TIMEOUT_MS = 1000;
/** SQLite's primary result code for a lock someone else holds. */
const SQLITE_BUSY = 5;

type LockRecord = { pid?: number; ns?: string; token?: string; kernelLock?: boolean; mtimeMs: number };

/** The locks this process holds, by database path. */
const held = new Map<string, { connection: DatabaseSync; token: string; refresh: NodeJS.Timeout }>();

const lockPathFor = (databasePath: string) => `${databasePath}-lock`;
const recordPathFor = (databasePath: string) => `${databasePath}.lock`;

/** @returns The connection holding the lock, or null if someone else has it */
function tryLock(databasePath: string, timeout: number): DatabaseSync | null {
    const file = lockPathFor(databasePath);
    let connection: DatabaseSync | undefined;
    try {
        connection = new DatabaseSync(file, { timeout });
        connection.exec('BEGIN EXCLUSIVE');
        return connection;
    } catch (err) {
        connection?.close();
        if ((err.errcode & 0xff) === SQLITE_BUSY) {
            return null;
        }
        throw new Error(`Could not lock ${file}: ${err.message}`, { cause: err });
    }
}

function readRecord(databasePath: string): LockRecord | null {
    const file = recordPathFor(databasePath);
    try {
        const { mtimeMs } = statSync(file);
        return { ...JSON.parse(readFileSync(file, 'utf8')), mtimeMs };
    } catch {
        return null;
    }
}

/** Whether a server from before the kernel lock holds the database, or did until a moment ago. */
function oldServerHolds(record: LockRecord | null): boolean {
    return record !== null && record.kernelLock !== true && Date.now() - record.mtimeMs < RECORD_STALE_MS;
}

function heldError(databasePath: string, record: LockRecord | null): Error {
    const holder = record?.pid === undefined ? '' : ` (pid ${record.pid} on ${record.ns?.split('/')[0] ?? hostname()})`;
    return new Error(
        `Another process already has ${databasePath} open${holder}. ` +
            'Only one `serve` can run against a database at a time: stop the other one first.'
    );
}

export function isLocked(databasePath: string): { locked: boolean; pid?: number } {
    const record = readRecord(databasePath);
    if (oldServerHolds(record)) {
        return { locked: true, pid: record.pid };
    }
    if (!existsSync(lockPathFor(databasePath))) {
        return { locked: false };
    }
    const connection = tryLock(databasePath, 0);
    connection?.close();
    return connection ? { locked: false } : { locked: true, pid: record?.pid };
}

/**
 * Before `acquireLock`: an old server that was killed leaves a record that
 * looks held for up to a minute, so wait for it instead of refusing to start.
 * Returns once the record is gone or stale, or its holder touches it, which
 * `acquireLock` then reports.
 */
export async function waitForOldServer(databasePath: string, { pollMs = 2000 }: { pollMs?: number } = {}) {
    const first = readRecord(databasePath);
    if (!oldServerHolds(first)) {
        return;
    }
    const waitS = Math.ceil((RECORD_STALE_MS - (Date.now() - first.mtimeMs)) / 1000);
    log.warn(
        `${recordPathFor(databasePath)} belongs to an older server. ` +
            `Waiting up to ${waitS}s to see whether it is still running.`
    );
    let current: LockRecord | null = first;
    while (oldServerHolds(current) && current.mtimeMs === first.mtimeMs) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- polls until the other holder is gone
        await new Promise((resolve) => setTimeout(resolve, pollMs));
        current = readRecord(databasePath);
    }
}

/** @throws If another process holds the lock */
export function acquireLock(databasePath: string) {
    const connection = held.has(databasePath) ? null : tryLock(databasePath, ACQUIRE_TIMEOUT_MS);
    const record = readRecord(databasePath);
    if (connection === null) {
        throw heldError(databasePath, record);
    }
    const file = recordPathFor(databasePath);
    const token = randomUUID();
    try {
        if (oldServerHolds(record)) {
            throw heldError(databasePath, record);
        }
        // `ns` names no PID namespace, so an old server judges this record by its age alone.
        const ns = `${hostname()}/kernel-lock`;
        const startedAt = new Date().toISOString();
        writeFileSync(
            file,
            JSON.stringify({ pid: process.pid, startedAt, ns, token, heartbeat: true, kernelLock: true })
        );
    } catch (err) {
        connection.close();
        throw err;
    }
    const refresh = setInterval(() => {
        try {
            utimesSync(file, new Date(), new Date());
        } catch {
            // Only an old server reads its age; the lock itself still holds.
        }
    }, RECORD_REFRESH_MS);
    refresh.unref();
    held.set(databasePath, { connection, token, refresh });
}

/** Releases the lock if this process holds it, and does nothing otherwise. */
export function releaseLock(databasePath: string) {
    const mine = held.get(databasePath);
    if (!mine) {
        return;
    }
    held.delete(databasePath);
    clearInterval(mine.refresh);
    if (readRecord(databasePath)?.token === mine.token) {
        rmSync(recordPathFor(databasePath), { force: true });
    }
    mine.connection.close();
}

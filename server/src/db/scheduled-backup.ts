/**
 * Backups of the database on a schedule, while the server runs. Off by
 * default; every setting is a client's to change (`scheduledBackups.js` in the
 * overlay) and is read again at each look, so a change needs no restart.
 *
 * When the next one is due comes from the newest file's name, not from a
 * timer: a restart neither skips a backup nor makes an extra one, and a host
 * that slept or whose clock moved catches up at the next look.
 *
 * The copies are a kind of their own (`-scheduled` in the name), so neither
 * they nor the start-up copies push the other out. Only the newest are kept,
 * without the start-up copies' day-old anchor: that guards against restarts in
 * a burst, which cannot make scheduled copies faster than the schedule, and
 * would leave one much older file among the newest.
 *
 * The work happens in `backup-worker.ts`.
 */
import { existsSync, readdirSync, statfsSync, statSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

import { describeError, log } from '../log.ts';
import type { BackupJob, BackupWorkerReply } from './backup-worker.ts';
import {
    BACKUP_INTERMEDIATE,
    backupDirectoryFor,
    backupFileName,
    backupTime,
    formatBytes,
    listBackups
} from './backup.ts';

const HOUR_MS = 60 * 60 * 1000;
/** How often the schedule is looked at. */
export const BACKUP_CHECK_MS = 60 * 1000;
/** How long after a failed attempt the next one waits. */
export const BACKUP_RETRY_MS = HOUR_MS;

const WORKER_URL = new URL('./backup-worker.ts', import.meta.url);

/** The settings, already held to their allowed values. */
export type ScheduledBackupSettings = { enabled: boolean; hours: number; keep: number };

/** What the last backup did, as clients are told it (`parseBackupStatus` in the overlay reads it). */
export type BackupStatus = { lastAt: number | null; failedAt: number | null; noSpace: boolean };

/**
 * Whether a backup is due. Distances from now are taken either way, so files
 * dated far ahead by a wrong clock do not stop the backups until that date.
 *
 * @param times When the scheduled backups on disk were made
 * @param failedAt When the last attempt failed, if none succeeded since
 */
export function isBackupDue(now: number, times: readonly number[], failedAt: number | null, hours: number): boolean {
    if (failedAt !== null && Math.abs(now - failedAt) < BACKUP_RETRY_MS) {
        return false;
    }
    return times.every((time) => Math.abs(now - time) >= hours * HOUR_MS);
}

/**
 * The files to delete: all but `latest` and the newest others, `keep` in all.
 * `latest` stays whatever its name sorts as, so a clock set back cannot delete
 * the copy just made.
 *
 * @param names Oldest first
 */
export function backupsToDelete(names: readonly string[], latest: string, keep: number): string[] {
    const others = names.filter((name) => name !== latest);
    return others.slice(0, Math.max(0, others.length - Math.max(0, keep - 1)));
}

/**
 * The snapshot and its compressed copy are both on the disk for a while, each
 * at most the database's size. A backup that filled the disk would stop the
 * live database from being written.
 */
function hasRoom(databasePath: string, directory: string): boolean {
    const wal = `${databasePath}-wal`;
    const needed = 2 * (statSync(databasePath).size + (existsSync(wal) ? statSync(wal).size : 0));
    const { bavail, bsize } = statfsSync(directory);
    return bavail * bsize >= needed;
}

/** Settles at the worker's exit only, so nothing still writes when its files are cleared. */
export function runBackupWorker(
    job: BackupJob,
    signal: AbortSignal,
    script: URL = WORKER_URL
): Promise<BackupWorkerReply> {
    return new Promise((resolve, reject) => {
        // No loader hook, as the writer worker.
        const worker = new Worker(script, { workerData: job, execArgv: [] });
        let reply: BackupWorkerReply | undefined;
        // Takes effect once SQLite returns from the statement it is in.
        const stop = () => void worker.terminate();
        signal.addEventListener('abort', stop, { once: true });
        worker.on('message', (message: BackupWorkerReply) => {
            reply = message;
        });
        worker.on('error', reject);
        worker.on('exit', () => {
            signal.removeEventListener('abort', stop);
            if (reply) {
                resolve(reply);
            } else {
                reject(new Error('The backup stopped before it finished.'));
            }
        });
        if (signal.aborted) {
            stop();
        }
    });
}

/** Clears what an interrupted backup left. Nothing else writes to the folder while the server runs. */
async function removeLeftovers(directory: string): Promise<void> {
    try {
        const names = existsSync(directory) ? readdirSync(directory) : [];
        const leftovers = names.filter((name) => BACKUP_INTERMEDIATE.test(name));
        await Promise.all(leftovers.map((name) => rm(path.join(directory, name), { force: true, maxRetries: 3 })));
    } catch (err) {
        log.warn('Could not remove what an unfinished backup left', { err });
    }
}

export type ScheduledBackups = {
    /** Looks at the schedule now; the timer calls this. Joins a look or a backup already running. */
    check(): Promise<void>;
    /** Ends the schedule and any backup under way; resolves once nothing reads the database any more. */
    stop(): Promise<void>;
};

export type ScheduledBackupDeps = {
    settings: () => ScheduledBackupSettings;
    readStatus: () => Promise<BackupStatus>;
    /** Stores what the last backup did, for clients to show. */
    writeStatus: (status: BackupStatus) => Promise<unknown>;
    now?: () => number;
    run?: (job: BackupJob, signal: AbortSignal) => Promise<BackupWorkerReply>;
};

/** Starts looking at the schedule once a minute. Call it with the database's write lock held. */
export function startScheduledBackups(
    databasePath: string,
    { settings, readStatus, writeStatus, now = Date.now, run = runBackupWorker }: ScheduledBackupDeps
): ScheduledBackups {
    const directory = backupDirectoryFor(databasePath);
    const abort = new AbortController();
    const { signal } = abort;
    let running: Promise<void> | null = null;
    let status: BackupStatus | null = null;
    /** The status as clients last got it, as JSON. */
    let stored = '';

    const files = () => (existsSync(directory) ? listBackups(directory, 'scheduled') : []);

    /** Notes how the backups stand, and tells clients when that changed. */
    async function report(next: BackupStatus): Promise<void> {
        // Known here first: on a full disk the write below fails too, and the wait before the next try must still hold.
        status = next;
        const text = JSON.stringify(status);
        if (text !== stored && !signal.aborted) {
            await writeStatus(next);
            stored = text;
        }
    }

    async function fail(at: number, detail: { err: unknown } | { message: string }, noSpace: boolean): Promise<void> {
        log.error('The scheduled database backup failed; trying again in an hour', detail);
        await report({ lastAt: status.lastAt, failedAt: at, noSpace });
    }

    async function rotate(latest: string): Promise<void> {
        const { enabled, keep } = settings();
        // Switched off meanwhile: that deletes nothing.
        if (!enabled) {
            return;
        }
        for (const name of backupsToDelete(files(), latest, keep)) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- one large file at a time
            await rm(path.join(directory, name), { force: true });
        }
    }

    async function backUp(at: number): Promise<void> {
        const name = backupFileName(new Date(at), 'scheduled');
        const destination = path.join(directory, name);
        const startedAt = performance.now();
        let reply: BackupWorkerReply;
        try {
            await mkdir(directory, { recursive: true });
            reply = hasRoom(databasePath, directory)
                ? await run({ source: databasePath, destination }, signal)
                : { ok: false, error: 'there is not enough free space on the disk', noSpace: true };
        } catch (err) {
            reply = { ok: false, error: describeError(err), noSpace: false };
        }
        await removeLeftovers(directory);
        if (signal.aborted) {
            return;
        }
        if (reply.ok === false) {
            await fail(at, { message: reply.error }, reply.noSpace);
            return;
        }
        log.info(
            `Scheduled database backup written to ${destination} ` +
                `(${formatBytes(reply.bytes)} from ${formatBytes(reply.snapshotBytes)}, ` +
                `${Math.round(performance.now() - startedAt)}ms).`
        );
        await rotate(name).catch((err) => log.warn('Could not delete an old scheduled backup', { err }));
        await report({ lastAt: at, failedAt: null, noSpace: false });
    }

    async function look(): Promise<void> {
        if (status === null) {
            await removeLeftovers(directory);
            status = await readStatus();
            stored = JSON.stringify(status);
        }
        const { enabled, hours } = settings();
        const { failedAt, noSpace } = status;
        const at = now();
        let times: number[];
        try {
            times = files().map(backupTime);
        } catch (err) {
            // Without the list nothing says when one is due, or which to delete: none is made.
            if (enabled && isBackupDue(at, [], failedAt, hours)) {
                await fail(at, { err }, false);
            }
            return;
        }
        // Files may have been deleted by hand, or the database be another server's.
        await report({ lastAt: times.at(-1) ?? null, failedAt, noSpace });
        if (!signal.aborted && enabled && isBackupDue(at, times, failedAt, hours)) {
            await backUp(at);
        }
    }

    function check(): Promise<void> {
        if (signal.aborted) {
            return running ?? Promise.resolve();
        }
        running ??= look()
            .catch((err) => {
                // Closing the database refuses a status write still waiting: the next start reads the files again.
                if (!signal.aborted) {
                    log.warn('Could not look after the scheduled backups', { err });
                }
            })
            .finally(() => {
                running = null;
            });
        return running;
    }

    const timer = setInterval(() => void check(), BACKUP_CHECK_MS);
    timer.unref();

    return {
        check,
        async stop() {
            clearInterval(timer);
            abort.abort();
            await running;
        }
    };
}

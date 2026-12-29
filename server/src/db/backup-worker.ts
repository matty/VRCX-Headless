/**
 * Makes one scheduled backup for `scheduled-backup.ts`, off the main thread:
 * `VACUUM INTO` and the integrity check are synchronous and take as long as
 * the database is large. It reads on a read-only connection of its own, and in
 * WAL mode a reader does not hold up the writer. Runs without the loader hook,
 * so nothing it imports may need one.
 *
 * Unlike the start-up copy there is no raw copy to fall back to: the live file
 * changes while it would be read, so the result could be damaged and still
 * look like a backup. Any failure leaves no file.
 */
import { createReadStream, createWriteStream, renameSync, rmSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';
import { parentPort, workerData } from 'node:worker_threads';
import { createGzip } from 'node:zlib';

import { describeError } from '../log.ts';
import { emptyRequestRecord } from './backup.ts';

/** What the worker is given (`workerData`). */
export type BackupJob = { source: string; destination: string };

export type BackupWorkerReply =
    | { ok: true; bytes: number; snapshotBytes: number }
    | { ok: false; error: string; noSpace: boolean };

function snapshot(source: string, destination: string): void {
    const db = new DatabaseSync(source, { readOnly: true, timeout: 5000 });
    try {
        db.exec(`VACUUM INTO '${destination.replaceAll("'", "''")}'`);
    } finally {
        db.close();
    }
}

function check(file: string): void {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
        const verdict = Object.values(db.prepare('PRAGMA quick_check').get() ?? {})[0];
        if (verdict !== 'ok') {
            throw new Error(`the copy failed its integrity check (${String(verdict)})`);
        }
    } finally {
        db.close();
    }
}

async function run({ source, destination }: BackupJob): Promise<BackupWorkerReply> {
    const work = `${destination}.work`;
    const partial = `${destination}.part`;
    try {
        snapshot(source, work);
        emptyRequestRecord(work);
        check(work);
        const snapshotBytes = statSync(work).size;
        // On disk before it gets its name, so a power cut cannot leave a cut-off file that looks finished.
        await pipeline(createReadStream(work), createGzip(), createWriteStream(partial, { flush: true }));
        const bytes = statSync(partial).size;
        rmSync(work, { force: true });
        renameSync(partial, destination);
        return { ok: true, bytes, snapshotBytes };
    } catch (err) {
        const { code, errcode } = err as { code?: string; errcode?: number };
        // 13 is SQLITE_FULL.
        return { ok: false, error: describeError(err), noSpace: errcode === 13 || code === 'ENOSPC' };
    }
}

const reply = await run(workerData as BackupJob);
// oxlint-disable-next-line unicorn/require-post-message-target-origin -- worker_threads, not window: the second argument is a transfer list
parentPort?.postMessage(reply);

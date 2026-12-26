/**
 * Makes the copy `export.ts` sends, off the main thread: SQLite's and the
 * checksum's work would otherwise hold the event loop for as long as the
 * database is large. Runs without the loader hook, so it imports only Node's
 * own modules and types.
 */
import { createHash } from 'node:crypto';
import { closeSync, openSync, readSync, rmSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

import type { ExportJob, ExportWorkerReply } from './export.ts';

const HASH_CHUNK = 1024 * 1024;

function vacuumInto(source: string, destination: string): void {
    const db = new DatabaseSync(source, { readOnly: true, timeout: 5000 });
    try {
        db.exec(`VACUUM INTO '${destination.replaceAll("'", "''")}'`);
    } finally {
        db.close();
    }
}

function scrub(job: ExportJob): void {
    const db = new DatabaseSync(job.scrubbed);
    try {
        // A copy nobody keeps: no journal on disk to hold what is deleted.
        db.exec('PRAGMA journal_mode = MEMORY');
        db.exec('PRAGMA secure_delete = ON');
        const remove = db.prepare('DELETE FROM configs WHERE lower(`key`) = ?');
        for (const row of job.droppedConfigRows) {
            remove.run(row.toLowerCase());
        }
        for (const table of job.droppedTables) {
            db.exec(`DROP TABLE IF EXISTS \`${table}\``);
        }
    } finally {
        db.close();
    }
}

/** The copy's schema version, once SQLite has found nothing wrong with it. */
function check(job: ExportJob): number {
    const db = new DatabaseSync(job.result, { readOnly: true });
    try {
        const verdict = Object.values(db.prepare('PRAGMA quick_check').get() ?? {})[0];
        if (verdict !== 'ok') {
            throw new Error(`the copy failed its integrity check (${String(verdict)})`);
        }
        const row = db.prepare('SELECT `value` FROM configs WHERE `key` = ?').get(job.versionRow);
        const version = Number(row?.value);
        if (!Number.isInteger(version) || version <= 0) {
            throw new Error('the database has no VRCX schema version');
        }
        return version;
    } finally {
        db.close();
    }
}

function sha256(file: string): string {
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(HASH_CHUNK);
    const fd = openSync(file, 'r');
    try {
        for (let read = readSync(fd, buffer); read > 0; read = readSync(fd, buffer)) {
            hash.update(buffer.subarray(0, read));
        }
    } finally {
        closeSync(fd);
    }
    return hash.digest('hex');
}

function run(job: ExportJob): ExportWorkerReply {
    try {
        vacuumInto(job.source, job.scrubbed);
        scrub(job);
        vacuumInto(job.scrubbed, job.result);
        // Gone before the slow transfer, not after it.
        rmSync(job.scrubbed, { force: true });
        const schemaVersion = check(job);
        return { ok: true, size: statSync(job.result).size, sha256: sha256(job.result), schemaVersion };
    } catch (err) {
        const { message, code, errcode } = err as Error & { code?: string; errcode?: number };
        // 13 is SQLITE_FULL.
        return { ok: false, error: message, diskFull: errcode === 13 || code === 'ENOSPC' };
    }
}

// oxlint-disable-next-line unicorn/require-post-message-target-origin -- worker_threads, not window: the second argument is a transfer list
parentPort?.postMessage(run(workerData as ExportJob));

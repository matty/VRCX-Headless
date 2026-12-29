/**
 * The copy of the server's database a desktop takes when it goes back to
 * local mode (`GET /api/export`, the other direction from `import.ts`).
 *
 * A one-off worker thread (`export-worker.ts`) makes it, on connections of
 * its own: in WAL mode a reader does not hold up the writer, so the server
 * keeps recording while the copy is made. The copy leaves out what belongs to
 * the server or signs in as the user (docs/decisions/0021): the server's own
 * config keys, the VRChat session, the saved VRChat logins and the tables
 * listed in {@link EXPORT_DROPPED_TABLES}.
 *
 * Deleting those from a copy would leave them readable in its free pages, so
 * there are two copies: the first is scrubbed, and the second is a
 * `VACUUM INTO` of the first, which carries over rows, never free pages. Only
 * the second is sent. Both live in a folder of their own next to the database
 * that only this user can open, removed when the request ends however it ends;
 * {@link removeLeftoverExports} clears what a killed server left behind.
 */
import { createReadStream, existsSync, mkdtempSync, readdirSync, rmSync, statfsSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { Worker } from 'node:worker_threads';

import { SCHEDULED_BACKUP_STATUS_KEY } from '../../../shared/protocol/settings-keys.ts';
import { log } from '../log.ts';
import { PRIMARY_PASSWORD_KEY, SAVED_CREDENTIALS_KEY, SERVER_ONLY_CONFIG_KEYS } from '../rpc-access.ts';
import { configRowKey } from './import.ts';

/**
 * Config keys the copy leaves out: everything a client may never read, and
 * the saved logins. The primary-password flag goes with the logins it
 * encrypts: left on, upstream would ask for a password that unlocks nothing.
 */
export const EXPORT_DROPPED_CONFIG_KEYS: readonly string[] = [
    ...SERVER_ONLY_CONFIG_KEYS,
    SAVED_CREDENTIALS_KEY,
    PRIMARY_PASSWORD_KEY,
    // This server's backups, which the copy's next server does not have.
    SCHEDULED_BACKUP_STATUS_KEY
];

/**
 * Tables the copy leaves out, with why. `server/test/http-export.test.ts` fails
 * on a table the server creates that is neither here nor in
 * {@link EXPORT_KEPT_TABLES}.
 */
export const EXPORT_DROPPED_TABLES: Readonly<Record<string, string>> = {
    cookies: "the VRChat session; the desktop's WebApi creates the table again",
    revoked_session: "sessions signed with this server's secret",
    rpc_request: "clients' requests and their replies",
    config_version: "this server's change counters",
    device: "this server's desktops",
    device_dead_letter: "this server's desktops",
    device_api_location: "this server's desktops",
    public_user_cache: 'fetched from VRChat again',
    seen_avatars: 'rebuilt from the feed by the next server',
    seen_avatars_meta: 'rebuilt from the feed by the next server'
};

/** Tables only the server uses that the copy keeps, for a later move back to a server. */
export const EXPORT_KEPT_TABLES: Readonly<Record<string, string>> = {
    discord_ids: 'typed in by the user, nowhere else',
    entity_cache: 'the last known data of worlds, avatars and groups VRChat has since deleted',
    entity_cache_meta: 'goes with entity_cache'
};

/** An export that failed, with the HTTP status it is answered with when nothing has been sent yet. */
export class ExportError extends Error {
    readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.name = 'ExportError';
        this.status = status;
    }
}

export type DatabaseExport = {
    size: number;
    sha256: string;
    schemaVersion: number;
    /** The copy's bytes. */
    read: () => Readable;
};

/** What the worker is given (`workerData`). */
export type ExportJob = {
    source: string;
    scrubbed: string;
    result: string;
    droppedConfigRows: string[];
    droppedTables: string[];
    versionRow: string;
};

export type ExportWorkerReply =
    | { ok: true; size: number; sha256: string; schemaVersion: number }
    | { ok: false; error: string; diskFull: boolean };

const WORKER_URL = new URL('./export-worker.ts', import.meta.url);
const NO_SPACE = 'The server does not have enough free disk space to prepare the copy.';

let exportInProgress = false;

function exportFolderPrefix(databasePath: string): string {
    return `${path.basename(databasePath)}.export-`;
}

/** The two copies together can take twice the database, its write-ahead log included. */
function assertFreeSpace(databasePath: string): void {
    const wal = `${databasePath}-wal`;
    const needed = 2 * (statSync(databasePath).size + (existsSync(wal) ? statSync(wal).size : 0));
    const { bavail, bsize } = statfsSync(path.dirname(databasePath));
    if (bavail * bsize < needed) {
        throw new ExportError(507, NO_SPACE);
    }
}

function runWorker(job: ExportJob, signal: AbortSignal): Promise<ExportWorkerReply> {
    return new Promise((resolve, reject) => {
        // No loader hook, as the writer worker: it imports nothing of upstream's.
        const worker = new Worker(WORKER_URL, { workerData: job, execArgv: [] });
        let reply: ExportWorkerReply | undefined;
        // Takes effect once SQLite returns from the statement it is in.
        const stop = () => void worker.terminate();
        signal.addEventListener('abort', stop, { once: true });
        worker.on('message', (message: ExportWorkerReply) => {
            reply = message;
        });
        worker.on('error', reject);
        // Settled at its exit only, so nothing still writes into the folder when it is removed.
        worker.on('exit', () => {
            signal.removeEventListener('abort', stop);
            if (reply) {
                resolve(reply);
            } else {
                reject(new Error('The export stopped before it finished.'));
            }
        });
        if (signal.aborted) {
            stop();
        }
    });
}

export type ExportRun = {
    /** Resolves with the finished copy; rejects with an {@link ExportError}. */
    ready: Promise<DatabaseExport>;
    /** Stops the work if it still runs, removes the copies and lets the next export start. */
    end: () => Promise<void>;
};

/**
 * Starts a copy of the database at `databasePath`. The caller must call
 * `end()` whatever happens.
 *
 * @throws {ExportError} When one is already running, or the disk cannot hold it
 */
export function startExport(databasePath: string): ExportRun {
    if (exportInProgress) {
        throw new ExportError(409, 'Another copy of the database is being made. Try again when it is done.');
    }
    assertFreeSpace(databasePath);
    // mkdtemp makes the folder with mode 0700.
    const folder = mkdtempSync(path.join(path.dirname(databasePath), exportFolderPrefix(databasePath)));
    exportInProgress = true;
    const abort = new AbortController();
    const result = path.join(folder, 'VRCX.sqlite3');
    const worker = runWorker(
        {
            source: databasePath,
            scrubbed: path.join(folder, 'scrubbed.sqlite3'),
            result,
            droppedConfigRows: EXPORT_DROPPED_CONFIG_KEYS.map(configRowKey),
            droppedTables: Object.keys(EXPORT_DROPPED_TABLES),
            versionRow: configRowKey('VRCX_databaseVersion')
        },
        abort.signal
    );
    const ready = worker.then(
        (reply) => {
            if (reply.ok === false) {
                log.error('Could not make a copy of the database for a client', { message: reply.error });
                throw reply.diskFull
                    ? new ExportError(507, NO_SPACE)
                    : new ExportError(500, `The server could not copy its database: ${reply.error}`);
            }
            const { size, sha256, schemaVersion } = reply;
            return { size, sha256, schemaVersion, read: () => createReadStream(result) };
        },
        (err: Error) => {
            throw new ExportError(500, err.message);
        }
    );
    // A caller that ends the run early never looks at the result.
    ready.catch(() => {});
    let ended: Promise<void> | null = null;
    return {
        ready,
        end() {
            ended ??= (async () => {
                abort.abort();
                await worker.catch(() => {});
                try {
                    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
                } catch (err) {
                    log.warn('Could not remove a finished database copy; the next start removes it', {
                        folder,
                        err
                    });
                } finally {
                    exportInProgress = false;
                }
            })();
            return ended;
        }
    };
}

/** Removes the copies a killed server left. Call with the database's write lock held. */
export function removeLeftoverExports(databasePath: string): void {
    const directory = path.dirname(databasePath);
    const prefix = exportFolderPrefix(databasePath);
    try {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
            if (entry.isDirectory() && entry.name.startsWith(prefix)) {
                rmSync(path.join(directory, entry.name), { recursive: true, force: true });
                log.info(`Removed a database copy left by an interrupted export: ${entry.name}`);
            }
        }
    } catch (err) {
        log.warn('Could not remove a database copy left by an interrupted export', {
            err
        });
    }
}

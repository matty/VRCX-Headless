/**
 * The copy of the database taken between stopping the old server and starting the new one. A new version may migrate
 * the database, and the old one refuses a migrated database, so going back needs the copy.
 *
 * It lies next to the database, so putting it back is a rename. Every step can be run again after being cut off.
 */
import {
    closeSync,
    constants,
    copyFileSync,
    existsSync,
    fsyncSync,
    openSync,
    renameSync,
    rmSync,
    statfsSync,
    statSync
} from 'node:fs';
import path from 'node:path';

import { flushDirectory } from './versions.ts';

const SUFFIX = '.before-update';
/** Left free besides the copy, for the new version's own writes. */
const MARGIN_BYTES = 64 * 1024 * 1024;
const WAL = '-wal';

const sizeOf = (file: string) => (existsSync(file) ? statSync(file).size : 0);

export function hasRoomForSnapshot(databasePath: string): boolean {
    const { bavail, bsize } = statfsSync(path.dirname(databasePath));
    return bavail * bsize > sizeOf(databasePath) + sizeOf(databasePath + WAL) + MARGIN_BYTES;
}

/** Copies the database of a stopped server. A log file is left only by an unclean stop, and belongs to the copy. */
export function takeSnapshot(databasePath: string): void {
    dropSnapshot(databasePath);
    for (const part of [WAL, '']) {
        if (existsSync(databasePath + part)) {
            // A clone where the file system has them, which takes no time or space.
            const copy = databasePath + SUFFIX + part;
            copyFileSync(databasePath + part, copy, constants.COPYFILE_FICLONE);
            // On disk before the new version may change the original.
            const fd = openSync(copy, 'r+');
            fsyncSync(fd);
            closeSync(fd);
        }
    }
    flushDirectory(path.dirname(databasePath));
}

/** Puts the copy back in place of the database. Does nothing when there is no copy (any more). */
export function restoreSnapshot(databasePath: string): void {
    const copy = databasePath + SUFFIX;
    if (existsSync(copy)) {
        // The new version's log and index must not be applied to the old database.
        rmSync(databasePath + WAL, { force: true });
        rmSync(`${databasePath}-shm`, { force: true });
        renameSync(copy, databasePath);
        flushDirectory(path.dirname(databasePath));
    }
    // After the database: a cut-off restore has only this left to do.
    if (existsSync(copy + WAL)) {
        renameSync(copy + WAL, databasePath + WAL);
        flushDirectory(path.dirname(databasePath));
    }
}

export function dropSnapshot(databasePath: string): void {
    for (const part of ['', WAL]) {
        rmSync(databasePath + SUFFIX + part, { force: true });
    }
}

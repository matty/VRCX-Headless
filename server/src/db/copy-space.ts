/**
 * Disk space for a copy of the live database. A scheduled backup and a
 * desktop's export can run together, and each writes for a while before the
 * disk shows it, so each counts what the other has reserved. A full disk would
 * stop the live database from being written.
 */
import { existsSync, statfsSync, statSync } from 'node:fs';

let reserved = 0;

/**
 * Reserves room in `directory` for two copies of the database, its
 * write-ahead log included: what a backup and an export each need at most.
 *
 * @returns Gives the space back; null when there is not enough
 */
export function reserveCopySpace(databasePath: string, directory: string): (() => void) | null {
    const wal = `${databasePath}-wal`;
    const needed = 2 * (statSync(databasePath).size + (existsSync(wal) ? statSync(wal).size : 0));
    const { bavail, bsize } = statfsSync(directory);
    if (bavail * bsize < reserved + needed) {
        return null;
    }
    reserved += needed;
    let held = true;
    return () => {
        if (held) {
            held = false;
            reserved -= needed;
        }
    };
}

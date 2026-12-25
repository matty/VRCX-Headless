/**
 * Refuses a database that a newer server has migrated. Upstream's migrations only go forward, and `migrate` takes any
 * version at or above its own for "nothing to do", so an older server would run on tables it does not know.
 *
 * Only upstream's schema version is compared: the fork's own tables have none.
 */
import { log } from '../log.ts';
import { readTargetDatabaseVersion } from './database.ts';
import { readConfigKeys } from './import.ts';

const VERSION_CONFIG_KEY = 'VRCX_databaseVersion';

/**
 * Call before anything writes to the database or copies it to `backups/`, so no start of an old server rotates out a
 * copy it could be restored from. Reads the file through a read-only connection.
 *
 * @throws When the database is at a newer schema version than this server's
 */
export function assertDatabaseNotNewer(
    databasePath: string,
    { targetVersion = readTargetDatabaseVersion() }: { targetVersion?: number } = {}
): void {
    let version: number;
    try {
        version = Number(readConfigKeys(databasePath, [VERSION_CONFIG_KEY]).get(VERSION_CONFIG_KEY));
    } catch (err) {
        // A damaged file still gets its raw safety copy, and opening it reports what is wrong.
        log.debug('Could not read the schema version before opening the database', {
            message: err instanceof Error ? err.message : String(err)
        });
        return;
    }
    if (version > targetVersion) {
        throw new Error(
            `This database was used by a newer server: it is at schema version ${version}, and this server knows ` +
                `versions up to ${targetVersion}. Nothing was changed. Update the server, or restore a start-up ` +
                'backup made before the newer server ran (server/README.md, "Startup database backups").'
        );
    }
}

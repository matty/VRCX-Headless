/**
 * Indexes the server adds for the reads clients wait on. Upstream indexes few
 * of the per-user history tables, so a friend's feed, a feed search or the
 * notification list reads the whole table, which on a few years of history
 * takes tens to hundreds of milliseconds each.
 *
 * Additive and server-owned, like `seen_avatars`: no table or statement of
 * upstream's changes, and a database taken back to upstream's app keeps working
 * (SQLite maintains the indexes; the app never names them).
 *
 * - `user_id` on the feed tables: one friend's (or a favourites group's) feed, and the newest row per friend. Not on
 *   online/offline, where upstream's own `(user_id, created_at)` does the same.
 * - The covering feed indexes: a search filters by date and by `LIKE` on the name columns, newest first. With every
 *   filtered column in the index only the matching rows are read from the table. `location` is left out: it is the
 *   longest column by far and made up a third of all these indexes, and only a search for a world or group id reads it,
 *   which without it takes two to three times as long.
 * - `created_at` on the notification tables: the newest N, by date.
 *
 * Not here: an index on `created_at` alone for the feed tables, which makes a
 * search with few matches slower than the full read it replaces.
 */
import sqliteService from '../../../vrcx-patched/src/services/sqlite.js';
import { log } from '../log.ts';
import { asText } from '../../../shared/protocol/text.ts';
import { ShutdownError } from './gateway.ts';
import { runAsSeparateCaller } from './scopes.ts';

/**
 * Partial on purpose. `user_id` is never null, but without the condition SQLite
 * also picks this index for a `GROUP BY user_id` over the whole table
 * (`getHotWorldFriendDetail`), and reading every row through an index is
 * several times slower than reading the table. A lookup by user still uses it.
 */
const BY_USER = '(user_id) WHERE user_id IS NOT NULL';

/** Table (without the user prefix), index suffix, and what is indexed. */
export const READ_INDEXES: readonly (readonly [table: string, suffix: string, definition: string])[] = [
    ['notifications', 'created_at', '(created_at)'],
    ['notifications_v2', 'created_at', '(created_at)'],
    ['feed_gps', 'user_id', BY_USER],
    ['feed_status', 'user_id', BY_USER],
    ['feed_bio', 'user_id', BY_USER],
    ['feed_avatar', 'user_id', BY_USER],
    ['feed_gps', 'search', '(created_at, display_name, world_name, group_name)'],
    ['feed_status', 'search', '(created_at, display_name, status, status_description)'],
    ['feed_avatar', 'search', '(created_at, display_name, avatar_name)'],
    ['feed_online_offline', 'search', '(created_at, display_name, world_name, group_name)']
];

/** The index's name; `vrcxh_` keeps it apart from any index upstream may add. */
export function readIndexName(userPrefix: string, table: string, suffix: string): string {
    return `vrcxh_${userPrefix}_${table}_${suffix}_idx`;
}

/**
 * Makes the server's indexes on a user's tables the ones listed above: drops
 * those no longer listed or defined differently, and creates those missing.
 * Each is a statement of its own, so other work gets the writer between two of
 * them. The space a dropped index leaves is reused, not given back to the disk.
 */
export async function createReadIndexes(userPrefix: string): Promise<void> {
    const startedAt = performance.now();
    const wanted = new Map(
        READ_INDEXES.map(([table, suffix, definition]) => {
            const name = readIndexName(userPrefix, table, suffix);
            // As SQLite keeps it in the schema: the text without `IF NOT EXISTS`.
            return [name, `CREATE INDEX ${name} ON ${userPrefix}_${table} ${definition}`];
        })
    );
    const existing = new Map<string, string>();
    await sqliteService.execute((row: any[]) => {
        const name = String(row[0]);
        if (name.startsWith(`vrcxh_${userPrefix}_`)) {
            existing.set(name, String(row[1]));
        }
    }, "SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND name LIKE 'vrcxh\\_%' ESCAPE '\\'");
    const stale = [...existing].filter(([name, sql]) => wanted.get(name) !== sql).map(([name]) => name);
    const missing = [...wanted].filter(([name, sql]) => existing.get(name) !== sql).map(([, sql]) => sql);
    for (const statement of [...stale.map((name) => `DROP INDEX IF EXISTS ${name}`), ...missing]) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- in turn, so other work gets the writer in between
        await sqliteService.executeNonQuery(statement.replace(/^CREATE INDEX /, 'CREATE INDEX IF NOT EXISTS '));
    }
    if (stale.length + missing.length > 0) {
        log.info(
            `Created ${missing.length} read indexes and dropped ${stale.length} in ${Math.round(performance.now() - startedAt)} ms`
        );
    }
}

/**
 * Creates the indexes in the background after each login, when the user's
 * tables exist and their prefix is known (same hook as `../seen-avatars.ts`).
 *
 * @param database The real `database` facade
 */
export function installReadIndexes(database: Record<string, Function>, dbVars: { userPrefix: string }): void {
    const originalInit = database.initUserTables.bind(database);
    database.initUserTables = async function readIndexesInit(userId) {
        const result = await originalInit(userId);
        // Not awaited, and a caller of its own: see `installEntityCacheBackfill`.
        runAsSeparateCaller(() => createReadIndexes(dbVars.userPrefix)).catch((err) => {
            const message = err instanceof Error ? err.message : asText(err);
            if (err instanceof ShutdownError) {
                log.debug(`Read index creation stopped by shutdown: ${message}`);
                return;
            }
            log.warn(`Read index creation failed: ${message}`);
        });
        return result;
    };
}

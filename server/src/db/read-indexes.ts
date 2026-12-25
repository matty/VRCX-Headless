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
 * - `user_id` on the feed tables: one friend's (or a favourites group's) feed, and the newest row per friend.
 * - The covering feed indexes: a search filters by date and by `LIKE` on the name columns, newest first. With every
 *   filtered column in the index only the matching rows are read from the table. `location` is there for the search by
 *   instance, which would otherwise pick the index and then read every row through it.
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
    ['feed_online_offline', 'user_id', BY_USER],
    ['feed_gps', 'search', '(created_at, display_name, world_name, group_name, location)'],
    ['feed_status', 'search', '(created_at, display_name, status, status_description)'],
    ['feed_avatar', 'search', '(created_at, display_name, avatar_name)'],
    ['feed_online_offline', 'search', '(created_at, display_name, world_name, group_name, location)']
];

/** The index's name; `vrcxh_` keeps it apart from any index upstream may add. */
export function readIndexName(userPrefix: string, table: string, suffix: string): string {
    return `vrcxh_${userPrefix}_${table}_${suffix}_idx`;
}

/**
 * Creates the indexes a user's tables lack. Each is a statement of its own, so
 * other work gets the writer between two of them.
 */
export async function createReadIndexes(userPrefix: string): Promise<void> {
    const startedAt = performance.now();
    const existing = new Set<string>();
    await sqliteService.execute((row: any[]) => {
        existing.add(String(row[0]));
    }, "SELECT name FROM sqlite_schema WHERE type = 'index' AND name LIKE 'vrcxh\\_%' ESCAPE '\\'");
    let created = 0;
    for (const [table, suffix, definition] of READ_INDEXES) {
        const name = readIndexName(userPrefix, table, suffix);
        if (existing.has(name)) {
            continue;
        }
        // oxlint-disable-next-line eslint/no-await-in-loop -- in turn, so other work gets the writer in between
        await sqliteService.executeNonQuery(
            `CREATE INDEX IF NOT EXISTS ${name} ON ${userPrefix}_${table} ${definition}`
        );
        created++;
    }
    if (created > 0) {
        log.info(`Created ${created} read indexes in ${Math.round(performance.now() - startedAt)} ms`);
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

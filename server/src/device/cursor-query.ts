/**
 * Where the log replay starts for a device the server has never seen: the
 * later of 24 hours ago and the newest game-log row that came from a log.
 *
 * `newestDeviceLogRowAt` follows upstream's `getLastDateGameLogDatabase`
 * (`src/services/database/gameLog.js:1134-1164` at upstream's pin): from each of the six
 * game-log tables, the `created_at` of the row with the highest `id` (not the
 * latest time), then the latest of those. It differs in three ways:
 *
 * - Rows the server stamped with its own clock are skipped (those in `device_api_location`, matched by id and
 *   `created_at`: `gamelog_location` ids are not AUTOINCREMENT, so a deleted row's id can come back on a row a log
 *   wrote). The API path writes a world join stamped a moment after the game wrote the same join to its log; taken as
 *   the newest row, it would put the cursor after the log's own join line and the burst of players joining with it, and
 *   the visit would never be stored from the log.
 * - Rows later than both the server's and the device's clock are skipped per table, where upstream drops only the final
 *   answer: a clock that ran ahead leaves such rows, and starting after them would skip every line until the clock
 *   caught up.
 * - Upstream ignores a newest row more than a day old and replays nothing; the server replays the last 24 hours instead.
 */
import type { SQLiteContract } from '../db/database.ts';
import { API_ROW_LIFETIME_MS, type ApiRowKind } from './store.ts';

/** The six game-log tables upstream reads, with the kind of server-stamped row each can hold. */
const TABLES: [table: string, serverStamped: ApiRowKind | null][] = [
    ['gamelog_location', 'apiLocation'],
    ['gamelog_join_leave', 'serverClose'],
    ['gamelog_portal_spawn', null],
    ['gamelog_event', null],
    ['gamelog_video_play', null],
    ['gamelog_resource_load', null]
];

/** How far past the device's clock a line's time may be and still count as read on time. */
export const FUTURE_TOLERANCE_MS = 5 * 60_000;

/**
 * The `created_at` of the newest stored game-log row a device's log wrote, or null if there is none.
 *
 * @param now The later of the server's time and the device's; rows past it are skipped
 */
export async function newestDeviceLogRowAt(sql: SQLiteContract, now: number = Date.now()): Promise<string | null> {
    const latest = new Date(now + FUTURE_TOLERANCE_MS).toJSON();
    const newest = await Promise.all(
        TABLES.map(async ([table, kind]) => {
            const skip =
                kind === null
                    ? ''
                    : ` AND NOT EXISTS (SELECT 1 FROM device_api_location AS api WHERE api.kind = @kind ` +
                      `AND api.id = ${table}.id AND api.created_at = ${table}.created_at)`;
            const rows = await sql.Execute(
                `SELECT created_at FROM ${table} WHERE created_at <= @latest${skip} ORDER BY id DESC LIMIT 1`,
                { '@kind': kind, '@latest': latest }
            );
            return rows.length > 0 && typeof rows[0][0] === 'string' ? rows[0][0] : null;
        })
    );
    const found = newest.filter((at): at is string => at !== null);
    found.sort();
    return found.at(-1) ?? null;
}

/**
 * The cursor an unseen device replays its log from, as a game-log `created_at`.
 *
 * @param latest The later of the server's time and the device's
 */
export async function unseenDeviceCursor(
    sql: SQLiteContract,
    now: number = Date.now(),
    latest: number = now
): Promise<string> {
    const floor = new Date(now - API_ROW_LIFETIME_MS).toJSON();
    const newest = await newestDeviceLogRowAt(sql, latest);
    return newest !== null && newest > floor ? newest : floor;
}

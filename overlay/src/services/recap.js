/**
 * Fork-only. The numbers of the Recap page: what `VRCX.sqlite3` holds about one stretch of time, aggregated in SQL
 * so the reply stays small whatever the size of the database. It only reads.
 *
 * This file runs wherever the database is: in the desktop client in local mode, and on the VRCX server, which
 * answers its clients from it (`server/src/features/recap.ts`). The browser client and the desktop's headless mode
 * replace it with a call to the server (`client-web/shims/recap.ts`).
 *
 * What the tables mean here:
 *
 * - `gamelog_location` has a row per visit, `created_at` at its start; `time` stays 0 until the visit's end is seen.
 * - `gamelog_join_leave` has a row for each arrival and each departure; only `OnPlayerLeft` has a `time`, the length of
 *   the stay it ends.
 *
 * No query may answer NULL: the desktop's .NET binding hands one over as an empty object.
 *
 * A stay is counted for the part of it inside the period. One whose end was never seen counts as a visit or a
 * meeting without any time, and is reported (`unendedVisits`) rather than guessed.
 */
import { dbVars } from './database';
import { now as lastKnownNow } from '../shared/utils/clock.js';
import { useGameStore } from '../stores/game';
import { useLocationStore } from '../stores/location';

import sqliteService from './sqlite.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The longest period: a leap year, and the hour a change of time zone rules can add. */
const MAX_RANGE_MS = 367 * DAY_MS;
/** The latest moment a period may end: far past any use, and well inside what a date can hold. */
const MAX_TIME_MS = Date.UTC(3000, 0, 1);
/**
 * No stay in an instance is longer than this; a longer `time` is damaged and counts as unknown. It is also how far
 * around the period to look for a stay that crosses one of its limits.
 */
const MAX_STAY_MS = 7 * DAY_MS;
/** The most days one recap splits its time into: a leap year. */
const MAX_DAYS = 366;
/** How far before the period to look for friends you used to meet. */
const NOT_SEEN_LOOKBACK_MS = 366 * DAY_MS;

const TOP_ROWS = 10;
const NEW_FRIEND_ROWS = 50;

/** A `created_at` column as epoch milliseconds. */
const ms = (column) => `CAST(ROUND((julianday(${column}) - 2440587.5) * 86400000.0) AS INTEGER)`;
/** The length of the stay a row records, or 0 when its end was not seen or it cannot be true. */
const stay = (column) => `CASE WHEN ${column} BETWEEN 1 AND ${MAX_STAY_MS} THEN ${column} ELSE 0 END`;
/** How much of a stay lies inside the period. */
const INSIDE = 'MAX(0, MIN(start_ms + stay_ms, @to_ms) - MAX(start_ms, @from_ms))';

/**
 * @typedef {{ from: number; to: number; days?: number[] }} RecapRange The period, in epoch milliseconds, `to` not
 *   included, and optionally the midnights inside it, to have the time per day as well
 *
 * @typedef {{ location: string; startedAt: number; now: number }} OpenVisit The visit in progress
 *
 * @typedef {{ worldId: string; worldName: string; timeMs: number; visits: number }} RecapWorld
 *
 * @typedef {{ userId: string; displayName: string; timeMs: number; instances: number }} RecapPerson
 *
 * @typedef {{
 *     from: number;
 *     to: number;
 *     firstRecordedAt: number | null;
 *     timeMs: number;
 *     visits: number;
 *     unendedVisits: number;
 *     worldCount: number;
 *     worlds: RecapWorld[];
 *     peopleCount: number;
 *     people: RecapPerson[];
 *     newFriendCount: number;
 *     newFriends: { userId: string; displayName: string; since: number }[];
 *     notSeenSince: number;
 *     notSeenCount: number;
 *     notSeen: { userId: string; displayName: string; lastSeen: number; timeMs: number }[];
 *     days?: number[];
 * }} Recap
 *   `days` is the time in each day asked for, in milliseconds
 */

/**
 * @param {unknown} range
 * @returns {RecapRange}
 */
function checkRange(range) {
    const { from, to, days } = /** @type {any} */ (range ?? {});
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to > MAX_TIME_MS) {
        throw new TypeError('A recap takes { from, to } in whole epoch milliseconds');
    }
    if (from >= to || to - from > MAX_RANGE_MS) {
        throw new RangeError('A recap covers at most a year, and must end after it starts');
    }
    if (days === undefined) {
        return { from, to };
    }
    if (!Array.isArray(days) || days.length === 0 || days.length > MAX_DAYS) {
        throw new TypeError(`A recap splits its time into 1 to ${MAX_DAYS} days`);
    }
    if (days.some((day, i) => !Number.isSafeInteger(day) || day < from || day >= to || (i > 0 && day <= days[i - 1]))) {
        throw new RangeError('The days of a recap start inside its period, one after another');
    }
    return { from, to, days };
}

/** @returns {OpenVisit | null} The visit in progress, whose row has no length yet */
function currentVisit() {
    const { lastLocation } = useLocationStore();
    if (!useGameStore().isGameRunning || !lastLocation.date || !lastLocation.location) {
        return null;
    }
    return { location: lastLocation.location, startedAt: lastLocation.date, now: lastKnownNow() };
}

/**
 * @param {string} sql
 * @param {Record<string, unknown>} [args]
 * @returns {Promise<any[][]>}
 */
async function all(sql, args = {}) {
    /** @type {any[][]} */
    const rows = [];
    await sqliteService.execute((row) => rows.push(row), sql, args);
    return rows;
}

async function readVisits(args) {
    const rows = await all(
        `WITH visits AS (
            SELECT
                created_at,
                location,
                CASE
                    WHEN COALESCE(world_id, '') != '' THEN world_id
                    WHEN instr(location, ':') > 0 THEN substr(location, 1, instr(location, ':') - 1)
                    ELSE location
                END AS world,
                ${ms('created_at')} AS start_ms,
                CASE
                    WHEN created_at = @open_at AND location = @open_location THEN @open_ms
                    ELSE ${stay('time')}
                END AS stay_ms
            FROM gamelog_location
            WHERE created_at >= @scan_from AND created_at < @to AND COALESCE(location, '') != ''
        ),
        by_world AS (
            SELECT
                world,
                COUNT(*) AS visits,
                SUM(stay_ms = 0) AS unended,
                TOTAL(${INSIDE}) AS time_ms
            FROM visits
            WHERE created_at >= @from OR start_ms + stay_ms > @from_ms
            GROUP BY world
        )
        SELECT
            world,
            COALESCE(
                (SELECT n.world_name FROM gamelog_location n
                    WHERE n.world_id = world AND COALESCE(n.world_name, '') != ''
                    ORDER BY n.created_at DESC LIMIT 1),
                ''
            ),
            time_ms,
            visits,
            SUM(time_ms) OVER (),
            SUM(visits) OVER (),
            SUM(unended) OVER (),
            SUM(world GLOB 'wrld_*') OVER ()
        FROM by_world
        ORDER BY world GLOB 'wrld_*' DESC, time_ms DESC, visits DESC, world
        LIMIT @limit`,
        { ...args, '@limit': TOP_ROWS }
    );
    const [, , , , timeMs = 0, visits = 0, unendedVisits = 0, worldCount = 0] = rows[0] ?? [];
    return {
        timeMs,
        visits,
        unendedVisits,
        worldCount,
        // Anything else is a test world or a row with no world: in the totals, but there is no world to show.
        worlds: rows
            .filter(([worldId]) => worldId.startsWith('wrld_'))
            .map(([worldId, worldName, time, count]) => ({ worldId, worldName, timeMs: time, visits: count }))
    };
}

/**
 * Midnights are the person's, so the rows are split here and not in SQL, which knows only UTC.
 *
 * @param {Record<string, unknown>} args
 * @param {number[]} days
 * @param {number} to
 */
async function readDays(args, days, to) {
    const rows = await all(
        `SELECT
            ${ms('created_at')},
            CASE WHEN created_at = @open_at AND location = @open_location THEN @open_ms ELSE ${stay('time')} END
        FROM gamelog_location
        WHERE created_at >= @scan_from AND created_at < @to AND COALESCE(location, '') != ''
        ORDER BY created_at`,
        args
    );
    const times = days.map(() => 0);
    let first = 0;
    for (const [start, stayMs] of rows) {
        while (first + 1 < days.length && days[first + 1] <= start) {
            first++;
        }
        const end = start + stayMs;
        for (let i = first; i < days.length && days[i] < end; i++) {
            times[i] += Math.max(0, Math.min(end, days[i + 1] ?? to) - Math.max(start, days[i]));
        }
    }
    return times;
}

async function readPeople(args) {
    // Logs from before VRChat wrote user ids name a person only; the id is taken from a later row, as upstream does.
    const rows = await all(
        `WITH stays AS (
            SELECT
                COALESCE(user_id, '') AS user_id,
                display_name,
                location,
                created_at,
                ${ms('created_at')} - (CASE WHEN type = 'OnPlayerLeft' THEN ${stay('time')} ELSE 0 END) AS start_ms,
                CASE WHEN type = 'OnPlayerLeft' THEN ${stay('time')} ELSE 0 END AS stay_ms
            FROM gamelog_join_leave
            WHERE created_at >= @from AND created_at < @scan_to
            UNION ALL
            SELECT COALESCE(j.user_id, ''), j.display_name, j.location, j.created_at,
                ${ms('j.created_at')}, @open_end_ms - ${ms('j.created_at')}
            FROM gamelog_join_leave j
            WHERE j.created_at >= @open_at AND j.created_at < @to
                AND j.type = 'OnPlayerJoined' AND j.location = @open_location
                AND NOT EXISTS (
                    SELECT 1 FROM gamelog_join_leave l
                    WHERE l.display_name = j.display_name AND l.location = j.location
                        AND (l.created_at > j.created_at OR (l.created_at = j.created_at AND l.id > j.id))
                )
        ),
        inside AS (
            SELECT user_id, display_name, location, created_at, ${INSIDE} AS inside_ms FROM stays
            WHERE start_ms < @to_ms AND (stay_ms = 0 OR start_ms + stay_ms > @from_ms)
        ),
        names AS MATERIALIZED (
            SELECT display_name, (
                SELECT n.user_id FROM gamelog_join_leave n
                WHERE n.display_name = unnamed.display_name AND n.user_id != ''
                ORDER BY n.created_at DESC LIMIT 1
            ) AS user_id
            FROM (SELECT DISTINCT display_name FROM inside WHERE user_id = '') unnamed
        ),
        by_person AS (
            SELECT
                COALESCE(NULLIF(i.user_id, ''), n.user_id, '') AS person,
                COALESCE(i.display_name, '') AS display_name,
                MAX(i.created_at) AS last_at,
                TOTAL(i.inside_ms) AS time_ms,
                COUNT(DISTINCT NULLIF(i.location, '')) AS instances
            FROM inside i LEFT JOIN names n ON i.user_id = '' AND n.display_name = i.display_name
            GROUP BY person, CASE WHEN person = '' THEN i.display_name END
        )
        SELECT person, display_name, time_ms, instances, COUNT(*) OVER ()
        FROM by_person
        WHERE person != @me AND (person != '' OR display_name != '')
        ORDER BY time_ms DESC, instances DESC, last_at DESC
        LIMIT @limit`,
        { ...args, '@me': dbVars.userId || 'nobody', '@limit': TOP_ROWS }
    );
    return {
        peopleCount: rows[0]?.[4] ?? 0,
        people: rows.map(([userId, displayName, timeMs, instances]) => ({ userId, displayName, timeMs, instances }))
    };
}

async function readNewFriends(prefix, args) {
    const rows = await all(
        `SELECT h.user_id, COALESCE(NULLIF(c.display_name, ''), h.display_name, ''), ${ms('MAX(h.created_at)')},
            COUNT(*) OVER ()
        FROM ${prefix}_friend_log_history h JOIN ${prefix}_friend_log_current c ON c.user_id = h.user_id
        WHERE h.type = 'Friend' AND h.created_at >= @from AND h.created_at < @to
        GROUP BY h.user_id
        ORDER BY MAX(h.created_at) DESC
        LIMIT @limit`,
        { '@from': args['@from'], '@to': args['@to'], '@limit': NEW_FRIEND_ROWS }
    );
    return {
        newFriendCount: rows[0]?.[3] ?? 0,
        newFriends: rows.map(([userId, displayName, since]) => ({ userId, displayName, since }))
    };
}

async function readNotSeen(prefix, since, until) {
    // From the friends to their rows, so it reads the per-person indexes and not everyone's rows of a year.
    const rows = await all(
        `WITH met AS (
            SELECT f.user_id, f.display_name, j.created_at, ${stay('j.time')} AS stay_ms, j.type
            FROM ${prefix}_friend_log_current f CROSS JOIN gamelog_join_leave j
            WHERE j.user_id = f.user_id AND j.created_at >= @seen_from AND j.created_at < @scan_to
            UNION ALL
            SELECT f.user_id, f.display_name, j.created_at, ${stay('j.time')}, j.type
            FROM ${prefix}_friend_log_current f CROSS JOIN gamelog_join_leave j
            WHERE j.display_name = f.display_name AND f.display_name != '' AND COALESCE(j.user_id, '') = ''
                AND j.created_at >= @seen_from AND j.created_at < @scan_to
        )
        SELECT user_id, COALESCE(display_name, ''), ${ms('MAX(created_at)')},
            SUM(CASE WHEN type = 'OnPlayerLeft' THEN stay_ms ELSE 0 END) AS time_ms, COUNT(*) OVER ()
        FROM met
        WHERE created_at < @until OR (stay_ms > 0 AND ${ms('created_at')} - stay_ms < @until_ms)
        GROUP BY user_id
        HAVING MAX(created_at) < @since
        ORDER BY time_ms DESC, MAX(created_at) DESC
        LIMIT @limit`,
        {
            '@seen_from': iso(Math.max(0, since - NOT_SEEN_LOOKBACK_MS)),
            '@since': iso(since),
            '@until': iso(until),
            '@until_ms': until,
            // A stay is recorded when it ends, which can be after the period it covers.
            '@scan_to': iso(until + MAX_STAY_MS),
            '@limit': TOP_ROWS
        }
    );
    return {
        notSeenCount: rows[0]?.[4] ?? 0,
        notSeen: rows.map(([userId, displayName, lastSeen, timeMs]) => ({ userId, displayName, lastSeen, timeMs }))
    };
}

/** @param {number} time */
function iso(time) {
    return new Date(time).toJSON();
}

/**
 * @param {RecapRange} range The period. The client works out its limits, because a month starts at midnight where the
 *   person is, not where the server is
 * @param {{ now?: number; openVisit?: OpenVisit | null }} [clock] For tests
 * @returns {Promise<Recap>}
 */
export async function getRecap(range, { now = Date.now(), openVisit = currentVisit() } = {}) {
    const { from, to, days } = checkRange(range);
    // For a period still running, "lately" is its whole length: on a Monday nobody has been seen "this week" yet.
    const notSeenSince = Math.max(0, now < to ? Math.min(from, now - (to - from)) : from);
    /** @type {Recap} */
    const recap = {
        from,
        to,
        firstRecordedAt: null,
        timeMs: 0,
        visits: 0,
        unendedVisits: 0,
        worldCount: 0,
        worlds: [],
        peopleCount: 0,
        people: [],
        newFriendCount: 0,
        newFriends: [],
        notSeenSince,
        notSeenCount: 0,
        notSeen: []
    };

    // A new account has no tables of its own until it signs in, and a new database none at all.
    const prefix = /^\w+$/.test(dbVars.userPrefix) ? dbVars.userPrefix : '';
    const own = [`${prefix}_friend_log_current`, `${prefix}_friend_log_history`];
    const tables = new Set(
        (
            await all(
                `SELECT name FROM sqlite_master WHERE type = 'table'
                    AND name IN ('gamelog_location', 'gamelog_join_leave', @current, @history)`,
                { '@current': own[0], '@history': own[1] }
            )
        ).map(([name]) => name)
    );
    const hasGameLog = tables.has('gamelog_location') && tables.has('gamelog_join_leave');
    const hasFriendLog = prefix !== '' && own.every((name) => tables.has(name));
    const logs = [hasGameLog && 'gamelog_location', hasFriendLog && own[1]].filter(Boolean);
    if (logs.length > 0) {
        const [[first]] = await all(
            `SELECT COALESCE(${ms('MIN(at)')}, 0) FROM (
                ${logs.map((name) => `SELECT MIN(created_at) AS at FROM ${name}`).join(' UNION ALL ')}
            )`
        );
        recap.firstRecordedAt = first || null;
    }

    if (hasGameLog) {
        const open = openVisit ?? { location: '', startedAt: MAX_TIME_MS, now: MAX_TIME_MS };
        const args = {
            '@from': iso(from),
            '@to': iso(to),
            '@from_ms': from,
            '@to_ms': to,
            '@open_at': iso(open.startedAt),
            '@open_location': open.location
        };
        const visitArgs = {
            ...args,
            '@scan_from': iso(Math.max(0, from - MAX_STAY_MS)),
            '@open_ms': Math.max(0, open.now - open.startedAt)
        };
        if (days) {
            recap.days = await readDays(visitArgs, days, to);
        }
        Object.assign(
            recap,
            await readVisits(visitArgs),
            await readPeople({ ...args, '@scan_to': iso(to + MAX_STAY_MS), '@open_end_ms': open.now })
        );
    }
    if (hasFriendLog) {
        Object.assign(recap, await readNewFriends(prefix, { '@from': iso(from), '@to': iso(to) }));
        if (hasGameLog) {
            Object.assign(recap, await readNotSeen(prefix, notSeenSince, Math.min(now, to)));
        }
    }
    return recap;
}

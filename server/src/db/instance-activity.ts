/**
 * Upstream's `getInstanceActivity` (`src/services/database/gameLog.js`), the
 * read behind the instance activity chart, with one more condition. Upstream
 * works out each row's join time (`created_at` less `time`) for the whole
 * table and only then compares it with the day asked for. A player leaves
 * after they join, so no row that left before the day can match: the server
 * says so, and SQLite starts at the day in the index the table's
 * `UNIQUE (created_at, …)` already has.
 *
 * The rows, and what is built from them, are upstream's.
 * `server/test/contract/ingest-location.test.ts` fails when upstream's function changes.
 */
import sqliteService from '../../../vrcx-patched/src/services/sqlite.js';

/** The join time is compared to the second, so the bound leaves room for the rounding. */
const ROUNDING_MS = 1000;

const QUERY = `SELECT * FROM gamelog_join_leave
    WHERE type = 'OnPlayerLeft'
        AND created_at >= @earliest_leave
        AND (
            strftime('%Y-%m-%dT%H:%M:%SZ', created_at, '-' || (time * 1.0 / 1000) || ' seconds') BETWEEN @utc_start_date AND @utc_end_date
            OR created_at BETWEEN @utc_start_date AND @utc_end_date
        )
    ORDER BY id`;

export function installBoundedInstanceActivity(database: Record<string, any>, dbVars: { userId: string }): void {
    const original = database.getInstanceActivity;
    database.getInstanceActivity = async function getInstanceActivity(
        this: unknown,
        startDate: string,
        endDate: string
    ) {
        const start = Date.parse(startDate);
        if (Number.isNaN(start)) {
            return original.call(this, startDate, endDate);
        }
        const currentUserData: Record<string, unknown>[] = [];
        const detailData = new Map<string, Record<string, unknown>[]>();
        await sqliteService.execute(
            (row: any[]) => {
                const rowData = {
                    id: row[0],
                    created_at: row[1],
                    type: row[2],
                    display_name: row[3],
                    location: row[4],
                    user_id: row[5],
                    time: row[6]
                };
                if (!rowData.location || rowData.location === 'traveling') {
                    return;
                }
                if (rowData.user_id === dbVars.userId) {
                    currentUserData.push(rowData);
                }
                const instance = detailData.get(rowData.location);
                if (instance) {
                    instance.push(rowData);
                } else {
                    detailData.set(rowData.location, [rowData]);
                }
            },
            QUERY,
            {
                '@earliest_leave': new Date(start - ROUNDING_MS).toJSON(),
                '@utc_start_date': startDate,
                '@utc_end_date': endDate
            }
        );
        return { currentUserData, detailData };
    };
}

/**
 * Fork, web client only: what each column of a table is in a phone's row (`PhoneTable.vue`).
 *
 * Upstream's tables name their columns alike, so one list of names covers them all: a page needs nothing of its own,
 * and a column nobody has named here still shows, as a fact under the row.
 */

/**
 * Room for nothing, a mark the row's own colour also gives (the avatar in use), or a destructive icon too close to the
 * row's own tap: Unfriend is in the profile's menu.
 */
const SKIPPED = new Set(['spacer', 'leftSpacer', 'trailing', '__spacer', 'expander', 'active', 'unfriend']);

/** Role to the columns that can fill it, the likeliest first. */
const ROLES = {
    select: ['bulkSelect', 'selected'],
    picture: ['avatar', 'thumbnail', 'image'],
    title: [
        'displayName',
        'senderUsername',
        'actorDisplayName',
        'sourceDisplayName',
        'world',
        'name',
        'Name',
        'user',
        'message'
    ],
    time: ['created_at', 'updated_at', 'created', 'updatedAt', 'date', 'timer'],
    kind: ['type', 'eventType'],
    detail: ['detail', 'message', 'status', 'description', 'text'],
    actions: ['action', 'actions', 'skip']
};

/** Facts of the Friend List that would make every row a page long: shown while the list is sorted by them. */
const SHOWN_WHEN_SORTED = new Set([
    'friendNumber',
    'language',
    'bioLink',
    'joinCount',
    'mutualFriends',
    'lastActivity',
    'lastLogin',
    'dateJoined'
]);

/**
 * @param {string[]} ids The visible columns, in order
 * @param {string} [sortedBy] The column the table is sorted by
 * @returns {{
 *     select?: string;
 *     picture?: string;
 *     title?: string;
 *     time?: string;
 *     kind?: string;
 *     detail?: string;
 *     mark?: string;
 *     actions?: string;
 *     facts: string[];
 * }}
 *   Column ids by what they are in the row
 */
export function rowParts(ids, sortedBy) {
    const left = ids.filter((id) => !SKIPPED.has(id));
    const isFriendList = ids.includes('friendNumber');
    const parts = {};
    for (const [role, names] of Object.entries(ROLES)) {
        // Of two dates, the one the list is in the order of.
        const id =
            role === 'time' && names.includes(sortedBy) && left.includes(sortedBy)
                ? sortedBy
                : names.find((name) => left.includes(name));
        if (id) {
            parts[role] = id;
            left.splice(left.indexOf(id), 1);
        }
    }
    if (isFriendList) {
        // A status is often its colour alone, too little for a line of its own.
        parts.mark = parts.detail;
        delete parts.detail;
    }
    parts.facts = left.filter((id) => !isFriendList || !SHOWN_WHEN_SORTED.has(id) || id === sortedBy);
    return parts;
}

/** A fact with nothing to say has no label either. A column that computes its own content has no value to go by. */
export function hasFact(cell) {
    if (!cell.column.accessorFn) {
        return true;
    }
    const value = cell.getValue();
    return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

/**
 * Whose picture, or which world's, a row without a picture column gets.
 *
 * @param {Record<string, any>} original Upstream's row
 * @returns {{ userId?: string; worldId?: string } | null}
 */
export function rowSubject(original) {
    const userId = [original.userId, original.senderUserId, original.targetUserId].find(
        (id) => typeof id === 'string' && id.startsWith('usr_')
    );
    if (userId) {
        return { userId };
    }
    const worldId = /^wrld_[0-9a-f-]+/i.exec(original.worldId || original.instanceId || original.location || '')?.[0];
    return worldId ? { worldId } : null;
}

/** @param {any[]} times */
function runsOneWay(times) {
    const values = times.map((time) => Date.parse(time));
    const inOrder = (compare) => values.every((value, i) => i === 0 || compare(values[i - 1], value));
    return values.every(Number.isFinite) && (inOrder((a, b) => a >= b) || inOrder((a, b) => a <= b));
}

/**
 * The rows under a heading per day, or all of them under none when the table is not in the order of its dates.
 *
 * @template T
 * @param {T[]} rows
 * @param {(row: T) => any} timeOf
 * @returns {{ key: string; date: Date | null; rows: T[] }[]}
 */
export function groupRowsByDay(rows, timeOf) {
    if (rows.length === 0) {
        return [];
    }
    const times = rows.map(timeOf);
    if (!runsOneWay(times)) {
        return [{ key: 'all', date: null, rows }];
    }
    const days = [];
    rows.forEach((row, i) => {
        const time = new Date(times[i]);
        const date = new Date(time.getFullYear(), time.getMonth(), time.getDate());
        const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
        if (days.at(-1)?.key !== key) {
            days.push({ key, date, rows: [] });
        }
        days.at(-1).rows.push(row);
    });
    return days;
}

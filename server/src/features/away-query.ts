/**
 * What happened between friends in the stretches of time the "While you were away" summary tells about, read from the
 * friend log and the notifications, one entry per person and kind.
 *
 * Neither read grows with the database: the friend log's newest rows by primary key (it has no index on its times),
 * the notifications by the server's index on `created_at` (`db/read-indexes.ts`).
 */
import { isWithin, type Span } from './away-rules.ts';

export type AwayKind = 'request' | 'friend' | 'unfriend' | 'name' | 'invite' | 'join';

export type AwayItem = {
    kind: AwayKind;
    userId: string;
    name: string;
    /** When it happened, or was found; for a repeated one, the last time */
    at: number;
    /** How many times, for invites */
    count: number;
    favorite: boolean;
    /** The name before, for a name change */
    oldName?: string;
    /** Where the last invite was to, when VRChat said */
    worldName?: string;
};

export type AwaySources = {
    execute: (onRow: (row: any[]) => void, sql: string, args?: Record<string, unknown>) => Promise<unknown>;
    /** The table prefix of the signed-in account */
    prefix: () => string;
    /** The friend's name now, or null for somebody who is not a friend */
    friendName: (userId: string) => string | null;
    isFavorite: (userId: string) => boolean;
    /** Friend requests waiting for an answer: VRChat is asked for them, they are in no table */
    friendRequests: () => { userId: string; name: string; at: number }[];
    /** Upstream's "Hide unfriends" setting */
    hideUnfriends: () => boolean;
};

/** Rows looked at, newest first; more than an account makes in months. */
const FRIEND_LOG_ROWS = 5000;
const NOTIFICATION_ROWS = 2000;
/** The most entries sent; the counts still say how many there were. */
export const MAX_ITEMS = 300;

const iso = (time: number) => new Date(time).toJSON();

type FriendLogRow = { at: number; type: string; userId: string; name: string; oldName: string };
type NotificationRow = { at: number; type: string; userId: string; name: string; worldName: string };

async function readRows<T>(sources: AwaySources, sql: string, args: Record<string, unknown>, toRow: (row: any[]) => T) {
    const rows: T[] = [];
    await sources.execute((row) => rows.push(toRow(row)), sql, args);
    return rows.toReversed();
}

async function readFriendLog(sources: AwaySources, prefix: string, from: number): Promise<FriendLogRow[]> {
    return readRows(
        sources,
        `SELECT created_at, type, user_id, display_name, previous_display_name FROM (
            SELECT * FROM ${prefix}_friend_log_history ORDER BY id DESC LIMIT ${FRIEND_LOG_ROWS}
        ) WHERE created_at >= @from AND type IN ('Friend', 'Unfriend', 'DisplayName') ORDER BY id DESC`,
        { '@from': iso(from) },
        ([at, type, userId, name, oldName]) => ({
            at: Date.parse(at),
            type,
            userId,
            name: name ?? '',
            oldName: oldName ?? ''
        })
    );
}

async function readInvites(sources: AwaySources, prefix: string, from: number): Promise<NotificationRow[]> {
    return readRows(
        sources,
        `SELECT created_at, type, sender_user_id, sender_username, world_name FROM ${prefix}_notifications
            WHERE created_at >= @from AND type IN ('invite', 'requestInvite')
            ORDER BY created_at DESC LIMIT ${NOTIFICATION_ROWS}`,
        { '@from': iso(from) },
        ([at, type, userId, name, worldName]) => ({
            at: Date.parse(at),
            type,
            userId,
            name: name ?? '',
            worldName: worldName ?? ''
        })
    );
}

/**
 * @param windows When the person was away, or could not have been told
 * @param playing When the person was in VRChat, which showed the invites itself
 * @returns Newest first
 */
export async function readAwayItems(
    sources: AwaySources,
    windows: readonly Span[],
    playing: readonly Span[]
): Promise<AwayItem[]> {
    const prefix = sources.prefix();
    if (windows.length === 0 || !/^\w+$/.test(prefix)) {
        return [];
    }
    const from = Math.min(...windows.map((window) => window.from));
    const [friendLog, invites] = await Promise.all([
        readFriendLog(sources, prefix, from),
        readInvites(sources, prefix, from)
    ]);
    /** By kind and person, so a repeat replaces the one before it. */
    const items = new Map<string, AwayItem>();
    const add = (kind: AwayKind, userId: string, name: string, at: number, extra: Partial<AwayItem> = {}) => {
        const item = { kind, userId, name, at, count: 1, favorite: sources.isFavorite(userId), ...extra };
        items.set(`${kind}:${userId}`, item);
    };

    for (const { at, type, userId, name, oldName } of friendLog) {
        if (!isWithin(windows, at)) {
            continue;
        }
        if (type === 'DisplayName') {
            // Twice is one change, from the first name to the last.
            const before = items.get(`name:${userId}`)?.oldName ?? oldName;
            add('name', userId, name, at, { oldName: before });
        } else {
            // Only how it ended counts.
            items.delete(`friend:${userId}`);
            items.delete(`unfriend:${userId}`);
            add(type === 'Friend' ? 'friend' : 'unfriend', userId, name, at);
        }
    }
    for (const { at, type, userId, name, worldName } of invites) {
        if (!isWithin(windows, at) || isWithin(playing, at)) {
            continue;
        }
        const kind = type === 'invite' ? 'invite' : 'join';
        const count = (items.get(`${kind}:${userId}`)?.count ?? 0) + 1;
        add(kind, userId, name, at, { count, ...(worldName ? { worldName } : {}) });
    }
    for (const { userId, name, at } of sources.friendRequests()) {
        if (isWithin(windows, at)) {
            add('request', userId, name, at);
        }
    }

    const hideUnfriends = sources.hideUnfriends();
    return [...items.values()]
        .filter((item) => {
            const friendName = sources.friendName(item.userId);
            if (item.kind === 'unfriend') {
                return !hideUnfriends;
            }
            if (item.kind === 'request') {
                return true;
            }
            // The rows do not say who was a friend: a notification from a stranger, or a friend lost since.
            if (friendName === null) {
                return false;
            }
            item.name = friendName || item.name;
            return item.kind !== 'name' || item.oldName !== item.name;
        })
        .toSorted((a, b) => b.at - a.at);
}

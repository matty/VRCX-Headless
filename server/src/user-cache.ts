/**
 * `public_user_cache`: a persistent copy of every user object VRChat has shown
 * this server, so a user the app has seen once never needs fetching again.
 *
 * Upstream keeps users in memory only (`cachedUsers`), so anyone not seen
 * since the last restart is unknown until the API is asked again. This table
 * is the server-side memory behind that:
 *
 * - **Writes** happen at the one choke point every VRChat response passes through, the WebApi shim
 *   ({@link recordFromResponse}): `GET users/{id}`, the friends list pages and user searches. That covers fetches made
 *   by the server's own stores and by clients proxying through `/api/rpc`, mass calls included, without touching a
 *   single upstream call site.
 * - **Reads** go through {@link getStoredUser}, the `usercache` RPC target the clients use.
 *
 * The stored object is the full user JSON as VRChat returned it. Nothing
 * private lives in it: `users/{id}` and friend-list entries are what any
 * friend's client sees, and `auth/user` (the account itself) is never stored.
 *
 * Server-owned and additive, like `entity_cache`: created here, not in
 * upstream's `database/index.js`, and ignored by the desktop app. Rows written
 * by earlier versions held only a whitelist of public fields; they are still
 * valid (merged over on the next write).
 */
import sqliteService from '../../vrcx-patched/src/services/sqlite.js';
import { createJsonCacheWriter } from './json-cache-writer.ts';
import { log } from './log.ts';
import { asText } from '../../shared/protocol/text.ts';

export { WRITE_CHUNK } from './json-cache-writer.ts';

const USER_ID_RE = /^usr_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Where the app may read a stored user instead of asking VRChat (a stored
// user is a good-enough answer for rendering a name/avatar, and dialogs and
// explicit refreshes still go to the API).
const DEFAULT_STORED_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS public_user_cache (
    user_id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    fetched_at TEXT NOT NULL
)`;
let ready: Promise<boolean> | null = null;

/** @returns Milliseconds a stored user may be served in place of an API call */
export function storedTtlMs(): number {
    const configured = Number(process.env.VRCX_USER_CACHE_TTL);
    return Number.isFinite(configured) && configured > 0 ? configured * 1000 : DEFAULT_STORED_TTL_MS;
}

/** @returns Whether the table is usable */
function ensureTable(): Promise<boolean> {
    ready ??= sqliteService.executeNonQuery(CREATE_TABLE).then(
        () => true,
        (err) => {
            log.warn(`public_user_cache: unavailable (${err.message})`);
            return false;
        }
    );
    return ready;
}

async function readRow(userId: string): Promise<{ user: any; fetchedAt: number } | null> {
    if (!(await ensureTable())) {
        return null;
    }
    let found = null;
    try {
        await sqliteService.execute(
            (row) => {
                found = { user: JSON.parse(row[0]), fetchedAt: Date.parse(row[1]) };
            },
            'SELECT data, fetched_at FROM public_user_cache WHERE user_id = @user_id',
            { '@user_id': userId }
        );
    } catch (err) {
        log.warn(`public_user_cache: read failed for ${userId}: ${err.message}`);
    }
    return found;
}

const writer = createJsonCacheWriter({ table: 'public_user_cache', idColumn: 'user_id', noun: 'user', ensureTable });

/**
 * Persist users, merging over what is stored: a friends-list entry is a
 * subset of `users/{id}`, and must not erase fields only the full fetch has.
 * Batched, queued and off the event loop: see `json-cache-writer.ts`.
 */
export function writeUsers(users: any[]): Promise<void> {
    return writer.write(users.filter((user) => user && typeof user.id === 'string' && USER_ID_RE.test(user.id)));
}

export const writeUser = (user: any) => writeUsers([user]);

/**
 * Whether an API request/response pair carries users worth storing, and the
 * users in it. Only successful GETs of user-shaped endpoints qualify.
 */
export function extractUsers(options: { url?: unknown; method?: unknown }, status: number, body: string): any[] {
    if (status !== 200 || asText(options?.method ?? 'GET').toUpperCase() !== 'GET') {
        return [];
    }
    let pathname;
    try {
        pathname = new URL(asText(options.url)).pathname;
    } catch {
        return [];
    }
    const path = pathname.replace(/^\/api\/1/, '');
    const single = /^\/users\/(usr_[^/]+)$/.exec(path);
    if (!single && path !== '/auth/user/friends' && path !== '/users') {
        return [];
    }
    let json;
    try {
        json = JSON.parse(body);
    } catch {
        return [];
    }
    if (single) {
        return json?.id === single[1] ? [json] : [];
    }
    return Array.isArray(json) ? json : [];
}

/**
 * Called by the WebApi shim with every response that came from the VRChat
 * API origin on every hop, with `options.url` the URL actually fetched; it
 * never sees another host's. Fire-and-forget, never affects the response.
 */
export function recordFromResponse(options: Record<string, any>, result: { Item1: number; Item2: string }) {
    try {
        const users = extractUsers(options, result.Item1, result.Item2);
        if (users.length > 0) {
            writeUsers(users).catch(() => {});
        }
    } catch {
        // a side channel must never break a request
    }
}

/**
 * A stored user for the clients' "do I need to ask VRChat?" check.
 *
 * @returns Null if unknown or older than {@link storedTtlMs}
 */
export async function getStoredUser(userId: string): Promise<{ user: any; fetchedAt: number } | null> {
    if (typeof userId !== 'string' || !USER_ID_RE.test(userId)) {
        return null;
    }
    const row = await readRow(userId);
    return row && Date.now() - row.fetchedAt < storedTtlMs() ? row : null;
}

/** Test hook. */
export function resetUserCacheForTests() {
    ready = null;
    writer.reset();
}

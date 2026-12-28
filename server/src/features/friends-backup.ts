/**
 * A readable copy of the friends list, as a CSV file beside the database
 * backups. A database backup is taken only when the server starts, and
 * finding out who was on the list means opening it with a database tool.
 *
 * At most one file a day (UTC) per account, and only when something in it
 * changed since the last one, so the files reach back at least as many days
 * as there are files. The first of a day stays as it is: a later one would
 * replace the list from before friends were lost with the list after.
 *
 * It reads only the database, which upstream keeps up to date as friends come
 * and go. It waits until VRChat's list has been loaded, so a failed sign-in
 * writes nothing.
 *
 * `friends_<account>_<date>_<count>.csv`: with the count in the name, a loss
 * shows in a folder listing, and rotation can tell without opening the files.
 */
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { backupDirectoryFor, parseBackupCount } from '../db/backup.ts';
import type { DatabaseHandle } from '../db/database.ts';
import { log } from '../log.ts';

const TICK_MS = 60 * 1000;
const CHECK_EVERY_MS = 60 * 60 * 1000;
/** An older list is kept past the limit when it is larger by this much: ordinary comings and goings are smaller. */
const LOSS_PERCENT = 10;
const LOSS_MINIMUM = 5;

const HEADER = ['User ID', 'Display name', 'Trust level', 'Friend number', 'Memo', 'Note', 'Local favorite groups'];
/** Excel reads a CSV file as UTF-8 only when it starts with this. */
const BYTE_ORDER_MARK = '\uFEFF';

type Row = (string | number | null)[];
type Named = { name: string; date: string; count: number };

/** Files to keep per account. Off unless `VRCX_FRIENDS_BACKUPS` is set: the files hold memos and notes in plain text. */
export function resolveFriendsBackupCount(env: Record<string, string | undefined> = process.env): number {
    return parseBackupCount(env.VRCX_FRIENDS_BACKUPS, 0, 'VRCX_FRIENDS_BACKUPS');
}

export function friendsBackupDirectoryFor(databasePath: string): string {
    return path.join(backupDirectoryFor(databasePath), 'friends');
}

function csvCell(value: string | number | null): string {
    let text = value === null ? '' : String(value);
    // Other people choose their names, and a spreadsheet would run one that starts like a formula.
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
        text = `'${text}`;
    }
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function friendsCsv(rows: Row[]): string {
    return `${BYTE_ORDER_MARK}${[HEADER, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** One statement, so the list, the memos and the notes are of the same moment. */
function readFriends(sql: DatabaseHandle['sql'], userPrefix: string): Row[] | Promise<Row[]> {
    return sql.Execute(
        `SELECT f.user_id, f.display_name, f.trust_level, f.friend_number, m.memo, n.note,
            (SELECT group_concat(group_name, '; ') FROM
                (SELECT DISTINCT group_name FROM favorite_friend WHERE user_id = f.user_id ORDER BY group_name))
        FROM ${userPrefix}_friend_log_current f
        LEFT JOIN memos m ON m.user_id = f.user_id
        LEFT JOIN ${userPrefix}_notes n ON n.user_id = f.user_id
        ORDER BY f.friend_number, f.user_id`
    );
}

/** The account's files, oldest first. Anything else in the folder is left alone. */
async function listBackups(directory: string, userId: string): Promise<Named[]> {
    const prefix = `friends_${userId}_`;
    const found: Named[] = [];
    for (const name of await readdir(directory)) {
        const match = name.startsWith(prefix) && /^(\d{4}-\d{2}-\d{2})_(\d+)\.csv$/.exec(name.slice(prefix.length));
        if (match) {
            found.push({ name, date: match[1], count: Number(match[2]) });
        }
    }
    return found.toSorted((a, b) => a.date.localeCompare(b.date));
}

/**
 * Keeps the newest `keep` files. One older file stays as well while it holds
 * clearly more friends than any of those, or a loss nobody noticed for that
 * long would take the last full list with it.
 *
 * @param files Oldest first
 */
export function friendsBackupsToDelete(files: Named[], keep: number): string[] {
    const old = files.slice(0, -keep);
    const mostKept = Math.max(0, ...files.slice(-keep).map((file) => file.count));
    const mostOld = Math.max(0, ...old.map((file) => file.count));
    const isLoss = mostOld * 100 >= mostKept * (100 + LOSS_PERCENT) && mostOld - mostKept >= LOSS_MINIMUM;
    const fullest = isLoss ? old.findLast((file) => file.count === mostOld) : undefined;
    return old.filter((file) => file !== fullest).map((file) => file.name);
}

/** @returns The files that are left */
async function rotate(directory: string, files: Named[], keep: number): Promise<Named[]> {
    const outdated = new Set(friendsBackupsToDelete(files, keep));
    await Promise.all([...outdated].map((name) => rm(path.join(directory, name), { force: true })));
    return files.filter((file) => !outdated.has(file.name));
}

/** @returns The file written, or null when there was nothing to write */
export async function backupFriends(
    handle: Pick<DatabaseHandle, 'databasePath' | 'sql' | 'dbVars'>,
    { keep, now = new Date() }: { keep: number; now?: Date }
): Promise<string | null> {
    // Read together, before any wait: another account may sign in meanwhile.
    const { userId, userPrefix } = handle.dbVars;
    if (keep <= 0 || !/^[\w-]+$/.test(userId) || !/^\w+$/.test(userPrefix)) {
        return null;
    }
    const directory = friendsBackupDirectoryFor(handle.databasePath);
    await mkdir(directory, { recursive: true });
    // Also when nothing is written below: the limit may have been lowered since the last file.
    const files = await rotate(directory, await listBackups(directory, userId), keep);
    const date = now.toISOString().slice(0, 10);
    if (files.some((file) => file.date === date)) {
        return null;
    }

    const rows = await readFriends(handle.sql, userPrefix);
    if (rows.length === 0) {
        return null;
    }
    const csv = friendsCsv(rows);
    const newest = files.at(-1);
    if (newest && (await readFile(path.join(directory, newest.name), 'utf8')) === csv) {
        return null;
    }

    const name = `friends_${userId}_${date}_${rows.length}.csv`;
    const destination = path.join(directory, name);
    const partial = `${destination}.part`;
    try {
        await writeFile(partial, csv);
        await rename(partial, destination);
    } catch (err) {
        await rm(partial, { force: true });
        throw err;
    }
    await rotate(directory, [...files, { name, date, count: rows.length }], keep);
    log.info(`Friends list backup written to ${destination}`);
    return destination;
}

/**
 * Looks every hour, first about a minute after the friends list has loaded.
 *
 * @param isReady Whether an account is signed in and its friends list loaded
 * @returns Stops it, and resolves once a backup being written is done
 */
export function startFriendsBackups(
    handle: Pick<DatabaseHandle, 'databasePath' | 'sql' | 'dbVars'>,
    { keep, isReady }: { keep: number; isReady: () => boolean }
): () => Promise<void> {
    if (keep <= 0) {
        return () => Promise.resolve();
    }
    let running: Promise<unknown> = Promise.resolve();
    /** The account that was ready at the last tick; one tick more lets upstream finish storing its list. */
    let account: string | null = null;
    let nextCheck = 0;

    const timer = setInterval(() => {
        const current = isReady() ? handle.dbVars.userId : null;
        if (current !== account) {
            account = current;
            nextCheck = 0;
            return;
        }
        if (account === null || Date.now() < nextCheck) {
            return;
        }
        nextCheck = Date.now() + CHECK_EVERY_MS;
        running = backupFriends(handle, { keep }).catch((err) => {
            log.warn('Friends list backup failed', { message: err instanceof Error ? err.message : String(err) });
        });
    }, TICK_MS);
    timer.unref();

    return async () => {
        clearInterval(timer);
        await running;
    };
}

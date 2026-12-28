import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SQLiteShim } from '../src/db/connection.ts';
import { openDatabase } from '../src/db/database.ts';
import {
    backupFriends,
    friendsBackupDirectoryFor,
    friendsBackupsToDelete,
    friendsCsv,
    resolveFriendsBackupCount,
    startFriendsBackups
} from '../src/features/friends-backup.ts';

const day = (n: number) => new Date(Date.UTC(2026, 0, n, 12));

describe('friends list backups', () => {
    let root: string;
    let sql: SQLiteShim;
    let handle: Parameters<typeof backupFriends>[0];
    const files = () => readdirSync(friendsBackupDirectoryFor(handle.databasePath)).toSorted();

    function addFriend(id: string, number: number, name = id) {
        sql.ExecuteNonQuery(`INSERT INTO usrme_friend_log_current VALUES (@id, @name, 'Known User', @number)`, {
            '@id': id,
            '@name': name,
            '@number': number
        });
    }

    beforeEach(() => {
        root = mkdtempSync(path.join(tmpdir(), 'vrcx-friends-'));
        const databasePath = path.join(root, 'VRCX.sqlite3');
        sql = new SQLiteShim().open(databasePath);
        // as upstream's src/services/database/index.js creates them
        for (const table of [
            'usrme_friend_log_current (user_id TEXT PRIMARY KEY, display_name TEXT, trust_level TEXT, friend_number INTEGER)',
            'usrme_notes (user_id TEXT PRIMARY KEY, display_name TEXT, note TEXT, created_at TEXT)',
            'favorite_friend (id INTEGER PRIMARY KEY, created_at TEXT, user_id TEXT, group_name TEXT)',
            'memos (user_id TEXT PRIMARY KEY, edited_at TEXT, memo TEXT)'
        ]) {
            sql.ExecuteNonQuery(`CREATE TABLE ${table}`);
        }
        handle = {
            databasePath,
            sql,
            dbVars: { userId: 'usr_me', userPrefix: 'usrme', maxTableSize: 0, searchTableSize: 0 }
        };
    });

    afterEach(() => {
        vi.useRealTimers();
        sql.close();
        rmSync(root, { recursive: true, force: true });
    });

    it('writes each friend with memo, note and local groups, in the order you met', async () => {
        addFriend('usr_b', 2, 'Bea');
        addFriend('usr_a', 1, 'Ann, "A"');
        sql.ExecuteNonQuery(`INSERT INTO memos VALUES ('usr_a', '', 'one\ntwo'), ('usr_stranger', '', 'x')`);
        sql.ExecuteNonQuery(`INSERT INTO usrme_notes VALUES ('usr_b', 'Bea', 'met at a club', '')`);
        sql.ExecuteNonQuery(
            `INSERT INTO favorite_friend (user_id, group_name) VALUES ('usr_b', 'VR'), ('usr_b', 'Club'), ('usr_b', 'VR')`
        );

        const written = await backupFriends(handle, { keep: 3, now: day(1) });
        expect(path.basename(written ?? '')).toBe('friends_usr_me_2026-01-01_2.csv');
        expect(readFileSync(written ?? '', 'utf8')).toBe(
            '\uFEFFUser ID,Display name,Trust level,Friend number,Memo,Note,Local favorite groups\r\n' +
                'usr_a,"Ann, ""A""",Known User,1,"one\ntwo",,\r\n' +
                'usr_b,Bea,Known User,2,,met at a club,Club; VR\r\n'
        );
    });

    it('reads the tables upstream creates, through the writer worker', async () => {
        const opened = await openDatabase({ databasePath: path.join(root, 'real.sqlite3'), connection: 'worker' });
        try {
            opened.dbVars.userId = 'usr_me';
            opened.dbVars.userPrefix = 'usrme';
            await opened.database.initTables();
            await opened.database.initUserTables('usr_me');
            await opened.database.setFriendLogCurrentArray([
                { userId: 'usr_a', displayName: 'Ann', trustLevel: 'Known User', friendNumber: 1 }
            ]);
            await opened.database.setUserMemo({ userId: 'usr_a', editedAt: '', memo: 'hello' });
            const written = await backupFriends(opened, { keep: 3, now: day(1) });
            expect(readFileSync(written ?? '', 'utf8')).toContain('usr_a,Ann,Known User,1,hello,,\r\n');
        } finally {
            await opened.close();
        }
    });

    it('writes once a day, and only after a change', async () => {
        addFriend('usr_a', 1);
        await backupFriends(handle, { keep: 3, now: day(1) });
        expect(await backupFriends(handle, { keep: 3, now: day(2) })).toBeNull();
        addFriend('usr_b', 2);
        expect(await backupFriends(handle, { keep: 3, now: day(1) })).toBeNull();
        expect(await backupFriends(handle, { keep: 3, now: day(2) })).not.toBeNull();
        expect(files()).toEqual(['friends_usr_me_2026-01-01_1.csv', 'friends_usr_me_2026-01-02_2.csv']);
    });

    it('never writes an empty list', async () => {
        expect(await backupFriends(handle, { keep: 3, now: day(1) })).toBeNull();
        expect(files()).toEqual([]);
    });

    it('rotates only its own account, and leaves other files alone', async () => {
        addFriend('usr_a', 1);
        await backupFriends(handle, { keep: 2, now: day(1) });
        const directory = friendsBackupDirectoryFor(handle.databasePath);
        writeFileSync(path.join(directory, 'friends_usr_other_2020-01-01_9.csv'), '');
        writeFileSync(path.join(directory, 'mine.csv'), '');
        for (const n of [2, 3]) {
            addFriend(`usr_${n}`, n);
            // oxlint-disable-next-line eslint/no-await-in-loop -- one day after the other
            await backupFriends(handle, { keep: 2, now: day(n) });
        }
        expect(files()).toEqual([
            'friends_usr_me_2026-01-02_2.csv',
            'friends_usr_me_2026-01-03_3.csv',
            'friends_usr_other_2020-01-01_9.csv',
            'mine.csv'
        ]);
    });

    it('applies a lowered limit though nothing changed', async () => {
        for (const n of [1, 2, 3]) {
            addFriend(`usr_${n}`, n);
            // oxlint-disable-next-line eslint/no-await-in-loop -- one day after the other
            await backupFriends(handle, { keep: 3, now: day(n) });
        }
        expect(files()).toHaveLength(3);
        expect(await backupFriends(handle, { keep: 1, now: day(4) })).toBeNull();
        expect(files()).toEqual(['friends_usr_me_2026-01-03_3.csv']);
    });

    it('keeps the last full list after many friends were lost', () => {
        const list = (...counts: number[]) =>
            counts.map((count, i) => ({ name: String(i), date: `2026-01-0${i + 1}`, count }));
        expect(friendsBackupsToDelete(list(300, 300, 40, 41, 42), 2)).toEqual(['0', '2']);
        // exactly a tenth more
        expect(friendsBackupsToDelete(list(110, 100, 100), 2)).toEqual([]);
        // a few leaving is not a loss
        expect(friendsBackupsToDelete(list(109, 100, 100), 2)).toEqual(['0']);
        expect(friendsBackupsToDelete(list(300, 298, 297), 2)).toEqual(['0']);
        expect(friendsBackupsToDelete(list(3, 2, 1), 2)).toEqual(['0']);
        expect(friendsBackupsToDelete(list(1, 2), 30)).toEqual([]);
    });

    it('does not let a name run as a formula in a spreadsheet', () => {
        expect(friendsCsv([['usr_a', '=HYPERLINK("x")', null, -1, '@me', '-', '']])).toContain(
            `usr_a,"'=HYPERLINK(""x"")",,-1,'@me,'-,`
        );
    });

    it('is off unless VRCX_FRIENDS_BACKUPS says how many to keep', () => {
        expect(resolveFriendsBackupCount({})).toBe(0);
        expect(resolveFriendsBackupCount({ VRCX_FRIENDS_BACKUPS: '30' })).toBe(30);
        expect(resolveFriendsBackupCount({ VRCX_FRIENDS_BACKUPS: '0' })).toBe(0);
        expect(resolveFriendsBackupCount({ VRCX_FRIENDS_BACKUPS: 'many' })).toBe(0);
    });

    it('waits for the friends list, then looks every hour until stopped', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: day(1) });
        addFriend('usr_a', 1);
        const execute = vi.spyOn(sql, 'Execute');
        let ready = false;
        const stop = startFriendsBackups(handle, { keep: 3, isReady: () => ready });
        vi.advanceTimersByTime(10 * 60_000);
        ready = true;
        vi.advanceTimersByTime(60_000);
        expect(execute).not.toHaveBeenCalled();
        vi.advanceTimersByTime(60_000);
        await vi.waitFor(() => expect(files()).toEqual(['friends_usr_me_2026-01-01_1.csv']));

        addFriend('usr_b', 2);
        vi.advanceTimersByTime(24 * 60 * 60_000);
        await vi.waitFor(() => expect(files()).toHaveLength(2));

        await stop();
        execute.mockClear();
        addFriend('usr_c', 3);
        vi.advanceTimersByTime(48 * 60 * 60_000);
        expect(execute).not.toHaveBeenCalled();
    });

    it('does nothing when turned off', () => {
        vi.useFakeTimers();
        startFriendsBackups(handle, { keep: 0, isReady: () => true });
        expect(vi.getTimerCount()).toBe(0);
    });
});

/**
 * Headless implementation of the `window.SQLite` contract.
 *
 * This is a behavioural port of Dotnet/SQLite.cs. `src/services/sqlite.js` is
 * the only consumer and is used unmodified, so the contract below must match
 * the C# one exactly:
 *
 * Execute(sql, args)        -> object[][]  (rows as POSITIONAL arrays)
 * ExecuteJson(sql, args)    -> string      (JSON of the above)
 * ExecuteNonQuery(sql, args)-> number      (rows affected)
 * ExecuteInsert(sql, args)  -> number      (last_insert_rowid, 0 if no row inserted)
 *
 * Three fidelity requirements, each load-bearing:
 *
 * 1. Rows are positional arrays, not objects. Every caller in `src/services/database/**` indexes `row[0]`, `row[1]`, ...
 *    and depends on `SELECT` column order. Object rows would also silently collapse duplicate column names in joins.
 * 2. Unknown named parameters are ignored, matching System.Data.SQLite, which accepts parameters the statement never
 *    references.
 * 3. Error messages are SQLite's native text. `handleSQLiteError` in `src/services/sqlite.js` string-matches on 'database
 *    disk image is malformed', 'database or disk is full', 'database is locked' and 'disk I/O error' to decide which
 *    dialog to raise.
 */
import type { DatabaseSync } from 'node:sqlite';

import { normaliseArgs, openConnection, runStatement, type SQLiteArgs } from './driver.ts';

export { coerceParameter, normaliseArgs } from './driver.ts';

export class SQLiteShim {
    #db: DatabaseSync | null = null;
    #location: string = '';

    /**
     * @param location Absolute path to the VRCX.sqlite3 file
     */
    open(location: string, options: { readOnly?: boolean } = {}) {
        if (this.#db) {
            throw new Error(`SQLite is already open at ${this.#location}`);
        }
        this.#location = location;
        this.#db = openConnection(location, { readOnly: options.readOnly === true });
        return this;
    }

    close() {
        this.#db?.close();
        this.#db = null;
    }

    get isOpen() {
        return this.#db !== null;
    }

    get location() {
        return this.#location;
    }

    /** Whether a transaction is open (false when closed). */
    get inTransaction() {
        return this.#db?.isTransaction ?? false;
    }

    #require(): DatabaseSync {
        if (!this.#db) {
            throw new Error('SQLite connection is not open; call open() first');
        }
        return this.#db;
    }

    #run(method: 'Execute' | 'ExecuteJson' | 'ExecuteNonQuery' | 'ExecuteInsert', sql: string, args: SQLiteArgs) {
        const db = this.#require();
        const params = normaliseArgs(args);
        return runStatement(db.prepare(sql), method, params);
    }

    /**
     * @returns Rows as positional arrays
     */
    Execute(sql: string, args: Record<string, unknown> | Map<string, unknown> | null = null): any[][] {
        return this.#run('Execute', sql, args) as any[][];
    }

    /**
     * @returns JSON-encoded rows
     */
    ExecuteJson(sql: string, args: Record<string, unknown> | Map<string, unknown> | null = null): string {
        return this.#run('ExecuteJson', sql, args) as string;
    }

    /**
     * @returns Rows affected
     */
    ExecuteNonQuery(sql: string, args: Record<string, unknown> | Map<string, unknown> | null = null): number {
        return this.#run('ExecuteNonQuery', sql, args) as number;
    }

    /**
     * Mirror of `Dotnet/SQLite.cs`'s `ExecuteInsert`: the new row id when a row
     * was actually inserted, 0 when `INSERT OR IGNORE` skipped it.
     */
    ExecuteInsert(sql: string, args: Record<string, unknown> | Map<string, unknown> | null = null): number {
        return this.#run('ExecuteInsert', sql, args) as number;
    }
}

export const sqliteShim = new SQLiteShim();

/**
 * Publish the shim as `window.SQLite`, which is where `src/services/sqlite.js`
 * looks for it. Must be called before importing any module that touches the DB.
 *
 * Statements run synchronously, where they are made: only the short commands
 * and tests use this connection. The long-running commands use the writer
 * worker instead (`gateway.ts`).
 */
export function installSQLiteGlobal(instance: SQLiteShim = sqliteShim) {
    globalThis.SQLite = instance;
    return instance;
}

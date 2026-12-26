/**
 * Fork-only. This computer's own VRCX.sqlite3 as the main process sees it, for
 * the return from headless mode to local mode (`returnToLocal.js`): where it
 * is, and how the server's copy takes its place.
 *
 * The copy is downloaded beside the database and moved in at the next start,
 * in `applyIncoming`, before .NET opens the database. The order of its steps
 * is what makes a crash harmless: until the last rename the old database is
 * complete at its own path, and that rename puts the new one there in one
 * step.
 *
 * Uses the SQLite built into Electron's Node rather than the .NET one, which
 * opens the one database it is configured for and keeps it.
 *
 * Kept free of Electron imports so it can be unit-tested.
 */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

/**
 * The newest schema this app can open: `databaseVersion` in
 * `src/stores/vrcx.js`, which is in the renderer's bundle and out of reach
 * here. `server/test/return-to-local.test.ts` compares the two.
 */
const NEWEST_SCHEMA_VERSION = 18;

/** How many replaced databases stay in `backups/`; the older ones are deleted. */
const BACKUPS_KEPT = 3;
const BACKUP_FILE = /^VRCX-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-before-return\.sqlite3$/;

/**
 * Where .NET's SQLite opens the database (`Dotnet/SQLite.cs`): the custom
 * location, else VRCX's data folder, which `--config=` moves
 * (`Dotnet/StartupArgs.cs`). A link is followed, so the file it points to is
 * the one replaced.
 *
 * @param {{ Get(key: string): string }} storage VRCXStorage
 * @param {string} vrcxPath VRCX's default data folder
 * @param {string[]} [argv]
 * @returns {string}
 */
function localDatabasePath(storage, vrcxPath, argv = process.argv) {
    const configPrefix = '--config=';
    const configFolder = argv.findLast((arg) => arg.startsWith(configPrefix) && arg.length > configPrefix.length);
    const configured =
        storage.Get('VRCX_DatabaseLocation') ||
        path.join(configFolder?.slice(configPrefix.length) ?? vrcxPath, 'VRCX.sqlite3');
    const file = path.resolve(configured);
    try {
        return fs.realpathSync(file);
    } catch {
        return file; // not there yet
    }
}

/** @param {string} file The database */
const incomingPath = (file) => `${file}.from-server`;
/** @param {string} file The database */
const partialPath = (file) => `${file}.from-server-partial`;

/**
 * @param {string} file The database
 * @returns {{ exists: boolean; modified: string | null }}
 */
function describeLocalDatabase(file) {
    const times = [file, `${file}-wal`]
        .map((name) => fs.statSync(name, { throwIfNoEntry: false }))
        .filter((stat) => stat?.isFile())
        .map((stat) => stat.mtimeMs);
    return fs.existsSync(file)
        ? { exists: true, modified: new Date(Math.max(...times)).toISOString() }
        : { exists: false, modified: null };
}

/** @param {string} target */
function syncToDisk(target) {
    const fd = fs.openSync(target, 'r+');
    try {
        fs.fsyncSync(fd);
    } finally {
        fs.closeSync(fd);
    }
}

/**
 * Makes a rename survive a power loss. Windows has no such call for a folder.
 *
 * @param {string} folder
 */
function syncFolder(folder) {
    try {
        const fd = fs.openSync(folder, 'r');
        try {
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }
    } catch {
        // Not supported here: the rename is still atomic.
    }
}

/**
 * Throws unless `file` is a VRCX database this app can open.
 *
 * @param {string} file
 * @param {{ thorough?: boolean }} [options] `thorough` has SQLite read all of it, which takes a while on a large one
 */
function checkDatabase(file, { thorough = false } = {}) {
    let version;
    try {
        const db = new DatabaseSync(file, { readOnly: true });
        try {
            if (thorough) {
                const verdict = Object.values(db.prepare('PRAGMA quick_check').get() ?? {})[0];
                if (verdict !== 'ok') {
                    throw new Error(String(verdict));
                }
            }
            version = Number(
                db.prepare("SELECT `value` FROM configs WHERE `key` = 'config:vrcx_databaseversion'").get()?.value
            );
        } finally {
            db.close();
        }
    } catch (err) {
        throw new Error(`The copy is damaged or not a VRCX database (${messageOf(err)}).`, { cause: err });
    }
    if (!Number.isInteger(version) || version <= 0) {
        throw new Error('The copy is not a VRCX database.');
    }
    if (version > NEWEST_SCHEMA_VERSION) {
        throw new Error(
            `The server's data is from a newer VRCX (version ${version}, this app reads up to ${NEWEST_SCHEMA_VERSION}). Update this app first.`
        );
    }
}

/**
 * Checks a finished download and puts it where the next start in local mode
 * takes it from.
 *
 * @param {string} file The database it will replace
 */
function stageIncoming(file) {
    const partial = partialPath(file);
    checkDatabase(partial, { thorough: true });
    syncToDisk(partial);
    fs.renameSync(partial, incomingPath(file));
    syncFolder(path.dirname(file));
}

/**
 * Removes a copy that will not be used, finished or not.
 *
 * @param {string} file The database
 */
function discardIncoming(file) {
    for (const name of [partialPath(file), incomingPath(file)]) {
        for (const suffix of ['', '-wal', '-shm', '-journal']) {
            fs.rmSync(`${name}${suffix}`, { force: true });
        }
    }
}

/** @param {string} file The database */
function hasIncoming(file) {
    return fs.existsSync(incomingPath(file));
}

/**
 * Moves everything in the write-ahead log into the database, so the file
 * alone is all of it and no log is left for the next database to pick up.
 * Leaving WAL mode does that, and SQLite refuses it while any other program
 * has the database open, whose writes a swap would lose. .NET turns WAL mode
 * on again when it opens the database.
 *
 * @param {string} file
 * @returns {boolean} False when SQLite cannot read the database
 */
function foldLog(file) {
    let mode;
    try {
        const db = new DatabaseSync(file, { timeout: 2000 });
        try {
            mode = db.prepare('PRAGMA journal_mode = DELETE').get()?.journal_mode;
        } finally {
            db.close();
        }
    } catch (err) {
        // 5 and 6: SQLITE_BUSY, SQLITE_LOCKED.
        if ([5, 6].includes(/** @type {any} */ (err).errcode & 0xff)) {
            throw new Error('Another program is using the VRCX database on this computer.', { cause: err });
        }
        return false;
    }
    if (mode !== 'delete') {
        throw new Error('Another program is using the VRCX database on this computer.');
    }
    return true;
}

/**
 * Keeps `source` as `target`. A second name for the same file where the file
 * system has them, which costs no space; a copy elsewhere.
 *
 * @param {string} source
 * @param {string} target
 */
function keepAs(source, target) {
    try {
        fs.linkSync(source, target);
        return;
    } catch {
        // No hard links here.
    }
    const part = `${target}.part`;
    fs.copyFileSync(source, part);
    syncToDisk(part);
    fs.renameSync(part, target);
}

/**
 * @param {string} file The database about to be replaced
 * @param {Date} now
 * @returns {string} The backup
 */
function backUp(file, now) {
    const folder = path.join(path.dirname(file), 'backups');
    fs.mkdirSync(folder, { recursive: true });
    const name = `VRCX-${now.toISOString().replaceAll(/[:.]/g, '-')}-before-return.sqlite3`;
    const backup = path.join(folder, name);
    // Copied before SQLite looks at it: a database damaged beyond opening is kept as it is, with its log, which
    // SQLite may throw away as not belonging to it.
    const log = `${backup}-wal`;
    if (fs.existsSync(`${file}-wal`)) {
        fs.copyFileSync(`${file}-wal`, log);
    }
    try {
        if (foldLog(file)) {
            fs.rmSync(log, { force: true });
        }
        keepAs(file, backup);
    } catch (err) {
        fs.rmSync(log, { force: true });
        throw err;
    }
    syncFolder(folder);

    const old = fs
        .readdirSync(folder)
        .filter((entry) => BACKUP_FILE.test(entry))
        .toSorted()
        .slice(0, -BACKUPS_KEPT);
    for (const entry of old) {
        fs.rmSync(path.join(folder, entry), { force: true });
        fs.rmSync(path.join(folder, `${entry}-wal`), { force: true });
    }
    return backup;
}

/**
 * Puts the staged copy in the database's place, keeping the old one in
 * `backups/`. Call before anything opens the database. Throws, with the old
 * database untouched, when it cannot.
 *
 * @param {string} file The database
 * @param {Date} [now]
 * @returns {{ backup: string | null }}
 */
function applyIncoming(file, now = new Date()) {
    const incoming = incomingPath(file);
    checkDatabase(incoming);
    const backup = fs.existsSync(file) ? backUp(file, now) : null;
    try {
        // SQLite would replay a log it finds beside the new database into it.
        for (const suffix of ['-wal', '-shm', '-journal']) {
            fs.rmSync(`${file}${suffix}`, { force: true });
        }
        fs.renameSync(incoming, file);
    } catch (err) {
        if (backup && !fs.existsSync(`${backup}-wal`)) {
            // Possibly the same file under a second name, which must not follow what the database does next.
            fs.rmSync(backup, { force: true });
        }
        throw err;
    }
    syncFolder(path.dirname(file));
    return { backup };
}

/** @param {unknown} err */
function messageOf(err) {
    return err instanceof Error ? err.message : String(err);
}

module.exports = {
    NEWEST_SCHEMA_VERSION,
    localDatabasePath,
    partialPath,
    incomingPath,
    describeLocalDatabase,
    stageIncoming,
    discardIncoming,
    hasIncoming,
    applyIncoming
};

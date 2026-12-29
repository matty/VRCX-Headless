# Database

Everything VRCX records is in one file, `VRCX.sqlite3`. In Docker that is `/data/VRCX.sqlite3`, so `vrcx-data/VRCX.sqlite3` on the host. Without Docker it is in the data folder of the [Linux](install-linux.md#where-things-are) or [Windows](install-windows.md#where-things-are) install.

The commands on this page are for Docker. Without it, use `vrcx-headless stop`, `start` and `import <file>` instead.

> [!CAUTION]
> The file holds your VRChat session, saved VRChat passwords in plain text and the server's sign-in secrets. Treat it, and every backup of it, as a password.

## One server, one database

VRCX assumes it is the only program writing to its database.

- **Never run upstream VRCX and the server on the same file.** Nothing stops you, and the file can be damaged.
- **Two servers can't share it.** The second refuses to start and names the first. The lock is the file `<database>-lock`: never delete it. It is released when the server ends, however it ends. (`<database>.lock` is a second file, for servers from before this lock.)
- **Keep it on a disk of the same machine.** Over a network share (NFS, SMB) the lock may not hold.

## Where the database is

The first of these that is set:

1. `VRCX_DATABASE`
2. `VRCX_DatabaseLocation` in `VRCX.json`
3. `VRCX/VRCX.sqlite3` in `%APPDATA%` on Windows, or in `$XDG_CONFIG_HOME` (usually `~/.config`) elsewhere

`info` prints the path in use.

## Import a desktop database

**From the desktop app** (recommended): click **Local** in the status bar, then **Move my data to a server**. Set up the server's [sign-in](signing-in.md) first, by opening it once in a browser.

**From a file:** close VRCX on the PC and copy its `VRCX.sqlite3` into `vrcx-data` **under another name**, such as `desktop.sqlite3`. Under its own name it would overwrite the server's database, with no backup. Then run:

```bash
docker compose run --rm vrcx import /data/desktop.sqlite3
```

If the server is running, restart it to apply the import. Delete the copy afterwards: it holds your VRChat session.

What to know:

- **It replaces the server's data.** The old database is first saved to `backups/VRCX-<time>-before-import.sqlite3.gz`.
- **The server stops with exit code 75 to apply it** when the app sent the file. Docker and an installed service start it again; from a checkout you have to.
- **You stay signed in** to the server, and it goes on with the imported VRChat session. VRChat may ask for a 2FA code from a new address: use `login`.
- **A database from a newer VRCX is refused.** Update the server first.
- **When you copy a file yourself**, close VRCX first. A `-wal` file beside it is not read.

## Take your data back to a desktop

In the desktop app, open Settings > Advanced and choose **Go back to local mode**, then **Bring the server's data to this computer**.

- **The copy has no credentials**, so you sign in to VRChat again on the PC.
- **The PC's old database** is kept in its `backups/` folder (the newest three).
- **The server needs free space**, up to twice the database's size, while it makes the copy.
- **The server keeps running and recording.** If no other device uses it, stop it, so that two VRCX are not signed in to one account:

```bash
docker compose stop
```

## Backups

Each time `serve` starts, and before it touches the database, it saves a compressed copy to `backups/VRCX-<time>.sqlite3.gz` next to it.

- **It keeps 5** (`VRCX_DB_BACKUPS`): the newest, and always one that is at least a day older, so a server that keeps restarting can't push out every good copy.
- **Copies made before an import** are counted apart and removed only by later imports.
- **They are on the same disk.** Copy them elsewhere to survive a broken disk.
- **A damaged database** is copied as it is, with its `-wal` file, and the log says so.

### Restore a backup

Replace the file name with yours. The `-wal` and `-shm` files must go, or SQLite replays the old changes over the restored file.

```bash
docker compose stop
```

```bash
rm -f vrcx-data/VRCX.sqlite3-wal vrcx-data/VRCX.sqlite3-shm
```

```bash
gunzip -c vrcx-data/backups/VRCX-2026-12-04T19-30-00-123Z.sqlite3.gz > vrcx-data/VRCX.sqlite3
```

Only if the backup has a `.sqlite3-wal.gz` file beside it:

```bash
gunzip -c vrcx-data/backups/VRCX-2026-12-04T19-30-00-123Z.sqlite3-wal.gz > vrcx-data/VRCX.sqlite3-wal
```

```bash
docker compose up -d
```

## Friends list backups

Off by default. Set `VRCX_FRIENDS_BACKUPS` to the number of files to keep, such as `30`, and restart the server.

While it is signed in to VRChat, the server then saves your friends list to `backups/friends/friends_<your user ID>_<date>_<number of friends>.csv`, next to the database. Any spreadsheet program opens it. Each friend has their user ID, name, trust level, friend number, your memo, your VRChat note and the local favorite groups they are in.

- **At most one a day**, by UTC date, and only when something changed. The first is written a minute or two after sign-in.
- **It keeps that many for each account**, and one older file for as long as that lists clearly more friends than all of those.
- **It can't add friends back.** VRChat has no way to; the file tells you whom to send a request.
- **Memos and notes are in plain text.** Keep the files as private as the database.
- **Text that starts like a formula** (`=`, `+`, `-`, `@`) gets a `'` in front, so that a spreadsheet doesn't run it.

## Upgrades

A new version may migrate the database when it first starts. If that fails, on a full disk for example, the server exits with code 1 and tries again at the next start.

An older server refuses a database that a newer one migrated and leaves it untouched. See [Go back to an older version](updating.md#go-back-to-an-older-version). That check covers upstream VRCX's part of the database only, not the fork's own tables.

How the server uses the file is in [Database worker](../architecture/database-worker.md).

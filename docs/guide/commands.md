# Commands

In Docker, from the folder with `compose.yaml`:

```bash
docker compose run --rm vrcx <command>
```

Installed [on Linux](install-linux.md#commands) or [on Windows](install-windows.md#commands), which also have `start`, `stop`, `logs` and more:

```bash
vrcx-headless <command>
```

From a checkout:

```bash
pnpm run server -- <command>
```

Prefer `docker compose run` over `docker exec`, which ignores a version [installed from the app](updating.md#let-the-container-update-itself).

## Server

| Command      | What it does                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| `serve`      | Runs the server. It also starts without a VRChat sign-in, but clients can't connect until there is one |
| `setup-totp` | Sets or replaces the [sign-in code](signing-in.md)'s secret                                            |

## VRChat account

| Command  | What it does                                             |
| -------- | -------------------------------------------------------- |
| `login`  | Signs in to VRChat, asking for the password and 2FA code |
| `whoami` | Shows the signed-in account                              |
| `logout` | Ends the VRChat session. Saved logins are kept           |

## Database

| Command                          | What it does                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------- |
| `info`                           | Shows the database's path and version, the server's version and the account     |
| `migrate [--user=usr_…]`         | Creates the database, or brings it to the current version                       |
| `tables`                         | Counts the rows of each table                                                   |
| `query "SELECT …"`               | Runs a read-only query                                                          |
| `import <file>`                  | [Replaces the database](database.md#import-a-desktop-database) with a desktop's |
| `reset-activity-cache [--force]` | Clears the cached Activity data, which is rebuilt from your history             |

`migrate` and `reset-activity-cache` refuse to run beside a running server unless given `--force`.

## Updates

| Command                           | What it does                                                                                                                                        |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check-update [--force] [--json]` | Is there a newer upstream VRCX, and a release of this fork for it? Exits with 1 when there is no fork release yet. `--force` skips the 6-hour cache |
| `update-web-bundle [--force]`     | Installs the newest browser client now. `--force` skips the 30-minute cache                                                                         |

## Options

| Option                                               | What it does                                                                          |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `--db=PATH`                                          | Uses this database                                                                    |
| `--db-backups=N`                                     | Overrides `VRCX_DB_BACKUPS` for one run                                               |
| `--create`                                           | Allows creating the database. `migrate` always does                                   |
| `--force`                                            | See the commands above                                                                |
| `--json`                                             | Prints JSON (`check-update`)                                                          |
| `--username=NAME`                                    | Skips `login`'s name prompt                                                           |
| `--user=ID`                                          | Creates the tables of an account the database has never seen. `login` does it for you |
| `--endpoint=URL`, `--websocket=URL`                  | Uses another VRChat API address                                                       |
| `--tls-cert=PATH`, `--tls-key=PATH`, `--trust-proxy` | See [HTTPS and reverse proxies](reverse-proxy.md)                                     |

`--db PATH` works as well as `--db=PATH`. An unknown option, a missing value or an extra argument stops the command with exit code 2 before it opens anything.

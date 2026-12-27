# VRCX-Headless server

A Node process that owns `VRCX.sqlite3` and the VRChat connection, and serves the browser client and the API the clients use. It runs VRCX's own data layer unmodified, so it stays in step with upstream.

**To run a server, start with [Getting started](../docs/getting-started.md).**

## Where to find what

| Topic                                              | Page                                                                                                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Docker setup                                       | [Getting started](../docs/getting-started.md)                                                                                                    |
| Environment                                        | [Configuration](../docs/guide/configuration.md)                                                                                                  |
| Commands                                           | [Commands](../docs/guide/commands.md)                                                                                                            |
| TOTP setup, signing in with an identity provider   | [Signing in](../docs/guide/signing-in.md)                                                                                                        |
| Image tags, updating, updating from the app        | [Updating](../docs/guide/updating.md)                                                                                                            |
| Startup database backups, restoring                | [Backups](../docs/guide/database.md#backups)                                                                                                     |
| Importing a desktop database, taking the data back | [Database](../docs/guide/database.md)                                                                                                            |
| Behind a reverse proxy                             | [HTTPS and reverse proxies](../docs/guide/reverse-proxy.md)                                                                                      |
| Security notes                                     | [Security](../docs/guide/security.md)                                                                                                            |
| How it works                                       | [Architecture](../docs/architecture/README.md), [Server runtime](../docs/architecture/server-runtime.md), [Seams](../docs/architecture/seams.md) |

## Running from a checkout

Needs Node 24.15 or newer whose bundled SQLite is 3.51.3 or later (`node -p process.versions.sqlite`; Node 24.21.0 is known to work).

```bash
pnpm run vrcx:apply              # builds vrcx-patched/, needs the submodule: git submodule update --init
pnpm install --frozen-lockfile
pnpm run server -- migrate
pnpm run server -- login
pnpm run server -- serve
```

`pnpm run server -- <command>` is the container's entry point. `serve` also serves the browser client once `pnpm run prod-web` has built it; without that it is API only.

Tests: `pnpm run test:server`, and `pnpm run test:integration` against a [fake VRChat](test/harness/README.md). The container is built from [`Dockerfile`](Dockerfile); see [Releases](../docs/release.md#the-container).

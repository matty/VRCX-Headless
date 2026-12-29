# Configuration

The server is configured with environment variables. All are optional.

| Installed with                                         | Set them in                                           | Apply a change with     |
| ------------------------------------------------------ | ----------------------------------------------------- | ----------------------- |
| Docker                                                 | `environment` in `compose.yaml`                       | `docker compose up -d`  |
| [The Linux command](install-linux.md#where-things-are) | `/etc/vrcx-headless/server.env`                       | `vrcx-headless restart` |
| [The Windows Setup](install-windows.md#settings)       | **Settings** in the Start menu's VRCX-Headless Server | `vrcx-headless restart` |

## Basics

| Variable           | Default                           | What it does                                                                                                   |
| ------------------ | --------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `VRCX_SERVER_HOST` | `0.0.0.0`                         | Address to listen on                                                                                           |
| `VRCX_SERVER_PORT` | `9000`                            | Port to listen on                                                                                              |
| `VRCX_LOG_LEVEL`   | `info`                            | How much the server logs: `debug`, `info`, `warn` or `error`. [Reading it](troubleshooting.md#reading-the-log) |
| `VRCX_DATA_DIR`    | `/data` in the container          | VRCX's data folder. Fixed when installed as a service                                                          |
| `VRCX_DATABASE`    | `VRCX.sqlite3` in the data folder | Full path of the database ([how it is found](database.md#where-the-database-is))                               |

## Signing in to the server

Details in [Signing in](signing-in.md).

| Variable                  | Default                        | What it does                                                                    |
| ------------------------- | ------------------------------ | ------------------------------------------------------------------------------- |
| `VRCX_SERVER_TOTP_SECRET` |                                | The TOTP secret (base32), instead of setting it up in the browser               |
| `VRCX_OIDC_ISSUER`        |                                | Your identity provider's URL. Turns on single sign-on, **in place of** the code |
| `VRCX_OIDC_CLIENT_ID`     |                                | The provider client's ID. Required with the issuer                              |
| `VRCX_OIDC_REDIRECT_BASE` |                                | The server's public URL. Required with the issuer                               |
| `VRCX_OIDC_GROUP`         | anyone allowed by the provider | Only let this group in                                                          |
| `VRCX_OIDC_NAME`          | `single sign-on`               | The name on the sign-in button                                                  |

## Signing in to VRChat unattended

| Variable            | What it does                                                                                          |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| `VRCHAT_PASSWORD`   | Password for `login`, instead of a prompt                                                             |
| `VRCHAT_2FA_CODE`   | One 2FA code, for one `login`                                                                         |
| `VRCHAT_2FA_SECRET` | The secret (base32) of your VRChat account's authenticator, so the server can sign in again by itself |

## HTTPS and proxies

Details in [HTTPS and reverse proxies](reverse-proxy.md).

| Variable                                      | Default | What it does                                                                              |
| --------------------------------------------- | ------- | ----------------------------------------------------------------------------------------- |
| `VRCX_SERVER_TLS_CERT`, `VRCX_SERVER_TLS_KEY` |         | PEM files to serve HTTPS directly. Both or neither                                        |
| `VRCX_SERVER_TRUST_PROXY`                     | off     | `1` believes a reverse proxy's `X-Forwarded-Proto` and `X-Forwarded-Host`                 |
| `VRCX_PUBLIC_ORIGIN`                          |         | The URL browsers use, such as `https://vrcx.example.org`                                  |
| `HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY`       |         | A proxy for the server's own requests. Outside the image, also set `NODE_USE_ENV_PROXY=1` |
| `NODE_EXTRA_CA_CERTS`                         |         | A CA certificate (PEM) to trust, for a self-signed service on your network                |

## Updates

Details in [Updating](updating.md).

| Variable                           | Default               | What it does                                                                                                                                                              |
| ---------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VRCX_SELF_UPDATE`                 | off                   | `1` lets the app update the server in its container. Always on when installed as a service                                                                                |
| `VRCX_SELF_UPDATE_START_LIMIT_MS`  | 20 minutes            | How long a new version may take to start before the old one is put back                                                                                                   |
| `VRCX_UPDATE_WEBHOOK_URL`          |                       | A URL that updates this server. **A secret**                                                                                                                              |
| `VRCX_UPDATE_WEBHOOK_METHOD`       | `POST`                | `POST`, `GET`, `PUT` or `PATCH`                                                                                                                                           |
| `VRCX_UPDATE_WEBHOOK_HEADERS`      |                       | Headers, one `Name: value` per line                                                                                                                                       |
| `VRCX_UPDATE_WEBHOOK_BODY`         |                       | Request body, sent as JSON unless a `Content-Type` header says otherwise                                                                                                  |
| `VRCX_UPDATE_WEBHOOK_INSECURE_TLS` | off                   | `1` accepts any certificate from the webhook, such as a self-signed one. Only for a service on your own network                                                           |
| `VRCX_WEB_BUNDLE_UPDATE`           | on                    | `0` stops automatic updates of the browser client                                                                                                                         |
| `VRCX_UPDATE_REPO`                 | `matty/VRCX-Headless` | GitHub repository to update from (`owner/name` or URL). It decides what every connected desktop installs. A server run from source defaults to `WentTheFox/VRCX-Headless` |
| `GITHUB_TOKEN` or `GH_TOKEN`       |                       | Raises GitHub's limit on update checks from 60 to 5,000 an hour                                                                                                           |

`VRCX_SERVER_IMAGE` is set in the image; leave it alone.

## Data and caches

| Variable                      | Default           | What it does                                                                                             |
| ----------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------- |
| `VRCX_DB_BACKUPS`             | `5`               | [Backups](database.md#backups) to keep. `0` turns them off                                               |
| `VRCX_FRIENDS_BACKUPS`        | off               | [Friends list backups](database.md#friends-list-backups) to keep, such as `30`. Setting it turns them on |
| `VRCX_IMPORT_MAX_BYTES`       | 4 GiB             | Largest database that can be imported                                                                    |
| `VRCX_USER_CACHE_TTL`         | `604800` (7 days) | Seconds a stored user is used before asking VRChat again                                                 |
| `VRCX_ENTITY_CACHE_FRESH_TTL` | `60`              | Seconds a stored world, avatar or group is used before asking VRChat again                               |

## Game log

Worth changing only if the game log looks wrong. The rules behind them are in [Device channel](../architecture/device-channel.md).

| Variable                         | Default | What it does                                                                                                                                           |
| -------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VRCX_SESSION_CLOSE_MINUTES`     | `10`    | Minutes VRChat must show you on a phone or standalone headset, or offline while a PC reports its game running, before that PC's game session is closed |
| `VRCX_API_ROW_TOLERANCE_SECONDS` | `60`    | How far a world join seen by the server may be from the one in the PC's log and still count as the same                                                |
| `VRCX_INGEST_LOOKUPS_PER_MINUTE` | `30`    | Lookups of unknown players a minute                                                                                                                    |
| `VRCX_INGEST_MISSING_USER_HOURS` | `24`    | Hours before asking again for a player VRChat said does not exist                                                                                      |

## Avatar database

| Variable         | What it does                                                                         |
| ---------------- | ------------------------------------------------------------------------------------ |
| `AVTRDB_CONTACT` | Your email, Discord name or URL. **Avatar database lookups are off until it is set** |

[avtrDB](https://avtrdb.com), which the avatar search and the Avatars tab use, blocks clients whose owner it can't reach ([its rules](https://avtrdb.com/faq#06_public_use)). The server sends your contact with each request, as `VRCX-Headless/<version> (<contact>)`. Empty values and `example.com`, `.org` and `.net` addresses count as unset.

Its rules also ask for personal, non-commercial use only, no use of its image CDN without asking, and no automated access, coding assistants included, unless agreed with the operator.

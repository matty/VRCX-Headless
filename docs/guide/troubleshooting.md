# Troubleshooting

Start with the server's log:

```bash
docker compose logs --tail=100 vrcx
```

Without Docker, that is `vrcx-headless logs`.

### Reading the log

Each event is one line: the time (UTC), how serious it is, what happened, then details as `name=value`. After an error comes what caused it.

```
2026-12-29T10:00:02.120Z INFO  Signed in to VRChat user="Example User" userId=usr_…
2026-12-29T10:00:02.410Z INFO  Connected to VRChat's event stream
2026-12-29T10:41:13.007Z WARN  Lost VRChat's event stream; connecting again code=1006
```

- `ERROR`: something failed that should not have. The lines starting with `at` below it say where; include them in a bug report.
- `WARN`: something went wrong that the server retries or works around. A problem that keeps repeating is logged at most once a minute; `alsoSinceLastLine` says how many more there were.
- `INFO`: normal events, such as sign-ins, clients and desktops connecting, backups and updates.

For more detail, every request to VRChat included, set `VRCX_LOG_LEVEL: debug`. `warn` leaves only problems and the lines for start and stop.

## Server

**Nothing loads, or clients say the server is not ready.** Clients can connect only once the server is signed in to VRChat and has loaded your friends. Check with `whoami`, and sign in with `login`.

**It won't start: another process has the database.** Another server uses the same file; the message names it. Stop that one. Don't delete the lock file.

**It won't start: the database is from a newer version.** Update the server, or [go back properly](updating.md#go-back-to-an-older-version).

**It can't write to `/data`.** The container runs as user 1000. If Docker created the folder it belongs to root:

```bash
sudo chown -R 1000:1000 vrcx-data
```

**It stopped after an import and did not come back.** That stop is part of the import. Start it, and set `restart: unless-stopped` for next time.

**The installer says the server did not answer.** Another program may use port 9000. Change `VRCX_SERVER_PORT` in the [settings file](configuration.md) and run `vrcx-headless restart`.

**From a checkout it refuses to start because of SQLite.** Use a newer Node: 24.21.0 is known to work. `node -p process.versions.sqlite` must print 3.51.3 or later.

**Avatar database lookups fail.** Set [`AVTRDB_CONTACT`](configuration.md#avatar-database).

## Signing in

**The code is refused.** Each code works once, so wait for the next one. Codes depend on the time: check the clocks of the server and the phone.

**"Cross-origin request refused".** See [HTTPS and reverse proxies](reverse-proxy.md#cross-origin-request-refused).

**The code or the 2FA app is lost.** See [Reset a lost code](signing-in.md#reset-a-lost-code).

## Game log

**Nothing new appears.** The game log comes from the desktop app on the PC you play on, so it must be running and connected.

**A second PC's game log is missing.** The server follows one game at a time. The rest arrives when the first game ends or its seat is released (status bar > Headless).

## Desktop app

**It opens the connection screen although it was connected.** The server marked **Default** is probably an old or unreachable one. Pick another and use **Set default**.

**An update keeps failing.** Look in `fork-update.log`, and on Windows also `apply-update.log`, in `%APPDATA%\VRCX` or `~/.config/VRCX`. You can always install the release by hand.

### Linux

Run the AppImage from a terminal to see its messages.

**It crashes at launch, or the taskbar icon appears and vanishes.** Usually the graphics driver, with a message such as `'--ozone-platform=wayland' is not compatible with Vulkan` or `GPU process isn't usable. Goodbye.` Start it with `--disable-gpu`, on the command line or in the `Exec=` line of the `.desktop` file.

**It does nothing at all after a `kill -9`.** An old mount is left over. Find it, then unmount the path it shows:

```bash
mount | grep AppImage
```

```bash
fusermount -u <mount path>
```

**No window and no messages, with a custom CA certificate.** Versions up to 20261114.23.0 have this bug. Update, or change the `Exec=` line of `~/.local/share/applications/VRCX-Headless.desktop`:

```
Exec=env NODE_EXTRA_CA_CERTS=<home>/.config/VRCX/custom-ca.pem <path-to-AppImage> --ozone-platform-hint=auto
```

## The health page

Sign in to the server in a browser and open `/api/health`. It is JSON, with:

- whether the server is signed in to VRChat, and when VRChat last sent an event
- each connected client and how far behind it is
- each desktop: its last contact, its game session, and game-log lines that could not be processed (`deadLetters`, `fault`)
- which desktop holds the game seat, and which wait
- the database queue, delays and memory use
- warnings that need your attention

The server logs the main figures too.

## Still stuck?

Check [Known limitations](../known-limitations.md), then [open an issue](https://github.com/matty/VRCX-Headless/issues) with the version and the log. Remove names and ids you don't want public.

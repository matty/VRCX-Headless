# Known limitations

What VRCX-Headless does not do, or does differently, on purpose or because it can't be done exactly. AGENTS.md calls this page §9. How the updaters work, which was here too, is in [Updates](architecture/updates.md).

- [Accounts and devices](#accounts-and-devices)
- [Local and headless mode](#local-and-headless-mode)
- [Settings](#settings)
- [Staying in sync](#staying-in-sync)
- [The browser client](#the-browser-client)
- [The browser client on a phone](#the-browser-client-on-a-phone)
- [Pages](#pages)
- [Game log from the desktop](#game-log-from-the-desktop)
- [The server](#the-server)
- [Security](#security)

## Accounts and devices

- **One VRChat account per server.** Tables are named per account through a global set at sign-in (`dbVars.userPrefix`).
- **One game at a time.** Several desktops may connect, but the server follows one desktop's game session; the others' events wait until it ends.
- **No macOS app**, and no upstream CefSharp build.

## Local and headless mode

- **Headless mode is opt-in, and moving either way replaces, never merges** (`server/src/db/import.ts`, `server/src/db/export.ts`).
- **The desktop app never starts a server.** With none reachable it shows its connection screen.
- **Going back to local leaves two histories.** The server goes on recording and stays signed in to VRChat, so two VRCX are connected to one account and can disturb each other. Stopping the server is up to you. The copy has no VRChat sign-in in it ([decision 0021](decisions/0021-export-leaves-credentials-out.md)).
- **Unsent game-log events stay behind** in that server's outbox when you go back. They return only as far as VRChat's own logs still hold them.
- **The window freezes for a moment** while the app checks a very large downloaded database.
- **Local mode has no server features**: no seen avatars, and upstream's own caches.

## Settings

- **Some settings live on the PC**, in `VRCX.json` (`VRCXStorage`): the window's place and other settings of that machine. The rest are on the server and shared.
- **Theme, language, table density, trust colours, status indicators and fonts ask for a reload** when another device changes them, because they restyle the whole page (`clientReload` in `shared/protocol/settings-keys.ts`).
- **Start with Windows, start with SteamVR and the app launcher** changed on another device take effect on a desktop at its next start.
- **The custom VRChat endpoint needs a restart** of the server and the other clients (`SETTINGS_NEEDS_RESTART`).
- **Two devices editing one list:** the second change is refused, and that device shows the current list to redo it on.

## Staying in sync

- **What the server missed arrives without alerts.** After its VRChat connection was down, changes it catches up on show without a toast or sound. A friend's bio change can still alert (off by default).
- **So does what arrives while a client rebuilds** after a long disconnect ([Resync](architecture/sync-channel.md#resync)).
- **The follow-up of an unconfirmed change is lost on reload.** The app says a change may not be saved, and later whether it was; it remembers which only while it is open (`shared/link/rpc.ts`).
- **A large reply can be lost after a minute.** Replies over 64 KiB are kept only in memory. A retry after that learns that the change was made, not its answer.
- **A feed row can be stored twice across a server restart**, when the server derives one change from two sources. The memory that catches this starts empty (`server/src/feed-dedup.ts`).
- **A friend-log entry can show twice until the table reloads**, when a client derives it more than 2 seconds after the server did (`changedDelayMs`, `shared/link/row-router.ts`).

## The browser client

- **PC features are missing**: Discord, the registry, screenshots, copying an image, desktop notifications. An unsupported button says "not available in the web client" (`client-web/shims/app-api.ts`).
- **Launching VRChat uses a `vrchat://launch` link**, so there are no launch arguments, forced VR or desktop mode, or check that the game is installed.
- **Worlds and avatars never show as cached**, since a browser can't see VRChat's cache.

## The browser client on a phone

How the layout works is in [Phone layout](phone-layout.md).

- **No drag and drop**: reordering the menu, favourites and dashboard, and dropping a screenshot on the metadata tool (its Browse button works).
- **Hover-only information** can't be reached by tap. Context menus open on a long press.
- **Panels can't be resized**, so a phone never changes the sizes the desktop saved.
- **Installing needs HTTPS** or `localhost`. There is no service worker and no offline mode.
- **The status bar stays** above the tab bar, without its clocks. What does not fit is cut off. With the New UI on it shows only when something is wrong, so what is playing is not shown.
- **With the New UI on, the Friend List leaves some columns out**: join count, languages, mutual friends and the account's dates show once the list is sorted by them. Unfriend is in the profile's menu.
- **The address bar's colour** is the dark theme's, whatever theme is chosen.

## Pages

- **Instance queue banner:** VRChat announces a ready place once, so an app opened or reloaded after that shows no banner. The countdown uses the device's clock.
- **Current Instance** forgets who left when the server restarts while you play. It then lists those still there, and those who leave from then on.
- **Recap** counts only what was recorded (`overlay/src/services/recap.js`):
  - Play without the desktop app running is missing, except world joins the server saw.
  - Those, and visits cut off by a crash, count without a time, and the page says how many.
  - Two accounts in one database share their worlds and people, as the game log does not say who played.
  - New friends are only those still on the friend list.
- **Year recap** opens by itself in January and February only, from the recap of 2026 on, and once per database. While VRChat runs, it waits for a click in VRCX. For a second account, play it from Settings > Interface.
- **While you were away** ([how it works](architecture/away-summary.md)):
  - Invites sent while the server was off or without VRChat may be missing. New and lost friends and new names from then show the time they were found.
  - Answered or withdrawn friend requests are not listed: VRChat only tells which ones wait.
  - Use on a client from before this feature is not noticed, so it counts as being away.
  - Someone the app has not loaded, such as a lost friend, shows an icon instead of a picture.
  - Lost friends have no star, because VRChat drops the favourite with the friendship.
  - It follows the account last signed in on the server. Switching accounts starts it over.

## Game log from the desktop

The server stores the game log from the lines a desktop sends ([Device channel](architecture/device-channel.md)). What it can't do exactly:

### Lines that can be lost

- **Older play on a new PC.** A desktop the server has never seen sends at most the last 24 hours, and nothing older than the newest game-log row the server has from any desktop.
- **A very long outage.** At 100,000 events or 50 MiB the desktop's outbox is full, and the log is read again later. Lines in files VRChat has deleted by then are lost. This takes days of play without the server.
- **The last line before a crash**, if VRChat did not finish writing it (`overlay/Dotnet/LogLineReader.cs`).
- **A game start or stop when the disk fails twice.** If a write can't be forced to disk, a copy is written; if that fails too, a power loss can lose the event (`overlay/src-electron/deviceOutbox.js`).
- **A video title after a server restart** that fell between its two lines.

### Times that are approximate

- **You closed the game while the desktop app was not running.** Players still there get their "left" time from when VRChat showed you offline, or from the log's last line.
- **Starts and stops inside a replayed span** are dropped, so those plays end at their log file's last line.
- **A crashed play followed by a new game without a line yet** opens with the old play's instance. The first world change then writes "left" rows for it.
- **A few values** upstream sets from the clock keep the server's time.

### Rows that can appear twice

- **A world join seen by the server** is replaced by the log's only when their times are close (`VRCX_API_ROW_TOLERANCE_SECONDS`). One further off stays beside it. So does one whose visit never ends in the log, or whose record was lost when the server died at that moment (`server/src/device/api-rows.ts`).
- **A repeated video or resource URL** after a restart, since upstream remembers the last one in memory.
- **A line read again after a reset** can parse differently, because the log reader's context (the recent world name, video errors already reported) starts empty.
- **A gap read again right after a replay.** If the lines follow the replay in number, those of the last second run again.
- **A dead letter**, if the server is killed right after storing it.

### Other edge cases

- **Until the server is signed in to VRChat**, a notification line waits, and so does every game-log line after it.
- **Side effects can repeat.** A line whose write failed, or that was running when the server was killed, runs again. Its rows are stored once; an alert or lookup can happen again.
- **A line that throws keeps what it did**, as on a desktop, and is stored as a dead letter.
- **A row stored after an earlier write of its line failed is not announced**: clients see it when they reload the table (`afterCommit`, `server/src/db/gateway.ts`).
- **A player who left twice within one second** can be listed as still there when the instance is rebuilt from the database. The rows can't tell the two apart.
- **When daylight saving time ends**, an hour of log times repeats. A restart in that hour can send lines again, which are stored once.
- **Two VRChat processes on one PC** are assumed not to mix their lines.
- **Servers for two accounts on one PC:** the log does not say who played, so one account's play can be sent to the other's server the first time.
- **A replayed video line holds up VRChat's events** while its title is looked up on YouTube, for up to 30 seconds.
- **Replays store more than upstream's.** Past plays are closed properly, which upstream's start-up replay does not do.
- **The outbox can briefly exceed its limit** after a large replay, because refusing would start the replay again for ever.

## The server

- **The database must be on a local disk.** The write lock holds between processes and containers on one machine, not over a network share ([decision 0022](decisions/0022-kernel-lock-on-a-local-disk.md)). It does not stop an upstream desktop build either.
- **`login` takes no write lock.** It runs beside a running server on purpose; SQLite keeps the file consistent.
- **A very large read still holds up the server**, because its rows are converted on the main thread. Read sizes are capped (`limitDbArguments`, `server/src/http/rpc-db-policy.ts`).
- **Spoken alerts** come from a client, never the server.
- **Node.** `package.json` asks for 24.15 or newer, but the server also needs SQLite 3.51.3 or later and checks that at start. Whether every such Node has it is not known.
- **Upstream's data layer has few tests of its own.** `server/test/db.test.ts` is the closest thing to a migration test.

## Security

Everyone who can sign in is the owner, so these are accepted ([decision 0014](decisions/0014-rpc-route-findings-are-defence-in-depth.md), [Access control](architecture/access-control.md)).

- **A client can make the server fetch any `http` or `https` address**, your local network included, for at most 2 minutes and 64 MiB (`buildExecutePolicy`, `server/src/rpc-access.ts`).
- **A client can change which account or endpoint the saved logins use.** It never sees a stored password, which is sent only to its own login's address.
- **A renewed session's old token works for 30 more seconds**, so that tabs opened together stay signed in (`REFRESH_REPLAY_WINDOW_MS`, `server/src/http-auth.ts`).
- **A desktop's id is not tied to its session.** A signed-in desktop could act under another's id.

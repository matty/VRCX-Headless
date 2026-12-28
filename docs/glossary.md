# Glossary

## The pieces

| Term                            | Meaning                                                                                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **VRCX, upstream**              | The original app, [vrcx-team/VRCX](https://github.com/vrcx-team/VRCX). This project is a fork of it.                                                       |
| **Server**                      | The headless half: a Node process, in Docker or as a service of Windows or Linux, that is signed in to VRChat and owns the database. Started with `serve`. |
| **Client**                      | Any app that shows the server's data: the browser client or the desktop app.                                                                               |
| **Browser client, web client**  | VRCX in a browser, served by the server itself.                                                                                                            |
| **Desktop app, desktop client** | VRCX as an Electron app for Windows and Linux. It can also read VRChat's log and control the game on that PC.                                              |
| **Web bundle**                  | The files of the browser client. The server can install a newer one without being updated itself.                                                          |

## Modes and settings

| Term                    | Meaning                                                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Local mode**          | The desktop app without a server: the database and the VRChat sign-in are on the PC, as in upstream VRCX. The default. |
| **Headless mode**       | The desktop app connected to a server, which owns both.                                                                |
| **New UI**              | The optional redesign, turned on per device in Settings > Interface.                                                   |
| **Shared setting**      | A setting stored on the server, the same on every device.                                                              |
| **Per-device override** | A different value for a shared setting on one device only.                                                             |

## Signing in

| Term                     | Meaning                                                                                                              |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| **TOTP code**            | The 6-digit code from a 2FA app that signs you in to your server. It is separate from your VRChat account's own 2FA. |
| **TOTP secret**          | The key behind the code, shown once as a QR code when you set up the server.                                         |
| **OIDC, single sign-on** | Signing in through an identity provider such as Pocket ID, in place of the code.                                     |
| **Session**              | A signed-in client. It lasts 180 days and is renewed each time the app opens.                                        |

## Data

| Term               | Meaning                                                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| **`VRCX.sqlite3`** | The database: your history, friends, notifications and settings. It also holds sign-in secrets, so treat it as one.        |
| **Feed**           | What your friends did: came online, moved, changed status, avatar or bio.                                                  |
| **Game log**       | What happened in your own game, read from VRChat's log file: worlds visited, players joining and leaving, videos.          |
| **Import, export** | Moving a whole database from a desktop to the server, and back. Both replace the data at the other end; nothing is merged. |
| **Write lock**     | What stops two servers from using one database. The file `<database>-lock`.                                                |
| **Migration**      | The change a new version makes to the database's layout when it first starts. It cannot be undone.                         |

## Several desktops

| Term             | Meaning                                                                                                   |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| **Game seat**    | The place of the desktop whose game the server follows. One desktop holds it at a time; the others wait.  |
| **Release seat** | Giving the seat up by hand, from the desktop app's status bar.                                            |
| **Outbox**       | Where a desktop keeps game events on disk until the server has stored them.                               |
| **Dead letter**  | A game-log line the server could not process. It is set aside for 30 days and counted on the health page. |

## Versions

| Term      | Meaning                                                                                                    |
| --------- | ---------------------------------------------------------------------------------------------------------- |
| **MAJOR** | The first number of a version, the date of the VRCX release it is built on: `20261114` in `20261114.30.0`. |
| **MINOR** | The second number. It rises when the server has to be updated.                                             |
| **PATCH** | The third number. It rises for changes to the clients only, which install themselves.                      |

## For contributors

| Term                | Meaning                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Pin**             | The upstream commit the `vrcx/` submodule points at.                                                                |
| **Patch**           | One labelled edit to an upstream file, in `patches/`.                                                               |
| **Overlay**         | The fork's own files that must sit inside upstream's tree, in `overlay/`.                                           |
| **`vrcx-patched/`** | The generated tree the app is built from: the pin, the patches and the overlay together.                            |
| **Seam**            | A module where the fork swaps in its own code without changing the callers, such as the database or the VRChat API. |
| **Shim**            | The stand-in module at a seam.                                                                                      |
| **Facade**          | Upstream's `database` object, through which all its code reads and writes the database.                             |
| **Commit gate**     | The part of the server that decides which writes happen and tells clients about each.                               |
| **Pipeline**        | VRChat's own event stream, a WebSocket. Only the server connects to it.                                             |
| **Sync channel**    | The server's event stream to its clients, `/api/sync`.                                                              |
| **Device channel**  | The way a desktop sends game events to the server, `/api/device/*`.                                                 |
| **RPC**             | A client's request to the server, `POST /api/rpc`.                                                                  |
| **Resume**          | A client reconnecting within a minute and being sent what it missed.                                                |
| **Resync**          | A client rebuilding what it shows after a longer gap, without raising old alerts.                                   |
| **Epoch**           | The identity of one run of the sync channel. A new one tells clients to resync.                                     |
| **Harness**         | The test tools that run the real server against a fake VRChat.                                                      |

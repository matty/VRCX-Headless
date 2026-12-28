# Updates

How the desktop app and the browser client update themselves. How to use it: [Updating](../guide/updating.md). Updating the server is in [Access control](access-control.md#the-update-webhook).

**In short:**

- Both follow **the connected server**, not the newest release on GitHub: they install the highest PATCH under the server's own `<major>.<minor>`.
- Both need a SHA-256 digest from the release and refuse a file without one.
- Upstream's own updater is off.

## Which release

The server and the clients are released together, and a PATCH changes clients only ([Releases](../release.md#versions)). `getUpdateInfo()` (`server/src/update-release.ts`) looks the release up on GitHub:

- The answer is cached for 30 minutes.
- A request (`server/src/github-api.ts`) gives up after 15 s. A failed lookup keeps the last answer, or offers no release when there is none, and is tried again after a minute. When GitHub has no release of the server's MINOR yet, it is asked again after 2 minutes.
- The repository is `VRCX_UPDATE_REPO`, or the fork's own.

`GET /api/update-info` serves it unauthenticated: nothing in it is secret, and a desktop asks before it has a session.

## The desktop app

The updater only adds to upstream's code.

| File                                              | What it does                                         |
| ------------------------------------------------- | ---------------------------------------------------- |
| `src-electron/forkUpdater.js`                     | The check, download and install, in the main process |
| `src-electron/updateDownloadGuard.js`             | Checks every download                                |
| `src-electron/windowsUpdateScript.js`             | The Windows install script                           |
| `src-electron/localUpdateSource.js`               | In local mode, asks GitHub instead of a server       |
| `src/stores/vrcxUpdaterFork.js`                   | The Updates group in Settings                        |
| `src/shared/utils/forkUpdateAsset.js`             | Which file to install                                |
| `client-desktop/shims/version-mismatch-prompt.ts` | The prompt when app and server do not match          |

### It runs before any window

`checkAndInstallForkUpdate()` runs in `app.whenReady()` before `createWindow()`, with a 5 s timeout because it blocks start-up. A splash window (`client-desktop/splash.html`) shows progress: the mark's outline closes as a download arrives. It closes as soon as the check is done, so nothing in it may need time to be seen. There is no confirmation. A failed check, or no matching release, is skipped silently; Settings has a manual check that says why.

**This is how an old app reaches a new server, so it must not depend on anything a release may change.** Keep `/api/update-info` unauthenticated and its fields stable. An app up to `20261114.18` also sends no `X-Vrcx-Request`, and the server answers its setting reads with the value alone, so its Settings page still opens.

A server switch restarts the process, so it takes the same path. What this does not catch (a failed download, an app that can't update itself, a server updated while the app is open) is left to the version-mismatch prompt, which asks first:

- **Another protocol:** nothing works until one side is updated, so the prompt stays.
- **A newer MINOR with the same protocol:** the app compares its version with the server's on every connection and asks as well, but **Not now** closes the prompt until the app restarts or the server is updated again.
- **No release yet:** the container image can be out before the release with the app is. The prompt looks again every minute.

- Only the `--no-updater` flag turns it off. Every build ships a `.no-updater` file for upstream's updater, and this one once honoured it too, which left `20261114.17` to `.20` unable to update themselves.
- It returns `true` once it has called `app.exit()`. Start-up then skips the window, the tray and `installVRCX()`, because `app.exit()` does not stop the `whenReady` chain.

### Integrity

Downloads go through upstream's `Dotnet/Update.cs`, which skips the check when the hash is empty. So `parseSha256Digest` requires GitHub's `sha256:<64 hex>` digest and throws without it.

`updateDownloadGuard.js` checks every `DownloadUpdate` in the main process, whoever asks for it:

- The URL is a GitHub release download of this platform's file.
- The version is not older than the installed one.
- Over plain HTTP to a server that is not loopback, the repository is this build's own. A custom repository therefore needs an HTTPS or loopback connection.

### Installing on Windows

`scheduleWindowsInstallAfterUpdate()` writes `apply-update.vbs`, runs it with `wscript.exe //B` and exits. The script:

1. waits for the old process to end, and ends it with `taskkill /F /PID` after a timeout. Never `/T`, which would end the script too
2. runs the installer, and waits for it and its uninstaller
3. starts the app and checks that the main process (the one without `--type=`) stays up, trying a few times

It is VBScript because a detached `cmd` without a console hangs on `tasklist | find` and `timeout`, and an Electron helper can't run while the installer replaces its exe. The NSIS installer's own relaunch and exit codes are unreliable. VBScript is a deprecated Windows feature; if it is missing, the error is in `fork-update.log`.

### Installing on Linux

`Update.Init(appImagePath)` is called before the download, so `Update.cs` replaces the AppImage in place. Unpackaged runs skip the update.

The app is started again by a detached `sh -c 'sleep 5; exec …'`, spawned before `app.exit()`: `app.relaunch()` never fires if the 3 s force-exit watchdog has to kill the process. It passes `--appimage-extract-and-run`, `--ozone-platform-hint=auto` (unless on X11) and `--post-update`, so that the new process neither restarts itself again nor asks to move the AppImage to `~/Applications`.

### Logs

`fork-update.log`, and on Windows `apply-update.log`, in `getVRCXPath()`. A packaged app has no console, so `console.log` is useless here.

## The browser client

`server/src/web-bundle.ts` brings a PATCH to browsers without a redeploy. The server installs the release's `VRCX-Headless-Web_<version>.tar.gz` into `<VRCX_DATA_DIR>/web-client/` (`current/`, `previous/`, `current.json`) and serves it instead of the image's `build/html-web`, which stays the fallback. Test: `server/test/web-bundle.test.ts`.

- **When it checks:** at `serve` startup, on `GET /api/update-info` and on the `update` RPC. There is no timer. `update-web-bundle` runs it by hand, and `VRCX_WEB_BUNDLE_UPDATE=0` turns off the automatic checks.
- **What it installs:** only a PATCH newer than both the server's own and the installed one, under the server's `<major>.<minor>`. A bundle from an earlier MINOR is replaced even with a higher PATCH.
- **What it serves:** the installed bundle only while it is a newer PATCH of the server's `<major>.<minor>`. Otherwise (another MINOR after a redeploy, a rollback, an unreadable `current.json`, the server's own version or older) the image's, which is built with the server. A server built from unreleased code keeps the last release's version, and that release's bundle, left on the volume, once misread its replies (settings read as "[object Object]").
- **Extraction is strict:** no `..`, absolute or drive paths, backslashes, links or device nodes; limits on size and number of entries; the end-of-archive marker is required. Any violation refuses the bundle.
- **A page loaded just before a swap still works:** a chunk missing from `current/` comes from `previous/`. `index.html` is revalidated, hashed chunks are immutable.
- `desktop-release.yaml`'s `build-web` job attaches the file before the release is published, because a published release can't gain files.

## Upstream's updater is off

The `.no-updater` marker (`overlay/.no-updater`, bundled through `electron-builder.config.js`'s `files`) sets upstream's `noUpdater` flag (`src-electron/main.js`). It hides upstream's update settings, checks and the "Latest Version" row.

Left on, "Auto Download" would install a genuine upstream build over the fork. It is not pointed at this fork instead, because its response shape and its string version comparison belong to upstream's API (`api0.vrcx.app`).

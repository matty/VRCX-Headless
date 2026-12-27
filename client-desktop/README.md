# Building the desktop app

To install or use the app, see [Desktop app](../docs/guide/desktop-app.md). Releases are built by CI ([Releases](../docs/release.md#desktop-release-artifacts)); this is how to build it yourself.

The app is Electron plus a .NET side for the log, the VR overlay, Discord and the registry. Its code is in `client-desktop/`, `overlay/src-electron/` and upstream's `src-electron/`.

## You need

- the .NET 10 SDK
- Node 24.15 or newer, with `pnpm run vrcx:apply` and `pnpm install --frozen-lockfile` already run at the repository root ([Development](../docs/development.md#set-up))

## 1. Build the .NET side

One project covers every system. The runtime id at the end picks the target: `linux-x64`, `linux-arm64`, `win-x64` or `win-arm64`.

```bash
dotnet build 'vrcx-patched/Dotnet/VRCX-Electron.csproj' -p:Configuration=Release -p:WarningLevel=0 -p:Platform=x64 -t:"Restore;Clean;Build" -m -r linux-x64
```

The output is in `vrcx-patched/build/Electron/<rid>/`.

## 2. Build the app

```bash
pnpm run prod-linux
```

`linux` is upstream's name for the Electron build, on every system ([Desktop platforms](../docs/architecture/desktop-platforms.md)).

To run it without packaging:

```bash
pnpm run start-electron
```

To package it (needs network, as it downloads a .NET runtime); `build-electron-arm64` is the ARM version:

```bash
pnpm run build-electron
```

The output is in `vrcx-patched/build/`: an AppImage on Linux, an installer and `win-unpacked/` on Windows.

## How it works

| Topic                                           | Page                                                     |
| ----------------------------------------------- | -------------------------------------------------------- |
| Reading VRChat's log, the outbox, the game seat | [Device channel](../docs/architecture/device-channel.md) |
| Following the server                            | [Sync channel](../docs/architecture/sync-channel.md)     |
| The updater                                     | [Updates](../docs/architecture/updates.md)               |
| Local and headless mode                         | [Ownership and seams](../docs/architecture/seams.md)     |

Kept in `VRCX.json` on the machine: the mode (`VRCX_DesktopMode`, `local` or `headless`), the device's id (`VRCX_DeviceId`), its stream for each server (`VRCX_DeviceStreams`) and how far it has read the log (`VRCX_DeviceReaderCursors`).

In local mode nothing in `client-desktop/device/` is installed: the app is upstream's.

## CI

- `.github/workflows/checks.yaml` runs the client tests on every pull request and, when started by hand, the .NET tests and the desktop bundle on Linux and Windows. It does not package or start the app.
- `.github/workflows/desktop-release.yaml` builds the release.

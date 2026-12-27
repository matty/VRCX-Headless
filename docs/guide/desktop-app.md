# Desktop app

Get it from the [latest release](https://github.com/WentTheFox/VRCX-Headless/releases/latest): a `Setup` file for Windows, an `AppImage` for Linux, each for x64 and arm64. Windows may warn about an unknown publisher, because the installer is self-signed.

## Local or headless

|                          | Local mode (default) | Headless mode  |
| ------------------------ | -------------------- | -------------- |
| Database, VRChat sign-in | On this PC           | On your server |
| Records while closed     | No                   | Yes            |
| Other devices            | No                   | In sync        |
| Status bar shows         | **Local**            | **Headless**   |

**To headless:** click **Local** in the status bar.

- **Move my data to a server** sends a copy of this database, which replaces the server's.
- **Use a server that already has my data** only connects.

Neither changes the database on the PC.

**Back to local:** Settings > Advanced > **Go back to local mode**.

- **Bring the server's data to this computer** downloads a copy. You sign in to VRChat again.
- **Use the database already on this computer** only switches. If the server is gone, the connection screen offers the same as **Use VRCX without a server**.

What is copied, replaced and backed up is in [Database](database.md#import-a-desktop-database).

## Servers

The connection screen opens when there is no working session: at first use, after you log out, or after 180 days without opening the app. Enter the server's address and the current code. If the server has no code yet, you set it up here.

With several servers, pick one from the list, and use **Set default** to choose the one that opens at launch. A self-signed certificate can be imported here too.

The status bar's Headless entry shows the connection, switches servers and signs you in or out. **Log out** keeps the server in the list.

## Playing with a server

The app reads VRChat's log on this PC and sends it to the server, which stores it for every device.

- **Keep the app open while you play.** What it missed is read from VRChat's log afterwards, as far back as VRChat keeps its logs.
- **The server can be down.** Events wait on disk and are sent later, one folder per server in `device-outbox` under `%APPDATA%\VRCX` or `~/.config/VRCX`. Deleting that folder loses game starts and stops that were not sent yet.
- **With several PCs**, the server follows one game at a time. The others wait until it ends, or until you press **Release seat** in the status bar.

## Updates

In headless mode the app updates itself at launch to the newest version that fits the server. In local mode it takes the newest release.

If the app and the server don't fit each other, a prompt says which one to update. [More on updating](updating.md)

## Problems

See [Troubleshooting](troubleshooting.md#desktop-app). To build the app yourself, see [client-desktop](../../client-desktop/README.md).

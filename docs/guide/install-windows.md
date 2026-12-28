# Install the server on Windows

A Setup installs the server as a Windows service. It starts with the PC, also when nobody is logged in, and needs no Docker.

You need:

- 64-bit Windows 10 or 11, on a PC that stays on
- a 2FA app, such as Bitwarden or Google Authenticator

**Only want it on the PC you use VRCX on?** The desktop app can [install it for you](desktop-app.md#run-a-server-on-this-computer).

## Install

1. From the [latest release](https://github.com/matty/VRCX-Headless/releases/latest), download `VRCX-Headless-Server-Setup_<version>_x64.exe`, or `_arm64.exe` for an ARM PC. The one without "Server" in its name is the desktop app.
2. Run it. Windows warns about an unknown publisher, because the file is not signed: choose **More info**, then **Run anyway**.
3. Choose who can connect: this PC only, or other devices on your network too.
4. On the last page, leave **Sign in to VRChat** ticked. **Moving your data from the VRCX desktop app?** Then untick it: the sign-in comes with your data.
5. The server opens in your browser. Scan the QR code with your 2FA app and enter the code. Do it soon: whoever opens the page first sets up the sign-in.

Then [move your data and connect the desktop app](../getting-started.md#move-your-existing-data). From another device the address is `http://<name or IP of this PC>:9000`.

A PC that sleeps records nothing. Turn sleep off in Windows' **Settings > System > Power**.

## Start menu

**VRCX-Headless Server** has:

- **Open the server**, in your browser
- **Sign in to VRChat**
- **Settings**, the settings file
- **Commands**, a window that lists the commands

## Commands

Open **Commands** in the Start menu, and type for example:

```bat
vrcx-headless status
```

| Command                    | What it does                                                               |
| -------------------------- | -------------------------------------------------------------------------- |
| `status`                   | Is it running?                                                             |
| `logs`                     | The last lines of the log                                                  |
| `start`, `stop`, `restart` | Controls the service                                                       |
| `login`                    | Signs in to VRChat                                                         |
| `setup-totp`               | Sets a new [sign-in code](signing-in.md)                                   |
| `import <file>`            | [Replaces the database](database.md#import-a-desktop-database) with a PC's |

[Every other server command](commands.md) works the same way. The service runs them, so a command starts a stopped one for as long as it takes. `migrate` and `reset-activity-cache` stop the server while they work.

## Settings

`server.env` has one `NAME=value` per line. [All settings](configuration.md). Apply a change with `restart`.

## Where things are

| What     | Where                                           |
| -------- | ----------------------------------------------- |
| Settings | `%ProgramData%\VRCX-Headless-Server\server.env` |
| Data     | `%ProgramData%\VRCX-Headless-Server\data`       |
| Logs     | `%ProgramData%\VRCX-Headless-Server\logs`       |
| Program  | `%ProgramFiles%\VRCX-Headless-Server`           |

The first three can only be opened by administrators and the service, because the data holds your VRChat session.

Setup adds a firewall rule that lets in devices on your local network only.

## Update

Press **Update server** in the app when it offers it, or run a newer Setup. Your data and settings are kept. Run a newer Setup now and then anyway, because Node comes only with it. [More on updating](updating.md)

## Uninstall

In Windows' **Settings > Apps**, uninstall **VRCX-Headless Server**. It asks whether to delete your data too, and keeps it unless you say yes.

## Without questions

`/S` installs silently. Then only this PC can connect, unless you add `/NETWORK`. `/PORT=9100` sets another port.

# Install the server on Linux or a Raspberry Pi

One command installs the server as a service that starts with the machine. It needs no Docker.

You need:

- a 64-bit Intel, AMD or ARM machine that stays on. On a **Raspberry Pi**, a Pi 3 or newer with the **64-bit** Raspberry Pi OS; the Lite version is enough
- a distribution with systemd, such as Raspberry Pi OS, Debian, Ubuntu, Fedora or Arch. On others, Alpine for example, [use Docker](../getting-started.md#with-docker)
- a 2FA app, such as Bitwarden or Google Authenticator

## Raspberry Pi: prepare the card

Skip this if your Pi already runs.

1. In [Raspberry Pi Imager](https://www.raspberrypi.com/software/), choose your Pi and **Raspberry Pi OS Lite (64-bit)**.
2. In its settings, set a user name and password, your Wi-Fi, and turn on **SSH**.
3. Write the card, start the Pi with it, and connect from your PC: `ssh <user>@<name>.local`

## Install

```bash
curl -fsSL https://github.com/matty/VRCX-Headless/releases/latest/download/install-server.sh | sudo bash
```

It asks who may connect and offers to sign in to VRChat. **Moving your data from the VRCX desktop app?** Then skip that sign-in: it comes with your data.

At the end it shows the server's address. Open it, scan the QR code with your 2FA app and enter the code. Do it soon: whoever opens the page first sets up the sign-in.

Then [move your data and connect the desktop app](../getting-started.md#move-your-existing-data).

If a firewall is on, allow the port, for example with `sudo ufw allow 9000/tcp`.

### Options

Add them after `bash -s --`:

```bash
curl -fsSL https://github.com/matty/VRCX-Headless/releases/latest/download/install-server.sh | sudo bash -s -- --port=9100
```

| Option        | What it does                                                                                               |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| `--user`      | Installs for your user only. Run it **without** `sudo`. Only this computer can connect, unless `--network` |
| `--local`     | Only this computer can connect                                                                             |
| `--network`   | Other devices can connect too                                                                              |
| `--port=N`    | Another port than 9000                                                                                     |
| `--version=V` | A certain release instead of the newest                                                                    |
| `--yes`       | Asks nothing                                                                                               |

## Commands

| Command                                  | What it does                                                               |
| ---------------------------------------- | -------------------------------------------------------------------------- |
| `vrcx-headless status`                   | Is it running?                                                             |
| `vrcx-headless logs -f`                  | Shows the log as it is written                                             |
| `vrcx-headless start`, `stop`, `restart` | Controls the service                                                       |
| `vrcx-headless login`                    | Signs in to VRChat                                                         |
| `vrcx-headless setup-totp`               | Sets a new [sign-in code](signing-in.md)                                   |
| `vrcx-headless import <file>`            | [Replaces the database](database.md#import-a-desktop-database) with a PC's |
| `vrcx-headless update`                   | Updates the server and its Node                                            |
| `vrcx-headless uninstall`                | Removes the server and keeps your data                                     |

[Every other server command](commands.md) works the same way.

## Settings

The settings file has one `NAME=value` per line. [All settings](configuration.md). Apply a change with `vrcx-headless restart`.

## Where things are

|          | Installed with `sudo`           | Installed with `--user`                       |
| -------- | ------------------------------- | --------------------------------------------- |
| Settings | `/etc/vrcx-headless/server.env` | `~/.config/vrcx-headless-server/server.env`   |
| Data     | `/var/lib/vrcx-headless`        | `~/.local/share/vrcx-headless-server/data`    |
| Program  | `/opt/vrcx-headless`            | `~/.local/share/vrcx-headless-server/program` |

The data folder holds your VRChat session. Only the service's own user, `vrcx-headless`, and root can read it.

A Raspberry Pi's SD card can fail, and the [backups](database.md#backups) are on the same card. Copy them elsewhere now and then.

## Update

Press **Update server** in the app when it offers it, or run `vrcx-headless update`. Run the command now and then anyway, because Node comes only with it. [More on updating](updating.md)

## Uninstall

```bash
vrcx-headless uninstall
```

It says where your data still is. To delete that too, your whole history included, remove the data and settings folders in the table above.

<div align="center">

<img src="docs/images/logo.png" width="640" alt="VRCX Headless">

**[VRCX](https://github.com/vrcx-team/VRCX), running 24/7 on your own server and in sync on every device.**

[![GitHub release](https://img.shields.io/github/release/matty/VRCX-Headless.svg)](https://github.com/matty/VRCX-Headless/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/matty/VRCX-Headless/total?color=6451f1)](https://github.com/matty/VRCX-Headless/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[Getting started](docs/getting-started.md) · [Features](docs/features.md) · [Documentation](docs/README.md) · [Changelog](CHANGELOG.md)

</div>

VRCX-Headless is a fork of VRCX that splits it into a **server**, which stays signed in to VRChat and keeps your history, and **clients**, the VRCX app you know, in a browser or on the desktop. Nothing is missed while your PC is off.

![Friends Locations in the New UI: each instance with its world's picture and the friends in it](docs/images/new-ui.png)

_The New UI, with example data. Turn it on in **Settings > Interface > New UI**._

## Features

- **Always on.** The server records your feed, friend log and notifications around the clock. It runs on Windows, Linux, a Raspberry Pi or in Docker, or beside the app on your own PC.
- **Any device.** Use it from a browser, with a layout for phones, or from the desktop app for Windows and Linux. Data and settings stay in sync.
- **Your existing data.** Move your VRCX database to the server, and back again if you change your mind.
- **Everything VRCX does on a PC.** The desktop app keeps the game log, VR overlay, Discord presence and game launch.
- **More to see.** Current Instance, Recap, avatar performance, an optional new design, and saved copies of deleted worlds and avatars.
- **Private by default.** Your VRChat session and saved passwords stay on your server, behind a 2FA code or single sign-on.

See [all features](docs/features.md).

## Quick start

- **On the PC you use VRCX on:** install the desktop app from the [latest release](https://github.com/matty/VRCX-Headless/releases/latest), then click **Local** in the status bar and **Run a server on this computer**.
- **On another Windows PC:** run the **Server Setup** from the same release. [Guide](docs/guide/install-windows.md)
- **On Linux or a Raspberry Pi** (64-bit), run this. [Guide](docs/guide/install-linux.md)

  ```bash
  curl -fsSL https://github.com/matty/VRCX-Headless/releases/latest/download/install-server.sh | sudo bash
  ```

### With Docker

Save this as `compose.yaml`:

```yaml
services:
  vrcx:
    image: ghcr.io/matty/vrcx-headless-server:latest
    command: serve
    volumes:
      - ./vrcx-data:/data
    ports:
      - '9000:9000'
    restart: unless-stopped
    stop_grace_period: 30s
```

Create the database, sign in to VRChat and start the server:

```bash
mkdir -p vrcx-data
```

```bash
docker compose run --rm vrcx migrate
```

```bash
docker compose run --rm vrcx login
```

```bash
docker compose up -d
```

Open `http://<server>:9000` and scan the QR code with a 2FA app. To use the desktop app too, install it from the [latest release](https://github.com/matty/VRCX-Headless/releases/latest).

[Getting started](docs/getting-started.md) covers each step, moving an existing database and connecting the desktop app.

> [!IMPORTANT]
> The server speaks plain HTTP by default. Before you reach it from outside your home network, [put HTTPS in front of it](docs/guide/reverse-proxy.md).

## Documentation

| I want to…                     | Read                                                                   |
| ------------------------------ | ---------------------------------------------------------------------- |
| Set it up                      | [Getting started](docs/getting-started.md)                             |
| Change a setting on the server | [Configuration](docs/guide/configuration.md)                           |
| Update, back up or restore     | [Updating](docs/guide/updating.md), [Database](docs/guide/database.md) |
| Fix a problem                  | [Troubleshooting](docs/guide/troubleshooting.md)                       |
| Look up a word                 | [Glossary](docs/glossary.md)                                           |
| Know how it works              | [Architecture](docs/architecture/README.md)                            |

## Building from source

Needs Node 24.15 or newer and pnpm 11.22 or newer.

```bash
git clone --recursive https://github.com/matty/VRCX-Headless.git
cd VRCX-Headless
pnpm run vrcx:apply              # builds vrcx-patched/: upstream VRCX plus the fork's changes
pnpm install --frozen-lockfile
pnpm run prod-web                # the browser client
pnpm run server -- migrate       # creates the database
pnpm run server -- login         # signs in to VRChat
pnpm run server -- serve
```

`--recursive` matters: upstream VRCX is a submodule, which GitHub's ZIP downloads leave out. See [Development](docs/development.md) for the desktop client, dev mode and tests.

## Contributing

Bug reports and small fixes are welcome; open an issue before a large change. Start with [CONTRIBUTING.md](.github/CONTRIBUTING.md).

## License and credits

[MIT](LICENSE). Forked from [WentTheFox/VRCX-Headless](https://github.com/WentTheFox/VRCX-Headless) and built on [VRCX](https://github.com/vrcx-team/VRCX) by the VRCX team, whose [README](https://github.com/vrcx-team/VRCX#readme) and [wiki](https://github.com/vrcx-team/VRCX/wiki) cover the app itself.

VRCX-Headless is not endorsed by VRChat and does not reflect the views or opinions of VRChat or anyone officially involved in producing or managing VRChat properties. VRChat and all associated properties are trademarks or registered trademarks of VRChat Inc. VRChat © VRChat Inc.

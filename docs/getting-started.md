# Getting started

By the end you have a server that records around the clock, and a browser or the desktop app showing it.

You need a 2FA app, such as Bitwarden or Google Authenticator.

## Choose where the server runs

It records only while its machine is on.

| Where                         | How                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **The PC you use VRCX on**    | In the desktop app: **Local** > [Run a server on this computer](guide/desktop-app.md#run-a-server-on-this-computer) |
| **Another Windows PC**        | [Run the Setup](guide/install-windows.md)                                                                           |
| **Linux or a Raspberry Pi**   | [Run one command](guide/install-linux.md)                                                                           |
| **Docker**, a NAS for example | [Follow the steps below](#with-docker)                                                                              |

The first needs nothing else on this page. After the others, go on with [moving your data](#move-your-existing-data).

## With Docker

You need a machine that stays on, with [Docker](https://docs.docker.com/get-started/get-docker/) and Compose. 64-bit Intel, AMD and ARM work.

### 1. Create the server

In a new folder, save this as `compose.yaml`:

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

Keep `restart` and `stop_grace_period`: importing a database relies on the first, and the second gives the server time to write what is queued before it stops.

Create the data folder yourself, so that it belongs to you and not to root, then the database:

```bash
mkdir -p vrcx-data
```

```bash
docker compose run --rm vrcx migrate
```

> [!NOTE]
> Keep `vrcx-data` on a disk of this machine, not on a network share. [Why](guide/database.md#one-server-one-database)

### 2. Sign in to VRChat

**Already use VRCX on a PC?** Skip this step. [Move that database](#move-your-existing-data) after step 4; it brings the VRChat sign-in with it.

Otherwise run this, which asks for your VRChat name, password and 2FA code:

```bash
docker compose run --rm vrcx login
```

Check that it worked:

```bash
docker compose run --rm vrcx whoami
```

### 3. Start it

```bash
docker compose up -d
```

### 4. Set up the sign-in code

1. Open `http://<server>:9000` in a browser.
2. Scan the QR code with your 2FA app, or type the secret in.
3. Enter the 6-digit code the app shows.

Every browser and desktop now signs in with that app's current code. The QR code is shown only once, and there are no recovery codes, so keep the entry safe. [Lost it?](guide/signing-in.md#reset-a-lost-code)

## Move your existing data

Optional. This **replaces** what is on the server with your PC's VRCX database.

1. Install the desktop app (next step) on the PC that has the data. It opens in local mode, with your existing database.
2. Click **Local** in the status bar, then **Move my data to a server**.
3. Enter the server's address and the current code.

The server restarts with your data, and the app reopens connected to it. The database on the PC is not changed. More in [Database](guide/database.md#import-a-desktop-database).

## Connect the desktop app

The desktop app adds what a browser can't do: the game log, the VR overlay, Discord presence and game launch.

1. Install it from the [latest release](https://github.com/matty/VRCX-Headless/releases/latest): the `Setup` file on Windows, the `AppImage` on Linux.
2. Click **Local** in the status bar, then **Use a server that already has my data**.
3. Enter the server's address and the current code.

> [!WARNING]
> Never run upstream VRCX and the server on the same database file. VRCX assumes it is the only one writing to it.

## Next steps

- [HTTPS and reverse proxies](guide/reverse-proxy.md), before you reach it from outside your home
- [Updating](guide/updating.md)
- [Add it to your phone](guide/browser.md#add-it-to-your-home-screen)
- [Configuration](guide/configuration.md)

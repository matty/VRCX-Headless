# Documentation

New here? Start with [Getting started](getting-started.md). An unfamiliar word is probably in the [Glossary](glossary.md).

## Using VRCX-Headless

| Page                                      | What it covers                                                |
| ----------------------------------------- | ------------------------------------------------------------- |
| [Getting started](getting-started.md)     | From nothing to a running server with a browser and a desktop |
| [Features](features.md)                   | Everything the fork adds to VRCX                              |
| [Known limitations](known-limitations.md) | What it does not do, or does differently                      |
| [Glossary](glossary.md)                   | The terms used in the app and in these pages                  |

### Running the server

| Page                                                         | What it covers                                           |
| ------------------------------------------------------------ | -------------------------------------------------------- |
| [Install on Windows](guide/install-windows.md)               | The server's Setup, its commands and files               |
| [Install on Linux or a Raspberry Pi](guide/install-linux.md) | The one-line install, its commands and files             |
| [Configuration](guide/configuration.md)                      | Every environment variable                               |
| [Commands](guide/commands.md)                                | The server's command line                                |
| [Signing in](guide/signing-in.md)                            | The 2FA code, a lost code, single sign-on                |
| [Updating](guide/updating.md)                                | Image tags, updating by hand or from the app, going back |
| [Database](guide/database.md)                                | Moving your data in and out, backups, restoring          |
| [HTTPS and reverse proxies](guide/reverse-proxy.md)          | TLS, proxies and the origin check                        |
| [Security](guide/security.md)                                | What to protect, and what the server protects            |
| [Troubleshooting](guide/troubleshooting.md)                  | Common problems, the logs and the health page            |

### Using the clients

| Page                                  | What it covers                                              |
| ------------------------------------- | ----------------------------------------------------------- |
| [Desktop app](guide/desktop-app.md)   | Local and headless mode, a server on the same PC, updates   |
| [Browser and phone](guide/browser.md) | What works in a browser, adding it to a phone's home screen |

## Working on VRCX-Headless

| Page                                                    | What it covers                                            |
| ------------------------------------------------------- | --------------------------------------------------------- |
| [Development](development.md)                           | Setup, where a change goes, tests and checks              |
| [Building the desktop app](../client-desktop/README.md) | The .NET and Electron build                               |
| [Patches](../patches/README.md)                         | The fork's edits to upstream files                        |
| [Repository layout](repository-layout.md)               | What each folder is for                                   |
| [AGENTS.md](../AGENTS.md)                               | The rules for changing the code, for people and AI agents |
| [Syncing with upstream](upstream-sync.md)               | Moving to a newer VRCX, and the checklist                 |
| [Releases](release.md)                                  | Versions, cutting a release, the container and CI         |
| [Upstream changes](upstream-changes.md)                 | Upstream changes skipped or taken early                   |

### How it works

| Page                                                   | What it covers                                         |
| ------------------------------------------------------ | ------------------------------------------------------ |
| [Overview](architecture/README.md)                     | Who does what, and what is guaranteed. Read this first |
| [Sync channel](architecture/sync-channel.md)           | How clients stay current                               |
| [Commit gate](architecture/commit-gate.md)             | How only the server writes                             |
| [Device channel](architecture/device-channel.md)       | How the game log reaches the server                    |
| [While you were away](architecture/away-summary.md)    | How the server knows what you missed                   |
| [Database worker](architecture/database-worker.md)     | How the server uses SQLite                             |
| [Access control](architecture/access-control.md)       | What a client may ask for                              |
| [Ownership and seams](architecture/seams.md)           | Who owns what, and what replaces each upstream module  |
| [Server runtime](architecture/server-runtime.md)       | How the server runs upstream's code under Node         |
| [Desktop platforms](architecture/desktop-platforms.md) | What the desktop app does on Linux and Windows         |
| [Updates](architecture/updates.md)                     | How the desktop app and the web client update          |
| [Testing](architecture/testing.md)                     | The test harness, scenarios and suites                 |
| [New UI](new-ui.md)                                    | The style guide of the redesign                        |
| [Phone layout](phone-layout.md)                        | How the browser client fits a phone                    |
| [Decision records](decisions/README.md)                | Why it is built this way                               |

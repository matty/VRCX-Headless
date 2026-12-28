# Releases

Versions, cutting a release, the container and CI. AGENTS.md calls this page §10. For installing an update, see [Updating](guide/updating.md).

**In short:** versions are derived from what changed, not chosen. Merge the open `release/next` pull request, and CI tags, builds and publishes everything.

## Cut a release

The Release Plan workflow keeps one draft `release/next` pull request with the next version and its changelog, updated on every push to `main`.

1. **Review it** (`gh pr list --head release/next`). Its body is exactly the GitHub release's.
2. **Mark it ready for review, then merge it.** It is a draft so that nobody is asked to review it before that. `release-publish.yaml` then tags the merge commit and starts `server-docker.yaml` and `desktop-release.yaml`.
3. **Watch the builds:** `gh run list --workflow=server-docker.yaml` and `gh run list --workflow=desktop-release.yaml`.

The repository needs **"Allow GitHub Actions to create and approve pull requests"** (Settings → Actions → General).

### If it goes wrong

- **The tag was not created:** fix forward and tag by hand (below).
- **The tag exists, but the run failed before publishing:** check the run's log, delete the tag (`git tag -d vX.Y.Z && git push origin :refs/tags/vX.Y.Z`), fix and tag again.
- **It was published:** a release can't be changed. Cut a new one.

### Tag by hand

Set `server/VERSION`, then:

```bash
tag="v$(tr -d '.\n' < vrcx/Version).$(tr -d '\n' < server/VERSION)"
git tag -a "$tag" -m "Release $tag"
git push origin "$tag"
```

Without push access from a checkout, run the **Release Tag** workflow on `main` instead: it pushes the tag and starts both builds. Don't do both.

## Versions

**`<vrcx-date-no-dots>.<minor>.<patch>`**: `20260718.1.0` is the first fork release on VRCX 2026.07.18. The date has a fixed width, so it sorts as a number.

| Part      | Rises when                                                                                                                                                     |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Date**  | The pin moves to a new upstream release. The rest restarts at `1.0`                                                                                            |
| **MINOR** | The server has to be redeployed: `server/**`, `src/services/**`, the schema, anything the server runs or serves, and the wire modules                          |
| **PATCH** | Only clients change: the UI, `src-electron/**`, `client-desktop/**`, `Dotnet/**`, client shims. Restarts at the next MINOR                                     |
| Nothing   | Docs, tests, release tooling and the root tooling the image never loads (`scripts/**`, `.githooks/**`, `tsconfig*.json`, `server/vitest*.config.ts`, `*.d.ts`) |

The desktop updater relies on this split ([Updates](architecture/updates.md)).

**The wire modules** are `shared/**`, `client-{web,desktop}/shims/{rpc-client,agent-rpc,database}.ts`, `client-desktop/device/**` and `src-electron/serverConnection.js`. They are client code, but a PATCH would let a client speak a protocol its server does not.

**A MINOR that changes a message on `/api/sync` also raises `PROTOCOL`** in `shared/protocol/version.ts`. How a mismatch is handled is in [Protocol versions](architecture/sync-channel.md#protocol-versions).

### How the next version is worked out

`server/scripts/release-plan.ts` reads the changed files; `server/test/release-plan.test.ts` pins the rules.

- A path it does not know counts as server: an unneeded redeploy is cheap, a client built against an unbumped server is not.
- A patch counts as the upstream paths it touches, and an overlay file as its path in `vrcx-patched/`. A pin move that is not a new release counts as server.
- `overlay/src/localization/fork/en.json` is judged by content: a changed string is a server change only when code the server may load names it (`server/scripts/release-strings.ts`).

The parts are kept in two files:

- **`server/VERSION`**: the fork's `<minor>.<patch>`, written by the planner.
- **`vrcx-patched/Version`**: upstream's date. It is also used for the Electron version and the VRChat user agent, so don't repurpose it.

`buildServerVersion()` (`server/src/globals.ts`) joins them for `info` and the image's `org.opencontainers.image.version` label. Both release workflows fail on a tag that does not match (`.github/actions/release-version`).

### Docker tags

| Tag                   | Moves on                          |
| --------------------- | --------------------------------- |
| `20260718.1.0`        | never                             |
| `20260718.1`          | each PATCH under that MINOR       |
| `20260718`            | each release on that VRCX version |
| `latest`              | each release                      |
| `main`, `sha-<short>` | each push to `main`               |

A PATCH republishes the image unchanged apart from its web bundle. Nobody needs to redeploy for it.

## The container

`server/Dockerfile` (build context: the **repo root**, with `vrcx-patched/` prepared by `pnpm run vrcx:apply`) is published by `.github/workflows/server-docker.yaml` to `ghcr.io/<owner>/vrcx-headless-server` for `linux/amd64` and `linux/arm64`. User docs: [Getting started](getting-started.md).

- The image installs `server/package.json`, not `vrcx-patched/package.json` (upstream keeps everything in `devDependencies`). Its layout (`/app/{node_modules,vrcx-patched/src,server}`) mirrors a checkout so `vrcx-patched/src/**`'s bare imports resolve the same way. Versions are therefore stated twice; `server/scripts/check-deps.ts` checks them in CI.
- Every dependency is pure JS (`node:sqlite` is built in), so Alpine/musl is safe and the QEMU arm64 build is cheap.
- A discarded stage runs `pnpm run build-web` for `build/html-web`, pinned to `--platform=$BUILDPLATFORM` so it builds once, not per arch.
- `docker-entrypoint.sh` starts the server, or with `VRCX_SELF_UPDATE=1` the process that updates it ([Access control](architecture/access-control.md#the-self-updating-container)). The Dockerfile's `archive` stage is the image's `/app` without build tools, native files and links: `.github/actions/server-archive` packs it as `VRCX-Headless-Server_<version>.tar.gz` and starts it (`server/scripts/smoke-server-archive.ts`), on every image build and for the release. A dependency with a native file fails that stage.
- CI smoke-tests the native-arch image (`migrate --create`, `--help`, a real `serve` answering `GET /` and `/api/*`) before publishing.

## Changelog

`CHANGELOG.md` is fork-only, newest first, one section per release split into "Requires a server redeploy" and "Client-only changes". Entries are merged PRs found through the GitHub API (no commit conventions needed); a direct push falls back to its subject and hash. `desktop-release.yaml` uses the section as the release body, falling back to `git log` for tags cut outside the release PR. Upstream changes live in `UPSTREAM_CHANGELOG.md` instead (AGENTS.md §6.2).

## Desktop release artifacts

`desktop-release.yaml` runs on the same tag:

- Windows and Linux, x64 + arm64 (4 legs): `VRCX-Headless_<version>_<arch>.AppImage` and `VRCX_Headless_<version>_Setup_<arch> (win-<arch>).exe`.
- `build-web` packs `VRCX-Headless-Web_<version>.tar.gz` for the server's web-bundle updater.
- `build-server` runs `server-installers.yaml`, which packs `VRCX-Headless-Server_<version>.tar.gz` for servers that update themselves (a release without it is announced to them without the button), builds the two `VRCX-Headless-Server-Setup_<version>_<arch>.exe` and adds `install-server.sh`. It then installs, updates and removes the server on Windows and Ubuntu, x64 and arm64: silently, by clicking through the Setup or answering the script, and with the desktop app's own code, which moves a database to it and connects (`packaging/server/verify-app.mts`). A failure stops the release. It also runs on PRs that change an installer.
- **Server file names must not end like the desktop app's** (`win-<arch>.exe`, `<arch>.AppImage`): installed apps update from the first asset that does. A test checks it.
- `publish-release` attaches all of them and **publishes immediately**. Releases are immutable once published, so every asset must be attached here (and adding `--draft` back is the way to get a manual check before publishing). A `release: published` event from `GITHUB_TOKEN` triggers no other workflow; a future release-triggered workflow would need a PAT or `workflow_run`.
- Windows arm64 builds on a native `windows-11-arm` runner, because `node-api-dotnet`'s prebuilt binary must match the target arch and pnpm only picks it right on a matching host.
- **.NET:** one project, `vrcx-patched/Dotnet/VRCX-Electron.csproj`; a patch adds `win-arm64` to `<RuntimeIdentifiers>`. Each leg passes `-r <rid>`, output in `vrcx-patched/build/Electron/<rid>/`. `<DefineConstants>LINUX</DefineConstants>` means "Electron build" and must stay set for every RID (AGENTS.md §1).
- **No macOS build.** Its runner never dispatched reliably, and electron-builder refuses self-signed macOS identities (a paid Apple Developer ID would be needed). `Dotnet/AppApi/Electron/**` also has no macOS branches.
- **No AUR package**, permanently removed.

**Windows signing (one-time setup):** `scripts/generate-self-signed-certs.sh` makes `codesign-windows.pfx` (self-signed, empty passphrase). Base64 it into the `WIN_CSC_LINK` secret; leave `WIN_CSC_KEY_PASSWORD` unset. It reduces SmartScreen friction but doesn't remove the warning. The `.pfx` holds a private key: `.gitignore` blocks it; keep it off less trusted machines.

## CI: retries and caches

- Every workflow prepares `vrcx-patched/` through `.github/actions/prepare-vrcx` (the pinned commit only, then `vrcx:apply`), usually inside `.github/actions/install-deps`: `pnpm install --frozen-lockfile` with 3 attempts, after restoring caches of Electron (`~/.cache/electron`) and electron-builder's tools (`~/.cache/electron-builder`), which otherwise come from GitHub releases on every run and have failed with transient 504s. The pnpm store is cached by `setup-node`. NuGet is deliberately not cached: a cold restore (~7 s) is as fast as restoring the cache, and the caches took ~4.7 GiB of the 10 GB budget.
- Keys: `electron-<os>-<arch>-<cache-name>-<hash of pnpm-lock.yaml>`, `cache-name` being the matrix leg id (the two Linux legs share OS and arch but download different binaries). A changed lockfile falls back by prefix.
- **Timeouts**: jobs have `timeout-minutes` at ~4x the slowest successful run (desktop legs 15 Linux / 25 win-x64 / 40 win-arm64, publish 10, server tests 10, image build 30), and the .NET restore/build steps 10 minutes. If a leg legitimately slows, raise its matrix `timeout` rather than removing it.
- A tag run can restore only the caches saved on the default branch, so the desktop builds of a release usually start cold.

## Dependency updates

- **GitHub Actions and the .NET test packages**: Dependabot (`.github/dependabot.yml`) opens one grouped pull request for each, for versions at least 14 days old. `NLog` and `Newtonsoft.Json` are excluded: they follow upstream's.
- **npm**: no update bot. `pnpm-lock.yaml` also covers `vrcx-patched/`, which is generated and git-ignored; a bot's checkout lacks it, so the lockfile it writes loses the client's dependencies. Most versions are upstream's and arrive with a sync. For a security fix, use Dependabot alerts or `pnpm audit`, then raise the version by hand: an entry in `overrides` in `pnpm-workspace.yaml` for a transitive dependency, and `pnpm install` in a prepared checkout. Keep Dependabot security updates off in the repository settings: their npm pull requests have the same lockfile problem.
- **Container base image**: `node:24-alpine` is a moving tag, so there is nothing to update between Node majors.

## Releasing from another repository

A fork of this repository can publish its own releases with the same workflows:

- **Updates:** the release workflows run `scripts/set-update-repo.mts`, so a build updates from the repository that published it. The source keeps naming `WentTheFox/VRCX-Headless`.
- **Version:** the planner continues from the newest fork tag, or from the newest `CHANGELOG.md` section when that is newer, because releases merged from here arrive without their tags. Two repositories can still give the same version to different builds.
- **Settings:** enable the Release Plan, Release Publish, Release Tag, Server Container and Desktop Client Release workflows, and the pull-request setting above. The release PR's checks wait only for workflows that are enabled.

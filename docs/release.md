## 10. Releases and the container

> Container, versioning, cutting a release, desktop artifacts and CI caching.

### The container

`server/Dockerfile` (build context: the **repo root**, with `vrcx-patched/` prepared by `pnpm run vrcx:apply`) is published by `.github/workflows/server-docker.yaml` to `ghcr.io/<owner>/vrcx-headless-server` for `linux/amd64` and `linux/arm64`. User docs: `server/README.md`.

- The image installs `server/package.json`, not `vrcx-patched/package.json` (upstream keeps everything in `devDependencies`). Its layout (`/app/{node_modules,vrcx-patched/src,server}`) mirrors a checkout so `vrcx-patched/src/**`'s bare imports resolve the same way. Versions are therefore stated twice; `server/scripts/check-deps.ts` checks them in CI.
- Every dependency is pure JS (`node:sqlite` is built in), so Alpine/musl is safe and the QEMU arm64 build is cheap.
- A discarded stage runs `pnpm run build-web` for `build/html-web`, pinned to `--platform=$BUILDPLATFORM` so it builds once, not per arch.
- `docker-entrypoint.sh` starts the server, or with `VRCX_SELF_UPDATE=1` the process that updates it ([`architecture/access-control.md`](architecture/access-control.md#the-self-updating-container)). The Dockerfile's `archive` stage is the image's `/app` without build tools, native files and links: `.github/actions/server-archive` packs it as `VRCX-Headless-Server_<version>.tar.gz` and starts it (`server/scripts/smoke-server-archive.ts`), on every image build and for the release. A dependency with a native file fails that stage.
- CI smoke-tests the native-arch image (`migrate --create`, `--help`, a real `serve` answering `GET /` and `/api/*`) before publishing.

### Server/Docker versioning

**`<vrcx-date-no-dots>.<minor>.<patch>`**, real semver with the VRCX base as the major: `20260718.1.0` is the first fork release on VRCX 2026.07.18. The fixed-width date sorts as an integer.

- **MINOR**: anything that needs the server redeployed (`server/**`, the shared `src/services/**` data layer, schema changes, anything the server executes or serves), and the wire modules: `shared/**`, the client RPC codec and database shims (`client-{web,desktop}/shims/{rpc-client,agent-rpc,database}.ts`), `client-desktop/device/**` and `src-electron/serverConnection.js`. They are client code, but a PATCH would let a client speak a protocol its server does not.
- **PATCH**: client code outside the wire modules (UI, the New UI included, `src-electron/**`, `client-desktop/**`, `Dotnet/**`, client shims). Resets on the next MINOR. The desktop updater relies on this split (§9).

A MINOR that changes a message on `/api/sync` also raises `PROTOCOL` in `shared/protocol/version.ts`. The server closes a client of another protocol with code 4002, whose reason says which side is newer and gives the server's version, and the client stops reconnecting and says so. A desktop also compares its own MAJOR.MINOR with the server's (`GET /api/update-info`) before it opens the socket or sends an RPC: an app newer than its server sends nothing ([`architecture/sync-channel.md`](architecture/sync-channel.md)).

Both release workflows fail on a tag that is not `v` plus the version in the files (`.github/actions/release-version`).

The bump is **derived from the changed files** by `server/scripts/release-plan.ts`, in the Release Plan workflow. Unrecognised paths count as server, since an unneeded redeploy is cheap and a client-only build against unbumped server code is not. A new upstream date in `vrcx-patched/Version` (a `vrcx:bump` to a new release) restarts at `<new-date>.1.0`. A patch counts as the upstream paths it touches, an overlay file as its path in `vrcx-patched/`, and any other pin move as a server change. The fork's English strings (`overlay/src/localization/fork/en.json`) are the one file judged by its content: the server reads it too, so a changed string is a server change only when code the server may load names it (`server/scripts/release-strings.ts`). Docs, tests and release tooling produce no release, nor does the fork's root tooling the image never loads (`scripts/**`, `.githooks/**`, `tsconfig*.json`, `server/vitest*.config.ts`, `*.d.ts`).

Sources:

- **`server/VERSION`**: the fork's `<minor>.<patch>`, written by the planner. `readForkVersion()`/`readForkMinorVersion()` in `server/src/globals.ts`.
- **`vrcx-patched/Version`** (upstream's file at the pin): upstream's date, also used for the Electron version stamp and the VRChat user agent (`readVersion()`; don't repurpose it).

`buildServerVersion()` joins them. It is printed by `pnpm run server -- info` and baked into the image's `org.opencontainers.image.version` label (`server-docker.yaml` computes it the same way).

Docker tags:

- `20260718.1.0`: immutable pin, on its tag push.
- `20260718.1`: latest PATCH under that MINOR, on matching tag pushes.
- `20260718`: latest build on that VRCX base, on matching tag pushes.
- `latest`: on any tag push.
- `main`, `sha-<short>`: dev builds, on every push to `main`.

A PATCH release still gets a tag and runs both release workflows (the image is republished unchanged apart from its web bundle), but nobody needs to redeploy: desktop clients self-update and the running server installs the release's web bundle (§9).

### Releasing from another repository

A fork of this repository can publish its own releases with the same workflows:

- **Updates:** the release workflows run `scripts/set-update-repo.mts`, so a build updates from the repository that published it. The source keeps naming `WentTheFox/VRCX-Headless`.
- **Version:** the planner continues from the newest fork tag, or from the newest `CHANGELOG.md` section when that is newer, because releases merged from here arrive without their tags. Two repositories can still give the same version to different builds.
- **Settings:** enable the Release Plan, Release Publish, Release Tag, Server Container and Desktop Client Release workflows, and the pull-request setting below. The release PR's checks wait only for workflows that are enabled.

### Cutting a release

The Release Plan workflow (`.github/workflows/release-plan.yaml`) keeps one open `release/next` PR with the next version and its changelog, updated on every push to `main`. It needs the repository setting **"Allow GitHub Actions to create and approve pull requests"** (Settings → Actions → General).

1. **Review the release PR** (`gh pr list --head release/next`). Its body is exactly the GitHub release body. The rules and client-only allowlist are in `server/scripts/release-plan.ts`, pinned by `server/test/release-plan.test.ts`.
2. **Mark it ready for review, then merge it.** It is opened as a draft so the code-owner review request (and its notifications) waits until then. `.github/workflows/release-publish.yaml` tags the merge commit and dispatches `server-docker.yaml` and `desktop-release.yaml` (a `GITHUB_TOKEN` tag push starts no workflows by itself).
3. Watch: `gh run list --workflow=server-docker.yaml`, `gh run list --workflow=desktop-release.yaml`.
4. If the tag was never created, fix forward: set `server/VERSION` and tag by hand (step 5). If the tag exists but the run failed before publishing, delete it (`git tag -d vX.Y.Z && git push origin :refs/tags/vX.Y.Z`), fix and re-tag; check the run log first. Once published, the release is immutable: cut a new one.
5. **Hand-cut tags:** set `server/VERSION`, then
   ```bash
   tag="v$(tr -d '.\n' < vrcx/Version).$(tr -d '\n' < server/VERSION)"
   git tag -a "$tag" -m "Release $tag"
   git push origin "$tag"
   ```
   Without push access from a checkout, run the **Release Tag** workflow (`.github/workflows/release-tag.yaml`) on `main` instead: it computes and pushes the tag and dispatches both release workflows. Don't do both.

### Changelog

`CHANGELOG.md` is fork-only, newest first, one section per release split into "Requires a server redeploy" and "Client-only changes". Entries are merged PRs found through the GitHub API (no commit conventions needed); a direct push falls back to its subject and hash. `desktop-release.yaml` uses the section as the release body, falling back to `git log` for tags cut outside the release PR. Upstream changes live in `UPSTREAM_CHANGELOG.md` instead (§6.2).

### Desktop release artifacts

`desktop-release.yaml` runs on the same tag:

- Windows and Linux, x64 + arm64 (4 legs): `VRCX-Headless_<version>_<arch>.AppImage` and `VRCX_Headless_<version>_Setup_<arch> (win-<arch>).exe`.
- `build-web` packs `VRCX-Headless-Web_<version>.tar.gz` for the server's web-bundle updater.
- `build-server` packs `VRCX-Headless-Server_<version>.tar.gz` for containers that update themselves. A release without it is announced to them without the button.
- `publish-release` attaches all of them and **publishes immediately**. Releases are immutable once published, so every asset must be attached here (and adding `--draft` back is the way to get a manual check before publishing). A `release: published` event from `GITHUB_TOKEN` triggers no other workflow; a future release-triggered workflow would need a PAT or `workflow_run`.
- Windows arm64 builds on a native `windows-11-arm` runner, because `node-api-dotnet`'s prebuilt binary must match the target arch and pnpm only picks it right on a matching host.
- **.NET:** one project, `vrcx-patched/Dotnet/VRCX-Electron.csproj`; a patch adds `win-arm64` to `<RuntimeIdentifiers>`. Each leg passes `-r <rid>`, output in `vrcx-patched/build/Electron/<rid>/`. `<DefineConstants>LINUX</DefineConstants>` means "Electron build" and must stay set for every RID (§1).
- **No macOS build.** Its runner never dispatched reliably, and electron-builder refuses self-signed macOS identities (a paid Apple Developer ID would be needed). `Dotnet/AppApi/Electron/**` also has no macOS branches.
- **No AUR package**, permanently removed.

**Windows signing (one-time setup):** `scripts/generate-self-signed-certs.sh` makes `codesign-windows.pfx` (self-signed, empty passphrase). Base64 it into the `WIN_CSC_LINK` secret; leave `WIN_CSC_KEY_PASSWORD` unset. It reduces SmartScreen friction but doesn't remove the warning. The `.pfx` holds a private key: `.gitignore` blocks it; keep it off less trusted machines.

### CI install retries and caches

- Every workflow prepares `vrcx-patched/` through `.github/actions/prepare-vrcx` (the pinned commit only, then `vrcx:apply`), usually inside `.github/actions/install-deps`: `pnpm install --frozen-lockfile` with 3 attempts, after restoring caches of Electron (`~/.cache/electron`) and electron-builder's tools (`~/.cache/electron-builder`), which otherwise come from GitHub releases on every run and have failed with transient 504s. The pnpm store is cached by `setup-node`. NuGet is deliberately not cached: a cold restore (~7 s) is as fast as restoring the cache, and the caches took ~4.7 GiB of the 10 GB budget.
- Keys: `electron-<os>-<arch>-<cache-name>-<hash of pnpm-lock.yaml>`, `cache-name` being the matrix leg id (the two Linux legs share OS and arch but download different binaries). A changed lockfile falls back by prefix.
- **Timeouts**: jobs have `timeout-minutes` at ~4x the slowest successful run (desktop legs 15 Linux / 25 win-x64 / 40 win-arm64, publish 10, server tests 10, image build 30), and the .NET restore/build steps 10 minutes. If a leg legitimately slows, raise its matrix `timeout` rather than removing it.
- A tag run can restore only the caches saved on the default branch, so the desktop builds of a release usually start cold.

### Dependency updates

- **GitHub Actions and the .NET test packages**: Dependabot (`.github/dependabot.yml`) opens one grouped pull request for each, for versions at least 14 days old. `NLog` and `Newtonsoft.Json` are excluded: they follow upstream's.
- **npm**: no update bot. `pnpm-lock.yaml` also covers `vrcx-patched/`, which is generated and git-ignored; a bot's checkout lacks it, so the lockfile it writes loses the client's dependencies. Most versions are upstream's and arrive with a sync. For a security fix, use Dependabot alerts or `pnpm audit`, then raise the version by hand: an entry in `overrides` in `pnpm-workspace.yaml` for a transitive dependency, and `pnpm install` in a prepared checkout. Keep Dependabot security updates off in the repository settings: their npm pull requests have the same lockfile problem.
- **Container base image**: `node:24-alpine` is a moving tag, so there is nothing to update between Node majors.

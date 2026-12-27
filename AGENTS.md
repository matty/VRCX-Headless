# VRCX-Headless: rules for changing this repository

This fork splits [VRCX](https://github.com/vrcx-team/VRCX) into a **headless server**, which owns the VRChat connection and is the *sole writer* of `VRCX.sqlite3`, and a **client**, upstream's Vue app, in a browser or the Electron desktop shell, kept in sync by a server event stream.

Upstream declines UI PRs, so **everything we diverge on is ours to maintain permanently**. Upstream is pinned unmodified as the `vrcx/` submodule, and every fork edit to it is a labelled patch replayed on top. These rules keep each upstream sync mechanical.

**About to change something? Read §2 "Invariants", then the page for that part.** Code comments cite the section numbers (some as `CLAUDE.md §n`), so keep them; §8 is gone.

| Working on | Read |
|---|---|
| Setup, where a change goes, writing a patch, tests | [`docs/development.md`](docs/development.md) |
| What a folder is for | [`docs/repository-layout.md`](docs/repository-layout.md) |
| How the server and clients work together | [`docs/architecture/`](docs/architecture/README.md), then the part's own page |
| Replacing an upstream module; who owns a piece of data | [`docs/architecture/seams.md`](docs/architecture/seams.md) |
| Server shims, globals, aliases, import errors under Node | [`docs/architecture/server-runtime.md`](docs/architecture/server-runtime.md) |
| Native or OS-specific desktop code | [`docs/architecture/desktop-platforms.md`](docs/architecture/desktop-platforms.md) |
| Any page's look | [`docs/new-ui.md`](docs/new-ui.md), [`docs/phone-layout.md`](docs/phone-layout.md) |
| An upstream sync | [`docs/upstream-sync.md`](docs/upstream-sync.md) |

**Keep the docs current**, in the same change as the code: the `docs/guide/` page a changed variable, command or option is on, one short user-facing line in [`docs/features.md`](docs/features.md) for a new or changed feature (no bug fixes), new terms in [`docs/glossary.md`](docs/glossary.md), new pages in [`docs/README.md`](docs/README.md). `README.md` is only the front page. Write short and plain, for someone who does not know the code.

---

## 1. Architecture

In headless mode:

- **Any process may compute; only the server commits.** Database rows caused by VRChat's events, and requests to VRChat that nobody clicked for, happen on the server only.
- **VRChat credentials, the cookie jar and saved passwords never reach a client.**
- **The desktop owns its machine:** the game log, VR overlay, Discord, registry, screenshots, game launch and `VRCXStorage`. Game-log lines and game state go to the server over the device channel.
- **Settings are shared across devices** and owned by the server.
- In **local mode**, the default for a new desktop install, the app is upstream's own, with its own database and session, and none of this applies. A change to a client shim must leave local mode alone.

The full table is in [`docs/architecture/seams.md`](docs/architecture/seams.md).

### Build flags are not OS flags

`LINUX === true` means "the Electron client", on Windows too; `WINDOWS === true` means upstream's CefSharp client, which the fork never builds. For the real system use `src/shared/utils/hostOs.js` (`isHostWindows()`, `isHostLinux()`, `isHostMacOS()`); a Windows-only feature is `!LINUX || isHostWindows()`. Don't rename upstream's `LINUX` checks. What works on each system: [`docs/architecture/desktop-platforms.md`](docs/architecture/desktop-platforms.md).

### Language

The fork's own code in `server/`, `shared/`, `client-web/`, `client-desktop/` and `scripts/` is TypeScript that Node runs by type stripping:

- Erasable syntax only: no `enum`, `namespace` or parameter properties. Use `import type` for types.
- Relative imports of fork files end in `.ts`; imports of upstream's `.js` keep `.js`.
- `shared/protocol` is checked with every strict flag on; the rest is loose on purpose.
- `overlay/` stays JavaScript, because its files are copied into upstream's tree.

### Repository layout

| Path | Rule |
|---|---|
| `vrcx/` | Upstream at the pinned commit. **Never edited or committed to.** |
| `vrcx-patched/` | Generated and git-ignored: the pin + `patches/` + `overlay/`. Upstream paths in the docs (`src/**`, `src-electron/**`, `Dotnet/**`) are inside it. Rebuild with `pnpm run vrcx:apply` |
| `patches/` | Our edits to upstream files, the last resort (§5) |
| `overlay/` | Our own files that must sit inside upstream's tree, at the same path |
| `server/`, `client-web/`, `client-desktop/` | The server and the two clients' shims |
| `shared/` | Code the server and both clients load. Imports nothing from `vrcx-patched/` or `server/` |
| `tests/fixtures/` | Synthetic or anonymised recordings. Never real ids or names |

Only `server/src/db/` opens a SQLite connection; other server code uses `handle.sql` or upstream's `sqliteService`. The rest, folder by folder: [`docs/repository-layout.md`](docs/repository-layout.md).

---

## 2. Invariants

These keep upstream syncs cheap. Breaking one does not fail a test; it fails the *next* sync.

1. **Never edit a call site to accomplish the split.** Don't touch the `database.*`, `configRepository.*` or `AppApi.*` call sites. Replace what sits *behind* them.
2. **Prefer aliasing over editing.** Server substitutions go in `server/aliases.ts`, client ones in the client alias maps. New files go in `overlay/` or a fork directory, never in a patch.
3. **Alias the smallest module that pulls in the unwanted dependency.** A stub that grows features is a fork in disguise.
4. **Keep public signatures byte-identical**: `configRepository.getString(key, default)`, the `database` method names, the `window.SQLite` contract.
5. **Additive, not subtractive.** Add a `PLATFORM=web` branch beside the `WINDOWS`/`LINUX` ones; don't restructure them.
6. **Every unavoidable upstream edit is a patch (§5) whose commit message records *intent***: what changes for the user or the split, the problem and its symptom, and why it can't be an alias or overlay file. One patch per meaningful change; when its purpose changes, rewrite its message rather than adding a second patch.
7. **Keep the conflict surface with upstream as small as possible.** Never convert, reformat, rename, move or restructure an upstream file, even with identical behaviour.
   - **Formatters never touch upstream code.** For C# use `node scripts/dotnet-format.mts`, never a bare `dotnet format`.
   - Fork tests for an upstream module go in `overlay/<dir>/<name>.fork.test.js`. Patch upstream's test only where a fork edit breaks it.
   - Put fork logic in an overlay module behind a one-line hook (`patches/fork-hooks/`). If you must wrap upstream code, keep its lines where they are (an early return) rather than re-indenting them.

---

## 3. How the server runs upstream code unmodified

The server imports VRCX's real data layer and stores under Node, not copies of them. A resolve hook (`server/hooks.mts`) stands in for Vite, `server/aliases.ts` replaces what needs a browser, `server/src/globals.ts` supplies missing globals, and shims stand in for the native objects. §3.1–§3.8 are in [`docs/architecture/server-runtime.md`](docs/architecture/server-runtime.md).

- `fetch failed (ETIMEDOUT …)` on a healthy network usually means synchronous work held the event loop for too long (§3.7). Long main-thread jobs must yield.
- A shim missing a new upstream export kills the server at import while every unit test passes. `pnpm run test:integration test/boot.integration` catches it.

---

## 4. Seam table

What stands in for each upstream module on the server, the web client and the desktop client: [`docs/architecture/seams.md`](docs/architecture/seams.md). The alias map and the store graph: the end of [`docs/architecture/server-runtime.md`](docs/architecture/server-runtime.md).

---

## 5. Patches

**[`patches/README.md`](patches/README.md)**: one labelled `git format-patch` file per change, in a topic folder, applied in `patches/series` order. Before editing an upstream file, run `pnpm run vrcx:which <path>` and read the messages of the patches it names. Edit patches as commits in `vrcx-patched/` and write them back with `pnpm run vrcx:export`; CI's `vrcx:check` fails if `patches/` is not what `export` writes.

---

## 6. Upstream sync procedure

**[`docs/upstream-sync.md`](docs/upstream-sync.md)**: the steps, where conflicts land (§6.1), the checklist of what breaks without a conflict (§6.2) and what to run before pushing (§6.3). "Upstream" always means `vrcx-team/VRCX`, whose default branch is `master`; ours is `main`. Changes skipped or taken early are in [`docs/upstream-changes.md`](docs/upstream-changes.md).

---

## 7. Checks and running the server

```bash
pnpm run typecheck && pnpm run lint && pnpm run format:check
pnpm run test:server             # the server, shared/ and the client shims
pnpm test                        # upstream's suite plus overlay/**/*.fork.test.js
pnpm run test:integration        # the real server against a fake VRChat
pnpm run vrcx:check              # every patch applies and is canonical
pnpm run server -- info          # any server command
```

The rest are in [`docs/development.md`](docs/development.md#test-and-check), the server's commands and variables in [`docs/guide/`](docs/README.md#running-the-server).

- `login`, `whoami` and `serve` can only be verified against a real account outside CI: `api.vrchat.cloud` is unreachable from CI.
- `serve` holds the database's write lock; `login` does not. Every command but `check-update` refuses a Node whose SQLite is older than 3.51.3.
- Treat `VRCX.sqlite3` as a secret: it holds the VRChat session, and `savedCredentials` keeps the password in plaintext as upstream does. Don't "fix" that here.

---

## 9. Known limitations

**[`docs/known-limitations.md`](docs/known-limitations.md)**: deliberate scope cuts. **[`docs/architecture/updates.md`](docs/architecture/updates.md)**: the design of the updaters. Read it before touching `src-electron/forkUpdater.js`, `src/stores/vrcxUpdaterFork.js` or `server/src/update-release.ts`.

---

## 10. Releases and the container

**[`docs/release.md`](docs/release.md)**: read it before touching `server/VERSION`, `server-docker.yaml` or `desktop-release.yaml`. Versions (`<vrcx-date>.<minor>.<patch>`: MINOR needs a server redeploy, PATCH is client-only) are derived, not chosen: merge the open `release/next` PR and `release-publish.yaml` tags it and starts both release builds.

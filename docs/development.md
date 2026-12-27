# Development

**In short:** upstream VRCX is the `vrcx/` submodule and is never edited. `pnpm run vrcx:apply` builds the fork's copy in `vrcx-patched/`. Edits to upstream's files are patches in `patches/`; the fork's own files go in `overlay/` or the repository's folders. The reasons are in [AGENTS.md](../AGENTS.md) §2.

## Set up

You need Node 24.15 or newer and pnpm 11.22 or newer, plus the .NET 10 SDK for the C# side.

```bash
git clone --recursive https://github.com/matty/VRCX-Headless.git
cd VRCX-Headless
pnpm run vrcx:apply              # builds vrcx-patched/: the pin + patches/ + overlay/
pnpm install --frozen-lockfile
```

Cloned without `--recursive`? Run `git submodule update --init` before `vrcx:apply`.

`vrcx-patched/` is generated, so don't commit in it expecting the repository to change. Git hooks rebuild it after a pull, merge, rebase or branch switch, unless it holds work you haven't exported. The dev, build and test scripts refuse to run when it is out of date; `pnpm run vrcx:status` shows its state. After a branch changes dependencies, run `pnpm install` yourself.

## Run it

```bash
pnpm run server -- serve            # the server
pnpm run dev-web                    # the web client, with hot reload
pnpm run dev-linux                  # the desktop app in dev mode, on any system
```

To build the desktop app, see [client-desktop](../client-desktop/README.md).

## Where does my change go?

Stop at the first that fits.

| The change is…                                                                       | Put it in                                                                               | Why                                                                    |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| The server, the client shims, shared code, scripts, docs, CI                         | `server/`, `client-web/`, `client-desktop/`, `shared/`, `scripts/`, `docs/`, `.github/` | The fork's own folders. Edit and commit normally                       |
| Replacing a module the server or a client imports                                    | an alias in `server/aliases.ts` or the client alias maps                                | An alias survives upstream refactors; a patch does not                 |
| A new file inside upstream's tree: a component, store, `*.fork.test.js`, `.cs`, icon | `overlay/<same path as in vrcx-patched/>`                                               | No patch needed                                                        |
| A new text in the app                                                                | `overlay/src/localization/fork/en.json`                                                 | Never upstream's `en.json`                                             |
| An edit to a file upstream ships                                                     | a patch                                                                                 | The last resort. Prefer a one-line hook that imports an overlay module |

Before editing an upstream file, see what already touches it, and read those patches' messages:

```bash
pnpm run vrcx:which src-electron/main.js
```

## Edit an overlay file

Edit it in `overlay/`, or edit the copy in `vrcx-patched/` and run `pnpm run vrcx:export`, which copies it back. Commit the `overlay/` change.

## Edit upstream code

Work inside `vrcx-patched/` with ordinary git, then export.

**A new patch:** edit the files there, then

```bash
git -C vrcx-patched add -A && git -C vrcx-patched commit
pnpm run vrcx:export
```

**An existing patch:**

```bash
git -C vrcx-patched log --grep "Patch-Name: <name>"        # find its commit
git -C vrcx-patched commit --fixup=<commit>
GIT_SEQUENCE_EDITOR=: git -C vrcx-patched rebase -i --autosquash $(git rev-parse HEAD:vrcx)
pnpm run vrcx:export
```

The commit message says what changes for the user and why it has to be a patch, and ends with `Patch-Topic:` and `Patch-Name:`. Its shape, the topics and conflicts are in [Patches](../patches/README.md). Commit the changed `patches/` with your change.

## Test and check

The usual ones:

```bash
pnpm test                           # upstream's suite plus the fork's tests, in vrcx-patched/
pnpm run test:server                # the server suite
pnpm run test:integration           # the real server against a fake VRChat
pnpm run typecheck
pnpm run lint && pnpm run format:check
pnpm run vrcx:check                 # every patch applies, and patches/ is what export writes
```

For some changes:

```bash
pnpm run typecheck:upstream              # server/src/upstream/ against upstream's types
node scripts/check-upstream-format.mts   # the fork's lines inside upstream files
node scripts/dotnet-format.mts --check   # the fork's C# (never a bare `dotnet format`)
dotnet test tests/dotnet/VRCX.Tests
node scripts/check-fixtures.mts          # no real user ids or names in tests/fixtures/
node scripts/check-web-app-api.mts build/html-web   # after build-web: every AppApi call is answered or refused on purpose
node scripts/coverage.mts --base=main    # coverage floors, and 70% of the fork lines you add
pnpm run test:browser                    # needs: pnpm exec playwright install chromium firefox
```

- Formatters never touch upstream's code. Lines you add to an upstream file follow upstream's style.
- `check-upstream-format.mts` checks only the fork's lines: what the patches add, and the overlay copies. `dotnet-format.mts --touched` also checks the upstream C# files a patch touches; a patch that leaves upstream's lines unindented inside a new block goes in that script's `UNFORMATTED_BY_DESIGN`.
- Typing is deliberately loose (`strict` off), except in `shared/protocol`, which `tsconfig.protocol.json` checks with every strict flag on.
- `checks.yaml` runs these on every pull request, except the browser, .NET and coverage commands. Start it by hand for the browser and .NET tests. `server-docker.yaml` runs the server suite.
- `VRCX_SCENARIO_RUN=all` makes `test:integration` run every scenario.
- What each suite covers is in [Testing](architecture/testing.md).

### Git hooks

`pnpm install` switches them on (`.githooks/`, `scripts/git-hooks.mts`); `pnpm run hooks:install` does it by hand.

- **`pre-commit`** runs the quick checks your staged files call for.
- **`pre-push`** repeats them. With `VRCX_PUSH_TESTS=1 git push` it also runs the test suites the pushed files can affect, which takes several minutes.
- `--no-verify` skips them once. CI still runs everything.

When CI gains a check, add it to the `CHECKS` list in `scripts/git-hooks.mts`.

### The soak

Run this by hand after changing the sync channel, the request record or shutdown. It runs the real server for three minutes, restarting it every minute, while a browser and a desktop client follow it.

```bash
pnpm run soak
```

```bash
pnpm run soak -- --minutes=30 --restart-every=5 --out=soak-report.json
```

It exits non-zero on a failure and writes a JSON report with these checks:

- **No duplicate row** in the feeds, friend log, notifications or game log. An empty friend log fails too: it means the wrong tables were read.
- **No client stuck**: each one reaches the server's last message within 30 s of the last restart.
- **Server memory** grows by less than 20 MB, measured just before each restart. It needs at least two restarts.
- **Writes reach the server**: at least one of the browser's did.

`restarts` and `writes` in the report say what the run did; `error` is a failure of the run itself.

## Open a pull request

1. Branch from `main` and target `main`. Once per clone, run `gh repo set-default matty/VRCX-Headless`, or `gh pr create` targets the repository this one was forked from.
2. For a new user-visible feature, add one short line to [Features](features.md). No bug fixes.
3. Update the page in `docs/` that covers what you changed. New terms go in the [Glossary](glossary.md).
4. Don't change versions: they are [derived](release.md#versions).

## Sync with upstream

A maintainer's task: `pnpm run vrcx:bump <tag or origin/master>`, fix the patches that no longer apply, `vrcx:export`, then the checklist in [Syncing with upstream](upstream-sync.md).

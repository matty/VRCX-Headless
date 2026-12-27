# Syncing with upstream

**In short:** `pnpm run vrcx:bump <ref>` moves the pin, you fix the patches that no longer apply, `vrcx:export` writes them back, then you go through the checklist. The section numbers are those code comments cite as AGENTS.md §6.x.

Upstream's default branch is **`master`**; ours is **`main`**. Once per clone, run `gh repo set-default matty/VRCX-Headless`, or `gh pr create` targets the repository this one was forked from. "Upstream" always means `vrcx-team/VRCX`, never that repository.

Upstream changes we looked at and did not take, with the reason, and those taken before upstream merged them are in [`docs/upstream-changes.md`](upstream-changes.md). Read it before reviewing upstream, and add a row for whatever you leave out.

A sync moves the pin and replays the patches onto the new upstream, on a branch, to a tagged release (a discrete, reviewable step) or to `master` HEAD:

```bash
git checkout -b sync/<tag> main            # or sync/master-<date>
git -C vrcx fetch --tags origin master && git -C vrcx tag -l 'v*' | sort -V | tail -5
OLD=$(git rev-parse HEAD:vrcx)
pnpm run vrcx:bump <tag>                   # e.g. v2026.07.18, or origin/master for master HEAD
```

`bump` stages the new gitlink (always an upstream commit, never `fork/patched`) and runs `vrcx:apply`. It stops at the first patch that no longer applies and names it: resolve it in `vrcx-patched/` as `patches/README.md` describes, then `git -C vrcx-patched am --continue` and `pnpm run vrcx:apply --resume`. When every patch applies, run `pnpm run vrcx:export` and commit the gitlink, `patches/` and any `overlay/` change together.

## 6.1 Where conflicts land

1. **A patch that no longer applies.** Re-apply its intent (its commit message) to upstream's new code. If upstream now does the same thing, drop the patch (`git -C vrcx-patched am --skip`) and say so in the sync commit.
2. **An overlay file upstream now ships too.** `vrcx:apply` refuses to replace an upstream file: rename the fork's file, or move the change into a patch.
3. **`src/services/database/**` and `src/services/config.js`** have no patches; needing one means invariant 1 was broken. The one exception is `security/parameterise-user-queries`, which binds values upstream put into SQL text and changes no call site.
4. **The CefSharp client** needs nothing: it is upstream's and unbuilt.

## 6.2 Change-detection checklist

These break the split _without_ a patch conflict. Check every one. Run them in `vrcx-patched/` after the bump, with `OLD` from above: `git diff $OLD` compares the old pin with the new upstream plus the patches.

- [ ] **Schema version bumped?** `grep -n 'const databaseVersion' src/stores/vrcx.js`. Read automatically by the server, but run the new migrations against the live DB, and raise `NEWEST_SCHEMA_VERSION` in `overlay/src-electron/localDatabase.js` (`server/test/return-to-local.test.ts` fails until it matches).
- [ ] **`apply*` call added or changed?** `server/test/contract/rest-observation.test.ts` names it; put it in observed, exempt or not observed, and for an observed one check that `server/src/ingest/rest-apply.ts` still does what the call site does.
- [ ] **New or renamed `database.*` methods?** `git diff $OLD -- src/services/database/`. `server/test/db-manifest.test.ts` fails on each one until it has a class in `shared/protocol/db-manifest.ts`; a client cannot call it before then. **Renames break call sites**; new DDL needs a migration run.
- [ ] **`initUserTables` prefixing changed?** Asserted in `server/test/db.test.ts`.
- [ ] **`configRepository` signatures changed?** Breaks the client's cached shim (invariant 4).
- [ ] **`window.SQLite` contract changed?** `git diff $OLD -- Dotnet/SQLite.cs src/services/sqlite.js`; mirror it in `server/src/db/connection.ts`, and a new or changed `Execute*` in `overlay/Dotnet/SQLiteWorker.cs`.
- [ ] **Vite `define` block changed?** New globals go in `server/src/globals.ts` _and_ `server/vitest.config.ts`.
- [ ] **New imports in the data layer?** `grep -rn "^import" src/services/database/ src/services/config.js src/services/sqlite.js`: anything beyond `../sqlite.js`, `../database` and aliased modules needs a decision.
- [ ] **New `AppApi` methods used from stores/views?** For the server, `server/test/native-answers.test.ts` names each `AppApi`, `LogWatcher`, `Discord` or `AssetBundleManager` method the server's modules call that `server/src/native-answers.ts` does not answer: add it with its reason. For the web client, `node scripts/check-web-app-api.mts build/html-web` (run by `checks.yaml` when started by hand) names each one the bundle calls that `client-web/shims/app-api.ts` neither answers nor lists as refused: answer it there, or add it to the script's refused list.
- [ ] **New `speechSynthesis`/`window.crypto` use** in modules the server imports.
- [ ] **Upstream restyled the "current instance" card?** `git diff $OLD -- src/components/dialogs/UserDialog/UserDialogInfoTab.vue src/components/InstanceUserList.vue src/components/InstanceInfo.vue src/components/InstanceActionBar.vue`. Port card changes into `overlay/src/components/InstanceCard.vue` (shared by the profile tab and the Current Instance page); `instanceCardDrift.test.js` fails if a sync re-inlines it. Without this, a restyle silently skips the page.
- [ ] **Upstream changed `playNoty`, `playNotyAlarm`, or how alerts reach a sink?** Re-read `patches/fork-hooks/resync-alert-mute.patch` even if it applies: a resync must raise no alerts. `server/test/contract/alert-sinks.test.ts` fails on an alarm, flash, speech or toast call outside those two functions.
- [ ] **Upstream changed its main layout, nav menu or sidebar?** `git diff $OLD -- src/views/Layout/MainLayout.vue src/components/nav-menu/ src/components/ui/sidebar/ src/components/ui/resizable/`. The browser client's phone layout wraps `MainLayout.vue` (`overlay/src/components/mobile/`, through `client-web/aliases.ts`) and styles it by attribute and a few layout classes ([docs/phone-layout.md](phone-layout.md)); `mobileSelectors.test.js` there fails on a renamed attribute or class, a moved friends panel or a changed menu shortcut. Then look at the app at phone width.
- [ ] **Upstream added a page, changed the Feed, Friends Locations, Game Log or Current Instance card, or restyled a page, dialog or shared component?** `newUiTheme.test.js` (`overlay/src/newui/__tests__/`) fails on a renamed attribute, class or route the New UI hangs on, and on a new page it has no entry for in `routes.js`. Then turn the New UI on and look at the Feed, the pages drawn as rooms (Friends Locations, Game Log, Current Instance), the other framed pages and the user, world, group and avatar dialogs ([docs/new-ui.md](new-ui.md)).
- [ ] **New `LINUX`/`isLinux` checks?** `git diff $OLD -G'\bLINUX\b' -- src/`. Decide "Electron shell" (fine) or "host OS" (needs `hostOs.js`, [desktop platforms](architecture/desktop-platforms.md)).
- [ ] **Settings table test failed?** A new setting, default or watcher: add its row in `shared/protocol/settings-keys.ts`, or its watcher decision (`server/test/contract/settings-watchers.test.ts`).
- [ ] **`handlePipeline` gained event types?** The relay-policy test (`server/test/contract/relay-policy.test.ts`) names the new type; decide raw or derived in `shared/protocol/relay-policy.ts`.
- [ ] **New `watch` on `isLoggedIn`, `isFriendsLoaded` or `isFavoritesLoaded`?** `server/test/contract/login-loaders.test.ts` fails on it: decide in `client-web/shims/resync-loaders.ts` whether a resync calls its loader, covers it with another step or skips it. A resync changes none of those flags, so an undecided watcher is a loader that never reruns.
- [ ] **Device ingest's copies and type classes.** `server/test/contract/ingest-location.test.ts` hashes the upstream functions ingest copies (the location argument of `processGameLogEvent` and `updateGameLog`, and `getLastDateGameLogDatabase`); `server/test/contract/game-log-types.test.ts` fails on a `case` label of `addGameLogEntry` in neither class of `shared/protocol/game-log-types.ts`. When either fails, check the copy or class the type, and re-run the offline game-log comparison (below).
- [ ] **Game-log processing changed?** `git diff $OLD -- src/coordinators/gameLogCoordinator.js src/services/database/gameLog.js`. If so, re-run the game-log replay (`server/scripts/gamelog-replay.ts`, [`docs/decisions/0010-server-game-log-replay.md`](decisions/0010-server-game-log-replay.md)) on a copy of a desktop's database: the server must still write the rows the desktop does. A new caller of `database.getGamelogDatabase` fails `server/test/contract/gamelog-database-callers.test.ts`: the server answers its own calls with no rows (`server/src/device/server-player-list.ts`), so decide whether the new caller may see none.
- [ ] **`Dotnet/WebApi.cs` changed?** The cookie format, `data:` prefix, headers and `-1` sentinel are mirrored in `server/src/shims/webapi.ts` and `server/src/cookies.ts`.
- [ ] **Aliased module gained exports, or non-erasable TypeScript?** Unit tests can't see either; a shim missing a new export kills the server at import time while every test passes. `pnpm run test:integration test/boot.integration` boots `serve` and fails on a missing module or export (`server/test/boot.integration.test.ts`). `pnpm run test:integration` also boots the headless client (`server/test/harness/client-aliases.ts`, whose stubs need the new exports too).
- [ ] **New `src/plugins/index.js`/`router.js` importers** in stores? Those aliases keep the view tree out of the server. The boot test fails when the server loads any module under `src/components/` or `src/views/` but the game-log session builder.
- [ ] **`zod` bumped upstream?** `server/package.json` follows `vrcx-patched/package.json`'s range; `shared/protocol` imports only `zod/v4`, so a release that drops or moves that entry point is a sync task.
- [ ] **New npm dependency in the server's closure?** Add it to `server/package.json` _and_ `vrcx-patched/package.json` (a patch); `node server/scripts/check-deps.ts` catches mismatches, and the boot test fails on a package the server's closure imports that `server/package.json` does not declare, at a version other than the lockfile's, or loaded twice. Then `pnpm install` and commit `pnpm-lock.yaml`.
- [ ] **New browser global at module or store-setup scope?** Fails at import time in Node ([server runtime](architecture/server-runtime.md) 3.7), which fails the boot test.
- [ ] **A `database.*` method takes or returns a `Map`/`Set`, or a call passes `undefined` before another argument?** `shared/protocol/codec.ts` tags these three (`server/test/rpc-seam-contract.test.ts`). Anything else JSON loses (a `Date`, binary, class instances) needs a decision.
- [ ] **A new `${…}` in `src/services/database/` that reaches SQL text** fails `server/test/db-interpolation-contract.test.ts`: bind it in `patches/security/parameterise-user-queries.patch`, or, for a value the method escapes itself and no client can pass unchecked, add a reviewed entry. When upstream takes the patch, the sync drops it and the server's RPC argument checks stay.
- [ ] **`tryDeleteOldPrints` or its callers changed?** Re-read `patches/fork-hooks/old-print-cleanup-on-server.patch` even if it applies: an app attached to a server must refresh its prints and delete none. A reworded toast for something the server does on the user's behalf fails `server/test/contract/relayed-toasts.test.ts`; a new automatic non-`GET` a client reaches fails `server/test/contract/automatic-requests.test.ts`.
- [ ] **Row router test failed?** A new row-returning `event` method or lookup `type`: add its set or map row in `shared/protocol/row-sets.ts`.
- [ ] **Anything in `docs/upstream-changes.md` now merged?** Drop the patch of a change taken early, remove its row, and look at the skipped ones whose "Look again when" has come. Add a row for anything the sync leaves out.
- [ ] **Regenerate `UPSTREAM_CHANGELOG.md`** with `pnpm run upstream-changelog` (set `GITHUB_TOKEN`) and commit it with the sync, or the Change Log dialog lacks the new upstream release.
- [ ] **`Version` changed?** Nothing to do: the release planner restarts at `<new Version>.1.0` itself ([Releases](release.md)).

## 6.3 Verify before pushing the sync

```bash
pnpm install --frozen-lockfile
pnpm run vrcx:check                      # the pin is upstream, every patch applies, patches/ is canonical
pnpm run test:server
pnpm run test:integration                # real `serve` against a fake VRChat (server/test/harness/), the boot test included
pnpm test
pnpm run typecheck:upstream             # upstream's JSDoc types against server/src/upstream/
pnpm run lint && pnpm run format:check
node scripts/check-upstream-format.mts   # the fork's lines in vrcx-patched/
node scripts/dotnet-format.mts --check   # the fork's C# files
node scripts/coverage.mts --base=main    # overall floors, and 70% of the fork lines the change adds
dotnet test tests/dotnet/VRCX.Tests
node --import ./server/register-hooks.mts server/src/cli.ts info
```

Then against a **copy** of the real database (`VRCX.sqlite3` plus its `-wal`; it holds the VRChat session, so delete the copy afterwards):

```bash
pnpm run server -- migrate --db=<copy>    # "Already at version N" or a clean migration
pnpm run server -- tables --db=<copy>
```

Optionally diff its `sqlite_schema` against a fresh `migrate --create --user=<usr_...>`. Expect only `DEFAULT` clauses on columns upstream added with `ALTER TABLE`, and server-created tables (`cookies`, `public_user_cache`, `entity_cache`, `revoked_session`, `rpc_request`, `config_version`, `device`, `device_dead_letter`, `device_api_location`, `seen_avatars`, `seen_avatars_meta`, `entity_cache_meta`; `discord_ids` and `notification_delivery` too, from a server older than their removal) and indexes (`vrcxh_*`, `server/src/db/read-indexes.ts`).

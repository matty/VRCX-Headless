# Running upstream's code on the server

**In short:** the server loads upstream's real stores and data layer under Node. A resolve hook stands in for Vite, aliases replace the modules that need a browser, and shims stand in for the native objects. The section numbers are those code comments cite as AGENTS.md §3.x.

Upstream paths on this page (`src/**`, `Dotnet/**`, …) are inside `vrcx-patched/`; `server/`, `client-web/` and `client-desktop/` are at the repository root.

The server imports VRCX's _real_ data layer. Nothing is copied or vendored, but for the few functions `server/test/contract/ingest-location.test.ts` watches.

## 3.1 Module resolution (`server/hooks.mts`)

A Node ESM `resolve` hook (registered by `server/register-hooks.mts`) emulates Vite's resolver: it tries the exact path, then `.js`/`.mjs`/`.json`/`.ts`, then `index.*`. It applies two maps: `aliases` (keyed by resolved absolute path) and `packageAliases` (keyed by bare npm specifier, matched first). It runs in the main thread (`registerHooks`, no loader thread). The hook takes them from its registration data (`initialize`): the server registers `server/aliases.ts`, and the test harness's headless client its own set. It forces `format: 'module'` for `vrcx-patched/src/**` (upstream's `package.json` has no `"type": "module"`), and `module-typescript` for `.ts`, so Node 24 strips the types. That handles only _erasable_ syntax: an `enum`/`namespace` in upstream `.ts` is a sync task (§6.2).

Vitest never sees this hook; `server/vite-alias-plugin.ts` applies the same `server/aliases.ts` as a Vite plugin.

## 3.2 Compile-time globals (`server/src/globals.ts`)

Vite's `define` (`LINUX`, `WINDOWS`, `VERSION`, `NIGHTLY`) becomes real globals under Node, both platform flags **false**, plus `window` (3.7).

## 3.3 The SQLite shim (`server/src/db/connection.ts`)

A behavioural port of `Dotnet/SQLite.cs` onto `node:sqlite` (`server/test/sqlite-shim.test.ts`):

| Requirement                              | Why                                                                      | Mechanism                              |
| ---------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------- |
| Rows are **positional arrays**           | Callers index `row[0]`; object rows collapse duplicate join column names | `setReturnArrays(true)`                |
| **Unknown named parameters are ignored** | System.Data.SQLite allows them; `node:sqlite` throws                     | `setAllowUnknownNamedParameters(true)` |
| **Error text is SQLite's own**           | `handleSQLiteError` string-matches it                                    | no wrapping                            |

Parameters are coerced (`undefined`→null, `boolean`→0/1, `Date`→`toJSON()`, anything else throws). PRAGMAs mirror `SQLite.cs`: `locking_mode=NORMAL`, `busy_timeout=5000`, `journal_mode=WAL`; plus `synchronous=FULL`, set explicitly although it is the build's default, so an acknowledged write survives a power loss.

`node:sqlite` runs synchronously, so `serve` and `login` open the database on a writer worker thread (`server/src/db/writer-worker.ts`), and `window.SQLite` is a gateway to it (`server/src/db/gateway.ts`), whose methods return promises. A transaction belongs to the `database` facade call that issued its `BEGIN` (an `AsyncLocalStorage` scope from `scopeDatabaseCalls`, `server/src/db/scopes.ts`): its owner's statements go first, everyone else's wait until it closes, and an owner silent for 5 s while others wait is rolled back. Interactive work (pipeline frames, client requests) is posted before background work. Fork code reaches the database through `handle.sql` (the same object as `window.SQLite`) or upstream's `sqliteService`, never a connection of its own. Closing the handle writes everything queued first; a worker that dies ends the process with exit code 1.

The writer adds `journal_size_limit` (64 MiB) to the pragmas above, and `serve` checkpoints the write-ahead log on timers (`server/src/db/maintenance.ts`): `PASSIVE` every 5 minutes, `TRUNCATE` every hour, skipped while a transaction is open or when it would wait more than 1 s for another connection. SQLite's own `wal_autocheckpoint` still runs. Shutdown goes in this order: close the listeners and sockets; stop what writes on its own (the pipeline, the session watchers; upstream's update loop has no stop, so from here its statements are refused with a `ShutdownError`, which the wrapped `console.error` drops); drain the gateway for at most 5 s (then fail what is held and roll back an open transaction); close the worker, terminating it after 2 s; then release the lock.

The short commands (`info`, `migrate`, `tables`, `query`, …) keep a direct connection on the main thread: `window.SQLite` is the shim itself (`handle.sqlite`), and statements run synchronously where they are made. `server/src/db/gateway.ts`'s header is the reference for the rules the long-running commands follow.

## 3.4 Database location (`server/src/paths.ts`)

`VRCX_DATABASE` → `VRCX_DatabaseLocation` in `VRCX.json` → `<appdata>/VRCX/VRCX.sqlite3`, as in the desktop app.

## 3.5 The WebApi shim (`server/src/shims/webapi.ts`)

A behavioural port of `Dotnet/WebApi.cs` onto `fetch` (`server/test/webapi-shim.test.ts`), consumed only by `src/services/webapi.js`:

| Requirement                                                                        | Why                                                                                                              |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `Execute` returns `{Item1, Item2}` and **never throws**; failure is `Item1 === -1` | `webapi.js` reads the tuple                                                                                      |
| The failure value is a **string**                                                  | `webapi.js` throws `Item2`, and `$throw` in `request.js` `JSON.stringify`s non-strings (an `Error` becomes `{}`) |
| Binary responses are `data:image/png;base64,…`                                     | `WebApi.cs` hardcodes that prefix                                                                                |
| `Content-Type` on the body, a real `Referer`, User-Agent `VRCX <version>`          | VRChat rate-limits generic agents                                                                                |
| Redirects followed **by hand**                                                     | the cookie jar applies on every hop                                                                              |

Uploads return "not supported" (no server call site needs them). Proxy: `NODE_USE_ENV_PROXY=1` + `HTTPS_PROXY`.

## 3.6 Cookies (`server/src/cookies.ts`)

`tough-cookie`, persisted in **`WebApi.cs`'s exact format**: base64 JSON array of PascalCase `System.Net.Cookie` objects in one `cookies` row keyed `'default'`. The shim creates the `cookies` table itself (C# did, not the JS migrations), and forces every expiry to `DateTime.MaxValue` so sessions survive restarts.

## 3.7 Node's missing or browser-different globals

All in `server/src/globals.ts`:

| Global                                                  | Where it bites                                                                                                                                                                                                                        | Handling                                                                                                                                                                                                                                                    |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CloseEvent`                                            | `websocket.js` reconnect                                                                                                                                                                                                              | polyfill                                                                                                                                                                                                                                                    |
| `navigator.onLine`                                      | auto-login sees "offline" forever                                                                                                                                                                                                     | `true`                                                                                                                                                                                                                                                      |
| `speechSynthesis`                                       | notification TTS                                                                                                                                                                                                                      | permanent stub ([known limitations](../known-limitations.md))                                                                                                                                                                                               |
| `AppApi`, `LogWatcher`, `Discord`, `AssetBundleManager` | bare globals across `src/**`                                                                                                                                                                                                          | `Proxy`: answer table only (`server/src/native-answers.ts`); `GetVersion()` returns `VERSION`                                                                                                                                                               |
| `VRCXStorage`                                           | desktop-owned, but read by several stores                                                                                                                                                                                             | in-memory `Map` stub                                                                                                                                                                                                                                        |
| `document`                                              | a few stores; `@vue/runtime-dom` feature-checks `createElement`                                                                                                                                                                       | minimal polyfill                                                                                                                                                                                                                                            |
| `history`                                               | vue-router reads `history.state` once the `document` polyfill makes it think it's in a browser                                                                                                                                        | polyfill (`mountHeadlessApp()` uses memory history)                                                                                                                                                                                                         |
| `WebSocket` sends no `User-Agent`                       | Cloudflare drops the pipeline handshake (1006, endless reconnect)                                                                                                                                                                     | wrapper adds one                                                                                                                                                                                                                                            |
| `window`                                                | aliasing it to `globalThis` would defeat SSR guards in `@tanstack/query-core`/`@vueuse/core`                                                                                                                                          | `Proxy`; `window.X = Y` writes mirror onto `globalThis`                                                                                                                                                                                                     |
| 250 ms per-address connect timeout                      | Without IPv6, both IPv4 addresses time out: `fetch failed (ETIMEDOUT … ENETUNREACH …)`. **Synchronous work holding the event loop for 250 ms causes the same error on a healthy network**, so read it as "was the server busy?" first | `installConnectAttemptTimeout` raises it to 2.5 s (a higher `NODE_OPTIONS` value is kept). Long main-thread jobs must yield, e.g. `server/src/seen-avatars.ts`'s batched backfill; database statements run on the writer worker and no longer hold the loop |

## 3.8 Schema version

`server/src/db/database.ts` **reads the target version out of `src/stores/vrcx.js`** with a regex. If it stops matching, it warns and falls back to 16: treat that warning as a sync task.

## Alias map (`server/aliases.ts`)

The `src/stores/index.js` barrel is imported for real; these pieces of its closure can't run under Node. `server/aliases.ts`'s comments are authoritative.

The test harness's headless client runs the client's store graph under Node with a fourth set, `server/test/harness/client-aliases.ts`: this map minus the server's own semantics, plus a client build's map and recording stubs for the dialogs and toasts.

| Aliased module                            | Replaced by                                  | Why                                                                                                                                                                                                 |
| ----------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/plugins/i18n.js`                     | `server/src/shims/i18n.ts`                   | Eagerly imports every locale. The shim is English-only (`en.json` + the fork's `src/localization/fork/en.json`), installed on the headless app so `useI18n()` and `i18n.global.t` translate         |
| `src/plugins/index.js`                    | `server/src/shims/plugins-index.ts`          | Re-exports raw `.vue` components and the router                                                                                                                                                     |
| `src/plugins/router.js`                   | `server/src/shims/router.ts`                 | Imports every view                                                                                                                                                                                  |
| `src/stores/ui.js`                        | `server/src/shims/ui.ts`                     | Dialog bookkeeping                                                                                                                                                                                  |
| `src/stores/modal.js`                     | `server/src/shims/modal.ts`                  | Dialogs resolve as declined; `otpPrompt` reads a 2FA code from stdin                                                                                                                                |
| `src/workers/activityWorkerRunner.js`     | `server/src/shims/activity-worker-runner.ts` | `?worker&inline`; runs `activityEngine.js` in-process                                                                                                                                               |
| `src/stores/quickSearchWorker.js`         | `server/src/shims/quick-search-worker.ts`    | Same; loads the real source via a `data:` URL                                                                                                                                                       |
| `src/localization/index.js`               | `server/src/shims/localization.ts`           | `import.meta.glob`                                                                                                                                                                                  |
| `src/shared/utils/appActions.js`          | `server/src/shims/app-actions.ts`            | UI actions (confirm, clipboard, download)                                                                                                                                                           |
| `src/shared/utils/base/ui.js`             | `server/src/shims/base-ui.ts`                | Theme/CSS DOM mutation; colour helpers reimplemented                                                                                                                                                |
| `vue-sonner` _(package)_                  | `server/src/shims/toast.ts`                  | Toasts → log lines                                                                                                                                                                                  |
| `noty` _(package)_                        | `server/src/shims/noty.ts`                   | Touches `document` at load                                                                                                                                                                          |
| `src/shared/utils/clock.js` _(fork file)_ | `server/src/shims/clock.ts`                  | "Now" for an open self activity session is bounded by the device registry server-side (now while the seat holder is in touch, else the last contact), or a 24/7 server would count as always online |

## The store graph

Importing any background store pulls a ~630-file closure (~300 components, ~140 views) through two edges: `src/stores/settings/appearance.js` → `src/plugins/index.js` and `src/stores/avatarProvider.js` → `src/plugins/router.js`. Aliasing those two drops it to ~150 files, which is what lets the server run the real store graph.

`src/stores/gameLog/index.js` imports `src/views/GameLog/sessions/buildGameLogSessions.js`, a pure function under `views/`. Don't add a rule that rejects `views/` paths; `.dockerignore` keeps `vrcx-patched/src/**` whole for this.

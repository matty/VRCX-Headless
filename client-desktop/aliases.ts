/**
 * Client-side module alias map (phase 5) for the Electron/Linux build,
 * applied via `server/vite-alias-plugin.ts`'s `headlessAliasPlugin()` — the
 * same mechanism `client-web/aliases.ts` uses, reused a third time.
 *
 * `database`/`config` bottom out in `src/services/sqlite.js`, which needs a
 * native `window.SQLite` binding that only a local-mode desktop installs;
 * `recap.js` reads the same database for the Recap page;
 * `updateLoop.js` is the one daemon loop the server runs, and
 * `tempAutoAccept.js` the list the server answers invite requests from. Each is replaced by
 * a dispatcher that picks upstream's module (local mode) or the server-backed
 * shim (headless mode) when the app loads; see `shims/mode.ts`. `awaySummary.js` needs no dispatcher: without a
 * server it has nothing to show.
 */
export const clientDesktopAliases = {
    'vrcx-patched/src/services/database/index.js': 'client-desktop/shims/database-dispatch.ts',
    'vrcx-patched/src/services/config.js': 'client-desktop/shims/config-dispatch.ts',
    'vrcx-patched/src/stores/updateLoop.js': 'client-desktop/shims/update-loop-dispatch.ts',
    'vrcx-patched/src/shared/utils/tempAutoAccept.js': 'client-desktop/shims/temp-auto-accept-dispatch.ts',
    'vrcx-patched/src/services/recap.js': 'client-desktop/shims/recap-dispatch.ts',
    'vrcx-patched/src/services/awaySummary.js': 'client-desktop/shims/away-summary.ts'
};

# The browser client on a phone

How the browser client is laid out below 768 px, upstream's own phone width (where its nav menu becomes an off-canvas sheet), and how that is kept working through upstream syncs. The Electron client never loads any of it. The choice to wrap upstream's layout rather than patch it is [decision 0020](decisions/0020-phone-layout-wraps-upstream-layout.md).

## What a phone gets

- **One panel at a time, and a tab bar.** The page fills the screen, and a bottom tab bar switches between the Feed, the friends panel shown full width, Notifications, Search and More. More opens upstream's own nav menu as a sheet: every entry of the user's nav layout, the settings and sign-out. A tab shows upstream's unread dot, in the colour the user's rules give it: Notification for new notifications, More for the other menus (the Friend Log); opening the page clears it, as on a desktop. The tab showing sits in a filled pill. The status bar stays above the tab bar, without its clocks and uptime, so the server's name fits.
- **Dialogs fill the screen.** Upstream's large dialogs (its `x-dialog` class: the user, world, avatar and group dialogs, and the editors and exporters) become a sheet from the bottom, with a strip of the page above to tap closed. The entity dialogs stack their profile above their tabs. Smaller dialogs already fit.
- **Back closes the dialog.** Android's back and Safari's edge swipe step back through the entity dialog's breadcrumbs, then close it, instead of leaving the page.
- **Every control in reach.** Toolbars wrap onto more lines (a table page's filters and search, a page's first row, Friends Locations' toolbar); a row of tabs or filter toggles scrolls sideways; tables already scroll sideways inside their own box; Friends Locations sizes its cards to the screen; the Favourites pages stack the groups above the favourites, with a line where the groups end; Tools lists one tool to a row. Keyboard shortcut hints are hidden. Toasts at the bottom, upstream's two kinds, sit above the status bar and the tab bar. A dialog sheet has a grab handle at its top.
- **Install to the home screen.** A web manifest, icons (192, 512, maskable, Apple touch) and `theme-color`. No service worker (below).
- **Back in front, reconnected.** A phone suspends a background tab within seconds, timers included, and its socket can be dead while it still reads as open. When the page is visible again the link reconnects at once if it was waiting to, or if nothing has arrived for longer than a heartbeat allows (`resume()` in `shared/link/link.ts`, called on `visibilitychange` by `client-web/shims/install-link.ts`). The server keeps 60 seconds of messages to replay ([sync-channel.md](architecture/sync-channel.md)); after a longer sleep the client rebuilds quietly, with alerts muted.

Nothing changes on a desktop, and nothing here saves a setting: the panel sizes, the menu's width and collapsed state and the favourites split are shared with the owner's other devices, and a phone must not change them. Upstream itself re-saves the main layout's panel sizes when the Friend List hides the friends panel and the next page shows it again; that write carries the stored sizes, on a phone as on a desktop.

## How it is built

All of it is in fork files; no upstream file is patched for it.

| File                                                   | What it does                                                                                                                                                                                                                   |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `client-web/aliases.ts`                                | Points the router's import of `src/views/Layout/MainLayout.vue` at the phone layout, which imports upstream's file in turn (the alias plugin lets a replacement import what it replaces)                                       |
| `overlay/src/components/mobile/MobileLayout.vue`       | Renders upstream's `MainLayout` unchanged, adds the tab bar at phone width, and installs the back navigation                                                                                                                   |
| `overlay/src/components/mobile/MobileTabBar.vue`       | The tab bar                                                                                                                                                                                                                    |
| `overlay/src/components/mobile/navSheet.js`            | Opens and closes upstream's nav sheet through its own Ctrl+B shortcut                                                                                                                                                          |
| `overlay/src/components/mobile/backNavigation.js`      | One history entry per open level of `uiStore.dialogCrumbs`, at the same address; back steps one level with `jumpBackDialogCrumb`. A dialog closed another way leaves its entries, and a back that lands on one goes on past it |
| `overlay/src/components/mobile/mobile.css`             | Every layout rule, inside one `@media (max-width: 768px)`                                                                                                                                                                      |
| `overlay/src/public/web-app/`, `client-web/index.html` | The manifest and icons, copied to the build's root, and the links to them                                                                                                                                                      |
| `client-web/bootstrap.ts`, `client-web/index.html`     | The server sign-in page fits a phone; pinch zoom stays on; `interactive-widget=resizes-content` keeps the keyboard off the focused field                                                                                       |
| `client-web/shims/speech-synthesis.ts`                 | A silent stand-in where the browser has no speech API (WebKit without one, Android's in-app WebViews), since upstream reads `speechSynthesis` when its notification settings load                                              |

The stylesheet reaches upstream's layout through its `data-slot` attributes, the `#x-app` id and, where there is nothing else, the classes that lay a page out (`x-dialog`, `flex-none w-77`, `data-table`, `x-container`, `friend-view__*`, `favorites-splitter`). A selector that stops matching fails silently, so each one is checked against upstream's source (below). Where upstream sizes something with an inline style, the rule uses `!important`.

There is no service worker on purpose: the server installs newer client bundles itself (`server/src/web-bundle.ts`), and a worker's cache would serve a stale client against a newer server. Installing needs HTTPS or `localhost`; over plain HTTP on a LAN address the client keeps working as a browser tab.

## Tests

- **The selector contract**, `overlay/src/components/mobile/__tests__/mobileSelectors.test.js`: every attribute the stylesheet targets still appears in upstream's source, the toaster's in vue-sonner's stylesheet; the panel order of the main layout, the 768 px width, the Ctrl+B shortcut, the dialog classes, the table toolbar slot, the page toolbars and the favourites split are where the rules expect them; the ui store still has the crumb functions the back navigation calls. An upstream sync that renames one fails here by name. AGENTS.md §6.2 has the checklist item.
- **The back navigation**, `overlay/src/components/mobile/__tests__/backNavigation.test.js`, against a fake history that pops asynchronously as browsers do.
- **The link's resume**, in `server/test/link/link-state.test.ts`.
- **The phone browser test**, `server/test/browser/mobile.browser.ts`, on the `android` (Pixel 7, Chromium) and `iphone` (iPhone 14, WebKit) projects of `pnpm run test:browser`: the sign-in page at 412, 360 and 320 px; then signed in, the tab bar, the friends view, a friend's dialog (as wide as the screen, its last tab reached, closed by back), the menu sheet, every visible control on nine pages in reach, and the tabs' unread dots set and cleared, with no setting written but the ones upstream writes on a desktop too.
- **The screenshot walk**, `server/test/browser/mobile-walk.browser.ts`, run by hand with `VRCX_MOBILE_WALK=1 pnpm run test:browser --project=android mobile-walk`: every route and the user dialog at 360, 390 and 768 px, with a table of sideways overflow, controls past the edge and small targets per screen, in `test-results/mobile-walk/`. Run it after an upstream sync that changes the layout, and look at the pictures.

## What stays desktop-only

In [known-limitations.md](known-limitations.md#the-browser-client-on-a-phone).

# Plan: mobile support for the browser client

Status: phases 0 to 4 built, 11 December 2026 ([findings](#phase-0-findings); the shell as built is under part 2, the choice in [decision 0020](../decisions/0020-phone-layout-wraps-upstream-layout.md)); nothing else is built. This is a plan, not a description of the app; when the work is done it is replaced by the as-built documents and removed, as [decision 0019](../decisions/0019-document-the-implementation-not-the-spec.md) did for the sync spec.

## Goal

The browser client (`PLATFORM=web`) is usable on a phone: every page a browser user can reach today can be read and operated at 360 px wide with a finger, in Chrome on Android and Safari on iOS, and can be added to the home screen. The desktop layout, the Electron client and the server's behaviour do not change.

Not in this plan: a native app, offline use, and push notifications while the page is closed (see [Later](#later-not-planned-here)).

## Where the client stands today

Measured on `main` at upstream pin `3db5941`.

| Area                     | Today                                                                                                                                                                                          | On a phone                                                                                      |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Viewport                 | `client-web/index.html`: `width=device-width, initial-scale=1, user-scalable=no`                                                                                                               | Renders at device width, but pinch zoom is blocked                                              |
| Page height              | `App.vue`: `#x-app` is `h-screen` (100vh)                                                                                                                                                      | The browser's address bar covers the bottom of the app, status bar included                     |
| Left navigation          | `NavMenu.vue` is a shadcn `Sidebar` with `collapsible="icon"`. `SidebarProvider` already switches to an off-canvas `Sheet` at `max-width: 768px`                                               | The menu disappears and nothing opens it: no `SidebarTrigger` is rendered anywhere, only Ctrl+B |
| Right panel (friends)    | `MainLayout.vue`: a `ResizablePanel` at 25 % with a 12 % minimum, dragged by a 1 px handle                                                                                                     | A 90 px column of friends beside a 270 px page                                                  |
| Entity dialogs           | `MainDialogContainer.vue` (user, world, avatar, group): a wide dialog at `top: 10vh`                                                                                                           | Clipped to the screen width with desktop padding; tab rows overflow                             |
| Tables                   | `DataTableLayout` in 53 components                                                                                                                                                             | Columns squeezed or cut off                                                                     |
| Pointer assumptions      | 36 components use a context menu, 71 a tooltip or hover card, 15 drag and drop, about 200 `hover:` styles                                                                                      | Actions behind a right click or a hover cannot be reached or are hard to find                   |
| Responsive styles        | 97 `.vue` files use a breakpoint prefix, nearly all `sm:max-w-*` on dialogs                                                                                                                    | Page bodies have no narrow layout                                                               |
| Server login gate        | `client-web/bootstrap.ts`: a form fixed at `22rem` in a `100vh` wrapper                                                                                                                        | Overflows a 320 px screen; the one-time-code input is already set up for mobile autofill        |
| Install                  | No web manifest, icons or theme colour                                                                                                                                                         | Opens as a browser tab only                                                                     |
| Sync after backgrounding | `shared/link` resumes a dropped `/api/sync` stream and rebuilds quietly after a gap it cannot resume                                                                                           | Already the right behaviour for a phone that suspends the tab; untested there                   |
| Shared settings          | Appearance settings such as `VRCX_navPanelWidth`, the nav collapsed state, table page size and density are in `shared/protocol/settings-keys.ts`, so one device's change applies on the others | A phone that saved its own layout would change the desktop's                                    |

## Phase 0 findings

The screenshot walk (`server/test/browser/mobile-walk.browser.ts`, run with `VRCX_MOBILE_WALK=1`), 11 December 2026: every route and the user dialog on the `android` (Pixel 7, Chromium) and `iphone` (iPhone 14, WebKit) projects at 360, 390 and 768 px, with the sign-in fixes in place and nothing else. Both phones measured the same at every width, so one set of numbers is given. "Cut off" counts controls whose box ends past the right edge of the screen; "small" counts visible controls under 32 px either way.

The page never scrolls sideways at any width: `#x-app` clips its content, so what does not fit is cut off silently rather than reachable by scrolling.

| Screen                                            | Cut off at 360 / 768 | Small at 360 | Seen at 360 px                                                                                                                                |
| ------------------------------------------------- | -------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Every signed-in screen                            | —                    | —            | No menu and nothing to open it. The friends panel takes about 90 px, names cut to one letter; the status bar takes a row, the server name cut |
| Sign-in                                           | 0 / 0                | 0–1          | Fits after the part 6 fixes                                                                                                                   |
| Feed                                              | 8 / 1                | 2            | Filter buttons cut after "All, GPS"; table has two columns of four; the pagination row is under the welcome toast                             |
| Friends Locations                                 | 5 / 1                | 5            | Readable: one card per row; filter tabs fit                                                                                                   |
| Game Log, Friend Log, Moderation, Notifications   | 3–5 / 1              | 1–3          | Tables show Date and Type only; toolbar search cut                                                                                            |
| Player List                                       | 5 / 1                | 1            | Third column cut mid-word                                                                                                                     |
| Explore Instances, Current Instance, VRChat Store | 3 / 1                | 1            | Readable: empty states and short text                                                                                                         |
| Search                                            | 5 / 1                | 8            | Entity tabs cut after "Group"                                                                                                                 |
| Favourites (friends, worlds, avatars)             | 4 / 1                | 2–4          | Group list readable; the favourites themselves are beside it, off screen                                                                      |
| Friend List                                       | 20 / 15              | 2            | Three of its columns show; the most cut-off controls of any page, still 15 at 768                                                             |
| My Avatars                                        | 6 / 1                | 2            | Toolbar fits; the grid is cut ("No mat…")                                                                                                     |
| Charts (instance, mutual, hot worlds)             | 6–7 / 6              | 1            | Toolbars cut at every width, 768 included; the mutual-friends prompt fits                                                                     |
| Tools                                             | 3 / 1                | 27           | Cards in two narrow columns, descriptions cut; the most small targets of any page                                                             |
| Tools: Gallery, Screenshot Metadata               | 3–6 / 1              | 1            | Tab rows cut; Screenshot Metadata asks for a drag and drop, though Browse works                                                               |
| Settings                                          | 8 / 1                | 4            | Readable; the tab row scrolls with arrows                                                                                                     |
| User dialog                                       | 19 / 5               | 5            | Opens, but not full screen; its tab row is cut off entirely, so only the Info tab can be reached                                              |

The 768 px layout is the desktop one and mostly works, apart from Friend List and the Charts toolbars.

Not phone problems, but seen in the walk: the fake VRChat has no routes for `infoPush` (Explore Instances), `files`, `inventory` and `prints` (Gallery), `economy/store/shelves` (VRChat Store) and a user's represented group (user dialog), so those pages log 404s in the walk; a real server answers them. Safari logs that it does not know the viewport's `interactive-widget` key, which is for Chrome on Android. The iPhone project also found that WebKit without a speech API failed the app at start, because upstream reads `speechSynthesis` when its notification settings load; Android's in-app WebViews lack it too, so the web client now installs a silent stand-in where the browser has none (`client-web/shims/speech-synthesis.ts`).

What this changes in the phases: the shell (phase 1) unblocks every screen, and the user dialog's cut-off tab row makes phase 2 more than styling. For phase 3 the order by damage is Friend List, Feed, Player List, then the Date-and-Type tables. Phase 4 should start with Tools, Search and Favourites' side-by-side layout, and the Charts toolbars are a tablet problem as well.

## The open pull requests this must work with

The big changes are the six open pull requests on the parent repository, `WentTheFox/VRCX-Headless` #60 to #65 (the single-owner sync series: test harness and CI, database worker, commit gate and sync stream, device channel, shared link, documents). They are awaiting review, go in together, and none can merge alone. This repository's `main` already holds that work (391 commits ahead of the parent's `main`), so the mobile branch is built on top of it.

Paths the series changes that mobile work also needs:

| Pull request | Path                                                                                                                    | What mobile needs there                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| #60          | `playwright.config.ts`, `server/test/browser/`                                                                          | Phone projects and a phone test file                                            |
| #62          | `server/src/http-server.ts`, `server/src/web-bundle.ts`                                                                 | Nothing, if the manifest and icons ship inside the bundle                       |
| #64          | `client-web/bootstrap.ts`, `client-web/aliases.ts`, `patches/series`, `overlay/src/components/HeadlessServerStatus.vue` | The gate form's width, one alias, any patch, the status entry's phone placement |
| #65          | `README.md`, `AGENTS.md`, `docs/`                                                                                       | The feature bullet and the sync checklist item                                  |

Rules that keep the two from colliding:

1. **Branch from this repository's `main`, not the parent's.** The mobile code calls what the series adds (`shared/link`, the settings-key table, the browser test). It cannot be built on the parent's `main` until the series merges.
2. **New files first.** Mobile code goes in new files under `client-web/mobile/`, `overlay/` and `server/test/browser/`. An edit to a file the series touches is kept to a few lines in one place (one import in `bootstrap.ts`, one entry in `aliases.ts`, one `projects` entry in `playwright.config.ts`).
3. **No mobile pull request to the parent until #60 to #65 are merged.** Until then the work is reviewed on this repository only.
4. **When the series merges, rebase once.** The parent will hold the same content under different commits, and review may change it (each part has open review threads). Rebase `feat/mobile-support` onto the parent's new `main`, keep only the mobile commits, and re-run the checks in [Verification](#verification). `patches/series` merges by `union`, so a mobile patch added at the end does not conflict with the series' entries; run `pnpm run vrcx:check` after the rebase.
5. **No server change in the first release.** Nothing below touches `server/src/`, the protocol version or `shared/protocol`, so review changes to #61 to #63 cannot break the mobile work, and it ships as a PATCH (client only, [`docs/release.md`](../release.md)).

Upstream VRCX (`vrcx-team/VRCX`) has four open pull requests, none of which changes the layout: #1980 (groups on Hot Worlds, adds a toggle to one chart), #1527 (a screenshot gallery, draft and stale), #1883 (Linux metadata) and #1772 (French). Upstream's layout still moves with every sync, which the design below is built around.

## Design

### Principles

- **A phone layout is a fork feature, so it is fork-owned.** Upstream takes no UI pull requests, and every patch to a layout file is a conflict at each sync (AGENTS.md §2). The order of preference is: a fork stylesheet, then a fork component reached through an alias in the web build, then a one-line hook patch. No upstream component is rewritten or restyled in place.
- **Web build only.** The mobile code is imported from `client-web/`, so the Electron bundle does not contain it.
- **One breakpoint, upstream's.** Phone layout applies at `max-width: 768px`, the value `SidebarProvider` already uses, so the fork and upstream agree about when the menu is off-canvas. Touch changes (tap targets, always-visible actions) apply at `(pointer: coarse)`, whatever the width, so a tablet gets them with the desktop layout.
- **A phone never writes a shared layout setting.** The phone layout reads the shared appearance settings but saves nothing to them. What it must remember (the last tab) goes in `localStorage`.

### Parts

**1. Mobile stylesheet** (`client-web/mobile/mobile.css`, imported by `client-web/bootstrap.ts`). Media queries over upstream's stable attributes (`data-slot`, `data-sidebar`, `data-panel`, element ids such as `#x-app`):

- `#x-app` is `100dvh` high, with safe-area padding for a notch and a home indicator.
- The right `ResizablePanel` and its handle are hidden and the main panel takes the full width.
- `[data-slot="dialog-content"]` fills the screen (no `10vh` offset, no rounded border, `100dvh`), with its own scroll.
- Tab rows and breadcrumbs scroll sideways instead of wrapping.
- Under `(pointer: coarse)`: 44 px minimum tap targets for buttons and menu items, and controls that appear only on `hover` are shown.

A selector that no longer matches fails silently, so a contract test (`server/test/contract/mobile-selectors.test.ts`, in the style of the existing contract tests) reads the stylesheet and checks that every attribute value and id it targets still appears in upstream's source. A sync that renames one fails a named test.

**2. Mobile shell** (`client-web/mobile/MobileShell.vue` and its parts). The web build aliases `src/views/Layout/MainLayout.vue` to a fork wrapper that renders upstream's `MainLayout` unchanged and, at phone width, adds around it:

- a bottom tab bar with four destinations and "More" (proposed: Feed, Friends, Notifications, Search, More), driven by the router;
- a "More" sheet listing every entry of the user's nav layout, read from the same nav-layout helpers `NavMenu.vue` uses, plus the server status entry and sign-out that the status bar holds on a desktop;
- a Friends screen that shows upstream's `Sidebar.vue` (friends, groups, notifications list) full width.

Upstream's `MainLayout` keeps mounting its dialogs and keeps its sign-in redirect, so none of that is copied. Upstream's `NavMenu` renders as a closed sheet at this width, and the status bar is hidden by the stylesheet. The alias is the smallest module that carries the layout (invariant 3); the wrapper imports upstream's file by a path the alias plugin exempts.

As built in phase 1, the spike changed three things. The files are in `overlay/src/components/mobile/` (`MobileLayout.vue`, `MobileTabBar.vue`, `navSheet.js`, `mobile.css`), not `client-web/mobile/`: Tailwind scans only upstream's tree, and `@/` resolves only there. "More" opens upstream's own nav menu sheet, through its Ctrl+B shortcut, instead of a fork list: it already holds every entry of the user's nav layout, the settings and sign-out, and its "Collapse Menu" entry is hidden because it writes a shared setting. The status bar stays visible above the tab bar for now, so the server's connection state is still shown; whether it moves into More is left for phase 5. The Friends screen is the existing friends panel shown full width by CSS, so `Sidebar.vue` is mounted once. Its contract test is `overlay/src/components/mobile/__tests__/mobileSelectors.test.js`, beside the files it guards, rather than under `server/test/contract/`.

Fallback, if the spike in phase 1 shows the wrapper cannot do this (for example `Sidebar.vue` cannot be mounted outside the resizable panel): one hook patch in `MainLayout.vue` (`patches/fork-hooks/mobile-shell.patch`) that mounts the fork component. Decide after the spike, and record the choice in a decision record.

**3. Android back and history** (`client-web/mobile/back-navigation.ts`). Opening an entity dialog pushes a history entry; the back gesture closes the top dialog (or steps back through `uiStore.dialogCrumbs`) instead of leaving the app. It watches the dialog stores from outside and patches nothing.

As built in phase 2, in `overlay/src/components/mobile/backNavigation.js`, installed by `MobileLayout.vue` at phone width only: each level of `uiStore.dialogCrumbs` gets one history entry at the same address, and back steps one level through `jumpBackDialogCrumb`. A dialog closed another way (Escape, a crumb, a link) leaves its entries in place rather than calling `history.go()`, which is asynchronous and would undo a navigation started from the dialog; a back that lands on one goes on past it. Upstream's large dialogs (its `x-dialog` class) become a sheet from the bottom with a strip of the page above to tap closed, and the entity dialogs stack their profile column above their tabs, by `mobile.css`. Bottom toasts sit above the tab bar, which they otherwise covered.

**4. Tables.** In order of cost:

- baseline for all 53: the table scrolls sideways inside its page with the first column pinned (stylesheet only);
- for the five pages a phone user opens most (Feed, Notifications, Friend List, Game Log, Favorites): a per-device default of hidden secondary columns at phone width, kept in `localStorage`, without writing the shared column settings. Needs a look at how each table stores column visibility before committing to a mechanism;
- a card list per row is not planned; revisit after use.

As built in phase 3: the baseline needed nothing, since upstream's `DataTableLayout` already scrolls its table sideways inside its own box. What phase 0 counted as cut off on the table pages was the toolbar above each table (filters, toggles, search), a single row that ran past the screen. `mobile.css` wraps the toolbar slot's content and its groups onto more lines, lets a search box take a line of its own, and lets a toggle group of filters scroll sideways within its line. The per-device hidden columns are not built: with every control reachable and the table scrolling, they are left until use shows a page that needs them.

**5. Touch equivalents.** Audit each of the pointer-only interactions and give it a touch route:

- context menus: confirm reka's long-press opens them on iOS and Android; where a row's only actions are in a context menu, confirm the long-press is discoverable or add a visible "more" button from the fork shell;
- tooltips and hover cards that hold information found nowhere else: open on tap;
- drag and drop (nav editor, favourites, dashboard): confirm the `@dnd-kit` touch sensor is on, or leave the editor desktop-only and say so in the UI;
- resize handles: not offered on a phone.

As built in phase 4, after a second walk with phases 1 to 3 in place: what was left was layout, not touch. `mobile.css` wraps the first row of a page that is not a table's (an `x-container` page's, Search's tab row, Friends Locations' toolbar), keeps a page laid out as a grid to the screen's width (Friends Locations sizes its cards from it, and showed two columns half off the screen), lets a row of tabs scroll sideways, and stacks the Favourites pages' split, the groups above the favourites, with no resize handle. The Feed's toolbar, which sizes its filters and search box with inline styles, now wraps too. Reka's context menus already open on a long press, so no menu needed a touch route. Information held only in a tooltip, and drag and drop (nav editor, favourites, dashboard), stay desktop-only, in `docs/known-limitations.md`.

The phone browser test checks every visible control on the Feed, Game Log, Friend List, Search, Favourites, Friends Locations and My Avatars, past the screen's edge and outside a box that scrolls sideways. Upstream saves the main layout's panel sizes when the Friend List hides the friends panel and the next page shows it again, on a desktop as on a phone; the test checks that such a write carries the stored sizes, not what the phone shows.

**6. Server login gate.** `client-web/bootstrap.ts`: the form becomes `width: min(22rem, 100% - 2rem)`, the wrapper `100dvh`. `client-web/index.html`: drop `user-scalable=no`, add `viewport-fit=cover` and `interactive-widget=resizes-content` so the keyboard does not cover the focused field.

**7. Install to the home screen.** A web manifest, icons (192, 512, maskable, Apple touch) and `theme-color` in `client-web/`, emitted into `build/html-web` so the server's existing static serving and the runtime bundle update carry them with no server change. No service worker: the server already installs newer bundles (`server/src/web-bundle.ts`), and a worker's cache would serve a stale client against a newer server. Installing needs HTTPS or `localhost`; over plain HTTP on a LAN address the client keeps working as a tab, and the README says so.

**8. Backgrounding.** A phone suspends the tab within seconds. Verify, and fix in `shared/link` only if needed, that on `visibilitychange` to visible the link reconnects at once instead of waiting out its backoff, that the resume or quiet rebuild then runs, and that no alert burst follows. Notification sounds and speech need a user gesture on mobile browsers: confirm a blocked sound fails quietly.

## Phases

Each phase is one pull request to this repository's `main`, releasable by itself.

| Phase | Delivers                                                                                                                                                                                                                                         | Upstream files patched |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| 0     | Phone projects in the browser test (Pixel 7 in Chromium, iPhone 14 in WebKit); a screenshot walk of every route at 360, 390 and 768 px against the fake VRChat, kept as a findings table in this document; viewport and gate form fixes (part 6) | none                   |
| 1     | Spike, then the stylesheet's shell rules and the mobile shell (parts 1 and 2); the selector contract test; the decision record for wrapper or hook                                                                                               | none, or one hook      |
| 2     | Full-screen dialogs and back navigation (parts 1 and 3)                                                                                                                                                                                          | none                   |
| 3     | Table baseline, then the five priority pages (part 4)                                                                                                                                                                                            | none expected          |
| 4     | Touch equivalents (part 5), page by page from the phase 0 findings                                                                                                                                                                               | decided per finding    |
| 5     | Manifest and icons, backgrounding checks (parts 7 and 8); README bullet under "Browser client"; AGENTS.md §6.2 checklist item for the selector test and the layout files; `docs/known-limitations.md` for what stays desktop-only                | none                   |

Phase 0 comes first because the audit decides the order and size of phases 3 and 4, which are estimates until then.

## Verification

- `pnpm run test:browser` with the phone projects: sign in with TOTP, the shell appears, each tab opens, a user dialog opens full screen and the back action closes it, no horizontal page scroll at 360 px, and the existing failures (page error, console error, failed request) still fail the run.
- The selector contract test in `pnpm run test:server`.
- Unit tests for the fork components beside them (`overlay/**/*.fork.test.js` or `client-web/mobile/__tests__`).
- By hand before each release, since CI's WebKit is not iOS Safari: one Android phone and one iPhone, over HTTPS, installed and as a tab; background the app for five minutes and return.
- The desktop layout is unchanged: the existing Chromium and Firefox projects pass, and the Electron build's bundle contains no `client-web/mobile` module.

## Open questions

1. The bottom bar's four destinations: fixed as proposed, or the first four entries of the user's nav layout?
2. Tablets between 768 and 1024 px get the desktop layout with touch changes. Enough, or does the right panel need a narrower mode there?
3. Does the Electron client want the phone layout in a narrow window? Upstream's menu already goes off-canvas there with nothing to open it. Out of scope unless asked for.
4. Which pages may stay desktop-only on a phone (the charts, the nav layout editor, the dashboard editor)?

## Later, not planned here

- **Push notifications with the page closed.** Needs a service worker, Web Push keys on the server, a subscription store and a new server capability, so a MINOR release and a decision record of its own.
- **Offline viewing** of the last-loaded data.
- **A phone layout in the Electron client.**

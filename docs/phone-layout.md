# Phone layout

How the browser client is laid out below 768 px, upstream's own phone width, and how that survives upstream syncs. For using it, see [Browser and phone](guide/browser.md).

**In short:** it wraps upstream's layout and restyles it with a stylesheet, and a second one for the [New UI](new-ui.md). No upstream file is patched, the desktop app never loads it, and it never saves a setting.

## What a phone gets

- **One panel and a tab bar**: Feed, friends, Notifications, Search and More. More opens upstream's own menu as a sheet. A tab shows upstream's unread dot, in the colour the user's rules give it. With the New UI on, Friends has a small dot while "While you were away" waits there.
- **Full-screen dialogs.** Upstream's large dialogs (its `x-dialog` class) become a sheet from the bottom, with a strip of the page above to tap closed.
- **Back closes the dialog**, one breadcrumb at a time, instead of leaving the page.
- **Every control in reach.** Toolbars wrap, rows of tabs scroll sideways, tables scroll in their own box, and the Favourites pages stack groups above favourites. Toasts sit above the tab bar.
- **Install to the home screen**: a web manifest, icons and `theme-color`.

### With the New UI on

- **Tables are lists.** A row has a picture, a name, the time and what happened, under a heading per day. More rows load at the end, so there are no pages. A sort button stands above a table with more than one column to sort by.
- **Friends has two views**, the list and Friends Locations, with a switch at the top.
- **More is a sheet from the bottom**, with every page as a tile. Its foot has the server switcher, Help and Manage.
- **Sheets close with a pull down or the back gesture**: the menu and the user, world, group and avatar dialogs.
- **The status bar is hidden** until the server, VRChat or the live connection has a problem, or the server has an update.
- **Notifications** show how many are unread on their tab, and their answers are buttons with words.
- **Favourites groups** are one row of chips to swipe.

**A phone must not change what the desktop saved.** Panel sizes, the page size, the menu's width and the favourites split are shared settings, so none of this writes them. Upstream itself re-saves the main layout's sizes after the Friend List page; that write carries the stored sizes.

## How it is built

| File                                                                                 | What it does                                                                                                                                 |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `client-web/aliases.ts`                                                              | Points the router's import of `src/views/Layout/MainLayout.vue` at the phone layout, which imports upstream's file in turn                   |
| `overlay/src/components/mobile/MobileLayout.vue`                                     | Renders upstream's `MainLayout` unchanged, adds the tab bar and installs the back navigation                                                 |
| `overlay/src/components/mobile/MobileTabBar.vue`                                     | The tab bar                                                                                                                                  |
| `overlay/src/components/mobile/navSheet.js`                                          | Opens and closes upstream's nav sheet through its own Ctrl+B shortcut                                                                        |
| `overlay/src/components/mobile/backNavigation.js`                                    | One history entry per open level of `uiStore.dialogCrumbs`. A dialog closed another way leaves its entries, and a back onto one goes past it |
| `overlay/src/components/mobile/mobile.css`                                           | Every layout rule, inside one `@media (max-width: 768px)`                                                                                    |
| `overlay/src/components/mobile/newUiPhone.css`                                       | The same for the New UI: every rule starts at `[data-ui='new']`                                                                              |
| `overlay/src/components/mobile/PhoneTable.vue`                                       | Stands in for upstream's `DataTableLayout.vue` (`client-web/aliases.ts`): a list on a phone with the New UI on, else upstream's table        |
| `overlay/src/components/mobile/PhoneRows.vue`, `PhoneRow.vue`, `PhoneRowPicture.vue` | The list and its rows, drawn from upstream's own table object and cells                                                                      |
| `overlay/src/components/mobile/phoneRows.js`                                         | Which column is the name, the time or the detail of a row, by its id. A column it does not know shows as a labelled fact                     |
| `overlay/src/components/mobile/FriendsSwitch.vue`                                    | The Friends tab's switch between the list and the locations                                                                                  |
| `overlay/src/components/mobile/sheetSwipe.js`                                        | The pull down that closes a sheet                                                                                                            |
| `overlay/src/public/web-app/`, `client-web/index.html`                               | The manifest and icons, and the links to them                                                                                                |

- **Selectors.** The stylesheet finds upstream's layout through `data-slot` attributes, `#x-app` and a few layout classes (`x-dialog`, `flex-none w-77`, `data-table`, `x-container`, `friend-view__*`, `favorites-splitter`). It uses `!important` only over upstream's inline styles.
- **No service worker, on purpose.** The server installs newer client bundles itself ([Updates](architecture/updates.md#the-browser-client)), and a worker's cache would serve an old client against a newer server.

## Tests

In `overlay/src/components/mobile/__tests__/`:

- **`mobileSelectors.test.js`**: a selector that stops matching fails silently, so this checks each one against upstream's source, along with the panel order, the 768 px width, the Ctrl+B shortcut and the crumb functions. A sync that renames one fails here by name.
- **`PhoneTable.test.js`, `phoneRows.test.js`**: the lists, and that upstream's table is left alone on a wide screen or with the New UI off.
- **`sheetSwipe.test.js`**: when a pull closes a sheet and when it is a scroll.
- **`backNavigation.test.js`**: the back navigation against a fake history that pops asynchronously, as browsers do.

No automated test runs on a phone. After changing the layout, look at each page at phone width.

What stays desktop-only is in [Known limitations](known-limitations.md#the-browser-client-on-a-phone).

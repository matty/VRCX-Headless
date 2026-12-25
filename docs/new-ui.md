# The New UI: style guide and how it is built

The fork is redesigning the app page by page. **Settings > Interface > New UI** turns the redesign on for one device. It is off by default, and with it off every page is upstream's, unchanged.

This guide has two parts: what the design is, for anyone building a page, and how the switch works.

## The look in one paragraph

Near-black grey with one green. The page fills the window from the menu to the friends panel. On it, everything that happens in an instance is a **room**: one panel, headed by the world's picture, with its people or events inside. Pictures of worlds and people carry the colour; everything else stays grey, and green is a small signal.

## Colour

The values are upstream's own CSS variables with new contents (`overlay/src/newui/newui.css`), so use the Tailwind names (`bg-card`, `text-muted-foreground`, `bg-primary`) and never write a hex value in a component.

| Variable               | Dark      | Light     | Use it for                                                                 |
| ---------------------- | --------- | --------- | -------------------------------------------------------------------------- |
| `--background`         | `#0e0f10` | `#eceeee` | The page                                                                   |
| `--card`               | `#17191b` | `#ffffff` | A room, a dialog's side column                                             |
| `--popover`            | `#1c1e20` | `#ffffff` | Menus, dialogs, tooltips                                                   |
| `--room-heading`       | `#1d2022` | `#f7f8f8` | The top of a room: the world's picture, its name and its counts            |
| `--secondary`          | `#25272a` | `#dfe2e3` | Buttons and filters at rest, a row under the pointer                       |
| `--border`             | `#2d3033` | `#d0d3d4` | Every dividing line                                                        |
| `--input`              | `#3a3e42` | `#c2c6c8` | The outline of a field                                                     |
| `--foreground`         | `#f1f2f2` | `#141516` | Text                                                                       |
| `--muted-foreground`   | `#a5a9ac` | `#4e5356` | Second-level text: times, counts, labels                                   |
| `--primary`            | `#34d391` | `#08734a` | The accent: the open page, the picked filter, friends in a chart           |
| `--primary-foreground` | `#04180f` | `#ffffff` | Text on the accent                                                         |
| `--status-online`      | `#8fe04a` | `#4b8a00` | The online dot, kept yellower than the accent so the two never read as one |

- **The accent is a signal, not a fill.** It marks the open page's icon, what is unread and the main action. A picked filter or tab is filled with the text colour instead.
- **A person's accent colour wins.** Green is the accent only while Theme Colour is Default. Any other choice keeps its own accent on the new greys.
- **Midnight** keeps a true black page.
- **Contrast** is at least 4.5:1 for text on every surface above; a test checks it. Rank colours are the user's own, so the stylesheet mixes them towards the text colour where they colour a name.
- **Status** is never colour alone: a dot sits beside a name, a label or a description.

## Shape and spacing

- **Corners are 4 px** (`--radius`), 6 px on a room. Two things are round because the shape is the meaning: a status dot and a switch.
- **Lines are few.** One 1 px `border-border` line between the menu, the page and the friends panel, and between table rows. Rooms are set apart by their ground and 12 px between them. Only something that floats over the page (a menu, a dialog) has a shadow.
- **Fill the space.** A page has no maximum width, and a grid uses `auto-fill`, so a wider window shows more instead of more emptiness.
- **Inset:** 16 px at the sides of a panel, 12 px on a phone. Backgrounds and dividing lines ignore it and reach the edges.
- **Heights:** page header 56 px, filter row 48 px, table row about 40 px, a person's row 60 px. Anything you tap on a phone is at least 32 px high, 44 px for a row.
- **Widths:** a list beside the page 320 px, 256 px in a narrow window.

## Type

The app keeps the font chosen in Settings (Inter by default).

| Role                                | Size                   | Weight                       |
| ----------------------------------- | ---------------------- | ---------------------------- |
| Page title                          | 20 px (`text-xl`)      | 700, `tracking-tight`        |
| Title inside a page                 | 18 px (`text-lg`)      | 700                          |
| Name of a person or world in a list | 14 px (`text-sm`)      | 600                          |
| Body, table cells                   | 14 px, 13 px in tables | 400                          |
| Second line, times, chart labels    | 12 px (`text-xs`)      | 400, `text-muted-foreground` |

Use `tabular-nums` for times and counts, so a running timer does not shift. Write labels in sentence case, never in capitals.

## Patterns

- **Page header** (`PageHeader.vue`): title, one muted fact, and the page's controls at the right. Every page starts with it, with a world picture, or, like Friends Locations, with its own row of controls.
- **World picture** (`WorldCover.vue`): fills its box edge to edge. It loads a world this client has not seen only when it scrolls into view, because VRChat limits requests.
- **Room:** the world's picture flush in the heading's corner (128 × 88 px, 84 × 64 on a phone), its name and who may join beside it, counts at the right; people or events below. What the heading says is not repeated on each card.
- **Menu:** the single pages first, then each folder as a heading over its pages (`menu.js`; what is folded is kept per device). A number sits at the right of a page only when it answers a question at a glance: friends online, people in your instance, unread notifications. Only unread is in the accent.
- **Picked item:** a filter or tab is filled with the text colour. The open page in the menu, and a picked row in a list, have a quiet ground.
- **Filters:** a `ToggleGroup` with every choice visible, before a dropdown.
- **People:** square picture with a status dot, name, one line of detail. Someone who has left is faded.
- **Empty states** say what would fill the page or how to undo the filter, in one sentence.
- **Avoid:** gradients, glows, blurred glass, emoji as icons, cards inside cards, and a caption that repeats what the control already says. Icons are Lucide, 16 px, with a label or an `aria-label`.

## Accessibility

- Something you click is a `<button>` or a link, with a name a screen reader can read. A picture beside its own name has `alt=""`.
- Everything works from the keyboard, and the focus ring stays.
- Check each page at 390 px wide, in dark and in light.

## How it is built

| File                                      | What it does                                                                                                                                                                                                                                                                                              |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `overlay/src/newui/newUi.js`              | The switch. Kept in this device's `localStorage`, read before the first paint, and set as `<html data-ui="new">`                                                                                                                                                                                          |
| `overlay/src/newui/newui.css`             | The variables above and the few rules that reshape upstream's components, all under `[data-ui='new']`                                                                                                                                                                                                     |
| `overlay/src/newui/routes.js`             | `NEW_UI_PAGES`: the pages that have a rebuilt version, loaded the first time one is opened. `FRAMED_PAGES`: upstream's pages shown under the page header (`views/FramedPage.vue`)                                                                                                                         |
| `overlay/src/newui/views/`, `components/` | The rebuilt pages and their parts                                                                                                                                                                                                                                                                         |
| `patches/fork-hooks/new-ui-*.patch`       | The only edits to upstream: the router passes its routes through `withNewUi`, the Interface tab shows the switch, and Friends Locations and the Game Log show a world's picture beside an instance, and the left menu takes its order, numbers and top panel from `menu.js` and the `Nav*.vue` components |

The choice stays on the device on purpose: trying the design on a phone must not change the desktop, and nothing has to change on the server.

### Changing a page

**Keep what the page does; change how it looks.** Start from upstream's own page, framed, and restyle it in `newui.css` under `[data-new-ui-page='<route name>']`: every tab, setting and menu then stays, and so do upstream's later fixes. Where a page needs something a stylesheet cannot add, use a one-line hook that renders nothing with the switch off, as `InstanceHeadingPicture.vue` does. Rebuild a page only when the design cannot be reached that way, and then list upstream's controls first and check that each one is still there.

To rebuild one:

1. Add `overlay/src/newui/views/New<Page>.vue`, and move its route name from `FRAMED_PAGES` to `NEW_UI_PAGES`. A page that only needs its spacing changed stays framed: style it in `newui.css` under `[data-new-ui-page='<route name>']`, and add each class you target to `newUiTheme.test.js`.
2. Use the same stores and coordinators as upstream's page. Where a part of upstream's page is good as it is, render that part or the whole page inside yours, as `NewFeed.vue` does with class `new-ui-fill`. Don't copy it: a copy misses upstream's fixes.
3. Put sorting and grouping in a plain `.js` file with a test.
4. Put strings in `overlay/src/localization/fork/en.json` under `new_ui`.
5. Look at it with the switch on and off, dark and light, wide and at 390 px.

### Where it stands

| Surface                                         | State                                                                                                                                                                                                                 |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feed                                            | Rebuilt: where friends are now, above upstream's table                                                                                                                                                                |
| Friends Locations                               | Upstream's page, with every tab, setting and menu, restyled: a room per instance with its friends in it                                                                                                               |
| The left menu                                   | Upstream's menu, with its order, hidden pages, pins and right-click menus: the instance you are in at the top, numbers beside three pages, folders as headings under the single pages, and a row of icons at the foot |
| Game Log                                        | Upstream's page restyled: a room per visit, folded from its heading. The table view is upstream's                                                                                                                     |
| Current Instance                                | Upstream's card restyled as one large room                                                                                                                                                                            |
| Tools, Settings, Explore Instances, Player List | Framed, and laid out again by the stylesheet: edge-to-edge tiles, settings in columns, a world band above the table                                                                                                   |
| User, world, group and avatar dialogs           | Upstream's parts, laid out again by the stylesheet: a side column and a page that meet at a line                                                                                                                      |
| Favorites, the friends panel                    | Upstream's layout with full-width rows; the open favourites group has a quiet ground                                                                                                                                  |
| Every other page                                | Framed: the page header above upstream's layout                                                                                                                                                                       |
| Dashboards                                      | New colours and shape only: a dashboard is the panels a person picked                                                                                                                                                 |

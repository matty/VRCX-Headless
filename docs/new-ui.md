# The New UI: style guide and how it is built

The fork has a redesign of the whole app. **Settings > Interface > New UI** turns the redesign on for one device. A new install of the desktop app starts with it on; everywhere else it is off until you turn it on. With it off every page is upstream's, unchanged.

This guide has two parts: what the design is ([colour](#colour), [shape](#shape-and-spacing), [type](#type), [patterns](#patterns), [accessibility](#accessibility)), and [how it is built](#how-it-is-built), with the steps for changing a page.

## The look in one paragraph

Near-black, neutral grey, with no hue of its own. The page fills the window from the menu to the friends panel. On it, everything that happens in an instance is a **room**: one panel, headed by the world's picture, with its people or events inside. A table, a group of settings, a tool or a favourite is a panel of the same kind. Pictures of worlds and people carry the colour; everything else stays grey, and the accent, white on dark and black on light until a person picks a colour, is a small signal.

## Colour

The values are upstream's own CSS variables with new contents (`overlay/src/newui/newui.css`), so use the Tailwind names (`bg-card`, `text-muted-foreground`, `bg-primary`) and never write a hex value in a component.

| Variable               | Dark      | Light     | Use it for                                                                       |
| ---------------------- | --------- | --------- | -------------------------------------------------------------------------------- |
| `--background`         | `#141414` | `#f3f3f3` | The page                                                                         |
| `--sidebar`            | `#080808` | `#e0e0e0` | The menu, the friends panel and the status bar                                   |
| `--card`               | `#1e1e1e` | `#ffffff` | A room or any other panel                                                        |
| `--popover`            | `#232323` | `#ffffff` | Menus, dialogs, tooltips                                                         |
| `--room-heading`       | `#252525` | `#f8f8f8` | The top of a room: the world's picture, its name and its counts                  |
| `--secondary`          | `#2c2c2c` | `#e2e2e2` | Secondary buttons, a row under the pointer                                       |
| `--border`             | `#353535` | `#d3d3d3` | The few dividing lines                                                           |
| `--input`              | `#434343` | `#c6c6c6` | The outline of a checkbox                                                        |
| `--foreground`         | `#f2f2f2` | `#151515` | Text                                                                             |
| `--muted-foreground`   | `#a9a9a9` | `#535353` | Second-level text: times, counts, labels                                         |
| `--primary`            | `#f2f2f2` | `#151515` | The accent: the open page's icon, unread counts, the main button                 |
| `--primary-foreground` | `#151515` | `#ffffff` | Text on the accent                                                               |
| `--status-online`      | `#8fe04a` | `#4b8a00` | The online dot, kept yellower than the green accent so the two never read as one |

- **The accent is a signal, not a fill.** It marks the open page's icon, what is unread and the main action. A picked filter or tab is filled with the text colour instead.
- **The accent is the person's to pick**, in Settings > Interface or in the menu under Manage: eight named colours, which are upstream's Theme Colour setting with shades of our own, or a custom one kept on the device. `accent.js` moves a colour that could not be read on a theme just far enough, so use `--primary` with `--primary-foreground` and never assume a colour. The default, Mono, has none.
- **Greys are neutral**: red, green and blue are equal in each. A test checks it.
- **Midnight** is for a screen whose black pixels are off. The menu, the friends panel, the status bar and the window's bar are `#000000`; the page is too when _Flush_, and `#080808` when _Raised_. Over them the surfaces are small, even steps of grey: a panel `#111111`, a room's heading `#191919`, a menu `#1b1b1b`, a row under the pointer `#222222`. A dialog and a side panel start a step up, at `#0e0e0e`, because dimming a black page does not set them apart from it. Its red is the dark theme's, as upstream's Midnight has one too dark to read as text.
- The table is the default page style's; _Flush_ changes a few of the dark ones.
- **Contrast** is at least 4.5:1 for text on every surface above; a test checks it. Rank colours are the user's own, so the stylesheet mixes them towards the text colour where they colour a name.
- **Status** is never colour alone: a dot sits beside a name, a label or a description.

## Shape and spacing

- **Corners are 4 px** (`--radius`), 6 px on a room or a panel. What floats, a menu or a popover, has 12 px. Four things are round because the shape is the meaning: a status dot, a switch, a slider's knob and a radio button. A person's picture is round too while it wears a VRChat icon frame, which is drawn around a circle.
- **Ground, not lines.** Panels are set apart by their ground and 12 px between them; so are the page and the frame of menu, friends panel and status bar around it. Table rows have nothing between them. A line is for two jobs: between the rows of a settings panel, where it ties a control at the right to its name at the left, and, fainter, under the heading of a section in a menu. Only something that floats over the page (a menu, a dialog) has an outline. Midnight's flush page is the one exception (below).
- **The page style is the person's to pick**, in Settings > Interface, and kept on the device (`pageStyle.js`). _Raised_, the default, is a panel with 8 px corners and a gap around it, on a darker frame. _Flush_ runs from panel to panel, and in dark the frame is the lighter of the two. Midnight's frame is black in both, so there a flush page has a hairline at each side instead. A phone shows one panel at a time and has neither.
- **Fill the space.** A page has no maximum width, and a grid uses `auto-fill`, so a wider window shows more instead of more emptiness. Settings stops at 1000 px, past which a switch is too far from its name.
- **Inset:** 16 px at the sides of a panel, 12 px on a phone. A panel's ground starts at the inset.
- **One line, one edge.** What stands in a column starts at one x, and what stands in a row shares one centre: a menu's icons and labels, a heading and the cells under it, a dialog's title and its close button. Upstream's margins often break this by a few pixels; the rules that put it right are the last section of `newui.css`, by area. Text that does not fit ends in an ellipsis, and nothing runs out of a phone's screen.
- **Heights:** page header 48 px, filter row 48 px, table row about 40 px, a person's row 60 px. Anything you tap on a phone is at least 32 px high, 44 px for a row.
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
- **Menu:** the single pages first, then each folder as a heading, with a faint line under it, over its pages (`menu.js`; what is folded is kept per device). A number sits at the right of a page only when it answers a question at a glance: friends online, people in your instance, unread notifications. Only unread is in the accent.
- **Picked item:** a filter or tab is filled with the text colour. The open page in the menu, and a picked row in a list, have a quiet ground. Rows of such a list are 4 px apart, so two grounds never touch.
- **Table:** a panel with a quieter heading row and no lines; the row under the pointer has a ground. What kind of row it is, is a muted word, not a badge.
- **Table widths:** a column stops at the width its heading needs (`src/lib/table/readableColumns.js`). A table wider than the page scrolls sideways; what an empty one says stays in the middle of what is in view.
- **Notification Center:** what needs an answer is a card with labelled buttons, an invite's under its world's picture (`notificationWords.js` decides which). Everything else is a plain row that says what happened in words; deleting it shows under the pointer.
- **Pop-up notifications** (`NotificationStack.vue`, in place of upstream's toaster): a card of at most 440 px where the toast asks to be, the top centre by default. The ring around its close button is the time it has left. Under the pointer, with the keyboard on it (Alt+T goes there) or after a tap, all time stops and the card opens: what is known about it, and what can be done. It has at least 2 seconds left afterwards. What arrives meanwhile goes below, so nothing moves under the pointer. At most three show; the rest wait with their time stopped. The same message again is counted on the card it has. Work that is still going on has no ring, and its card becomes the outcome. A quick confirmation stays 3 seconds, an error 12, anything else 6, unless the call says otherwise. A call site raises a vue-sonner toast as always: `notificationDetails.js` takes its text apart, and `useNotificationDetails.js` is where a card gets facts and buttons of its own.
- **Boops** (`BoopStage.vue`): the emoji flies out of the sender's picture in the friends panel, or grows in the middle if the panel does not show it, squashes with one ring, plays its frames once through, and lands as the picture of a pop-up card with a _Boop back_ button, which opens VRChat's own boop dialog. More from the same friend are counted on that card. It plays by itself only while the app has the focus, which Settings > Notifications can change per device (`boopMode.js`), and never with the status Do Not Disturb. One that did not play stays unread in the notifications, where its _Play_ button flies it out and back; it never plays by itself later. Uploaded and inventory emoji are VRChat's own sheets of frames; it publishes no pictures of its default ones, so a character stands in (`boopEmoji.js`). It takes no clicks, and with reduced motion the card just appears.
- **Pop-ups** (menus, right-click menus, lists to choose from, popovers, hover cards): 12 px corners, a thin edge and a soft shadow. Rows are 34 px with 7 px corners, 6 px in from the edge, and have a ground under the pointer or the arrow keys, which add a ring. Groups are 8 px apart, without a line between them; a label is small and muted, with a faint line under it; what is chosen has a check at the right. A row that deletes something is muted until it is pointed at, then red. A tooltip is a small one, with 8 px corners and no arrow.
- **Fields, lists and secondary buttons:** a tint of what they stand on, without an outline. One that cannot be used fades.
- **Settings:** the sections in a list at the left under a search, the open one's groups in a single column: a heading, then a panel with one row per setting, its name at the left and its control at the right.
- **Profile:** who someone is stays in a card down the side while the tabs change beside it: banner, picture, name, status, labels, badges, one labelled button for what you would most likely do (`profileAction.js`), for an online friend a small one that goes the other way (below), the star and the menu, then the bio, the group and the avatar. The card scrolls by itself. The open tab has a line under it. Under Info: the instance over its world's picture, VRCX's figures in a panel each, the note and the memo, then the account. The colours a person gave their profile's headings and buttons are not used. Every label is upstream's.
- **Invite buttons of a profile** (`useQuickInvites.js`): for an online friend, one button goes to them (Join, or Request Invite if you cannot get in) and one brings them to you (Send invite, while you are in an instance). The likeliest is filled; it is Send invite when they asked for one in the last hour. They act at once, without a dialog, and then say "Requested" or "Invited" for five minutes. In the browser with the game closed, Join opens upstream's launch dialog instead. The friends panel has no such buttons, so that it stays calm: its right-click menu has the same actions.
- **Dialogs:** a side column with the picture and the facts, beside a page of panels. What is behind is dimmed. A close button stands at the right, level with the tabs.
- **Filters:** a `ToggleGroup` with every choice visible, before a dropdown.
- **While you were away** (`AwayCard.vue`): the first row of the friends panel, folded until it is clicked, with a cross to dismiss it. It never opens, sounds or takes the focus by itself. [How it knows what happened](architecture/away-summary.md).
- **People:** square picture with a status dot, name, one line of detail. The dot stands in a round gap cut out of the picture, so a ring (active, but not in the game) never has the picture behind it. Someone who has left is faded.
- **Empty states** say what would fill the page or how to undo the filter, in one sentence.
- **Avoid:** gradients (but for the fade that keeps words readable over a world's picture), glows, blurred glass, emoji as icons, cards inside cards, and a caption that repeats what the control already says. Icons are Lucide, 16 px, with a label or an `aria-label`.

**The window.** On the desktop client the window has no system title bar. `src-electron/windowFrame.js` draws one in each page the window loads, 36 px in the menu's colour (near black, `--window-bar`, when a dark page is _Flush_, whose menu is lighter, and black in Midnight), with its own minimise, maximise and close buttons: thin icons, a tint under the pointer, red for close. Their straight lines are borders, which stay sharp at any zoom, unlike an SVG's. What fills the window's height (a side panel, the full-screen image) starts below the bar. A window's frame is fixed when it is created, so turning the New UI on or off changes it at the next start.

**The connection screens.** What is shown before the app has loaded always has the New UI's look, with the switch on or off, as no setting has been read yet: the desktop client's first question (this computer or a server), server list, address, code and first set-up (`client-desktop/setup.html`), its progress page while data moves (`client-desktop/transfer.html`), and the browser client's sign-in (`client-web/index.html`). They are dark or light as the system is, have no accent colour, and each keeps its own copy of the colours, which `setupScreen.test.js` holds to the table above. So does the screen that asks for an update when the app and its server are different versions (`client-desktop/shims/version-mismatch-card.ts`). It can also come over the running app, and is then dark or light as the app is.

**The tray menu.** On Windows, `src-electron/trayMenu.js` opens the tray icon's menu as a small window of its own (`client-desktop/tray-menu.html`), drawn like a menu in the app and in the colours the page has at that moment, with the New UI on or off. Linux and macOS draw tray menus themselves, so there the same entries take the desktop's look. What is in it is `src/composables/useTrayMenu.js`; add an entry there, with an id and what picking it does. A group marked `taskbar`, which is only "Go to", is in the taskbar button's right-click menu on Windows as well (`src-electron/taskbarMenu.js`), which Windows draws, without counts.

**Switches.** A 14 px knob in a 36 by 20 px track. On, the track is the accent, darkened if need be so that the white knob shows; off, both are grey.

## Accessibility

- Something you click is a `<button>` or a link, with a name a screen reader can read. A picture beside its own name has `alt=""`.
- Everything works from the keyboard, and the focus ring stays.
- Check each page at 390 px wide, in dark and in light.

## How it is built

| File                                                             | What it does                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `overlay/src/newui/newUi.js`                                     | The switch. Kept in this device's `localStorage`, read before the first paint, and set as `<html data-ui="new">`                                                                                                                                                                                                                                          |
| `overlay/src/newui/newui.css`                                    | The variables above and the rules that reshape upstream's components, all under `[data-ui='new']`                                                                                                                                                                                                                                                         |
| `overlay/src/newui/routes.js`                                    | `NEW_UI_PAGES`: the pages that have a rebuilt version, loaded the first time one is opened. `FRAMED_PAGES`: upstream's pages shown under the page header (`views/FramedPage.vue`)                                                                                                                                                                         |
| `overlay/src/newui/panels.js`                                    | Puts the pages a dashboard shows in the same frame, without the header                                                                                                                                                                                                                                                                                    |
| `overlay/src/newui/views/`, `components/`                        | The rebuilt pages and their parts                                                                                                                                                                                                                                                                                                                         |
| `overlay/src/newui/pageStyle.js`                                 | The page style, raised or flush, set as `<html data-new-ui-page-style>`                                                                                                                                                                                                                                                                                   |
| `overlay/src/newui/accent.js`                                    | The accent colour: the named ones, the custom one, and the shade of each that can be read                                                                                                                                                                                                                                                                 |
| `overlay/src/newui/notificationStack.js`                         | Which pop-up notifications are up, how long each has left and which are the same one again                                                                                                                                                                                                                                                                |
| `overlay/src/components/mobile/newUiPhone.css`, `PhoneTable.vue` | The New UI on a phone ([Phone layout](phone-layout.md#with-the-new-ui-on))                                                                                                                                                                                                                                                                                |
| `patches/fork-hooks/new-ui-*.patch`                              | The only edits to upstream, a patch for each: the switch (the router and Settings), the world pictures of rooms, the left menu, the accent colour, the close button of the profile dialogs, the profile's bio in its card and its main button, the window's own title bar, the headings of the friends panel, the pop-up notifications, and playing boops |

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

Every page has the new look. All but the Feed are upstream's own, restyled, with every control they had.

| Surface                                             | What is different                                                                                                                                                                         |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feed                                                | Rebuilt: a header with how many friends are online, above upstream's table                                                                                                                |
| Signing in to VRChat                                | Upstream's page as a panel, with its legal text under it. The desktop client's local mode adds a way to a server at the top right (`NewLogin.vue`)                                        |
| Friends Locations                                   | A room per instance with its friends in it                                                                                                                                                |
| Game Log                                            | Visits down a timeline under a heading per day, the latest unfolded; the table view is a table like the others                                                                            |
| Current Instance, Player List                       | The world as the heading of a large room, then everyone in it                                                                                                                             |
| The left menu                                       | Numbers beside three pages, folders as headings under the single pages, and at the foot Manage with a row of icons. Manage opens a panel with the theme, accent and table density in it   |
| The friends panel                                   | Headings in sentence case with their count beside them, rows from edge to edge. When favourites are split by group, each group is a light label with a rule under one "Favorites" heading |
| Friend Log, Friend List, Moderation, Notification   | The table                                                                                                                                                                                 |
| Favorites                                           | A quiet list of groups, one row each, beside panels                                                                                                                                       |
| Explore Instances, My Avatars, Tools                | Panels in a grid that fills the width                                                                                                                                                     |
| Recap                                               | Its panels in a grid, under the page's own header with the way back to Tools                                                                                                              |
| Event Timeline                                      | The timeline fills the page, under the page's own header with the way back to Tools                                                                                                       |
| Settings                                            | Sections in a list, one column of panels                                                                                                                                                  |
| Charts, Inventory, Screenshots, Marketplace, Search | The shared parts only: header, tabs, fields, colours. A chart's own colours are upstream's                                                                                                |
| User dialog                                         | A card about the person at the left, as on a VRChat profile, and quiet tabs beside it                                                                                                     |
| World, group and avatar dialogs                     | A side column and a page of panels                                                                                                                                                        |
| Pop-up notifications                                | Cards with a countdown that wait while they are read and open to show details and buttons                                                                                                 |
| Dashboards                                          | Panels 12 px apart, a gap that is dragged to resize them. A page in a panel looks as on its own route, and a widget is one panel. One column on a phone                                   |
| Other dialogs                                       | The shared parts only                                                                                                                                                                     |

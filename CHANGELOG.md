# Changelog

Fork-only changes, newest first. Upstream VRCX changes are not listed here.

## v20261114.36.2 (2026-12-31)

No server changes: this release is client-only and needs no redeploy.

### Client-only changes

- Play boops over the page, and from the notifications ([#160](https://github.com/matty/VRCX-Headless/pull/160)) by [@matty](https://github.com/matty)

## v20261114.36.1 (2026-12-30)

No server changes: this release is client-only and needs no redeploy.

### Client-only changes

- Show a getting-ready screen while the year recap loads ([#158](https://github.com/matty/VRCX-Headless/pull/158)) by [@matty](https://github.com/matty)

## v20261114.36.0 (2026-12-29)

The server container must be redeployed for this release.

### Requires a server redeploy

- Back up the server's database on a schedule set in Settings ([#156](https://github.com/matty/VRCX-Headless/pull/156)) by [@matty](https://github.com/matty)
- Show what friends did while you were away ([#157](https://github.com/matty/VRCX-Headless/pull/157)) by [@matty](https://github.com/matty)

### Client-only changes

- Give the version-mismatch screen the New UI's look ([#154](https://github.com/matty/VRCX-Headless/pull/154)) by [@matty](https://github.com/matty)

## v20261114.35.0 (2026-12-29)

The server container must be redeployed for this release.

### Requires a server redeploy

- Make the server's log show what is happening and why things fail ([#151](https://github.com/matty/VRCX-Headless/pull/151)) by [@matty](https://github.com/matty)

### Client-only changes

- Ask a new desktop install where VRCX runs ([#152](https://github.com/matty/VRCX-Headless/pull/152)) by [@matty](https://github.com/matty)

## v20261114.34.0 (2026-12-28)

The server container must be redeployed for this release.

### Requires a server redeploy

- Ask for the desktop update whenever the server becomes newer ([#144](https://github.com/matty/VRCX-Headless/pull/144)) by [@matty](https://github.com/matty)
- Run the server without Docker: on this PC, Windows, Linux or a Raspberry Pi ([#146](https://github.com/matty/VRCX-Headless/pull/146)) by [@matty](https://github.com/matty)

### Client-only changes

- Make the New UI easy to use on a phone ([#150](https://github.com/matty/VRCX-Headless/pull/150)) by [@matty](https://github.com/matty)

## v20261114.33.0 (2026-12-27)

The server container must be redeployed for this release.

### Requires a server redeploy

- Fix friends drawn over each other in the friends panel ([#139](https://github.com/matty/VRCX-Headless/pull/139)) by [@matty](https://github.com/matty)

### Client-only changes

- Event Timeline as a dashboard widget ([#140](https://github.com/matty/VRCX-Headless/pull/140)) by [@GNimrodG](https://github.com/GNimrodG)
- Make the status dots of active friends readable in the new UI ([#141](https://github.com/matty/VRCX-Headless/pull/141)) by [@matty](https://github.com/matty)

## v20261114.32.0 (2026-12-27)

The server container must be redeployed for this release.

### Requires a server redeploy

- Update the server from Settings, and allow an unverified webhook certificate ([#138](https://github.com/matty/VRCX-Headless/pull/138)) by [@matty](https://github.com/matty)

### Client-only changes

- Redesign the desktop start-up splash ([#136](https://github.com/matty/VRCX-Headless/pull/136)) by [@matty](https://github.com/matty)

## v20261114.31.0 (2026-12-27)

The server container must be redeployed for this release.

### Requires a server redeploy

- Cut CI time on pull requests, and start a logged-out server at once ([#124](https://github.com/matty/VRCX-Headless/pull/124)) by [@matty](https://github.com/matty)
- Restructure the README and the docs ([#126](https://github.com/matty/VRCX-Headless/pull/126)) by [@matty](https://github.com/matty)
- Update dependencies with known security holes ([#128](https://github.com/matty/VRCX-Headless/pull/128)) by [@matty](https://github.com/matty)
- Fix fifteen bugs in the desktop client, caches, resync and New UI ([#129](https://github.com/matty/VRCX-Headless/pull/129)) by [@matty](https://github.com/matty)
- Invite, join or request an invite in one click, from any device ([#134](https://github.com/matty/VRCX-Headless/pull/134)) by [@matty](https://github.com/matty)
- Add an Event Timeline page for group events ([#123](https://github.com/matty/VRCX-Headless/pull/123)) by [@GNimrodG](https://github.com/GNimrodG)

### Client-only changes

- Keep a table heading in line while it is dragged (New UI) ([#132](https://github.com/matty/VRCX-Headless/pull/132)) by [@matty](https://github.com/matty)

## v20261114.30.0 (2026-12-26)

The server container must be redeployed for this release.

### Requires a server redeploy

- Fix the Windows taskbar menu signing the app out, and the tray menu flickering ([#120](https://github.com/matty/VRCX-Headless/pull/120)) by [@matty](https://github.com/matty)
- Fix five bugs in sign-in, updates, the desktop outbox and server switching (#122) (38e08e0)

### Client-only changes

- Speed up Favorite Worlds and Charts, and record skipped upstream changes ([#118](https://github.com/matty/VRCX-Headless/pull/118)) by [@matty](https://github.com/matty)
- Underline the section headings of menus in the New UI ([#121](https://github.com/matty/VRCX-Headless/pull/121)) by [@matty](https://github.com/matty)

## v20261114.29.0 (2026-12-26)

The server container must be redeployed for this release.

### Requires a server redeploy

- Bring back missing buttons in the invite dialog and icons in the VR overlay ([#104](https://github.com/matty/VRCX-Headless/pull/104)) by [@matty](https://github.com/matty)
- Show one notification for a failed request, not two ([#103](https://github.com/matty/VRCX-Headless/pull/103)) by [@matty](https://github.com/matty)
- Return to sign-in when the server no longer knows the session ([#108](https://github.com/matty/VRCX-Headless/pull/108)) by [@matty](https://github.com/matty)
- Cut the external API and unused CI, and let the operating system hold the database lock ([#107](https://github.com/matty/VRCX-Headless/pull/107)) by [@matty](https://github.com/matty)
- Give the sign-in, connection and transfer screens the New UI's look ([#109](https://github.com/matty/VRCX-Headless/pull/109)) by [@matty](https://github.com/matty)
- Let the container update its own server, and update it from the out-of-date screen ([#110](https://github.com/matty/VRCX-Headless/pull/110)) by [@matty](https://github.com/matty)
- Make the desktop app quicker with many friends and a long history ([#115](https://github.com/matty/VRCX-Headless/pull/115)) by [@matty](https://github.com/matty)
- Play a recap of the year when a new one starts ([#114](https://github.com/matty/VRCX-Headless/pull/114)) by [@matty](https://github.com/matty)
- Add a search to Settings ([#116](https://github.com/matty/VRCX-Headless/pull/116)) by [@matty](https://github.com/matty)
- Make the desktop's update section clearer and easier to use ([#117](https://github.com/matty/VRCX-Headless/pull/117)) by [@matty](https://github.com/matty)

### Client-only changes

- Line up the tops of the menu, page and friends panel in the New UI ([#106](https://github.com/matty/VRCX-Headless/pull/106)) by [@matty](https://github.com/matty)
- Shorten the long answer buttons in the Notification Center ([#112](https://github.com/matty/VRCX-Headless/pull/112)) by [@matty](https://github.com/matty)

## v20261114.28.0 (2026-12-26)

The server container must be redeployed for this release.

### Requires a server redeploy

- Bring back the old app icon, and fix the tray menu's delay, position and double flash on Windows ([#101](https://github.com/matty/VRCX-Headless/pull/101)) by [@matty](https://github.com/matty)

## v20261114.27.0 (2026-12-26)

The server container must be redeployed for this release.

### Requires a server redeploy

- Start faster, use less memory, and answer history reads in milliseconds ([#84](https://github.com/matty/VRCX-Headless/pull/84)) by [@matty](https://github.com/matty)
- Redraw the app icon, add a dark one and fill the tray and taskbar menus ([#95](https://github.com/matty/VRCX-Headless/pull/95)) by [@matty](https://github.com/matty)
- Add a Recap page for a week, month or year in VRChat ([#94](https://github.com/matty/VRCX-Headless/pull/94)) by [@matty](https://github.com/matty)
- Stop pop-up notifications showing twice, and redraw them for the New UI ([#98](https://github.com/matty/VRCX-Headless/pull/98)) by [@matty](https://github.com/matty)
- Count two rare cases in the Recap right ([#99](https://github.com/matty/VRCX-Headless/pull/99)) by [@matty](https://github.com/matty)
- Show the instance queue in a banner, with Join and a countdown when your place is ready ([#97](https://github.com/matty/VRCX-Headless/pull/97)) by [@matty](https://github.com/matty)
- Let a desktop go back to local mode with the server's data ([#96](https://github.com/matty/VRCX-Headless/pull/96)) by [@matty](https://github.com/matty)

### Client-only changes

- Line up the New UI's menus, pages and dialogs ([#90](https://github.com/matty/VRCX-Headless/pull/90)) by [@matty](https://github.com/matty)
- Open Friends Locations without the delay ([#91](https://github.com/matty/VRCX-Headless/pull/91)) by [@matty](https://github.com/matty)

## v20261114.26.2 (2026-12-26)

No server changes: this release is client-only and needs no redeploy.

### Client-only changes

- Redesign the New UI's profile, Game Log, notifications and menus ([#87](https://github.com/matty/VRCX-Headless/pull/87)) by [@matty](https://github.com/matty)

## v20261114.26.1 (2026-12-25)

No server changes: this release is client-only and needs no redeploy.

### Client-only changes

- Fix the desktop app failing at every start ([#85](https://github.com/matty/VRCX-Headless/pull/85)) by [@matty](https://github.com/matty)

## v20261114.26.0 (2026-12-25)

The server container must be redeployed for this release.

### Requires a server redeploy

- Tell people when their server needs an update, and let the app update it ([#83](https://github.com/matty/VRCX-Headless/pull/83)) by [@matty](https://github.com/matty)

### Client-only changes

- New UI: own window title bar, dialog close button, switches and headings; fix the desktop API keys dialog ([#81](https://github.com/matty/VRCX-Headless/pull/81)) by [@matty](https://github.com/matty)

## v20261114.25.0 (2026-12-25)

The server container must be redeployed for this release.

### Requires a server redeploy

- Redesign default accent as neutral grey instead of green ([#77](https://github.com/matty/VRCX-Headless/pull/77)) by [@matty](https://github.com/matty)
- Set the New UI's page apart from its side panels, and space its menu ([#80](https://github.com/matty/VRCX-Headless/pull/80)) by [@matty](https://github.com/matty)

## v20261114.24.0 (2026-12-25)

The server container must be redeployed for this release.

### Requires a server redeploy

- Ask to update when the desktop and its server differ, not a blank window (19506bd)
- Fix the four faults the review of the upstream merge found (947d3c8)
- Remember refused log lines by fingerprint, not by their whole text (a2952e6)
- Keep a game-log line logged again in the second the first read ended in (474ef9a)
- Publish releases from this repository, and fix the Linux desktop app ([#47](https://github.com/matty/VRCX-Headless/pull/47)) by [@matty](https://github.com/matty)
- Add the New UI, a redesign behind a per-device switch ([#76](https://github.com/matty/VRCX-Headless/pull/76)) by [@matty](https://github.com/matty)
- Fix the problems found by the wider bug check ([#74](https://github.com/matty/VRCX-Headless/pull/74)) by [@matty](https://github.com/matty)
- Keep VRCX.json private while it is saved, and update vulnerable dependencies ([#75](https://github.com/matty/VRCX-Headless/pull/75)) by [@matty](https://github.com/matty)

### Client-only changes

- Stack the update prompt's buttons, with the main action first (34570c4)

## v20261114.23.0 (2026-12-22)

The server container must be redeployed for this release.

### Requires a server redeploy

- Build the patched upstream tree outside the vrcx/ submodule ([#85](https://github.com/WentTheFox/VRCX-Headless/pull/85)) by [@WentTheFox](https://github.com/WentTheFox)
- Mark the server CLI executable (7af6445)
- Convert untyped values to text in one typed place (dc9d0bb)
- Sync upstream VRCX to d3a4de58 ([#87](https://github.com/WentTheFox/VRCX-Headless/pull/87)) by [@WentTheFox](https://github.com/WentTheFox)

## v20261114.22.0 (2026-12-21)

The server container must be redeployed for this release.

### Requires a server redeploy

- Allow overriding the "Start at startup" setting per device ([#80](https://github.com/WentTheFox/VRCX-Headless/pull/80)) by [@WentTheFox](https://github.com/WentTheFox)
- Stop relaunching VRChat after a clean quit ([#83](https://github.com/WentTheFox/VRCX-Headless/pull/83)) by [@GNimrodG](https://github.com/GNimrodG)
- File the clean-quit patch under split-seams (bead04b)

## v20261114.21.0 (2026-12-15)

The server container must be redeployed for this release.

### Requires a server redeploy

- Let clients too old for their server update themselves ([#76](https://github.com/WentTheFox/VRCX-Headless/pull/76)) by [@WentTheFox](https://github.com/WentTheFox)
- Log a deleted group as "Group deleted" ([#75](https://github.com/WentTheFox/VRCX-Headless/pull/75)) by [@WentTheFox](https://github.com/WentTheFox)

## v20261114.20.0 (2026-12-14)

The server container must be redeployed for this release.

### Requires a server redeploy

- Fix remaining review items across device channel, sync, config and phone layout (f6c8441)
- Keep Basic-auth GETs from merging with a resync's auth/user read (f932411)

## v20261114.19.0 (2026-12-14)

The server container must be redeployed for this release.

### Requires a server redeploy

- Add the test harness, contract checks and CI tooling ([#60](https://github.com/WentTheFox/VRCX-Headless/pull/60)) by [@matty](https://github.com/matty)
- Move the database onto a writer worker ([#61](https://github.com/WentTheFox/VRCX-Headless/pull/61)) by [@matty](https://github.com/matty)
- Server commits event rows, with a resumable sync stream and access checks ([#62](https://github.com/WentTheFox/VRCX-Headless/pull/62)) by [@matty](https://github.com/matty)
- Replace the desktop agent with a device channel ([#63](https://github.com/WentTheFox/VRCX-Headless/pull/63)) by [@matty](https://github.com/matty)
- Connect the clients through a shared link ([#64](https://github.com/WentTheFox/VRCX-Headless/pull/64)) by [@matty](https://github.com/matty)
- Give the browser client a phone layout ([#67](https://github.com/WentTheFox/VRCX-Headless/pull/67)) by [@matty](https://github.com/matty)
- Polish the phone layout: unread dots on the tabs, toasts and toolbars that fit ([#72](https://github.com/WentTheFox/VRCX-Headless/pull/72)) by [@matty](https://github.com/matty)
- Cap a device batch by size, so a replay of long lines cannot wedge the sender (d4b7fb4)

### Client-only changes

- Fit the sign-in page on a phone, and start without a speech API ([#66](https://github.com/WentTheFox/VRCX-Headless/pull/66)) by [@matty](https://github.com/matty)
- Wrap the table pages' toolbars on a phone ([#69](https://github.com/WentTheFox/VRCX-Headless/pull/69)) by [@matty](https://github.com/matty)
- Make the phone's back gesture follow the browser's history, and test the phone shell (7cde08c)

## v20261114.18.0 (2026-12-09)

The server container must be redeployed for this release.

### Requires a server redeploy

- Say in the dialogs when a group, world or avatar is a stored copy ([#52](https://github.com/WentTheFox/VRCX-Headless/pull/52)) by [@GNimrodG](https://github.com/GNimrodG)
- Log out of a server without removing it (a3b2d8f)
- Convert the fork's own code to TypeScript (3aaee29)

## v20261114.17.0 (2026-12-09)

The server container must be redeployed for this release.

### Requires a server redeploy

- Stop the unhandled-rejection toast from repeating API errors ([#43](https://github.com/WentTheFox/VRCX-Headless/pull/43)) by [@GNimrodG](https://github.com/GNimrodG)
- Add a Toasts tab to the Notification Center (629b6ce)
- Mark $throw errors and stop failed GETs rejecting unhandled (a71bcc0)
- Open deleted groups from their last stored copy (853c813)
- Backfill the entity cache from history, and keep stored copies forever (0631919)
- Clear the previous entity when a group, world or avatar dialog opens ([#45](https://github.com/WentTheFox/VRCX-Headless/pull/45)) by [@GNimrodG](https://github.com/GNimrodG)
- Keep the shown entity on refresh, and guard bundle lookups while loading (1f1481f)
- Show upstream VRCX's changelog again, and announce unseen releases on start (9a2830e)
- Replay only state setters to a newly attached desktop agent (5e8101a)
- Refuse server-only database methods over RPC, and clamp row limits (a194352)
- Close client streams with 1012 when the server shuts down (39a464b)
- Give the server an inert window.electron (4e21ab5)
- Install the server image's dependencies from the lockfile (9c03213)
- Keep oxfmt off upstream code, and format the fork's own files (3b3a53f)
- Revert formatting-only edits to upstream files (2d5c559)
- Check the fork's formatting inside upstream paths, without touching upstream's (f39fe89)
- Fix the two CI failures from the lint and format commits (e20e08a)
- Enforce coverage floors in CI: overall per suite, higher for changed lines (7839ac8)
- Move the fork's English strings out of upstream's en.json (fca058b)
- Move the fork updater out of the VRCX updater store (ecd9eb1)
- Move the game-log notification source out of the notification store (1cd639f)
- Move the fork's client globals out of interopApi.js (ceb63da)
- AGENTS.md: cut history and noise, fix stale statements (a45f568)
- C# format job: check only the files the fork touched (7160ef4)
- Upstream VRCX as a submodule, fork edits as a labelled patch queue ([#47](https://github.com/WentTheFox/VRCX-Headless/pull/47)) by [@WentTheFox](https://github.com/WentTheFox)
- Add optional sign-in with an OpenID Connect provider, replacing TOTP (c12c41c)
- Format the provider sign-in code with oxfmt (73f5e36)
- Desktop client: local mode by default, headless mode opt-in with a one-time database move (2f0a8ab)
- Add local git hooks that run CI's checks before commit and push (4656446)
- Fix the server image build: make `prepare` a no-op without the hooks script (4697a2e)
- Let the move to a server sign in through an identity provider (050d8b2)
- Stop requiring the desktop bundle to be free of native SQLite (1b7d9db)

### Client-only changes

- Reconnect the web client's stream after it closes (deb7386)
- Move the fork's main-process code out of src-electron/main.js (6126924)
- Re-export the opt-in patch after the rebase; note the OIDC limitation (35072cc)
- Package ws and the move page in desktop builds (35be28d)

## v20261114.16.0 (2026-12-08)

The server container must be redeployed for this release.

### Requires a server redeploy

- Keep other callers' statements out of an open transaction in the SQLite time-slicer ([#37](https://github.com/WentTheFox/VRCX-Headless/pull/37)) by [@matty](https://github.com/matty)
- Shut down when the write lock is lost, and refresh it from a worker thread ([#38](https://github.com/WentTheFox/VRCX-Headless/pull/38)) by [@matty](https://github.com/matty)
- Relay a settings write with its decoded value, not its RPC wire encoding ([#39](https://github.com/WentTheFox/VRCX-Headless/pull/39)) by [@matty](https://github.com/matty)
- Share the batched cache writer and the updater's version comparison ([#40](https://github.com/WentTheFox/VRCX-Headless/pull/40)) by [@matty](https://github.com/matty)
- Count whole sessions in the Activity heatmap and overlap ([#41](https://github.com/WentTheFox/VRCX-Headless/pull/41)) by [@GNimrodG](https://github.com/GNimrodG)
- Leave an undefined value out of a relayed settings write (75f2fd7)
- Name users in a failed public_user_cache write's warning again (7c454d6)
- Scope transaction ownership to the database call that began it (d94f0f2)
- Fence the database when the write lock is lost, and stop the heartbeat cleanly (a18dcdd)
- Keep the 8 h cap for guessed session lengths, and rebuild old activity caches (198ea70)
- Keep upstream's 24 h for the still-running last game-log row (4009c74)

## v20261114.15.0 (2026-12-07)

The server container must be redeployed for this release.

### Requires a server redeploy

- Accept only own keys as RPC targets and API key scopes ([#29](https://github.com/WentTheFox/VRCX-Headless/pull/29)) by [@matty](https://github.com/matty)
- Keep a startup backup from before the damage through a restart loop ([#30](https://github.com/WentTheFox/VRCX-Headless/pull/30)) by [@matty](https://github.com/matty)
- Start the polling daemon only once per process ([#31](https://github.com/WentTheFox/VRCX-Headless/pull/31)) by [@matty](https://github.com/matty)
- Match a client's feed write to the server's by caller, not by its clock ([#32](https://github.com/WentTheFox/VRCX-Headless/pull/32)) by [@matty](https://github.com/matty)
- Carry Map, Set and undefined arguments over RPC, and raise the RPC body cap ([#34](https://github.com/WentTheFox/VRCX-Headless/pull/34)) by [@matty](https://github.com/matty)
- Hold the single-writer lock between containers on one data volume ([#35](https://github.com/WentTheFox/VRCX-Headless/pull/35)) by [@matty](https://github.com/matty)
- Answer an oversize RPC body after draining it (a9e75da)

### Client-only changes

- Check every update download in the main process before installing it ([#33](https://github.com/WentTheFox/VRCX-Headless/pull/33)) by [@matty](https://github.com/matty)

## v20261114.14.0 (2026-12-06)

The server container must be redeployed for this release.

### Requires a server redeploy

- Sync upstream master (21 upstream commits)
- Replace the dead VRCX Updater section with the fork changelog (0f84512)
- Copy CHANGELOG.md into the image's web build stage (708d346)
- Declare @dnd-kit/dom, which upstream imports but does not list (a9a211e)

## v20261114.13.0 (2026-12-06)

The server container must be redeployed for this release.

### Requires a server redeploy

- Only filter the TTS voice list on Linux hosts ([#22](https://github.com/WentTheFox/VRCX-Headless/pull/22)) by [@GNimrodG](https://github.com/GNimrodG)
- Keep the seen_avatars backfill off the event loop ([#23](https://github.com/WentTheFox/VRCX-Headless/pull/23)) by [@matty](https://github.com/matty)
- Answer the feed duplicate check from memory, not a table scan ([#24](https://github.com/WentTheFox/VRCX-Headless/pull/24)) by [@matty](https://github.com/matty)
- Write the user and entity caches in batches off the event loop ([#25](https://github.com/WentTheFox/VRCX-Headless/pull/25)) by [@matty](https://github.com/matty)
- Time-slice window.SQLite so upstream loops cannot hold the event loop ([#26](https://github.com/WentTheFox/VRCX-Headless/pull/26)) by [@matty](https://github.com/matty)
- Clamp the zoom field to the level that is actually applied (9361ecf)
- Compare feed-dedup values the way SQLite's IS did, and document the restart gap (81594f3)
- Flush the SQLite time-slicer's queue on shutdown (dad629b)

### Client-only changes

- Make the status bar zoom work on the Electron client ([#21](https://github.com/WentTheFox/VRCX-Headless/pull/21)) by [@GNimrodG](https://github.com/GNimrodG)


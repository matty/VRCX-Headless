# Features

What the fork adds to [VRCX](https://github.com/vrcx-team/VRCX#readme), which otherwise works as before.

## Server and clients

- **Headless server**: signed in to VRChat around the clock, so nothing is missed while your PC is off. Docker images for x64 and arm64.
- **Easy to install**: a Setup for Windows, and one command for Linux and the Raspberry Pi, without Docker. [Windows](guide/install-windows.md), [Linux](guide/install-linux.md)
- **A server on your own PC**: the desktop app installs one beside itself and moves your data to it. It goes on recording while the app is closed. [More](guide/desktop-app.md#run-a-server-on-this-computer)
- **Browser client**: the whole VRCX interface from any device, updated live. It resumes after a short disconnect and catches up quietly after a long one.
- **Phone layout**: one panel at a time with a tab bar, full-screen dialogs, a working back gesture, and an app icon on the home screen over HTTPS. With the New UI on, tables become easy-to-read lists, the menu opens from the bottom, and sheets close with a pull down. [More](guide/browser.md)
- **Desktop app** for Windows and Linux: local by default like upstream, or connected to your server. [More](guide/desktop-app.md)
- **A first start that asks**: a new install of the desktop app runs on this computer or connects to a server, and finds one that already runs on the same PC. [More](guide/desktop-app.md#first-start)
- **Move your data in and out**: send a local database to a server, or take a copy back. [More](guide/database.md)
- **Shared settings**: a change on one device applies on the others, and two devices cannot silently overwrite each other's lists.
- **Several servers**: a server switcher in the desktop app, with a default.
- **2FA sign-in** for your server, set up from the browser or the command line, or **single sign-on** with an OpenID Connect provider. [More](guide/signing-in.md)
- **Changes survive a dropped connection**: they are retried and applied once, and you are told if one could not be confirmed.

## Server

- **Saved copies of users, worlds, avatars and groups**: one that is deleted or made private keeps its name, author and picture, marked as a saved copy.
- **Seen avatars**: a user's Avatars tab lists the avatars you have seen them in, ahead of the avatar database.
- **avtrDB lookups** made by the server, with readable errors. [Setup](guide/configuration.md#avatar-database)
- **Game log as a second source of notifications**, for when VRChat's event stream is down.
- **Safe game log**: each line is stored once, whichever side restarts, and shows live in every client.
- **Auto Change Status and auto-accept** run on the server, so they work with every app closed.
- **Shared backup of your VRChat settings**, taken automatically by the PC that has them.
- **A readable log**: sign-ins, connections and what went wrong, one line each. [More](guide/troubleshooting.md#reading-the-log)
- **Database backups** at every start, and on a schedule you choose in Settings. [More](guide/database.md#backups)
- **Update from the app**: a notice when the server needs updating and, once set up, a button that does it, in the status bar and in Settings, with a way back if the new version does not start. [More](guide/updating.md)
- **Automatic browser client updates**, without restarting the server.
- **Fast with years of history**: indexed searches, a compressed web app and replies.
- **Command line** and a **health page**. [Commands](guide/commands.md), [health](guide/troubleshooting.md#the-health-page)

## Desktop app

- **Updates itself** on Windows and Linux, in step with your server, and asks to when the server is updated while the app is open.
- **A start-up screen** that shows how far an update's download is.
- **Windows**: game launch, settings backup, opening instances in a running VRChat, starting other apps with VRChat, and the SteamVR overlay.
- **Linux**: start at login, opening instances in a running VRChat under Proton, the VR overlay, and finding Steam by itself.
- **Smooth with thousands of friends**: database work happens in the background.
- **Start with SteamVR.**
- **Per-device overrides** for shared settings, starting with "Start at startup".
- **Persistent invite notifications** that stay until dismissed while the game is closed.
- **Notification dot colours** per type, on the tray icon and in the app.
- **Tray menu** with your status, pages and their counts, folders, and rejoining your last instance. On Windows the taskbar button's menu has the pages too.

## Pages and tools

- **New UI (preview)**: a near-black or light redesign with your own accent colour, instances shown as rooms and the game log as a timeline. On in new installs of the desktop app, off elsewhere; switch it per device in Settings > Interface.
- **Current Instance** (Tools): everyone in your instance, on any device, with how long each stayed.
- **Event Timeline** (Tools): your groups' events on one timeline to scroll, zoom, search and filter, with the DJ set times from an event's description in your own time. Also a widget for your dashboards.
- **Recap** (Tools): your week, month or year: time played, worlds, people met, new friends. **Year recap** opens by itself at the start of a new year. You can also play it from Settings > Interface; a "Getting ready" screen shows while your year is read. A long history says "Preparing" while it is read.
- **Instance queue banner**: your place in the queue, then a Join button with a countdown, on every device.
- **While you were away** (New UI): one line on top of the friends panel that opens to new and lost friends, new names, invites and friend requests. Dismiss it once for all devices; switch it off or set the time in Settings > Notifications.
- **Temporary auto-accept** for chosen friends (Auto Change Status dialog), which switches itself off after the hours you set.
- **Search in Settings**, in the app's language.
- **Avatar performance**: a tab that lists every ranked stat per platform and what holds the rating back.
- **One-click invites** (New UI): join a friend, ask for an invite or send one from the buttons on their profile.
- **Invite friends from any device**: a friend's right-click menu can invite them to your instance from the browser too, or while you play on another device.
- **Pop-up notifications that wait for you** (New UI): the countdown stops while you read, and a card opens for details and buttons.
- **Boops that play** (New UI): a friend's boop flies over the page with its animated emoji while you use the app. Otherwise it waits in your notifications, with a button that plays it. When it plays is in Settings > Notifications.
- **Toast history**: a tab in the Notification Center with every pop-up since the app started.
- **What the server did for you** shows as a toast on every device, such as an automatic invite.
- **Server status** in the status bar: switch servers, sign in or out, see which desktop's game is followed and release its seat.
- **Built-in changelog** with this fork's and upstream's release notes.
- **DeepL** as a bio translation provider.
- **A friend's status instead of "Private"** in the sidebar, as an option.
- **Whole sessions in Activity**: a session longer than 8 hours counts in full when its end was seen.

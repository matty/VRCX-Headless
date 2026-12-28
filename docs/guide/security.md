# Security

## What you need to do

- **Protect the database and its backups.** `VRCX.sqlite3` holds your VRChat session, your saved VRChat passwords in **plain text**, as upstream VRCX stores them, and the server's own secrets.
- **Use [HTTPS](reverse-proxy.md)** outside a network you trust. Over plain HTTP the session can be read by others on the network, and desktops install updates only from the repository that published them (`matty/VRCX-Headless`).
- **Keep the update webhook secret**, if you [use one](updating.md#call-a-webhook).
- **Choose `VRCX_UPDATE_REPO` with care.** Every connected desktop installs what that repository publishes, without asking. Clients can't change it.

## What the server protects

- **VRChat credentials never leave it.** Clients get a placeholder instead of a saved password, and the server fills in the real one, only for the login it belongs to.
- **Codes work once** and are limited to 10 wrong tries in 5 minutes.
- **Signing out is final.** The session is refused from then on, also after a restart. For 30 seconds after an app renews its session, the old one can still be exchanged for the new.
- **Other websites can't act for you.** A browser's changes must come from the server's own pages.
- **A browser can't replace or download the database.** Only the desktop app's sign-in can.
- **Clients can call only the functions they need**, with checked arguments. Requests for the server's own secrets are answered as if there were none.
- **The container runs as a normal user** and writes only to `/data`. An installed service has an account of its own, which only writes to its data folder, and on Windows its logs. A server installed for one Linux user runs as that user.

## What it does not protect against

- **Anyone who can sign in is treated as you.** There are no roles.
- **Signed-in clients can make the server fetch any address it can reach**, your local network included, because translation models and avatar databases may be there. If that matters, limit the container's outgoing traffic with a firewall.
- **A signed-in client can change which account the saved logins use.** It never sees the stored password.
- **A database with a primary password** is read as having none: its encrypted passwords are kept but can't be used, and the log says so.

The full rules, for contributors, are in [Access control](../architecture/access-control.md).

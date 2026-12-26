---
status: accepted
date: 2026-12-26
decision-makers: owner
---

# A desktop going back to local mode gets the server's data without its credentials

## Context and Problem Statement

A desktop in headless mode can go back to local mode and bring the server's data with it. The data is one SQLite file, which also holds the server's own secrets, the VRChat session and the saved VRChat logins. Everywhere else the server keeps those from every client ([access control](../architecture/access-control.md)). Should the copy a desktop downloads have them?

## Considered Options

- The whole database, as the move to a server sends it
- A copy without credentials: the user signs in to VRChat again on the desktop
- A copy without the server's secrets but with the VRChat session and saved logins

## Decision Outcome

Chosen option: "A copy without credentials". It leaves out the server's TOTP secret, session secret and API keys, every other server-only setting, the VRChat cookies, the saved logins with the primary-password flag, and the tables of sessions, requests and devices (`server/src/db/export.ts` holds the lists).

A desktop's session token is worth less than the VRChat password today: whoever steals one can use the server until it is revoked, but never learns the password or takes the VRChat session elsewhere. An export with credentials would end that for the sake of one sign-in. The other direction is different: there the owner sends their own database to their own server.

Deleted rows stay readable in a SQLite file's free pages, so the copy is scrubbed and then written afresh with `VACUUM INTO`, which takes rows and never free pages. A test searches the bytes sent for every secret.

### Consequences

- Good, because the rule "credentials never reach a client" keeps no exception, and a copy left on a disk or in a backup gives no access to the account.
- Good, because a table or key added to the server is left out or kept by decision: a test fails on a table in neither list.
- Bad, because the user signs in to VRChat again, with 2FA, and types in every saved account anew.
- Bad, because making two copies needs free space on the server of up to twice the database, for as long as the export runs.
- Bad, because the rest of the data goes to any signed-in desktop in one request. A signed-in client could already read it piece by piece.

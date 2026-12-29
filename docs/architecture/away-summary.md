# While you were away

**In short:** the server remembers when somebody last used VRCX on any device. After a long enough absence it reads what friends did since then from the database, and every client shows the same card, until it is dismissed on one of them or a day has passed.

What it shows and where: [Features](../features.md) and [New UI](../new-ui.md). It exists in headless mode only.

| Part                                  | Code                                                                                            |
| ------------------------------------- | ----------------------------------------------------------------------------------------------- |
| The rules, as plain functions         | `server/src/features/away-rules.ts`                                                             |
| Reading what happened                 | `server/src/features/away-query.ts`                                                             |
| The `awaySummary` RPC target          | `server/src/features/away-summary.ts`                                                           |
| Following the server's stores         | `server/src/features/away-serve.ts`                                                             |
| A client's reports and its copy       | `client-web/shims/away-summary-core.ts`, for both clients, behind `src/services/awaySummary.js` |
| The card, its settings, the phone dot | `overlay/src/newui/` (`useAwayCard.js`, `components/Away*.vue`), `MobileTabBar.vue`             |

## The mark

The **mark** is the last time somebody used VRCX: everything up to it was there to be seen. Only the server sets it, on its own clock, and it only moves forward.

A client reports a key, a click, a scroll or a moved mouse, at most once a minute (`used`), and says how long ago that was, not when. The server takes at most 10 minutes for an answer, so no client's clock matters. Opening the app, a reload or a reconnect is no use: it says only that VRCX is on a screen (`seen`), which shows the summary and leaves the mark. Several tabs and devices all move the same mark.

When a use comes at least the chosen time after the mark, the stretch between them is an **absence**. It is kept until it is dismissed or 24 hours have passed since the return. A second absence in that time joins the same card.

The first start, an upgrade and another account signing in start from now with nothing to show.

## Outages

The server cannot record what happens while it is stopped, asleep, or without its VRChat connection. When it is back, it finds new and lost friends and new names by comparing the friend list, and stores them with the time it found them. That happens without an alert, possibly while somebody is using VRCX.

So an outage and the 2 minutes after it are kept as a stretch of their own. What was found in it counts as not seen, even when the mark has passed it, and is told with the absence around it or with the next one. An outage of 2 minutes or more is named on the card if it fell in the absence, or if something listed was found after it.

A crash does not lose the start of the absence, because the mark was stored when the last absence ended and every 5 minutes since. After a crash the outage may therefore seem to start up to 5 minutes early.

## What is read

The rows are read each time and never copied:

- `Friend`, `Unfriend` and `DisplayName` from the friend log: the newest 5,000 rows by primary key.
- Invites and requests to join from the notifications: at most 2,000, by the server's index on the time. Rows of people who are not friends now are left out, and those that came while the person was in VRChat, which showed them itself.
- Friend requests from the notification store. VRChat is asked for them, so only those still waiting are known.

The answer has one entry per person and kind, favourites first, at most 300, with the full count of each kind.

## What is stored

Two config keys, and no table:

- `VRCXHeadless_AwayState`, server-only: the mark, the absences, the outages and when the person was in VRChat, for the account last signed in. All lists are bounded. It is written when one of them changes, every 5 minutes, and when the server stops, never for a report alone.
- `VRCXHeadless_AwayRevision`, written by the server and read by clients. A new value means the summary changed, and a client asks again (`get`). It travels as an ordinary `config` message, so it needed no new message type and a client that does not know the summary ignores it. A client on a server that does not know the summary gets an error once per connection and shows nothing.

`dismiss` takes the time of the summary that was on the screen, so something that came later stays.

The settings `VRCXHeadless_awaySummary` and `VRCXHeadless_awaySummaryHours` are ordinary shared settings. Switching the summary off forgets the absences.

Tests: `server/test/away-summary.test.ts`, `away-summary-client-shim.test.ts`, `away-summary.integration.test.ts`, and `awaySummary.test.js` and `AwayCard.test.js` in `overlay/src/newui/__tests__/`.

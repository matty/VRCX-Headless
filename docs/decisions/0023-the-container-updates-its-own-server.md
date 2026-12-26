---
status: accepted
date: 2026-12-26
decision-makers: owner
---

# The container can update its own server, when the operator opts in

## Context and Problem Statement

[Decision 0020](0020-update-the-server-through-a-webhook.md) lets the app start a server update through a webhook. That needs another service that can redeploy the container, which most home setups do not have. It rejected a server that replaces its own code, because the next `docker compose up` would undo it and because dependencies and Node come with the image. Can the container update its server with nothing else installed, without those problems?

## Considered Options

- The webhook only
- A separate bootstrap image that downloads every server version, the first included
- The same bootstrap inside the existing image, off by default

## Decision Outcome

Chosen option: "The same bootstrap inside the existing image". With `VRCX_SELF_UPDATE=1` a small parent process runs the server and replaces it when the app asks (`server/src/bootstrap/`). This revises 0020's rejection; the webhook stays, for operators whose container manager should own the version.

The objections of 0020 are met this way: the container runs the newer of the image's version and the downloaded one, so recreating it does not go back; the release archive carries the dependencies, which are pure JavaScript; and a release that needs a newer Node than the image has is refused with a reason. A migration cannot be undone, so the database is copied before the new version starts and put back if that version does not start.

A separate image would have to be downloaded, documented and released beside this one, and could not start without GitHub.

### Consequences

- Good, because one environment variable is all it takes, and the container still has no access to Docker.
- Good, because a version that does not start is undone, database included, and not offered again.
- Bad, because the server's code then lives on a volume the server can write to: whoever takes over the server process can leave code there that survives recreating the container. In the image alone it would not.
- Bad, because the image's label no longer names the version that runs, and the image still has to be pulled now and then for Node and Alpine fixes.
- Bad, because a failure after the server reported that it started is not undone.

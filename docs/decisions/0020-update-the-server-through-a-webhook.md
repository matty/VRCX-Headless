---
status: accepted
date: 2026-12-25
decision-makers: owner
---

# The app updates the server through a webhook the operator configures

## Context and Problem Statement

A release with a newer MINOR or VRCX date needs the server's container replaced. The app says so, but only someone with access to the host could do it. How can the app start that update without the server gaining power over its host? The rules it keeps to are in [access control](../architecture/access-control.md).

## Considered Options

- A webhook the operator configures, which whatever manages the container answers
- The Docker socket mounted into the server's container
- A server that replaces its own code while it runs

## Decision Outcome

Chosen option: "A webhook the operator configures". The server sends one request to `VRCX_UPDATE_WEBHOOK_URL`, and the manager that already owns the container pulls the image and starts it. The server can ask for its own update and nothing else.

The Docker socket gives whoever controls the container root on the host, and this container is reachable over the network. A server that replaces its own code would no longer match its image: the next `docker compose up` would undo it, and its dependencies and Node version come with the image. The web client's bundle does update in place, but it is static files, checked by hash, with the image's copy to fall back on.

### Consequences

- Good, because the method, headers and body can be set, so it works with any container manager that takes a web request, and is off until the operator sets it.
- Good, because a stolen session can at most redeploy the image the operator already chose, once every five minutes.
- Bad, because the server is stopped by the update it asked for, so it often can't tell whether it worked: clients judge by the version of the server that comes back.
- Bad, because the URL is a password in the server's environment, and Portainer offers stack webhooks only in its Business Edition. Everyone else needs another service that takes a web request, or updates by hand or with cron.

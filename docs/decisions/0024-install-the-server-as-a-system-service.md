---
status: accepted
date: 2026-12-28
decision-makers: owner
---

# Without Docker, the server is a system service with its own Node

## Context and Problem Statement

The server needed Docker or a checkout. Many people have neither, and want it on the PC they play on, on another Windows PC or on a Raspberry Pi. How do they get one, and how does the desktop app run one on its own computer?

## Considered Options

- The desktop app runs the server inside itself, or as its child
- One executable file per system, with Node built in
- Node and the release's server archive, installed as a service of the system

## Decision Outcome

Chosen option: "Node and the release's server archive, installed as a service". `packaging/server/` has a Setup for Windows and a script for Linux. Both run the archive that containers already update themselves with, through the same bootstrap ([decision 0023](0023-the-container-updates-its-own-server.md)), so there is one server to build and test. The desktop app downloads the installer of its own version and runs it.

A server inside the app would stop with the app, and recording while the app is closed is the point of a server. A single executable would be a second build to test, and the bootstrap could not replace the server in it.

### Consequences

- Good, because the server on the same PC is the same as one elsewhere: the app connects to it like to any other.
- Good, because the app's update button works without set-up.
- Bad, because Node is updated only by running the installer again.
- Bad, because the Windows Setup is not signed, so Windows warns about it.
- Bad, because systems without systemd or glibc still need Docker.

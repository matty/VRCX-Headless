---
status: accepted
date: 2026-12-26
decision-makers: owner
---

# The write lock is the operating system's, for a database on a local disk

## Context and Problem Statement

Only one `serve` may own a database. The lock was a JSON file the holder touched every 10 seconds, judged by process id, start time, container and age. It took about 740 lines, a thread for the heartbeat and a flag in shared memory to stop a holder whose lock had been taken over, and a container restarted after a hard kill waited up to a minute. Can the operating system hold the lock instead? How it works: [database-worker.md](../architecture/database-worker.md#the-write-lock).

## Considered Options

- Keep the heartbeat file.
- An exclusive SQLite transaction on a small file of its own.
- Both, for good.

## Decision Outcome

Chosen option: an exclusive SQLite transaction on `<database>-lock`, because the operating system frees it at the moment the holder dies and never before, so there is no stale lock to detect and no takeover to survive. The database must be on a disk local to one machine.

### Consequences

- Good, because a server killed outright can be started again at once.
- Good, because a paused server keeps its lock, where it used to lose it after a minute.
- Bad, because two machines sharing the file over a network drive may both get the lock. SQLite's write-ahead log does not support that arrangement anyway.
- Bad, because a server that hangs keeps the lock until it is killed.
- Old servers know only the JSON file, so `lock.ts` still writes one and honours theirs. Drop that once no one can roll back to a server from before this change.
- The lock was tested on Linux. Windows and Docker Desktop are still to be checked.

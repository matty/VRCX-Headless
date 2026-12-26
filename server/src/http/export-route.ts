/**
 * `GET /api/export`: a desktop going back to local mode downloads the
 * server's data (`server/src/db/export.ts` says what the copy leaves out).
 *
 * Making the copy of a large database can take longer than the minute a
 * reverse proxy lets a request stay silent, so the answer starts at once and
 * says how it goes. The body is lines of JSON, each ended by a newline:
 *
 * - `{"status":"preparing"}`, repeated while the copy is made;
 * - `{"status":"ready","size","sha256","schemaVersion"}`, followed by exactly `size` bytes, the database;
 * - Or `{"status":"error","error"}`, and nothing after it.
 *
 * A refusal known at once (not signed in, one already running, a full disk)
 * is an ordinary JSON error with its status.
 */
import type http from 'node:http';
import { finished } from 'node:stream/promises';

import type { DatabaseHandle } from '../db/database.ts';
import { ExportError, startExport, type ExportRun } from '../db/export.ts';
import { readBearerToken, readSessionCookie, validateSession } from '../http-auth.ts';
import { log } from '../log.ts';

/** How often a waiting client is told the copy is still being made. */
const PREPARING_INTERVAL_MS = 10_000;
/** A client that takes no byte for this long is gone; only one export runs at a time, so it must not hold the place. */
const STALLED_MS = 120_000;

type SendJson = (res: http.ServerResponse, status: number, body: unknown) => void;

export async function handleExport(
    handle: DatabaseHandle,
    req: http.IncomingMessage,
    res: http.ServerResponse,
    sendJson: SendJson
): Promise<void> {
    const token = readBearerToken(req);
    // As the device routes: only a desktop, which sends its token itself, never a page with the cookie.
    if (!token && readSessionCookie(req.headers.cookie)) {
        sendJson(res, 403, { ok: false, error: 'Only the desktop app can download the database.' });
        return;
    }
    if (!(await validateSession(handle, token))) {
        sendJson(res, 401, { ok: false, error: 'Not authenticated' });
        return;
    }

    let run: ExportRun;
    try {
        run = startExport(handle.databasePath);
    } catch (err) {
        if (!(err instanceof ExportError)) {
            throw err;
        }
        log.warn('Database export refused', { message: err.message });
        sendJson(res, err.status, { ok: false, error: err.message });
        return;
    }

    const line = (value: object) => res.write(`${JSON.stringify(value)}\n`);
    let heartbeat: NodeJS.Timeout | undefined;
    // A client that hangs up stops the work and has the copy removed.
    res.once('close', () => {
        clearInterval(heartbeat);
        void run.end();
    });
    if (res.destroyed) {
        await run.end();
        return;
    }
    try {
        res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Cache-Control': 'no-store',
            // nginx would otherwise hold the lines back, and spool the copy to its own disk.
            'X-Accel-Buffering': 'no'
        });
        line({ status: 'preparing' });
        heartbeat = setInterval(() => line({ status: 'preparing' }), PREPARING_INTERVAL_MS);
        const { size, sha256, schemaVersion, read } = await run.ready;
        clearInterval(heartbeat);
        line({ status: 'ready', size, sha256, schemaVersion });
        res.setTimeout(STALLED_MS, () => res.destroy());
        const file = read();
        file.once('error', (err) => res.destroy(err));
        res.once('close', () => file.destroy());
        file.pipe(res);
        await finished(res);
        log.info(`Sent a copy of the database to a desktop (${size} bytes, schema version ${schemaVersion}).`);
    } catch (err) {
        clearInterval(heartbeat);
        if (res.destroyed || res.writableEnded) {
            log.info('A database export was cut short by its client.');
        } else {
            line({ status: 'error', error: err instanceof Error ? err.message : String(err) });
            res.end();
        }
    } finally {
        await run.end();
    }
}

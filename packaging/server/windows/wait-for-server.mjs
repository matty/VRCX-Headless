/**
 * Setup runs this after starting the service, with the settings file loaded: waits until the server answers, and writes
 * its address next to itself, where the desktop app looks (overlay/src-electron/localServer.js).
 */
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

// Loopback, and the certificate may be for another name.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const url = `${process.env.VRCX_SERVER_TLS_CERT ? 'https' : 'http'}://127.0.0.1:${process.env.VRCX_SERVER_PORT || 9000}`;

for (let tries = 0; tries < 90; tries++) {
    try {
        // oxlint-disable-next-line no-await-in-loop -- one try after the other
        await fetch(url, { signal: AbortSignal.timeout(2000) });
        writeFileSync(new URL('./url', import.meta.url), `${url}\n`);
        process.exit(0);
    } catch {
        // oxlint-disable-next-line no-await-in-loop -- one try after the other
        await delay(1000);
    }
}
process.exit(1);

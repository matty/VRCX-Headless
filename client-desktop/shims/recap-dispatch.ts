/**
 * The `src/services/recap.js` replacement for the Electron build: the fork's
 * module on this computer's own database in local mode, the server's answer
 * in headless mode. See `./database-dispatch.ts`.
 */
import { getRecap as getLocalRecap } from '../../vrcx-patched/src/services/recap.js';
import { rpcCall } from './agent-rpc.ts';
import { isLocalDesktopMode } from './mode.ts';

/** @param range The period, in epoch milliseconds, and the days to split it into; the midnights are this device's */
export function getRecap(range: { from: number; to: number; days?: number[] }) {
    if (isLocalDesktopMode()) {
        return getLocalRecap(range);
    }
    return rpcCall('recap', 'get', [
        range.days ? { from: range.from, to: range.to, days: range.days } : { from: range.from, to: range.to }
    ]);
}

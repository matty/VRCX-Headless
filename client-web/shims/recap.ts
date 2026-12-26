/**
 * The web client's `src/services/recap.js`: the numbers of the Recap page,
 * which the server works out from its database (`server/src/features/recap.ts`).
 */
import { rpcCall } from './rpc-client.ts';

/** @param range The period, in epoch milliseconds, and the days to split it into; the midnights are this device's */
export function getRecap({ from, to, days }: { from: number; to: number; days?: number[] }) {
    return rpcCall('recap', 'get', [days ? { from, to, days } : { from, to }]);
}

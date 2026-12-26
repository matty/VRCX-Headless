/**
 * The web client's `src/services/recap.js`: the numbers of the Recap page,
 * which the server works out from its database (`server/src/features/recap.ts`).
 */
import { rpcCall } from './rpc-client.ts';

/** @param range The period, in epoch milliseconds; its midnights are this device's */
export function getRecap({ from, to }: { from: number; to: number }) {
    return rpcCall('recap', 'get', [{ from, to }]);
}

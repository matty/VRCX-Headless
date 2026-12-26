/**
 * The `recap` RPC target: the numbers of the Recap page for one period.
 *
 * The query is the fork's own module (`src/services/recap.js`), the one a
 * desktop in local mode runs on its own database, so both give the same
 * numbers. It checks the period, reads only, and answers a fixed number of
 * rows, so all this adds is that a client may pass nothing but the period.
 */
import type { GetRecap } from '../upstream/recap.d.ts';

export const recapTarget = {
    /**
     * @param args The period, `{ from, to }` in epoch milliseconds, and optionally the `days` to split its time into:
     *   the client's own midnights, whose time zone may not be the server's
     */
    async get(...args: unknown[]): Promise<object> {
        if (args.length !== 1) {
            throw new TypeError('recap.get takes one period');
        }
        // Imported here so loading the dispatcher doesn't pull in the stores.
        const { getRecap } = await import('../../../vrcx-patched/src/services/recap.js');
        // Whatever the client sent: `getRecap` refuses anything but a period.
        return (getRecap as GetRecap)(args[0] as Parameters<GetRecap>[0]);
    }
};

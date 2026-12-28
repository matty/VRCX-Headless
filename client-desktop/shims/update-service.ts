/**
 * `window.updateService` (fork addition), installed by
 * `src/plugins/interopApi.js`'s Electron branch — backs the server-driven
 * desktop updater (`src/stores/vrcxUpdaterFork.js`'s `checkForForkUpdate`).
 * Proxies to the server's `update` RPC target (`server/src/rpc.ts` →
 * `server/src/update-release.ts`), which is the only side that knows this
 * server's own fork version and can check GitHub for the matching release.
 *
 * Unlike `webapi-target.ts`, this has no upstream contract to match — it's
 * a new, fork-only capability, so its shape is whatever's convenient rather
 * than mirroring a `Dotnet/AppApi/**` method.
 *
 * Once the link has stopped for a version mismatch it refuses every RPC, so
 * an app older than its server asks the main process instead, which reads
 * the server's unauthenticated `/api/update-info` (without `force`: that
 * route answers from the server's cache).
 */
import { rpcCall, rpcLinkState } from './agent-rpc.ts';
import { isServerNewer } from './version-mismatch-prompt.ts';

const LINK_POLL_MS = 500;
/** How long the link may take to come back; its longest wait between two attempts is shorter. */
const LINK_DEADLINE_MS = 2 * 60_000;

export const updateService = {
    /**
     * After the server has been replaced, whether this app goes on with it as it is: false once the link has stopped,
     * for a version mismatch or a sign-out, or does not come back, and when the server is of a newer release, since
     * the update screen then asks (`version-mismatch-prompt.ts`).
     */
    async linkIsBack(): Promise<boolean> {
        const deadline = Date.now() + LINK_DEADLINE_MS;
        while (Date.now() < deadline) {
            const state = rpcLinkState();
            if (state === 'connected') {
                // oxlint-disable-next-line eslint/no-await-in-loop -- returns: the loop ends here
                return !(await isServerNewer());
            }
            if (state === 'versionMismatch' || state === 'stopped') {
                return false;
            }
            // oxlint-disable-next-line eslint/no-await-in-loop -- waits between two looks
            await new Promise((resolve) => setTimeout(resolve, LINK_POLL_MS));
        }
        return false;
    },

    async getUpdateInfo(
        options: { force?: boolean } = {}
    ): Promise<{ serverVersion: string; release: Record<string, any> | null }> {
        if (rpcLinkState() === 'versionMismatch') {
            const reply = await window.vrcxDesktopAgent.getServerUpdateInfo();
            if (!reply?.ok) {
                throw new Error(`Could not read the VRCX server's update info: ${reply?.error ?? 'no answer'}`);
            }
            return reply.result;
        }
        return rpcCall('update', 'getUpdateInfo', [options]);
    }
};

/** `window.serverUpdateService`: the "Update server" button's one call, the same in both clients. */
import type { ServerUpdateReply } from '../protocol/update-info.ts';
import { LOST_REPLY } from './rpc.ts';

/**
 * @param call The client's RPC
 * @param state The state of the client's link
 * @returns `request`, which rejects when the server cannot have been asked, and answers `lost` when it may have been:
 *   the update it starts can stop the server before it answers, and bring it back speaking another protocol
 */
export function createServerUpdateService(call: () => Promise<ServerUpdateReply>, state: () => string | null) {
    return {
        async request(): Promise<ServerUpdateReply | { state: 'lost' }> {
            try {
                return await call();
            } catch (err) {
                if ((err as { code?: string })?.code === LOST_REPLY || state() === 'versionMismatch') {
                    return { state: 'lost' };
                }
                throw err;
            }
        }
    };
}

/**
 * Says in the log when the server's own connection to VRChat changes: signed
 * in, friends loaded, the event stream up or lost. Upstream shows these in its
 * window only.
 */
import { watch } from 'vue';

import { watchState } from '../../vrcx-patched/src/services/watchState.js';
import { wsState } from '../../vrcx-patched/src/services/websocket.js';
import { log } from './log.ts';
import { takePipelineClose } from './sync/pipeline-tap.ts';

type AccountStores = { user: { currentUser?: { id?: string; displayName?: string; friends?: unknown[] } | null } };

/** @returns Stops logging; `serve` calls it before it closes the stream itself */
export function logConnectionChanges(stores: AccountStores): () => void {
    let lostAt: number | null = null;
    const stops = [
        watch(
            () => watchState.isLoggedIn,
            (loggedIn) => {
                if (loggedIn) {
                    const user = stores.user.currentUser;
                    log.info('Signed in to VRChat', { user: user?.displayName, userId: user?.id });
                } else {
                    lostAt = null;
                    log.info('Signed out of VRChat');
                }
            },
            { immediate: watchState.isLoggedIn }
        ),
        watch(
            () => watchState.isFriendsLoaded,
            (loaded) => {
                if (loaded) {
                    log.info('Friends loaded', { friends: stores.user.currentUser?.friends?.length ?? 0 });
                }
            },
            { immediate: watchState.isFriendsLoaded }
        ),
        watch(
            () => wsState.connected,
            (connected) => {
                if (connected) {
                    const downSeconds = lostAt === null ? undefined : Math.round((Date.now() - lostAt) / 1000);
                    lostAt = null;
                    log.info(
                        downSeconds === undefined
                            ? "Connected to VRChat's event stream"
                            : "Connected to VRChat's event stream again",
                        { downSeconds }
                    );
                } else if (watchState.isLoggedIn) {
                    lostAt = Date.now();
                    log.warn("Lost VRChat's event stream; connecting again", takePipelineClose() ?? {});
                }
            },
            { immediate: wsState.connected }
        )
    ];
    return () => stops.forEach((stop) => stop());
}

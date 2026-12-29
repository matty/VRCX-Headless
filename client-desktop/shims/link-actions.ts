/**
 * The desktop client's link actions: the web client's
 * (`client-web/shims/link-actions.ts`), with the desktop's own answers to
 * a protocol mismatch and an ended session, and the resync's desktop form
 * while its game is running.
 */
import type { LinkActions, LinkState } from '../../shared/link/actions.ts';
import type { PipelineStandIn } from '../../shared/link/stand-in.ts';
import { buildWebLinkActions } from '../../client-web/shims/link-actions.ts';
import { clientId } from './agent-rpc.ts';
import { serverAwaySummary } from './away-summary.ts';
import { rowRouter } from './database.ts';
import { serverTempAutoAccept } from './temp-auto-accept.ts';
import { offerAppUpdate, showVersionMismatchPrompt } from './version-mismatch-prompt.ts';

/** As logging out of the server does: the setup page opens on its sign-in form. */
export async function onDesktopSessionEnded() {
    const agent = window.vrcxDesktopAgent;
    const status = await agent.getServerStatus();
    if (status?.url) {
        await agent.logoutServer(status.url);
    }
}

export function buildDesktopLinkActions({
    standIn,
    onStateChange
}: {
    standIn: PipelineStandIn;
    onStateChange?: (state: LinkState) => void;
}): LinkActions {
    return buildWebLinkActions({
        standIn,
        onStateChange,
        clientId,
        rowRouter,
        tempAutoAccept: serverTempAutoAccept,
        awaySummary: serverAwaySummary,
        // The resync's desktop form keeps the instance state a running game's log built.
        isGameRunning: async () => {
            const { useGameStore } = await import('../../vrcx-patched/src/stores/game.js');
            return Boolean(useGameStore().isGameRunning);
        },
        onProtocolMismatch: (reason) => {
            void showVersionMismatchPrompt(reason, onDesktopSessionEnded).catch((err) =>
                console.error('Version mismatch handling failed:', err)
            );
        },
        onServerVersion: (serverVersion) => {
            void offerAppUpdate(serverVersion).catch((err) => console.error('Could not offer the app update:', err));
        },
        onSessionEnded: () => {
            void onDesktopSessionEnded().catch((err) => console.error('Could not return to sign-in:', err));
        }
    });
}

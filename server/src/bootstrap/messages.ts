/**
 * What the bootstrap and the server it runs tell each other. The bootstrap is the image's and the server may be any
 * later release, so these only ever gain optional parts.
 */
import type { SelfUpdateFailure } from '../../../shared/protocol/update-info.ts';

/** Set on a server the bootstrap runs: the last failed update as JSON, or empty. */
export const SELF_UPDATE_ENV = 'VRCX_SELF_UPDATE_CHILD';

/** Set on a command whose prompts another process shows (`command-channel.ts`). */
export const REMOTE_PROMPTS_ENV = 'VRCX_REMOTE_PROMPTS';

export type FailedUpdate = { version: string } & SelfUpdateFailure;

export type ToBootstrap =
    /** The database is open and migrated, and the server's stores run. */
    | { type: 'started' }
    | { type: 'update'; version: string }
    /** Only with {@link REMOTE_PROMPTS_ENV}; answered by `answer`. */
    | { type: 'prompt'; question: string; hidden: boolean };

export type FromBootstrap =
    | { type: 'updateFailed'; failure: FailedUpdate }
    /** Stop as at a SIGTERM, on Windows, where a signal from another process ends this one at once. */
    | { type: 'stop' }
    /** `null`: there is nobody to answer. */
    | { type: 'answer'; answer: string | null };

export function parseFailure(text: string | undefined): FailedUpdate | null {
    if (!text) {
        return null;
    }
    try {
        const { version, reason, detail } = JSON.parse(text);
        return typeof version === 'string' && typeof reason === 'string'
            ? ({ version, reason, detail } as FailedUpdate)
            : null;
    } catch {
        return null;
    }
}

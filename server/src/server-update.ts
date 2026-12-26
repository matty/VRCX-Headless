/**
 * The app's "Update server" button (`update.requestServerUpdate`): has the bootstrap install the update when this
 * server can update itself (`self-update.ts`), and otherwise asks the operator's webhook to update it.
 *
 * At most one press per {@link ASK_INTERVAL_MS} reaches the webhook, whoever presses. The time of the last one is
 * stored before the call, because the update it starts ends this process, and a client that lost the reply asks again
 * once the server is back.
 */
import { log } from './log.ts';
import { canSelfUpdate, isSelfUpdating, startSelfUpdate } from './self-update.ts';
import { getUpdateInfo } from './update-release.ts';
import { callUpdateWebhook, updateWebhook } from './update-webhook.ts';
import type { ServerUpdateReply } from '../../shared/protocol/update-info.ts';

/** When the webhook was last asked, in ms since the epoch. Server-only: no client reads or writes it. */
export const ASKED_AT_KEY = 'VRCXHeadless_ServerUpdateAskedAt';
export const ASK_INTERVAL_MS = 5 * 60_000;

type ConfigRepository = {
    getString(key: string, defaultValue?: string | null): Promise<string | null>;
    setString(key: string, value: string): Promise<unknown>;
    remove(key: string): Promise<unknown>;
};

let inFlight: Promise<ServerUpdateReply> | null = null;

/** Presses that arrive together share one request and its outcome. */
export function requestServerUpdate(configRepository: ConfigRepository): Promise<ServerUpdateReply> {
    inFlight ??= ask(configRepository).finally(() => {
        inFlight = null;
    });
    return inFlight;
}

async function ask(configRepository: ConfigRepository): Promise<ServerUpdateReply> {
    if (canSelfUpdate()) {
        return askBootstrap();
    }
    if (!updateWebhook()) {
        return { state: 'notConfigured' };
    }
    const askedAt = Number(await configRepository.getString(ASKED_AT_KEY, '0'));
    const now = Date.now();
    // A time in the future is a clock that has been set back since, not a recent press.
    if (askedAt <= now && now - askedAt < ASK_INTERVAL_MS) {
        return { state: 'alreadyAsked' };
    }
    const { serverUpdate } = await getUpdateInfo();
    if (!serverUpdate) {
        return { state: 'noUpdate' };
    }
    await configRepository.setString(ASKED_AT_KEY, String(now));
    const { asked, ...failure } = await callUpdateWebhook(updateWebhook(process.env, serverUpdate.version));
    if (asked) {
        log.info('Asked the update webhook to update this server', { version: serverUpdate.version });
        return { state: 'asked' };
    }
    // Nothing was started, so the next press may try again at once.
    await configRepository.remove(ASKED_AT_KEY);
    log.warn('The update webhook could not be used', failure);
    return { state: 'failed', ...failure } as ServerUpdateReply;
}

async function askBootstrap(): Promise<ServerUpdateReply> {
    if (isSelfUpdating()) {
        return { state: 'alreadyAsked' };
    }
    const { serverUpdate } = await getUpdateInfo();
    if (!serverUpdate?.canUpdateFromApp) {
        return { state: 'noUpdate' };
    }
    startSelfUpdate(serverUpdate.version);
    log.info('Updating this server', { version: serverUpdate.version });
    return { state: 'asked' };
}

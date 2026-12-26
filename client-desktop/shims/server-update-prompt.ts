/**
 * The version-mismatch screen of an app newer than its server: updates the server from here when it can be, follows
 * the update, and restarts the app once the server is new enough. The link sends nothing in this state, so both calls
 * go through the main process, which allows a newer app exactly these two.
 */
import { compareMajorMinor, parseMajorMinor } from '../../shared/protocol/version.ts';
import type {
    SelfUpdateFailure,
    ServerUpdate,
    ServerUpdateReply,
    WebhookFailure
} from '../../shared/protocol/update-info.ts';
import { asText } from '../../shared/protocol/text.ts';
import { button, type MismatchCard } from './version-mismatch-card.ts';

const POLL_MS = 3000;
/** How long the server may stay on its old version before the screen says so. It goes on watching. */
export const PATIENCE_MS = 5 * 60_000;
const COMMAND = 'docker compose pull && docker compose up -d';
const COMMAND_INTRO = 'To update by hand, run this in the folder with the server’s compose file:';

type Info = { serverVersion: string; serverUpdate?: ServerUpdate };

type Agent = {
    getServerUpdateInfo: () => Promise<{ ok: boolean; result?: Info; error?: string }>;
    requestServerUpdate: () => Promise<{ ok: boolean; result?: ServerUpdateReply | { state: 'lost' }; error?: string }>;
};

function failureText({ reason, detail }: SelfUpdateFailure | WebhookFailure): string {
    switch (reason) {
        case 'rolledBack':
            return (
                'The new version did not start, so the server put back the old one and its data. Wait for the next ' +
                'release, or install an older version of this app from the downloads page.'
            );
        case 'download':
            return `The server could not download the new version (${detail}).`;
        case 'space':
            return 'The server’s data volume has too little free space. Free some and try again.';
        case 'node':
            return 'This release needs a newer container image, so the server cannot install it by itself.';
        case 'interrupted':
            return `The update was cut short (${detail}). The server still runs the old version.`;
        case 'status':
        case 'redirect':
            return `The server’s update webhook answered with an error (${detail}).`;
        default:
            return `The server’s update webhook could not be reached (${detail}).`;
    }
}

/** Not after these: the same version would fail again, or find the same full disk. */
const helpsByHand = (failure?: SelfUpdateFailure) => !['rolledBack', 'space'].includes(failure?.reason);

/** Restarted, not reloaded: the main process remembers the server's version for a while. */
const restart = () => void window.electron.restartApp();

const majorMinor = (version: string) => parseMajorMinor(version) ?? '';

/**
 * @param options.installed This app's version, or '' when unknown
 * @param options.fallbacks The buttons that are there whatever the server says: the downloads page and signing out
 */
export function offerServerUpdate(
    card: MismatchCard,
    { installed, fallbacks }: { installed: string; fallbacks: HTMLButtonElement[] }
): Promise<void> {
    const agent = window.vrcxDesktopAgent as unknown as Agent;
    const isNewEnough = (version: string) =>
        installed !== '' && compareMajorMinor(majorMinor(version), majorMinor(installed)) >= 0;

    /** Raised by whatever takes the screen over, which ends the watching before it. */
    let turn = 0;

    async function readInfo(): Promise<Info | null> {
        const reply = await agent.getServerUpdateInfo().catch(() => null);
        return reply?.ok ? reply.result : null;
    }

    function finish(version: string) {
        card.setVersions(installed, version, null);
        card.setCommand('');
        card.setStatus(`The server now runs ${version}. Restart VRCX to connect.`, 'good');
        card.setActions(button('Restart VRCX', 'primary', restart), ...fallbacks);
    }

    /** @param command Whether doing it by hand could end differently */
    function byHand(why: string, canRetry: ServerUpdate | null = null, command = true) {
        card.setStatus(why, why ? 'bad' : 'plain');
        card.setCommand(COMMAND_INTRO, command ? COMMAND : '');
        const again = button('Check again', canRetry ? 'secondary' : 'primary', () => void look());
        const retry = canRetry ? [button('Try again', 'primary', () => void update(canRetry))] : [];
        card.setActions(...retry, again, ...fallbacks);
    }

    async function look() {
        turn++;
        card.setCommand('');
        card.setStatus('Asking the server…', 'busy');
        card.setActions(...fallbacks);
        const info = await readInfo();
        if (!info) {
            byHand('The server could not be reached.');
            return;
        }
        // Restarting is left to a press here: if it did not help, doing it alone would go on for ever.
        if (isNewEnough(info.serverVersion)) {
            finish(info.serverVersion);
            return;
        }
        const { serverUpdate } = info;
        if (!serverUpdate?.canUpdateFromApp) {
            const failure = serverUpdate?.failure;
            byHand(failure ? failureText(failure) : '', null, helpsByHand(failure));
            return;
        }
        card.setStatus(
            'The server restarts, so your other devices are disconnected for a moment. Your data stays as it is.'
        );
        card.setActions(
            button(`Update server to ${serverUpdate.version}`, 'primary', () => void update(serverUpdate)),
            ...fallbacks
        );
    }

    async function update(target: ServerUpdate) {
        turn++;
        card.setCommand('');
        card.setActions();
        card.setStatus('Asking the server to update…', 'busy');
        const reply = await agent.requestServerUpdate().catch((err) => ({ ok: false, error: asText(err) }) as const);
        if (!reply.ok) {
            byHand(`The server could not be asked: ${reply.error ?? 'no answer'}.`, target);
            return;
        }
        const { result } = reply;
        if (result.state === 'failed') {
            byHand(failureText(result), target);
            return;
        }
        if (result.state === 'noUpdate' || result.state === 'notConfigured') {
            // Updated meanwhile, perhaps from another device.
            await look();
            return;
        }
        await follow(target);
    }

    async function follow(target: ServerUpdate) {
        const askedAt = Date.now();
        const mine = turn;
        let isLate = false;
        for (;;) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- one look at a time, spaced out
            await new Promise((resolve) => setTimeout(resolve, POLL_MS));
            // oxlint-disable-next-line eslint/no-await-in-loop
            const info = await readInfo();
            if (mine !== turn) {
                return;
            }
            if (info && isNewEnough(info.serverVersion)) {
                finish(info.serverVersion);
                restart();
                return;
            }
            if (info && info.serverVersion === target.version) {
                byHand(
                    `The server now runs ${target.version}, the newest release, which is still older than this app.`,
                    null,
                    false
                );
                return;
            }
            const failure = info?.serverUpdate?.version === target.version ? info.serverUpdate.failure : undefined;
            if (failure) {
                byHand(
                    failureText(failure),
                    info.serverUpdate.canUpdateFromApp ? info.serverUpdate : null,
                    helpsByHand(failure)
                );
                return;
            }
            if (isLate) {
                continue;
            }
            if (Date.now() - askedAt > PATIENCE_MS) {
                isLate = true;
                byHand('The server has not updated after five minutes. It may still be busy.');
                continue;
            }
            card.setStatus(
                info
                    ? `The server is downloading ${target.version}. This can take a few minutes.`
                    : `The server is restarting on ${target.version}…`,
                'busy'
            );
        }
    }

    return look();
}

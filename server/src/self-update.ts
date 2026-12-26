/**
 * The server's end of updating itself (`VRCX_SELF_UPDATE=1`): `bootstrap/main.ts` runs this process as its child,
 * downloads the version asked for, and stops this process to start the new one. The server only names a version; which
 * repository it comes from, and whether its bytes are right, are the bootstrap's to decide.
 */
import { parseFailure, SELF_UPDATE_ENV, type FromBootstrap, type ToBootstrap } from './bootstrap/messages.ts';
import type { SelfUpdateFailure } from '../../shared/protocol/update-info.ts';

export { hasServerArchive } from './bootstrap/archive.ts';

let updating = false;
let lastFailure: ({ version: string } & SelfUpdateFailure) | null = null;
let listening = false;

/** Whether a bootstrap started this process and still listens to it. */
export function canSelfUpdate(): boolean {
    return process.env[SELF_UPDATE_ENV] !== undefined && process.connected === true;
}

function listen() {
    if (listening) {
        return;
    }
    listening = true;
    // An update that failed before this process started: the version it replaced again.
    lastFailure = parseFailure(process.env[SELF_UPDATE_ENV]);
    process.on('message', (message: FromBootstrap) => {
        if (message?.type === 'updateFailed') {
            updating = false;
            lastFailure = message.failure;
        }
    });
}

/** Why the last attempt at `version` failed, or null. */
export function selfUpdateFailure(version: string): SelfUpdateFailure | null {
    listen();
    if (lastFailure?.version !== version) {
        return null;
    }
    const { reason, detail } = lastFailure;
    return { reason, detail };
}

export const isSelfUpdating = () => updating;

/** Returns at once: the outcome is a new server, or `selfUpdateFailure`. */
export function startSelfUpdate(version: string): void {
    listen();
    updating = true;
    lastFailure = null;
    send({ type: 'update', version });
}

/** Tells the bootstrap, if there is one, that this version works. */
export function reportStarted(): void {
    if (canSelfUpdate()) {
        send({ type: 'started' });
    }
}

function send(message: ToBootstrap) {
    // Fails only when the bootstrap is gone, which `canSelfUpdate` answers from then on.
    process.send(message, undefined, undefined, () => {});
}

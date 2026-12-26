/**
 * Fork (VRCX-Headless): follows a server update asked for with the "Update
 * server" button. The server is stopped and the new one started, by itself or
 * by the operator's webhook, so the reply may never come and the link drops:
 * what the button did is read from the server's version afterwards, or from
 * the failure it reports when it updates itself.
 *
 * The state is the page's, not a component's, so it survives the status bar
 * being rebuilt. The web client reloads itself when the new server speaks
 * another protocol, so there it is kept for the tab as well.
 */
import { onScopeDispose, reactive, watch } from 'vue';

import { compareForkVersions } from '@/shared/utils/forkUpdateAsset';

/** How long the server may stay on its old version before the update counts as not having happened. */
export const UPDATE_DEADLINE_MS = 5 * 60_000;
export const POLL_MS = 5000;
const STORAGE_KEY = 'vrcx_server_update';

const IDLE = { phase: 'idle', from: '', to: '', askedAt: 0, failure: null };

/**
 * `phase`: `idle`, `updating`, then `updated`, `unchanged` (still the old
 * version at the deadline) or `failed` (nothing was started; `failure` says why).
 */
export const serverUpdateProgress = reactive({ ...IDLE });

/** @param {Partial<typeof IDLE>} next */
function setProgress(next) {
    Object.assign(serverUpdateProgress, IDLE, next);
    if (window.vrcxDesktopAgent) {
        // It never reloads itself, and a stored state could be shown for another server after a switch.
        return;
    }
    try {
        if (serverUpdateProgress.phase === 'updating') {
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(serverUpdateProgress));
        } else {
            sessionStorage.removeItem(STORAGE_KEY);
        }
    } catch {
        // Storage can be blocked; only a reload in the middle of an update is then forgotten.
    }
}

/** Takes up an update this tab was following before it reloaded. */
export function restoreServerUpdate() {
    if (serverUpdateProgress.phase !== 'idle' || window.vrcxDesktopAgent) {
        return;
    }
    try {
        const { from, to, askedAt } = JSON.parse(sessionStorage.getItem(STORAGE_KEY)) ?? {};
        if (typeof from === 'string' && typeof to === 'string' && typeof askedAt === 'number') {
            setProgress({ phase: 'updating', from, to, askedAt });
        }
    } catch {
        // Nothing usable was stored.
    }
}

/** Forgets how the last update ended, once it has been seen. */
export function dismissServerUpdate() {
    if (serverUpdateProgress.phase !== 'updating') {
        setProgress({});
    }
}

/**
 * Tells the progress which version the server runs now.
 *
 * @param {string} version
 */
export function noteServerVersion(version) {
    const { phase, from, askedAt } = serverUpdateProgress;
    if ((phase === 'updating' || phase === 'unchanged') && compareForkVersions(version, from) > 0) {
        setProgress({ phase: 'updated', from, to: version, askedAt });
    }
}

/** Whether the request is still out: until it is answered, the server may tell of an earlier attempt's failure. */
let asking = false;

/**
 * Tells the progress what the server says of the release it should run, whose `failure` ends the update.
 *
 * @param {{ version: string; failure?: { reason: string; detail: string } } | null} update
 */
export function noteServerUpdateFailure(update) {
    const { phase, from, to, askedAt } = serverUpdateProgress;
    if (!asking && update?.failure && (phase === 'updating' || phase === 'unchanged') && update.version === to) {
        setProgress({ phase: 'failed', from, to, askedAt, failure: update.failure });
    }
}

/**
 * @param {object} options
 * @param {() => Promise<void>} options.refresh Reads the server's update info, handing its version to
 *   `noteServerVersion` and its update to `noteServerUpdateFailure`; must settle within seconds when the server is away
 * @param {(phase: 'updated' | 'unchanged' | 'failed') => void} options.onEnd
 */
export function useServerUpdate({ refresh, onEnd }) {
    let pollTimer = null;
    let deadlineTimer = null;
    let polling = false;

    async function poll() {
        if (polling) {
            return;
        }
        polling = true;
        await refresh().finally(() => (polling = false));
    }

    async function endAtDeadline() {
        await refresh();
        const { phase, from, to, askedAt } = serverUpdateProgress;
        if (phase === 'updating') {
            setProgress({ phase: 'unchanged', from, to, askedAt });
        }
    }

    function stopTimers() {
        clearInterval(pollTimer);
        clearTimeout(deadlineTimer);
    }

    /**
     * Asks the server to update itself.
     *
     * @param {{ from: string; to: string }} versions In full, e.g. `20261114.25.0`
     */
    async function startUpdate({ from, to }) {
        const askedAt = Date.now();
        setProgress({ phase: 'updating', from, to, askedAt });
        let reply;
        asking = true;
        try {
            reply = await window.serverUpdateService.request();
        } catch {
            reply = { state: 'failed', reason: 'not_sent', detail: '' };
        } finally {
            asking = false;
        }
        if (serverUpdateProgress.phase !== 'updating' || serverUpdateProgress.askedAt !== askedAt) {
            return;
        }
        if (reply.state === 'failed') {
            setProgress({
                phase: 'failed',
                from,
                to,
                askedAt,
                failure: { reason: reply.reason, detail: reply.detail }
            });
        } else if (reply.state === 'noUpdate' || reply.state === 'notConfigured') {
            // The panel was out of date, perhaps because the server has been updated since: show it as it is now.
            await refresh();
            if (serverUpdateProgress.phase === 'updating') {
                setProgress({});
            }
        }
        // Otherwise it was asked, by this press or an earlier one, or the answer was lost on the way.
    }

    watch(
        () => (serverUpdateProgress.phase === 'updating' ? serverUpdateProgress.askedAt : 0),
        (askedAt) => {
            stopTimers();
            if (askedAt) {
                pollTimer = setInterval(poll, POLL_MS);
                deadlineTimer = setTimeout(endAtDeadline, Math.max(0, askedAt + UPDATE_DEADLINE_MS - Date.now()));
            }
        },
        { immediate: true }
    );
    watch(
        () => serverUpdateProgress.phase,
        (phase) => {
            if (phase === 'updated' || phase === 'unchanged' || phase === 'failed') {
                onEnd(phase);
            }
        }
    );
    onScopeDispose(stopTimers);

    return { startUpdate };
}

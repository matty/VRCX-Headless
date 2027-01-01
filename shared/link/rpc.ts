/**
 * The link's RPC (docs/architecture/sync-channel.md): every call carries a random
 * request id in `X-Vrcx-Request`, kept across its retries, so the server
 * runs a repeated write once and answers the repeat from its record.
 *
 * A call is retried on a lost or refused request, a timeout or a 5xx, for
 * a minute. When the minute is up, a change no attempt can have reached
 * the server with is "not saved"; any other is of unknown outcome, and the
 * link keeps its id and asks the server what became of it once the sync
 * channel is back. Upstream callers see the same `Error` rejections as
 * before; the toasts make a failure visible where a caller drops its promise.
 */
import { randomId as newRandomId } from './random-id.ts';
import { decodeRpcValue, stringifyRpc } from '../protocol/codec.ts';
import { CONFIG_READS, DB_MAINTENANCE_METHODS } from '../protocol/access.ts';
import { dbManifestEntry } from '../protocol/db-manifest.ts';
import type { LinkState, SavingProgress, ToastLevel } from './actions.ts';
import { readTwinFor } from './read-twins.ts';
import type { LinkTransport, RpcTransportResult } from './transport.ts';

export type RpcTarget =
    | 'db'
    | 'config'
    | 'webapi'
    | 'update'
    | 'usercache'
    | 'entitycache'
    | 'tempAutoAccept'
    | 'awaySummary'
    | 'recap';

/** The code of the error for a call that only reads and whose reply was lost: it may have run. */
export const LOST_REPLY = 'lostReply';

export const RPC_TIMINGS = {
    attemptTimeoutMs: 30_000,
    /** For a recap: a year of a large database takes a slow server longer. The desktop allows no more than this. */
    recapTimeoutMs: 120_000,
    /** How long a call is retried, from its first attempt. */
    windowMs: 60_000,
    backoffFirstMs: 500,
    backoffMaxMs: 5_000,
    /** A change still being tried after this long is reported as slow (`onSaving`). */
    slowAfterMs: 2_000,
    /** How often it is reported again while its first attempt has no answer. */
    hangingEveryMs: 5_000,
    /** `request.status` answers "running" at most this often in a row before the link waits for the next connection. */
    runningAsksMax: 15
};

/** What the user is told; each call shows at most one, and a kept id one more when it is settled. */
export const RPC_TOASTS = {
    notSaved: 'Your change was not saved: the VRCX server could not be reached.',
    mayNotBeSaved: 'Your change may not be saved; checking when the VRCX server is back.',
    saved: 'Your change was saved.',
    savedNoReply: 'Your change was saved, but its result can no longer be shown. Reload to see it.',
    notSavedWith: (error: string) => `Your change was not saved: ${error}`,
    neverArrived: 'Your change was not saved: the VRCX server never received it.',
    interrupted: 'The outcome of your change is unknown: the VRCX server stopped while making it.',
    expired: 'The outcome of your change is unknown; check whether the change is there.'
};

type Timers = { setTimeout: (fn: () => void, ms: number) => unknown };

/** An `Error`, as upstream callers expect, with the reply code when there was one, and `current` with `staleBase`. */
export class LinkRpcError extends Error {
    code: string | undefined;
    current?: unknown;
    /** The link showed a toast for this failure, so the unhandled-rejection reporter must not show another. */
    alreadyToasted?: boolean;
    constructor(message: string, code?: string, current?: unknown) {
        super(message);
        this.name = 'LinkRpcError';
        this.code = code;
        if (current !== undefined) {
            this.current = current;
        }
    }
}

/** Whether the server keeps no record of this call: it only reads. Mirrors the server's own classing. */
export function isReadCall(target: string, method: string, args: readonly unknown[]): boolean {
    switch (target) {
        case 'db':
            return dbManifestEntry(method)?.class === 'read';
        case 'config':
            return CONFIG_READS.includes(method);
        case 'webapi': {
            const verb = (args[0] as { method?: unknown } | undefined)?.method;
            return typeof verb !== 'string' || verb.toUpperCase() === 'GET';
        }
        case 'tempAutoAccept':
            return method === 'get';
        default:
            return true;
    }
}

/** One attempt's result: a value, a failure not to retry, or a reason to try again. */
type Attempt =
    | { kind: 'value'; value: unknown }
    | { kind: 'fail'; error: LinkRpcError; toast?: [ToastLevel, string]; signedOut?: 'server' | 'other' }
    | { kind: 'bodyUnavailable'; error: string }
    | { kind: 'retry'; mayHaveRun: boolean; error: string };

function parseReply(
    body: string
): { ok?: boolean; result?: unknown; error?: string; code?: string; current?: unknown } | null {
    try {
        const parsed = JSON.parse(body);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
}

function classify(result: RpcTransportResult, name: string, write: boolean): Attempt {
    if (result.kind === 'refused') {
        return { kind: 'retry', mayHaveRun: false, error: 'connection refused' };
    }
    if (result.kind === 'unknown') {
        return { kind: 'retry', mayHaveRun: true, error: result.error };
    }
    const reply = parseReply(result.body);
    if (result.status >= 500) {
        // `notStarted`: the server is booting or stopping and dispatched nothing.
        const notStarted = result.status === 503 && reply?.code === 'notStarted';
        return { kind: 'retry', mayHaveRun: !notStarted, error: `answered ${result.status}` };
    }
    if (result.status === 401) {
        return {
            kind: 'fail',
            error: new LinkRpcError('Not authenticated with the VRCX server'),
            // Only the server's own words end the session: a proxy in front of it can answer 401 too.
            signedOut: reply?.error === 'Not authenticated' ? 'server' : 'other'
        };
    }
    if (result.status === 413) {
        return { kind: 'fail', error: new LinkRpcError(`RPC request too large: ${name}`) };
    }
    if (reply === null) {
        return { kind: 'fail', error: new LinkRpcError(`RPC ${name} answered ${result.status} without JSON`) };
    }
    if (reply.ok) {
        return { kind: 'value', value: decodeRpcValue(reply.result) };
    }
    const error = new LinkRpcError(
        reply.error ?? 'RPC call failed',
        typeof reply.code === 'string' ? reply.code : undefined,
        reply.current
    );
    switch (reply.code) {
        case 'bodyUnavailable':
            return { kind: 'bodyUnavailable', error: error.message };
        case 'doneNoBody':
            return { kind: 'fail', error, toast: write ? ['success', RPC_TOASTS.savedNoReply] : undefined };
        case 'unknownOutcome':
            return { kind: 'fail', error, toast: write ? ['warning', RPC_TOASTS.interrupted] : undefined };
        default:
            return { kind: 'fail', error };
    }
}

/** A change whose outcome is unknown, kept until the server says what became of it. */
type Kept = { firstAttemptAt: number; checking: boolean };

export function createLinkRpc({
    transport,
    clientId,
    toast,
    onSaving = () => {},
    onSignedOut = () => {},
    state,
    timers,
    now = () => Date.now(),
    randomId = () => newRandomId(),
    log = console
}: {
    transport: LinkTransport;
    clientId: string;
    toast: (level: ToastLevel, text: string) => void;
    onSaving?: (progress: SavingProgress) => void;
    /** The server does not know this client's session, asked twice. */
    onSignedOut?: () => void;
    state: () => LinkState;
    timers: Timers;
    /** The wall clock: it keeps counting while the machine sleeps, as `heldFor` must. */
    now?: () => number;
    randomId?: () => string;
    log?: Pick<Console, 'warn'>;
}) {
    const kept = new Map<string, Kept>();

    /** The changes reported as slow and not ended yet. */
    const slow = new Set<string>();

    function reportSaving(attempt: number, firstAttemptAt: number, outcome?: SavingProgress['outcome']) {
        const waitedMs = Math.max(0, now() - firstAttemptAt);
        onSaving({
            waiting: slow.size,
            attempt,
            waitedMs,
            limitMs: RPC_TIMINGS.windowMs,
            ...(outcome ? { outcome } : {})
        });
    }

    /** Shows what became of a call, and marks its error so nothing else reports it. */
    function shown(error: LinkRpcError, level: ToastLevel, text: string): LinkRpcError {
        toast(level, text);
        error.alreadyToasted = true;
        return error;
    }

    function sleep(ms: number) {
        return new Promise<void>((resolve) => timers.setTimeout(resolve, ms));
    }

    function refuseIfStopped() {
        const current = state();
        if (current === 'versionMismatch') {
            throw new LinkRpcError('versionMismatch: this client and the server speak different protocols');
        }
        if (current === 'stopped') {
            throw new LinkRpcError('The sync link has stopped; reload to reconnect to the VRCX server');
        }
    }

    /** @param extra Fields of the request beside its arguments, such as a setting's `base` version. */
    async function call(
        target: string,
        method: string,
        args: unknown[] = [],
        extra: { base?: number } = {}
    ): Promise<any> {
        refuseIfStopped();
        const name = `${target}.${method}`;
        const id = randomId();
        const write = !isReadCall(target, method, args);
        const body = stringifyRpc({ target, method, args, ...extra });
        const headers = { 'X-Vrcx-Client': clientId, 'X-Vrcx-Request': id };
        const timeoutMs =
            target === 'db' && DB_MAINTENANCE_METHODS.includes(method)
                ? null
                : target === 'recap'
                  ? RPC_TIMINGS.recapTimeoutMs
                  : RPC_TIMINGS.attemptTimeoutMs;
        const firstAttemptAt = now();
        let delay = RPC_TIMINGS.backoffFirstMs;
        let mayHaveRun = false;
        let lastError = '';
        let attempts = 0;
        let refusedOnce = false;
        const endSlow = (outcome: 'saved' | 'failed') => {
            if (slow.delete(id)) {
                reportSaving(attempts, firstAttemptAt, outcome);
            }
        };
        // The first attempt can hang for its whole timeout. Not for what waits on VRChat or on a long job: slow there is
        // no sign that the server is away.
        const reportHanging = () => {
            if (attempts === 0) {
                slow.add(id);
                reportSaving(1, firstAttemptAt);
                timers.setTimeout(reportHanging, RPC_TIMINGS.hangingEveryMs);
            }
        };
        if (write && target !== 'webapi' && timeoutMs !== null) {
            timers.setTimeout(reportHanging, RPC_TIMINGS.slowAfterMs);
        }
        for (;;) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- each attempt follows the last's failure
            let attempt = classify(await transport.rpc(body, headers, { timeoutMs }), name, write);
            attempts += 1;
            if (attempt.kind === 'fail' && attempt.signedOut === 'server') {
                if (refusedOnce) {
                    onSignedOut();
                } else {
                    // Another tab may be renewing the session: the old one is refused a moment before the browser has
                    // the new cookie. Asked again after the back-off, under its checks; a 401 ran nothing.
                    refusedOnce = true;
                    attempt = { kind: 'retry', mayHaveRun: false, error: 'answered 401' };
                }
            }
            if (attempt.kind === 'value') {
                endSlow('saved');
                return attempt.value;
            }
            if (attempt.kind === 'fail') {
                endSlow('failed');
                if (attempt.signedOut && write && mayHaveRun) {
                    // An earlier attempt may have run: its outcome is unknown, not refused.
                    break;
                }
                throw attempt.toast ? shown(attempt.error, ...attempt.toast) : attempt.error;
            }
            if (attempt.kind === 'bodyUnavailable') {
                endSlow('failed');
                const lost = () => {
                    const error = new LinkRpcError(attempt.error, 'bodyUnavailable');
                    return write ? shown(error, 'success', RPC_TOASTS.savedNoReply) : error;
                };
                const twin = readTwinFor(target, method, args);
                if (twin) {
                    try {
                        // oxlint-disable-next-line eslint/no-await-in-loop -- returns: the loop ends here
                        return await call(target, method, twin);
                    } catch {
                        throw lost();
                    }
                }
                throw lost();
            }
            mayHaveRun ||= attempt.mayHaveRun;
            lastError = attempt.error;
            if (now() - firstAttemptAt + delay > RPC_TIMINGS.windowMs) {
                break;
            }
            if (write && now() - firstAttemptAt >= RPC_TIMINGS.slowAfterMs) {
                slow.add(id);
                reportSaving(attempts, firstAttemptAt);
            }
            // oxlint-disable-next-line eslint/no-await-in-loop -- the back-off between attempts
            await sleep(delay);
            delay = Math.min(delay * 2, RPC_TIMINGS.backoffMaxMs);
            if (now() - firstAttemptAt > RPC_TIMINGS.windowMs) {
                // The machine slept through the window: a resend now could repeat a change long given up on, so
                // what became of it is asked instead.
                break;
            }
            if (write && mayHaveRun && (state() === 'stopped' || state() === 'versionMismatch')) {
                // The link stopped after an attempt that may have run: say the outcome is unknown.
                break;
            }
            if (state() === 'stopped' || state() === 'versionMismatch') {
                endSlow('failed');
            }
            refuseIfStopped();
        }
        endSlow('failed');
        if (!mayHaveRun) {
            const error = new LinkRpcError(
                `Could not reach the VRCX server for ${name}${write ? '; the change was not saved' : ''}`,
                write ? 'notSaved' : undefined
            );
            throw write ? shown(error, 'error', RPC_TOASTS.notSaved) : error;
        }
        if (!write) {
            throw new LinkRpcError(`Lost the VRCX server's answer to ${name}: ${lastError}`, LOST_REPLY);
        }
        const entry: Kept = { firstAttemptAt, checking: false };
        kept.set(id, entry);
        const error = shown(
            new LinkRpcError(
                `Lost the VRCX server's answer to ${name}: ${lastError}; the change may not be saved`,
                'unknownOutcome'
            ),
            'warning',
            RPC_TOASTS.mayNotBeSaved
        );
        if (state() === 'connected') {
            // No `hello` is coming to prompt the question: ask now.
            void settle(id, entry);
        }
        throw error;
    }

    /**
     * Asks the server what became of one kept change, and says so. A failed
     * question is asked again after `retryDelay` while the link stays
     * connected, and at the next connection otherwise.
     */
    async function settle(id: string, entry: Kept, retryDelay = RPC_TIMINGS.backoffFirstMs) {
        entry.checking = true;
        let delay = RPC_TIMINGS.backoffFirstMs;
        let runningAsks = 0;
        let askAgain = false;
        try {
            for (;;) {
                const heldFor = Math.max(0, Math.round(now() - entry.firstAttemptAt));
                // oxlint-disable-next-line eslint/no-await-in-loop -- asked again only once the last answer said running
                const answer = await call('request', 'status', [id, heldFor]);
                if (answer?.state === 'running') {
                    runningAsks += 1;
                    if (runningAsks >= RPC_TIMINGS.runningAsksMax) {
                        // Still of unknown outcome: kept, and asked about again on the next connection.
                        log.warn('A change is still running on the VRCX server; asking again on the next connection');
                        return;
                    }
                    // oxlint-disable-next-line eslint/no-await-in-loop -- the back-off before asking again
                    await sleep(delay);
                    delay = Math.min(delay * 2, RPC_TIMINGS.backoffMaxMs);
                    continue;
                }
                kept.delete(id);
                switch (answer?.state) {
                    case 'done':
                        if (answer.ok) {
                            toast('success', RPC_TOASTS.saved);
                        } else {
                            toast(
                                'error',
                                RPC_TOASTS.notSavedWith(answer.error ?? `the server answered ${answer.status}`)
                            );
                        }
                        return;
                    case 'none':
                        toast('error', RPC_TOASTS.neverArrived);
                        return;
                    case 'interrupted':
                        toast('warning', RPC_TOASTS.interrupted);
                        return;
                    default:
                        // `expired`, or an answer this link does not know: never claim it was not saved.
                        toast('warning', RPC_TOASTS.expired);
                        return;
                }
            }
        } catch (err) {
            log.warn('Could not ask the VRCX server what became of a change; asking again', err);
            askAgain = true;
        } finally {
            entry.checking = false;
        }
        if (askAgain && state() === 'connected') {
            timers.setTimeout(() => {
                if (state() === 'connected' && kept.get(id) === entry && !entry.checking) {
                    void settle(id, entry, Math.min(retryDelay * 2, RPC_TIMINGS.windowMs));
                }
            }, retryDelay);
        }
    }

    /** The sync channel is connected: ask about every change still of unknown outcome. */
    function onConnected() {
        for (const [id, entry] of kept) {
            if (!entry.checking) {
                void settle(id, entry);
            }
        }
    }

    return {
        call: (target: RpcTarget, method: string, args: unknown[] = [], extra: { base?: number } = {}) =>
            call(target, method, args, extra),
        onConnected,
        /** The ids still of unknown outcome. */
        get keptIds(): string[] {
            return [...kept.keys()];
        }
    };
}

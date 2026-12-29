/**
 * "While you were away": what friends did since somebody last used VRCX on any device
 * (docs/architecture/away-summary.md).
 *
 * The server decides it all, because only the server sees every device and stays running: clients report that somebody
 * used VRCX (`used`) or that it is on a screen (`seen`), ask for the summary (`get`) and dismiss it (`dismiss`), all on
 * the `awaySummary` RPC target. No client's clock is believed: a report says how long ago, within a limit.
 *
 * The state (`away-rules.ts`) is kept in a server-only config key: at every absence, outage and dismissal, and
 * otherwise every few minutes, never for a report alone. The rows themselves are read each time from the friend log and
 * the notifications (`away-query.ts`). A change is published as a new value of {@link AWAY_REVISION_KEY}, an ordinary
 * config key, so a client that does not know the summary ignores it.
 */
import { runAsServer } from '../rpc-caller.ts';
import { log } from '../log.ts';
import { MAX_ITEMS, readAwayItems, type AwayItem, type AwayKind, type AwaySources } from './away-query.ts';
import {
    dismiss,
    forget,
    HOUR_MS,
    liveSpans,
    MAX_USE_AGE_MS,
    MENTION_OUTAGE_MS,
    newState,
    noteDown,
    notePlaying,
    noteSeen,
    noteStart,
    noteUp,
    noteUse,
    outagesOf,
    parseState,
    prune,
    SAVE_EVERY_MS,
    SETTLE_MS,
    summaryWindows,
    type AwayState,
    type OutageKind
} from './away-rules.ts';

/** The server-only config key the state is kept in. */
export const AWAY_STATE_KEY = 'VRCXHeadless_AwayState';
/** Written by the server and read by clients: a new value means the summary changed. */
export const AWAY_REVISION_KEY = 'VRCXHeadless_AwayRevision';

export const TICK_MS = 30 * 1000;
/** Ticks this far apart mean the host slept, or the server was held up as long: nothing was recorded between them. */
const ASLEEP_MS = 3 * 60 * 1000;

export type AwayCard = {
    /** The absence the summary is about, and its end: the return, or now */
    since: number;
    until: number;
    /** What `dismiss` takes back: a dismissal covers what this summary could show and nothing later */
    asOf: number;
    outages: { from: number; to: number | null; kind: OutageKind }[];
    /** How many of each kind there are; `items` holds the newest of them */
    counts: Partial<Record<AwayKind, number>>;
    items: AwayItem[];
};
export type AwayAnswer = { revision: number; card: AwayCard | null };

export type AwaySummaryDeps = {
    config: {
        getString: (key: string, defaultValue: string | null) => Promise<string | null>;
        setString: (key: string, value: string) => Promise<unknown>;
    };
    sources: AwaySources;
    /** The shared settings: whether to keep a summary, and after how many hours away */
    enabled: () => boolean;
    hours: () => number;
    now?: () => number;
    setInterval?: (fn: () => void, ms: number) => unknown;
    clearInterval?: (timer: unknown) => void;
};

export type AwaySummary = ReturnType<typeof createAwaySummary>;

function checkTime(value: unknown, what: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw new TypeError(`awaySummary.${what} in milliseconds`);
    }
    return Math.floor(value);
}

function inBackground(work: Promise<unknown>) {
    void work.catch((err) => log.error('Could not store the away summary', { err }));
}

export function createAwaySummary(deps: AwaySummaryDeps) {
    const now = deps.now ?? Date.now;
    const { config, sources } = deps;
    /** Null until an account has signed in on this server; from then on the last one's. */
    let state: AwayState | null = null;
    let revision = 0;
    /** The signed-in account once its friends are loaded, or null; nobody else's summary is ever answered. */
    let account: string | null = null;
    /** Signed in, friends loaded and events arriving */
    let connected = false;
    /** Whether the person is in VRChat, which may be known before the account is */
    let isPlaying = false;
    let startedAt = now();
    let lastTick = now();
    let savedAt = 0;
    /** When the last catch-up is over and what it found can be shown. */
    let settlesAt: number | null = null;
    let timer: unknown = null;
    /** Writes run one at a time, so what is stored is always the last state. */
    let writes: Promise<unknown> = Promise.resolve();

    const minAbsence = () => (deps.enabled() ? deps.hours() * HOUR_MS : null);

    function write(key: string, value: () => string): Promise<unknown> {
        // As the server, whoever's call led here: the calling client is told of the change like the others.
        const run = writes.then(() => runAsServer(() => config.setString(key, value())));
        writes = run.catch(() => {});
        return run;
    }

    function save(): Promise<unknown> {
        if (state === null) {
            return Promise.resolve();
        }
        savedAt = now();
        state.aliveAt = savedAt;
        // Read when its turn comes: a later change may be stored with this one.
        return write(AWAY_STATE_KEY, () => JSON.stringify(state));
    }

    function publish(): Promise<unknown> {
        // Clients compare it with the one they hold, so it only has to differ.
        revision = Math.max(revision + 1, now());
        return write(AWAY_REVISION_KEY, () => String(revision));
    }

    function saveAndPublish(): Promise<unknown> {
        return Promise.all([save(), publish()]);
    }

    /** Tells clients to read again, if there is a summary they may be showing. */
    function refresh() {
        if (state !== null && liveSpans(state, now()).length > 0) {
            inBackground(publish());
        }
    }

    function tick() {
        const at = now();
        const slept = at - lastTick >= ASLEEP_MS ? lastTick : null;
        lastTick = at;
        if (state === null) {
            return;
        }
        if (state.lastUse > at) {
            // The clock was set back: the mark waits at the present, not in the future.
            state.lastUse = at;
        }
        if (slept !== null) {
            noteDown(state, slept, 'server');
            if (connected) {
                noteUp(state, at);
                settlesAt = at + SETTLE_MS;
            }
            inBackground(save());
        }
        if (prune(state, at)) {
            inBackground(saveAndPublish());
        }
        if (settlesAt !== null && at >= settlesAt) {
            settlesAt = null;
            refresh();
        }
        if (at - savedAt >= SAVE_EVERY_MS) {
            inBackground(save());
        }
    }

    async function answer(): Promise<AwayAnswer> {
        const at = now();
        if (state === null || account !== state.userId || !deps.enabled()) {
            return { revision, card: null };
        }
        const spans = liveSpans(state, at);
        const answered = revision;
        const windows = summaryWindows(state, at);
        const playing =
            state.playingFrom === null ? state.playing : [...state.playing, { from: state.playingFrom, to: at }];
        // As they are now: the state may change while the tables are read.
        const known = { outages: [...state.outages], down: state.down };
        const items = await readAwayItems(sources, windows, playing);
        if (items.length === 0) {
            return { revision: answered, card: null };
        }
        const counts: AwayCard['counts'] = {};
        for (const { kind } of items) {
            counts[kind] = (counts[kind] ?? 0) + 1;
        }
        return {
            revision: answered,
            card: {
                since: Math.min(...spans.map(({ from }) => from)),
                until: Math.max(...spans.map(({ to }) => to)),
                asOf: at,
                outages: outagesOf(
                    known,
                    spans,
                    items.map((item) => item.at),
                    at
                ),
                counts,
                // Favourites are named first, so none of them may be the one left out.
                items: [...items.filter((item) => item.favorite), ...items.filter((item) => !item.favorite)].slice(
                    0,
                    MAX_ITEMS
                )
            }
        };
    }

    return {
        /** Reads what the last run left. Called before anything signs in. */
        async load(): Promise<void> {
            startedAt = lastTick = now();
            revision = Number(await config.getString(AWAY_REVISION_KEY, null)) || 0;
            state = parseState(await config.getString(AWAY_STATE_KEY, null), now());
            if (state !== null) {
                noteStart(state);
                prune(state, now());
                await save();
            }
            const every = deps.setInterval ?? ((fn, ms) => setInterval(fn, ms).unref());
            timer = every(tick, TICK_MS);
        },

        /** The account changed: another one starts from now, with nothing of the last one's. Null for signed out. */
        setAccount(userId: string | null): void {
            account = userId;
            if (userId === null) {
                return;
            }
            if (state?.userId === userId) {
                refresh();
                return;
            }
            state = newState(userId, now());
            notePlaying(state, isPlaying, now());
            settlesAt = null;
            inBackground(saveAndPublish());
        },

        /** Whether what happens on VRChat reaches the server: signed in, friends loaded and the event stream open. */
        setConnected(next: boolean): void {
            if (next === connected) {
                return;
            }
            connected = next;
            if (state === null) {
                return;
            }
            const at = now();
            if (next) {
                if (state.down?.kind === 'server' && at - startedAt >= MENTION_OUTAGE_MS) {
                    // It ran for a while before VRChat was there.
                    state.down.kind = 'both';
                }
                noteUp(state, at);
                settlesAt = at + SETTLE_MS;
                refresh();
            } else {
                noteDown(state, at, 'vrchat');
            }
            inBackground(save());
        },

        /** Whether the person is in VRChat, which shows invites itself. */
        setPlaying(playing: boolean): void {
            isPlaying = playing;
            if (state !== null && playing !== (state.playingFrom !== null)) {
                notePlaying(state, playing, now());
                inBackground(save());
            }
        },

        /** A setting, or something else the summary is made of, changed. */
        changed(): void {
            if (state === null) {
                return;
            }
            if (deps.enabled()) {
                refresh();
            } else if (forget(state)) {
                inBackground(saveAndPublish());
            }
        },

        /** Stores the moment the server stopped, so an absence goes on across a restart. */
        async stop(): Promise<void> {
            if (timer !== null) {
                (deps.clearInterval ?? ((id) => clearInterval(id as ReturnType<typeof setInterval>)))(timer);
                timer = null;
            }
            if (state !== null) {
                state.stopped = true;
                await save();
            }
        },

        /** The RPC target. */
        target: {
            get(): Promise<AwayAnswer> {
                return answer();
            },
            /** Somebody used VRCX `ago` milliseconds ago. */
            async used(ago: unknown = 0): Promise<{ revision: number }> {
                const at = now() - Math.min(checkTime(ago, 'used takes how long ago it was'), MAX_USE_AGE_MS);
                if (state !== null && noteUse(state, at, minAbsence())) {
                    await saveAndPublish();
                }
                return { revision };
            },
            /** VRCX came on a screen, touched or not. */
            async seen(): Promise<{ revision: number }> {
                if (state !== null && noteSeen(state, now(), minAbsence())) {
                    await saveAndPublish();
                }
                return { revision };
            },
            /** Dismisses the summary answered with `asOf`, on every device. Doing it twice changes nothing. */
            async dismiss(asOf: unknown): Promise<AwayAnswer> {
                const until = Math.min(checkTime(asOf, 'dismiss takes the time of the summary'), now());
                if (state !== null) {
                    dismiss(state, until, now());
                    await saveAndPublish();
                }
                return answer();
            }
        }
    };
}

let installed: AwaySummary | null = null;

/** Makes the summary the `awaySummary` RPC target answers from; null removes it, once its state is stored. */
export async function installAwaySummary(next: AwaySummary | null): Promise<void> {
    const last = installed;
    installed = next;
    await last?.stop();
}

/** The RPC target, or null before the server has loaded the state. */
export function awaySummaryTarget(): AwaySummary['target'] | null {
    return installed?.target ?? null;
}

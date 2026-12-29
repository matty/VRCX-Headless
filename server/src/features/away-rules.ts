/**
 * The rules of the "While you were away" summary, as plain functions on the state the server keeps
 * (`away-summary.ts` runs them, docs/architecture/away-summary.md explains them).
 *
 * `lastUse` is the mark: everything up to it was there to be seen. It moves forward only, on the server's clock, when
 * a client says somebody used VRCX. The stretch between two uses that are far enough apart is an absence (`spans`),
 * which is kept until it is dismissed or a day has passed since the return.
 */

export type Span = { from: number; to: number };

/** Why the server could not record what happened: not running, no VRChat connection, or one after the other. */
export type OutageKind = 'server' | 'vrchat' | 'both';
export type Outage = Span & { kind: OutageKind };

export type AwayState = {
    /** The account all of it is about */
    userId: string;
    /** The last time somebody used VRCX, on any device: the mark */
    lastUse: number;
    /** The last time the server is known to have run */
    aliveAt: number;
    /** Whether `aliveAt` is the moment it was stopped, not the last time it happened to save */
    stopped: boolean;
    /** Whether VRCX was opened, but not touched, during the absence still running */
    shown: boolean;
    /** Absences that ended and were not dismissed */
    spans: Span[];
    /** Outages with the catch-up after them: what that finds arrives without a word, so nobody has seen it */
    quiet: Span[];
    /** Outages long enough to mention */
    outages: Outage[];
    /** The outage still running; `slack` is how much earlier than the truth `from` may be */
    down: { from: number; kind: OutageKind; slack: number } | null;
    /** When the person was in VRChat, which showed them their invites itself */
    playing: Span[];
    playingFrom: number | null;
};

export const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
/** An absence is forgotten this long after the return, seen or not. */
export const KEEP_MS = 24 * HOUR_MS;
/** How long after VRChat is back the catch-up may still find things (`ingest/catch-up-scope.ts` marks it as long). */
export const SETTLE_MS = 2 * MINUTE_MS;
/** A shorter outage loses nothing worth a line. */
export const MENTION_OUTAGE_MS = 2 * MINUTE_MS;
/** How often the state is saved while nothing happens: a crash loses at most this much of what the server knew. */
export const SAVE_EVERY_MS = 5 * MINUTE_MS;
/** The oldest use a client may report, so a reply that was lost for a while still counts. */
export const MAX_USE_AGE_MS = 10 * MINUTE_MS;

/** Bounds on what is stored. An absence takes an hour or more and is kept for a day, so spans never get there. */
const MAX_SPANS = 48;
const MAX_QUIET = 20;
const MAX_OUTAGES = 20;
const MAX_PLAYING = 100;

export function newState(userId: string, now: number): AwayState {
    return {
        userId,
        lastUse: now,
        aliveAt: now,
        stopped: false,
        shown: false,
        spans: [],
        quiet: [],
        outages: [],
        down: null,
        playing: [],
        playingFrom: null
    };
}

const isTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const KINDS: readonly unknown[] = ['server', 'vrchat', 'both'] satisfies OutageKind[];

function readSpans<T extends Span>(value: unknown, limit: number, isValid: (item: any) => boolean = () => true): T[] {
    const spans = Array.isArray(value) ? value : [];
    return spans
        .filter((span) => isTime(span?.from) && isTime(span?.to) && span.from < span.to && isValid(span))
        .slice(-limit);
}

/** The stored state, or null for anything but one: the summary then starts from now. */
export function parseState(raw: string | null, now: number): AwayState | null {
    let value: any;
    try {
        value = raw === null ? null : JSON.parse(raw);
    } catch {
        return null;
    }
    if (typeof value?.userId !== 'string' || value.userId === '' || !isTime(value.lastUse) || !isTime(value.aliveAt)) {
        return null;
    }
    const down = value.down;
    return {
        userId: value.userId,
        // A clock set back since would otherwise hold the mark in the future.
        lastUse: Math.min(value.lastUse, now),
        aliveAt: Math.min(value.aliveAt, now),
        stopped: value.stopped === true,
        shown: value.shown === true,
        spans: readSpans(value.spans, MAX_SPANS),
        quiet: readSpans(value.quiet, MAX_QUIET),
        outages: readSpans<Outage>(value.outages, MAX_OUTAGES, (outage) => KINDS.includes(outage.kind)),
        down: isTime(down?.from) && KINDS.includes(down.kind) ? { ...down, slack: Number(down.slack) || 0 } : null,
        playing: readSpans(value.playing, MAX_PLAYING),
        playingFrom: isTime(value.playingFrom) ? value.playingFrom : null
    };
}

/** The server started again: nothing was recorded since it last ran, until it is connected (`noteUp`). */
export function noteStart(state: AwayState): void {
    if (state.down) {
        state.down.kind = 'both';
    } else {
        state.down = { from: state.aliveAt, kind: 'server', slack: state.stopped ? 0 : SAVE_EVERY_MS };
    }
    if (state.playingFrom !== null) {
        // Not known from here on, and an invite too many is better than one too few.
        addSpan(state.playing, { from: state.playingFrom, to: state.aliveAt }, MAX_PLAYING);
        state.playingFrom = null;
    }
    state.stopped = false;
}

export function noteDown(state: AwayState, at: number, kind: OutageKind): void {
    state.down ??= { from: at, kind, slack: 0 };
}

/** Connected again. What the catch-up still finds belongs to the outage. */
export function noteUp(state: AwayState, at: number): void {
    const { down } = state;
    if (!down) {
        return;
    }
    state.down = null;
    addSpan(state.quiet, { from: down.from, to: at + SETTLE_MS }, MAX_QUIET);
    if (at - down.from >= MENTION_OUTAGE_MS + down.slack) {
        state.outages.push({ from: down.from, to: at, kind: down.kind });
        state.outages.splice(0, state.outages.length - MAX_OUTAGES);
    }
}

/** Appends `span`, joined to the last one when they touch; over `limit`, the two oldest become one. */
function addSpan(spans: Span[], span: Span, limit: number): void {
    if (span.to <= span.from) {
        return;
    }
    const last = spans.at(-1);
    if (last && span.from <= last.to) {
        last.from = Math.min(last.from, span.from);
        last.to = Math.max(last.to, span.to);
        return;
    }
    spans.push(span);
    if (spans.length > limit) {
        const [first, second] = spans;
        spans.splice(0, 2, { from: first.from, to: second.to });
    }
}

export function notePlaying(state: AwayState, playing: boolean, at: number): void {
    if (playing) {
        state.playingFrom ??= at;
    } else if (state.playingFrom !== null) {
        addSpan(state.playing, { from: state.playingFrom, to: at }, MAX_PLAYING);
        state.playingFrom = null;
    }
}

/**
 * Somebody used VRCX at `at`: the mark moves there, and what lies between is an absence if it took long enough.
 *
 * @param minAbsence The shortest absence to keep, or null while the summary is switched off
 * @returns Whether an absence ended
 */
export function noteUse(state: AwayState, at: number, minAbsence: number | null): boolean {
    if (at <= state.lastUse) {
        return false;
    }
    const returned = minAbsence !== null && (state.shown || at - state.lastUse >= minAbsence);
    if (returned) {
        state.spans.push({ from: state.lastUse, to: at });
        state.spans.splice(0, state.spans.length - MAX_SPANS);
    }
    state.shown = false;
    state.lastUse = at;
    return returned;
}

/**
 * VRCX is on a screen, which may be a page that reloaded with nobody there: the summary shows, and the mark stays.
 *
 * @returns Whether that is new
 */
export function noteSeen(state: AwayState, now: number, minAbsence: number | null): boolean {
    if (state.shown || minAbsence === null || now - state.lastUse < minAbsence) {
        return false;
    }
    state.shown = true;
    return true;
}

/** The absences there is something to say about: those that ended, and one still running with VRCX open. */
export function liveSpans(state: AwayState, now: number): Span[] {
    return state.shown && now > state.lastUse ? [...state.spans, { from: state.lastUse, to: now }] : state.spans;
}

/** Outages of one of the absences, or from before it: later ones wait for the next absence. */
function quietOf(state: AwayState, spans: Span[]): Span[] {
    const end = spans.at(-1)?.to ?? -1;
    return state.quiet.filter((span) => span.from <= end);
}

/** The stretches of time the summary tells about, or none when there is nothing to tell. */
export function summaryWindows(state: AwayState, now: number): Span[] {
    const spans = liveSpans(state, now);
    return [...spans, ...quietOf(state, spans)];
}

/**
 * The outages worth a line in the summary; one still running has no end.
 *
 * @param spans The absences the summary is about
 * @param times When the things it lists happened: an outage outside the absences is told only with what was found after
 *   it
 */
export function outagesOf(
    state: Pick<AwayState, 'outages' | 'down'>,
    spans: readonly Span[],
    times: readonly number[],
    now: number
): { from: number; to: number | null; kind: OutageKind }[] {
    const during = (from: number, to: number) => spans.some((span) => from < span.to && to > span.from);
    const found = times.filter((at) => !isWithin(spans, at));
    const outages: { from: number; to: number | null; kind: OutageKind }[] = state.outages.filter(
        ({ from, to }) => during(from, to) || found.some((at) => isWithin([{ from, to: to + SETTLE_MS }], at))
    );
    const { down } = state;
    if (down && now - down.from >= MENTION_OUTAGE_MS + down.slack && during(down.from, now)) {
        outages.push({ from: down.from, to: null, kind: down.kind });
    }
    return outages;
}

const isLeft = (span: Span) => span.from < span.to;

/** Takes everything up to `asOf` away for good. What came later than the summary being dismissed stays. */
export function dismiss(state: AwayState, asOf: number, now: number): void {
    const told = new Set(quietOf(state, liveSpans(state, now)));
    const rest = (span: Span): Span => ({ from: Math.max(span.from, asOf), to: span.to });
    state.quiet = state.quiet.map((span) => (told.has(span) ? rest(span) : span)).filter(isLeft);
    // One still running ends here: dismissing it is a use.
    state.spans = liveSpans(state, now).map(rest).filter(isLeft);
    state.lastUse = Math.max(state.lastUse, state.shown ? now : asOf);
    state.shown = false;
}

/**
 * Forgets every absence, as switching the summary off does.
 *
 * @returns Whether there was one
 */
export function forget(state: AwayState): boolean {
    const had = state.shown || state.spans.length > 0;
    state.spans = [];
    state.quiet = [];
    state.shown = false;
    return had;
}

/**
 * Drops the absences that ended a day ago and what only they needed.
 *
 * @returns Whether an absence went
 */
export function prune(state: AwayState, now: number): boolean {
    const spans = state.spans.filter((span) => now - span.to < KEEP_MS);
    const expired = spans.length < state.spans.length;
    if (expired) {
        const gone = state.spans.filter((span) => !spans.includes(span));
        const told = new Set(quietOf(state, gone));
        // One that reaches into a later absence is still needed from there on.
        const next = spans[0]?.from ?? state.lastUse;
        const rest = (span: Span): Span => ({ from: Math.max(span.from, next), to: span.to });
        state.quiet = state.quiet.map((span) => (told.has(span) ? rest(span) : span)).filter(isLeft);
    }
    state.spans = spans;
    const oldest = Math.min(state.lastUse, ...state.spans.map(({ from }) => from), ...state.quiet.map((q) => q.from));
    state.outages = state.outages.filter((outage) => outage.to > oldest);
    state.playing = state.playing.filter((span) => span.to > oldest);
    return expired;
}

/** Whether `at` is in one of `spans`; an event at the very moment of a use was seen. */
export function isWithin(spans: readonly Span[], at: number): boolean {
    return spans.some((span) => at > span.from && at <= span.to);
}

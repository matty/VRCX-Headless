/**
 * The clients' `src/services/awaySummary.js`, where a VRCX server keeps the "While you were away" summary
 * (`server/src/features/away-summary.ts`): the summary as the server last answered it, and the reports that somebody
 * is using VRCX here. The web and desktop clients differ only in the RPC function they pass in.
 *
 * Two reports, neither with a time of this device's clock:
 *
 * - `used`, how long ago the last touch, key or mouse move was, sent at most once a minute;
 * - `seen`, that VRCX came on a screen. A page that reloads itself with nobody there says that too, so it brings the
 *   summary up without counting as being back.
 */
import { shallowRef } from 'vue';

export type AwayCard = { asOf: number; [key: string]: unknown };
type AwayAnswer = { revision: number; card: AwayCard | null };

/** The server's `used` and `seen` answer the revision; `get` and `dismiss` the summary too. */
type AwayCall = (method: string, args?: unknown[]) => Promise<any>;

export const REVISION_KEY = 'VRCXHeadless_AwayRevision';
export const REPORT_EVERY_MS = 60 * 1000;

const INPUTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];

export type ServerAwaySummary = ReturnType<typeof createServerAwaySummary>;

export function createServerAwaySummary(
    call: AwayCall,
    { now = Date.now, page = globalThis.document }: { now?: () => number; page?: Document } = {}
) {
    const awayCard = shallowRef<AwayCard | null>(null);
    let revision = 0;
    /** The newest question asked, so a late answer to an earlier one shows nothing. */
    let asked = 0;
    /** Off once an older server says it has no such target, until the next connection. */
    let isKept = true;
    let lastInput: number | null = null;
    let reportedAt = -Infinity;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pointer = '';
    /** The dismissal under way: a summary read before the server has heard of it would come back for a moment. */
    let dismissing: Promise<void> | null = null;

    async function ask(method: string, args: unknown[] = []): Promise<any> {
        if (!isKept) {
            return null;
        }
        try {
            return await call(method, args);
        } catch (err) {
            if (/Unknown RPC (target|method)/.test(String(err))) {
                isKept = false;
                return null;
            }
            throw err;
        }
    }

    /** Shows what `answered` holds, unless something newer was asked for since. */
    async function show(answered: Promise<AwayAnswer | null>): Promise<void> {
        const question = ++asked;
        const answer = await answered;
        if (question === asked) {
            revision = Math.max(revision, answer?.revision ?? 0);
            awayCard.value = answer?.card ?? null;
        }
    }

    /** A later connection or change asks again, so a failure here is only noted. */
    async function load(): Promise<void> {
        await dismissing;
        await show(ask('get')).catch((err) => console.warn('Could not read the away summary:', err));
    }

    /** @returns The summary's revision, or 0 when the server did not answer */
    async function tell(method: 'used' | 'seen', args: unknown[] = []): Promise<number> {
        try {
            return Number((await ask(method, args))?.revision) || 0;
        } catch (err) {
            console.warn('Could not tell the server VRCX is in use:', err);
            return 0;
        }
    }

    async function reportUsed(ago: number): Promise<void> {
        if ((await tell('used', [ago])) > revision) {
            await load();
        }
    }

    /** On a screen: says so and reads again, as what happens meanwhile makes no new revision. */
    async function look(): Promise<void> {
        await tell('seen');
        await load();
    }

    function reportUse() {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
        if (lastInput !== null) {
            const ago = Math.max(0, now() - lastInput);
            lastInput = null;
            reportedAt = now();
            void reportUsed(ago);
        }
    }

    function onInput(event: Event) {
        if (event.type === 'pointermove') {
            // The browser makes one up when the page moves under a mouse that lies still.
            const { screenX, screenY } = event as PointerEvent;
            const position = `${screenX},${screenY}`;
            if (position === pointer) {
                return;
            }
            pointer = position;
        }
        lastInput = now();
        const wait = reportedAt + REPORT_EVERY_MS - lastInput;
        if (wait <= 0) {
            reportUse();
        } else {
            timer ??= setTimeout(reportUse, Math.min(wait, REPORT_EVERY_MS));
        }
    }

    function onVisibility() {
        if (page.visibilityState === 'visible') {
            void look();
        } else {
            // The last minute counts too, and a hidden page may be stopped at any moment.
            reportUse();
        }
    }

    return {
        awayCard,

        /** Starts watching for somebody using this page. */
        start(): void {
            for (const type of INPUTS) {
                page?.addEventListener?.(type, onInput, { capture: true, passive: true });
            }
            page?.addEventListener?.('visibilitychange', onVisibility);
        },

        /** The page reached the server: says it is here, and reads what it missed. */
        async connected(): Promise<void> {
            isKept = true;
            await (page?.visibilityState === 'visible' ? look() : load());
        },

        /** The server says the summary changed. */
        revisionChanged(next: unknown): void {
            if (Number(next) > revision) {
                void load();
            }
        },

        /** Takes the summary away here at once, and on every device; it comes back if the server never heard. */
        async dismissAwayCard(this: void): Promise<void> {
            const card = awayCard.value;
            if (card === null) {
                return;
            }
            awayCard.value = null;
            dismissing = show(ask('dismiss', [card.asOf])).catch((err) => {
                console.warn('Could not dismiss the away summary:', err);
                awayCard.value ??= card;
            });
            await dismissing;
            dismissing = null;
        }
    };
}

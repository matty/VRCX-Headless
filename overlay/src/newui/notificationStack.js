/**
 * The pop-up notifications of the New UI (docs/new-ui.md, "Pop-up notifications"): which cards are up, how long each
 * has left, and what counts as the same one again. `components/NotificationStack.vue` draws them.
 *
 * Every call site still raises a vue-sonner toast. This reads vue-sonner's list and closes through it, so what holds
 * a toast's id can go on updating and dismissing it.
 */
import { markRaw, reactive, toRaw } from 'vue';

/** How many cards show at one edge of the screen; the rest wait, and their time does not run. */
export const MAX_SHOWN = 3;
/** What a card has left at least when the pointer leaves. */
export const MIN_AFTER_PAUSE_MS = 2000;

const QUICK_MS = 3000;
const NORMAL_MS = 6000;
const ERROR_MS = 12000;
/** A confirmation longer than this takes more than the quick time to read. */
const QUICK_LENGTH = 48;

/**
 * @param {unknown} value
 * @returns {string} The text of a title or description, or nothing for a component
 */
export function textOf(value) {
    if (typeof value === 'string' || typeof value === 'number') {
        return String(value);
    }
    if (typeof value === 'function' && value.length === 0) {
        try {
            const result = value();
            return typeof result === 'string' ? result : '';
        } catch {
            return '';
        }
    }
    return '';
}

/**
 * How long a toast stays, in milliseconds. What is still going on stays until it is done.
 *
 * @param {any} toast
 */
export function lifetimeOf(toast) {
    if (toast.type === 'loading') {
        return Infinity;
    }
    if (typeof toast.duration === 'number') {
        return toast.duration;
    }
    if (toast.type === 'error') {
        return ERROR_MS;
    }
    const length = textOf(toast.title).length + textOf(toast.description).length;
    return toast.type === 'success' && length > 0 && length <= QUICK_LENGTH ? QUICK_MS : NORMAL_MS;
}

/** What makes two toasts the same one again, or null for one that always has a card of its own. */
function repeatKey(toast) {
    const title = typeof toast.title === 'string' ? toast.title : '';
    if (
        !title ||
        toast.action ||
        toast.cancel ||
        toast.onDismiss ||
        toast.onAutoClose ||
        toast.component ||
        !Number.isFinite(lifetimeOf(toast)) ||
        (toast.description && typeof toast.description !== 'string')
    ) {
        return null;
    }
    return JSON.stringify([toast.type, title, toast.description ?? '', toast.position ?? '']);
}

/**
 * @typedef {object} StackCard
 * @property {string} key Its own name in the list, which outlives the toast's id when a repeat joins it
 * @property {(string | number)[]} ids Every toast it stands for; more than one when the same was raised again
 * @property {any} toast The latest of them
 * @property {string | null} repeat
 * @property {number} total Milliseconds; Infinity for one that stays
 * @property {number} left
 * @property {number} firstAt
 * @property {boolean} seen Whether it has been on screen
 */

/**
 * @param {object} options
 * @param {(id: string | number) => void} options.dismiss Tells vue-sonner a toast is gone
 * @param {string} [options.defaultPosition]
 * @param {() => number} [options.now]
 */
export function createNotificationStack({ dismiss, defaultPosition = 'top-center', now = () => Date.now() }) {
    const state = reactive({ cards: /** @type {StackCard[]} */ ([]), paused: false });
    /** The toast last taken for each id: vue-sonner replaces the object when it updates one. */
    const known = new Map();
    let made = 0;

    const positionOf = (card) => card.toast.position ?? defaultPosition;
    const cardOf = (id) => state.cards.find((card) => card.ids.includes(id));

    /** @returns {{ position: string; shown: StackCard[]; waiting: number }[]} */
    function groups() {
        const byPosition = new Map();
        for (const card of state.cards) {
            const position = positionOf(card);
            byPosition.set(position, [...(byPosition.get(position) ?? []), card]);
        }
        return [...byPosition].map(([position, cards]) => ({
            position,
            shown: cards.slice(0, MAX_SHOWN),
            waiting: Math.max(0, cards.length - MAX_SHOWN)
        }));
    }

    function restart(card, toast) {
        card.toast = markRaw(toast);
        card.repeat = repeatKey(toast);
        card.total = lifetimeOf(toast);
        card.left = card.total;
    }

    function receive(toast) {
        const own = cardOf(toast.id);
        if (own && own.ids.length === 1) {
            restart(own, toast);
            return;
        }
        if (own) {
            // One of several alike has changed, so it is no longer one of them.
            own.ids = own.ids.filter((id) => id !== toast.id);
        }
        const repeat = repeatKey(toast);
        const same = repeat && state.cards.find((card) => card.repeat === repeat);
        if (same) {
            same.ids.push(toast.id);
            restart(same, toast);
            return;
        }
        made += 1;
        const card = /** @type {StackCard} */ ({ key: `card-${made}`, ids: [toast.id], firstAt: now(), seen: false });
        restart(card, toast);
        if (state.paused) {
            // Below the others: what is under the pointer must not move.
            state.cards.push(card);
        } else {
            state.cards.unshift(card);
        }
    }

    function forget(id) {
        const card = cardOf(id);
        if (!card) {
            return;
        }
        card.ids = card.ids.filter((other) => other !== id);
        if (card.ids.length === 0) {
            state.cards = state.cards.filter((other) => other !== card);
        }
    }

    function markSeen() {
        for (const group of groups()) {
            for (const card of group.shown) {
                card.seen = true;
            }
        }
    }

    /**
     * Takes vue-sonner's list of what is up, newest first.
     *
     * @param {any[]} toasts
     */
    function sync(toasts) {
        const current = toasts.map((toast) => toRaw(toast));
        const ids = new Set(current.map((toast) => toast.id));
        for (const id of known.keys()) {
            if (!ids.has(id)) {
                known.delete(id);
                forget(id);
            }
        }
        for (const toast of current.toReversed()) {
            if (known.get(toast.id) !== toast) {
                known.set(toast.id, toast);
                receive(toast);
            }
        }
        markSeen();
    }

    function remove(card) {
        // The list may hold it through a proxy, so it is found by name.
        state.cards = state.cards.filter((other) => other.key !== card.key);
        for (const id of card.ids) {
            known.delete(id);
            dismiss(id);
        }
    }

    /** Closed by hand. */
    function close(card) {
        remove(card);
        card.toast.onDismiss?.(card.toast);
    }

    /**
     * Lets time pass for the cards on screen.
     *
     * @param {number} ms
     */
    function tick(ms) {
        if (state.paused) {
            return;
        }
        const expired = [];
        for (const group of groups()) {
            for (const card of group.shown) {
                card.left -= ms;
                if (card.left <= 0) {
                    expired.push(card);
                }
            }
        }
        for (const card of expired) {
            remove(card);
            card.toast.onAutoClose?.(card.toast);
        }
        markSeen();
    }

    /** @param {boolean} paused */
    function setPaused(paused) {
        if (state.paused === paused) {
            return;
        }
        state.paused = paused;
        if (paused) {
            return;
        }
        for (const card of state.cards) {
            card.left = Math.max(card.left, Math.min(MIN_AFTER_PAUSE_MS, card.total));
        }
        // What arrived out of sight in the meantime comes to the top, or cards that stay would hide it for good.
        const unseen = state.cards.filter((card) => !card.seen);
        state.cards = [...unseen.toReversed(), ...state.cards.filter((card) => card.seen)];
        markSeen();
    }

    return { state, groups, sync, close, remove, tick, setPaused };
}

/**
 * Whether a title or description is a component to render, rather than text.
 *
 * @param {unknown} value
 */
export function isComponent(value) {
    return Boolean(value) && typeof value !== 'string' && typeof value !== 'number' && !textOf(value);
}

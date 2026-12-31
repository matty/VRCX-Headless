/**
 * Boops that play over the page: which one is on now, and what becomes of one that arrives.
 * `components/BoopStage.vue` draws it; `boopEmoji.js` says what it looks like.
 *
 * A boop is VRChat's own notification, and stays one: this only shows it. It is not marked as read, so the bell counts
 * it, and it can be played again from the Notification Center.
 */
import { reactive, shallowRef } from 'vue';

import { isWatching } from './boopMode';

/** As upstream's store has it: something older is history that has just been read, not news. */
const NEWS_MS = 60_000;
const HANDLED_KEY = 'VRCXHeadless_boopsHandled';
const MAX_HANDLED = 50;

/**
 * @typedef {object} Play
 * @property {any} notification
 * @property {HTMLElement | null} from The button it was played from; null for one that has just arrived
 */

/** The boop on the page now. */
export const playing = shallowRef(/** @type {Play | null} */ (null));

/** Notification ids whose emoji is still on its way to its card, where its place is empty until it lands. */
export const inFlight = reactive(/** @type {Set<string>} */ (new Set()));

/** @param {any} notification @param {HTMLElement} from */
export function playBoop(notification, from) {
    playing.value = { notification, from };
}

/** @param {Play} play Only its own end counts: another may have taken its place */
export function endPlay(play) {
    if (playing.value === play) {
        playing.value = null;
    }
}

function readHandled() {
    try {
        const stored = JSON.parse(sessionStorage.getItem(HANDLED_KEY) ?? '[]');
        return Array.isArray(stored) ? stored : [];
    } catch {
        return [];
    }
}

/** Remembers it over a reload, which reads the last minute's boops again. */
function isFirstTime(id) {
    const handled = readHandled();
    if (handled.includes(id)) {
        return false;
    }
    try {
        sessionStorage.setItem(HANDLED_KEY, JSON.stringify([...handled, id].slice(-MAX_HANDLED)));
    } catch {
        // Without storage a reload within the minute can play it again.
    }
    return true;
}

/**
 * @param {any} notification One the store has just taken in
 * @param {{ isQuiet: boolean; showCard: (notification: any) => void; hasCard: (senderId: string) => boolean }} context
 */
export function receiveBoop(notification, { isQuiet, showCard, hasCard }) {
    if (notification?.type !== 'boop' || notification.seen) {
        return;
    }
    const at = Date.parse(notification.created_at ?? notification.createdAt);
    if (!(Date.now() - at < NEWS_MS) || !isFirstTime(notification.id)) {
        return;
    }
    // Do Not Disturb keeps upstream's notifications quiet too.
    if (isQuiet || !isWatching()) {
        return;
    }
    // While one plays, or its sender's card is still up, the card says enough.
    if (playing.value || hasCard(notification.senderUserId)) {
        showCard(notification);
        return;
    }
    playing.value = { notification, from: null };
}

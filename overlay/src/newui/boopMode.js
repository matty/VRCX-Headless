/**
 * When a boop plays over the page by itself: `focused`, the default, only while you are looking at the app; `visible`
 * also while its window is on screen but another has the focus; `never`. One that does not play waits in the
 * Notification Center. Kept on the device, as it depends on how its screen is used.
 */
import { readonly, ref } from 'vue';

export const BOOP_MODE_STORAGE_KEY = 'VRCXHeadless_newUiBoops';
export const BOOP_MODES = ['focused', 'visible', 'never'];

/** A value this version does not know is the default. */
const known = (value) => (BOOP_MODES.includes(value) ? value : BOOP_MODES[0]);

function readStored() {
    try {
        return known(localStorage.getItem(BOOP_MODE_STORAGE_KEY));
    } catch {
        return BOOP_MODES[0];
    }
}

const current = ref(readStored());
export const boopMode = readonly(current);

/** @param {string} value One of BOOP_MODES */
export function setBoopMode(value) {
    current.value = known(value);
    try {
        localStorage.setItem(BOOP_MODE_STORAGE_KEY, current.value);
    } catch {
        // Storage blocked or full: the choice still holds until the app closes.
    }
}

/** @returns {boolean} Whether a boop that arrives now plays by itself */
export function isWatching() {
    if (current.value === 'never' || document.visibilityState !== 'visible') {
        return false;
    }
    return current.value === 'visible' || document.hasFocus();
}

/**
 * Fork-owned: whether this device shows the dark app icon, a black bubble with a white X. Off until switched on, and
 * never by itself: it follows neither the app's theme nor the system's.
 *
 * It belongs to the device, whose taskbar it has to suit, so it is kept in `localStorage` and has no row in
 * `shared/protocol/settings-keys.ts`. The desktop client is told as well, for its tray and window
 * (src-electron/darkIcon.js); a browser tab's icon follows it in client-web/shims/favicon.ts.
 */
import { readonly, ref } from 'vue';

export const DARK_ICON_STORAGE_KEY = 'VRCXHeadless_darkIcon';

function readStored() {
    try {
        return localStorage.getItem(DARK_ICON_STORAGE_KEY) === 'true';
    } catch {
        return false;
    }
}

const dark = ref(readStored());

function tellDesktop() {
    /** @type {any} */ (globalThis).electron?.setDarkIcon?.(dark.value);
}

tellDesktop();

export const isDarkIcon = readonly(dark);

/** @param {boolean} value */
export function setDarkIcon(value) {
    dark.value = value === true;
    tellDesktop();
    try {
        localStorage.setItem(DARK_ICON_STORAGE_KEY, String(dark.value));
    } catch {
        // Storage blocked or full: the choice still holds until the app closes.
    }
}

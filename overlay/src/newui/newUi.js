/**
 * Fork-owned: the "New UI" switch (docs/new-ui.md).
 *
 * The choice belongs to one device and is kept in `localStorage`: it is read before the first paint, so the old
 * look never flashes, and trying it on one device changes nothing on the account's others. It is not a synced
 * setting on purpose, so it has no row in `shared/protocol/settings-keys.ts`.
 *
 * While it is on, `<html data-ui="new">` is what newui.css hangs every rule on, and `routes.js` renders the
 * rebuilt pages in place of upstream's.
 */
import { readonly, ref } from 'vue';

export const NEW_UI_STORAGE_KEY = 'VRCXHeadless_newUi';

function readStored() {
    try {
        return localStorage.getItem(NEW_UI_STORAGE_KEY) === 'true';
    } catch {
        return false;
    }
}

const enabled = ref(readStored());

function markPage() {
    if (enabled.value) {
        document.documentElement.setAttribute('data-ui', 'new');
    } else {
        document.documentElement.removeAttribute('data-ui');
    }
}

markPage();

export const isNewUi = readonly(enabled);

/** @param {boolean} value */
export function setNewUi(value) {
    enabled.value = value === true;
    markPage();
    try {
        localStorage.setItem(NEW_UI_STORAGE_KEY, String(enabled.value));
    } catch {
        // Storage blocked or full: the choice still holds until the app closes.
    }
}

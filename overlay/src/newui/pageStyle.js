/**
 * Fork-owned: how the New UI sets the page apart from the menu and the friends panel (docs/new-ui.md).
 *
 * `raised`, the default, draws the page as a panel with a gap around it; `flush` runs it from edge to edge between
 * side panels on a ground of their own. Like the switch in newUi.js it belongs to the device, and is marked on
 * `<html>` before the first paint. newui.css does the rest.
 */
import { readonly, ref } from 'vue';

export const PAGE_STYLE_STORAGE_KEY = 'VRCXHeadless_newUiPageStyle';
export const PAGE_STYLES = ['raised', 'flush'];

/** A value this version does not know, from a later one say, is the default. */
const known = (value) => (PAGE_STYLES.includes(value) ? value : PAGE_STYLES[0]);

function readStored() {
    try {
        return known(localStorage.getItem(PAGE_STYLE_STORAGE_KEY));
    } catch {
        return PAGE_STYLES[0];
    }
}

const current = ref(readStored());

function markPage() {
    document.documentElement.setAttribute('data-new-ui-page-style', current.value);
}

markPage();

export const pageStyle = readonly(current);

/** @param {string} value One of PAGE_STYLES */
export function setPageStyle(value) {
    current.value = known(value);
    markPage();
    try {
        localStorage.setItem(PAGE_STYLE_STORAGE_KEY, current.value);
    } catch {
        // Storage blocked or full: the choice still holds until the app closes.
    }
}

/** How the New UI lays out upstream's menu: your folders are headings under the single pages, open until folded. */
import { ref } from 'vue';

import { isNewUi } from './newUi';

export const MENU_FOLDERS_STORAGE_KEY = 'VRCXHeadless_newUiMenuFolders';

/** Folded until opened, so that a new install's menu fits a small window. */
const FOLDED_AT_FIRST = { 'default-folder-charts': false };

function readStored() {
    try {
        const stored = JSON.parse(localStorage.getItem(MENU_FOLDERS_STORAGE_KEY) ?? '{}');
        return stored && typeof stored === 'object' ? stored : {};
    } catch {
        return {};
    }
}

/** Folder id to whether it is open, for the folders someone has opened or folded on this device. */
const chosen = ref(readStored());

function setFolderOpen(id, open) {
    chosen.value = { ...chosen.value, [id]: open };
    try {
        localStorage.setItem(MENU_FOLDERS_STORAGE_KEY, JSON.stringify(chosen.value));
    } catch {
        // Storage blocked or full: the choice still holds until the app closes.
    }
}

/**
 * @template {{ children?: any[] }} T
 * @param {T[]} items Upstream's menu, in the user's order
 * @returns {T[]} The single pages, then the folders, each in that order; unchanged with the New UI off
 */
export function menuOrder(items) {
    if (!isNewUi.value) {
        return items;
    }
    const isFolder = (item) => item.children?.length > 0;
    return [...items.filter((item) => !isFolder(item)), ...items.filter(isFolder)];
}

/**
 * @param {string} id The folder's id
 * @returns {object} What makes upstream's folder follow this device's choice; nothing with the New UI off
 */
export function folderState(id) {
    if (!isNewUi.value) {
        return {};
    }
    return {
        open: chosen.value[id] ?? FOLDED_AT_FIRST[id] ?? true,
        'onUpdate:open': (open) => setFolderOpen(id, open)
    };
}

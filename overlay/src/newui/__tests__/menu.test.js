import { beforeEach, describe, expect, it, vi } from 'vitest';

const page = { index: 'feed' };
const folder = { index: 'default-folder-favorites', children: [{ index: 'favorite-friends' }] };
const last = { index: 'tools' };

async function load(isOn) {
    vi.resetModules();
    const { setNewUi } = await import('../newUi');
    setNewUi(isOn);
    return import('../menu');
}

describe('the menu in the New UI', () => {
    beforeEach(() => localStorage.clear());

    it('puts folders under the single pages, each in the order the user gave', async () => {
        const { menuOrder } = await load(true);
        expect(menuOrder([page, folder, last])).toEqual([page, last, folder]);
    });

    it('starts folders open, Charts aside, and remembers a choice on this device', async () => {
        const { folderState } = await load(true);
        expect(folderState(folder.index).open).toBe(true);
        expect(folderState('default-folder-charts').open).toBe(false);
        folderState(folder.index)['onUpdate:open'](false);
        expect(folderState(folder.index).open).toBe(false);

        const reopened = await load(true);
        expect(reopened.folderState(folder.index).open).toBe(false);
    });

    it('survives a stored value it cannot read', async () => {
        localStorage.setItem('VRCXHeadless_newUiMenuFolders', '{');
        const { folderState } = await load(true);
        expect(folderState(folder.index).open).toBe(true);
    });

    it('leaves the menu alone with the switch off', async () => {
        const { folderState, menuOrder } = await load(false);
        const items = [page, folder, last];
        expect(menuOrder(items)).toBe(items);
        expect(folderState(folder.index)).toEqual({});
    });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DARK_ICON_STORAGE_KEY as MAIN_KEY, iconName, registerDarkIcon } from '../../../../src-electron/darkIcon';
import { DARK_ICON_STORAGE_KEY, isDarkIcon, setDarkIcon } from '../darkIcon';
import { TRAY_DOT_COLORS } from '../../constants/trayDot';
import { setFaviconDot } from '../../../../../client-web/shims/favicon.ts';
import { trayDotIconName } from '../trayDot';

function storageWith(value) {
    const values = new Map(value === undefined ? [] : [[MAIN_KEY, value]]);
    return { Get: (key) => values.get(key) ?? '', Set: vi.fn((key, next) => values.set(key, next)) };
}

afterEach(() => {
    setDarkIcon(false);
    delete window.electron;
});

describe('the dark icon switch', () => {
    it('is off until switched on, whatever the theme', async () => {
        localStorage.removeItem(DARK_ICON_STORAGE_KEY);
        document.documentElement.classList.add('dark');
        vi.resetModules();
        expect((await import('../darkIcon')).isDarkIcon.value).toBe(false);
        document.documentElement.classList.remove('dark');
    });

    it('is kept on the device and told to the desktop', () => {
        window.electron = { setDarkIcon: vi.fn() };
        setDarkIcon(true);
        expect(isDarkIcon.value).toBe(true);
        expect(localStorage.getItem(DARK_ICON_STORAGE_KEY)).toBe('true');
        expect(window.electron.setDarkIcon).toHaveBeenLastCalledWith(true);
    });
});

describe('the desktop', () => {
    it('names the icon file of the choice, as the page does', () => {
        for (const color of [null, ...TRAY_DOT_COLORS]) {
            const light = trayDotIconName(color);
            expect(iconName(storageWith(), light)).toBe(light);
            expect(iconName(storageWith('false'), light)).toBe(light);
            expect(iconName(storageWith('true'), light)).toBe(trayDotIconName(color, true));
        }
    });

    it('stores a changed choice and draws again, and does neither for the same one', () => {
        const storage = storageWith();
        const onChange = vi.fn();
        let set;
        registerDarkIcon({ ipcMain: { handle: (_name, fn) => (set = fn) }, getVRCXStorage: () => storage, onChange });
        set({}, false);
        expect(storage.Set).not.toHaveBeenCalled();
        set({}, true);
        set({}, true);
        expect(storage.Set).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledTimes(1);
    });
});

describe('the browser tab', () => {
    const href = () => document.querySelector('link[rel~="icon"]')?.getAttribute('href');

    beforeEach(() => {
        document.head.innerHTML = '';
    });

    it('has a dark icon for every dot colour', async () => {
        setDarkIcon(true);
        const seen = new Set();
        for (const color of [null, ...TRAY_DOT_COLORS]) {
            await setFaviconDot(color);
            expect(href()).toContain(trayDotIconName(color, true));
            seen.add(href());
        }
        expect(seen.size).toBe(TRAY_DOT_COLORS.length + 1);
    });

    it('changes with the switch and keeps its dot', async () => {
        await setFaviconDot('green');
        expect(href()).toContain('VRCX_notify_green');
        setDarkIcon(true);
        await vi.waitFor(() => expect(href()).toContain('VRCX_dark_notify_green'));
    });
});

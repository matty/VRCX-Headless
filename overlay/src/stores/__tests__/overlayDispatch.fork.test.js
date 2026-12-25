import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../shared/utils', () => ({ extractFileId: vi.fn(), extractFileVersion: vi.fn() }));
vi.mock('../../shared/utils/notificationMessage', () => ({
    getNotificationMessage: vi.fn(() => ({ title: 'Title', body: 'body' })),
    toNotificationText: vi.fn()
}));

import { createOverlayDispatch } from '../notification/overlayDispatch';

describe('desktopNotification without WINDOWS', () => {
    const dispatch = createOverlayDispatch({});
    const { electron, WINDOWS: windowsBuild } = globalThis;

    beforeEach(() => {
        globalThis.WINDOWS = false;
    });
    afterEach(() => {
        globalThis.WINDOWS = windowsBuild;
        window.electron = electron;
    });

    it('does nothing in a browser, which has no Electron bridge', () => {
        delete window.electron;
        expect(() => dispatch.displayDesktopToast({ type: 'Online' }, '', '')).not.toThrow();
    });

    it('asks the bridge on the desktop', () => {
        window.electron = { desktopNotification: vi.fn() };
        dispatch.displayDesktopToast({ type: 'invite' }, '', 'image', true);
        expect(window.electron.desktopNotification).toHaveBeenCalledWith('Title', 'body', 'image', true);
    });
});

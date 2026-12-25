import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    FRAME_STORAGE_KEY,
    drawTitleBar,
    installTitleBar,
    registerWindowFrame,
    windowFrameOptions
} from '../../../src-electron/windowFrame';
import { isFramePending, setNewUi } from '../newUi';

function storageWith(value) {
    const values = new Map(value === undefined ? [] : [[FRAME_STORAGE_KEY, value]]);
    return { Get: (key) => values.get(key) ?? '', Set: vi.fn((key, next) => values.set(key, next)) };
}

afterEach(() => {
    delete window.electron;
    setNewUi(false);
    document.body.replaceChildren();
    document.documentElement.removeAttribute('data-own-frame');
});

describe('the window in the main process', () => {
    it("keeps upstream's frame until the New UI has asked for its own", () => {
        expect(windowFrameOptions(storageWith(), 'win32')).toEqual({});
        expect(windowFrameOptions(storageWith('false'), 'win32')).toEqual({});
        expect(windowFrameOptions(storageWith('true'), 'darwin')).toEqual({});
        expect(windowFrameOptions(storageWith('true'), 'win32')).toEqual({ titleBarStyle: 'hidden' });
        expect(windowFrameOptions(storageWith('true'), 'linux')).toEqual({ titleBarStyle: 'hidden' });
    });

    it('draws the bar in every page of such a window, and in no other', () => {
        const handlers = {};
        const window = {
            webContents: {
                on: (event, handler) => (handlers[event] = handler),
                insertCSS: vi.fn().mockResolvedValue(''),
                executeJavaScript: vi.fn().mockResolvedValue(undefined)
            },
            on: (event, handler) => (handlers[event] = handler),
            isMaximized: () => true
        };
        installTitleBar(window, storageWith('false'), 'win32');
        expect(handlers).toEqual({});
        installTitleBar(window, storageWith('true'), 'win32');
        handlers['dom-ready']();
        handlers['dom-ready']();
        expect(window.webContents.insertCSS).toHaveBeenCalledTimes(2);
        expect(window.webContents.executeJavaScript.mock.lastCall[0]).toContain("'data-maximized', true");
    });

    it('stores a changed choice, and does what the buttons ask', () => {
        const handlers = {};
        const storage = storageWith();
        let maximized = false;
        const window = {
            isDestroyed: () => false,
            isMaximized: () => maximized,
            minimize: vi.fn(),
            maximize: vi.fn(() => (maximized = true)),
            unmaximize: vi.fn(() => (maximized = false)),
            close: vi.fn()
        };
        registerWindowFrame({
            ipcMain: { handle: (channel, handler) => (handlers[channel] = handler) },
            getVRCXStorage: () => storage,
            getMainWindow: () => window
        });
        handlers['vrcx-window-frame-set']({}, true);
        handlers['vrcx-window-frame-set']({}, true);
        expect(storage.Set.mock.calls).toEqual([[FRAME_STORAGE_KEY, 'true']]);

        for (const action of ['minimize', 'maximize', 'maximize', 'close', 'destroy']) {
            handlers['vrcx-window-action']({}, action);
        }
        for (const method of ['minimize', 'maximize', 'unmaximize', 'close']) {
            expect(window[method]).toHaveBeenCalledTimes(1);
        }
    });
});

describe('the title bar in the page', () => {
    it('is drawn once, with a named button for each action', () => {
        window.electron = { windowAction: vi.fn() };
        drawTitleBar();
        drawTitleBar();
        expect(document.querySelectorAll('.window-title-bar')).toHaveLength(1);
        const buttons = [...document.querySelectorAll('.window-buttons button')];
        buttons.forEach((button) => button.click());
        expect(window.electron.windowAction.mock.calls.flat()).toEqual(['minimize', 'maximize', 'close']);
        expect(buttons.every((button) => button.getAttribute('aria-label'))).toBe(true);
    });

    it('leaves an open dialog open when a button is pressed', () => {
        drawTitleBar();
        const outside = vi.fn();
        document.addEventListener('pointerdown', outside);
        document.querySelector('.window-buttons button').dispatchEvent(new Event('pointerdown', { bubbles: true }));
        document.removeEventListener('pointerdown', outside);
        expect(outside).not.toHaveBeenCalled();
    });

    it('is asked for with the switch, and says when a restart is due', () => {
        window.electron = { setWindowFrame: vi.fn(), windowAction: vi.fn() };
        setNewUi(true);
        expect(window.electron.setWindowFrame).toHaveBeenLastCalledWith(true);
        expect(isFramePending()).toBe(true);
        drawTitleBar();
        expect(isFramePending()).toBe(false);
    });

    it('has no restart to ask for in a browser', () => {
        setNewUi(true);
        expect(isFramePending()).toBe(false);
    });
});

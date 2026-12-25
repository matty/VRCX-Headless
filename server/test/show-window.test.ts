/** Starting the desktop app again while it runs (`src-electron/showWindow.js`). */
import { describe, expect, it } from 'vitest';

import { showWindow } from '../../vrcx-patched/src-electron/showWindow.js';

function fakeWindow({ minimized = false, destroyed = false } = {}) {
    const calls: string[] = [];
    const win = {
        calls,
        isDestroyed: () => destroyed,
        isMinimized: () => minimized,
        restore: () => calls.push('restore'),
        show: () => calls.push('show'),
        focus: () => calls.push('focus')
    };
    return win as any;
}

describe('showWindow', () => {
    it('brings the window back from the tray and from a minimised state', () => {
        const hidden = fakeWindow();
        showWindow(hidden, ['VRCX-Headless']);
        expect(hidden.calls).toEqual(['show', 'focus']);

        const minimized = fakeWindow({ minimized: true });
        showWindow(minimized);
        expect(minimized.calls).toEqual(['restore', 'show', 'focus']);
    });

    it('stays put for a launch at system or SteamVR start', () => {
        const win = fakeWindow();
        showWindow(win, ['VRCX-Headless', '--startup']);
        expect(win.calls).toEqual([]);
    });

    it('does nothing before the window exists or after it is gone', () => {
        expect(() => showWindow(undefined)).not.toThrow();
        const gone = fakeWindow({ destroyed: true });
        showWindow(gone);
        expect(gone.calls).toEqual([]);
    });
});

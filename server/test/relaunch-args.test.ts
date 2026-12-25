/** The arguments the desktop app restarts with after an update (`src-electron/relaunchArgs.js`). */
import { describe, expect, it } from 'vitest';

import { relaunchArgsAfterUpdate } from '../../vrcx-patched/src-electron/relaunchArgs.js';

describe('relaunchArgsAfterUpdate', () => {
    it('keeps what the app was started with', () => {
        expect(relaunchArgsAfterUpdate(['--x11', '--startup', '--no-desktop'])).toEqual([
            '--appimage-extract-and-run',
            '--x11',
            '--startup',
            '--no-desktop',
            '--post-update'
        ]);
    });

    it('asks for Wayland without --x11, so the app does not have to start twice', () => {
        expect(relaunchArgsAfterUpdate([])).toEqual([
            '--appimage-extract-and-run',
            '--ozone-platform-hint=auto',
            '--post-update'
        ]);
    });

    it('adds nothing twice after a second update', () => {
        const once = relaunchArgsAfterUpdate(['--startup']);
        expect(relaunchArgsAfterUpdate(once)).toEqual(once);
    });
});

/** Where the database copy sent to a server is kept (`src-electron/transferSnapshot.js`). */
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createSnapshotPlace, removeLeftoverSnapshots } from '../../vrcx-patched/src-electron/transferSnapshot.js';

describe('the database copy of a transfer', () => {
    let vrcxPath: string;
    let tmp: string;

    beforeEach(() => {
        vrcxPath = mkdtempSync(path.join(tmpdir(), 'vrcx-data-'));
        tmp = mkdtempSync(path.join(tmpdir(), 'vrcx-tmp-'));
    });
    afterEach(() => {
        rmSync(vrcxPath, { recursive: true, force: true });
        rmSync(tmp, { recursive: true, force: true });
    });

    it('is in a folder only this user can open, and goes away with it', () => {
        const place = createSnapshotPlace(vrcxPath);
        const dir = path.dirname(place.file);
        expect(path.dirname(dir)).toBe(vrcxPath);
        // Windows has no such modes; the user's own folder is what keeps others out there.
        expect(process.platform === 'win32' ? 0o700 : statSync(dir).mode & 0o777).toBe(0o700);
        writeFileSync(place.file, 'database');
        place.remove();
        expect(existsSync(dir)).toBe(false);
    });

    it('is removed at the next start when the app was killed while sending it', () => {
        const place = createSnapshotPlace(vrcxPath);
        writeFileSync(place.file, 'database');
        const old = path.join(tmp, 'vrcx-transfer-123-456.sqlite3');
        writeFileSync(old, 'database');
        writeFileSync(`${old}-journal`, '');
        const kept = [path.join(vrcxPath, 'VRCX.sqlite3'), path.join(tmp, 'vrcx-transfer-notes.sqlite3')];
        kept.forEach((file) => writeFileSync(file, ''));
        mkdirSync(path.join(vrcxPath, 'transfer-of-mine'));

        removeLeftoverSnapshots(vrcxPath, tmp);

        expect(existsSync(path.dirname(place.file))).toBe(false);
        expect(existsSync(old)).toBe(false);
        expect(existsSync(`${old}-journal`)).toBe(false);
        expect(kept.every((file) => existsSync(file))).toBe(true);
        expect(existsSync(path.join(vrcxPath, 'transfer-of-mine'))).toBe(true);
    });
});

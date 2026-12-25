/**
 * The web client's `AppApi` (`client-web/shims/app-api.ts`) for calls nobody
 * clicked: a shared setting or an alert reaches them from the middle of
 * upstream's own handling, where the shim's refusal (a toast and a throw)
 * leaves the rest undone.
 */
import { createHash } from 'node:crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('vue-sonner', () => ({ toast }));

import { appApiTarget } from '../../client-web/shims/app-api.ts';
import { md5 } from '../../client-web/shims/colour-hash.ts';

// Upstream calls it by any native method's name.
const AppApi = appApiTarget as Record<string, (...args: any[]) => any>;

beforeEach(() => toast.error.mockClear());

describe('calls a shared setting or an alert makes', () => {
    it.each([
        ['XSNotification', ['VRCX', 'text', 3, 1, ''], undefined],
        ['OVRTNotification', [true, false, 'VRCX', 'text', 3, 1, ''], undefined],
        ['GetImage', ['https://example.test/1.png', 'file_1', '1'], ''],
        ['SetVR', [true, false, true, false, 1], undefined]
    ])('answers %s without a toast', async (method, args, answer) => {
        expect(await AppApi[method](...args)).toBe(answer);
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('still refuses what the user asks a desktop for', () => {
        expect(() => AppApi.OpenShortcutFolder()).toThrow(/not available in the web client/);
        expect(toast.error).toHaveBeenCalledTimes(1);
    });
});

describe('random user colours', () => {
    // Bytes 3 and 4 of the id's MD5, as the desktop's native method computes them.
    const KNOWN = {
        'usr_00000000-0000-4000-9000-000000000001': 36025,
        'usr_c1644b5b-3ca4-45b4-97c6-a2a0de70d469': 22041
    };

    it('gives the number the desktop gives', async () => {
        for (const [userId, colour] of Object.entries(KNOWN)) {
            expect(await AppApi.GetColourFromUserID(userId)).toBe(colour);
        }
        expect(await AppApi.GetColourBulk(Object.keys(KNOWN))).toEqual(KNOWN);
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('hashes text of every length around a block, and text outside ASCII, as MD5 does', () => {
        const texts = [...Array.from({ length: 200 }, (_, n) => 'x'.repeat(n)), 'éz日 \u{1f600}', 'abc'];
        for (const text of texts) {
            expect(Buffer.from(md5(text)).toString('hex')).toBe(createHash('md5').update(text).digest('hex'));
        }
    });
});

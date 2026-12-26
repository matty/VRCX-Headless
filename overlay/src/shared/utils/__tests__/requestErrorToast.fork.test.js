/**
 * A failed request and the caller's own message about it: one toast, the
 * caller's, with the reason under it. Uses the real vue-sonner, whose list of
 * toasts on screen the module reads.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { toast } from 'vue-sonner';

import { showRequestError, takeRequestError } from '../requestErrorToast.js';

const OPTIONS = { description: 'Error: "nope"\nEndpoint: "groups/grp_1"', position: 'bottom-left' };
const REASON = `403 Forbidden\n${OPTIONS.description}`;

const shown = () => toast.getToasts().map(({ title, description }) => [title, description]);

/** What `$throw` does. */
function fail(title = '403 Forbidden', options = OPTIONS) {
    const err = new Error(`${title}\n${options.description}`);
    err.toast = showRequestError(title, options);
    return err;
}

describe('the error of a failed request', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubGlobal('requestAnimationFrame', (run) => run());
        for (const { id } of toast.getToasts()) toast.dismiss(id);
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    test('is shown when the caller shows nothing', () => {
        fail();
        vi.runAllTimers();
        expect(shown()).toEqual([['403 Forbidden', OPTIONS.description]]);
        expect(toast.getToasts()[0].position).toBe('bottom-left');
    });

    test("goes under the caller's message, which keeps its place and options", async () => {
        const request = async () => {
            throw fail();
        };
        await request()
            .then(() => {})
            .catch(() => toast.error('Failed to get group bans', { duration: 4000 }));
        vi.runAllTimers();
        expect(shown()).toEqual([['Failed to get group bans', REASON]]);
        expect(toast.getToasts()[0]).toMatchObject({ duration: 4000, type: 'error' });
        expect(toast.getToasts()[0].position).toBeUndefined();
    });

    test('is not repeated by a message that already holds it', () => {
        toast.error(`Failed to ban group member: ${fail()}`);
        vi.runAllTimers();
        expect(shown()).toEqual([['Failed to ban group member', REASON]]);
    });

    test('leaves a message that is only the reason as it is', () => {
        toast.error(fail().message);
        vi.runAllTimers();
        expect(shown()).toEqual([[REASON, undefined]]);
    });

    test('is shown beside an error raised for something else before', () => {
        toast.error('Copy failed');
        fail();
        vi.runAllTimers();
        expect(shown().map(([title]) => title)).toEqual(['Copy failed', '403 Forbidden']);
    });

    test('is not swallowed when only one of two failures has a message', () => {
        fail();
        fail('500 Internal Server Error');
        toast.error('Failed to load group');
        vi.runAllTimers();
        expect(shown()).toEqual([
            ['Failed to load group', REASON],
            ['500 Internal Server Error', OPTIONS.description]
        ]);
    });

    test('is not hidden by a confirmation', () => {
        fail();
        toast.success('Saved');
        vi.runAllTimers();
        expect(shown()).toHaveLength(2);
    });

    test('can be taken by a caller that shows its message later', () => {
        const err = fail();
        vi.runAllTimers();
        toast.error('Failed to login automatically.', takeRequestError(err));
        vi.runAllTimers();
        expect(shown()).toEqual([['Failed to login automatically.', REASON]]);
        expect(takeRequestError(err)).toEqual({});
    });

    test('is never shown when taken at once', () => {
        takeRequestError(fail());
        vi.runAllTimers();
        expect(shown()).toEqual([]);
    });

    test('has nothing to hand over once it is under a message, or for another kind of error', () => {
        const err = fail();
        toast.error('Failed to get group bans');
        vi.runAllTimers();
        expect(takeRequestError(err)).toEqual({});
        expect(takeRequestError(new Error('offline'))).toEqual({});
        expect(takeRequestError('blocked')).toEqual({});
        expect(shown()).toHaveLength(1);
    });
});

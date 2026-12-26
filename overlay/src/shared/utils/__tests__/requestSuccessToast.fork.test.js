/**
 * VRChat's own success message and the caller's confirmation for one action:
 * only one of the two is shown. Uses the real vue-sonner, whose list of
 * toasts on screen the module reads.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { toast } from 'vue-sonner';

import { successToastFor } from '../requestSuccessToast.js';

const titles = () => toast.getToasts().map(({ title }) => title);

describe('the message VRChat sends with a successful answer', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        for (const { id } of toast.getToasts()) toast.dismiss(id);
    });
    afterEach(() => vi.useRealTimers());

    test('is shown when the action has no confirmation of its own', () => {
        successToastFor('groups/grp_1/block')('Group blocked');
        vi.runAllTimers();
        expect(titles()).toEqual(['Group blocked']);
    });

    test("gives way to the caller's confirmation, raised once the answer is in", () => {
        successToastFor('groups/grp_1/transfer')('OK');
        toast.success('Transfer cancelled');
        vi.runAllTimers();
        expect(titles()).toEqual(['Transfer cancelled']);
    });

    test('is still shown beside a confirmation raised for something else before', () => {
        toast.success('Link copied');
        successToastFor('groups/grp_1/block')('Group blocked');
        vi.runAllTimers();
        expect(titles()).toEqual(['Link copied', 'Group blocked']);
    });

    test('is still shown beside a confirmation raised for something else while it was awaited', () => {
        const show = successToastFor('groups/grp_1/block');
        toast.success('Link copied');
        show('Group blocked');
        vi.runAllTimers();
        expect(titles()).toEqual(['Link copied', 'Group blocked']);
    });

    test.each(['auth/user/notifications/not_1/hide', 'notifications/not_1'])(
        'gives way when %s only clears an answered notification',
        (endpoint) => {
            toast('Invite sent');
            successToastFor(endpoint)('Notification hidden');
            vi.runAllTimers();
            expect(titles()).toEqual(['Invite sent']);
        }
    );

    test("does not hide another request's message", () => {
        const first = successToastFor('groups/grp_1/block');
        const second = successToastFor('groups/grp_2/block');
        first('Blocked one');
        second('Blocked two');
        vi.runAllTimers();
        expect(titles()).toEqual(['Blocked one', 'Blocked two']);
    });

    test("always shows the caller's own wording", () => {
        toast('Invite sent');
        successToastFor('auth/user/friends/usr_1')('Friendship destroyed', 'Unfriended Bob');
        expect(titles()).toEqual(['Invite sent', 'Unfriended Bob']);
    });
});

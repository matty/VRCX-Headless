import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

vi.mock('../newUi', () => ({ isNewUi: ref(true) }));

import { isNewUi } from '../newUi';
import { needsAnswer, notificationSentence, sectionRows, shortAnswer } from '../notificationWords';

const t = (key) => {
    expect(key).toBeTypeOf('string');
    return key.split('.').pop();
};
const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const row = (id, type, isUnseen, notification = {}) => ({
    type: 'notification',
    key: id,
    isUnseen,
    notification: { id, type, created_at: minutesAgo(5), ...notification }
});
const HEADING = { type: 'section-header', key: 'header:recent', label: 'Last 24 hours' };

describe('the Notification Center of the New UI', () => {
    beforeEach(() => {
        isNewUi.value = true;
    });

    it('puts what needs an answer first, then what is new, then the rest', () => {
        const rows = sectionRows(
            [row('boop', 'boop', true), row('invite', 'invite', true), HEADING, row('request', 'friendRequest', false)],
            t
        );
        expect(rows.map(({ key }) => key)).toEqual(['header:answer', 'invite', 'request', 'header:new', 'boop']);
        expect(rows[0]).toMatchObject({ label: 'answer', count: 2 });
        expect(rows.filter(({ isCard }) => isCard)).toHaveLength(2);
    });

    it('lets a seen invite go after an hour, and an expired one at once', () => {
        const seen = { isUnseen: false, isExpired: false };
        expect(needsAnswer({ type: 'invite', created_at: minutesAgo(30) }, seen)).toBe(true);
        expect(needsAnswer({ type: 'invite', created_at: minutesAgo(90) }, seen)).toBe(false);
        expect(needsAnswer({ type: 'friendRequest', created_at: minutesAgo(900) }, seen)).toBe(true);

        const expired = [
            row('a', 'invite', true, { $isExpired: true }),
            row('b', 'group.invite', true, { expiresAt: minutesAgo(1) })
        ];
        expect(sectionRows(expired, t).some(({ isCard }) => isCard)).toBe(false);
    });

    it("says what happened, or upstream's label for a type without a sentence", () => {
        expect(notificationSentence('boop', 'Boop', t)).toBe('boop');
        expect(notificationSentence('group.queueReady', 'Queue Ready', t)).toBe('Queue Ready');
    });

    it("shortens VRChat's long answers, and leaves the ones it does not know", () => {
        const label = (text) => shortAnswer({ text }, t);
        expect(label('Acknowledge and dismiss this notification')).toBe('dismiss');
        expect(label("Unsubscribe from this group's announcements")).toBe('unsubscribe');
        expect(label("Unsubscribe from this group's event announcements")).toBe('unsubscribe');
        expect(label('Accept')).toBeUndefined();
        expect(label(undefined)).toBeUndefined();
    });

    it("leaves upstream's rows and labels with the New UI off", () => {
        isNewUi.value = false;
        const rows = [row('invite', 'invite', true), HEADING];
        expect(sectionRows(rows, t)).toBe(rows);
        expect(notificationSentence('boop', 'Boop', t)).toBe('Boop');
        expect(shortAnswer({ text: 'Acknowledge and dismiss this notification' }, t)).toBeUndefined();
    });
});

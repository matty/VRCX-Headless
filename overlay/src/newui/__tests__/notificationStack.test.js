import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_SHOWN, createNotificationStack, isComponent, lifetimeOf, textOf } from '../notificationStack';

let dismiss;
let stack;
let up;

const show = (...toasts) => {
    up = [...toasts.toReversed(), ...up];
    stack.sync(up);
};
const cards = () => stack.state.cards;
const titles = () => cards().map((card) => card.toast.title);

beforeEach(() => {
    up = [];
    dismiss = vi.fn((id) => {
        up = up.filter((toast) => toast.id !== id);
    });
    stack = createNotificationStack({ dismiss, now: () => 1000 });
});

describe('how long a toast stays', () => {
    it.each([
        [{ type: 'success', title: 'Copied' }, 3000],
        [{ type: 'success', title: 'x'.repeat(80) }, 6000],
        [{ type: 'info', title: 'Hello' }, 6000],
        [{ type: 'error', title: 'No' }, 12000],
        [{ type: 'error', title: 'No', duration: 2000 }, 2000],
        [{ type: 'info', title: 'Queue', duration: Infinity }, Infinity],
        [{ type: 'loading', title: 'Working', duration: 2000 }, Infinity]
    ])('%o: %d ms', (toast, ms) => {
        expect(lifetimeOf(toast)).toBe(ms);
    });
});

describe('the cards', () => {
    it('puts the newest on top and closes each when its time is up', () => {
        const onAutoClose = vi.fn();
        show({ id: 1, type: 'info', title: 'First', onAutoClose });
        stack.tick(2000);
        show({ id: 2, type: 'info', title: 'Second' });
        expect(titles()).toEqual(['Second', 'First']);
        stack.tick(4000);
        expect(titles()).toEqual(['Second']);
        expect(dismiss).toHaveBeenCalledExactlyOnceWith(1);
        expect(onAutoClose).toHaveBeenCalledOnce();
    });

    it('counts the same message on one card and starts its time again', () => {
        show({ id: 1, type: 'error', title: 'Not saved' });
        stack.tick(5000);
        show({ id: 2, type: 'error', title: 'Not saved' });
        expect(cards()).toHaveLength(1);
        expect(cards()[0]).toMatchObject({ ids: [1, 2], left: 12000 });
        stack.close(cards()[0]);
        expect(dismiss.mock.calls).toEqual([[1], [2]]);
    });

    it('keeps a card each for what differs, has a button or stays', () => {
        const action = { label: 'Undo', onClick: () => {} };
        show(
            { id: 1, type: 'error', title: 'Failed', description: 'one' },
            { id: 2, type: 'error', title: 'Failed', description: 'two' },
            { id: 3, type: 'info', title: 'Moved', action },
            { id: 4, type: 'info', title: 'Moved', action },
            { id: 5, type: 'info', title: 'Queue', duration: Infinity },
            { id: 6, type: 'info', title: 'Queue', duration: Infinity }
        );
        expect(cards()).toHaveLength(6);
    });

    it('turns ongoing work into its outcome, in place', () => {
        show({ id: 'work', type: 'loading', title: 'Saving' }, { id: 2, type: 'info', title: 'Other' });
        const { key } = cards()[1];
        stack.tick(5000);
        up = up.map((toast) => (toast.id === 'work' ? { ...toast, type: 'success', title: 'Saved' } : toast));
        stack.sync(up);
        expect(cards()[1]).toMatchObject({ key, left: 3000, toast: { title: 'Saved' } });
    });

    it('gives one of several alike a card of its own once it changes', () => {
        show({ id: 1, type: 'info', title: 'Same' }, { id: 2, type: 'info', title: 'Same' });
        up = up.map((toast) => (toast.id === 1 ? { ...toast, title: 'Different' } : toast));
        stack.sync(up);
        expect(cards().map((card) => [card.toast.title, card.ids])).toEqual([
            ['Different', [1]],
            ['Same', [2]]
        ]);
    });

    it('takes a card away when its toast is dismissed elsewhere', () => {
        show({ id: 1, type: 'info', title: 'Same' }, { id: 2, type: 'info', title: 'Same' });
        dismiss(1);
        stack.sync(up);
        expect(cards()[0].ids).toEqual([2]);
        dismiss(2);
        stack.sync(up);
        expect(cards()).toEqual([]);
    });

    it('says a card was closed by hand', () => {
        const onDismiss = vi.fn();
        show({ id: 1, type: 'info', title: 'One', onDismiss });
        stack.close(cards()[0]);
        expect(onDismiss).toHaveBeenCalledOnce();
        expect(cards()).toEqual([]);
    });
});

describe('more than fit', () => {
    const many = (count) =>
        Array.from({ length: count }, (_, index) => ({ id: index + 1, type: 'info', title: `No. ${index + 1}` }));

    it('shows the newest and holds the time of the rest', () => {
        show(...many(5));
        expect(stack.groups()).toEqual([
            { position: 'top-center', shown: cards().slice(0, MAX_SHOWN), waiting: 5 - MAX_SHOWN }
        ]);
        stack.tick(6000);
        expect(titles()).toEqual(['No. 2', 'No. 1']);
        expect(cards()[0].left).toBe(6000);
    });

    it('counts each edge of the screen by itself', () => {
        show(...many(3), { id: 9, type: 'error', title: 'Request', position: 'bottom-left' });
        expect(stack.groups().map((group) => [group.position, group.shown.length, group.waiting])).toEqual([
            ['bottom-left', 1, 0],
            ['top-center', 3, 0]
        ]);
    });
});

describe('while a card is read', () => {
    it('stops the time of all of them and leaves each a moment afterwards', () => {
        show({ id: 1, type: 'info', title: 'One' });
        stack.tick(5500);
        stack.setPaused(true);
        stack.tick(60000);
        expect(cards()[0].left).toBe(500);
        stack.setPaused(false);
        expect(cards()[0].left).toBe(2000);
    });

    it('puts what arrives below, so nothing moves under the pointer', () => {
        show({ id: 1, type: 'info', title: 'One' });
        stack.setPaused(true);
        show({ id: 2, type: 'info', title: 'Two' });
        expect(titles()).toEqual(['One', 'Two']);
    });

    it('brings up what arrived out of sight, past cards that stay', () => {
        show(...[1, 2, 3].map((id) => ({ id, type: 'info', title: `Stays ${id}`, duration: Infinity })));
        stack.setPaused(true);
        show({ id: 4, type: 'error', title: 'News' }, { id: 5, type: 'error', title: 'Later news' });
        expect(titles().slice(3)).toEqual(['News', 'Later news']);
        stack.setPaused(false);
        expect(titles().slice(0, 2)).toEqual(['Later news', 'News']);
    });
});

it('tells text from something to render', () => {
    expect(textOf(() => 'late')).toBe('late');
    expect(textOf({ render: () => null })).toBe('');
    expect(isComponent('text')).toBe(false);
    expect(isComponent(undefined)).toBe(false);
    expect(isComponent({ render: () => null })).toBe(true);
});

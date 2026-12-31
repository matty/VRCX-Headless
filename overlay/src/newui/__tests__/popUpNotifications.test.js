import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { toast } from 'vue-sonner';

const mocks = vi.hoisted(() => ({ run: vi.fn() }));

vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key, values) => (values ? `${key} ${JSON.stringify(values)}` : key) })
}));
vi.mock('../useNotificationDetails', () => ({
    useNotificationDetails: () => ({
        remember: () => {},
        describe: (card) => ({
            tone: card.toast.type,
            title: card.toast.title,
            line: '',
            facts: card.toast.type === 'error' ? [{ name: 'Time', value: '12:00' }] : [],
            actions: card.toast.type === 'error' ? [{ name: 'Copy', run: mocks.run }] : [],
            picture: '',
            icon: null,
            progress: null
        })
    })
}));

// Boops have a test of their own, with the stores.
vi.mock('../components/BoopStage.vue', () => ({ default: { template: '<i />' } }));

import NotificationStack from '../components/NotificationStack.vue';

let wrapper;

async function settle(ms = 0) {
    await vi.advanceTimersByTimeAsync(ms);
    await flushPromises();
}

const cards = () => wrapper.findAll('[data-popup]:not(.popup-leave-active)');

beforeEach(async () => {
    vi.useFakeTimers();
    wrapper = mount(NotificationStack, { attachTo: document.body, global: { stubs: { transitionGroup: true } } });
    await settle();
});

afterEach(async () => {
    for (const { id } of toast.getToasts()) toast.dismiss(id);
    await settle(50);
    wrapper.unmount();
    vi.useRealTimers();
    mocks.run.mockClear();
});

const pointer = (type, pointerType = 'mouse') => Object.assign(new Event(type, { bubbles: true }), { pointerType });

describe('the New UI pop-ups', () => {
    it('shows a toast, and takes it away when its time is up', async () => {
        toast.info('Hello');
        await settle(200);
        expect(cards()).toHaveLength(1);
        expect(wrapper.text()).toContain('Hello');
        await settle(6500);
        expect(cards()).toHaveLength(0);
        expect(toast.getToasts()).toEqual([]);
    });

    it('waits while the pointer is on it, and opens the details', async () => {
        toast.error('Failed');
        await settle(200);
        const card = cards()[0];
        expect(card.find('[inert]').exists()).toBe(true);
        card.element.dispatchEvent(pointer('pointerover'));
        await settle(60000);
        expect(cards()).toHaveLength(1);
        expect(card.find('[inert]').exists()).toBe(false);
        expect(card.text()).toContain('new_ui.popups.paused');
        wrapper.element.dispatchEvent(pointer('pointerleave'));
        await settle(13000);
        expect(cards()).toHaveLength(0);
    });

    it('counts a repeat on the same card and closes both', async () => {
        toast.error('Failed');
        toast.error('Failed');
        await settle(200);
        expect(cards()).toHaveLength(1);
        expect(wrapper.text()).toContain('×2');
        await wrapper.find('[aria-label="new_ui.popups.close"]').trigger('click');
        await settle(100);
        expect(cards()).toHaveLength(0);
        expect(toast.getToasts()).toEqual([]);
    });

    it('goes when its toast is dismissed by whoever raised it, alone or with all others', async () => {
        const id = toast.warning('Working', { duration: Infinity });
        toast.info('Queue', { duration: Infinity });
        await settle(200);
        expect(cards()).toHaveLength(2);
        toast.dismiss(id);
        await settle(100);
        expect(cards()).toHaveLength(1);
        toast.dismiss();
        await settle(100);
        expect(cards()).toHaveLength(0);
    });

    it("runs a toast's own button, which shows without the pointer", async () => {
        const onClick = vi.fn();
        toast.info('Moved', { action: { label: 'Undo', onClick } });
        await settle(200);
        const button = wrapper.findAll('button').find((each) => each.text() === 'Undo');
        expect(button.element.closest('[inert]')).toBeNull();
        await button.trigger('click');
        await settle(100);
        expect(onClick).toHaveBeenCalledOnce();
        expect(cards()).toHaveLength(0);
    });

    it('keeps a card whose button says so', async () => {
        toast.info('Moved', { action: { label: 'Undo', onClick: (event) => event.preventDefault() } });
        await settle(200);
        await wrapper
            .findAll('button')
            .find((each) => each.text() === 'Undo')
            .trigger('click');
        await settle(100);
        expect(cards()).toHaveLength(1);
    });

    it('runs what the details offer and closes', async () => {
        toast.error('Failed');
        await settle(200);
        await wrapper
            .findAll('button')
            .find((each) => each.text() === 'Copy')
            .trigger('click');
        await settle(100);
        expect(mocks.run).toHaveBeenCalledOnce();
        expect(cards()).toHaveLength(0);
    });

    it('opens on a tap, holds until one elsewhere, and closes on a swipe', async () => {
        toast.error('Failed');
        await settle(200);
        const card = cards()[0].element;
        card.dispatchEvent(pointer('click', 'touch'));
        await settle(60000);
        expect(cards()).toHaveLength(1);
        document.body.dispatchEvent(pointer('pointerdown', 'touch'));
        await settle(100);
        expect(cards()[0].find('[inert]').exists()).toBe(true);
        const at = (type, clientX) => card.dispatchEvent(Object.assign(pointer(type, 'touch'), { clientX }));
        at('pointerdown', 100);
        at('pointermove', 180);
        at('pointerup', 180);
        await settle(100);
        expect(cards()).toHaveLength(0);
    });

    it('goes to the newest with Alt+T', async () => {
        toast.info('Hello');
        await settle(200);
        document.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, code: 'KeyT' }));
        expect(document.activeElement.getAttribute('aria-label')).toBe('new_ui.popups.close');
    });

    it('shows what was raised before it was there', async () => {
        wrapper.unmount();
        toast.info('Early', { duration: Infinity });
        wrapper = mount(NotificationStack, { attachTo: document.body, global: { stubs: { transitionGroup: true } } });
        await settle(200);
        expect(wrapper.text()).toContain('Early');
    });
});

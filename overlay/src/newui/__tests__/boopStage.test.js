import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { toast } from 'vue-sonner';

const mocks = vi.hoisted(() => ({ listener: null, stop: vi.fn(), data: [], user: { status: 'active' } }));

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('../../stores', () => ({
    useNotificationStore: () => ({
        notificationTable: { data: mocks.data },
        $onAction: (listener) => {
            mocks.listener = listener;
            return mocks.stop;
        }
    }),
    useUserStore: () => ({ currentUser: mocks.user }),
    useGalleryStore: () => ({ getCachedEmoji: async () => ({}) })
}));
vi.mock('../../api', () => ({ queryRequest: { fetch: vi.fn() } }));

import { playBoop, playing } from '../boops';
import { setBoopMode } from '../boopMode';
import { withResync } from '../../shared/utils/resyncState';

import BoopStage from '../components/BoopStage.vue';

let wrapper;
let made = 0;
let focus;
let visibility;

function boop(values = {}) {
    made += 1;
    return {
        id: `not_${made}`,
        type: 'boop',
        created_at: new Date().toISOString(),
        senderUserId: 'usr_mika',
        senderUsername: 'Mika',
        seen: false,
        details: { emojiId: 'default_heart' },
        ...values
    };
}

/** As the store's action takes one in. */
async function arrive(notification) {
    const known = mocks.data.find(({ id }) => id === notification.id);
    if (!known) {
        mocks.data.push(notification);
    }
    const afters = [];
    mocks.listener({
        name: 'handleNotificationV2',
        args: [{ json: { id: notification.id } }],
        after: (callback) => afters.push(callback)
    });
    afters.forEach((callback) => callback());
    await settle();
}

async function settle(ms = 0) {
    await vi.advanceTimersByTimeAsync(ms);
    await flushPromises();
}

const cards = () => /** @type {any[]} */ (toast.getToasts());

beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    mocks.data.length = 0;
    mocks.user.status = 'active';
    setBoopMode('focused');
    focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    wrapper = mount(BoopStage, { attachTo: document.body });
});

afterEach(async () => {
    await settle(10_000);
    wrapper.unmount();
    for (const { id } of toast.getToasts()) toast.dismiss(id);
    await settle(500);
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('a boop that arrives', () => {
    it('plays, then leaves a card that says who it was', async () => {
        const notification = boop();
        await arrive(notification);
        expect(wrapper.text()).toContain('❤️');
        expect(cards()).toHaveLength(0);
        await settle(5000);
        expect(wrapper.text()).toBe('');
        expect(playing.value).toBe(null);
        expect(cards()).toMatchObject([
            { id: 'boop:usr_mika', title: 'Mika', boop: { id: notification.id }, boops: 1 }
        ]);
    });

    it('waits in the notifications while the app does not have the focus', async () => {
        focus.mockReturnValue(false);
        const notification = boop();
        await arrive(notification);
        expect(playing.value).toBe(null);
        // Nor does it jump out later, when VRChat sends it again.
        focus.mockReturnValue(true);
        await arrive(notification);
        await settle(5000);
        expect(cards()).toHaveLength(0);
    });

    it('plays without the focus if asked to, but never out of sight', async () => {
        setBoopMode('visible');
        focus.mockReturnValue(false);
        await arrive(boop());
        expect(playing.value).not.toBe(null);
        await settle(5000);
        visibility.mockReturnValue('hidden');
        await arrive(boop({ senderUserId: 'usr_kael' }));
        expect(playing.value).toBe(null);
    });

    it.each([
        ['is switched off', () => setBoopMode('never'), {}],
        ['meets Do Not Disturb', () => (mocks.user.status = 'busy'), {}],
        ['is old', () => {}, { created_at: new Date(Date.now() - 3_600_000).toISOString() }],
        ['has been read', () => {}, { seen: true }],
        ['is no boop', () => {}, { type: 'invite' }]
    ])('does not play when it %s', async (_, prepare, values) => {
        prepare();
        await arrive(boop(values));
        await settle(5000);
        expect(playing.value).toBe(null);
        expect(cards()).toHaveLength(0);
    });

    it('waits in the notifications when a reconnect catches up on it', async () => {
        const notification = boop();
        await withResync(() => arrive(notification));
        await arrive(notification);
        await settle(5000);
        expect(playing.value).toBe(null);
        expect(cards()).toHaveLength(0);
    });

    it("is counted on its sender's card, and gets a card at once while another plays", async () => {
        await arrive(boop());
        await arrive(boop({ senderUserId: 'usr_kael', senderUsername: 'Kael' }));
        expect(cards().map(({ title }) => title)).toEqual(['Kael']);
        await settle(5000);
        await arrive(boop());
        expect(playing.value).toBe(null);
        expect(cards().find(({ title }) => title === 'Mika').boops).toBe(2);
    });
});

describe('a boop played from the notifications', () => {
    it('plays without the focus and leaves no card', async () => {
        focus.mockReturnValue(false);
        playBoop(boop({ seen: true }), document.body.appendChild(document.createElement('button')));
        await settle();
        expect(wrapper.text()).toContain('❤️');
        await settle(5000);
        expect(playing.value).toBe(null);
        expect(cards()).toHaveLength(0);
    });

    it('takes the place of one that is arriving, which still leaves its card', async () => {
        await arrive(boop());
        playBoop(boop({ senderUserId: 'usr_kael' }), document.body);
        await settle(5000);
        expect(cards().map(({ title }) => title)).toEqual(['Mika']);
    });

    it('is not moved by the one it interrupts, once that has its card', async () => {
        const animate = vi.fn(() => ({ finished: Promise.resolve() }));
        Object.assign(Element.prototype, { animate });
        try {
            await arrive(boop());
            await settle(600);
            expect(cards()).toHaveLength(1);
            playBoop(boop({ senderUserId: 'usr_kael' }), document.body);
            await settle();
            const moves = animate.mock.calls.length;
            await settle(300);
            expect(animate).toHaveBeenCalledTimes(moves);
        } finally {
            delete (/** @type {any} */ (Element.prototype).animate);
        }
    });
});

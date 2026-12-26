import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, defineStore, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { useGameStore, useInviteStore } from '../../stores';
import { useInstanceQueueStore } from '../../stores/instanceQueue';

import InstanceQueueBanner from '../InstanceQueueBanner.vue';

const calls = vi.hoisted(() => ({ open: vi.fn(), dialog: vi.fn(), selfInvite: vi.fn(), success: vi.fn() }));
vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key) })
}));
vi.mock('vue-sonner', () => ({ toast: { success: calls.success } }));
vi.mock('../../api', () => ({ instanceRequest: { selfInvite: calls.selfInvite } }));
vi.mock('../../shared/utils', () => ({
    parseLocation: (location) => ({ worldId: location.split(':')[0], instanceId: location.split(':')[1] })
}));
vi.mock('../Location.vue', () => ({ default: { props: ['location'], template: '<i>{{ location }}</i>' } }));
vi.mock('../../newui/components/WorldCover.vue', () => ({ default: { template: '<b />' } }));
vi.mock('../../stores', () => ({
    useGameStore: defineStore('Game', () => ({ isGameRunning: ref(false) })),
    useInviteStore: defineStore('Invite', () => ({ canOpenInstanceInGame: ref(false) })),
    useLaunchStore: defineStore('Launch', () => ({
        isOpeningInstance: ref(false),
        tryOpenInstanceInVrc: calls.open,
        showLaunchDialog: calls.dialog
    }))
}));
vi.mock('../../stores/instanceQueue', () => ({
    useInstanceQueueStore: defineStore('InstanceQueue', () => ({ ready: ref(null), waiting: ref(null), hide: vi.fn() }))
}));

const LOCATION = 'wrld_1:1~group(grp_1)';
let queue;
let wrapper;

beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    vi.clearAllMocks();
    calls.selfInvite.mockResolvedValue({});
    setActivePinia(createPinia());
    queue = useInstanceQueueStore();
    wrapper = mount(InstanceQueueBanner);
});

afterEach(() => {
    wrapper.unmount();
    vi.useRealTimers();
});

async function showReady(expiresAt = Date.now() + 90_000) {
    queue.ready = { location: LOCATION, readyAt: Date.now(), expiresAt };
    await flushPromises();
}

const joinButton = () => wrapper.findAll('button').find((button) => button.text() === 'instance_queue.join');

describe('InstanceQueueBanner', () => {
    it('is not there without a queue', () => {
        expect(wrapper.find('section').exists()).toBe(false);
    });

    it.each([
        [{ position: 3, queueSize: 12 }, 'instance_queue.position {"position":3,"size":12}'],
        [{ position: 3, queueSize: 0 }, 'instance_queue.position {"position":3,"size":3}'],
        [{ position: 0, queueSize: 0 }, 'instance_queue.waiting']
    ])('says where you are in the queue: %o', async (state, title) => {
        queue.waiting = { location: LOCATION, ...state };
        await flushPromises();
        expect(wrapper.find('[role=status]').text()).toContain(title);
        expect(wrapper.find('section').attributes('data-state')).toBe('waiting');
        expect(joinButton()).toBeUndefined();
    });

    it('counts down the time a ready place is held', async () => {
        await showReady();
        expect(wrapper.find('section').attributes('data-state')).toBe('ready');
        expect(wrapper.find('[role=timer]').text()).toBe('1:30');
        vi.advanceTimersByTime(45_500);
        await flushPromises();
        expect(wrapper.find('[role=timer]').text()).toBe('0:45');
        const ring = wrapper.find('[data-testid=queue-countdown-ring]').attributes('stroke-dasharray');
        expect(parseFloat(ring)).toBeCloseTo(0.5, 1);
    });

    it('has a Join button and no timer when VRChat gives no end', async () => {
        await showReady(null);
        expect(wrapper.find('[role=timer]').exists()).toBe(false);
        expect(joinButton()).toBeDefined();
    });

    it('opens the instance in the game running here', async () => {
        useGameStore().isGameRunning = true;
        useInviteStore().canOpenInstanceInGame = true;
        await showReady();
        await joinButton().trigger('click');
        expect(calls.open).toHaveBeenCalledWith(LOCATION, '');
    });

    it('asks how to start a game that is not running', async () => {
        await showReady();
        await joinButton().trigger('click');
        expect(calls.dialog).toHaveBeenCalledWith(LOCATION);
        expect(calls.selfInvite).not.toHaveBeenCalled();
    });

    it('invites yourself when the game cannot be told to open it', async () => {
        useGameStore().isGameRunning = true;
        await showReady();
        await joinButton().trigger('click');
        await flushPromises();
        expect(calls.selfInvite).toHaveBeenCalledWith({
            worldId: 'wrld_1',
            instanceId: '1~group(grp_1)',
            shortName: ''
        });
        expect(calls.success).toHaveBeenCalled();
    });
});

it("reads the end of the hold from VRChat's message", () => {
    const source = readFileSync(resolve(import.meta.dirname, '../../services/websocket.js'), 'utf8');
    expect(source).toContain('instanceQueueReady(content.instanceLocation, content.expiry)');
});

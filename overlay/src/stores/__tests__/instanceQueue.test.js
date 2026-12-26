import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, defineStore, setActivePinia } from 'pinia';
import { nextTick, reactive, ref } from 'vue';

import { useInstanceQueueStore } from '../instanceQueue';
import { useInstanceStore } from '../instance';
import { useLocationStore } from '../location';
import { useUserStore } from '../user';
import { watchState } from '../../services/watchState';

const toasts = vi.hoisted(() => ({ list: [], dismissed: [] }));
vi.mock('vue-sonner', () => ({
    toast: {
        getToasts: () => toasts.list.filter(({ id }) => !toasts.dismissed.includes(id)),
        dismiss: (id) => toasts.dismissed.push(id)
    }
}));
vi.mock('../../services/watchState', async () => {
    const { reactive } = await import('vue');
    return { watchState: reactive({ isLoggedIn: true }) };
});
// What upstream's stores do with the queue, without the rest of the app.
vi.mock('../instance', () => ({
    useInstanceStore: defineStore('Instance', () => {
        const queuedInstances = reactive(new Map());
        return {
            queuedInstances,
            instanceQueueReady(location) {
                queuedInstances.delete(location);
                toasts.list.push({ id: `ready ${location}` });
            },
            removeQueuedInstance: (location) => void queuedInstances.delete(location),
            removeAllQueuedInstances: () => queuedInstances.clear()
        };
    })
}));
vi.mock('../location', () => ({
    useLocationStore: defineStore('Location', () => ({
        lastLocation: ref({ location: '' }),
        lastLocationDestination: ref('')
    }))
}));
vi.mock('../user', () => ({
    useUserStore: defineStore('User', () => ({
        currentUser: ref({ $locationTag: '', $travelingToLocation: '' })
    }))
}));

const HERE = 'wrld_1:1~group(grp_1)~groupAccessType(public)';
const THERE = 'wrld_2:2~group(grp_1)~groupAccessType(public)';
const inSeconds = (seconds) => new Date(Date.now() + seconds * 1000).toISOString();

let instance;
let queue;

function wait(location, position, updatedAt = Date.now()) {
    instance.queuedInstances.set(location, {
        location,
        position,
        queueSize: 9,
        updatedAt,
        $msgBox: `wait ${location}`
    });
}

beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00Z') });
    toasts.list = [];
    toasts.dismissed = [];
    watchState.isLoggedIn = true;
    setActivePinia(createPinia());
    instance = useInstanceStore();
    queue = useInstanceQueueStore();
});

afterEach(() => vi.useRealTimers());

describe('waiting', () => {
    it('shows the queue heard from last, without its toast', async () => {
        wait(HERE, 4, 1);
        wait(THERE, 2, 2);
        await nextTick();
        expect(queue.waiting).toMatchObject({ location: THERE, position: 2 });
        expect(toasts.dismissed).toEqual([`wait ${HERE}`, `wait ${THERE}`]);
    });

    it('never dismisses without an id, which would clear every toast', async () => {
        instance.queuedInstances.set(HERE, { location: HERE, updatedAt: 1, $msgBox: null });
        await nextTick();
        expect(toasts.dismissed).toEqual([]);
    });

    it('stays hidden while waiting, and shows again for the ready place and the next queue', async () => {
        wait(HERE, 4);
        queue.hide();
        expect(queue.waiting).toBeNull();
        wait(HERE, 3);
        await nextTick();
        expect(queue.waiting).toBeNull();

        instance.instanceQueueReady(HERE, inSeconds(60));
        expect(queue.ready.location).toBe(HERE);
        await nextTick();
        instance.removeQueuedInstance(HERE);
        wait(HERE, 5);
        await nextTick();
        expect(queue.waiting.position).toBe(5);
    });
});

describe('ready', () => {
    it('keeps the place until it expires', () => {
        wait(HERE, 1);
        instance.instanceQueueReady(HERE, inSeconds(60));
        expect(queue.ready).toEqual({ location: HERE, readyAt: Date.now(), expiresAt: Date.now() + 60_000 });
        // A refresh of the user can put it back in upstream's list.
        wait(HERE, 0);
        vi.advanceTimersByTime(59_999);
        expect(queue.ready).not.toBeNull();
        vi.advanceTimersByTime(1);
        expect(queue.ready).toBeNull();
        expect(queue.waiting).toBeNull();
    });

    it('takes away the toast it replaces, and no other', () => {
        toasts.list.push({ id: 'other' });
        instance.instanceQueueReady(HERE, inSeconds(60));
        expect(toasts.dismissed).toEqual([`ready ${HERE}`]);
    });

    it('ignores a place already lost, and leaves its toast', () => {
        instance.instanceQueueReady(HERE, inSeconds(-1));
        expect(queue.ready).toBeNull();
        expect(toasts.dismissed).toEqual([]);
    });

    it.each([undefined, 'soon'])('has no end when VRChat sends none (%s)', (expiry) => {
        instance.instanceQueueReady(HERE, expiry);
        vi.advanceTimersByTime(3_600_000);
        expect(queue.ready).toMatchObject({ location: HERE, expiresAt: null });
    });

    it('lets a newer place replace it, with its own time', () => {
        instance.instanceQueueReady(HERE, inSeconds(10));
        instance.instanceQueueReady(THERE, inSeconds(60));
        vi.advanceTimersByTime(30_000);
        expect(queue.ready.location).toBe(THERE);
    });

    it.each([
        ['the game log or a left message', () => instance.removeQueuedInstance(HERE)],
        ['the game closing', () => instance.removeAllQueuedInstances()],
        ['signing out', () => (watchState.isLoggedIn = false)],
        ['arriving there', () => (useLocationStore().lastLocation = { location: HERE })],
        ['VRChat saying you are on the way', () => (useUserStore().currentUser.$travelingToLocation = HERE)],
        ['closing it', () => queue.hide()]
    ])('ends with %s', async (_, end) => {
        instance.instanceQueueReady(HERE, inSeconds(60));
        end();
        await nextTick();
        expect(queue.ready).toBeNull();
    });

    it('stays when another instance is left or entered', async () => {
        instance.instanceQueueReady(HERE, inSeconds(60));
        instance.removeQueuedInstance(THERE);
        useUserStore().currentUser.$locationTag = THERE;
        await nextTick();
        expect(queue.ready.location).toBe(HERE);
    });

    it('shows the next queue for an instance whose ready place was closed', async () => {
        instance.instanceQueueReady(HERE, inSeconds(60));
        queue.hide();
        wait(HERE, 3);
        await nextTick();
        expect(queue.waiting.position).toBe(3);
    });
});

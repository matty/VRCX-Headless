import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

const mocks = vi.hoisted(() => ({ cachedWorlds: new Map(), fetch: vi.fn() }));

vi.mock('@vueuse/core', () => ({
    useIntersectionObserver: (_target, callback) => callback([{ isIntersecting: true }])
}));
vi.mock('../../api', () => ({ queryRequest: { fetch: mocks.fetch } }));
vi.mock('../../stores', () => ({ useWorldStore: () => ({ cachedWorlds: mocks.cachedWorlds }) }));

import { RETRY_DELAY_MS } from '../worldRequests';
import WorldCover from '../components/WorldCover.vue';

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

it('asks for a world again once the world cache was cleared', async () => {
    mocks.fetch.mockImplementation(async (_name, { worldId }) => {
        mocks.cachedWorlds.set(worldId, { thumbnailImageUrl: 'world.png' });
    });
    const show = async () => {
        const wrapper = mount(WorldCover, { props: { worldId: 'wrld_1' } });
        await flushPromises();
        wrapper.unmount();
    };
    await show();
    await show();
    expect(mocks.fetch).toHaveBeenCalledTimes(1);

    mocks.cachedWorlds.clear();
    vi.advanceTimersByTime(RETRY_DELAY_MS);
    await show();
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
});

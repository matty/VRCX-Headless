import { expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

const mocks = vi.hoisted(() => ({ cachedWorlds: /** @type {any} */ (null), fetch: vi.fn() }));

vi.mock('@vueuse/core', () => ({
    useIntersectionObserver: (_target, callback) => callback([{ isIntersecting: true }])
}));
vi.mock('../../api', () => ({ queryRequest: { fetch: mocks.fetch } }));
vi.mock('../../stores', () => ({ useWorldStore: () => ({ cachedWorlds: mocks.cachedWorlds }) }));

import { shallowReactive } from 'vue';

import WorldCover from '../components/WorldCover.vue';

mocks.cachedWorlds = shallowReactive(new Map());

const show = async () => {
    const wrapper = mount(WorldCover, { props: { worldId: 'wrld_1' } });
    await flushPromises();
    const picture = wrapper.find('img').exists();
    wrapper.unmount();
    return picture;
};

it('shows a world again right after the world cache was cleared', async () => {
    const world = { thumbnailImageUrl: 'world.png' };
    // Upstream fills the cache only when it asks VRChat, not when it still holds the answer.
    mocks.fetch.mockImplementationOnce(async (_name, { worldId }) => {
        mocks.cachedWorlds.set(worldId, world);
        return { ref: world };
    });
    mocks.fetch.mockResolvedValue({ ref: world });
    expect(await show()).toBe(true);
    expect(await show()).toBe(true);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);

    mocks.cachedWorlds.clear();
    expect(await show()).toBe(true);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
});

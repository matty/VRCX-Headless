import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ offerYear: vi.fn(), stopPlaying: vi.fn() }));
vi.mock('../yearRecapState', async () => {
    const { shallowRef } = await import('vue');
    return { ...mocks, playing: shallowRef(null), opening: shallowRef(null) };
});
vi.mock('../../../stores', () => ({ useGameStore: () => ({ isGameRunning: false }) }));
vi.mock('../../../services/watchState', () => ({ watchState: { isFriendsLoaded: true } }));

const { default: YearRecap } = await import('../YearRecap.vue');

beforeEach(() => {
    vi.useFakeTimers();
    mocks.offerYear.mockReset().mockResolvedValue(false);
});
afterEach(() => vi.useRealTimers());

it('offers the year again while a dialog is in the way, then stops', async () => {
    mocks.offerYear.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
    const wrapper = mount(YearRecap);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.offerYear).toHaveBeenCalledTimes(3);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.offerYear).toHaveBeenCalledTimes(4);
    wrapper.unmount();
});

it('does not ask again once it is gone', async () => {
    let answer;
    mocks.offerYear.mockReturnValueOnce(new Promise((done) => (answer = done)));
    const wrapper = mount(YearRecap);
    await vi.advanceTimersByTimeAsync(5000);
    wrapper.unmount();
    answer(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.offerYear).toHaveBeenCalledTimes(1);
});

import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ offerYear: vi.fn(), stopPlaying: vi.fn() }));
const loaded = vi.hoisted(() => vi.fn());
vi.mock('../YearRecapPlayer.vue', () => {
    loaded();
    return { default: { template: '<div />' } };
});
vi.mock('../YearRecapOpening.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../yearRecapState', async () => {
    const { shallowRef } = await import('vue');
    return { ...mocks, playing: shallowRef(null), opening: shallowRef(null) };
});
vi.mock('../../../stores', () => ({ useGameStore: () => ({ isGameRunning: false }) }));
vi.mock('../../../services/watchState', () => ({ watchState: { isFriendsLoaded: true } }));

const { default: YearRecap } = await import('../YearRecap.vue');
const { opening } = await import('../yearRecapState');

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

it('loads the player while the year is still being read, and not before', async () => {
    const wrapper = mount(YearRecap);
    await vi.advanceTimersByTimeAsync(0);
    expect(loaded).not.toHaveBeenCalled();
    opening.value = { year: 2026, problem: '' };
    await vi.waitFor(() => expect(loaded).toHaveBeenCalledTimes(1));
    wrapper.unmount();
});

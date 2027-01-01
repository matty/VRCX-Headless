import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    offerYear: vi.fn(),
    stopPlaying: vi.fn(),
    failOpening: vi.fn(),
    markShown: vi.fn(),
    noteClick: vi.fn(),
    stopOpening: vi.fn(),
    playYear: vi.fn()
}));
const game = vi.hoisted(() => ({ isGameRunning: false }));
const player = vi.hoisted(() => ({ setup: () => {} }));
const loaded = vi.hoisted(() => vi.fn());
vi.mock('../YearRecapPlayer.vue', () => {
    loaded();
    return {
        __esModule: true,
        default: { template: '<div />', emits: ['shown'], setup: (props, context) => player.setup(props, context) }
    };
});
vi.mock('../YearRecapOpening.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../yearRecapState', async () => {
    const { shallowRef } = await import('vue');
    return {
        ...mocks,
        playing: shallowRef(null),
        opening: shallowRef(null),
        loadPlayer: () => import('../YearRecapPlayer.vue')
    };
});
vi.mock('../../../stores', () => ({ useGameStore: () => game }));
vi.mock('../../../services/watchState', () => ({ watchState: { isFriendsLoaded: true } }));

const { default: YearRecap } = await import('../YearRecap.vue');
const { opening, playing } = await import('../yearRecapState');

beforeEach(() => {
    vi.useFakeTimers();
    mocks.offerYear.mockReset().mockResolvedValue(false);
});
afterEach(() => {
    vi.useRealTimers();
    game.isGameRunning = false;
    playing.value = opening.value = null;
});

it('offers the year again while a dialog is in the way, then stops', async () => {
    mocks.offerYear.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
    const wrapper = mount(YearRecap);
    await vi.advanceTimersByTimeAsync(50_000);
    expect(mocks.offerYear).toHaveBeenCalledTimes(3);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(5000);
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

it('offers it every minute, for the one left open over midnight', async () => {
    const wrapper = mount(YearRecap);
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.offerYear).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(mocks.offerYear).toHaveBeenCalledTimes(3);
    wrapper.unmount();
});

it('takes a click for looking at VRCX only while VRChat is running', async () => {
    const wrapper = mount(YearRecap);
    await vi.advanceTimersByTimeAsync(5000);
    mocks.noteClick.mockReset();
    window.dispatchEvent(new Event('pointerdown'));
    expect(mocks.noteClick).not.toHaveBeenCalled();
    game.isGameRunning = true;
    window.dispatchEvent(new Event('pointerdown'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.noteClick).toHaveBeenCalledTimes(1);
    expect(mocks.offerYear).toHaveBeenCalledTimes(2);
    wrapper.unmount();
});

it('notes that it was shown, and closes a player that broke before that', async () => {
    vi.useRealTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const options = { global: { config: { errorHandler: () => {} } } };
    player.setup = (_props, { emit }) => emit('shown');
    const wrapper = mount(YearRecap, options);
    playing.value = { year: 2026 };
    await vi.waitFor(() => expect(mocks.markShown).toHaveBeenCalledWith(2026));
    expect(mocks.failOpening).not.toHaveBeenCalled();
    playing.value = null;
    await wrapper.vm.$nextTick();
    player.setup = () => {
        throw new Error('broken');
    };
    playing.value = { year: 2026 };
    await vi.waitFor(() => expect(mocks.failOpening).toHaveBeenCalled());
    wrapper.unmount();
    warn.mockRestore();
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';

import ElapsedTimer from '../ElapsedTimer.vue';
import InstanceQueueCountdown from '../InstanceQueueCountdown.vue';

const NOW = Date.UTC(2026, 11, 20, 12);

beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
    vi.useRealTimers();
});

it.each([
    ['ElapsedTimer', ElapsedTimer, { since: NOW }, '0:00', '0:02'],
    ['InstanceQueueCountdown', InstanceQueueCountdown, { from: NOW, until: NOW + 60_000 }, '1:00', '0:58']
])('%s ticks on a timer, not on every animation frame', async (_name, component, props, atFirst, later) => {
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame');
    const wrapper = mount(/** @type {any} */ (component), { props });
    expect(wrapper.text()).toBe(atFirst);
    await vi.advanceTimersByTimeAsync(2000);
    expect(wrapper.text()).toBe(later);
    expect(frame).not.toHaveBeenCalled();
    wrapper.unmount();
});

import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ playYear: vi.fn(), save: vi.fn(), isOfferEnabled: vi.fn() }));
vi.mock('../yearRecapState', () => ({
    playYear: mocks.playYear,
    isOfferEnabled: mocks.isOfferEnabled,
    createOfferSwitch: (show) => (value) => {
        show(value);
        mocks.save(value);
    }
}));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));

const { default: YearRecapSettings } = await import('../YearRecapSettings.vue');

beforeEach(() => {
    vi.clearAllMocks();
    mocks.isOfferEnabled.mockResolvedValue(false);
});

it('plays the last finished year', async () => {
    const wrapper = mount(YearRecapSettings);
    await wrapper.find('button').trigger('click');
    expect(mocks.playYear).toHaveBeenCalledWith(new Date().getFullYear() - 1);
});

it('shows the stored switch and saves a new one', async () => {
    const wrapper = mount(YearRecapSettings);
    await flushPromises();
    const control = wrapper.find('[role="switch"]');
    expect(control.attributes('aria-checked')).toBe('false');
    await control.trigger('click');
    expect(mocks.save).toHaveBeenCalledWith(true);
    expect(control.attributes('aria-checked')).toBe('true');
});

it('shows what another device chose, once this one is looked at again', async () => {
    const wrapper = mount(YearRecapSettings);
    await flushPromises();
    mocks.isOfferEnabled.mockResolvedValue(true);
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expect(wrapper.find('[role="switch"]').attributes('aria-checked')).toBe('true');
    wrapper.unmount();
});

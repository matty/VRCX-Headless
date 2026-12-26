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

it('plays the year, and says why when it cannot', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const wrapper = mount(YearRecapSettings);
    const play = async () => {
        await wrapper.find('button').trigger('click');
        await flushPromises();
        return wrapper.text();
    };
    mocks.playYear.mockResolvedValueOnce(false);
    expect(await play()).toContain('year_recap.settings.empty');
    mocks.playYear.mockRejectedValueOnce(new Error('offline'));
    expect(await play()).toContain('year_recap.settings.failed');
    mocks.playYear.mockResolvedValueOnce(true);
    expect(await play()).toContain('year_recap.settings.play_description');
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

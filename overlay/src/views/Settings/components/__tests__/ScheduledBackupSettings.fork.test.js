import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';

import ScheduledBackupSettings from '../ScheduledBackupSettings.vue';

const mocks = vi.hoisted(() => ({
    attached: true,
    stored: /** @type {Record<string, unknown>} */ ({}),
    read: vi.fn(),
    write: vi.fn()
}));

vi.mock('@/shared/utils/serverAttached.js', () => ({ isServerAttached: () => mocks.attached }));
vi.mock('@/shared/utils', () => ({ formatDateFilter: (date) => `at ${date}` }));
vi.mock('vue-i18n', () => ({
    useI18n: () => ({
        t: (key, params) => {
            const name = key.split('.').pop();
            return params ? `${name}:${params.date}` : name;
        }
    })
}));
vi.mock('@/plugins/i18n', () => ({ i18n: { global: { t: (key) => key } } }));
vi.mock('vue-sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/services/config', () => {
    const get = async (key, fallback) => {
        mocks.read(key);
        return mocks.stored[key] ?? fallback;
    };
    const set = async (key, value) => {
        await mocks.write(key, value);
        mocks.stored[key] = value;
    };
    return { default: { getBool: get, getInt: get, getString: get, setBool: set, setInt: set } };
});
// Reka's list opens in a portal and by pointer events; what matters here is the value it is given and gives.
vi.mock('@/components/ui/select', () => {
    const slot = { template: '<slot />' };
    return {
        Select: {
            props: ['modelValue'],
            emits: ['update:modelValue'],
            template:
                '<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><slot /></select>'
        },
        SelectContent: slot,
        SelectGroup: slot,
        SelectItem: { props: ['value'], template: '<option :value="value"><slot /></option>' },
        SelectTrigger: { template: '<!-- -->' },
        SelectValue: slot
    };
});

let wrapper;

async function show(stored = {}) {
    mocks.stored = Object.fromEntries(Object.entries(stored).map(([key, value]) => [`VRCXHeadless_${key}`, value]));
    wrapper = mount(ScheduledBackupSettings);
    await flushPromises();
}

const failedAt = Date.parse('2026-01-02T12:00:00Z');

beforeEach(() => {
    setActivePinia(createPinia());
    mocks.attached = true;
    mocks.read.mockClear();
    mocks.write.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => wrapper?.unmount());

describe('ScheduledBackupSettings.vue', () => {
    it('is not there without a server, and reads nothing', async () => {
        mocks.attached = false;
        await show();
        expect(wrapper.text()).toBe('');
        expect(mocks.read).not.toHaveBeenCalled();
    });

    it('is off by default, daily, keeping seven', async () => {
        await show();
        expect(wrapper.find('[role="switch"]').attributes('aria-checked')).toBe('false');
        expect(wrapper.find('select').element.value).toBe('24');
        expect(wrapper.find('input[role="spinbutton"]').element.value).toBe('7');
        expect(wrapper.text()).toContain('none');
        expect(wrapper.text()).toContain('description');
    });

    it('stores each choice', async () => {
        await show();
        await wrapper.find('[role="switch"]').trigger('click');
        await wrapper.find('select').setValue('6');
        const keep = wrapper.find('input[role="spinbutton"]');
        await keep.setValue('12');
        await keep.trigger('blur');
        await flushPromises();
        expect(mocks.write.mock.calls).toEqual([
            ['VRCXHeadless_scheduledBackups', true],
            ['VRCXHeadless_scheduledBackupHours', 6],
            ['VRCXHeadless_scheduledBackupKeep', 12]
        ]);
    });

    // Reading an emptied field as the default could cut 30 backups to 7.
    it('keeps the stored number when the field is emptied', async () => {
        await show({ scheduledBackupKeep: 30 });
        const keep = wrapper.find('input[role="spinbutton"]');
        await keep.setValue('');
        await keep.trigger('blur');
        await flushPromises();
        expect(mocks.write).not.toHaveBeenCalled();
        expect(wrapper.find('input[role="spinbutton"]').element.value).toBe('30');
    });

    it('shows the stored value again when a change is not stored', async () => {
        await show();
        mocks.write.mockRejectedValue(new Error('refused'));
        await wrapper.find('[role="switch"]').trigger('click');
        await flushPromises();
        expect(wrapper.find('[role="switch"]').attributes('aria-checked')).toBe('false');
    });

    it('says when the last backup was made, and that a later one failed', async () => {
        const lastAt = Date.parse('2026-01-01T12:00:00Z');
        const status = (value) => JSON.stringify({ lastAt, failedAt: null, noSpace: false, ...value });
        await show({ scheduledBackups: true, scheduledBackupStatus: status({}) });
        expect(wrapper.text()).toContain('at 2026-01-01T12:00:00.000Z');
        expect(wrapper.text()).not.toContain('failed');
        wrapper.unmount();

        setActivePinia(createPinia());
        await show({ scheduledBackups: true, scheduledBackupStatus: status({ failedAt }) });
        expect(wrapper.text()).toContain('at 2026-01-01T12:00:00.000Z');
        expect(wrapper.find('[role="status"]').text()).toBe('failed:at 2026-01-02T12:00:00.000Z');
        wrapper.unmount();

        setActivePinia(createPinia());
        await show({ scheduledBackups: true, scheduledBackupStatus: status({ failedAt, noSpace: true }) });
        expect(wrapper.find('[role="status"]').text()).toBe('failed_no_space:at 2026-01-02T12:00:00.000Z');
    });

    it('does not speak of a failure once turned off', async () => {
        await show({ scheduledBackupStatus: JSON.stringify({ lastAt: null, failedAt, noSpace: false }) });
        expect(wrapper.find('[role="status"]').exists()).toBe(false);
    });
});

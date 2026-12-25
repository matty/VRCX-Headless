import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';

const stored = vi.hoisted(() => ({}));
const setString = vi.hoisted(() => vi.fn());
vi.mock('pinia', () => ({
    storeToRefs: () => ({ isLaunchOptionsDialogVisible: ref(true) }),
    defineStore: (_id, fn) => fn
}));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('../../../../stores', () => ({ useLaunchStore: () => ({}) }));
vi.mock('../../../../services/config', () => ({
    // An unset key without a default reads as null, as the real repository answers.
    default: { getString: vi.fn(async (key, fallback = null) => stored[key] ?? fallback), setString }
}));
vi.mock('../../../../shared/utils', () => ({ openExternalLink: vi.fn() }));
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import LaunchOptionsDialog from '../LaunchOptionsDialog.vue';

const slot = { template: '<div><slot /></div>' };

describe('launch arguments never set', () => {
    beforeEach(() => setString.mockClear());

    it.each([
        ['nothing', undefined],
        ['the text null, saved by an older version,', 'null']
    ])('with %s stored, shows and saves empty arguments', async (_name, value) => {
        stored.launchArguments = value;
        const wrapper = mount(LaunchOptionsDialog, {
            global: {
                stubs: {
                    Dialog: slot,
                    DialogContent: slot,
                    DialogHeader: slot,
                    DialogTitle: slot,
                    DialogFooter: slot,
                    InputGroupTextareaField: { props: ['modelValue'], template: '<pre>{{ modelValue }}</pre>' }
                }
            }
        });
        await flushPromises();
        expect(wrapper.find('pre').text()).toBe('');
        const save = wrapper.findAll('button').find((b) => b.text().includes('dialog.launch_options.save'));
        await save.trigger('click');
        expect(setString).toHaveBeenCalledWith('launchArguments', '');
        expect(setString).not.toHaveBeenCalledWith('launchArguments', 'null');
    });
});

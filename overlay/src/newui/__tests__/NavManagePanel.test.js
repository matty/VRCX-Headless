import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('reka-ui', () => ({
    DropdownMenuRadioGroup: { props: ['modelValue'], template: '<div :data-value="modelValue"><slot /></div>' },
    DropdownMenuRadioItem: {
        props: ['value'],
        emits: ['select'],
        template: '<button :data-value="value" @click="$emit(\'select\', $event)"><slot /></button>'
    }
}));
vi.mock('../../components/ui/dropdown-menu', () => ({
    DropdownMenuContent: { template: '<div><slot /></div>' },
    DropdownMenuItem: { emits: ['select'], template: '<a @click="$emit(\'select\')"><slot /></a>' },
    DropdownMenuLabel: { template: '<h6><slot /></h6>' }
}));

import NavManagePanel from '../components/NavManagePanel.vue';

function open(props = {}) {
    const act = vi.fn();
    const panel = mount(NavManagePanel, {
        props: {
            act,
            vrcxLogo: 'logo.png',
            themes: ['system', 'dark'],
            themeMode: 'dark',
            themeColors: [{ key: 'default', swatch: '#aaa' }],
            themeDisplayName: (key) => key,
            themeColorDisplayName: ({ key }) => key,
            ...props
        }
    });
    return { act, panel };
}

describe('what Manage opens', () => {
    it('picks a theme, a colour and a density in place', async () => {
        const { act, panel } = open();
        await panel.find('[data-theme-choice="dark"]').trigger('click');
        await panel.find('.manage-panel__accent').trigger('click');
        await panel.find('.manage-panel__density[data-value="compact"]').trigger('click');
        expect(act.mock.calls).toEqual([
            ['theme-select', 'dark'],
            ['theme-color-select', { key: 'default', swatch: '#aaa' }],
            ['table-density-select', 'compact']
        ]);
    });

    it("names the densities as upstream's menu does", () => {
        const names = open()
            .panel.findAll('.manage-panel__density')
            .map((item) => [item.attributes('data-value'), item.text().split('table_density_')[1]]);
        expect(names).toEqual([
            ['compact', 'compact'],
            ['comfortable', 'standard'],
            ['standard', 'comfortable']
        ]);
    });

    it('offers the update only when there is one', () => {
        expect(open().panel.text()).not.toContain('update_available');
        expect(open({ hasPendingInstall: true }).panel.text()).toContain('update_available');
    });
});

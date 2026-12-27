import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';

import { TabsUnderline } from '@/components/ui/tabs';

import SettingsGroup from '../SettingsGroup.vue';
import SettingsItem from '../SettingsItem.vue';
import SettingsSearch from '../SettingsSearch.vue';
import { collectSettings, searchSettings } from '../settingsSearch';

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));

const TABS = [
    { value: 'system', label: 'System' },
    { value: 'interface', label: 'Interface' }
];
const item = (label, description) =>
    h(SettingsItem, { label, description }, () => h('button', { 'data-for': label }, 'Change'));

const Page = defineComponent(() => {
    const tab = ref('system');
    return () =>
        h('div', [
            h(SettingsSearch, { tabs: TABS, modelValue: tab.value, 'onUpdate:modelValue': (v) => (tab.value = v) }),
            h(
                TabsUnderline,
                {
                    items: TABS,
                    unmountOnHide: false,
                    modelValue: tab.value,
                    'onUpdate:modelValue': (v) => (tab.value = v)
                },
                {
                    system: () => h(SettingsGroup, { title: 'Application' }, () => [item('Proxy'), item('Zoom level')]),
                    interface: () =>
                        h(SettingsGroup, { title: 'Appearance' }, () => [
                            item('Font', 'Used by the whole application'),
                            h('div', [h('button', 'Clear cache'), h('button', 'Refresh cache')]),
                            h('div', [h('div', [h('span', 'Visitor'), h('button', '#CCCCCC')])])
                        ])
                }
            )
        ]);
});

let wrapper;
const mountPage = () => (wrapper = mount(Page, { attachTo: document.body }));
const labels = () => wrapper.findAll('[role="option"]').map((o) => o.find('span').text());
const openTab = () => wrapper.find('[role="tab"][data-state="active"]').text();

async function type(text) {
    const input = wrapper.find('[role="combobox"]');
    input.element.focus();
    await input.setValue(text);
    return input;
}

afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
});

describe('collectSettings', () => {
    it('reads the groups, settings and lone buttons of every tab, open or not', () => {
        mountPage();
        const found = collectSettings(wrapper.element, TABS);
        expect(found.map(({ tab, group, label }) => [tab, group, label])).toEqual([
            ['system', 'Application', 'Application'],
            ['system', 'Application', 'Proxy'],
            ['system', 'Application', 'Zoom level'],
            ['interface', 'Appearance', 'Appearance'],
            ['interface', 'Appearance', 'Font'],
            ['interface', 'Appearance', 'Clear cache'],
            ['interface', 'Appearance', 'Refresh cache'],
            ['interface', 'Appearance', 'Visitor']
        ]);
        expect(found.find(({ label }) => label === 'Font').description).toBe('Used by the whole application');
    });
});

describe('searchSettings', () => {
    const entry = (label, description = '', group = '') => ({ label, description, group, tabLabel: 'System' });
    const find = (entries, query) => searchSettings(entries, query).map(({ label }) => label);

    it('puts a label that starts with the query first, and a match in the description last', () => {
        const entries = [entry('Alarm', 'A sound'), entry('Play a sound'), entry('Sound')];
        expect(find(entries, 'sound')).toEqual(['Sound', 'Play a sound', 'Alarm']);
    });

    it('needs every word, in any order and any of the texts', () => {
        const entries = [entry('Volume', '', 'Alarm'), entry('Volume', '', 'Speech')];
        expect(searchSettings(entries, 'volume alarm')).toEqual([entries[0]]);
    });

    it('ignores case and accents', () => {
        expect(find([entry('Démarrer')], 'DEMA')).toEqual(['Démarrer']);
    });

    it('finds nothing for a blank query', () => {
        expect(find([entry('Sound')], '  ')).toEqual([]);
    });
});

describe('SettingsSearch', () => {
    it('opens the tab of the picked setting and focuses its control', async () => {
        mountPage();
        const input = await type('app');
        expect(labels()).toEqual([
            'Application',
            'Appearance',
            'Proxy',
            'Zoom level',
            'Font',
            'Clear cache',
            'Refresh cache',
            'Visitor'
        ]);

        await input.setValue('font');
        await input.trigger('keydown', { key: 'Enter' });
        await flushPromises();

        expect(openTab()).toBe('Interface');
        expect(document.activeElement.dataset.for).toBe('Font');
        expect(wrapper.find('[role="listbox"]').exists()).toBe(false);
        expect(input.element.value).toBe('');
    });

    it('searches again after a heading, which has nothing to focus, was picked', async () => {
        mountPage();
        const input = await type('appearance');
        await input.trigger('keydown', { key: 'Enter' });
        await flushPromises();
        expect(openTab()).toBe('Interface');
        expect(wrapper.find('[role="listbox"]').exists()).toBe(false);

        await type('font');
        expect(labels()).toEqual(['Font']);
    });

    it('moves through the results with the arrow keys, round the ends', async () => {
        mountPage();
        const input = await type('cache');
        const selected = () => wrapper.find('[aria-selected="true"] span').text();
        expect(selected()).toBe('Clear cache');
        await input.trigger('keydown', { key: 'ArrowUp' });
        expect(selected()).toBe('Refresh cache');
        await input.trigger('keydown', { key: 'ArrowDown' });
        expect(selected()).toBe('Clear cache');
    });

    it('says when there is nothing, and Escape clears the search', async () => {
        mountPage();
        const input = await type('xyzzy');
        expect(wrapper.text()).toContain('view.settings.search.empty');
        await input.trigger('keydown', { key: 'Escape' });
        expect(input.element.value).toBe('');
        expect(wrapper.text()).not.toContain('view.settings.search.empty');
    });
});

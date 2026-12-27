import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal()),
    useI18n: () => ({ t: (key) => key })
}));
vi.mock('@/components/ui/dialog', () => {
    const slot = { template: '<div><slot /></div>' };
    return { Dialog: slot, DialogContent: slot, DialogFooter: slot, DialogHeader: slot, DialogTitle: slot };
});
vi.mock('../components/panelRegistry', () => ({ panelComponentMap: {} }));

const { forkWidgetComponents, forkWidgetDefinitions } = await import('../forkWidgets');
const { default: DashboardPanel } = await import('../components/DashboardPanel.vue');
const { default: PanelSelector } = await import('../components/PanelSelector.vue');

const mounted = [];
function open(component, props) {
    const wrapper = mount(component, { props, attachTo: document.body });
    mounted.push(wrapper);
    return wrapper;
}
afterEach(() => mounted.splice(0).forEach((wrapper) => wrapper.unmount()));

describe("the fork's dashboard widgets", () => {
    it('can each be drawn', () => {
        expect(Object.keys(forkWidgetComponents)).toEqual(forkWidgetDefinitions.map(({ key }) => key));
    });

    it.each(forkWidgetDefinitions)('$key can be picked for a panel, which then says its name', (widget) => {
        const picker = open(PanelSelector, { open: true });
        const option = picker.findAll('button').find((item) => item.text() === widget.labelKey);
        option.trigger('click');
        expect(picker.emitted('select')).toEqual([[{ key: widget.key, config: widget.defaultConfig }]]);

        const panel = open(DashboardPanel, { panelData: { key: widget.key, config: {} }, isEditing: true });
        expect(panel.text()).toContain(widget.labelKey);
        expect(panel.find(`.${widget.icon}`).exists()).toBe(true);
    });
});

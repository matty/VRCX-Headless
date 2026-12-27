import { defineComponent, nextTick } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';

import { setNewUi } from '../newUi';
import { isToolPanel, withNewUiPanels } from '../panels';

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));

const Page = defineComponent({ template: '<p class="x-container">page</p>' });
const Widget = defineComponent({ template: '<p>widget</p>' });

beforeEach(() => setNewUi(false));

describe('withNewUiPanels', () => {
    it("shows upstream's page bare while off, and in its frame without a header while on", async () => {
        const wrapper = mount(withNewUiPanels({ 'game-log': Page })['game-log']);
        expect(wrapper.html()).toBe('<p class="x-container">page</p>');
        setNewUi(true);
        await nextTick();
        expect(wrapper.attributes('data-new-ui-page')).toBe('game-log');
        expect(wrapper.element.children).toHaveLength(1);
        expect(wrapper.find('p').classes()).toContain('new-ui-fill');
    });

    it('leaves a widget as it is', () => {
        expect(withNewUiPanels({ 'widget:feed': Widget })['widget:feed']).toBe(Widget);
    });

    it("adds the event timeline under its tool's key, for a dashboard to offer and name it", async () => {
        const { navDefinitions } = await import('../../shared/constants/ui');
        const key = 'tool-group-event-timeline';
        expect(withNewUiPanels({})).toHaveProperty(key);
        expect(isToolPanel(key)).toBe(true);
        expect(isToolPanel('tool-recap')).toBe(false);
        expect(navDefinitions.find((definition) => definition.key === key)?.routeName).toBe('group-event-timeline');
    });
});

describe('FramedPage', () => {
    it("hands what the route passes to the page, as a dashboard's id", async () => {
        const { withNewUi } = await import('../routes');
        const Dashboard = defineComponent({ props: ['id'], template: '<p>{{ id }}</p>' });
        const [route] = withNewUi([{ path: 'dashboard/:id', name: 'dashboard', component: Dashboard }]);
        setNewUi(true);
        const wrapper = mount(route.component, { props: { id: 'mine' } });
        expect(wrapper.text()).toBe('mine');
        expect(wrapper.attributes('id')).toBeUndefined();
    });
});

import { defineComponent, nextTick } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'VRCXHeadless_newUi';

vi.mock('../views/FramedPage.vue', () => ({
    __esModule: true,
    default: { props: ['page', 'name', 'title'], template: '<div>{{ name }}: <component :is="page" /></div>' }
}));
vi.mock('../views/NewFeed.vue', () => ({ __esModule: true, default: { template: '<p>new feed</p>' } }));

async function load() {
    vi.resetModules();
    return { ...(await import('../newUi')), ...(await import('../routes')) };
}

beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-ui');
});

describe('the New UI switch', () => {
    it('is off until it is turned on', async () => {
        const { isNewUi } = await load();
        expect(isNewUi.value).toBe(false);
        expect(document.documentElement.hasAttribute('data-ui')).toBe(false);
    });

    it('is read back as the app loads, before anything renders', async () => {
        localStorage.setItem(KEY, 'true');
        const { isNewUi } = await load();
        expect(isNewUi.value).toBe(true);
        expect(document.documentElement.getAttribute('data-ui')).toBe('new');
    });

    it('applies at once, both ways, and remembers', async () => {
        const { setNewUi } = await load();
        setNewUi(true);
        expect(document.documentElement.getAttribute('data-ui')).toBe('new');
        expect(localStorage.getItem(KEY)).toBe('true');
        setNewUi(false);
        expect(document.documentElement.hasAttribute('data-ui')).toBe(false);
        expect(localStorage.getItem(KEY)).toBe('false');
    });

    it('still switches when storage is blocked', async () => {
        const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        const { isNewUi, setNewUi } = await load();
        setNewUi(true);
        expect(isNewUi.value).toBe(true);
        blocked.mockRestore();
    });
});

describe('withNewUi', () => {
    const Feed = defineComponent({ template: '<p>upstream feed</p>' });
    const Other = defineComponent({ template: '<p>other</p>' });
    const routes = [
        {
            path: '/',
            component: Other,
            children: [
                { path: 'feed', name: 'feed', component: Feed },
                { path: 'other', name: 'other', component: Other, meta: { fullScreen: true } }
            ]
        }
    ];

    it('leaves every route it has no page for as it was', async () => {
        const { withNewUi } = await load();
        const [layout] = withNewUi(routes);
        expect(layout.component).toBe(Other);
        expect(layout.children[1]).toEqual(routes[0].children[1]);
    });

    it("puts upstream's page in the frame while on, when the page has no rebuilt version", async () => {
        const { setNewUi, withNewUi } = await load();
        const [search] = withNewUi([{ path: 'search', name: 'search', component: Other }]);
        const wrapper = mount(search.component);
        expect(wrapper.text()).toBe('other');
        setNewUi(true);
        await nextTick();
        await vi.dynamicImportSettled();
        await flushPromises();
        expect(wrapper.text()).toBe('search: other');
    });

    it('keeps Settings mounted when the switch in it is flipped', async () => {
        const { setNewUi, withNewUi } = await load();
        const mounted = vi.fn();
        const Settings = defineComponent({ mounted, template: '<p>settings</p>' });
        const wrapper = mount(withNewUi([{ path: 'settings', name: 'settings', component: Settings }])[0].component);
        setNewUi(true);
        await nextTick();
        setNewUi(false);
        await nextTick();
        expect(wrapper.text()).toContain('settings');
        expect(mounted).toHaveBeenCalledTimes(1);
    });

    it('keeps a lazy page lazy, and the names the main layout leaves out of its page cache', async () => {
        const { withNewUi } = await load();
        const loader = vi.fn(async () => ({ default: Other }));
        const [chart] = withNewUi([{ path: 'charts/mutual', name: 'charts-mutual', component: loader }]);
        expect(loader).not.toHaveBeenCalled();
        const component = await chart.component();
        expect(component.name).toBe('ChartsMutual');
        expect(mount(component).text()).toBe('other');
    });

    it("renders upstream's page while off and the rebuilt one while on, without a reload", async () => {
        const { setNewUi, withNewUi } = await load();
        const wrapper = mount(withNewUi(routes)[0].children[0].component);
        expect(wrapper.text()).toBe('upstream feed');
        setNewUi(true);
        await nextTick();
        await vi.dynamicImportSettled();
        await flushPromises();
        expect(wrapper.text()).toBe('new feed');
        setNewUi(false);
        await nextTick();
        expect(wrapper.text()).toBe('upstream feed');
    });
});

import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ stored: new Map(), push: vi.fn(), error: vi.fn(), setString: vi.fn() }));

vi.mock('vue-router', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('vue-sonner', () => ({ toast: { error: mocks.error } }));
vi.mock('../../../services/config', () => ({
    default: { getString: async (key, fallback) => mocks.stored.get(key) ?? fallback, setString: mocks.setString }
}));
vi.mock('../../../stores', async () => import('../../../stores/dashboard'));
vi.mock('@/components/ui/dropdown-menu', () => {
    const plain = { template: '<div><slot /></div>' };
    return {
        DropdownMenu: plain,
        DropdownMenuContent: plain,
        DropdownMenuSeparator: { template: '<hr />' },
        DropdownMenuTrigger: plain,
        DropdownMenuItem: { emits: ['select'], template: '<button @click="$emit(\'select\')"><slot /></button>' }
    };
});

const { NAV_CONFIG_KEY } = await import('../../../components/nav-menu/navConfigUtils');
const { useDashboardStore } = await import('../../../stores/dashboard');
const { default: AddToDashboard } = await import('../AddToDashboard.vue');

const KEY = 'tool-group-event-timeline';
const ROW = { panels: [KEY], direction: 'horizontal' };
const FEED_ROW = { panels: ['feed', null], direction: 'vertical' };
let store;

function open() {
    return mount(AddToDashboard, { props: { panelKey: KEY, name: 'Event Timeline' } });
}
const storedLayout = () => JSON.parse(mocks.stored.get(NAV_CONFIG_KEY)).layout.map(({ key }) => key);

beforeEach(async () => {
    vi.clearAllMocks();
    mocks.stored.clear();
    mocks.setString.mockImplementation(async (key, value) => void mocks.stored.set(key, value));
    setActivePinia(createPinia());
    store = useDashboardStore();
});

describe('adding the event timeline to a dashboard', () => {
    it('puts it under what a dashboard has, and shows that dashboard', async () => {
        const { id } = await store.createDashboard('Mine');
        await store.updateDashboard(id, { rows: [FEED_ROW] });
        const wrapper = open();
        await wrapper.find('[data-dashboard]').trigger('click');
        await flushPromises();
        expect(store.getDashboard(id).rows).toEqual([FEED_ROW, ROW]);
        expect(mocks.push).toHaveBeenCalledWith({ name: 'dashboard', params: { id } });
        expect(mocks.stored.has(NAV_CONFIG_KEY)).toBe(false);
    });

    it('only opens a dashboard that has it', async () => {
        const { id } = await store.createDashboard('Mine');
        await store.updateDashboard(id, { rows: [ROW] });
        const wrapper = open();
        expect(wrapper.find('[data-dashboard]').text()).toContain('dashboard.add_to.added');
        await wrapper.find('[data-dashboard]').trigger('click');
        await flushPromises();
        expect(store.getDashboard(id).rows).toEqual([ROW]);
        expect(mocks.push).toHaveBeenCalledTimes(1);
    });

    it('makes a new dashboard with it, in the menu before Direct Access', async () => {
        const layout = ['feed', 'direct-access'].map((key) => ({ type: 'item', key }));
        mocks.stored.set(NAV_CONFIG_KEY, JSON.stringify({ layout, hiddenKeys: ['search'] }));
        const updated = vi.fn();
        window.addEventListener('vrcx:nav-layout-updated', updated, { once: true });
        await open().find('[data-new-dashboard]').trigger('click');
        await flushPromises();
        const [dashboard] = store.dashboards;
        expect(dashboard).toMatchObject({ name: 'Event Timeline', rows: [ROW] });
        expect(storedLayout()).toEqual(['feed', `dashboard-${dashboard.id}`, 'direct-access']);
        expect(JSON.parse(mocks.stored.get(NAV_CONFIG_KEY)).hiddenKeys).toEqual(['search']);
        expect(updated).toHaveBeenCalledTimes(1);
        expect(mocks.push).toHaveBeenCalledWith({ name: 'dashboard', params: { id: dashboard.id } });
    });

    it('says so when it could not be saved, and shows the dashboards as they were', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { id } = await store.createDashboard('Mine');
        mocks.setString.mockRejectedValue(new Error('offline'));
        const wrapper = open();
        for (const target of ['[data-new-dashboard]', '[data-dashboard]']) {
            await wrapper.find(target).trigger('click');
            await flushPromises();
            expect(mocks.error).toHaveBeenLastCalledWith('dashboard.add_to.failed');
            expect(store.dashboards).toMatchObject([{ id, rows: [] }]);
        }
        expect(mocks.error).toHaveBeenCalledTimes(2);
        expect(mocks.push).not.toHaveBeenCalled();
    });

    it('opens a new dashboard that could not be put in the menu', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.setString.mockImplementation(async (key) => {
            if (key === NAV_CONFIG_KEY) {
                throw new Error('offline');
            }
        });
        await open().find('[data-new-dashboard]').trigger('click');
        await flushPromises();
        expect(mocks.error).toHaveBeenCalledWith('dashboard.add_to.menu_failed');
        expect(store.dashboards).toHaveLength(1);
        expect(mocks.push).toHaveBeenCalledTimes(1);
    });
});

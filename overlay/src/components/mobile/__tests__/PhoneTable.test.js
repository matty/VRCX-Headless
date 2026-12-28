import { h, nextTick, ref, shallowRef } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

import { useVrcxVueTable } from '../../../lib/table/useVrcxVueTable';

import PhoneTable from '../PhoneTable.vue';

const mocks = vi.hoisted(() => ({ phone: null, newUi: null, endReached: null }));

vi.mock('@vueuse/core', async (importOriginal) => ({
    ...(await importOriginal()),
    useMediaQuery: () => mocks.phone,
    useIntersectionObserver: (_, callback) => {
        mocks.endReached = () => callback([{ isIntersecting: true }]);
    }
}));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key, locale: { value: 'en' } }) }));
vi.mock('../../../newui/newUi', () => ({
    get isNewUi() {
        return mocks.newUi;
    }
}));
vi.mock('../../../newui/gameLogDays', () => ({ dayName: (date) => `day ${date.getDate()}` }));
vi.mock('../../../shared/utils', () => ({ formatDateFilter: (value) => value.slice(11, 16) }));
vi.mock('../PhoneRowPicture.vue', () => ({ default: { template: '<i />' } }));
vi.mock('../../ui/data-table/DataTableLayout.vue', () => ({
    default: { template: '<table data-testid="upstream-table"><slot name="toolbar" /></table>' }
}));
vi.mock('../../ui/data-table/DataTableEmpty.vue', () => ({
    default: { props: ['type'], template: '<p data-testid="empty">{{ type }}</p>' }
}));

const COLUMNS = [
    { id: 'created_at', accessorKey: 'created_at', header: ({ column }) => h('button', column.id) },
    { id: 'type', accessorKey: 'type', header: () => 'Type' },
    { id: 'displayName', accessorKey: 'displayName', header: ({ column }) => h('button', column.id) },
    { id: 'detail', accessorKey: 'detail', header: () => 'Detail' }
].map((column) => ({ ...column, cell: ({ row }) => h('span', row.original[column.id]) }));

const rowsOf = (count) =>
    Array.from({ length: count }, (_, i) => ({
        created_at: `2026-03-0${i < 2 ? 2 : 1}T10:00:00`,
        type: 'GPS',
        displayName: `Friend ${i}`,
        detail: 'Somewhere'
    }));

let wrapper;
let data;

async function mountTable(attrs = {}, { slots = {}, options = {} } = {}) {
    const Page = {
        setup() {
            const { table } = useVrcxVueTable({
                get data() {
                    return data.value;
                },
                columns: COLUMNS,
                getRowId: (row) => row.displayName,
                initialPagination: { pageIndex: 0, pageSize: 5 },
                ...options
            });
            return () => h(PhoneTable, { table, ...attrs }, { toolbar: () => h('div', 'tools'), ...slots });
        }
    };
    wrapper = mount(Page);
    await vi.dynamicImportSettled();
    await flushPromises();
}

beforeEach(() => {
    mocks.phone = ref(true);
    mocks.newUi = ref(true);
    data = shallowRef([]);
});

afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
});

describe('PhoneTable', () => {
    it.each([
        ['on a wider screen', () => (mocks.phone.value = false)],
        ['with the New UI off', () => (mocks.newUi.value = false)]
    ])("is upstream's table %s", async (_, set) => {
        set();
        data.value = rowsOf(1);
        await mountTable();
        expect(wrapper.find('[data-testid="upstream-table"]').text()).toBe('tools');
        expect(wrapper.find('.phone-row').exists()).toBe(false);
    });

    it('lists what each row says, under its day, past the page size', async () => {
        data.value = rowsOf(8);
        await mountTable();
        expect(wrapper.findAll('.phone-table__day').map((heading) => heading.text())).toEqual(['day 2', 'day 1']);
        const rows = wrapper.findAll('.phone-row');
        expect(rows).toHaveLength(8);
        expect(rows[0].get('.phone-row__title').text()).toBe('Friend 0');
        expect(rows[0].get('.phone-row__time').text()).toBe('10:00');
        expect(rows[0].get('.phone-row__line').text()).toBe('GPSSomewhere');
    });

    it('draws rows that arrive after it did, as they do from the server', async () => {
        await mountTable();
        expect(wrapper.get('[data-testid="empty"]').text()).toBe('nodata');

        data.value = rowsOf(3);
        await flushPromises();
        expect(wrapper.findAll('.phone-row')).toHaveLength(3);
        data.value = rowsOf(4);
        await flushPromises();
        expect(wrapper.findAll('.phone-row')).toHaveLength(4);
        expect(wrapper.find('.phone-table__sort').exists()).toBe(true);
    });

    it('adds rows as the end is reached, up to what the page lists', async () => {
        data.value = rowsOf(80);
        await mountTable({ totalItems: 50 });
        expect(wrapper.findAll('.phone-row')).toHaveLength(30);
        mocks.endReached();
        await nextTick();
        expect(wrapper.findAll('.phone-row')).toHaveLength(50);
    });

    it("does the table's own thing when a row is tapped", async () => {
        const onRowClick = vi.fn();
        data.value = rowsOf(1);
        await mountTable({ onRowClick });
        await wrapper.get('.phone-row').trigger('click');
        expect(onRowClick.mock.calls[0][0].original.displayName).toBe('Friend 0');
    });

    it.each([
        ['on its own', {}],
        ['with a menu on a long press', { 'row-context-menu': () => h('div') }]
    ])('opens the details of a row from a button, which a keyboard reaches, %s', async (_, slots) => {
        data.value = rowsOf(1);
        await mountTable(
            {},
            {
                slots: { ...slots, expanded: ({ row }) => h('em', `About ${row.original.displayName}`) },
                options: { tableOptions: { getRowCanExpand: () => true } }
            }
        );
        const button = wrapper.get('button.phone-row__expand');
        expect(button.attributes()).toMatchObject({ 'aria-expanded': 'false', 'aria-label': 'mobile.table.details' });

        await button.trigger('click');
        expect(button.attributes('aria-expanded')).toBe('true');
        expect(wrapper.get('.phone-row__more').text()).toBe('About Friend 0');
        await button.trigger('click');
        expect(wrapper.find('.phone-row__more').exists()).toBe(false);
    });
});

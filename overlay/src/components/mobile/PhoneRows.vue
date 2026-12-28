<template>
    <div class="phone-table data-table" :class="{ 'phone-table--fills': autoHeight }">
        <div v-if="$slots.toolbar" class="mb-2">
            <slot name="toolbar" />
        </div>

        <div v-if="sortOptions.length > 1 && rows.length" class="phone-table__bar">
            <span class="tabular-nums">{{ rows.length }}</span>
            <DropdownMenu>
                <DropdownMenuTrigger as-child>
                    <button type="button" class="phone-table__sort">
                        <ArrowUpDown class="size-4" aria-hidden="true" />
                        {{ sortedColumn ? resolveHeaderLabel(sortedColumn) : t('mobile.table.sort') }}
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" class="w-56">
                    <DropdownMenuItem v-for="column in sortOptions" :key="column.id" @select="sortBy(column)">
                        <span>{{ resolveHeaderLabel(column) }}</span>
                        <component
                            :is="sorting[0]?.desc ? ArrowDown : ArrowUp"
                            v-if="column.id === sorting[0]?.id"
                            class="ml-auto size-4" />
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>

        <div class="phone-table__scroll" :style="autoHeight ? undefined : tableStyle">
            <section v-for="day in days" :key="day.key">
                <h2 v-if="day.date" class="phone-table__day">{{ dayName(day.date, locale) }}</h2>
                <ul class="phone-table__rows">
                    <template v-for="row in day.rows" :key="row.id">
                        <ContextMenu v-if="$slots['row-context-menu']">
                            <ContextMenuTrigger as-child>
                                <PhoneRow
                                    :row="row"
                                    :parts="parts"
                                    :is-under-day="!!day.date"
                                    :class="rowClass?.(row)"
                                    :can-expand="canExpand(row)"
                                    :has-tap="hasTap(row)"
                                    @click="tap(row, $event)">
                                    <template v-if="canExpand(row) && row.getIsExpanded()" #expanded>
                                        <slot v-if="$slots.expanded" name="expanded" :row="row" />
                                        <FlexRender v-else :render="expandedRenderer" :props="{ row }" />
                                    </template>
                                </PhoneRow>
                            </ContextMenuTrigger>
                            <slot name="row-context-menu" :row="row" />
                        </ContextMenu>
                        <PhoneRow
                            v-else
                            :row="row"
                            :parts="parts"
                            :is-under-day="!!day.date"
                            :class="rowClass?.(row)"
                            :can-expand="canExpand(row)"
                            :has-tap="hasTap(row)"
                            @click="tap(row, $event)">
                            <template v-if="canExpand(row) && row.getIsExpanded()" #expanded>
                                <slot v-if="$slots.expanded" name="expanded" :row="row" />
                                <FlexRender v-else :render="expandedRenderer" :props="{ row }" />
                            </template>
                        </PhoneRow>
                    </template>
                </ul>
            </section>

            <slot v-if="rows.length === 0" name="empty">
                <DataTableEmpty v-if="!loading" :type="totalRows === 0 ? 'nodata' : 'nomatch'" />
            </slot>
            <div v-if="shown < rows.length" :key="shown" ref="end" class="h-px" />
            <div v-if="loading" class="phone-table__loading"><Spinner class="text-2xl" /></div>
        </div>
    </div>
</template>

<script setup>
    /**
     * A table as a list of rows (`PhoneTable.vue`), from the same table object: the filters, the sorting and what each
     * cell draws stay upstream's. In place of pages, more rows are added as the end comes into view. The page size is
     * a setting the desktop shares, so it is neither read nor written here.
     */
    import { computed, ref, shallowRef, useSlots, watch, watchEffect } from 'vue';
    import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-vue-next';
    import { FlexRender } from '@tanstack/vue-table';
    import { useI18n } from 'vue-i18n';
    import { useIntersectionObserver } from '@vueuse/core';

    import { ContextMenu, ContextMenuTrigger } from '../ui/context-menu';
    import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
    import { Spinner } from '../ui/spinner';
    import { dayName } from '../../newui/gameLogDays';
    import { groupRowsByDay, rowParts } from './phoneRows';
    import { resolveHeaderLabel } from '../ui/data-table/dataTableHelpers.js';

    import DataTableEmpty from '../ui/data-table/DataTableEmpty.vue';
    import PhoneRow from './PhoneRow.vue';

    /** Rows drawn at first, and added each time the end is reached. */
    const STEP = 30;

    // Upstream's props that only a table with pages and headings has are taken and not used.
    defineOptions({ inheritAttrs: false });
    const props = defineProps({
        table: { type: Object, required: true },
        tableStyle: { type: Object, default: null },
        loading: { type: Boolean, default: false },
        totalItems: { type: Number, default: 0 },
        onSortChange: { type: Function, default: null },
        onRowClick: { type: Function, default: null },
        rowClass: { type: Function, default: null },
        autoHeight: { type: Boolean, default: false }
    });

    const { t, locale } = useI18n();

    const columns = computed(() => props.table.getVisibleLeafColumns());
    const sorting = computed(() => props.table.atoms?.sorting?.get() ?? []);
    const sortedColumn = computed(() => columns.value.find((column) => column.id === sorting.value[0]?.id));
    const parts = computed(() =>
        rowParts(
            columns.value.map((column) => column.id),
            sorting.value[0]?.id
        )
    );

    const totalRows = computed(() => props.table.getCoreRowModel().rows.length);
    const rows = computed(() => {
        const all = props.table.getPrePaginatedRowModel().rows;
        // The page's own cap on how much it lists (Feed, Game Log).
        return props.totalItems > 0 ? all.slice(0, props.totalItems) : all;
    });

    const shown = ref(STEP);
    const days = computed(() => {
        const visible = rows.value.slice(0, shown.value);
        const { time } = parts.value;
        return groupRowsByDay(visible, (row) => (time ? row.getValue(time) : null));
    });

    const end = ref(null);
    useIntersectionObserver(
        end,
        ([entry]) => {
            if (entry?.isIntersecting) {
                shown.value += STEP;
            }
        },
        { rootMargin: '600px' }
    );
    watch(sorting, (value) => {
        shown.value = STEP;
        props.onSortChange?.(value);
    });

    /**
     * The columns whose heading is a button on the desktop, which sorts by them, rather than plain text. Not a
     * computed: read while the list draws, the buttons made here would be taken for part of it, and its next update
     * would fail.
     */
    const sortOptions = shallowRef([]);
    watchEffect(() => {
        const headers = props.table.getHeaderGroups().flatMap((group) => group.headers);
        sortOptions.value = headers
            .filter((header) => {
                const { column } = header;
                const draw = column.columnDef.header;
                const drawn = typeof draw === 'function' && column.getCanSort() ? draw(header.getContext()) : null;
                return drawn !== null && typeof drawn === 'object';
            })
            .map(({ column }) => column);
    });

    function sortBy(column) {
        const current = sorting.value[0];
        column.toggleSorting(current?.id === column.id ? !current.desc : column.getFirstSortDir() === 'desc');
    }

    const expandedRenderer = computed(
        () =>
            props.table.getAllColumns().find((column) => column.columnDef.meta?.expandedRow)?.columnDef.meta.expandedRow
    );
    const slots = useSlots();
    const canExpand = (row) => Boolean(expandedRenderer.value || slots.expanded) && row.getCanExpand();
    const hasTap = (row) => Boolean(props.onRowClick) || canExpand(row);

    function tap(row, event) {
        if (props.onRowClick) {
            props.onRowClick(row);
            return;
        }
        // A name, a place or a button in the row does its own thing.
        if (canExpand(row) && !event.target.closest('button, a, .cursor-pointer, .phone-row__more')) {
            row.toggleExpanded();
        }
    }
</script>

<template>
    <li class="phone-row" :data-tap="hasTap || undefined">
        <div class="phone-row__main">
            <span v-if="cells[parts.select]" class="phone-row__select"><Cell :cell="cells[parts.select]" /></span>
            <span v-if="cells[parts.picture]" class="phone-row__picture"><Cell :cell="cells[parts.picture]" /></span>
            <PhoneRowPicture v-else-if="subject" class="phone-row__picture" v-bind="subject" />

            <div class="phone-row__text">
                <div class="phone-row__top">
                    <span v-if="titleCell" class="phone-row__title"><Cell :cell="titleCell" /></span>
                    <span v-if="cells[parts.mark]" class="phone-row__mark"><Cell :cell="cells[parts.mark]" /></span>
                    <span v-if="cells[parts.time]" class="phone-row__time">
                        <template v-if="isUnderDay">{{ clock }}</template>
                        <Cell v-else :cell="cells[parts.time]" />
                    </span>
                </div>
                <div v-if="cells[parts.kind] || detailCell || canExpand" class="phone-row__line">
                    <span v-if="cells[parts.kind]" class="phone-row__kind"><Cell :cell="cells[parts.kind]" /></span>
                    <span v-if="detailCell" class="phone-row__detail"><Cell :cell="detailCell" /></span>
                    <button
                        v-if="canExpand"
                        type="button"
                        class="phone-row__expand"
                        :aria-label="t('mobile.table.details')"
                        :aria-expanded="row.getIsExpanded()"
                        @click.stop="row.toggleExpanded()">
                        <ChevronDown class="size-4" aria-hidden="true" />
                    </button>
                </div>
                <dl v-if="facts.length" class="phone-row__facts">
                    <div v-for="cell in facts" :key="cell.id">
                        <dt v-if="cell.column.accessorFn">{{ resolveHeaderLabel(cell.column) }}</dt>
                        <dd><Cell :cell="cell" /></dd>
                    </div>
                </dl>
            </div>

            <div v-if="cells[parts.actions]" class="phone-row__actions"><Cell :cell="cells[parts.actions]" /></div>
        </div>
        <div v-if="$slots.expanded" class="phone-row__more"><slot name="expanded" /></div>
    </li>
</template>

<script setup>
    /** One row of a phone's list: a picture, who and when, what happened, then whatever else the table shows. */
    import { computed, h } from 'vue';
    import { ChevronDown } from 'lucide-vue-next';
    import { FlexRender } from '@tanstack/vue-table';
    import { useI18n } from 'vue-i18n';

    import { formatDateFilter } from '../../shared/utils';
    import { hasFact, rowSubject } from './phoneRows';
    import { resolveHeaderLabel } from '../ui/data-table/dataTableHelpers.js';

    import PhoneRowPicture from './PhoneRowPicture.vue';

    const props = defineProps({
        row: { type: Object, required: true },
        /** Column ids by what they are in the row (`rowParts`). */
        parts: { type: Object, required: true },
        /** Under a day's heading only the time is left to say. */
        isUnderDay: { type: Boolean, default: false },
        /** It has details to open. */
        canExpand: { type: Boolean, default: false },
        /** Tapping the row does something. */
        hasTap: { type: Boolean, default: false }
    });

    const { t } = useI18n();

    /** What upstream's column draws for this row. */
    const Cell = ({ cell }) => h(FlexRender, { render: cell.column.columnDef.cell, props: cell.getContext() });
    Cell.props = ['cell'];

    const cells = computed(() => Object.fromEntries(props.row.getVisibleCells().map((cell) => [cell.column.id, cell])));
    /** A row about nobody, such as a world you went to, is named by its detail. */
    const isNamed = computed(() => {
        const title = cells.value[props.parts.title];
        const detail = cells.value[props.parts.detail];
        return Boolean(title) && (hasFact(title) || !detail || !hasFact(detail));
    });
    const titleCell = computed(() => cells.value[isNamed.value ? props.parts.title : props.parts.detail]);
    const detailCell = computed(() => (isNamed.value ? cells.value[props.parts.detail] : undefined));
    const facts = computed(() =>
        props.parts.facts.map((id) => cells.value[id]).filter((cell) => cell && hasFact(cell))
    );
    const subject = computed(() => rowSubject(props.row.original));
    const clock = computed(() => formatDateFilter(props.row.getValue(props.parts.time), 'time'));
</script>

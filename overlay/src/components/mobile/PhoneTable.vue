<template>
    <DataTableLayout v-if="!isList" v-bind="$attrs">
        <template v-for="(_, name) in $slots" :key="name" #[name]="slotProps">
            <slot :name="name" v-bind="slotProps ?? {}" />
        </template>
    </DataTableLayout>
    <PhoneRows v-else v-bind="$attrs">
        <template v-for="(_, name) in $slots" :key="name" #[name]="slotProps">
            <slot :name="name" v-bind="slotProps ?? {}" />
        </template>
    </PhoneRows>
</template>

<script setup>
    /**
     * Fork, web client only: what every table of the app is on a phone with the New UI on. `client-web/aliases.ts`
     * points imports of upstream's `DataTableLayout.vue` here, and this file's own import reaches upstream's. On a
     * wider screen, or with the New UI off, it is upstream's table with nothing changed.
     */
    import { computed, defineAsyncComponent } from 'vue';
    import { useMediaQuery } from '@vueuse/core';

    import { isNewUi } from '../../newui/newUi';
    import { MOBILE_QUERY } from './constants';

    import DataTableLayout from '../ui/data-table/DataTableLayout.vue';

    const PhoneRows = defineAsyncComponent(() => import('./PhoneRows.vue'));

    defineOptions({ inheritAttrs: false });

    const isPhone = useMediaQuery(MOBILE_QUERY);
    const isList = computed(() => isPhone.value && isNewUi.value);
</script>

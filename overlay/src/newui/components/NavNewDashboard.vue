<template>
    <SidebarMenuItem v-if="isNewUi">
        <SidebarMenuButton :tooltip="t('dashboard.new_dashboard')" @click="emit('create')">
            <i class="ri-add-line inline-flex size-6 items-center justify-center text-lg" />
            <span v-show="!isCollapsed">{{ t('dashboard.new_dashboard') }}</span>
        </SidebarMenuButton>
    </SidebarMenuItem>
</template>

<script setup>
    /** Upstream's "New Dashboard", as one of the icons at the foot of the menu. */
    import { useI18n } from 'vue-i18n';

    import { SidebarMenuButton, SidebarMenuItem } from '../../components/ui/sidebar';
    import { isNewUi } from '../newUi';

    defineProps({
        isCollapsed: { type: Boolean, default: false }
    });
    const emit = defineEmits(['create']);

    const { t } = useI18n();
</script>

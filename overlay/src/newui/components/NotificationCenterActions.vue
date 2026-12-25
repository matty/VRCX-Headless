<template>
    <div class="notice-actions">
        <TooltipWrapper side="bottom" :content="t('new_ui.notifications.mark_all_read')">
            <button
                type="button"
                :disabled="!unseenNotifications.length"
                :aria-label="t('new_ui.notifications.mark_all_read')"
                @click="markAllAsSeen()">
                <CheckCheck class="size-4" />
            </button>
        </TooltipWrapper>
        <TooltipWrapper side="bottom" :content="t('new_ui.notifications.open_all')">
            <button type="button" :aria-label="t('new_ui.notifications.open_all')" @click="$emit('open-all')">
                <ExternalLink class="size-4" />
            </button>
        </TooltipWrapper>
    </div>
</template>

<script setup>
    /** What the Notification Center can do as a whole, beside its close button. */
    import { CheckCheck, ExternalLink } from 'lucide-vue-next';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import { useNotificationStore } from '../../stores';
    import { TooltipWrapper } from '../../components/ui/tooltip';

    defineEmits(['open-all']);

    const { t } = useI18n();
    const { markAllAsSeen } = useNotificationStore();
    const { unseenNotifications } = storeToRefs(useNotificationStore());
</script>

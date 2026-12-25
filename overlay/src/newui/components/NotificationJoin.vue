<template>
    <button type="button" :aria-label="t('new_ui.notifications.join')" @click.stop="showLaunchDialog(location)">
        <Send />
    </button>
</template>

<script setup>
    /** An invite's first answer in the Notification Center: upstream's launch dialog for the instance. */
    import { Send } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';

    import { useLaunchStore } from '../../stores';

    defineProps({
        location: { type: String, required: true }
    });

    const { t } = useI18n();
    const { showLaunchDialog } = useLaunchStore();
</script>

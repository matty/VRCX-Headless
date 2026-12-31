<template>
    <button
        v-if="isNewUi && notification.type === 'boop'"
        type="button"
        class="notice-boop"
        :data-label="t('new_ui.boops.play')"
        :aria-label="t('new_ui.boops.play')"
        @pointerenter="isPointed = true"
        @pointerleave="isPointed = false"
        @click.stop="playBoop(notification, $event.currentTarget)">
        <BoopPicture :notification="notification" :size="size" :still="!isPointed" />
    </button>
</template>

<script setup>
    /** Plays a boop from its row in the Notification Center. */
    import { ref } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { isNewUi } from '../newUi';
    import { playBoop } from '../boops';

    import BoopPicture from './BoopPicture.vue';

    defineProps({
        notification: { type: Object, required: true },
        size: { type: Number, default: 20 }
    });

    const { t } = useI18n();
    const isPointed = ref(false);
</script>

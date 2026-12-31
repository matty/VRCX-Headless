<template>
    <BoopEmoji :emoji="emoji" :size="size" :still="still" />
</template>

<script setup>
    /** The emoji of one boop, from its notification. */
    import { shallowRef, watch } from 'vue';

    import { NO_EMOJI } from '../boopEmoji';
    import { useBoopEmoji } from '../useBoopEmoji';

    import BoopEmoji from './BoopEmoji.vue';

    const props = defineProps({
        notification: { type: Object, required: true },
        size: { type: Number, required: true },
        still: { type: Boolean, default: false }
    });

    const emojiOfBoop = useBoopEmoji();
    const emoji = shallowRef(NO_EMOJI);
    watch(
        () => props.notification,
        async (notification) => {
            const found = await emojiOfBoop(notification);
            if (notification === props.notification) {
                emoji.value = found;
            }
        },
        { immediate: true }
    );
</script>

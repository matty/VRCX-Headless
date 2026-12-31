<template>
    <span class="boop-emoji" :style="{ width: `${size}px`, height: `${size}px` }" aria-hidden="true">
        <span v-if="emoji.kind === 'sheet'" class="block" :style="sheetStyle" />
        <img v-else-if="emoji.kind === 'picture'" :src="emoji.url" alt="" class="size-full object-contain" />
        <span v-else-if="emoji.kind === 'character'" :style="{ fontSize: `${size * 0.78}px` }">{{
            emoji.character
        }}</span>
        <Hand v-else :style="{ width: `${size * 0.6}px`, height: `${size * 0.6}px` }" />
    </span>
</template>

<script setup>
    /** The emoji of a boop, its frames running unless it is `still`. */
    import { computed } from 'vue';
    import { Hand } from 'lucide-vue-next';
    import { useMediaQuery } from '@vueuse/core';

    import { generateEmojiStyle } from '../../shared/utils/gallery';

    const props = defineProps({
        emoji: {
            type: /** @type {import('vue').PropType<import('../boopEmoji').BoopEmoji>} */ (Object),
            required: true
        },
        size: { type: Number, required: true },
        still: { type: Boolean, default: false }
    });

    const isCalm = useMediaQuery('(prefers-reduced-motion: reduce)');
    const sheetStyle = computed(() => {
        const { url, fps, frames, loopStyle } = props.emoji;
        const state = props.still || isCalm.value ? 'animation-play-state: paused;' : '';
        return `${generateEmojiStyle(url, fps, frames, loopStyle, props.size)}${state}`;
    });
</script>

<style scoped>
    .boop-emoji {
        display: grid;
        flex: none;
        place-items: center;
        overflow: hidden;
        line-height: 1;
    }
</style>

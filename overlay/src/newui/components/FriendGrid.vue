<template>
    <section v-if="friends.length" :aria-label="title">
        <h2
            class="flex items-baseline gap-2 border-b border-border bg-card px-4 py-2 text-sm font-semibold max-md:px-3">
            {{ title }}
            <span class="text-xs font-normal text-muted-foreground tabular-nums">{{ friends.length }}</span>
        </h2>
        <div class="-mt-px grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] border-b border-border">
            <FriendTile v-for="friend in friends.slice(0, limit)" :key="friend.id" :friend="friend" />
        </div>
        <div v-if="limit < friends.length" ref="more" class="h-10" aria-hidden="true" />
    </section>
</template>

<script setup>
    /** A section of friends who are not in an instance. A long list is drawn a page at a time as it scrolls in. */
    import { ref, watch } from 'vue';
    import { useIntersectionObserver } from '@vueuse/core';

    import FriendTile from './FriendTile.vue';

    const PAGE = 90;

    const props = defineProps({
        title: { type: String, required: true },
        friends: { type: Array, required: true }
    });

    const limit = ref(PAGE);
    const more = ref(null);
    const isMoreVisible = ref(false);
    useIntersectionObserver(
        more,
        ([entry]) => {
            isMoreVisible.value = entry?.isIntersecting ?? false;
        },
        { rootMargin: '400px' }
    );
    // After the page is drawn, and again while the end is still in view: the observer reports only a change.
    watch(
        [isMoreVisible, limit],
        () => {
            if (isMoreVisible.value && limit.value < props.friends.length) {
                requestAnimationFrame(() => {
                    limit.value += PAGE;
                });
            }
        },
        { flush: 'post' }
    );
</script>

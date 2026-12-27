<template>
    <span ref="root" class="relative block overflow-hidden bg-muted">
        <img
            v-if="src && !failed"
            :src="src"
            alt=""
            loading="lazy"
            class="absolute inset-0 size-full object-cover"
            @error="failed = true" />
        <Globe v-else class="absolute inset-0 m-auto size-8 text-muted-foreground opacity-50" aria-hidden="true" />
        <slot />
    </span>
</template>

<script setup>
    /**
     * A world's picture, filling whatever box it is given. A world this client has never held is asked for once,
     * when the box comes into view: the `world` query reads the server's cache first, and VRChat calls are rate
     * limited, so a long list must not ask for all of them.
     */
    import { computed, ref, watch } from 'vue';
    import { Globe } from 'lucide-vue-next';
    import { useIntersectionObserver } from '@vueuse/core';

    import { queryRequest } from '../../api';
    import { useWorldStore } from '../../stores';
    import { claimWorld, releaseWorld } from '../worldRequests';

    const props = defineProps({
        worldId: { type: String, default: '' },
        /** The full picture instead of the thumbnail. */
        large: { type: Boolean, default: false }
    });

    const { cachedWorlds } = useWorldStore();
    const root = ref(null);
    const isVisible = ref(false);
    const failed = ref(false);

    const world = computed(() => cachedWorlds.get(props.worldId));
    const src = computed(() =>
        props.large
            ? world.value?.imageUrl || world.value?.thumbnailImageUrl
            : world.value?.thumbnailImageUrl || world.value?.imageUrl
    );
    watch(src, () => {
        failed.value = false;
    });

    useIntersectionObserver(root, ([entry]) => {
        isVisible.value = entry?.isIntersecting ?? false;
    });

    watch(
        [isVisible, () => props.worldId],
        ([visible, worldId]) => {
            if (visible && worldId && !cachedWorlds.has(worldId) && claimWorld(worldId)) {
                // Deleted, private or offline: the placeholder stays, until the picture comes into view again later.
                queryRequest.fetch('world', { worldId }).then(
                    ({ ref: answer }) => {
                        // An answer upstream still held, from before the world cache was cleared, is not put back there.
                        if (answer && !cachedWorlds.has(worldId)) {
                            cachedWorlds.set(worldId, answer);
                        }
                        releaseWorld(worldId, true);
                    },
                    () => releaseWorld(worldId, false)
                );
            }
        },
        { immediate: true }
    );
</script>

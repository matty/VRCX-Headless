<template>
    <div v-if="queue" class="bg-sidebar shrink-0 px-2 pt-2 pb-1">
        <section
            class="text-card-foreground flex h-16 items-center gap-4 overflow-hidden rounded-lg border pr-2 shadow-sm max-sm:gap-3 max-sm:pl-3"
            :class="
                ready
                    ? 'border-status-online/50 bg-[color-mix(in_oklab,var(--status-online)_12%,var(--card))]'
                    : 'bg-card'
            "
            :aria-label="t('instance_queue.label')"
            :data-state="ready ? 'ready' : 'waiting'"
            data-testid="instance-queue">
            <WorldCover :key="worldId" :world-id="worldId" class="h-full w-28 shrink-0 max-sm:hidden" />
            <div class="min-w-0 flex-1">
                <p class="m-0 flex items-center gap-2 text-sm font-semibold" role="status">
                    <span
                        v-if="ready"
                        class="bg-status-online size-2 shrink-0 rounded-full max-sm:hidden"
                        aria-hidden="true" />
                    <span class="truncate" :aria-hidden="position ? true : undefined">{{ title }}</span>
                    <span v-if="position" class="sr-only">{{ t('instance_queue.position', position) }}</span>
                </p>
                <Location :location="queue.location" class="text-muted-foreground mt-0.5 min-w-0 text-xs" />
            </div>
            <template v-if="ready">
                <InstanceQueueCountdown v-if="ready.expiresAt" :from="ready.readyAt" :until="ready.expiresAt" />
                <Button class="shrink-0" :disabled="isJoining || isOpeningInstance" @click="join">
                    <LoaderCircle v-if="isJoining || isOpeningInstance" class="animate-spin" />
                    <LogIn v-else />
                    {{ t('instance_queue.join') }}
                </Button>
            </template>
            <p v-else-if="position" class="m-0 shrink-0 tabular-nums" aria-hidden="true">
                <span class="text-2xl font-bold tracking-tight">{{ position.position }}</span>
                <span class="text-muted-foreground ml-1.5 text-sm">{{ t('instance_queue.of', position) }}</span>
            </p>
            <button
                type="button"
                class="text-muted-foreground hover:text-foreground -ml-2 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-sm"
                :aria-label="t('instance_queue.hide')"
                @click="queueStore.hide()">
                <X class="size-4" />
            </button>
        </section>
    </div>
</template>

<script setup>
    /**
     * Fork: the instance queue you are in, across the top of the app: your position while you wait, then the place
     * that is ready with the time left to take it.
     */
    import { computed, ref } from 'vue';
    import { LoaderCircle, LogIn, X } from 'lucide-vue-next';
    import { storeToRefs } from 'pinia';
    import { toast } from 'vue-sonner';
    import { useI18n } from 'vue-i18n';

    import { useGameStore, useInviteStore, useLaunchStore } from '../stores';
    import { Button } from './ui/button';
    import { instanceRequest } from '../api';
    import { parseLocation } from '../shared/utils';
    import { useInstanceQueueStore } from '../stores/instanceQueue';

    import InstanceQueueCountdown from './InstanceQueueCountdown.vue';
    import Location from './Location.vue';
    import WorldCover from '../newui/components/WorldCover.vue';

    const { t } = useI18n();
    const queueStore = useInstanceQueueStore();
    const { ready, waiting } = storeToRefs(queueStore);
    const { isGameRunning } = storeToRefs(useGameStore());
    const { canOpenInstanceInGame } = storeToRefs(useInviteStore());
    const launchStore = useLaunchStore();
    const { isOpeningInstance } = storeToRefs(launchStore);

    const isJoining = ref(false);

    const queue = computed(() => ready.value ?? waiting.value);
    const worldId = computed(() => parseLocation(queue.value?.location ?? '').worldId);
    const title = computed(() => t(ready.value ? 'instance_queue.ready' : 'instance_queue.waiting'));
    /** Null until VRChat has said it. Its size can lag behind its position. */
    const position = computed(() => {
        if (ready.value || !waiting.value?.position) {
            return null;
        }
        const { position, queueSize } = waiting.value;
        return { position, size: Math.max(position, queueSize) };
    });

    /**
     * Straight into the game where this device runs it. A browser sends the game an invite, wherever it runs. A
     * desktop without the game asks how to start it.
     */
    async function join() {
        const { location } = ready.value;
        if (!WEB && canOpenInstanceInGame.value) {
            launchStore.tryOpenInstanceInVrc(location, '');
            return;
        }
        if (!WEB && !isGameRunning.value) {
            launchStore.showLaunchDialog(location);
            return;
        }
        const { worldId, instanceId } = parseLocation(location);
        isJoining.value = true;
        try {
            await instanceRequest.selfInvite({ worldId, instanceId, shortName: '' });
            toast.success(t('message.invite.self_sent'));
        } catch (error) {
            // The request shows its own error.
            console.error('Self invite to the queued instance failed', error);
        } finally {
            isJoining.value = false;
        }
    }
</script>

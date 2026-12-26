<template>
    <div v-if="queue" class="bg-sidebar shrink-0 px-2 pt-2 pb-1">
        <section
            class="relative isolate flex items-center gap-3 max-sm:gap-2 overflow-hidden rounded-lg border-2 px-3 py-2.5 shadow-lg"
            :class="
                ready
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-primary/50 bg-card text-card-foreground'
            "
            :aria-label="t('instance_queue.label')"
            :data-state="ready ? 'ready' : 'waiting'"
            data-testid="instance-queue">
            <WorldCover :key="worldId" :world-id="worldId" class="h-10 w-14 shrink-0 rounded-sm max-sm:hidden" />
            <div class="min-w-0 flex-1">
                <p class="m-0 truncate text-base font-bold max-sm:text-sm tabular-nums" role="status">{{ title }}</p>
                <Location :location="queue.location" class="min-w-0 text-xs opacity-80" />
            </div>
            <div
                v-if="ready"
                class="flex shrink-0 items-center gap-3 self-stretch border-l border-current/30 pl-3 max-sm:gap-2 max-sm:pl-2">
                <InstanceQueueCountdown v-if="ready.expiresAt" :from="ready.readyAt" :until="ready.expiresAt" />
                <Button
                    class="bg-background text-foreground hover:bg-background/85 shrink-0"
                    :disabled="isJoining || isOpeningInstance"
                    @click="join">
                    <LoaderCircle v-if="isJoining || isOpeningInstance" class="animate-spin" />
                    <LogIn v-else />
                    {{ t('instance_queue.join') }}
                </Button>
            </div>
            <button
                type="button"
                class="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-sm opacity-70 hover:opacity-100"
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
    const title = computed(() => {
        if (ready.value) {
            return t('instance_queue.ready');
        }
        const { position, queueSize } = waiting.value;
        if (!position) {
            return t('instance_queue.waiting');
        }
        // VRChat's size can lag behind its position.
        return t('instance_queue.position', { position, size: Math.max(position, queueSize) });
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

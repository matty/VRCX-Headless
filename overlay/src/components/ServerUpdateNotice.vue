<template>
    <div class="flex flex-col gap-2 rounded-md border border-border bg-muted/40 p-3" data-testid="server-update">
        <div class="flex items-center gap-1.5 text-xs font-semibold text-foreground" role="status">
            <component
                :is="icon.component"
                class="size-3.5 shrink-0"
                :class="[icon.tone, progress.phase === 'updating' && 'animate-spin']"
                aria-hidden="true" />
            <span>{{ title }}</span>
        </div>
        <p v-if="detail" class="m-0 text-[11px] leading-snug text-muted-foreground">{{ detail }}</p>
        <div v-if="confirming" class="flex gap-2 pt-0.5">
            <Button size="sm" class="h-6 px-2 text-[11px]" @click="confirmUpdate">
                {{ t('status_bar.server_update_now') }}
            </Button>
            <Button variant="ghost" size="sm" class="h-6 px-2 text-[11px]" @click="confirming = false">
                {{ t('status_bar.headless_cancel') }}
            </Button>
        </div>
        <div v-else-if="canStart || update" class="flex gap-2 pt-0.5">
            <Button v-if="canStart" size="sm" class="h-6 px-2 text-[11px]" @click="confirming = true">
                {{ t('status_bar.server_update_now') }}
            </Button>
            <Button
                v-if="update"
                :variant="canStart ? 'ghost' : 'outline'"
                size="sm"
                class="h-6 px-2 text-[11px]"
                @click="openChanges">
                {{ t('status_bar.server_update_changes') }}
            </Button>
        </div>
    </div>
</template>

<script setup>
    import { CircleAlert, CircleArrowUp, CircleCheck, LoaderCircle } from 'lucide-vue-next';
    import { computed, ref } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { Button } from '@/components/ui/button';

    const props = defineProps({
        /** `ServerUpdate` in shared/protocol/update-info.ts; null once the server is up to date. */
        update: { type: Object, default: null },
        /** The two versions as shown, `{ from, to }`. */
        versions: { type: Object, required: true },
        /** `serverUpdateProgress` in src/composables/useServerUpdate.js. */
        progress: { type: Object, required: true }
    });
    const emit = defineEmits(['start']);

    const { t } = useI18n();

    const confirming = ref(false);
    const canStart = computed(
        () => ['idle', 'failed'].includes(props.progress.phase) && props.update?.canUpdateFromApp === true
    );

    // Known to every device, not only the one that asked, for as long as that release is the newest.
    const rolledBack = computed(() => props.update?.failure?.reason === 'rolledBack');

    const icon = computed(() => {
        switch (props.progress.phase) {
            case 'updating':
                return { component: LoaderCircle, tone: '' };
            case 'updated':
                return { component: CircleCheck, tone: '' };
            case 'failed':
            case 'unchanged':
                return { component: CircleAlert, tone: 'text-destructive' };
            default:
                return rolledBack.value
                    ? { component: CircleAlert, tone: 'text-destructive' }
                    : { component: CircleArrowUp, tone: '' };
        }
    });

    const title = computed(() => {
        if (confirming.value) {
            return t('status_bar.server_update_confirm', props.versions);
        }
        switch (props.progress.phase) {
            case 'updating':
                return t('status_bar.server_update_updating');
            case 'updated':
                return t('status_bar.server_update_updated', props.versions);
            case 'failed':
                return t('status_bar.server_update_failed');
            case 'unchanged':
                return t('status_bar.server_update_unchanged', props.versions);
            default:
                return t(
                    rolledBack.value ? 'status_bar.server_update_rolled_back' : 'status_bar.server_update_available',
                    props.versions
                );
        }
    });

    const detail = computed(() => {
        if (confirming.value) {
            return t('status_bar.server_update_confirm_detail');
        }
        switch (props.progress.phase) {
            case 'updating':
                return t('status_bar.server_update_updating_detail');
            case 'failed':
                return failureDetail(props.progress.failure);
            case 'unchanged':
                return `${t('status_bar.server_update_unchanged_detail')} ${t('status_bar.server_update_by_hand')}`;
            default:
                return rolledBack.value ? failureDetail(props.update.failure) : '';
        }
    });

    function failureDetail(failure) {
        const reason = failureReason(failure);
        // After one of these the server is well, and doing the same by hand would end the same way.
        return ['rolledBack', 'space', 'node'].includes(failure.reason)
            ? reason
            : `${reason} ${t('status_bar.server_update_by_hand')}`;
    }

    /**
     * @param {{ reason: string; detail: string }} failure `WebhookFailure` or `SelfUpdateFailure` in
     *   shared/protocol/update-info.ts
     */
    function failureReason({ reason, detail: code }) {
        switch (reason) {
            case 'status':
                return t('status_bar.server_update_failed_status', { code });
            case 'redirect':
                return t('status_bar.server_update_failed_redirect', { code });
            case 'tls':
                return t('status_bar.server_update_failed_tls', { code });
            case 'unreachable':
                return t('status_bar.server_update_failed_unreachable', { code });
            case 'rolledBack':
                return t('status_bar.server_update_failed_rolled_back');
            case 'download':
                return t('status_bar.server_update_failed_download', { code });
            case 'space':
                return t('status_bar.server_update_failed_space');
            case 'node':
                return t('status_bar.server_update_failed_node');
            case 'interrupted':
                return t('status_bar.server_update_failed_interrupted', { code });
            default:
                return t('status_bar.server_update_failed_not_sent');
        }
    }

    function confirmUpdate() {
        confirming.value = false;
        emit('start');
    }

    function openChanges() {
        AppApi.OpenLink(props.update.url);
    }
</script>

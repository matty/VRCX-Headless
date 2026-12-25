<template>
    <div class="flex flex-col gap-1.5 border-t border-border pt-3" data-testid="server-update">
        <div class="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
            <CircleArrowUp class="size-3.5 shrink-0" />
            <span>{{ t('status_bar.server_update_available', versions) }}</span>
        </div>
        <Button variant="outline" size="sm" class="h-6 self-start px-2 text-[11px]" @click="openChanges">
            {{ t('status_bar.server_update_changes') }}
        </Button>
    </div>
</template>

<script setup>
    import { CircleArrowUp } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';

    import { Button } from '@/components/ui/button';

    const props = defineProps({
        /** `ServerUpdate` in shared/protocol/update-info.ts. */
        update: { type: Object, required: true },
        /** The two versions as shown, `{ from, to }`. */
        versions: { type: Object, required: true }
    });

    const { t } = useI18n();

    function openChanges() {
        AppApi.OpenLink(props.update.url);
    }
</script>

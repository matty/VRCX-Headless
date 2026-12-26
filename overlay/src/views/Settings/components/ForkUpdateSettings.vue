<template>
    <SettingsGroup :title="t('view.settings.general.fork_update.header')" data-testid="fork-update">
        <div class="flex flex-col gap-3 pt-1 pb-3">
            <div class="flex flex-wrap items-center gap-x-3.5 gap-y-3">
                <div class="grid size-9 shrink-0 place-items-center rounded-md bg-secondary text-secondary-foreground">
                    <component
                        :is="status.icon"
                        class="size-4.5"
                        :class="{
                            'text-destructive': forkUpdateStatus === 'mismatch-offline',
                            'animate-spin motion-reduce:animate-none': forkUpdateStatus === 'checking'
                        }"
                        aria-hidden="true" />
                </div>
                <div class="flex min-w-0 flex-[1_1_16rem] flex-col gap-0.5">
                    <span class="text-sm leading-snug font-semibold text-foreground" role="status">{{
                        status.title
                    }}</span>
                    <span class="text-xs leading-snug text-muted-foreground tabular-nums wrap-anywhere">{{
                        status.detail
                    }}</span>
                </div>
                <div class="flex flex-wrap gap-2">
                    <Button
                        v-if="forkUpdateStatus === 'mismatch-offline' || forkUpdateStatus === 'unsupported'"
                        size="sm"
                        variant="secondary"
                        @click="openExternalLink(`${forkUpdateRepoUrl}/releases`)">
                        {{ t('view.settings.general.fork_update.download_manually') }}
                    </Button>
                    <Button
                        v-if="status.action"
                        size="sm"
                        :disabled="forkUpdateStatus === 'checking'"
                        @click="checkForForkUpdate({ force: true })">
                        {{ status.action }}
                    </Button>
                </div>
            </div>
            <Progress
                v-if="forkUpdateStatus === 'installing'"
                :model-value="updateProgress"
                :aria-label="status.title"
                class="h-1" />
        </div>

        <SettingsItem
            class="rounded-none! border-t"
            :label="t('view.settings.general.fork_update.source')"
            :description="
                isServerAttached()
                    ? t('view.settings.general.fork_update.source_server')
                    : t('view.settings.general.fork_update.source_local')
            ">
            <Button size="sm" variant="ghost" class="-mr-2.5" @click="openExternalLink(forkUpdateRepoUrl)">
                {{ repoName }}
                <ArrowUpRight class="text-muted-foreground" aria-hidden="true" />
            </Button>
        </SettingsItem>

        <SettingsItem
            class="rounded-none! border-t"
            :label="t('nav_menu.changelog')"
            :description="t('view.settings.general.fork_update.changelog_description')">
            <Button size="sm" variant="secondary" @click="showChangeLogDialog">
                {{ t('view.settings.general.fork_update.changelog_open') }}
            </Button>
        </SettingsItem>
    </SettingsGroup>
</template>

<script setup>
    /**
     * Fork (VRCX-Headless): Settings > System > Updates, the desktop's manual
     * update check. A check installs what it finds and restarts the app
     * (`useForkUpdater` in src/stores/vrcxUpdaterFork.js), so the row says so
     * before it is pressed.
     */
    import { ArrowUpRight, Check, CircleAlert, Download, LoaderCircle, RefreshCw } from 'lucide-vue-next';
    import { computed } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import { Button } from '@/components/ui/button';
    import { Progress } from '@/components/ui/progress';
    import { formatDateFilter, openExternalLink } from '@/shared/utils';
    import { isServerAttached } from '@/shared/utils/serverAttached.js';
    import { useVRCXUpdaterStore } from '@/stores';

    import SettingsGroup from './SettingsGroup.vue';
    import SettingsItem from './SettingsItem.vue';

    const { t } = useI18n();

    const vrcxUpdaterStore = useVRCXUpdaterStore();
    const {
        forkUpdateStatus,
        forkUpdateError,
        forkUpdateVersion,
        forkUpdateCheckedAt,
        forkUpdateRepoUrl,
        forkServerVersion,
        installedForkVersion,
        updateProgress
    } = storeToRefs(vrcxUpdaterStore);
    const { checkForForkUpdate, showChangeLogDialog, updateProgressText } = vrcxUpdaterStore;

    const repoName = computed(() => forkUpdateRepoUrl.value.replace('https://github.com/', ''));

    /** @param {string} key @param {object} [values] */
    const text = (key, values) => t(`view.settings.general.fork_update.${key}`, values ?? {});

    /**
     * What went wrong: an update that did not install, no answer, or no matching release. The server answers the
     * last one too when it could not reach GitHub, so its text says both.
     */
    const failure = computed(() => {
        const client = installedForkVersion.value;
        if (forkUpdateVersion.value) {
            return {
                title: text('install_failed'),
                detail: text('install_failed_detail', {
                    client,
                    version: forkUpdateVersion.value,
                    error: forkUpdateError.value
                })
            };
        }
        if (forkUpdateError.value) {
            return { title: text('check_failed'), detail: forkUpdateError.value };
        }
        return {
            title: text('no_release'),
            detail: text('no_release_detail', { client, server: forkServerVersion.value })
        };
    });

    const status = computed(() => {
        const version = installedForkVersion.value;
        switch (forkUpdateStatus.value) {
            case 'checking':
                return {
                    icon: LoaderCircle,
                    title: text('checking'),
                    detail: text('installed', { version }),
                    action: text('check_now')
                };
            case 'in-sync':
                return {
                    icon: Check,
                    title: text('in_sync'),
                    detail: text('in_sync_detail', {
                        version,
                        time: formatDateFilter(forkUpdateCheckedAt.value, 'short')
                    }),
                    action: text('check_again')
                };
            case 'installing':
                return {
                    icon: Download,
                    title: text('installing', { version: forkUpdateVersion.value }),
                    detail: text('installing_detail', { progress: updateProgressText() }),
                    action: ''
                };
            case 'mismatch-offline':
                return { icon: CircleAlert, ...failure.value, action: text('retry') };
            case 'unsupported':
                return {
                    icon: CircleAlert,
                    title: text('unsupported'),
                    detail: text('unsupported_detail'),
                    action: ''
                };
            default:
                return {
                    icon: RefreshCw,
                    title: text('idle'),
                    detail: text('idle_detail', { version }),
                    action: text('check_now')
                };
        }
    });
</script>

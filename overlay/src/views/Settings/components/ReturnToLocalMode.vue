<template>
    <SettingsGroup v-if="isHeadlessDesktop" :title="t('local_mode_return.title')" data-testid="return-to-local">
        <SettingsItem :label="t('local_mode_return.open_label')" :description="t('local_mode_return.hint')">
            <Button size="sm" variant="outline" @click="step = 'choose'">{{ t('local_mode_return.open') }}</Button>
        </SettingsItem>

        <Dialog :open="step !== 'closed'" @update:open="(open) => !open && reset()">
            <DialogContent class="sm:max-w-[520px]">
                <DialogHeader>
                    <DialogTitle>{{ t('local_mode_return.open_label') }}</DialogTitle>
                    <DialogDescription>{{ t('local_mode_return.hint') }}</DialogDescription>
                </DialogHeader>

                <div v-if="step === 'choose'" class="flex flex-col gap-3">
                    <Alert variant="warning">
                        <TriangleAlert />
                        <AlertDescription>{{ t('local_mode_return.caution') }}</AlertDescription>
                    </Alert>
                    <Button variant="outline" @click="choose('with-data')">
                        {{ t('local_mode_return.with_data') }}
                    </Button>
                    <Button variant="outline" @click="choose('keep')">{{ t('local_mode_return.keep') }}</Button>
                    <p v-if="error" class="text-sm text-destructive m-0">{{ error }}</p>
                </div>

                <form v-else class="flex flex-col gap-3" @submit.prevent="submit">
                    <template v-if="unsent === 0">
                        <p v-for="line in explanation" :key="line" class="text-sm text-muted-foreground m-0">
                            {{ line }}
                        </p>
                        <label class="flex items-center gap-2 text-sm text-foreground">
                            <input v-model="confirmed" type="checkbox" :disabled="busy" />
                            {{
                                step === 'with-data'
                                    ? t('local_mode_return.confirm')
                                    : t('local_mode_return.keep_confirm')
                            }}
                        </label>
                        <p v-if="busy" class="text-sm text-muted-foreground m-0" role="status">
                            {{ t('local_mode_return.sending') }}
                        </p>
                    </template>
                    <p v-else class="text-sm text-foreground m-0" role="alert">
                        {{ t('local_mode_return.unsent', { count: unsent }) }}
                    </p>
                    <p v-if="error" class="text-sm text-destructive m-0">{{ error }}</p>
                    <DialogFooter>
                        <Button type="button" variant="outline" size="sm" @click="reset">
                            {{ t('confirm.cancel_button') }}
                        </Button>
                        <Button type="submit" variant="destructive" size="sm" :disabled="!canSubmit">
                            {{ submitLabel }}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    </SettingsGroup>
</template>

<script setup>
    /** Fork-owned: the way back from headless mode, at the end of Settings > Advanced. */
    import { computed, onBeforeUnmount, ref } from 'vue';
    import { TriangleAlert } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';

    import { Alert, AlertDescription } from '@/components/ui/alert';
    import { Button } from '@/components/ui/button';
    import {
        Dialog,
        DialogContent,
        DialogDescription,
        DialogFooter,
        DialogHeader,
        DialogTitle
    } from '@/components/ui/dialog';

    import SettingsGroup from './SettingsGroup.vue';
    import SettingsItem from './SettingsItem.vue';

    const { t } = useI18n();

    // The reverse of LocalModeStatus.vue, kept away from the status bar because it is rarely wanted: `with-data` brings a copy of
    // the server's data, `keep` opens whatever database is on this computer. The main process does the work and
    // restarts the app (src-electron/returnToLocal.js).
    const agent = window.vrcxDesktopAgent;
    // A browser has no agent, and in local mode there is nothing to go back from.
    const isHeadlessDesktop = Boolean(agent) && agent.mode !== 'local';

    const step = ref('closed');
    const confirmed = ref(false);
    const busy = ref(false);
    const error = ref('');
    /** Game log events that did not reach the server, once that was found out; going on then takes a second click. */
    const unsent = ref(0);
    const local = ref({ exists: false, modified: null });
    // Bumped to stop a wait that was cancelled or whose page closed.
    let run = 0;

    const explanation = computed(() => {
        const { exists, modified } = local.value;
        const date = exists ? new Date(modified).toLocaleString() : '';
        if (step.value === 'with-data') {
            return [
                t('local_mode_return.with_data_hint'),
                ...(exists ? [t('local_mode_return.replaces', { date })] : []),
                t('local_mode_return.sign_in'),
                t('local_mode_return.server_stays')
            ];
        }
        return [
            exists ? t('local_mode_return.keep_hint', { date }) : t('local_mode_return.keep_none'),
            t('local_mode_return.server_stays')
        ];
    });

    const submitLabel = computed(() => {
        if (unsent.value > 0) {
            return t('local_mode_return.anyway');
        }
        return step.value === 'with-data' ? t('local_mode_return.start') : t('local_mode_return.keep_start');
    });

    const canSubmit = computed(() => !busy.value && confirmed.value);

    onBeforeUnmount(() => {
        run++;
    });

    function reset() {
        run++;
        step.value = 'closed';
        confirmed.value = false;
        busy.value = false;
        error.value = '';
        unsent.value = 0;
    }

    /**
     * @param {'with-data' | 'keep'} choice
     */
    async function choose(choice) {
        const mine = ++run;
        error.value = '';
        try {
            const info = await agent.getReturnInfo();
            if (run === mine) {
                local.value = info;
                step.value = choice;
            }
        } catch (err) {
            error.value = err?.message ?? t('local_mode_return.failed');
        }
    }

    async function submit() {
        if (!canSubmit.value) {
            return;
        }
        const mine = ++run;
        busy.value = true;
        error.value = '';
        try {
            if (unsent.value === 0) {
                const left = (await window.deviceOutboxService?.waitUntilSent()) ?? 0;
                if (run !== mine) {
                    return;
                }
                if (left > 0) {
                    unsent.value = left;
                    return;
                }
            }
            const result = await (step.value === 'with-data'
                ? agent.returnWithServerData()
                : agent.returnKeepingLocal());
            // On success the main process replaces this window or restarts the app.
            if (run === mine && !result?.ok) {
                error.value = result?.error ?? t('local_mode_return.failed');
            }
        } catch (err) {
            if (run === mine) {
                error.value = err?.message ?? t('local_mode_return.failed');
            }
        } finally {
            if (run === mine) {
                busy.value = false;
            }
        }
    }
</script>

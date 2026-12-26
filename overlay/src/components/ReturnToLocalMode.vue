<template>
    <div class="flex flex-col gap-1.5 border-t border-border pt-3" data-testid="return-to-local">
        <span class="text-[11px] text-foreground">{{ t('status_bar.return_local') }}</span>

        <template v-if="step === 'closed'">
            <p class="text-[10px] text-muted-foreground m-0">{{ t('status_bar.return_local_hint') }}</p>
            <div class="flex">
                <Button variant="ghost" size="sm" class="h-6 px-2 text-[11px]" @click="step = 'choose'">
                    {{ t('status_bar.return_local_open') }}
                </Button>
            </div>
        </template>

        <div v-else-if="step === 'choose'" class="flex flex-col gap-1.5">
            <Button size="sm" class="h-7 px-2 text-[11px]" @click="choose('with-data')">
                {{ t('status_bar.return_local_with_data') }}
            </Button>
            <Button variant="ghost" size="sm" class="h-7 px-2 text-[11px]" @click="choose('keep')">
                {{ t('status_bar.return_local_keep') }}
            </Button>
            <p v-if="error" class="text-[11px] text-destructive m-0">{{ error }}</p>
            <div class="flex">
                <Button variant="ghost" size="sm" class="h-6 px-2 text-[11px]" @click="reset">
                    {{ t('status_bar.headless_cancel') }}
                </Button>
            </div>
        </div>

        <form v-else class="flex flex-col gap-1.5" @submit.prevent="submit">
            <template v-if="unsent === 0">
                <p v-for="line in explanation" :key="line" class="text-[10px] text-muted-foreground m-0">{{ line }}</p>
                <label v-if="step === 'with-data'" class="flex items-center gap-1.5 text-[11px] text-foreground">
                    <input v-model="confirmed" type="checkbox" :disabled="busy" />
                    {{ t('status_bar.return_local_confirm') }}
                </label>
                <p v-if="busy" class="text-[10px] text-muted-foreground m-0" role="status">
                    {{ t('status_bar.return_local_sending') }}
                </p>
            </template>
            <p v-else class="text-[11px] text-foreground m-0" role="alert">
                {{ t('status_bar.return_local_unsent', { count: unsent }) }}
            </p>
            <p v-if="error" class="text-[11px] text-destructive m-0">{{ error }}</p>
            <div class="flex gap-2">
                <Button type="submit" size="sm" class="h-6 px-2 text-[11px]" :disabled="!canSubmit">
                    {{ submitLabel }}
                </Button>
                <Button type="button" variant="ghost" size="sm" class="h-6 px-2 text-[11px]" @click="reset">
                    {{ t('status_bar.headless_cancel') }}
                </Button>
            </div>
        </form>
    </div>
</template>

<script setup>
    import { computed, onBeforeUnmount, ref, watch } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { Button } from '@/components/ui/button';

    const { t } = useI18n();

    /** `active`: a choice is open, and needs the panel's room. */
    const emit = defineEmits(['active']);

    // The desktop's way back from headless mode, the reverse of LocalModeStatus.vue: `with-data` brings a copy of
    // the server's data, `keep` opens whatever database is on this computer. The main process does the work and
    // restarts the app (src-electron/returnToLocal.js).
    const agent = window.vrcxDesktopAgent;

    const step = ref('closed');
    const confirmed = ref(false);
    const busy = ref(false);
    const error = ref('');
    /** Game log events that did not reach the server, once that was found out; going on then takes a second click. */
    const unsent = ref(0);
    const local = ref({ exists: false, modified: null });
    // Bumped to stop a wait that was cancelled or whose panel closed.
    let run = 0;

    const explanation = computed(() => {
        const { exists, modified } = local.value;
        const date = exists ? new Date(modified).toLocaleString() : '';
        if (step.value === 'with-data') {
            return [
                t('status_bar.return_local_with_data_hint'),
                ...(exists ? [t('status_bar.return_local_replaces', { date })] : []),
                t('status_bar.return_local_sign_in'),
                t('status_bar.return_local_server_stays')
            ];
        }
        return [
            exists ? t('status_bar.return_local_keep_hint', { date }) : t('status_bar.return_local_keep_none'),
            t('status_bar.return_local_server_stays')
        ];
    });

    const submitLabel = computed(() => {
        if (unsent.value > 0) {
            return t('status_bar.return_local_anyway');
        }
        return step.value === 'with-data'
            ? t('status_bar.return_local_start')
            : t('status_bar.return_local_keep_start');
    });

    const canSubmit = computed(() => !busy.value && (step.value !== 'with-data' || confirmed.value));

    watch(step, () => emit('active', step.value !== 'closed'));

    onBeforeUnmount(() => {
        run++;
        emit('active', false);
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
            error.value = err?.message ?? t('status_bar.return_local_failed');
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
                error.value = result?.error ?? t('status_bar.return_local_failed');
            }
        } catch (err) {
            if (run === mine) {
                error.value = err?.message ?? t('status_bar.return_local_failed');
            }
        } finally {
            if (run === mine) {
                busy.value = false;
            }
        }
    }
</script>

<template>
    <Teleport to="body">
        <div
            ref="root"
            class="year-recap opening is-open fixed inset-0"
            role="dialog"
            aria-modal="true"
            :aria-label="t('year_recap.title', { year })"
            tabindex="-1"
            :style="{ '--ink': INK }">
            <div class="opening-ring" :class="{ 'is-still': problem }">
                <svg v-for="ring in problem ? 1 : 2" :key="ring" viewBox="0 0 200 200" aria-hidden="true">
                    <circle cx="100" cy="100" r="96" pathLength="365" />
                </svg>
                <div class="opening-words">
                    <div role="status">
                        <h2 class="display">{{ t(`year_recap.opening.${stage}`) }}</h2>
                        <p>{{ t(`year_recap.opening.${stage}_detail`, { year }) }}</p>
                    </div>
                    <div v-if="problem" class="buttons">
                        <button v-if="problem === 'failed'" type="button" class="pill" @click="emit('retry')">
                            {{ t('year_recap.opening.retry') }}
                        </button>
                        <button
                            type="button"
                            class="pill"
                            :class="{ quiet: problem === 'failed' }"
                            @click="emit('close')">
                            {{ t('year_recap.opening.close') }}
                        </button>
                    </div>
                </div>
            </div>
            <button type="button" class="corner" :aria-label="t('year_recap.close')" @click="emit('close')">
                <X />
            </button>
        </div>
    </Teleport>
</template>

<script setup>
    /**
     * What is shown from the press on Play until the player opens: reading a year can take a while. Its ring, a tick
     * for each day, is where the portal's edge will be. Only CSS moves, so it goes on while the player starts up.
     */
    import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { X } from 'lucide-vue-next';

    import { coverApp } from './cover';
    import { INK } from './yearRecap';

    import './yearRecap.css';

    const props = defineProps({
        year: { type: Number, required: true },
        /** @type {import('vue').PropType<'' | 'empty' | 'failed'>} */
        problem: { type: String, default: '' }
    });
    const emit = defineEmits(['close', 'retry']);

    /** After this long, someone may think it is stuck. */
    const SLOW_MS = 8000;

    const { t } = useI18n();
    const root = ref(null);
    const isSlow = ref(false);
    const stage = computed(() => props.problem || (isSlow.value ? 'slow' : 'reading'));

    let timer;
    watch(
        () => props.problem,
        (problem) => {
            clearTimeout(timer);
            isSlow.value = false;
            if (!problem) {
                timer = setTimeout(() => (isSlow.value = true), SLOW_MS);
            }
        },
        { immediate: true }
    );

    /** The app underneath has shortcuts of its own; the buttons here need Tab, Enter and the space bar. */
    function onKeyDown(event) {
        event.stopImmediatePropagation();
        if (event.key === 'Escape') {
            emit('close');
        }
    }

    let uncoverApp;
    onMounted(() => {
        uncoverApp = coverApp(root.value);
        window.addEventListener('keydown', onKeyDown, true);
        root.value.focus({ preventScroll: true });
    });
    onBeforeUnmount(() => {
        clearTimeout(timer);
        window.removeEventListener('keydown', onKeyDown, true);
        uncoverApp();
    });
</script>

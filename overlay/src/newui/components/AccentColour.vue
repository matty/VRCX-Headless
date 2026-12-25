<template>
    <!-- Stacked, not a SettingsItem: the row of colours would leave the label no room. -->
    <div v-if="isNewUi" class="flex flex-col gap-2 py-2">
        <div class="flex flex-col gap-0.5">
            <span class="text-sm leading-snug">{{ t('new_ui.accent.label') }}</span>
            <span class="text-xs leading-tight text-muted-foreground">{{ t('new_ui.accent.description') }}</span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
            <div role="group" :aria-label="t('new_ui.accent.label')" class="flex flex-wrap items-center gap-2">
                <button
                    v-for="{ key, swatch } in accentSwatches"
                    :key="key"
                    type="button"
                    class="grid size-8 cursor-pointer place-items-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                    :aria-pressed="currentAccent === key"
                    :aria-label="accentName(t, key)"
                    :title="accentName(t, key)"
                    :style="{ backgroundColor: swatch }"
                    @click="pickAccent(key)">
                    <Check v-if="currentAccent === key" class="size-4 text-black" aria-hidden="true" />
                </button>
            </div>
            <ColorPickerButton :model-value="accentColour" disable-alpha @update:model-value="pickOwn">
                <template #trigger="{ color }">
                    <Button variant="outline" size="sm" :aria-current="currentAccent === 'own' || undefined">
                        <span
                            v-if="currentAccent === 'own'"
                            class="size-4 rounded-xs"
                            :style="{ backgroundColor: color }" />
                        <Palette v-else aria-hidden="true" />
                        {{ t('new_ui.accent.own') }}
                        <Check v-if="currentAccent === 'own'" aria-hidden="true" />
                    </Button>
                </template>
            </ColorPickerButton>
        </div>
    </div>
</template>

<script setup>
    /** The New UI's accent colour, in Settings > Interface under the switch. */
    import { Check, Palette } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';

    import { normaliseHex, useAccent } from '../accent';
    import { Button } from '../../components/ui/button';
    import { accentName } from '../accentName';
    import { isNewUi } from '../newUi';

    import ColorPickerButton from '../../components/ColorPickerButton.vue';

    const { t } = useI18n();
    const { accentColour, accentSwatches, currentAccent, pickAccent, setOwnAccent } = useAccent();

    /** The picker also reports the colour it opened with, which is not a pick. */
    function pickOwn(value) {
        const hex = normaliseHex(value);
        if (hex && hex !== accentColour.value) {
            setOwnAccent(hex);
        }
    }
</script>

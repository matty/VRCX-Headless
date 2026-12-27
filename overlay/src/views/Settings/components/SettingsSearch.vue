<template>
    <div ref="root" class="settings-search relative z-20 shrink-0 p-1.5" @focusout="onFocusOut">
        <InputGroupSearch
            v-model="query"
            size="sm"
            role="combobox"
            aria-autocomplete="list"
            autocomplete="off"
            :aria-expanded="isOpen"
            :aria-controls="isOpen ? listId : undefined"
            :aria-activedescendant="isOpen && results.length ? optionId(active) : undefined"
            :aria-label="t('view.settings.search.placeholder')"
            :placeholder="t('view.settings.search.placeholder')"
            @focus="open"
            @keydown="onKeydown" />
        <div
            v-if="isOpen"
            class="absolute top-full left-1.5 max-h-96 w-md max-w-[calc(100vw-2rem)] overflow-y-auto rounded-md border border-border bg-popover p-1.5 text-popover-foreground shadow-md"
            @mousedown.prevent>
            <ul
                :id="listId"
                role="listbox"
                :aria-label="t('view.settings.search.placeholder')"
                class="m-0 list-none p-0">
                <li
                    v-for="(entry, index) in results"
                    :id="optionId(index)"
                    :key="index"
                    role="option"
                    :aria-selected="index === active"
                    class="flex cursor-pointer flex-col gap-0.5 rounded-md px-2.5 py-1.5"
                    :class="{ 'bg-accent text-accent-foreground': index === active }"
                    @mousemove="active = index"
                    @click="goTo(entry)">
                    <span class="text-sm leading-snug">{{ entry.label }}</span>
                    <span class="text-xs leading-tight text-muted-foreground">{{ placeOf(entry) }}</span>
                </li>
            </ul>
            <p v-if="!results.length" role="status" class="m-0 px-2.5 py-1.5 text-sm text-muted-foreground">
                {{ t('view.settings.search.empty') }}
            </p>
        </div>
    </div>
</template>

<script setup>
    /** Fork-owned: finds a setting on any tab of the Settings page, opens its tab and shows where it is. */
    import { computed, nextTick, ref, shallowRef, useId, watch } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { InputGroupSearch } from '@/components/ui/input-group';

    import { collectSettings, searchSettings } from './settingsSearch';

    const props = defineProps({
        /** The page's tabs, in the order of their panels. */
        tabs: { type: Array, required: true }
    });
    /** The open tab. */
    const tab = defineModel({ type: String, required: true });

    const { t } = useI18n();
    const listId = useId();
    const optionId = (index) => `${listId}-${index}`;

    const root = ref(null);
    const query = ref('');
    const isFocused = ref(false);
    const active = ref(0);
    const entries = shallowRef([]);

    const results = computed(() => searchSettings(entries.value, query.value));
    const isOpen = computed(() => isFocused.value && query.value.trim() !== '');

    const placeOf = ({ tabLabel, group, label }) => (group && group !== label ? `${tabLabel} › ${group}` : tabLabel);

    // Read again for each search: switching one setting on shows others.
    function open() {
        entries.value = collectSettings(root.value.parentElement, props.tabs);
        isFocused.value = true;
    }

    function onFocusOut(event) {
        if (!root.value.contains(event.relatedTarget)) {
            isFocused.value = false;
        }
    }

    watch(query, () => {
        active.value = 0;
    });

    watch(active, async (index) => {
        await nextTick();
        document.getElementById(optionId(index))?.scrollIntoView?.({ block: 'nearest' });
    });

    function onKeydown(event) {
        // Enter and the arrows also pick a word while an input method is composing it.
        if (!isOpen.value || event.isComposing) {
            return;
        }
        const count = results.value.length;
        if (event.key === 'Escape') {
            query.value = '';
        } else if (event.key === 'Enter' && count) {
            goTo(results.value[active.value]);
        } else if (event.key === 'ArrowDown' && count) {
            active.value = (active.value + 1) % count;
        } else if (event.key === 'ArrowUp' && count) {
            active.value = (active.value - 1 + count) % count;
        } else {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    /** @param {import('./settingsSearch').SettingEntry} entry */
    async function goTo({ element, tab: value }) {
        query.value = '';
        tab.value = value;
        // The new value goes through the tabs before its panel shows, and nothing in a hidden one takes the focus.
        for (let ticks = 0; ticks < 10 && (ticks === 0 || element.closest('[hidden]')); ticks++) {
            await nextTick();
        }
        element.scrollIntoView?.({ block: 'center' });
        const control = element.matches('button') ? element : element.querySelector('button, input, [tabindex="0"]');
        if (control) {
            control.focus({ preventScroll: true });
        } else {
            // A group heading. Focused still, the box would not open again for the next search.
            root.value?.querySelector('input')?.blur();
            isFocused.value = false;
        }
        element.animate?.(
            [
                { backgroundColor: 'color-mix(in srgb, var(--primary) 25%, transparent)', offset: 0 },
                { backgroundColor: 'color-mix(in srgb, var(--primary) 25%, transparent)', offset: 0.5 },
                { offset: 1 }
            ],
            { duration: 1600, easing: 'ease-out' }
        );
    }
</script>

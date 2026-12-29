import { computed, ref, watch } from 'vue';

import { awayCard } from '../services/awaySummary';
import { isNewUi } from './newUi';

/**
 * Fork-owned: whether the "While you were away" card is there, and what of it is open. Kept outside the card, because
 * the friends panel takes rows that scrolled out of sight away, and a phone's tab bar shows a dot for it.
 */
export const isShown = computed(() => isNewUi.value && awayCard.value !== null);

export const isOpen = ref(false);
/** The kind of the open group, or none. */
export const openGroup = ref('');

/** The card as a row of the friends panel's list, drawn by its own component. */
export const AWAY_ROW = { type: 'away-card', key: 'away-card' };

// The next summary starts folded, as it never opens by itself.
watch(isShown, (shown) => {
    if (!shown) {
        isOpen.value = false;
        openGroup.value = '';
    }
});

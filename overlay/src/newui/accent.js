/**
 * Fork-owned: the New UI's accent colour (docs/new-ui.md).
 *
 * The named colours are upstream's theme colours, an existing setting every device shares, so a pick in the menu
 * and one in Settings are the same thing; only their shades are the New UI's. A colour a person mixes themselves
 * has no place in that setting and is kept on the device, like the switch itself.
 *
 * Any colour may be picked, so what is drawn is the nearest shade that can be read: newui.css takes one for the
 * dark themes and one for the light, from the properties set here. The default, which has no hue, is in
 * newui.css.
 */
import { computed, effectScope, ref, watch } from 'vue';

import { useThemeColor } from '../shared/utils/base/ui';

export const ACCENT_STORAGE_KEY = 'VRCXHeadless_newUiAccent';
/** Only the default's swatch, a grey seen on both themes: what is drawn is near white on dark and near black on light. */
export const DEFAULT_ACCENT = '#a6a6a6';

/** Upstream's theme colour keys, with the New UI's shade of each. */
export const ACCENTS = {
    default: DEFAULT_ACCENT,
    blue: '#5b9dff',
    green: '#34d391',
    orange: '#ff9447',
    red: '#ff6b66',
    rose: '#ff6f9c',
    violet: '#a78bfa',
    yellow: '#f5cc3d'
};

/** The strongest ground accent text stands on in each theme: `--secondary` in newui.css. */
const GROUNDS = { dark: '#272727', light: '#e2e2e2' };
const READABLE = 4.5;

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function luminance(hex) {
    const [r, g, b] = channels(hex)
        .map((c) => c / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
    const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (light + 0.05) / (dark + 0.05);
}

function mix(hex, target, amount) {
    const towards = channels(target);
    return `#${channels(hex)
        .map((c, i) =>
            Math.round(c + (towards[i] - c) * amount)
                .toString(16)
                .padStart(2, '0')
        )
        .join('')}`;
}

/**
 * @param {string} hex
 * @param {'dark' | 'light'} theme
 * @returns {{ accent: string; onAccent: string }} The colour, moved only as far as reading it takes, and the text
 *   colour for on top of it
 */
export function readableAccent(hex, theme) {
    const target = theme === 'dark' ? '#ffffff' : '#000000';
    let accent = hex;
    for (let step = 1; contrast(accent, GROUNDS[theme]) < READABLE && step <= 50; step++) {
        accent = mix(hex, target, step / 50);
    }
    return { accent, onAccent: contrast(accent, '#000000') >= contrast(accent, '#ffffff') ? '#000000' : '#ffffff' };
}

/** @returns {string | null} `#rrggbb`, or null for anything else: the picker may hand over an alpha or a name. */
export function normaliseHex(value) {
    const match = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(String(value ?? '').trim());
    return match ? `#${match[1].toLowerCase()}` : null;
}

function readStored() {
    try {
        return normaliseHex(localStorage.getItem(ACCENT_STORAGE_KEY));
    } catch {
        return null;
    }
}

const ownColour = ref(readStored());
/** Upstream's setting, followed once `useAccent` has been called. */
const namedKey = ref('default');

/** The key of the picked colour, or `own`. */
const currentAccent = computed(() => (ownColour.value ? 'own' : namedKey.value));
const accentColour = computed(() => ownColour.value ?? ACCENTS[namedKey.value] ?? DEFAULT_ACCENT);

/** For upstream's row of theme colours in the menu. */
const accentSwatches = Object.entries(ACCENTS).map(([key, swatch]) => ({ key, swatch }));

/** @param {string | null} hex A colour of the person's own; null goes back to the named one. */
function setOwnAccent(hex) {
    ownColour.value = normaliseHex(hex);
    try {
        if (ownColour.value) {
            localStorage.setItem(ACCENT_STORAGE_KEY, ownColour.value);
        } else {
            localStorage.removeItem(ACCENT_STORAGE_KEY);
        }
    } catch {
        // Storage blocked or full: the choice still holds until the app closes.
    }
}

watch(
    // Both: a custom colour may be the very grey of the default's swatch, and is still drawn as picked.
    [accentColour, ownColour],
    ([hex, own]) => {
        const root = document.documentElement;
        root.toggleAttribute('data-new-ui-accent', own !== null || hex !== DEFAULT_ACCENT);
        for (const theme of ['dark', 'light']) {
            const { accent, onAccent } = readableAccent(hex, theme);
            root.style.setProperty(`--new-ui-accent-${theme}`, accent);
            root.style.setProperty(`--new-ui-on-accent-${theme}`, onAccent);
        }
    },
    { immediate: true }
);

let isFollowing = false;

/**
 * For the menu and Settings. The menu, which is always there once signed in, is what starts following upstream's
 * setting: this module loads while upstream's own are still loading, when there is nothing to follow yet.
 */
export function useAccent() {
    const { currentThemeColor, isApplyingThemeColor, applyThemeColor } = useThemeColor();
    if (!isFollowing) {
        isFollowing = true;
        // Outside the component that asked first, so its unmounting does not end them.
        effectScope(true).run(() => {
            watch(currentThemeColor, (key) => (namedKey.value = key), { immediate: true, flush: 'sync' });
            // A named colour picked anywhere, the old look included, replaces the person's own.
            watch(isApplyingThemeColor, (applying) => applying && setOwnAccent(null), { flush: 'sync' });
        });
    }
    return {
        accentColour,
        accentSwatches,
        currentAccent,
        setOwnAccent,
        /** @param {string} key One of ACCENTS */
        pickAccent: (key) => applyThemeColor(key)
    };
}

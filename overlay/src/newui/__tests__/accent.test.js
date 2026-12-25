import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { THEME_COLORS } from '../../shared/constants/themes';

const currentThemeColor = ref('default');
const isApplyingThemeColor = ref(false);
const applyThemeColor = vi.fn(async (key) => {
    isApplyingThemeColor.value = true;
    currentThemeColor.value = key;
    isApplyingThemeColor.value = false;
});
vi.mock('../../shared/utils/base/ui', () => ({
    useThemeColor: () => ({ currentThemeColor, isApplyingThemeColor, applyThemeColor })
}));

const KEY = 'VRCXHeadless_newUiAccent';
const root = document.documentElement;

async function load() {
    vi.resetModules();
    return import('../accent');
}

beforeEach(() => {
    localStorage.clear();
    currentThemeColor.value = 'default';
    root.removeAttribute('style');
    root.removeAttribute('data-new-ui-accent');
});

describe('the accent colour', () => {
    it('has a shade for every theme colour upstream offers', async () => {
        const { ACCENTS } = await load();
        expect(Object.keys(ACCENTS)).toEqual(THEME_COLORS.map(({ key }) => key));
    });

    it.each(['dark', 'light'])('can be read on the %s theme, whatever was picked', async (theme) => {
        const { ACCENTS, contrast, readableAccent } = await load();
        const css = readFileSync(path.resolve(import.meta.dirname, '../newui.css'), 'utf8');
        const grounds = [...css.matchAll(/--secondary: (#[0-9a-f]{6})/g)].map((match) => match[1]);
        const ground = theme === 'light' ? grounds[0] : grounds[1];
        for (const hex of [...Object.values(ACCENTS), '#000000', '#ffffff', '#1133aa', '#808080', '#ffff00']) {
            const { accent, onAccent } = readableAccent(hex, theme);
            expect(contrast(accent, ground), hex).toBeGreaterThanOrEqual(4.5);
            expect(contrast(accent, onAccent), hex).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('leaves a colour that can be read as it is', async () => {
        const { readableAccent } = await load();
        expect(readableAccent('#a78bfa', 'dark').accent).toBe('#a78bfa');
    });

    it("keeps the stylesheet's default until another is picked", async () => {
        const { useAccent } = await load();
        const { pickAccent, currentAccent } = useAccent();
        expect(root.hasAttribute('data-new-ui-accent')).toBe(false);

        await pickAccent('violet');
        await nextTick();
        expect(currentAccent.value).toBe('violet');
        expect(root.hasAttribute('data-new-ui-accent')).toBe(true);
        expect(root.style.getPropertyValue('--new-ui-accent-dark')).toBe('#a78bfa');
    });

    it('keeps a custom colour on the device and applies it as the app loads', async () => {
        const first = await load();
        first.useAccent().setOwnAccent('#5B9DFFff');
        expect(localStorage.getItem(KEY)).toBe('#5b9dff');

        root.removeAttribute('style');
        await load();
        expect(root.style.getPropertyValue('--new-ui-accent-dark')).toBe('#5b9dff');
    });

    it("draws a custom colour that is the grey of the default's swatch", async () => {
        const { DEFAULT_ACCENT, useAccent } = await load();
        const { setOwnAccent } = useAccent();
        expect(root.hasAttribute('data-new-ui-accent')).toBe(false);
        setOwnAccent(DEFAULT_ACCENT);
        await nextTick();
        expect(root.hasAttribute('data-new-ui-accent')).toBe(true);
        setOwnAccent(null);
        await nextTick();
        expect(root.hasAttribute('data-new-ui-accent')).toBe(false);
    });

    it('drops the custom colour when a named one is picked, the one it replaced included', async () => {
        const { useAccent } = await load();
        const { currentAccent, pickAccent, setOwnAccent } = useAccent();
        setOwnAccent('#123456');
        expect(currentAccent.value).toBe('own');
        await pickAccent('default');
        expect(currentAccent.value).toBe('default');
        expect(localStorage.getItem(KEY)).toBe(null);
    });

    it('ignores a stored value that is not a colour', async () => {
        localStorage.setItem(KEY, 'url(x)');
        const { useAccent } = await load();
        expect(useAccent().currentAccent.value).toBe('default');
    });
});

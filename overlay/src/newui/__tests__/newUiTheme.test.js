/**
 * The stylesheet reaches upstream's components through attributes and classes, and a selector that stops matching
 * fails silently. This names what an upstream sync renamed, and holds the colours to the style guide.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { MOBILE_MAX_WIDTH_PX } from '../../components/mobile/constants';
import { NEW_UI_PAGES } from '../routes';

const SRC = path.resolve(import.meta.dirname, '../..');
const read = (relative) => readFileSync(path.join(SRC, relative), 'utf8');
const css = read('newui/newui.css');
const guide = read('../../docs/new-ui.md');

const variablesOf = (selector) => {
    const start = css.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('}', start));
    return Object.fromEntries(
        [...block.matchAll(/(--[a-z-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name, value])
    );
};
const ROOT = ":root[data-ui='new'][data-ui]";
const themes = {
    light: { ...variablesOf(ROOT), ...variablesOf(`${ROOT}[data-theme-color='default']`) },
    dark: { ...variablesOf(`${ROOT}.dark`), ...variablesOf(`${ROOT}.dark[data-theme-color='default']`) }
};

function luminance(hex) {
    const [r, g, b] = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
    const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (light + 0.05) / (dark + 0.05);
}

describe.each(Object.entries(themes))('the %s colours', (theme, colours) => {
    it.each([
        ['--foreground', '--background'],
        ['--foreground', '--card'],
        ['--foreground', '--popover'],
        ['--foreground', '--secondary'],
        ['--muted-foreground', '--background'],
        ['--muted-foreground', '--card'],
        ['--muted-foreground', '--popover'],
        ['--muted-foreground', '--secondary'],
        ['--primary', '--background'],
        ['--primary', '--card'],
        ['--primary-foreground', '--primary']
    ])('%s reads on %s', (text, surface) => {
        expect(contrast(colours[text], colours[surface])).toBeGreaterThanOrEqual(4.5);
    });

    it('are the ones the style guide lists', () => {
        const rows = [...guide.matchAll(/^\| `(--[a-z-]+)` +\| `(#[0-9a-f]{6})` +\| `(#[0-9a-f]{6})`/gm)];
        expect(rows.length).toBeGreaterThan(8);
        for (const [, name, dark, light] of rows) {
            expect({ name, value: colours[name] }).toEqual({ name, value: theme === 'dark' ? dark : light });
        }
    });
});

describe('the New UI against upstream', () => {
    it('scopes every rule to the switch', () => {
        const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+(?=\{)/g);
        for (const rule of rules.map((selector) => selector.trim()).filter((s) => !s.startsWith('@media'))) {
            expect(rule).toMatch(/^(html|:root)?\[data-ui='new'\]/);
        }
    });

    it.each([
        ['components/ui/sidebar/SidebarMenuButtonChild.vue', 'data-sidebar="menu-button"'],
        ['components/ui/sidebar/SidebarMenuButtonChild.vue', ':data-active="isActive"'],
        ['components/ui/sidebar/SidebarGroup.vue', 'data-slot="sidebar-group"'],
        ['components/ui/toggle/Toggle.vue', 'data-slot="toggle"'],
        ['components/ui/toggle-group/ToggleGroup.vue', 'data-slot="toggle-group"'],
        ['components/ui/toggle-group/ToggleGroupItem.vue', 'data-slot="toggle-group-item"'],
        ['components/ui/avatar/Avatar.vue', 'data-slot="avatar"'],
        ['components/ui/avatar/AvatarFallback.vue', 'data-slot="avatar-fallback"'],
        ['components/ui/badge/Badge.vue', 'data-slot="badge"'],
        ['components/ui/button/Button.vue', 'data-slot="button"'],
        ['components/ui/switch/Switch.vue', 'data-slot="switch"'],
        ['components/ui/data-table/DataTableLayout.vue', 'data-table'],
        ['components/ui/data-table/DataTableLayout.vue', "'rounded-md border'"],
        ['views/Feed/Feed.vue', 'class="x-container feed x-container--auto-height"'],
        ['views/GameLog/GameLog.vue', '<Logs class'],
        ['components/mobile/MobileTabBar.vue', 'vrcx-mobile-tab-icon'],
        ['styles/status-icon.css', '.status-icon']
    ])('%s still has %s', (file, text) => {
        expect(read(file)).toContain(text);
    });

    it('has a route for every rebuilt page', () => {
        const router = read('plugins/router.js');
        expect(router).toContain('routes: withNewUi(routes)');
        for (const name of Object.keys(NEW_UI_PAGES)) {
            expect(router).toContain(`name: '${name}'`);
        }
    });

    it("uses upstream's phone width", () => {
        expect(css).toContain(`@media (max-width: ${MOBILE_MAX_WIDTH_PX}px)`);
    });
});

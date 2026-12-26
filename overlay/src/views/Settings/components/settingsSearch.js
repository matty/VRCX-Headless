/**
 * Fork-owned: what the search box of the Settings page can find, and in which order.
 *
 * The settings are read from the page itself. Every tab stays rendered while another is open, so what is found is
 * what this device shows, in the language it shows it, and a setting upstream adds is found without a list to keep.
 */

/**
 * @typedef {object} SettingEntry
 * @property {HTMLElement} element What to scroll to
 * @property {string} tab The value of the tab it is in
 * @property {string} tabLabel
 * @property {string} group The heading above it
 * @property {string} label
 * @property {string} description
 */

/** @param {Element | null | undefined} element */
const textOf = (element) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * @param {Element} row One row of a group's card
 * @returns {{ element: Element; label: string; description: string }[]}
 */
function readRow(row) {
    // SettingsItem and the rows built like one: a label, and under it perhaps a description.
    const label = [...row.querySelectorAll('span.text-sm, span.font-medium')].find((span) => !span.closest('button'));
    if (label) {
        const next = label.nextElementSibling;
        const description = next?.matches('span.text-muted-foreground') ? textOf(next) : '';
        return [{ element: row, label: textOf(label), description }];
    }
    // A row of buttons: each is a setting of its own. One that picks a colour says its value, and its name is beside it.
    return [...row.querySelectorAll('button')].map((button) => {
        const text = textOf(button);
        const label = text.startsWith('#') ? textOf(button.parentElement.querySelector(':scope > span')) : text;
        return { element: button, label, description: '' };
    });
}

/**
 * @param {ParentNode} root The Settings page
 * @param {{ value: string; label: string }[]} tabs Its tabs, in the order of their panels
 * @returns {SettingEntry[]}
 */
export function collectSettings(root, tabs) {
    const entries = [];
    root.querySelectorAll('[role="tabpanel"]').forEach((panel, index) => {
        const tab = tabs[index];
        if (!tab) {
            return;
        }
        for (const card of panel.querySelectorAll('[data-slot="card-content"]')) {
            const heading = card.closest('[data-slot="card"]')?.parentElement?.querySelector('h3');
            const group = textOf(heading);
            const place = { tab: tab.value, tabLabel: tab.label, group };
            if (heading && group) {
                entries.push({ ...place, element: heading, label: group, description: '' });
            }
            for (const row of card.children) {
                for (const found of readRow(row)) {
                    if (found.label && found.label !== group) {
                        entries.push({ ...place, ...found });
                    }
                }
            }
        }
    });
    return /** @type {SettingEntry[]} */ (entries);
}

/**
 * Case and accents do not matter.
 *
 * @param {string} text
 */
const fold = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * @template {Pick<SettingEntry, 'tabLabel' | 'group' | 'label' | 'description'>} T
 * @param {T[]} entries
 * @param {string} query Every word of it has to be in the setting or its place
 * @returns {T[]} The best first: a label that starts with the query, one that has every word, then the rest
 */
export function searchSettings(entries, query) {
    const folded = fold(query).trim();
    if (!folded) {
        return [];
    }
    const words = folded.split(/\s+/);
    const ranks = [[], [], []];
    for (const entry of entries) {
        const label = fold(entry.label);
        const all = fold(`${entry.label} ${entry.description} ${entry.group} ${entry.tabLabel}`);
        if (words.every((word) => all.includes(word))) {
            const rank = label.startsWith(folded) ? 0 : words.every((word) => label.includes(word)) ? 1 : 2;
            ranks[rank].push(entry);
        }
    }
    return ranks.flat();
}

/**
 * Fork-owned: what an accent colour is called. Upstream's names, but for the two whose shade the New UI changed:
 * its default is grey ("Zinc"), and its green is what is left beside the New UI's.
 *
 * @param {(key: string) => string} t
 * @param {string} key One of ACCENTS
 */
export function accentName(t, key) {
    return key === 'default' || key === 'green'
        ? t(`new_ui.accent.${key}`)
        : t(`view.settings.appearance.theme_color.${key}`);
}

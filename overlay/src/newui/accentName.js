/**
 * Fork-owned: what an accent colour is called. Upstream's names, but for the default, which upstream calls "Zinc".
 *
 * @param {(key: string) => string} t
 * @param {string} key One of ACCENTS
 */
export function accentName(t, key) {
    return key === 'default' ? t('new_ui.accent.default') : t(`view.settings.appearance.theme_color.${key}`);
}

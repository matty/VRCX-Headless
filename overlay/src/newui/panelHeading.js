/**
 * Fork-owned: what a heading of the New UI's friends panel shows (components/PanelHeading.vue), read from the rows
 * upstream's FriendsSidebar.vue and GroupsSidebar.vue build. The key is the only thing that tells a favourite group
 * from a section; newUiTheme.test.js fails if upstream renames it.
 */
const FAVORITE_GROUP_KEY = 'vip-subheader:';

/**
 * @param {object | undefined} row
 * @returns {'section' | 'favorite-group' | 'group'} A fixed section, a group of favourites, or a VRChat group
 */
export function headingKind(row) {
    if (row?.type === 'group-header') return 'group';
    return row?.key?.startsWith(FAVORITE_GROUP_KEY) ? 'favorite-group' : 'section';
}

/**
 * @param {object} row
 * @param {object} [next] The row under it
 * @returns {number | null} Null when there is nothing to count, or when the groups right under it carry the counts
 */
export function headingCount(row, next) {
    if (headingKind(row) === 'section' && headingKind(next) === 'favorite-group') return null;
    return row.count ?? null;
}

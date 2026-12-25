/**
 * Upstream's Friends Locations lays its headings and lines of cards out as separate rows. This says which panel a
 * row belongs to, for the stylesheet to draw a heading and its cards as one (docs/new-ui.md).
 *
 * @param {{ type: string }[]} rows Upstream's rows, in order
 * @param {number} index
 * @returns {string | undefined} `instance`, `group` or `loose` (cards under no heading), then `start` and `end`
 *   where the panel begins and ends; undefined for a row that is in no panel
 */
export function roomPart(rows, index) {
    const type = rows[index]?.type;
    if (type !== 'cards' && type !== 'header' && type !== 'group-header') {
        return undefined;
    }
    let first = index;
    while (rows[first].type === 'cards' && rows[first - 1]?.type === 'cards') {
        first--;
    }
    const heading = rows[first].type === 'cards' ? rows[first - 1]?.type : rows[first].type;
    const kind = { header: 'instance', 'group-header': 'group' }[heading] ?? 'loose';
    const isStart = type !== 'cards' || (kind === 'loose' && first === index);
    return [kind, isStart && 'start', rows[index + 1]?.type !== 'cards' && 'end'].filter(Boolean).join(' ');
}

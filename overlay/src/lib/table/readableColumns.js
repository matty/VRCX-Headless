/** The narrowest a column can be made: its heading still reads. Upstream's tables let one shrink to 20 px. */

const CHARACTER_PX = 8;
const WIDE_CHARACTER_PX = 14;
/** The cell's padding, and the sort arrows beside the label. */
const PADDING_PX = 24;
const SORT_PX = 36;

function labelWidth(label) {
    let width = 0;
    for (const character of label) {
        width += character.codePointAt(0) >= 0x1100 ? WIDE_CHARACTER_PX : CHARACTER_PX;
    }
    return width;
}

/**
 * @param {any[]} columns Column definitions
 * @returns {any[]} The same, with a smallest width for each that has a label and none of its own; never more than the
 *   width it starts with. It holds for a width saved earlier too.
 */
export function withReadableColumns(columns) {
    if (!Array.isArray(columns)) {
        return columns;
    }
    return columns.map((column) => {
        const { label } = column?.meta ?? {};
        const text = typeof label === 'function' ? label() : label;
        if (typeof text !== 'string' || !text || column.minSize !== undefined) {
            return column;
        }
        const needed = labelWidth(text) + PADDING_PX + (column.enableSorting === false ? 0 : SORT_PX);
        return { ...column, minSize: Math.min(needed, column.size ?? 150) };
    });
}

/** The moves of a boop over the page, as keyframes for `element.animate()`. */

/** @typedef {{ x: number; y: number }} Point */

const STEPS = 16;

/**
 * Along a curve from one point to another, growing or shrinking on the way.
 *
 * @param {Point} from
 * @param {Point} to
 * @param {{ bend: Point; scaleFrom: number; scaleTo: number; size: number }} how `size` is the element's own
 * @returns {Keyframe[]}
 */
export function flight(from, to, { bend, scaleFrom, scaleTo, size }) {
    const middle = { x: (from.x + to.x) / 2 + bend.x, y: (from.y + to.y) / 2 + bend.y };
    return Array.from({ length: STEPS + 1 }, (_, step) => {
        const t = step / STEPS;
        const along = (axis) => (1 - t) ** 2 * from[axis] + 2 * t * (1 - t) * middle[axis] + t ** 2 * to[axis];
        return {
            opacity: 1,
            transform: placed({ x: along('x'), y: along('y') }, size, scaleFrom + (scaleTo - scaleFrom) * t)
        };
    });
}

/**
 * @param {Point} point Where its centre is
 * @param {number} size
 * @param {number} scaleX
 * @param {number} [scaleY]
 */
export function placed({ x, y }, size, scaleX, scaleY = scaleX) {
    return `translate(${x - size / 2}px, ${y - size / 2}px) scale(${scaleX}, ${scaleY})`;
}

/**
 * The boop itself: it flattens as it lands, and springs back.
 *
 * @param {Point} at
 * @param {number} size
 * @returns {Keyframe[]}
 */
export function squash(at, size) {
    return [
        [1, 1],
        [1.34, 0.8],
        [0.9, 1.14],
        [1.04, 0.97],
        [1, 1]
    ].map(([x, y]) => ({ opacity: 1, transform: placed(at, size, x, y) }));
}

/** @param {Element} element @returns {Point & { size: number }} */
export function middleOf(element) {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2, size: Math.min(width, height) };
}

/**
 * Fork, web client only: a sheet is pulled down to close it, as phones do. It follows the finger, and past a third of
 * the way, or on a quick flick, it closes; otherwise it goes back.
 *
 * A pull only starts where nothing under the finger can scroll up any further, so a long profile still scrolls.
 */

const CLOSE_AFTER_PX = 110;
const FLICK_PX_PER_MS = 0.6;
/** Before this a touch may still be a tap, a scroll or a sideways swipe. */
const START_PX = 8;

/** Whether something between the finger and the sheet still has content above. */
function canScrollUp(target, sheet) {
    for (let element = target; element; element = element.parentElement) {
        if (element.scrollTop > 0) {
            return true;
        }
        if (element === sheet) {
            return false;
        }
    }
    return false;
}

/**
 * @param {object} options
 * @param {(target: Element) => { element: HTMLElement; close: () => void } | null} options.sheetAt The sheet under a
 *   touch that may be pulled down, if any
 * @param {Document} [options.doc]
 * @returns {() => void} Removes the listeners
 */
export function installSheetSwipe({ sheetAt, doc = document }) {
    /**
     * @type {{
     *     element: HTMLElement;
     *     close: () => void;
     *     x: number;
     *     y: number;
     *     time: number;
     *     pulled: number;
     * } | null}
     */
    let pull = null;

    const settle = () => {
        pull?.element.style.removeProperty('transform');
        pull = null;
    };

    const onStart = (event) => {
        settle();
        const { target, touches } = event;
        if (touches.length !== 1 || target.closest('input, textarea, [role="slider"], [contenteditable="true"]')) {
            return;
        }
        const sheet = sheetAt(target);
        if (sheet && !canScrollUp(target, sheet.element)) {
            pull = { ...sheet, x: touches[0].clientX, y: touches[0].clientY, time: event.timeStamp, pulled: 0 };
        }
    };

    const onMove = (event) => {
        if (!pull) {
            return;
        }
        const down = event.touches[0].clientY - pull.y;
        const across = Math.abs(event.touches[0].clientX - pull.x);
        if (pull.pulled === 0) {
            if (Math.max(Math.abs(down), across) < START_PX) {
                return;
            }
            if (down < across) {
                pull = null;
                return;
            }
        }
        pull.pulled = Math.max(1, down);
        pull.element.style.transform = `translateY(${pull.pulled}px)`;
    };

    const onEnd = (event) => {
        if (!pull) {
            return;
        }
        const { pulled, time, close } = pull;
        const isFlick = pulled > START_PX * 3 && pulled / Math.max(1, event.timeStamp - time) > FLICK_PX_PER_MS;
        if (pulled > CLOSE_AFTER_PX || isFlick) {
            // It stays where it was let go, so that it leaves from there.
            pull = null;
            close();
            return;
        }
        settle();
    };

    const listeners = { touchstart: onStart, touchmove: onMove, touchend: onEnd, touchcancel: settle };
    for (const [type, listener] of Object.entries(listeners)) {
        doc.addEventListener(type, listener, { passive: true });
    }
    return () => {
        settle();
        for (const [type, listener] of Object.entries(listeners)) {
            doc.removeEventListener(type, listener);
        }
    };
}

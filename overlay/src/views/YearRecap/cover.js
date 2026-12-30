/**
 * Keeps the app underneath out of reach while the year recap is over it. The getting-ready screen and the player
 * overlap for a moment, so the app comes back when the last of them has gone.
 */

const covering = new Set();
/** @type {Element[]} */
let covered = [];
/** @type {Element | null} */
let focusedBefore = null;

/**
 * @param {HTMLElement} root What is shown over the app, a child of the body
 * @returns {() => void} Call when it is gone
 */
export function coverApp(root) {
    if (covering.size === 0) {
        focusedBefore = document.activeElement;
        // The window's own buttons stay usable.
        covered = [...document.body.children].filter(
            (element) => element !== root && !element.matches('[inert], [class^="window-"]')
        );
        covered.forEach((element) => element.toggleAttribute('inert', true));
    }
    covering.add(root);
    return () => {
        if (!covering.delete(root) || covering.size > 0) {
            return;
        }
        covered.forEach((element) => element.toggleAttribute('inert', false));
        if (focusedBefore instanceof HTMLElement) {
            focusedBefore.focus({ preventScroll: true });
        }
    };
}

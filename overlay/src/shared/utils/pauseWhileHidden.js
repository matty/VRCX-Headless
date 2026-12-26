/**
 * Fork-owned: stops a page `KeepAlive` holds off screen from updating until it is shown again.
 *
 * Vue goes on rendering such a page: every page visited since the start redraws its tables and cards with each event,
 * where nobody sees it. Paused, its effects (rendering, watchers) note that they are due, and run once when the page
 * comes back, in the same frame.
 */
import { getCurrentInstance, onBeforeUnmount, onDeactivated } from 'vue';

/** Time for what the page had open (a menu, a dialog) to finish closing. */
const PAUSE_DELAY_MS = 1000;

/** Every component under `vnode`, and whether one of them shows something outside the page (a menu, a dialog). */
function collect(vnode, scopes) {
    if (!vnode || typeof vnode !== 'object') {
        return false;
    }
    if (vnode.component) {
        scopes.push(vnode.component.scope);
        return collect(vnode.component.subTree, scopes);
    }
    if (vnode.suspense) {
        return collect(vnode.suspense.activeBranch, scopes);
    }
    let isOpen = Boolean(vnode.type?.__isTeleport && !vnode.props?.disabled && hasElement(vnode.children));
    if (Array.isArray(vnode.children)) {
        for (const child of vnode.children) {
            isOpen = collect(child, scopes) || isOpen;
        }
    }
    return isOpen;
}

function hasElement(children) {
    return (
        Array.isArray(children) &&
        children.some((child) => {
            let vnode = child;
            while (vnode?.component) {
                vnode = vnode.component.subTree;
            }
            return typeof vnode?.type === 'string' || hasElement(vnode?.children);
        })
    );
}

/** Call in the setup of the component `KeepAlive` holds. That component itself keeps running. */
export function usePauseWhileHidden() {
    const instance = getCurrentInstance();
    let paused = [];
    let timer = null;

    function pause() {
        timer = null;
        const scopes = [];
        if (collect(instance.subTree, scopes)) {
            timer = setTimeout(pause, PAUSE_DELAY_MS);
            return;
        }
        for (const scope of scopes) {
            scope.pause();
        }
        paused = scopes;
    }

    function resume() {
        clearTimeout(timer);
        timer = null;
        const scopes = paused;
        paused = [];
        for (const scope of scopes) {
            scope.resume();
        }
    }

    onDeactivated(() => {
        // Ahead of the page's own `onActivated` hooks, which Vue puts before any this component registers.
        const hooks = instance.a ?? (instance.a = []);
        if (hooks[0] !== resume) {
            instance.a = [resume, ...hooks.filter((hook) => hook !== resume)];
        }
        clearTimeout(timer);
        timer = setTimeout(pause, PAUSE_DELAY_MS);
    });
    onBeforeUnmount(resume);
}

/**
 * Fork-owned: swaps a page for its rebuilt version while the New UI is on (docs/new-ui.md).
 *
 * The router passes its routes through `withNewUi`; upstream's page stays the one rendered for every route not
 * listed here, and for all of them with the switch off. To rebuild a page, add its route name.
 */
import { defineAsyncComponent, defineComponent, h } from 'vue';

import { isNewUi } from './newUi';

import './newui.css';

/** Route name to the loader of its rebuilt page: loaded the first time it is shown, never with the switch off. */
export const NEW_UI_PAGES = {
    feed: () => import('./views/NewFeed.vue'),
    'game-log': () => import('./views/NewGameLog.vue'),
    'current-instance': () => import('./views/NewCurrentInstance.vue')
};

function switchPage(name, page, loader) {
    const newPage = defineAsyncComponent(loader);
    return defineComponent({
        name: `NewUiSwitch-${name}`,
        setup: () => () => h(isNewUi.value ? newPage : page)
    });
}

/**
 * @template {{ name?: any; component?: any; children?: any[] }} T
 * @param {T[]} routes
 * @returns {T[]} The same routes, with the rebuilt pages behind the switch
 */
export function withNewUi(routes) {
    return routes.map((route) => {
        const loader = NEW_UI_PAGES[route.name];
        return {
            ...route,
            ...(route.children && { children: withNewUi(route.children) }),
            ...(loader && { component: switchPage(route.name, route.component, loader) })
        };
    });
}

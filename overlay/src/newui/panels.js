/**
 * Fork-owned: a dashboard shows upstream's pages in its panels. While the New UI is on, such a page gets the same
 * frame as on its own route (views/FramedPage.vue), so newui.css shapes it there too. Without a header: a panel has
 * no room for one.
 */
import { defineComponent, h } from 'vue';

import { isNewUi } from './newUi';

import FramedPage from './views/FramedPage.vue';

function framedPanel(name, page) {
    return defineComponent({
        name: `NewUiPanel-${name}`,
        setup: () => () => (isNewUi.value ? h(FramedPage, { page, name }) : h(page))
    });
}

/**
 * @param {Record<string, any>} panels Panel key to component; a page's key is its route name, a widget's starts with
 *   `widget:` and stays as it is
 * @returns {Record<string, any>}
 */
export function withNewUiPanels(panels) {
    return Object.fromEntries(
        Object.entries(panels).map(([key, panel]) => [key, key.startsWith('widget:') ? panel : framedPanel(key, panel)])
    );
}

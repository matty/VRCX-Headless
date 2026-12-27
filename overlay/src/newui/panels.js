/**
 * Fork-owned: a dashboard shows upstream's pages in its panels. While the New UI is on, such a page gets the same
 * frame as on its own route (views/FramedPage.vue), so newui.css shapes it there too. Without a header: a panel has
 * no room for one. The fork's own pages that a dashboard can show are added here.
 */
import { defineAsyncComponent, defineComponent, h } from 'vue';

import { isNewUi } from './newUi';

import FramedPage from './views/FramedPage.vue';

/** Tools a dashboard can show, by their key in the menu; upstream offers none (its PanelSelector.vue asks here). */
const TOOL_PANELS = {
    'tool-group-event-timeline': framedPanel(
        'group-event-timeline',
        defineAsyncComponent(() => import('../views/GroupEventTimeline/GroupEventTimeline.vue')),
        { isPanel: true }
    )
};

/** @param {string} key */
export const isToolPanel = (key) => Object.hasOwn(TOOL_PANELS, key);

function framedPanel(name, page, props = {}) {
    return defineComponent({
        name: `NewUiPanel-${name}`,
        setup: () => () => (isNewUi.value ? h(FramedPage, { page, name, ...props }) : h(page, props))
    });
}

/**
 * @param {Record<string, any>} panels Panel key to component; a page's key is its route name, a widget's starts with
 *   `widget:` and stays as it is
 * @returns {Record<string, any>} The same panels in their frame, and the tools'
 */
export function withNewUiPanels(panels) {
    return {
        ...Object.fromEntries(
            Object.entries(panels).map(([key, panel]) => [
                key,
                key.startsWith('widget:') ? panel : framedPanel(key, panel)
            ])
        ),
        ...TOOL_PANELS
    };
}

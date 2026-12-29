/**
 * Fork-owned: swaps a page for its new version while the New UI is on (docs/new-ui.md).
 *
 * The router passes its routes through `withNewUi`; upstream's page stays the one rendered for every route not
 * listed here, and for all of them with the switch off. To rebuild a page, add its route name to NEW_UI_PAGES and
 * take it out of FRAMED_PAGES.
 */
import { defineAsyncComponent, defineComponent, h } from 'vue';

import { usePauseWhileHidden } from '../shared/utils/pauseWhileHidden';
import { isNewUi } from './newUi';

import FramedPage from './views/FramedPage.vue';

import './newui.css';

/** Route name to the loader of its rebuilt page: loaded the first time it is shown, never with the switch off. */
export const NEW_UI_PAGES = {
    login: () => import('./views/NewLogin.vue'),
    feed: () => import('./views/NewFeed.vue')
};

/**
 * Upstream's page, whole, under the New UI's page header and reshaped by newui.css. `title` is a string key; a page
 * without one starts with its own controls and gets no header. `isTool` adds the way back to Tools, which upstream
 * shows beside the title these pages carry themselves. `staysMounted` keeps the page as it is when the switch is
 * flipped: it is in Settings, and flipping it must not throw a person back to the first tab.
 */
export const FRAMED_PAGES = {
    dashboard: {},
    'friends-locations': {},
    'game-log': {},
    'current-instance': {},
    'player-list': { title: 'nav_tooltip.player_list' },
    'explore-instances': { title: 'nav_tooltip.explore_instances' },
    search: { title: 'nav_tooltip.search' },
    'favorite-friends': { title: 'nav_tooltip.favorite_friends' },
    'favorite-worlds': { title: 'nav_tooltip.favorite_worlds' },
    'favorite-avatars': { title: 'nav_tooltip.favorite_avatars' },
    'friend-log': { title: 'nav_tooltip.friend_log' },
    'friend-list': { title: 'nav_tooltip.friend_list' },
    moderation: { title: 'nav_tooltip.moderation' },
    notification: { title: 'nav_tooltip.notification' },
    'my-avatars': { title: 'nav_tooltip.my_avatars' },
    'charts-instance': { title: 'view.charts.instance_activity.header' },
    'charts-mutual': { title: 'view.charts.mutual_friend.tab_label' },
    'charts-hot-worlds': { title: 'view.charts.hot_worlds.header' },
    tools: { title: 'nav_tooltip.tools' },
    gallery: { title: 'view.tools.pictures.gallery', isTool: true },
    'screenshot-metadata': { title: 'dialog.screenshot_metadata.header', isTool: true },
    'group-event-timeline': { title: 'view.group_event_timeline.header', isTool: true },
    recap: { title: 'view.recap.header', isTool: true },
    'vrchat-store': { title: 'view.tools.marketplace.vrchat_store', isTool: true },
    settings: { title: 'nav_tooltip.settings', staysMounted: true }
};

/** The main layout keeps every page alive but these two, which it names. */
const KEEP_ALIVE_NAMES = { 'charts-instance': 'ChartsInstance', 'charts-mutual': 'ChartsMutual' };

function switchPage(name, page) {
    const loader = NEW_UI_PAGES[name];
    const newPage = loader && defineAsyncComponent(loader);
    const { staysMounted, ...frame } = FRAMED_PAGES[name] ?? {};
    return defineComponent({
        name: KEEP_ALIVE_NAMES[name] ?? `NewUiSwitch-${name}`,
        setup() {
            usePauseWhileHidden();
            return () => {
                if (!isNewUi.value && !staysMounted) {
                    return h(page);
                }
                return newPage ? h(newPage) : h(FramedPage, { page, name, ...frame, isFramed: isNewUi.value });
            };
        }
    });
}

/** A route's component is the page, or a function that loads it; the router needs the same kind back. */
function switchComponent(name, component) {
    return typeof component === 'function'
        ? async () => switchPage(name, (await component()).default)
        : switchPage(name, component);
}

/**
 * @template {{ name?: any; component?: any; children?: any[] }} T
 * @param {T[]} routes
 * @returns {T[]} The same routes, with the new pages behind the switch
 */
export function withNewUi(routes) {
    return routes.map((route) => ({
        ...route,
        ...(route.children && { children: withNewUi(route.children) }),
        ...((route.name in NEW_UI_PAGES || route.name in FRAMED_PAGES) && {
            component: switchComponent(route.name, route.component)
        })
    }));
}

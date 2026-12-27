/**
 * Fork-owned: the dashboard widgets that upstream does not have. Its three lists of widgets (the picker, the panel's
 * label and the component to draw) take them from here.
 */
import { defineAsyncComponent } from 'vue';

/** For PanelSelector.vue. */
export const forkWidgetDefinitions = [
    {
        key: 'widget:group-event-timeline',
        icon: 'ri-calendar-schedule-line',
        labelKey: 'view.group_event_timeline.header',
        defaultConfig: { zoom: '1h', onlyFollowed: false, withFeatured: false }
    }
];

/** For DashboardPanel.vue. */
export const forkWidgetDefs = Object.fromEntries(
    forkWidgetDefinitions.map(({ key, icon, labelKey }) => [key, { icon, labelKey }])
);

/** For panelRegistry.js. */
export const forkWidgetComponents = {
    'widget:group-event-timeline': defineAsyncComponent(() => import('../GroupEventTimeline/GroupEventTimeline.vue'))
};

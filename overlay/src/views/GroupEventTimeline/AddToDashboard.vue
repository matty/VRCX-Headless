<template>
    <DropdownMenu>
        <DropdownMenuTrigger as-child>
            <Button variant="outline" size="sm" :disabled="isSaving" :aria-label="t('dashboard.add_to.button')">
                <LayoutDashboard />
                <span class="max-md:hidden">{{ t('dashboard.add_to.button') }}</span>
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="max-w-72">
            <DropdownMenuItem
                v-for="dashboard in dashboards"
                :key="dashboard.id"
                :data-dashboard="dashboard.id"
                @select="addTo(dashboard)">
                <i :class="dashboard.icon" aria-hidden="true" />
                <span class="truncate">{{ dashboard.name }}</span>
                <span v-if="hasPanel(dashboard)" class="ml-auto pl-3 text-xs text-muted-foreground">{{
                    t('dashboard.add_to.added')
                }}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator v-if="dashboards.length" />
            <DropdownMenuItem data-new-dashboard @select="addToNew">
                <Plus />
                {{ t('dashboard.new_dashboard') }}
            </DropdownMenuItem>
        </DropdownMenuContent>
    </DropdownMenu>
</template>

<script setup>
    /** Puts a page on a dashboard, one there is or a new one, and shows it there. */
    import { LayoutDashboard, Plus } from 'lucide-vue-next';
    import { ref } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';
    import { toast } from 'vue-sonner';

    import { Button } from '@/components/ui/button';
    import {
        DropdownMenu,
        DropdownMenuContent,
        DropdownMenuItem,
        DropdownMenuSeparator,
        DropdownMenuTrigger
    } from '@/components/ui/dropdown-menu';

    import { loadStoredNavConfig, NAV_CONFIG_KEY } from '../../components/nav-menu/navConfigUtils';
    import { createBaseDefaultNavLayout, insertDashboardEntries } from '../../components/nav-menu/navLayoutDefaults';
    import { dispatchNavLayoutUpdated } from '../../components/nav-menu/navLayoutEvents';
    import configRepository from '../../services/config';
    import { useDashboardStore } from '../../stores';

    const props = defineProps({
        /** The page's key in the dashboard's list of panels. */
        panelKey: { type: String, required: true },
        /** What a new dashboard is called. */
        name: { type: String, required: true }
    });

    const { t } = useI18n();
    const router = useRouter();
    const dashboardStore = useDashboardStore();
    const { dashboards } = storeToRefs(dashboardStore);
    const isSaving = ref(false);

    const hasPanel = ({ rows }) =>
        rows.some(({ panels }) => panels.some((panel) => (panel?.key ?? panel) === props.panelKey));

    /** The menu only shows the dashboards in its layout. */
    async function addToMenu({ id }) {
        const { layout, hiddenKeys } = await loadStoredNavConfig(configRepository, createBaseDefaultNavLayout(t), {
            configKey: NAV_CONFIG_KEY,
            filterHiddenKey: () => true
        });
        const entry = dashboardStore.getDashboardNavDefinitions().filter(({ routeParams }) => routeParams.id === id);
        await configRepository.setString(
            NAV_CONFIG_KEY,
            JSON.stringify({ layout: insertDashboardEntries(layout, entry), hiddenKeys })
        );
        dispatchNavLayoutUpdated();
    }

    /** The dashboard once it is stored; after a failed write the list is again as it was. */
    async function store(change) {
        const before = [...dashboards.value];
        try {
            return await change();
        } catch (err) {
            console.error('Could not add the page to a dashboard', err);
            dashboards.value = before;
            toast.error(t('dashboard.add_to.failed'));
            return null;
        }
    }

    async function addPanel(dashboard) {
        if (!hasPanel(dashboard)) {
            const row = { panels: [props.panelKey], direction: 'horizontal' };
            await dashboardStore.updateDashboard(dashboard.id, { rows: [...dashboard.rows, row] });
        }
        return dashboard;
    }

    const show = ({ id }) => router.push({ name: 'dashboard', params: { id } });

    async function addTo(dashboard) {
        isSaving.value = true;
        const stored = await store(() => addPanel(dashboard));
        isSaving.value = false;
        if (stored) {
            await show(stored);
        }
    }

    async function addToNew() {
        isSaving.value = true;
        const stored = await store(async () => addPanel(await dashboardStore.createDashboard(props.name)));
        if (stored) {
            try {
                await addToMenu(stored);
            } catch (err) {
                // It is there all the same, and Custom Navigation can still add it.
                console.error('Could not add the dashboard to the menu', err);
                toast.error(t('dashboard.add_to.menu_failed'));
            }
        }
        isSaving.value = false;
        if (stored) {
            await show(stored);
        }
    }
</script>

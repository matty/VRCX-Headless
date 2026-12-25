<template>
    <DropdownMenuContent
        :side="isCollapsed ? 'right' : 'top'"
        :align="isCollapsed ? 'end' : 'start'"
        class="manage-panel w-80">
        <DropdownMenuItem class="manage-panel__app" @select="act('open-github')">
            <img :src="vrcxLogo" alt="" class="size-8" />
            <span class="flex min-w-0 flex-col">
                <span class="truncate font-medium">VRCX Headless</span>
                <span class="text-xs text-muted-foreground">{{ version }}</span>
            </span>
        </DropdownMenuItem>
        <DropdownMenuItem v-if="hasPendingUpdate || hasPendingInstall" @select="act('show-vrcx-update-dialog')">
            <CircleArrowUp aria-hidden="true" />
            {{ t('nav_menu.update_available') }}
        </DropdownMenuItem>

        <!-- A choice leaves the panel open, to see it and try another. -->
        <DropdownMenuLabel>{{ t('view.settings.appearance.appearance.theme_mode') }}</DropdownMenuLabel>
        <DropdownMenuRadioGroup :model-value="themeMode" class="manage-panel__themes">
            <DropdownMenuRadioItem
                v-for="theme in themes"
                :key="theme"
                :value="theme"
                class="manage-panel__theme"
                :data-theme-choice="theme"
                @select.prevent="act('theme-select', theme)">
                <i aria-hidden="true" />
                <span class="max-w-full truncate">{{ themeDisplayName(theme) }}</span>
            </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuRadioGroup
            :model-value="currentThemeColor"
            :aria-label="t('new_ui.accent.label')"
            class="manage-panel__accents">
            <DropdownMenuRadioItem
                v-for="colour in themeColors"
                :key="colour.key"
                :value="colour.key"
                class="manage-panel__accent"
                :disabled="isApplyingThemeColor"
                :aria-label="themeColorDisplayName(colour)"
                :title="themeColorDisplayName(colour)"
                :style="{ backgroundColor: colour.swatch }"
                @select.prevent="act('theme-color-select', colour)" />
        </DropdownMenuRadioGroup>

        <DropdownMenuLabel>{{ t('view.settings.appearance.appearance.table_density') }}</DropdownMenuLabel>
        <DropdownMenuRadioGroup :model-value="tableDensity" class="manage-panel__densities">
            <DropdownMenuRadioItem
                v-for="[density, label] in DENSITIES"
                :key="density"
                :value="density"
                class="manage-panel__density"
                @select.prevent="act('table-density-select', density)">
                {{ t(`view.settings.appearance.appearance.table_density_${label}`) }}
            </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>

        <DropdownMenuItem class="mt-2" @select="act('settings-click')">
            <Settings aria-hidden="true" />
            {{ t('nav_tooltip.settings') }}
        </DropdownMenuItem>
        <DropdownMenuItem @select="act('open-custom-nav')">
            <ListTree aria-hidden="true" />
            {{ t('nav_menu.custom_nav.header') }}
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" @select="act('logout-click')">
            <LogOut aria-hidden="true" />
            {{ t('dialog.user.actions.logout') }}
        </DropdownMenuItem>
    </DropdownMenuContent>
</template>

<script setup>
    /** What Manage opens in the New UI: upstream's menu with the theme, colour and density in it, not in submenus. */
    import { CircleArrowUp, ListTree, LogOut, Settings } from 'lucide-vue-next';
    import { DropdownMenuRadioGroup, DropdownMenuRadioItem } from 'reka-ui';
    import { useI18n } from 'vue-i18n';

    import { DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel } from '../../components/ui/dropdown-menu';

    // Upstream names two of its densities the other way round.
    const DENSITIES = [
        ['compact', 'compact'],
        ['comfortable', 'standard'],
        ['standard', 'comfortable']
    ];

    // Upstream's footer hands over its own props and `emit`.
    defineOptions({ inheritAttrs: false });
    defineProps({
        isCollapsed: { type: Boolean, default: false },
        hasPendingUpdate: { type: Boolean, default: false },
        hasPendingInstall: { type: Boolean, default: false },
        version: { type: String, default: '-' },
        vrcxLogo: { type: String, required: true },
        themes: { type: /** @type {import('vue').PropType<string[]>} */ (Array), default: () => [] },
        themeMode: { type: String, default: 'system' },
        tableDensity: { type: String, default: 'standard' },
        themeColors: {
            type: /** @type {import('vue').PropType<{ key: string; swatch: string }[]>} */ (Array),
            default: () => []
        },
        currentThemeColor: { type: String, default: '' },
        isApplyingThemeColor: { type: Boolean, default: false },
        themeDisplayName: { type: Function, required: true },
        themeColorDisplayName: { type: Function, required: true },
        act: { type: Function, required: true }
    });

    const { t } = useI18n();
</script>

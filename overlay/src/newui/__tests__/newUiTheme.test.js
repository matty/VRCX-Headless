/**
 * The stylesheet reaches upstream's components through attributes and classes, and a selector that stops matching
 * fails silently. This names what an upstream sync renamed, and holds the colours to the style guide.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { MOBILE_MAX_WIDTH_PX } from '../../components/mobile/constants';
import { FRAMED_PAGES, NEW_UI_PAGES } from '../routes';

const SRC = path.resolve(import.meta.dirname, '../..');
const read = (relative) => readFileSync(path.join(SRC, relative), 'utf8');
const css = read('newui/newui.css');
const guide = read('../../docs/new-ui.md');

const variablesOf = (selector) => {
    const start = css.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('}', start));
    return Object.fromEntries(
        [...block.matchAll(/(--[a-z-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name, value])
    );
};
const ROOT = ":root[data-ui='new'][data-ui]";
const themes = {
    light: { ...variablesOf(ROOT), ...variablesOf(`${ROOT}[data-theme-color='default']`) },
    dark: { ...variablesOf(`${ROOT}.dark`), ...variablesOf(`${ROOT}.dark[data-theme-color='default']`) }
};
const flush = { ...themes.dark, ...variablesOf(`${ROOT}.dark[data-new-ui-page-style='flush']`) };
const midnight = `${ROOT}.dark[data-theme='midnight'][data-new-ui-page-style]`;
const midnightRaised = { ...themes.dark, ...variablesOf(midnight) };
const midnightFlush = {
    ...flush,
    ...midnightRaised,
    ...variablesOf(`${ROOT}.dark[data-theme='midnight'][data-new-ui-page-style='flush']`)
};
const midnightDialog = {
    ...midnightRaised,
    ...variablesOf(":is([data-slot='dialog-content'], [data-slot='alert-dialog-content'], [data-slot='sheet-content'])")
};
const surfaces = {
    ...themes,
    'dark flush': flush,
    'midnight raised': midnightRaised,
    'midnight flush': midnightFlush,
    'midnight dialog': midnightDialog
};

function luminance(hex) {
    const [r, g, b] = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
    const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (light + 0.05) / (dark + 0.05);
}

describe.each(Object.entries(surfaces))('the %s colours', (theme, colours) => {
    it.each([
        ['--foreground', '--background'],
        ['--foreground', '--card'],
        ['--foreground', '--popover'],
        ['--foreground', '--secondary'],
        ['--foreground', '--room-heading'],
        ['--muted-foreground', '--room-heading'],
        ['--muted-foreground', '--background'],
        ['--muted-foreground', '--card'],
        ['--muted-foreground', '--popover'],
        ['--muted-foreground', '--secondary'],
        ['--foreground', '--accent'],
        ['--muted-foreground', '--accent'],
        ['--foreground', '--sidebar'],
        ['--foreground', '--sidebar-accent'],
        ['--muted-foreground', '--sidebar'],
        ['--muted-foreground', '--sidebar-accent'],
        ['--primary', '--background'],
        ['--primary', '--card'],
        ['--primary-foreground', '--primary']
    ])('%s reads on %s', (text, surface) => {
        expect(contrast(colours[text], colours[surface])).toBeGreaterThanOrEqual(4.5);
    });

    it('are neutral greys, but for the online dot and the red of what cannot be undone', () => {
        const coloured = ['--status-online', '--destructive', '--destructive-foreground'];
        for (const [name, hex] of Object.entries(colours).filter(([name]) => !coloured.includes(name))) {
            expect(hex, name).toMatch(/^#([0-9a-f]{2})\1\1$/);
        }
    });

    // Midnight's flush page is as black as the panels, with a hairline between them instead.
    it('set the page apart from the panels beside it', () => {
        const edge = theme === 'midnight flush' ? '--sidebar-border' : '--background';
        expect(colours['--sidebar']).not.toBe(colours[edge]);
    });

    it.runIf(theme.startsWith('midnight'))('have a red that reads', () => {
        for (const surface of ['--background', '--card', '--popover', '--secondary']) {
            expect(contrast(colours['--destructive'], colours[surface]), surface).toBeGreaterThanOrEqual(4.5);
        }
    });

    it.runIf(theme.startsWith('midnight'))('are a black frame under surfaces that only get lighter', () => {
        expect(colours['--sidebar']).toBe('#000000');
        expect(colours['--window-bar']).toBe('#000000');
        const steps = ['--background', '--card', '--room-heading', '--secondary', '--accent', '--input'];
        const levels = steps.map((name) => luminance(colours[name]));
        expect(levels).toEqual([...new Set(levels)].sort((a, b) => a - b));
    });

    it.runIf(theme in themes)('are the ones the style guide lists', () => {
        const rows = [...guide.matchAll(/^\| `(--[a-z-]+)` +\| `(#[0-9a-f]{6})` +\| `(#[0-9a-f]{6})`/gm)];
        expect(rows.length).toBeGreaterThan(8);
        for (const [, name, dark, light] of rows) {
            expect({ name, value: colours[name] }).toEqual({ name, value: theme === 'dark' ? dark : light });
        }
    });
});

describe('the New UI against upstream', () => {
    it('scopes every rule to the switch', () => {
        const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+(?=\{)/g);
        for (const rule of rules.map((selector) => selector.trim()).filter((s) => !/^@(media|container)\b/.test(s))) {
            expect(rule).toMatch(/^((html|:root)?\[data-ui='new'\]|(:is\()?\[data-new-ui-page)/);
        }
    });

    it.each([
        ['components/ui/sidebar/SidebarMenuButtonChild.vue', 'data-sidebar="menu-button"'],
        ['components/ui/sidebar/SidebarMenuButtonChild.vue', ':data-active="isActive"'],
        ['components/ui/sidebar/SidebarGroup.vue', 'data-slot="sidebar-group"'],
        ['components/ui/sidebar/Sidebar.vue', ':data-state="state"'],
        ['components/ui/resizable/ResizablePanel.vue', 'data-slot="resizable-panel"'],
        ['views/Sidebar/Sidebar.vue', 'class="sidebar-tab-count"'],
        ['views/Layout/MainLayout.vue', "'group/main-layout "],
        ['components/ui/sidebar/SidebarMenu.vue', 'data-sidebar="menu"'],
        ['components/ui/sidebar/SidebarFooter.vue', 'data-sidebar="footer"'],
        ['components/nav-menu/NavMenuFooter.vue', 'ri-settings-3-line'],
        ['components/ui/sidebar/SidebarMenuSub.vue', 'data-slot="sidebar-menu-sub"'],
        ['components/ui/sidebar/SidebarMenuSubButton.vue', 'data-sidebar="menu-sub-button"'],
        ['components/nav-menu/NavMenu.vue', 'class="notify-dot-not-collapsed"'],
        ['components/nav-menu/NavMenuFolderItem.vue', 'class="group/collapsible"'],
        ['components/ui/toggle/Toggle.vue', 'data-slot="toggle"'],
        ['components/ui/toggle-group/ToggleGroup.vue', 'data-slot="toggle-group"'],
        ['components/ui/toggle-group/ToggleGroupItem.vue', 'data-slot="toggle-group-item"'],
        ['components/ui/avatar/Avatar.vue', 'data-slot="avatar"'],
        ['components/ui/avatar/AvatarFallback.vue', 'data-slot="avatar-fallback"'],
        ['components/IconFrame.vue', 'h-[130%]'],
        ['components/ui/resizable/ResizableHandle.vue', 'data-slot="resizable-handle"'],
        ['views/Dashboard/Dashboard.vue', 'class="x-container '],
        ['views/Dashboard/Dashboard.vue', 'flex-1 flex-col gap-2 overflow-y-auto'],
        ['views/Dashboard/components/panelRegistry.js', 'withNewUiPanels({'],
        ['views/Dashboard/components/DashboardPanel.vue', 'rounded-md border bg-card'],
        ['views/Dashboard/components/DashboardPanel.vue', 'class="dashboard-panel '],
        ['views/Dashboard/components/DashboardRow.vue', 'class="flex h-full gap-2"'],
        ['views/Dashboard/components/DashboardRow.vue', 'class="relative h-full '],
        ['views/Dashboard/components/DashboardRow.vue', '<div v-else class="h-full">'],
        ['views/Dashboard/components/DashboardEditToolbar.vue', 'bg-card px-3 py-2'],
        ['views/Dashboard/components/DashboardEditToolbar.vue', 'class="mx-2 '],
        ['views/Dashboard/widgets/WidgetHeader.vue', 'class="group/header '],
        ['views/Dashboard/widgets/InstanceWidget.vue', 'class="flex items-center gap-2 border-b '],
        ['views/Dashboard/widgets/InstanceWidget.vue', 'class="is-compact-table"'],
        ['views/Dashboard/widgets/InstanceWidget.vue', 'class="truncate font-medium"'],
        ['views/Dashboard/widgets/GameLogWidget.vue', 'border-l-2'],
        ['views/Dashboard/widgets/FeedWidget.vue', 'border-l-2'],
        ['views/Favorites/FavoritesFriend.vue', 'favorites-splitter'],
        ['views/Charts/components/HotWorlds.vue', 'class="pt-4"'],
        ['components/ui/badge/Badge.vue', 'data-slot="badge"'],
        ['components/ui/button/Button.vue', 'data-slot="button"'],
        // Kept below the window's own title bar (src-electron/windowFrame.js)
        ['components/ui/sheet/SheetContent.vue', 'data-slot="sheet-content"'],
        ['components/ui/dialog/DialogContent.vue', 'data-slot="dialog-content"'],
        ['components/ui/alert-dialog/AlertDialogContent.vue', 'data-slot="alert-dialog-content"'],
        ['components/ui/sheet/SheetContent.vue', 'inset-y-0 right-0 h-full'],
        ['components/FullscreenImagePreview.vue', 'class="fixed inset-0 p-6'],
        ['components/ui/switch/Switch.vue', 'data-slot="switch"'],
        ['components/ui/data-table/DataTableLayout.vue', 'data-table'],
        ['components/ui/data-table/DataTableLayout.vue', "'rounded-md border'"],
        ['components/dialogs/MainDialogContainer.vue', 'x-dialog'],
        ['components/dialogs/UserDialog/UserDialog.vue', 'flex-none w-77'],
        ['components/dialogs/WorldDialog/WorldDialog.vue', 'flex-none w-77'],
        ['components/dialogs/GroupDialog/GroupDialog.vue', 'flex-none w-77'],
        ['components/dialogs/AvatarDialog/AvatarDialog.vue', 'flex-none w-77'],
        ['components/dialogs/UserDialog/UserDialogInfoTab.vue', 'rounded-xl bg-(--profile-card) p-3'],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', 'size-24'],
        ['components/dialogs/UserDialog/UserDialog.vue', 'class="user-dialog-scrollbars '],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', 'id="new-ui-profile-bio"'],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', 'relative aspect-17/6'],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', 'class="w-full h-full overflow-hidden rounded-full"'],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', 'px-3 pb-3 pt-15'],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', 'class="flex-1 min-w-0"'],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', 'gap-x-1 leading-snug'],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', 'class="basis-full h-0"'],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', '<UserActionDropdown class="flex-none '],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', 'class="border-t border-muted-foreground/20'],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', 'gap-1.5 text-xs text-muted-foreground"'],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', 'class="flex items-center gap-2.5 cursor-pointer"'],
        ['components/dialogs/UserDialog/UserSummaryHeader.vue', '<div class="mt-2">'],
        ['components/dialogs/UserDialog/UserActionDropdown.vue', '<ProfileMainAction'],
        ['components/dialogs/UserDialog/UserActionDropdown.vue', 'rounded-lg border-muted-foreground/30!'],
        ['components/dialogs/UserDialog/UserActionDropdown.vue', '<div class="ml-2">'],
        ['components/dialogs/UserDialog/UserDialogInfoTab.vue', 'to="#new-ui-profile-bio"'],
        ['components/dialogs/UserDialog/UserDialogInfoTab.vue', 'to="#new-ui-profile-online"'],
        ['components/dialogs/UserDialog/UserDialogInfoTab.vue', 'id="new-ui-profile-online"'],
        ['components/dialogs/UserDialog/UserDialogInfoTab.vue', '<div class="@container">'],
        ['components/dialogs/UserDialog/UserDialogInfoTab.vue', '<div class="flex flex-col gap-1.5">'],
        ['components/dialogs/UserDialog/UserDialogInfoTab.vue', 'justify-between items-start gap-2 text-xs'],
        ['views/Sidebar/Sidebar.vue', 'x-aside-container'],
        ['views/Sidebar/components/FriendsSidebar.vue', 'px-1.5 py-2.5'],
        ['views/Sidebar/components/FriendsSidebar.vue', ':data-index='],
        ['views/Sidebar/components/FriendItem.vue', ':style="{ color: friend.ref.$userColour }"'],
        ['views/Sidebar/components/GroupsSidebar.vue', 'px-1.5 py-2.5'],
        ['views/Favorites/FavoritesWorld.vue', "'group-item x-hover-card"],
        ['views/Favorites/FavoritesWorld.vue', "'is-active'"],
        ['views/Favorites/FavoritesWorld.vue', 'class="flex flex-col gap-2"'],
        ['views/Favorites/components/FavoritesFriendItem.vue', 'favorites-item'],
        ['views/Favorites/FavoritesWorld.vue', 'class="font-semibold">{{ group.displayName }}'],
        ['views/Favorites/FavoritesWorld.vue', 'class="flex items-center flex-col"'],
        ['views/Favorites/FavoritesWorld.vue', 'group-item x-hover-card hover:shadow-sm border-dashed'],
        ['views/Favorites/FavoritesWorld.vue', 'class="flex items-center gap-1.5"'],
        ['views/MyAvatars/components/MyAvatarCard.vue', 'class="avatar-card '],
        ['views/Sidebar/components/FriendsSidebar.vue', 'key: `vip-subheader:${groupKey}`'],
        ['views/Sidebar/components/FriendsSidebar.vue', '<PanelHeading'],
        ['views/Sidebar/components/FriendsSidebar.vue', 'class="mb-1 flex items-center"'],
        ['views/Sidebar/components/GroupsSidebar.vue', '<PanelHeading'],
        ['views/Sidebar/groupsSidebarUtils.js', "type: 'group-header'"],
        ['newui/components/PanelHeading.vue', 'class="new-ui-panel-heading"'],
        ['newui/components/PanelHeading.vue', ':data-kind="kind"'],
        ['newui/components/PanelHeading.vue', 'class="new-ui-panel-heading__label"'],
        ['newui/components/PanelHeading.vue', 'class="new-ui-panel-heading__count"'],
        ['components/ui/table/TableHead.vue', 'data-slot="table-head"'],
        ['components/ui/table/TableRow.vue', 'data-slot="table-row"'],
        ['components/ui/table/TableCell.vue', 'data-slot="table-cell"'],
        ['views/FriendLog/columns.jsx', '<Badge variant="outline" class="text-muted-foreground">'],
        ['components/ui/input/Input.vue', 'data-slot="input"'],
        ['components/ui/number-field/NumberFieldInput.vue', 'data-slot="input"'],
        ['components/ui/textarea/Textarea.vue', 'data-slot="textarea"'],
        ['components/ui/input-group/InputGroup.vue', 'data-slot="input-group"'],
        ['components/ui/input-group/InputGroupInput.vue', 'data-slot="input-group-control"'],
        ['components/ui/select/SelectTrigger.vue', 'shadow-xs'],
        ['components/ui/button/index.js', "outline:\n                    'border bg-background shadow-xs"],
        // Pop-ups
        ['components/ui/dropdown-menu/DropdownMenuContent.vue', 'data-slot="dropdown-menu-content"'],
        ['components/ui/dropdown-menu/DropdownMenuSubContent.vue', 'data-slot="dropdown-menu-sub-content"'],
        ['components/ui/dropdown-menu/DropdownMenuItem.vue', 'data-slot="dropdown-menu-item"'],
        ['components/ui/dropdown-menu/DropdownMenuCheckboxItem.vue', 'data-slot="dropdown-menu-checkbox-item"'],
        ['components/ui/dropdown-menu/DropdownMenuRadioItem.vue', 'data-slot="dropdown-menu-radio-item"'],
        ['components/ui/dropdown-menu/DropdownMenuSubTrigger.vue', 'data-slot="dropdown-menu-sub-trigger"'],
        ['components/ui/dropdown-menu/DropdownMenuSeparator.vue', 'data-slot="dropdown-menu-separator"'],
        ['components/ui/dropdown-menu/DropdownMenuLabel.vue', 'data-slot="dropdown-menu-label"'],
        ['components/ui/dropdown-menu/DropdownMenuContent.vue', ' p-1 '],
        ['components/ui/dropdown-menu/DropdownMenuSubContent.vue', ' p-1 '],
        ['components/ui/dropdown-menu/DropdownMenuItem.vue', ':data-variant="variant"'],
        ['components/ui/dropdown-menu/DropdownMenuCheckboxItem.vue', 'pointer-events-none absolute left-2'],
        ['components/ui/context-menu/ContextMenuContent.vue', 'data-slot="context-menu-content"'],
        ['components/ui/context-menu/ContextMenuSubContent.vue', 'data-slot="context-menu-sub-content"'],
        ['components/ui/context-menu/ContextMenuItem.vue', 'data-slot="context-menu-item"'],
        ['components/ui/context-menu/ContextMenuCheckboxItem.vue', 'data-slot="context-menu-checkbox-item"'],
        ['components/ui/context-menu/ContextMenuRadioItem.vue', 'data-slot="context-menu-radio-item"'],
        ['components/ui/context-menu/ContextMenuSubTrigger.vue', 'data-slot="context-menu-sub-trigger"'],
        ['components/ui/context-menu/ContextMenuSeparator.vue', 'data-slot="context-menu-separator"'],
        ['components/ui/context-menu/ContextMenuLabel.vue', 'data-slot="context-menu-label"'],
        ['components/ui/context-menu/ContextMenuContent.vue', ' p-1 '],
        ['components/ui/context-menu/ContextMenuSubContent.vue', ' p-1 '],
        ['components/ui/context-menu/ContextMenuItem.vue', ':data-variant="variant"'],
        ['components/ui/context-menu/ContextMenuCheckboxItem.vue', 'pointer-events-none absolute left-2'],
        ['components/ui/select/SelectContent.vue', 'data-slot="select-content"'],
        ['components/ui/select/SelectItem.vue', 'data-slot="select-item"'],
        ['components/ui/select/SelectSeparator.vue', 'data-slot="select-separator"'],
        ['components/ui/select/SelectLabel.vue', 'data-slot="select-label"'],
        ['components/ui/select/SelectContent.vue', "'p-1'"],
        ['components/ui/select/SelectItem.vue', '<span class="absolute right-2'],
        ['components/ui/popover/PopoverContent.vue', 'data-slot="popover-content"'],
        ['components/ui/separator/Separator.vue', 'data-slot="separator"'],
        ['components/ui/hover-card/HoverCardContent.vue', 'data-slot="hover-card-content"'],
        ['components/ui/tooltip/TooltipContent.vue', 'data-slot="tooltip-content"'],
        ['components/ui/tooltip/TooltipContent.vue', 'bg-foreground fill-foreground'],
        ['components/ui/virtual-combobox/VirtualCombobox.vue', 'class="overflow-auto rounded-md border"'],
        ['components/ui/virtual-combobox/VirtualCombobox.vue', 'class="px-2 text-xs font-medium opacity-70'],
        ['components/ui/command/CommandGroup.vue', 'data-slot="command-group-heading"'],
        ['views/Sidebar/Sidebar.vue', 'text-[11px] font-medium text-muted-foreground uppercase'],
        ['components/dialogs/SortableTreeNode.vue', '<DropdownMenuItem class="text-destructive"'],
        ['components/ui/empty/EmptyMedia.vue', 'data-slot="empty-icon"'],
        ['components/ui/dialog/DialogOverlay.vue', 'data-slot="dialog-overlay"'],
        ['components/ui/card/CardContent.vue', 'data-slot="card-content"'],
        ['components/ui/tabs/TabsUnderline.vue', 'class="tabs-underline-viewport '],
        ['components/ui/tabs/TabsUnderline.vue', 'absolute left-0 bottom-0'],
        ['components/ui/tabs/TabsUnderline.vue', 'items-center border-b border-border'],
        ['components/ui/tabs/TabsUnderline.vue', 'class="w-max min-w-full"'],
        ['components/StatusBar.vue', 'bg-sidebar border-t'],
        ['components/StatusBar.vue', 'class="flex items-center w-full h-full px-2"'],
        ['styles/noty.css', '.noty_theme__mint.noty_type__error'],
        ['components/InstanceCard.vue', 'instance-card__picture'],
        ['components/InstanceCard.vue', 'instance-card__body flex flex-col'],
        ['components/InstanceCard.vue', 'instance-card__world flex'],
        ['components/InstanceUserList.vue', ':data-user-id="user.id"'],
        ['components/ui/breadcrumb/Breadcrumb.vue', 'data-slot="breadcrumb"'],
        ['components/ui/dialog/DialogContent.vue', 'data-slot="dialog-close"'],
        ['components/ui/switch/Switch.vue', 'data-slot="switch"'],
        ['components/ui/switch/Switch.vue', 'data-slot="switch-thumb"'],
        ['components/dialogs/MainDialogContainer.vue', ':show-close-button="isNewUi"'],
        ['components/dialogs/GroupDialog/GroupMemberModerationDialog.vue', '<aside '],
        ['components/dialogs/WorldDialog/WorldDialogInfo.vue', 'uppercase tracking-wide'],
        ['components/ui/tabs/TabsList.vue', 'data-slot="tabs-list"'],
        ['components/ui/tabs/TabsTrigger.vue', 'data-slot="tabs-trigger"'],
        ['views/FriendsLocations/FriendsLocations.vue', 'class="friend-view x-container"'],
        ['views/FriendsLocations/FriendsLocations.vue', 'class="friend-view__toolbar"'],
        ['views/FriendsLocations/FriendsLocations.vue', 'class="friend-view__instance-header"'],
        ['views/FriendsLocations/FriendsLocations.vue', '<InstanceHeadingPicture'],
        ['views/FriendsLocations/FriendsLocations.vue', ':data-room="roomPart('],
        ['views/FriendsLocations/components/FriendsLocationsCard.vue', 'class="friend-card '],
        ['views/FriendsLocations/components/FriendsLocationsCard.vue', 'class="friend-card__header grid'],
        ['views/FriendsLocations/components/FriendsLocationsCard.vue', 'class="friend-card__body grid"'],
        ['views/FriendsLocations/components/FriendsLocationsCard.vue', 'relative inline-block flex-none size-9'],
        ['views/FriendsLocations/components/FriendsLocationsCard.vue', 'friend-card__status-dot'],
        ['views/Tools/Tools.vue', '<span class="header">'],
        ['views/Tools/Tools.vue', 'mt-5 px-5'],
        ['views/Tools/Tools.vue', 'class="mb-6"'],
        ['views/Tools/Tools.vue', 'grid grid-cols-2 gap-4 ml-4'],
        ['views/Tools/Gallery.vue', '<span class="header">'],
        ['views/Tools/ScreenshotMetadata.vue', '<span class="header">'],
        ['views/Tools/VRChatStore.vue', '<span class="header">'],
        ['views/Settings/Settings.vue', 'max-w-2xl'],
        ['views/Settings/Settings.vue', 'class="shrink-0 p-1.5"'],
        ['views/Settings/components/SettingsSearch.vue', 'settings-search'],
        ['views/Settings/components/Tabs/SystemTab.vue', 'class="flex flex-col gap-10 py-2"'],
        ['views/Settings/components/SettingsGroup.vue', '<CardContent'],
        ['views/Settings/components/SettingsGroup.vue', '<h3 '],
        ['views/Settings/components/SettingsItem.vue', 'min-h-8'],
        ['views/PlayerList/PlayerList.vue', 'class="mb-7"'],
        ['views/PlayerList/PlayerList.vue', 'class="ml-2" style="display: flex'],
        ['views/PlayerList/PlayerList.vue', 'class="ml-5" style="display: flex'],
        ['views/ExploreInstances/components/ExploreInstanceCard.vue', 'flex min-w-0 flex-1 flex-col gap-1 p-2'],
        ['views/Charts/components/HotWorlds.vue', 'rounded-lg border px-3 py-2'],
        ['views/Charts/components/HotWorlds.vue', 'mx-auto mt-3 flex max-w-[1100px]'],
        ['views/ExploreInstances/ExploreInstances.vue', 'class="grid gap-2"'],
        ['views/ExploreInstances/ExploreInstances.vue', '<span v-else class="header'],
        ['views/Charts/components/InstanceActivity.vue', '<span class="shrink-0">'],
        ['views/Charts/components/HotWorlds.vue', '<span class="shrink-0">'],
        ['views/Layout/MainLayout.vue', '<KeepAlive exclude="ChartsInstance, ChartsMutual">'],
        ['views/Feed/Feed.vue', 'class="x-container feed x-container--auto-height"'],
        ['views/GameLog/GameLog.vue', '<GameLogSessions>'],
        ['views/GameLog/components/GameLogSessions.vue', 'border-b border-border px-0 pb-4'],
        ['views/GameLog/components/GameLogSessions.vue', 'class="flex-1 overflow-y-auto"'],
        ['views/GameLog/components/GameLogSessions.vue', 'class="w-60 shrink-0"'],
        ['views/GameLog/components/GameLogSessions.vue', '<GameLogTimeline'],
        ['views/Sidebar/components/NotificationItem.vue', ':data-notice='],
        ['views/Sidebar/components/NotificationItem.vue', '<div class="flex h-full shrink-0 flex-col items-end'],
        ['views/Sidebar/components/NotificationItem.vue', 'rounded-full bg-blue-500'],
        ['views/Sidebar/components/NotificationItem.vue', '<Trash2'],
        ['views/Sidebar/components/NotificationItem.vue', '<X class'],
        ['views/Sidebar/components/NotificationList.vue', ':data-index='],
        ['views/Sidebar/components/NotificationList.vue', '<Separator class="flex-1"'],
        ['views/Sidebar/components/NotificationList.vue', 'uppercase'],
        ['views/Sidebar/components/ToastHistoryList.vue', 'data-testid="toast-history-entry"'],
        ['components/ui/empty/Empty.vue', 'data-slot="empty"'],
        ['components/ui/data-table/DataTableLayout.vue', 'max-w-full overflow-auto relative'],
        ['components/ui/data-table/DataTableLayout.vue', 'v-if="$slots.toolbar" class="mb-2"'],
        ['views/GameLog/components/GameLogSessionsEvent.vue', 'min-h-7'],
        ['views/GameLog/components/GameLogSessionsEvent.vue', 'class="min-w-28 shrink-0"'],
        ['views/CurrentInstance/CurrentInstance.vue', '<InstanceCard'],
        ['components/InstanceCard.vue', 'instance-card__bar'],
        ['components/InstanceUserList.vue', ':style="{ color: user.$userColour }"'],
        ['components/mobile/MobileTabBar.vue', 'vrcx-mobile-tab-icon'],
        ['styles/status-icon.css', '.status-icon'],
        // Lines and edges
        ['views/Sidebar/Sidebar.vue', 'search-kbd'],
        ['views/Sidebar/Sidebar.vue', 'zero-margin-tabs'],
        ['views/Sidebar/Sidebar.vue', 'search-container'],
        ['components/BackToTop.vue', '<ArrowUp'],
        ['components/ui/form/FormControl.vue', 'data-slot="form-control"'],
        ['components/ui/data-table/DataTableLayout.vue', 'dt-pagination-spacer'],
        ['components/ui/data-table/DataTableLayout.vue', 'dt-pagination-sizes'],
        ['components/ui/slider/Slider.vue', 'data-slot="slider-thumb"'],
        ['components/ui/item/ItemTitle.vue', 'data-slot="item-title"'],
        ['components/ui/item/ItemMedia.vue', 'data-slot="item-media"'],
        ['components/ui/item/ItemFooter.vue', 'data-slot="item-footer"'],
        ['components/ui/radio-group/RadioGroup.vue', 'data-slot="radio-group"'],
        ['components/ui/dialog/DialogFooter.vue', 'data-slot="dialog-footer"'],
        ['views/FriendsLocations/components/FriendsLocationsCard.vue', 'friend-card__signature'],
        ['views/FriendsLocations/FriendsLocations.vue', 'friend-view__slider'],
        ['views/Favorites/FavoritesWorld.vue', 'pl-[26px]'],
        ['views/Favorites/FavoritesWorld.vue', 'favorites-splitter'],
        ['views/Favorites/FavoritesWorld.vue', 'favorites-card-list'],
        ['views/Settings/components/Tabs/InterfaceTab.vue', 'settings-item'],
        ['views/Settings/components/Tabs/VrTab.vue', 'w-75'],
        ['views/Settings/components/SimpleSwitch.vue', 'simple-switch'],
        ['styles/options-container.css', '.options-container-item'],
        ['views/Settings/dialogs/FeedFiltersDialog.vue', 'min-w-[190px]'],
        ['views/Tools/dialogs/GroupCalendarDialog.vue', 'timeline-container'],
        ['views/Tools/components/GroupCalendarMonth.vue', 'group-calendar-month'],
        ['views/Tools/dialogs/GroupCalendarDialog.vue', 'top-content'],
        ['components/dialogs/GroupDialog/GroupMemberModerationDialog.vue', 'w-80 shrink-0'],
        ['components/dialogs/GroupDialog/GroupRolesDialog.vue', 'w-80 shrink-0'],
        ['components/dialogs/GroupDialog/GroupDialogMembersTab.vue', 'sticky'],
        ['components/dialogs/AvatarDialog/AvatarDialog.vue', 'w-[80%] ml-20'],
        ['views/Login/Login.vue', 'class="my-auto flex w-full max-w-sm flex-col"'],
        ['views/Login/Login.vue', "'sm:max-w-3xl': hasSavedCredentials"],
        ['views/Login/Login.vue', 'class="flex min-w-0 flex-col p-4 sm:flex-1"'],
        ['views/Login/Login.vue', 'class="shrink-0 border-t '],
        ['views/Login/Login.vue', '<h2 '],
        // The copyright and legal text, which the sign-in keeps
        ['views/Login/Login.vue', 'class="flex max-w-3xl flex-col gap-1 pt-12 pb-8 text-center text-xs'],
        ['views/Login/Login.vue', "t('view.settings.general.legal_notice.disclaimer1')"]
    ])('%s still has %s', (file, text) => {
        expect(read(file)).toContain(text);
    });

    it("has a profile's panels in the order the stylesheet counts on", () => {
        const profile = read('components/dialogs/UserDialog/UserDialogInfoTab.vue').split('<script')[0];
        const headings = [
            ...profile.matchAll(/t\('dialog\.user\.info\.(bio|note|memo|vrcx_info|header|home_location)'\)/g)
        ];
        expect(headings.map(([, name]) => name)).toEqual([
            'bio',
            'note',
            'memo',
            'vrcx_info',
            'header',
            'home_location'
        ]);
        const figures = [
            ...profile.matchAll(/t\('dialog\.user\.info\.(last_seen|friended|time_together|join_count)'\)/g)
        ];
        expect(figures.map(([, name]) => name)).toEqual(['last_seen', 'friended', 'time_together', 'join_count']);
    });

    it('has a route for every new page', () => {
        const router = read('plugins/router.js');
        expect(router).toContain('routes: withNewUi(routes)');
        for (const name of Object.keys({ ...NEW_UI_PAGES, ...FRAMED_PAGES })) {
            expect(router).toContain(`name: '${name}'`);
        }
    });

    it('covers every page of the app', () => {
        const names = [
            ...read('plugins/router.js').matchAll(
                /name: '([a-z-]+)',?\s*component:|path: '[^']*', name: '([a-z-]+)', component:/g
            )
        ].map((match) => match[1] ?? match[2]);
        expect(names.length).toBeGreaterThan(20);
        expect(new Set(names)).toEqual(new Set([...Object.keys(NEW_UI_PAGES), ...Object.keys(FRAMED_PAGES)]));
    });

    it('has the title each framed page names', () => {
        const lookUp = (file, title) =>
            title.split('.').reduce((node, key) => node?.[key], JSON.parse(read(`localization/${file}`)));
        for (const { title } of Object.values(FRAMED_PAGES).filter((page) => 'title' in page)) {
            expect(lookUp('en.json', title) ?? lookUp('fork/en.json', title), title).toEqual(expect.any(String));
        }
    });

    it("uses upstream's phone width", () => {
        expect(css).toContain(`@media (max-width: ${MOBILE_MAX_WIDTH_PX}px)`);
    });
});

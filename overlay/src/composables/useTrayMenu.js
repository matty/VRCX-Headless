/**
 * Fork-owned: what the desktop client's tray menu offers while signed in (src-electron/trayMenu.js draws it).
 *
 * The left menu starts it, so the entries are there as long as an account is. Each is sent as data and named by an
 * id, which comes back when it is picked. The desktop's own entries (open, restart, quit) are not in here.
 */
import { computed, onScopeDispose, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { toast } from 'vue-sonner';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { useFriendStore, useLaunchStore, useNotificationStore, useUiStore, useUserStore } from '../stores';
import { isDarkIcon, setDarkIcon } from '../shared/utils/darkIcon';
import { useCurrentInstanceStore } from '../stores/currentInstance';
import { userRequest } from '../api';

const STATUSES = [
    ['join me', 'join_me'],
    ['active', 'online'],
    ['ask me', 'ask_me'],
    ['busy', 'busy']
];
/** By the app they belong to. */
const FOLDERS = [
    ['vrc-photos', 'VRChat', 'photos'],
    ['vrchat-data', 'VRChat', 'data'],
    ['vrcx-data', 'VRCX', 'data']
];
/** The colours the styled menu is drawn in, as the page has them. */
const LOOK = [
    '--popover',
    '--popover-foreground',
    '--muted-foreground',
    '--accent',
    '--accent-foreground',
    '--border',
    '--primary',
    '--primary-foreground',
    '--status-online',
    '--status-joinme',
    '--status-askme',
    '--status-busy'
];

function readLook() {
    const style = getComputedStyle(document.documentElement);
    const look = LOOK.map((name) => [name, style.getPropertyValue(name).trim()]);
    look.push(['--font', getComputedStyle(document.body).fontFamily]);
    return Object.fromEntries(look.filter(([, value]) => value));
}

/** @param {{ triggerTool: (key: string) => unknown }} actions The left menu's own */
export function useTrayMenu({ triggerTool }) {
    const desktop = /** @type {any} */ (globalThis).electron;
    if (!desktop?.setTrayMenu) {
        return;
    }
    const { t } = useI18n();
    const router = useRouter();
    const { currentUser } = storeToRefs(useUserStore());
    const { onlineFriendCount } = storeToRefs(useFriendStore());
    const { unseenNotifications } = storeToRefs(useNotificationStore());
    const { snapshot } = storeToRefs(useCurrentInstanceStore());

    const count = (number) => (number > 0 ? { badge: number > 99 ? '99+' : String(number) } : {});
    const page = (name, label, badge = {}) => ({ id: `page:${name}`, label, show: true, ...badge });

    const content = computed(() => {
        const instance = snapshot.value;
        const isPlaying = instance?.gameRunning === true;
        const people = isPlaying ? instance.players.filter((player) => !player.leftTime).length : 0;
        const status = STATUSES.find(([value]) => value === currentUser.value?.status);
        const statusName = status ? t(`dialog.user.status.${status[1]}`) : '';

        return {
            title: currentUser.value?.displayName ?? '',
            subtitle: (isPlaying && instance.worldName) || currentUser.value?.statusDescription || statusName,
            groups: [
                {
                    label: t('status.title'),
                    layout: 'choices',
                    taskbar: true,
                    items: STATUSES.map(([value, key]) => ({
                        id: `status:${value}`,
                        label: t(`dialog.user.status.${key}`),
                        status: value,
                        checked: currentUser.value?.status === value
                    }))
                },
                {
                    label: t('tray_menu.go_to'),
                    layout: 'list',
                    taskbar: true,
                    items: [
                        page('feed', t('nav_tooltip.feed')),
                        page('friends-locations', t('nav_tooltip.friends_locations'), count(onlineFriendCount.value)),
                        page('current-instance', t('view.tools.other.current_instance'), count(people)),
                        page('notification', t('nav_tooltip.notification'), count(unseenNotifications.value.length)),
                        page('settings', t('nav_tooltip.settings'))
                    ]
                },
                {
                    label: t('tray_menu.folders'),
                    layout: 'list',
                    taskbar: true,
                    items: FOLDERS.map(([key, under, label]) => ({
                        id: `tool:${key}`,
                        label: t(`tray_menu.${label}`),
                        under
                    }))
                },
                {
                    layout: 'list',
                    items: [
                        ...(unseenNotifications.value.length > 0
                            ? [{ id: 'mark-read', label: t('nav_menu.mark_all_read') }]
                            : []),
                        ...(instance?.location && !isPlaying
                            ? [{ id: 'rejoin', label: t('tray_menu.rejoin'), show: true }]
                            : [])
                    ]
                },
                {
                    layout: 'switches',
                    items: [{ id: 'dark-icon', label: t('app_icon.dark'), checked: isDarkIcon.value }]
                }
            ]
        };
    });

    let sent = '';
    function send() {
        const menu = { ...content.value, look: readLook() };
        const next = JSON.stringify(menu);
        if (next !== sent) {
            sent = next;
            desktop.setTrayMenu(JSON.parse(next));
        }
    }

    async function setStatus(status) {
        try {
            await userRequest.saveCurrentUser({ status });
            toast.success('Status updated');
        } catch (err) {
            // The request has shown its own error.
            console.error('Failed to change the status from the tray', err);
        }
    }

    const stopListening = desktop.onTrayMenuPicked((_event, id) => {
        const [kind, value] = String(id).split(/:(.*)/);
        switch (kind) {
            case 'status':
                return setStatus(value);
            case 'page':
                return router.push({ name: value });
            case 'tool':
                return triggerTool(value);
            case 'mark-read':
                useNotificationStore().markAllAsSeen();
                return useUiStore().clearAllNotifications();
            case 'rejoin':
                return snapshot.value && useLaunchStore().showLaunchDialog(snapshot.value.location);
            case 'dark-icon':
                return setDarkIcon(!isDarkIcon.value);
        }
    });

    watch(content, send, { immediate: true, flush: 'post' });

    // A theme, the New UI and the accent all show on <html> or as a stylesheet, whose colours come a moment later.
    let timer;
    const looks = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(send, 300);
    });
    looks.observe(document.documentElement, { attributes: true });
    looks.observe(document.head, { childList: true, subtree: true });

    onScopeDispose(() => {
        looks.disconnect();
        clearTimeout(timer);
        stopListening();
        desktop.setTrayMenu(null);
    });
}

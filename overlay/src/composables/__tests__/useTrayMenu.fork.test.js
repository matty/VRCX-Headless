import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';

const state = vi.hoisted(() => ({ stores: null, push: null, save: null }));

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: state.push }) }));
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('pinia', () => ({ storeToRefs: (store) => store }));
vi.mock('../../api', () => ({ userRequest: { saveCurrentUser: (params) => state.save(params) } }));
vi.mock('../../stores', () => ({
    useFriendStore: () => state.stores,
    useLaunchStore: () => state.stores,
    useNotificationStore: () => state.stores,
    useUiStore: () => state.stores,
    useUserStore: () => state.stores
}));
vi.mock('../../stores/currentInstance', () => ({ useCurrentInstanceStore: () => state.stores }));

import { isDarkIcon, setDarkIcon } from '../../shared/utils/darkIcon';
import { useTrayMenu } from '../useTrayMenu';

let scope;
let pick;
const triggerTool = vi.fn();
const sent = () => window.electron.setTrayMenu.mock.lastCall[0];
const items = () => sent().groups.flatMap((group) => group.items);
const item = (id) => items().find((entry) => entry.id === id);

beforeEach(() => {
    state.push = vi.fn();
    state.save = vi.fn().mockResolvedValue({});
    state.stores = {
        currentUser: ref({ displayName: 'Someone', status: 'active', statusDescription: 'hi' }),
        onlineFriendCount: ref(120),
        unseenNotifications: ref([]),
        snapshot: ref(null),
        markAllAsSeen: vi.fn(),
        clearAllNotifications: vi.fn(),
        showLaunchDialog: vi.fn()
    };
    window.electron = {
        setDarkIcon: vi.fn(),
        setTrayMenu: vi.fn(),
        onTrayMenuPicked: (fn) => {
            pick = (id) => fn({}, id);
            return () => (pick = null);
        }
    };
    scope = effectScope();
    scope.run(() => useTrayMenu({ triggerTool }));
});

afterEach(() => {
    scope.stop();
    setDarkIcon(false);
    delete window.electron;
});

describe('the tray menu of a signed-in account', () => {
    it('shows the status and the counts, and follows them', async () => {
        expect(sent()).toMatchObject({ title: 'Someone', subtitle: 'hi' });
        expect(item('status:active').checked).toBe(true);
        expect(item('page:friends-locations').badge).toBe('99+');
        expect(item('mark-read')).toBeUndefined();
        state.stores.currentUser.value = { ...state.stores.currentUser.value, status: 'busy' };
        state.stores.unseenNotifications.value = ['a', 'b'];
        await nextTick();
        expect(item('status:busy').checked).toBe(true);
        expect(item('page:notification').badge).toBe('2');
        expect(item('mark-read')).toBeDefined();
    });

    it('offers the last instance once the game is closed', async () => {
        const players = [{ leftTime: 0 }, { leftTime: 5 }];
        state.stores.snapshot.value = { location: 'wrld_1:1', worldName: 'Pug', gameRunning: true, players };
        await nextTick();
        expect(sent().subtitle).toBe('Pug');
        expect(item('page:current-instance').badge).toBe('1');
        expect(item('rejoin')).toBeUndefined();
        state.stores.snapshot.value = { ...state.stores.snapshot.value, gameRunning: false };
        await nextTick();
        expect(item('rejoin')).toBeDefined();
        pick('rejoin');
        expect(state.stores.showLaunchDialog).toHaveBeenCalledWith('wrld_1:1');
    });

    it('does what is picked', async () => {
        await pick('status:ask me');
        expect(state.save).toHaveBeenCalledWith({ status: 'ask me' });
        pick('page:notification');
        expect(state.push).toHaveBeenCalledWith({ name: 'notification' });
        pick('tool:vrc-photos');
        expect(triggerTool).toHaveBeenCalledWith('vrc-photos');
        pick('mark-read');
        expect(state.stores.markAllAsSeen).toHaveBeenCalled();
        expect(state.stores.clearAllNotifications).toHaveBeenCalled();
        pick('dark-icon');
        await nextTick();
        expect(isDarkIcon.value).toBe(true);
        expect(item('dark-icon').checked).toBe(true);
    });

    it('is emptied at sign-out', () => {
        scope.stop();
        expect(window.electron.setTrayMenu).toHaveBeenLastCalledWith(null);
        expect(pick).toBeNull();
    });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';

const HERE = 'wrld_here:1~group(grp_1)~groupAccessType(plus)';
const THERE = 'wrld_there:2';
const FRIENDS_PLUS = 'wrld_plus:3~hidden(usr_other)';

const mocks = vi.hoisted(() => ({
    stores: {},
    api: {}
}));

vi.mock('pinia', async (importOriginal) => ({
    ...(await importOriginal()),
    storeToRefs: (await import('vue')).toRefs
}));
vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key, values) => (values ? Object.values(values).join(' ') : key) })
}));
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('../../services/config', () => ({ default: { getBool: vi.fn(async () => true) } }));
vi.mock('../../composables/useRecentActions', () => ({ recordRecentAction: vi.fn() }));
vi.mock('../../composables/useInviteChecks', () => ({
    useInviteChecks: () => ({ checkCanInviteSelf: () => true })
}));
vi.mock('../../shared/utils', async () => ({
    parseLocation: (await import('../../shared/utils/location')).parseLocation,
    isRealInstance: (await import('../../shared/utils/instance')).isRealInstance
}));
vi.mock('../../api', () => ({
    instanceRequest: { selfInvite: (...args) => mocks.api.selfInvite(...args) },
    notificationRequest: {
        sendInvite: (...args) => mocks.api.sendInvite(...args),
        sendRequestInvite: (...args) => mocks.api.sendRequestInvite(...args),
        hideNotification: (...args) => mocks.api.hideNotification(...args)
    },
    queryRequest: { fetch: async () => ({ ref: { name: 'Here' } }) }
}));
vi.mock('../../stores', () => ({
    useGameStore: () => mocks.stores.game,
    useInviteStore: () => mocks.stores.invite,
    useLaunchStore: () => mocks.stores.launch,
    useInstanceStore: () => ({ cachedInstances: new Map() }),
    useLocationStore: () => mocks.stores.location,
    useNotificationStore: () => mocks.stores.notification,
    useUserStore: () => mocks.stores.user
}));

import ProfileMainAction from '../components/ProfileMainAction.vue';

enableAutoUnmount(afterEach);

let person = 0;
/** The buttons of a friend's profile. */
function profile(tag, state = 'online') {
    mocks.stores.user.userDialog = {
        id: `usr_${++person}`,
        isFriend: true,
        ref: { displayName: 'Moss' },
        friend: { state },
        $location: { tag }
    };
    return mount(ProfileMainAction);
}
const texts = (wrapper) => wrapper.findAll('button').map((button) => button.attributes('aria-label') ?? button.text());
const isOff = (wrapper) => wrapper.findAll('button').map((button) => button.attributes('disabled') !== undefined);
const settle = () => new Promise((resolve) => setTimeout(resolve));
const REQUEST = 'dialog.user.actions.request_invite';
const SEND = 'new_ui.invites.send';

describe("the invite buttons of a friend's profile", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.stores = {
            user: reactive({ userDialog: {}, currentUser: { id: 'usr_me', isBoopingEnabled: true, $locationTag: '' } }),
            game: reactive({ isGameRunning: true }),
            invite: reactive({ canOpenInstanceInGame: true }),
            launch: { tryOpenInstanceInVrc: vi.fn(), launchGame: vi.fn(), showLaunchDialog: vi.fn() },
            location: reactive({ lastLocation: { location: HERE }, lastLocationDestination: '' }),
            notification: reactive({ notificationTable: { data: [] }, handleNotificationHide: vi.fn() })
        };
        mocks.api = {
            selfInvite: vi.fn(async () => {}),
            sendInvite: vi.fn(async () => {}),
            sendRequestInvite: vi.fn(async () => {}),
            hideNotification: vi.fn(async () => {})
        };
    });

    it('asks a friend in private, and then says so', async () => {
        const wrapper = profile('private');
        expect(texts(wrapper)).toEqual([REQUEST, `${SEND} Moss`]);
        await wrapper.find('button').trigger('click');
        await settle();
        expect(mocks.api.sendRequestInvite).toHaveBeenCalledTimes(1);
        expect(texts(wrapper)[0]).toBe('new_ui.invites.requested');
        expect(isOff(wrapper)).toEqual([true, false]);
    });

    it('offers it again when sending failed', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.api.sendRequestInvite.mockRejectedValue(new Error('no'));
        const wrapper = profile('private');
        await wrapper.find('button').trigger('click');
        await settle();
        expect(isOff(wrapper)).toEqual([false, false]);
    });

    it('goes to an instance you can join: in the running game, else by starting it', async () => {
        await profile(THERE).find('button').trigger('click');
        expect(mocks.stores.launch.tryOpenInstanceInVrc).toHaveBeenCalledWith(THERE, undefined);

        mocks.stores.game.isGameRunning = false;
        mocks.stores.invite.canOpenInstanceInGame = false;
        mocks.stores.location.lastLocation = { location: '' };
        const wrapper = profile(THERE);
        expect(texts(wrapper)).toEqual(['dialog.new_instance.launch']);
        await wrapper.find('button').trigger('click');
        await settle();
        expect(mocks.stores.launch.launchGame).toHaveBeenCalledWith(THERE, undefined, true);
    });

    it('invites to your instance, and again after you moved on', async () => {
        const wrapper = profile('private');
        await wrapper.findAll('button')[1].trigger('click');
        await settle();
        expect(mocks.api.sendInvite.mock.calls[0][0]).toEqual({ instanceId: HERE, worldId: HERE, worldName: 'Here' });
        expect(isOff(wrapper)).toEqual([false, true]);
        mocks.stores.location.lastLocation = { location: THERE };
        await nextTick();
        expect(isOff(wrapper)).toEqual([false, false]);
    });

    it('invites to where VRChat says you are when the game is on another device', async () => {
        mocks.stores.game.isGameRunning = false;
        mocks.stores.location.lastLocation = { location: '' };
        mocks.stores.user.currentUser.$locationTag = FRIENDS_PLUS;
        const wrapper = profile('private');
        expect(isOff(wrapper)).toEqual([false, false]);
        await wrapper.findAll('button')[1].trigger('click');
        await settle();
        expect(mocks.api.sendInvite.mock.calls[0][0].instanceId).toBe(FRIENDS_PLUS);
    });

    it('answers a request for an invite first, and then takes it off the list', async () => {
        const wrapper = profile('private');
        mocks.stores.notification.notificationTable.data.push({
            id: 'not_1',
            type: 'requestInvite',
            senderUserId: mocks.stores.user.userDialog.id,
            created_at: new Date().toISOString()
        });
        await nextTick();
        expect(texts(wrapper)).toEqual([SEND, `${REQUEST} Moss`]);
        await wrapper.find('button').trigger('click');
        await settle();
        expect(mocks.api.sendInvite.mock.calls[0][0].rsvp).toBe(true);
        expect(mocks.stores.notification.handleNotificationHide).toHaveBeenCalledWith('not_1');
    });

    it('says that a friend is with you, and offers a boop to one who is not in the game', () => {
        expect(texts(profile(HERE))).toEqual(['new_ui.invites.here']);
        expect(texts(profile('offline', 'active'))).toEqual(['dialog.user.actions.send_boop']);
    });

    it('turns the invite off where you cannot invite', () => {
        mocks.stores.location.lastLocation = { location: 'wrld_x:3~private(usr_other)' };
        expect(isOff(profile('private'))).toEqual([false, true]);
    });
});

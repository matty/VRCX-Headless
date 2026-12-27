import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';

const HERE = 'wrld_here:1~group(grp_1)~groupAccessType(plus)';
const THERE = 'wrld_there:2';

const mocks = vi.hoisted(() => ({
    stores: {},
    api: {}
}));

vi.mock('pinia', async (importOriginal) => ({ ...(await importOriginal()), storeToRefs: (store) => store }));
vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key, values) => (values ? Object.values(values).join(' ') : key) })
}));
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('../../services/config', () => ({ default: { getBool: vi.fn(async () => true) } }));
vi.mock('../../composables/useRecentActions', () => ({ recordRecentAction: vi.fn() }));
vi.mock('../../composables/useInviteChecks', () => ({
    useInviteChecks: () => ({
        checkCanInvite: () => mocks.stores.canInvite,
        checkCanInviteSelf: () => true
    })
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
    useLocationStore: () => mocks.stores.location,
    useNotificationStore: () => mocks.stores.notification
}));

import QuickInvites from '../components/QuickInvites.vue';

enableAutoUnmount(afterEach);

let person = 0;
function row(location, state = 'online') {
    return mount(
        {
            components: { QuickInvites },
            props: ['friend'],
            template: '<div @click="$emit(`open`)"><QuickInvites :friend="friend" /></div>'
        },
        { props: { friend: { id: `usr_${++person}`, state, ref: { displayName: 'Moss', location } } } }
    );
}
const names = (wrapper) => wrapper.findAll('button').map((button) => button.attributes('aria-label'));
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("the invite buttons of a friend's row", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.stores = {
            canInvite: true,
            game: { isGameRunning: ref(true) },
            invite: { canOpenInstanceInGame: ref(true) },
            launch: { tryOpenInstanceInVrc: vi.fn(), launchGame: vi.fn(), showLaunchDialog: vi.fn() },
            location: { lastLocation: ref({ location: HERE }), lastLocationDestination: ref('') },
            notification: { notificationTable: ref({ data: [] }), handleNotificationHide: vi.fn() }
        };
        mocks.api = {
            selfInvite: vi.fn(async () => {}),
            sendInvite: vi.fn(async () => {}),
            sendRequestInvite: vi.fn(async () => {}),
            hideNotification: vi.fn(async () => {})
        };
    });

    it('asks a friend in private once, without opening the profile', async () => {
        const wrapper = row('private');
        expect(names(wrapper)).toEqual(['new_ui.invites.send Moss', 'dialog.user.actions.request_invite Moss']);
        await wrapper.find('[data-main]').trigger('click');
        await settle();
        expect(mocks.api.sendRequestInvite).toHaveBeenCalledTimes(1);
        expect(wrapper.emitted('open')).toBeUndefined();
        expect(wrapper.text()).toBe('new_ui.invites.requested');
        expect(names(wrapper)).toEqual(['new_ui.invites.send Moss']);
    });

    it('offers it again when sending failed', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.api.sendRequestInvite.mockRejectedValue(new Error('no'));
        const wrapper = row('private');
        await wrapper.find('[data-main]').trigger('click');
        await settle();
        expect(names(wrapper)).toHaveLength(2);
    });

    it('goes to an instance you can join: in the running game, else by starting it', async () => {
        await row(THERE).find('[data-main]').trigger('click');
        expect(mocks.stores.launch.tryOpenInstanceInVrc).toHaveBeenCalledWith(THERE, undefined);

        mocks.stores.game.isGameRunning.value = false;
        mocks.stores.invite.canOpenInstanceInGame.value = false;
        const wrapper = row(THERE);
        expect(names(wrapper)).toHaveLength(1);
        await wrapper.find('[data-main]').trigger('click');
        await settle();
        expect(mocks.stores.launch.launchGame).toHaveBeenCalledWith(THERE, undefined, true);
    });

    it('invites to your instance, and again after you moved on', async () => {
        const wrapper = row('private');
        await wrapper.findAll('button')[0].trigger('click');
        await settle();
        expect(mocks.api.sendInvite.mock.calls[0][0]).toEqual({ instanceId: HERE, worldId: HERE, worldName: 'Here' });
        expect(names(wrapper)).toHaveLength(1);
        mocks.stores.location.lastLocation.value = { location: THERE };
        await nextTick();
        expect(names(wrapper)).toHaveLength(2);
    });

    it('answers a request for an invite first, and then takes it off the list', async () => {
        const wrapper = row('private');
        const { id } = wrapper.props('friend');
        mocks.stores.notification.notificationTable.value.data.push({
            id: 'not_1',
            type: 'requestInvite',
            senderUserId: id,
            created_at: new Date().toISOString()
        });
        await nextTick();
        expect(wrapper.find('.quick-invites').attributes('data-asked')).toBeDefined();
        await wrapper.find('[data-main]').trigger('click');
        await settle();
        expect(mocks.api.sendInvite.mock.calls[0][0].rsvp).toBe(true);
        expect(mocks.stores.notification.handleNotificationHide).toHaveBeenCalledWith('not_1');
    });

    it('has none for a friend in your instance or one who is not in the game', () => {
        expect(names(row(HERE))).toEqual([]);
        expect(names(row('offline', 'active'))).toEqual([]);
    });

    it('leaves the invite out where you cannot invite', () => {
        mocks.stores.canInvite = false;
        expect(names(row('private'))).toEqual(['dialog.user.actions.request_invite Moss']);
    });
});

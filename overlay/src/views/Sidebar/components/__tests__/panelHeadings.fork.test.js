/**
 * The headings of the friends panel and its Groups tab: the New UI's (PanelHeading.vue) with the switch on,
 * upstream's own markup with it off.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick, ref } from 'vue';

const mocks = vi.hoisted(() => ({ appearance: {}, friends: {}, favorites: {}, groups: {} }));

vi.mock('pinia', async (i) => ({ ...(await i()), storeToRefs: (store) => store }));
vi.mock('vue-i18n', async (i) => ({ ...(await i()), useI18n: () => ({ t: (key) => key }) }));
vi.mock('@tanstack/vue-virtual', () => ({
    useVirtualizer: (options) => ({
        value: {
            getVirtualItems: () =>
                Array.from({ length: options.value.count }, (_, index) => ({
                    index,
                    key: options.value.getItemKey(index),
                    start: 0
                })),
            getTotalSize: () => 0,
            measure: vi.fn(),
            measureElement: vi.fn()
        }
    })
}));
vi.mock('../../../../stores', () => ({
    useAdvancedSettingsStore: () => ({ gameLogDisabled: { value: false } }),
    useAppearanceSettingsStore: () => mocks.appearance,
    useFavoriteStore: () => mocks.favorites,
    useFriendStore: () => mocks.friends,
    useGameStore: () => ({ isGameRunning: { value: false } }),
    useGroupStore: () => mocks.groups,
    useLaunchStore: () => ({}),
    useLocationStore: () => ({
        lastLocation: { value: { location: '', friendList: new Map() } },
        lastLocationDestination: { value: '' }
    }),
    useUserStore: () => ({ currentUser: { value: { id: 'usr_me' } }, editProfileDialog: { value: {} } })
}));
vi.mock('../../../../shared/utils', () => ({
    convertFileUrlToImageUrl: (url) => url,
    getFriendsSortFunction: () => () => 0,
    isRealInstance: () => false,
    parseLocation: () => ({})
}));
vi.mock('../../../../shared/utils/location.js', () => ({ getFriendsLocations: () => '' }));
vi.mock('../../../../api', () => ({}));
vi.mock('../../../../services/config', () => ({
    default: { getBool: async (_key, fallback) => fallback, setBool: vi.fn() }
}));
vi.mock('../../../../coordinators/userCoordinator', () => ({ showUserDialog: vi.fn() }));
vi.mock('../../../../coordinators/groupCoordinator', () => ({ showGroupDialog: vi.fn() }));
vi.mock('../../../../composables/useYourInstance', () => ({
    useYourInstance: () => ({ yourInstance: { value: '' }, canInviteToYours: { value: false } })
}));
vi.mock('../../../../composables/useInviteChecks', () => ({
    useInviteChecks: () => ({ checkCanInvite: () => false, checkCanInviteSelf: () => false })
}));
vi.mock('../../../../composables/useRecentActions', () => ({ isActionRecent: () => false }));
vi.mock('../../../../composables/useUserDisplay', () => ({
    useUserDisplay: () => ({ userImage: () => '', userStatusClass: () => '' })
}));
vi.mock('../../../../components/dialogs/UserDialog/composables/useStatusPresets', () => ({
    useStatusPresets: () => ({ presets: { value: [] }, getStatusClass: () => '' })
}));
vi.mock('../../../../components/dialogs/UserDialog/EditProfileDialog.vue', () => ({ default: { template: '<i />' } }));
vi.mock('../../../../components/BackToTop.vue', () => ({ default: { template: '<i />' } }));
vi.mock('../../../../components/Location.vue', () => ({ default: { template: '<i />' } }));
vi.mock('../../../../components/IconFrame.vue', () => ({ default: { template: '<i />' } }));
vi.mock('../../../../newui/components/AwayCard.vue', () => ({ default: { template: '<section class="away" />' } }));
vi.mock('../FriendItem.vue', () => ({
    default: { props: ['friend'], template: '<p class="friend">{{ friend.id }}</p>' }
}));

import { awayCard } from '../../../../services/awaySummary';
import { setNewUi } from '../../../../newui/newUi';

import FriendsSidebar from '../FriendsSidebar.vue';
import GroupsSidebar from '../GroupsSidebar.vue';

const people = (...ids) => ids.map((id) => ({ id }));

async function mountPanel(component = FriendsSidebar) {
    const wrapper = mount(component, { global: { stubs: { ContextMenuContent: true } } });
    await nextTick();
    return wrapper;
}

const headings = (wrapper) => wrapper.findAll('.new-ui-panel-heading');
/** Each heading as its kind, label and count. */
const shown = (wrapper) =>
    headings(wrapper).map((heading) =>
        [heading.attributes('data-kind'), ...heading.findAll('span').map((span) => span.text())].join(' | ')
    );

beforeEach(() => {
    setNewUi(true);
    awayCard.value = null;
    mocks.appearance = {
        isSidebarGroupByInstance: ref(false),
        isHideFriendsInSameInstance: ref(false),
        isSameInstanceAboveFavorites: ref(false),
        isSidebarDivideByFriendGroup: ref(true),
        sidebarFavoriteGroups: ref([]),
        sidebarFavoriteGroupOrder: ref([]),
        sidebarSortMethods: ref([]),
        sidebarCosmetics: ref(false),
        isAgeGatedInstancesVisible: ref(true)
    };
    mocks.friends = {
        vipFriends: ref(people('a', 'b', 'c')),
        onlineFriends: ref(people('d', 'e')),
        activeFriends: ref([]),
        offlineFriends: ref(people('f')),
        friendsInSameInstance: ref([])
    };
    mocks.favorites = {
        favoriteFriendGroups: ref([
            { key: 'friend:group_0', displayName: 'Awesome' },
            { key: 'friend:group_1', displayName: 'Travel buddies' }
        ]),
        groupedByGroupKeyFavoriteFriends: ref({
            'friend:group_0': people('a', 'b'),
            'friend:group_1': people('c')
        }),
        localFriendFavorites: ref({})
    };
    mocks.groups = {
        sortGroupInstancesByInGame: () => 0,
        groupInstances: ref([{ group: { groupId: 'grp_1', name: 'Group One' }, instance: { id: '1', location: '' } }])
    };
});

describe('with the New UI on', () => {
    it('counts each favourite group, not the heading over them', async () => {
        expect(shown(await mountPanel())).toEqual([
            'section | side_panel.me',
            'section | side_panel.favorite',
            'favorite-group | Awesome | 2',
            'favorite-group | Travel buddies | 1',
            'section | side_panel.online | 2',
            'section | side_panel.offline | 1'
        ]);
    });

    it('counts the favourites when they are not split by group', async () => {
        mocks.appearance.isSidebarDivideByFriendGroup.value = false;
        expect(shown(await mountPanel())).toContain('section | side_panel.favorite | 3');
    });

    it('folds one group and keeps its count', async () => {
        const wrapper = await mountPanel();
        await headings(wrapper)[3].trigger('click');
        expect(headings(wrapper).map((heading) => heading.attributes('aria-expanded'))).toEqual([
            'true',
            'true',
            'true',
            'false',
            'true',
            'true'
        ]);
        expect(shown(wrapper)[3]).toBe('favorite-group | Travel buddies | 1');
        expect(wrapper.findAll('.friend').map((friend) => friend.text())).toEqual(['a', 'b', 'd', 'e', 'f']);
    });

    it('folds every favourite from the one heading, which then has the count', async () => {
        const wrapper = await mountPanel();
        await headings(wrapper)[1].trigger('click');
        expect(shown(wrapper).slice(1, 3)).toEqual([
            'section | side_panel.favorite | 3',
            'section | side_panel.online | 2'
        ]);
    });

    it('puts "While you were away" over the friends, as a row of its own', async () => {
        const wrapper = await mountPanel();
        expect(wrapper.find('.away').exists()).toBe(false);
        awayCard.value = { items: [] };
        await nextTick();
        const rows = wrapper.findAll('[data-index]');
        expect(rows[0].find('.away').exists()).toBe(true);
        expect(rows[0].findAll('*')).toHaveLength(1);
        expect(wrapper.findAll('.away')).toHaveLength(1);
        expect(shown(wrapper)[0]).toBe('section | side_panel.me');
    });

    it('makes every heading a button, so the keyboard reaches it', async () => {
        for (const heading of headings(await mountPanel())) {
            expect(heading.element.tagName).toBe('BUTTON');
        }
    });

    it('draws the headings of the Groups tab the same way, with the names as they are', async () => {
        const wrapper = await mountPanel(GroupsSidebar);
        expect(shown(wrapper)).toEqual(['group | Group One | 1']);
        await headings(wrapper)[0].trigger('click');
        expect(headings(wrapper)[0].attributes('aria-expanded')).toBe('false');
    });
});

describe('with the New UI off', () => {
    beforeEach(() => setNewUi(false));

    it('never shows "While you were away"', async () => {
        awayCard.value = { items: [] };
        expect((await mountPanel()).find('.away').exists()).toBe(false);
    });

    it("keeps upstream's headings", async () => {
        const wrapper = await mountPanel();
        expect(headings(wrapper)).toHaveLength(0);
        const rows = wrapper.findAll('.pt-4.text-xs');
        expect(rows.map((row) => row.text().replace(/\s+/g, ' '))).toEqual([
            'side_panel.me',
            'side_panel.favorite ― 3',
            'Awesome ― 2',
            'Travel buddies ― 1',
            'side_panel.online ― 2',
            'side_panel.offline ― 1'
        ]);
        expect(rows[2].element.outerHTML.replace(/<svg.*<\/svg>/s, '<svg>')).toBe(
            '<div class="flex cursor-pointer items-center pt-4 pb-1.5 text-xs" style="padding: 4px 0px 4px 4px;">' +
                '<svg><span class="ml-1.5">Awesome  ― 2</span></div>'
        );
        expect(rows[2].element.parentElement.children).toHaveLength(1);
    });

    it("keeps upstream's headings in the Groups tab", async () => {
        const wrapper = await mountPanel(GroupsSidebar);
        expect(headings(wrapper)).toHaveLength(0);
        expect(wrapper.get('.pt-4.text-xs').text()).toBe('Group One – 1');
    });
});

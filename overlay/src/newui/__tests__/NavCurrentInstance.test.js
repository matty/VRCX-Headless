import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { ref } from 'vue';

const snapshot = ref(null);

vi.mock('pinia', async (importOriginal) => ({ ...(await importOriginal()), storeToRefs: (store) => store }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('vue-router', () => ({
    useRouter: () => ({ currentRoute: { value: { name: 'feed' } }, push: vi.fn() })
}));
vi.mock('../../stores', () => ({
    useFriendStore: () => ({ friends: ref(new Map([['usr_friend', {}]])) }),
    useInstanceStore: () => ({ cachedInstances: new Map() }),
    useUserStore: () => ({ currentUser: ref({ id: 'usr_me' }) }),
    useWorldStore: () => ({ cachedWorlds: new Map() })
}));
vi.mock('../../stores/currentInstance', () => ({ useCurrentInstanceStore: () => ({ snapshot }) }));
vi.mock('../newUi', () => ({ isNewUi: ref(true) }));
vi.mock('../useRooms', () => ({
    useRooms: () => ({ describeRoom: () => ({ worldId: 'wrld_1', worldName: '', accessType: 'Public' }) })
}));
vi.mock('../components/WorldCover.vue', () => ({ default: { template: '<i />' } }));

import NavCurrentInstance from '../components/NavCurrentInstance.vue';

const inInstance = (gameRunning) => ({
    gameRunning,
    location: 'wrld_1:1',
    worldName: 'Hearthwood',
    players: [{ userId: 'usr_me' }, { userId: 'usr_friend' }, { userId: 'usr_gone', leftTime: 1 }]
});

describe('the instance at the top of the menu', () => {
    beforeEach(() => {
        snapshot.value = null;
    });

    it('is there while the game runs', () => {
        snapshot.value = inInstance(true);
        const text = mount(NavCurrentInstance).text();
        expect(text).toContain('Hearthwood');
        expect(text).toContain('Public · 2 · new_ui.menu.friends');
    });

    it('goes when the game closes, although the last instance is still known', async () => {
        snapshot.value = inInstance(true);
        const wrapper = mount(NavCurrentInstance);
        snapshot.value = inInstance(false);
        await wrapper.vm.$nextTick();
        expect(wrapper.find('button').exists()).toBe(false);
    });
});

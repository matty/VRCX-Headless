import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { reactive, ref } from 'vue';

const mocks = vi.hoisted(() => ({ lookupAvatars: vi.fn(), stores: {} }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('pinia', () => ({ storeToRefs: (store) => store }));
vi.mock('../../../../stores', () => ({
    useUserStore: () => mocks.stores.user,
    useAvatarStore: () => ({ cachedAvatars: new Map() }),
    useAdvancedSettingsStore: () => ({ avatarRemoteDatabase: ref(true) })
}));
vi.mock('@/coordinators/userCoordinator', () => ({ refreshUserDialogAvatars: vi.fn() }));
vi.mock('../../../../coordinators/avatarCoordinator', () => ({
    showAvatarDialog: vi.fn(),
    showAvatarAuthorDialog: vi.fn(),
    lookupAvatars: mocks.lookupAvatars
}));
vi.mock('../../../../services/database', () => ({ database: { getSeenAvatarsByOwner: async () => [] } }));
vi.mock('../../../../shared/utils', () => ({ extractFileId: () => '' }));

import { rememberRemoteAvatars, remoteAvatarsOf } from '../remoteAvatars.js';
import UserDialogAvatarsTab from '../UserDialogAvatarsTab.vue';

const avatar = (n, authorId = 'usr_a') => ({ id: `avtr_${n}`, name: `Avatar ${n}`, authorId, imageUrl: '' });
const lookupAnswers = (...avatars) =>
    mocks.lookupAvatars.mockResolvedValueOnce(new Map(avatars.map((entry) => [entry.id, entry])));

/** Opens the user's profile on the Avatars tab: a fresh dialog, with nothing in its list yet. */
async function openProfile(userId) {
    mocks.stores.user.userDialog.value = {
        id: userId,
        ref: { id: userId },
        avatars: [],
        avatarSorting: 'name',
        avatarReleaseStatus: 'all',
        isAvatarsLoading: false
    };
    const wrapper = mount(UserDialogAvatarsTab);
    wrapper.vm.setUserDialogAvatars(userId);
    await flushPromises();
    return wrapper;
}

const shown = () => mocks.stores.user.userDialog.value.avatars.map((entry) => entry.id);

describe('avatars found by an external lookup', () => {
    beforeEach(() => {
        mocks.stores.user = {
            userDialog: ref({}),
            currentUser: ref(reactive({ id: 'usr_me' })),
            sortUserDialogAvatars: vi.fn(),
            sortUserDialogLicensedAvatars: vi.fn()
        };
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('are listed again after the dialog was closed, and after a second refresh', async () => {
        const first = await openProfile('usr_a');
        lookupAnswers(avatar(1), avatar(2), avatar(3, 'usr_other'));
        await first.vm.setUserDialogAvatarsRemote('usr_a');
        expect(shown()).toEqual(['avtr_1', 'avtr_2']);
        first.unmount();

        const second = await openProfile('usr_a');
        expect(shown()).toEqual(['avtr_1', 'avtr_2']);
        lookupAnswers(avatar(1), avatar(2), avatar(4));
        await second.vm.setUserDialogAvatarsRemote('usr_a');
        expect(shown()).toEqual(['avtr_1', 'avtr_2', 'avtr_4']);
        // A lookup that finds nothing, as when the provider is down.
        lookupAnswers();
        await second.vm.setUserDialogAvatarsRemote('usr_a');
        second.unmount();

        (await openProfile('usr_a')).unmount();
        expect(shown()).toEqual(['avtr_1', 'avtr_2', 'avtr_4']);
        (await openProfile('usr_b')).unmount();
        expect(shown()).toEqual([]);
    });

    it('are kept for the last 20 users looked up', () => {
        for (let n = 0; n < 21; n++) {
            rememberRemoteAvatars(`usr_${n}`, [avatar(n)]);
        }
        expect(remoteAvatarsOf('usr_0')).toEqual([]);
        expect(remoteAvatarsOf('usr_20')).toHaveLength(1);
    });
});

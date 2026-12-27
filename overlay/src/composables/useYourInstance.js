/**
 * Fork: the instance you can invite people to. Upstream reads it from the game log, which only the computer with the
 * game has. In a browser, or with the game on another device, it is where VRChat says you are.
 */
import { computed } from 'vue';

import { useInstanceStore, useLocationStore, useUserStore } from '../stores';
import { checkCanInvite } from '../shared/utils/invite';
import { isRealInstance } from '../shared/utils/instance';

export function useYourInstance() {
    const locationStore = useLocationStore();
    const userStore = useUserStore();
    const instanceStore = useInstanceStore();

    /** Empty while you are in none; the one you are on the way to while you travel. */
    const yourInstance = computed(() => {
        const { location } = locationStore.lastLocation;
        const logged = location === 'traveling' ? locationStore.lastLocationDestination : location;
        return [logged, userStore.currentUser?.$locationTag].find((tag) => isRealInstance(tag)) ?? '';
    });

    const canInviteToYours = computed(() =>
        checkCanInvite(yourInstance.value, {
            currentUserId: userStore.currentUser?.id,
            lastLocationStr: yourInstance.value,
            cachedInstances: instanceStore.cachedInstances
        })
    );

    return { yourInstance, canInviteToYours };
}

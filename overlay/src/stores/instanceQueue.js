import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { toast } from 'vue-sonner';

import { useInstanceStore } from './instance';
import { useLocationStore } from './location';
import { useUserStore } from './user';
import { watchState } from '../services/watchState';

/** The longest delay `setTimeout` takes; a longer one would fire at once. */
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Fork: what the banner at the top of the app shows about an instance queue (`InstanceQueueBanner.vue`).
 *
 * Upstream's instance store keeps the queue but forgets it the moment a place is ready, and shows both as toasts. This
 * follows that store from outside, through its actions and its `queuedInstances`, keeps the place that is ready until
 * it is taken or lost, and takes away the toasts the banner replaces.
 */
export const useInstanceQueueStore = defineStore('InstanceQueue', () => {
    const instanceStore = useInstanceStore();
    const locationStore = useLocationStore();
    const userStore = useUserStore();

    /** @type {import('vue').Ref<{ location: string; readyAt: number; expiresAt: number | null } | null>} */
    const ready = ref(null);
    /** The queue whose banner was closed; it comes back when the place is ready. */
    const hiddenLocation = ref('');
    let expiryTimer = null;

    const waiting = computed(() =>
        [...instanceStore.queuedInstances.values()]
            .filter((entry) => entry.location !== hiddenLocation.value)
            .reduce((latest, entry) => (latest && latest.updatedAt >= entry.updatedAt ? latest : entry), null)
    );

    function clearReady() {
        clearTimeout(expiryTimer);
        expiryTimer = null;
        ready.value = null;
    }

    /**
     * @param {string} location
     * @param {string} [expiry] VRChat's time for the end of the hold
     * @returns {boolean} False for a place already lost, such as one announced while this client was reconnecting
     */
    function setReady(location, expiry) {
        const now = Date.now();
        const parsed = Date.parse(expiry ?? '');
        const expiresAt = Number.isNaN(parsed) ? null : parsed;
        if (!location || (expiresAt !== null && expiresAt <= now)) {
            return false;
        }
        clearReady();
        ready.value = { location, readyAt: now, expiresAt };
        if (expiresAt !== null) {
            // Through upstream's action, as a refresh of the user may have put the instance back in its list.
            expiryTimer = setTimeout(
                () => instanceStore.removeQueuedInstance(location),
                Math.min(expiresAt - now, MAX_TIMEOUT_MS)
            );
        }
        return true;
    }

    /** Closes the banner. It leaves neither the queue nor the place, which VRChat holds until it expires. */
    function hide() {
        if (ready.value) {
            const { location } = ready.value;
            hiddenLocation.value = instanceStore.queuedInstances.has(location) ? location : '';
            clearReady();
        } else if (waiting.value) {
            hiddenLocation.value = waiting.value.location;
        }
    }

    instanceStore.$onAction(({ name, args, after }) => {
        switch (name) {
            case 'instanceQueueReady': {
                // `expiry` is what patches/fork-hooks/instance-queue-banner.patch adds to the call.
                const [location, expiry] = /** @type {string[]} */ (/** @type {unknown} */ (args));
                if (setReady(location, expiry)) {
                    const shown = new Set(toast.getToasts().map(({ id }) => id));
                    after(() => {
                        for (const { id } of toast.getToasts()) {
                            if (!shown.has(id)) {
                                toast.dismiss(id);
                            }
                        }
                    });
                }
                break;
            }
            case 'removeQueuedInstance':
                if (args[0] === ready.value?.location) {
                    clearReady();
                }
                break;
            case 'removeAllQueuedInstances':
                clearReady();
                break;
        }
    }, true);

    watch(
        () => [...instanceStore.queuedInstances.values()].map((entry) => entry.$msgBox),
        (ids) => {
            for (const id of ids) {
                // Without an id, sonner dismisses every toast.
                if (id !== null && id !== undefined) {
                    toast.dismiss(id);
                }
            }
        },
        { immediate: true }
    );

    watch(
        () => instanceStore.queuedInstances.has(hiddenLocation.value),
        (queued) => {
            if (!queued) {
                hiddenLocation.value = '';
            }
        }
    );

    // A client without the game's log, such as a browser, learns from VRChat that the place was taken.
    watch(
        () => [
            locationStore.lastLocation.location,
            locationStore.lastLocationDestination,
            userStore.currentUser.$locationTag,
            userStore.currentUser.$travelingToLocation
        ],
        (locations) => {
            if (ready.value && locations.includes(ready.value.location)) {
                clearReady();
            }
        }
    );

    watch(
        () => watchState.isLoggedIn,
        () => {
            clearReady();
            hiddenLocation.value = '';
        },
        { flush: 'sync' }
    );

    return { ready, waiting, hide };
});

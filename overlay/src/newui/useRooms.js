/** What the panel for an instance in the menu shows (`NavCurrentInstance.vue`): its world and who may join. */
import { useI18n } from 'vue-i18n';

import { useInstanceStore, useWorldStore } from '../stores';
import { parseLocation, translateAccessType } from '../shared/utils';
import { accessTypeLocaleKeyMap } from '../shared/constants';

export function useRooms() {
    const { t } = useI18n();
    const { cachedWorlds } = useWorldStore();
    const { cachedInstances } = useInstanceStore();

    function describeRoom(location) {
        const L = parseLocation(location);
        return {
            location,
            worldId: L.worldId,
            // The world's name if this client knows it.
            worldName:
                cachedWorlds.get(L.worldId)?.name ||
                cachedInstances.get(location)?.world?.name ||
                t('new_ui.feed.unnamed_world'),
            accessType: translateAccessType(L.accessTypeName, t, accessTypeLocaleKeyMap)
        };
    }

    return { describeRoom };
}

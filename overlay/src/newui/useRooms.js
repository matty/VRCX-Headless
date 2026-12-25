/** What a panel for an instance shows (`FriendRooms.vue`, `RoomPanel.vue`): its world, who may join, and joining. */
import { storeToRefs } from 'pinia';
import { toast } from 'vue-sonner';
import { useI18n } from 'vue-i18n';

import { useInstanceStore, useInviteStore, useLaunchStore, useWorldStore } from '../stores';
import { parseLocation, translateAccessType } from '../shared/utils';
import { accessTypeLocaleKeyMap } from '../shared/constants';
import { instanceRequest } from '../api';
import { useInviteChecks } from '../composables/useInviteChecks';

export function useRooms() {
    const { t } = useI18n();
    const { canOpenInstanceInGame } = storeToRefs(useInviteStore());
    const { cachedWorlds } = useWorldStore();
    const { cachedInstances } = useInstanceStore();
    const { checkCanInviteSelf } = useInviteChecks();
    const launchStore = useLaunchStore();

    /** The world's name if this client knows it, else ''. */
    function worldNameOf(location, friends = []) {
        const { worldId } = parseLocation(location);
        return (
            cachedWorlds.get(worldId)?.name ||
            cachedInstances.get(location)?.world?.name ||
            friends.find((friend) => friend.ref.$location?.worldName)?.ref.$location.worldName ||
            ''
        );
    }

    function describeRoom(room) {
        const L = parseLocation(room.location);
        return {
            ...room,
            worldId: L.worldId,
            worldName: worldNameOf(room.location, room.friends) || t('new_ui.feed.unnamed_world'),
            accessType: translateAccessType(L.accessTypeName, t, accessTypeLocaleKeyMap),
            canJoin: !room.isHere && checkCanInviteSelf(room.location)
        };
    }

    // As upstream's InstanceActionBar does it: into the running game where that works, else an invite to yourself.
    async function join(location) {
        const L = parseLocation(location);
        if (canOpenInstanceInGame.value) {
            launchStore.tryOpenInstanceInVrc(L.tag, L.shortName);
            return;
        }
        await instanceRequest.selfInvite({
            instanceId: L.instanceId,
            worldId: L.worldId,
            shortName: L.shortName
        });
        toast.success(t('message.invite.self_sent'));
    }

    return { canOpenInstanceInGame, describeRoom, worldNameOf, join };
}

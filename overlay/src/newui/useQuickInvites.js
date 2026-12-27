/** The invite buttons of the New UI: which ones a friend gets (`profileAction.js`), and what each does at once. */
import { computed, reactive } from 'vue';
import { createSharedComposable, useIntervalFn, useNow } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { toast } from 'vue-sonner';
import { useI18n } from 'vue-i18n';

import { useGameStore, useInviteStore, useLaunchStore, useLocationStore, useNotificationStore } from '../stores';
import { instanceRequest, notificationRequest, queryRequest } from '../api';
import { isRealInstance, parseLocation } from '../shared/utils';
import { recordRecentAction } from '../composables/useRecentActions';
import { useInviteChecks } from '../composables/useInviteChecks';

import { inviteActions, openInviteRequests } from './profileAction';

import configRepository from '../services/config';

/** How long a button says that it was used, in place of offering the same again. */
const SENT_MS = 5 * 60_000;
const JOINING_MS = 10_000;

/** What was sent moments ago, for every button about the same friend. */
const sent = reactive(new Set());

/** One scan of the notifications for all rows of the friends panel. */
const useInviteRequests = createSharedComposable(() => {
    const { notificationTable } = storeToRefs(useNotificationStore());
    const now = useNow({ scheduler: (update) => useIntervalFn(update, 60_000) });
    return computed(() => openInviteRequests(notificationTable.value.data, now.value.getTime()));
});

export function useQuickInvites() {
    const { t } = useI18n();
    const { isGameRunning } = storeToRefs(useGameStore());
    const { canOpenInstanceInGame } = storeToRefs(useInviteStore());
    const { lastLocation, lastLocationDestination } = storeToRefs(useLocationStore());
    const launchStore = useLaunchStore();
    const notificationStore = useNotificationStore();
    const { checkCanInvite, checkCanInviteSelf } = useInviteChecks();
    const requests = useInviteRequests();

    /** The instance to invite people to: the one you are on the way to while you travel. */
    const yourLocation = computed(() =>
        lastLocation.value.location === 'traveling' ? lastLocationDestination.value : lastLocation.value.location
    );

    /** An invite is to one instance and a join of one, so moving on makes the button new again. */
    function sentKey(userId, command, location) {
        const place = { Invite: yourLocation.value, Join: location }[command] ?? '';
        return `${userId} ${command} ${place}`;
    }

    /**
     * @param {string} userId An online friend
     * @param {string} location Where they are
     */
    function actionsFor(userId, location) {
        return inviteActions({
            canJoin: isRealInstance(location) && checkCanInviteSelf(location),
            isHere: isGameRunning.value && isRealInstance(location) && location === lastLocation.value.location,
            isGameRunning: isGameRunning.value,
            canInvite: isRealInstance(yourLocation.value) && checkCanInvite(yourLocation.value),
            askedForInvite: requests.value.has(userId),
            sent: ['Join', 'Request Invite', 'Invite'].filter((command) => sent.has(sentKey(userId, command, location)))
        });
    }

    async function requestInvite(userId) {
        await notificationRequest.sendRequestInvite({ platform: 'standalonewindows' }, userId);
        recordRecentAction(userId, 'Request Invite');
        toast.success(t('message.user.request_invite_sent'));
    }

    async function invite(userId) {
        const { worldId, tag } = parseLocation(yourLocation.value);
        const request = requests.value.get(userId);
        const { ref } = await queryRequest.fetch('world.location', { worldId });
        await notificationRequest.sendInvite(
            { instanceId: tag, worldId: tag, worldName: ref.name, ...(request ? { rsvp: true } : {}) },
            userId
        );
        recordRecentAction(userId, 'Invite');
        toast.success(t('message.invite.sent'));
        if (request) {
            // Answered, as upstream's own button on the notification does. The invite is out whether or not this works.
            notificationRequest
                .hideNotification({ notificationId: request.id })
                .then(() => notificationStore.handleNotificationHide(request.id))
                .catch((error) => console.error(error));
        }
    }

    /** Straight there: in the running game, else by starting it. A browser can do neither for sure, so it asks. */
    async function join(location, shortName) {
        if (canOpenInstanceInGame.value && !WEB) {
            await launchStore.tryOpenInstanceInVrc(location, shortName);
        } else if (isGameRunning.value) {
            const { worldId, instanceId } = parseLocation(location);
            await instanceRequest.selfInvite({ instanceId, worldId, shortName });
            toast.success(t('message.invite.self_sent'));
        } else if (WEB) {
            launchStore.showLaunchDialog(location, shortName);
        } else {
            await launchStore.launchGame(location, shortName, await configRepository.getBool('launchAsDesktop'));
        }
    }

    /**
     * @param {string} command One of `actionsFor`
     * @param {string} userId
     * @param {string} location Where they are
     * @param {string} [shortName] Of that instance, if known
     */
    async function run(command, userId, location, shortName) {
        const key = sentKey(userId, command, location);
        if (sent.has(key)) {
            return;
        }
        // The dialog is a question, which can be opened again at once.
        const asks = command === 'Join' && WEB && !isGameRunning.value;
        if (!asks) {
            sent.add(key);
        }
        try {
            if (command === 'Join') {
                await join(location, shortName);
            } else if (command === 'Invite') {
                await invite(userId);
            } else {
                await requestInvite(userId);
            }
            setTimeout(() => sent.delete(key), command === 'Join' ? JOINING_MS : SENT_MS);
        } catch (error) {
            // A failed request has said so in a toast.
            console.error(error);
            sent.delete(key);
        }
    }

    /** @param {{ command: string; isSent: boolean }} action */
    function labelOf({ command, isSent }) {
        if (command === 'Join' && !isGameRunning.value) {
            return isSent
                ? t('new_ui.invites.launching')
                : t(WEB ? 'dialog.user.info.launch_invite_tooltip' : 'dialog.new_instance.launch');
        }
        const [ready, done] = {
            Join: ['new_ui.invites.join', 'new_ui.invites.joining'],
            'Request Invite': ['dialog.user.actions.request_invite', 'new_ui.invites.requested'],
            Invite: ['new_ui.invites.send', 'new_ui.invites.invited']
        }[command];
        return t(isSent ? done : ready);
    }

    /** What an icon's tooltip says, which names the person since many rows have the same icons. */
    function hintOf(action, name) {
        if (action.isOff) {
            return t('new_ui.invites.cannot_invite');
        }
        return t('new_ui.invites.hint', { action: labelOf(action), name });
    }

    return { actionsFor, run, labelOf, hintOf };
}

/** Fills a pop-up notification in with what this client knows: who it is about, where, and what can be done. */
import { useI18n } from 'vue-i18n';

import { useNotificationStore, useToolsStore, useUserStore } from '../stores';
import { setTempAutoAcceptEnabled, isTempAutoAcceptSender } from '../shared/utils/tempAutoAccept';
import { findUserByDisplayName, userImage } from '../shared/utils/user';
import { copyToClipboard, formatDateFilter } from '../shared/utils';
import { getStatusInfo } from '../shared/utils/discordPresence';
import { showUserDialog } from '../coordinators/userCoordinator';
import { useCurrentInstanceStore } from '../stores/currentInstance';

import { copyText, relayedAct, toneOf, wordsOf } from './notificationDetails';
import { textOf } from './notificationStack';
import { useRooms } from './useRooms';

/**
 * @typedef {import('./notificationDetails').Said & {
 *     tone: import('./notificationDetails').Tone;
 *     picture: string;
 *     icon: 'send' | null;
 *     progress: number | null;
 *     actions: { name: string; run: () => void }[];
 *     boop?: any;
 *     reply?: { name: string; run: () => void };
 * }} Details
 */

export function useNotificationDetails() {
    const { t } = useI18n();
    const { describeRoom } = useRooms();
    const userStore = useUserStore();
    const notificationStore = useNotificationStore();
    const currentInstanceStore = useCurrentInstanceStore();
    const toolsStore = useToolsStore();

    const openRule = () => ({
        name: t('new_ui.popups.open_settings'),
        run: () => toolsStore.openDialog('autoChangeStatus')
    });

    /** The user's own instance, while their game runs. */
    function whereYouAre() {
        const snapshot = currentInstanceStore.snapshot;
        if (!snapshot?.gameRunning || !snapshot.location) {
            return null;
        }
        const room = describeRoom(snapshot.location);
        const people = snapshot.players.filter((player) => !player.leftTime).length;
        return {
            line: [snapshot.worldName || room.worldName, people && t('new_ui.popups.people', { count: people }, people)]
                .filter(Boolean)
                .join(', '),
            fact: { name: t('new_ui.popups.fact.instance'), value: room.accessType }
        };
    }

    /** Where the user was when a toast arrived: they may have moved on while its card is read or waits. */
    const placeOf = new WeakMap();

    /** @param {any} toast One that has just arrived */
    function remember(toast) {
        if (!placeOf.has(toast) && relayedAct(textOf(toast.title))) {
            placeOf.set(toast, whereYouAre());
        }
    }

    /** @param {string} name */
    function person(name) {
        return findUserByDisplayName(userStore.cachedUsers, name, userStore.cachedUserIdsByDisplayName);
    }

    /** @param {string} name Whose newest request to read: the table holds stored rows newest first, then live ones */
    function requestMessageOf(name) {
        let request = null;
        for (const notice of notificationStore.notificationTable.data) {
            if (
                notice.type === 'requestInvite' &&
                notice.senderUsername === name &&
                (!request || Date.parse(notice.created_at) > Date.parse(request.created_at))
            ) {
                request = notice;
            }
        }
        return request?.details?.requestMessage ?? '';
    }

    /**
     * @param {{ kind: string; subject: string }} act
     * @param {ReturnType<typeof whereYouAre>} where
     * @returns {Partial<Details>}
     */
    function describeAct({ kind, subject }, where) {
        if (kind === 'autoStatus') {
            return {
                title: t('new_ui.popups.auto_status.title', { status: getStatusInfo(subject, false, t).statusName }),
                line: t('new_ui.popups.auto_status.line'),
                facts: where ? [{ name: t('new_ui.popups.fact.world'), value: where.line }, where.fact] : [],
                actions: [openRule()]
            };
        }
        const user = person(subject);
        const profile = user ? [{ name: t('new_ui.popups.open_profile'), run: () => showUserDialog(user.id) }] : [];
        const picture = user ? userImage(user, true) : '';
        if (kind === 'autoDecline') {
            return {
                title: t('new_ui.popups.auto_decline.title'),
                line: t('new_ui.popups.auto_decline.line', { name: subject }),
                picture,
                actions: profile
            };
        }
        const message = requestMessageOf(subject);
        const onList = isTempAutoAcceptSender(user?.id);
        return {
            title: t('new_ui.popups.auto_invite.title', { name: subject }),
            line: where?.line ?? t('new_ui.popups.auto_invite.line'),
            facts: [
                ...(message ? [{ name: t('new_ui.popups.fact.asked'), value: message }] : []),
                {
                    name: t('new_ui.popups.fact.sent_by'),
                    value: t(onList ? 'new_ui.popups.auto_invite.list' : 'new_ui.popups.auto_invite.rule')
                },
                ...(where ? [where.fact] : [])
            ],
            picture,
            icon: 'send',
            actions: [
                ...profile,
                onList
                    ? { name: t('new_ui.popups.stop_auto_accept'), run: () => setTempAutoAcceptEnabled(false) }
                    : openRule()
            ]
        };
    }

    /**
     * A friend's boop, which `components/BoopStage.vue` raised. The answer goes through VRChat's own boop dialog.
     *
     * @param {any} boop The notification
     * @returns {Partial<Details>}
     */
    function describeBoop(boop) {
        const { senderUserId } = boop;
        const user = userStore.cachedUsers.get(senderUserId);
        return {
            boop,
            picture: user ? userImage(user, true) : '',
            actions: [{ name: t('new_ui.popups.open_profile'), run: () => showUserDialog(senderUserId) }],
            ...(userStore.currentUser?.isBoopingEnabled && {
                reply: { name: t('new_ui.boops.back'), run: () => userStore.showSendBoopDialog(senderUserId) }
            })
        };
    }

    /**
     * A change the server has not answered yet (`client-web/shims/link-actions.ts`).
     *
     * @param {{ waiting: number; attempt: number; waitedMs: number; limitMs: number }} saving
     * @returns {Partial<Details>}
     */
    function describeSaving({ waiting, attempt, waitedMs, limitMs }) {
        return {
            title:
                waiting > 1
                    ? t('new_ui.popups.saving.title_many', { count: waiting })
                    : t('new_ui.popups.saving.title'),
            line: t('new_ui.popups.saving.line', { attempt }),
            facts: [
                {
                    name: t('new_ui.popups.fact.waited'),
                    value: t('new_ui.popups.saving.waited', {
                        count: Math.round(waitedMs / 1000),
                        limit: Math.round(limitMs / 1000)
                    })
                }
            ],
            progress: Math.min(1, waitedMs / limitMs)
        };
    }

    /**
     * @param {import('./notificationStack').StackCard} card
     * @returns {Details}
     */
    function describe(card) {
        const { toast } = card;
        const tone = toneOf(toast.type);
        const title = textOf(toast.title);
        const details = { ...wordsOf(tone, title, textOf(toast.description)), picture: '', icon: null, progress: null };
        const canCopy = title !== '' && (tone === 'error' || tone === 'warning');
        const act = relayedAct(title);
        const said = {
            tone,
            actions: [],
            ...details,
            ...(act ? describeAct(act, placeOf.get(toast) ?? null) : {}),
            ...(tone === 'loading' && toast.saving ? describeSaving(toast.saving) : {}),
            ...(toast.boop ? describeBoop(toast.boop) : {})
        };
        if (tone !== 'loading' && (canCopy || said.facts.length > 0 || card.ids.length > 1)) {
            const time = formatDateFilter(new Date(card.firstAt).toJSON(), 'time');
            said.facts = [
                ...said.facts,
                card.ids.length > 1
                    ? {
                          name: t('new_ui.popups.fact.times'),
                          value: t('new_ui.popups.fact.times_since', { count: card.ids.length, time })
                      }
                    : { name: t('new_ui.popups.fact.time'), value: time }
            ];
        }
        if (canCopy) {
            said.actions = [
                ...said.actions,
                {
                    name: t('new_ui.popups.copy'),
                    run: () => copyToClipboard(copyText(said), t('new_ui.popups.copied'))
                }
            ];
        }
        return said;
    }

    return { describe, remember };
}

<template>
    <div v-if="shown" class="boop-stage" aria-hidden="true">
        <span ref="ring" class="boop-stage__ring" :style="ringStyle" />
        <span ref="flyer" class="boop-stage__flyer">
            <BoopEmoji :emoji="shown.emoji" :size="shown.size" />
        </span>
    </div>
</template>

<script setup>
    /**
     * Plays a boop over the page: its emoji flies out of the sender's picture in the friends panel, boops the middle of
     * the page and becomes the picture of a card that says who it was. Played from a notification, it flies out of the
     * button and back. Nothing here can be clicked, so it is never in the way.
     */
    import { nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
    import { toast } from 'vue-sonner';
    import { useI18n } from 'vue-i18n';

    import { endPlay, inFlight, playing, receiveBoop } from '../boops';
    import { flight, middleOf, placed, squash } from '../boopMoves';
    import { NO_EMOJI, runTimeOf } from '../boopEmoji';
    import { useNotificationStore, useUserStore } from '../../stores';
    import { isResyncing } from '../../shared/utils/resyncState';
    import { useBoopEmoji } from '../useBoopEmoji';

    import BoopEmoji from './BoopEmoji.vue';

    const FLY_IN_MS = 520;
    const SQUASH_MS = 430;
    const FLY_OUT_MS = 400;
    /** How long it stays in the middle at least and at most, to show an animated emoji once through. */
    const HOLD_MS = 550;
    const HOLD_MAX_MS = 2500;
    /** A card's own entrance, before anything can land on it. */
    const CARD_MS = 200;
    const CARD_STAYS_MS = 8000;
    const LOAD_LIMIT_MS = 4000;

    const { t } = useI18n();
    const notificationStore = useNotificationStore();
    const userStore = useUserStore();
    const emojiOfBoop = useBoopEmoji();

    const shown = shallowRef(/** @type {{ emoji: any; size: number } | null} */ (null));
    const flyer = ref(/** @type {HTMLElement | null} */ (null));
    const ring = ref(/** @type {HTMLElement | null} */ (null));
    const ringStyle = ref({});

    const cardId = (senderId) => `boop:${senderId}`;
    const cardOf = (senderId) => toast.getToasts().find(({ id }) => id === cardId(senderId));

    /** One card per sender, which counts. */
    function showCard(notification) {
        const { senderUserId, senderUsername } = notification;
        const boops = (/** @type {any} */ (cardOf(senderUserId))?.boops ?? 0) + 1;
        toast(
            senderUsername,
            /** @type {any} */ ({
                id: cardId(senderUserId),
                description: t('new_ui.notifications.sentences.boop'),
                duration: CARD_STAYS_MS,
                boop: notification,
                boops
            })
        );
    }

    // Only what comes in through the store's action is news. The lists it reads for itself never pass here.
    const stopListening = notificationStore.$onAction(({ name, args, after }) => {
        if (name !== 'handleNotificationV2') {
            return;
        }
        after(() => {
            const id = args[0]?.json?.id;
            const notification = id && notificationStore.notificationTable.data.findLast((other) => other.id === id);
            if (notification) {
                receiveBoop(notification, {
                    // What a reconnect catches up on is not news either.
                    isQuiet: userStore.currentUser.status === 'busy' || isResyncing(),
                    showCard,
                    hasCard: (senderId) => Boolean(cardOf(senderId))
                });
            }
        });
    });

    /** Plays whose card has been shown. */
    const carded = new WeakSet();

    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    /** Resolves at the end of the move, or at once where there is none to make. */
    async function move(element, keyframes, options) {
        try {
            await element?.animate?.(keyframes, { fill: 'forwards', ...options }).finished;
        } catch {
            // Taken off the page meanwhile.
        }
    }

    /** Its picture, ready to draw: half a sheet must not fly. */
    async function loaded(notification) {
        const emoji = await emojiOfBoop(notification);
        if (!emoji.url) {
            return emoji;
        }
        const picture = new Image();
        picture.src = emoji.url;
        return picture.decode().then(
            () => emoji,
            () => NO_EMOJI
        );
    }

    /** Where it comes from: the button, or the sender's picture if the friends panel shows it. */
    function startOf({ notification, from }) {
        if (from) {
            return middleOf(from);
        }
        const row = document.querySelector(`[data-friend="${CSS.escape(notification.senderUserId ?? '')}"]`);
        const picture = row?.querySelector('[data-slot="avatar"]') ?? row;
        if (!picture) {
            return null;
        }
        const place = middleOf(picture);
        const isInView =
            place.size > 0 && document.elementFromPoint(place.x, place.y)?.closest('[data-friend]') === row;
        if (!isInView) {
            return null;
        }
        picture.animate?.(
            ['none', 'translateX(-9px) rotate(-7deg)', 'translateX(3px) rotate(3deg)', 'none'].map((transform) => ({
                transform
            })),
            { duration: 380, easing: 'ease-out' }
        );
        return place;
    }

    async function perform(play) {
        const { notification, from } = play;
        const isCurrent = () => playing.value === play;
        const emoji = await Promise.race([loaded(notification), wait(LOAD_LIMIT_MS).then(() => NO_EMOJI)]);
        if (!isCurrent()) {
            return;
        }
        const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (isCalm && !from) {
            showCard(notification);
            carded.add(play);
            return;
        }

        const size = Math.round(Math.min(200, window.innerWidth * 0.45, window.innerHeight * 0.45));
        const middle = { x: window.innerWidth / 2, y: window.innerHeight * 0.4 };
        shown.value = { emoji, size };
        ringStyle.value = {
            width: `${size}px`,
            height: `${size}px`,
            left: `${middle.x - size / 2}px`,
            top: `${middle.y - size / 2}px`
        };
        await nextTick();
        const hold = Math.min(HOLD_MAX_MS, Math.max(HOLD_MS, runTimeOf(emoji) - SQUASH_MS));

        if (isCalm) {
            await move(
                flyer.value,
                [0, 1].map((opacity) => ({ opacity, transform: placed(middle, size, 1) })),
                {
                    duration: 200
                }
            );
            await wait(1500);
            return;
        }

        const start = startOf(play);
        await move(
            flyer.value,
            start
                ? flight(start, middle, {
                      bend: { x: 0, y: -Math.min(170, middle.y / 2) },
                      scaleFrom: start.size / size,
                      scaleTo: 1,
                      size
                  })
                : [0.4, 1].map((scale, opacity) => ({ opacity, transform: placed(middle, size, scale) })),
            { duration: start ? FLY_IN_MS : FLY_IN_MS / 2 }
        );
        if (!isCurrent()) {
            return;
        }
        move(
            ring.value,
            [
                { opacity: 0.9, transform: 'scale(0.8)' },
                { opacity: 0, transform: 'scale(2)' }
            ],
            { duration: 520, easing: 'ease-out' }
        );
        await move(flyer.value, squash(middle, size), { duration: SQUASH_MS, easing: 'ease-out' });
        await wait(hold);
        if (!isCurrent()) {
            return;
        }

        let end = from?.isConnected ? middleOf(from) : null;
        if (!from) {
            inFlight.add(notification.id);
            showCard(notification);
            carded.add(play);
            await wait(CARD_MS);
            if (!isCurrent()) {
                return;
            }
            const slot = document.querySelector(`[data-boop-slot="${CSS.escape(notification.id)}"]`);
            end = slot && middleOf(slot);
        }
        await move(
            flyer.value,
            end
                ? flight(middle, end, { bend: { x: -40, y: 30 }, scaleFrom: 1, scaleTo: end.size / size, size })
                : [1, 0].map((opacity) => ({ opacity, transform: placed(middle, size, 1) })),
            { duration: FLY_OUT_MS, easing: 'ease-in' }
        );
    }

    watch(playing, async (play) => {
        shown.value = null;
        if (!play) {
            return;
        }
        try {
            await perform(play);
        } finally {
            inFlight.delete(play.notification.id);
            if (!play.from && !carded.has(play)) {
                // Another took its place before its card was up.
                showCard(play.notification);
            }
            endPlay(play);
        }
    });

    onBeforeUnmount(() => {
        stopListening();
        playing.value = null;
    });
</script>

<style scoped>
    /* Over everything, dialogs and the pop-up notifications included. */
    .boop-stage {
        position: fixed;
        inset: 0;
        z-index: 1000000000;
        overflow: hidden;
        pointer-events: none;
    }

    .boop-stage__flyer,
    .boop-stage__ring {
        position: absolute;
        opacity: 0;
    }

    .boop-stage__flyer {
        top: 0;
        left: 0;
    }

    .boop-stage__ring {
        border: 4px solid var(--foreground);
        border-radius: 50%;
    }
</style>

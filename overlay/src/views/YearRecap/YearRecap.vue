<template>
    <YearRecapOpening v-if="opening" v-bind="opening" @close="stopPlaying" @retry="playYear(opening.year)" />
    <YearRecapPlayer
        v-if="playing"
        :key="playing.year"
        v-bind="playing"
        :is-awaited="!!opening"
        @shown="onShown"
        @opened="stopOpening"
        @close="stopPlaying" />
</template>

<script setup>
    /** Part of the main layout, so it exists while someone is signed in. The player is loaded when a recap opens. */
    import { defineAsyncComponent, onErrorCaptured, onMounted, onUnmounted, watch } from 'vue';

    import { useGameStore } from '../../stores';
    import { watchState } from '../../services/watchState';
    import {
        failOpening,
        loadPlayer,
        markShown,
        noteClick,
        offerYear,
        opening,
        playing,
        playYear,
        stopOpening,
        stopPlaying
    } from './yearRecapState';

    import YearRecapOpening from './YearRecapOpening.vue';

    /** After sign-in, for the page to be there first. */
    const SETTLE_MS = 2500;
    /** For what no event tells of: midnight, and a read that failed a while ago. */
    const CHECK_MS = 60_000;

    const YearRecapPlayer = defineAsyncComponent(() =>
        loadPlayer().catch((err) => {
            failOpening();
            throw err;
        })
    );
    const gameStore = useGameStore();

    // While the year is read, not after it. If this fails, it is tried again, and reported, when there is a year to play.
    watch(opening, (now) => {
        if (now && !now.problem) {
            loadPlayer().catch(() => {});
        }
    });

    let isShown = false;
    watch(playing, () => (isShown = false), { flush: 'sync' });
    function onShown() {
        isShown = true;
        void markShown(playing.value.year);
    }
    // A player that breaks before it can be seen would leave the app covered by nothing.
    onErrorCaptured(() => {
        if (playing.value && !isShown) {
            failOpening();
        }
    });

    let timer;
    let checks;
    function offerSoon() {
        clearTimeout(timer);
        const asked = setTimeout(async () => {
            if ((await offerYear()) && timer === asked) {
                offerSoon();
            }
        }, SETTLE_MS);
        timer = asked;
    }

    // VRCX is often left running over new year: looking at it again counts as opening it.
    watch(() => [watchState.isFriendsLoaded, gameStore.isGameRunning], offerSoon);
    function onClick() {
        if (gameStore.isGameRunning) {
            noteClick();
            offerSoon();
        }
    }
    onMounted(() => {
        offerSoon();
        checks = setInterval(offerSoon, CHECK_MS);
        window.addEventListener('focus', offerSoon);
        window.addEventListener('pointerdown', onClick, true);
    });
    onUnmounted(() => {
        clearTimeout(timer);
        timer = undefined;
        clearInterval(checks);
        window.removeEventListener('focus', offerSoon);
        window.removeEventListener('pointerdown', onClick, true);
        stopPlaying();
    });
</script>

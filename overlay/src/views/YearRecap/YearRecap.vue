<template>
    <YearRecapOpening v-if="opening" v-bind="opening" @close="stopPlaying" @retry="playYear(opening.year)" />
    <YearRecapPlayer
        v-if="playing"
        :key="playing.year"
        v-bind="playing"
        :is-awaited="!!opening"
        @opened="stopOpening"
        @close="stopPlaying" />
</template>

<script setup>
    /** Part of the main layout, so it exists while someone is signed in. The player is loaded when a recap opens. */
    import { defineAsyncComponent, onMounted, onUnmounted, watch } from 'vue';

    import { useGameStore } from '../../stores';
    import { watchState } from '../../services/watchState';
    import { failOpening, offerYear, opening, playing, playYear, stopOpening, stopPlaying } from './yearRecapState';

    import YearRecapOpening from './YearRecapOpening.vue';

    /** After sign-in, for the page to be there first. */
    const SETTLE_MS = 2500;

    const YearRecapPlayer = defineAsyncComponent(() =>
        import('./YearRecapPlayer.vue').catch((err) => {
            failOpening();
            throw err;
        })
    );
    const gameStore = useGameStore();

    let timer;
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
    onMounted(() => {
        offerSoon();
        window.addEventListener('focus', offerSoon);
    });
    onUnmounted(() => {
        clearTimeout(timer);
        timer = undefined;
        window.removeEventListener('focus', offerSoon);
        stopPlaying();
    });
</script>

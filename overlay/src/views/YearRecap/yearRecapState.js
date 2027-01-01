/**
 * Opens and closes the year recap. Settings plays the last finished year whenever asked; by itself it opens once per
 * new year, on the first of the account's devices that is looked at, and counts as shown only once it is on the screen.
 */
import { shallowRef } from 'vue';
import { toast } from 'vue-sonner';

import { getRecap } from '../../services/recap.js';
import { createOptimisticSetting } from '../../shared/utils/optimisticSetting';
import { useGameStore } from '../../stores';
import configRepository from '../../services/config';
import { i18n } from '../../plugins/i18n';
import { watchState } from '../../services/watchState';
import { ENABLED_KEY, finishedYear, hasYear, isSeason, SEEN_KEY, yearRange } from './yearRecap';

/** How long to leave the database alone after a year with nothing in it. */
const EMPTY_RETRY_MS = 30 * 60 * 1000;
/** And after a failure, which may be a server that was restarting. */
const FAILED_RETRY_MS = 5 * 60 * 1000;
/** A read that takes longer says that it is going on. */
const QUIET_MS = 1000;
/** While VRChat runs, a click in VRCX says for this long that it is VRCX the person is looking at. */
const CLICK_MS = 15 * 1000;
/** How often it may open by itself without ever getting onto the screen, so a crash is not met at every start. */
const MAX_TRIES = 3;
/** This device's tries, as `year:count`: one that cannot show it must not use it up for the others. */
const TRIES_KEY = 'VRCXHeadless_yearRecapTries';

/**
 * @typedef {{ year: number; days: number[]; recap: import('../../services/recap.js').Recap }} PlayedYear `days` are its
 *   midnights
 */

/** @type {import('vue').ShallowRef<PlayedYear | null>} What is playing */
export const playing = shallowRef(null);

/**
 * The getting-ready screen: up from the press on Play until the player has opened, or saying why it cannot.
 *
 * @type {import('vue').ShallowRef<{ year: number; problem: '' | 'empty' | 'failed' } | null>}
 */
export const opening = shallowRef(null);

export const loadPlayer = () => import('./YearRecapPlayer.vue');

/** @returns {Promise<PlayedYear | null>} Nothing when VRCX recorded nothing that year */
async function load(year) {
    const range = yearRange(year);
    const recap = await getRecap(range);
    return hasYear(recap) ? { year, days: range.days, recap } : null;
}

/** Shows the getting-ready screen at once, and plays the year when it has been read. */
export async function playYear(year = finishedYear(new Date())) {
    const asked = { year, problem: /** @type {const} */ ('') };
    opening.value = asked;
    /** @type {'empty' | 'failed'} */
    let problem = 'empty';
    let played = null;
    try {
        played = await load(year);
    } catch (err) {
        console.error('Year recap: could not load the year', err);
        problem = 'failed';
    }
    // Closed, signed out or asked again while it was loading.
    if (opening.value !== asked) {
        return;
    }
    if (played) {
        playing.value = played;
    } else {
        opening.value = { year, problem };
    }
}

export function stopOpening() {
    opening.value = null;
}

/** The player could not be loaded, or broke before it was on the screen. */
export function failOpening() {
    playing.value = null;
    retryAt = Date.now() + FAILED_RETRY_MS;
    if (opening.value) {
        opening.value = { year: opening.value.year, problem: 'failed' };
    }
}

/** It was closed, or the person signed out: what was read for them is let go. */
export function stopPlaying() {
    playing.value = null;
    ready = null;
    reading++;
    stopOpening();
}

export const isOfferEnabled = () => configRepository.getBool(ENABLED_KEY, true);

/** @param {(value: boolean) => void} show Shows the switch's position, the stored one again when a write fails */
export function createOfferSwitch(show) {
    return createOptimisticSetting({
        name: 'the year recap switch',
        show,
        write: (value) => configRepository.setBool(ENABLED_KEY, value),
        readStored: isOfferEnabled
    });
}

const isDialogOpen = () =>
    !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]');

let clickedAt = -Infinity;
export function noteClick() {
    clickedAt = Date.now();
}

/** Whether the person is looking at VRCX. In VR its window can have the focus unseen, so in VRChat it takes a click. */
function isGoodMoment() {
    return (
        watchState.isLoggedIn &&
        watchState.isFriendsLoaded &&
        !playing.value &&
        !opening.value &&
        !document.hidden &&
        document.hasFocus() &&
        (!useGameStore().isGameRunning || Date.now() - clickedAt < CLICK_MS)
    );
}

let isOffering = false;
let retryAt = 0;
/** The last year known to have been shown, or given up on: nothing more to ask the settings. */
let settledYear = 0;
/** @type {PlayedYear | null} A year that was read when the moment had passed, kept for the next one */
let ready = null;
/** Goes up when what is being read is no longer wanted. */
let reading = 0;

/**
 * Says that the year is being prepared, as nobody asked for what is about to open.
 *
 * @returns {() => void} Call when it has been read, or could not be
 */
function showPreparing(year) {
    /** @type {string | number | undefined} */
    let id;
    const timer = setTimeout(() => {
        const t = i18n.global.t;
        id = toast.loading(t('year_recap.preparing', { year }), { description: t('year_recap.preparing_detail') });
    }, QUIET_MS);
    return () => {
        clearTimeout(timer);
        if (id !== undefined) {
            toast.dismiss(id);
        }
    };
}

/** Notes that the recap is on the screen, whoever opened it, so that it does not open by itself after that. */
export async function markShown(year) {
    settledYear = year;
    try {
        if ((await configRepository.getInt(SEEN_KEY, 0)) < year) {
            await configRepository.setInt(SEEN_KEY, year);
        }
    } catch (err) {
        console.error('Year recap: could not save that it was shown', err);
    }
}

async function isWanted(year) {
    if ((await configRepository.getInt(SEEN_KEY, 0)) >= year) {
        settledYear = year;
        return false;
    }
    return isOfferEnabled();
}

/** @returns {boolean} Whether this device may try once more */
function countTry(year) {
    try {
        const [triedYear, count] = (localStorage.getItem(TRIES_KEY) ?? '').split(':').map(Number);
        const tries = triedYear === year ? count : 0;
        if (tries >= MAX_TRIES) {
            return false;
        }
        localStorage.setItem(TRIES_KEY, `${year}:${tries + 1}`);
    } catch {
        // Storage blocked or full: tries are not counted.
    }
    return true;
}

/**
 * Opens the recap if a new year has begun and nobody has been shown it. Cheap enough to call every minute.
 *
 * @returns {Promise<boolean>} Whether only an open dialog is in the way: nothing tells when it closes, so ask again
 */
export async function offerYear() {
    const now = new Date();
    const year = finishedYear(now);
    if (isOffering || !isSeason(now) || settledYear >= year || now.getTime() < retryAt || !isGoodMoment()) {
        return false;
    }
    if (isDialogOpen()) {
        return true;
    }
    isOffering = true;
    try {
        if (!(await isWanted(year))) {
            return false;
        }
        if (ready?.year !== year) {
            const asked = reading;
            // With the player, so one that cannot be loaded is found before anything opens.
            const hidePreparing = showPreparing(year);
            const [played] = await Promise.all([load(year), loadPlayer()]).finally(hidePreparing);
            if (asked !== reading) {
                return false;
            }
            if (!played) {
                retryAt = Date.now() + EMPTY_RETRY_MS;
                return false;
            }
            ready = played;
        }
        // Reading a year takes a moment: another device may have shown it, or something else have come up here. What can
        // change on this device is checked last, with nothing to wait for before it opens.
        if (!(await isWanted(year)) || !ready || !isGoodMoment()) {
            return false;
        }
        if (isDialogOpen()) {
            return true;
        }
        if (!countTry(year)) {
            settledYear = year;
            return false;
        }
        playing.value = ready;
    } catch (err) {
        console.error('Year recap: could not offer it', err);
        retryAt = Date.now() + FAILED_RETRY_MS;
    } finally {
        isOffering = false;
    }
    return false;
}

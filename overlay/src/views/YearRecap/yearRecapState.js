/**
 * Opens and closes the year recap. Settings plays the last finished year whenever asked; by itself it opens once per
 * new year, on the first of the account's devices that is looked at.
 */
import { shallowRef } from 'vue';

import { getRecap } from '../../services/recap.js';
import { createOptimisticSetting } from '../../shared/utils/optimisticSetting';
import { useGameStore } from '../../stores';
import configRepository from '../../services/config';
import { watchState } from '../../services/watchState';
import { ENABLED_KEY, finishedYear, hasYear, isSeason, SEEN_KEY, yearRange } from './yearRecap';

/** How long to leave the database alone after a year with nothing in it, or a failure. */
const RETRY_MS = 30 * 60 * 1000;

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

/** The player could not be loaded. */
export function failOpening() {
    playing.value = null;
    if (opening.value) {
        opening.value = { year: opening.value.year, problem: 'failed' };
    }
}

export function stopPlaying() {
    playing.value = null;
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

/** Whether the person is looking at VRCX, and not in VRChat. */
function isGoodMoment() {
    return (
        watchState.isLoggedIn &&
        watchState.isFriendsLoaded &&
        !playing.value &&
        !opening.value &&
        !document.hidden &&
        document.hasFocus() &&
        !useGameStore().isGameRunning
    );
}

let isOffering = false;
let retryAt = 0;

/**
 * Opens the recap if a new year has begun and nobody has been shown it. Cheap enough to call whenever VRCX is focused.
 *
 * @returns {Promise<boolean>} Whether only an open dialog is in the way: nothing tells when it closes, so ask again
 */
export async function offerYear() {
    const now = new Date();
    if (isOffering || !isSeason(now) || now.getTime() < retryAt || !isGoodMoment()) {
        return false;
    }
    if (isDialogOpen()) {
        return true;
    }
    isOffering = true;
    try {
        const year = finishedYear(now);
        const isWanted = async () => (await isOfferEnabled()) && (await configRepository.getInt(SEEN_KEY, 0)) < year;
        if (!(await isWanted())) {
            return false;
        }
        const played = await load(year);
        if (!played) {
            retryAt = now.getTime() + RETRY_MS;
            return false;
        }
        // Reading a year takes a moment: another device may have shown it, or something else have come up here. What can
        // change on this device is checked last, with nothing to wait for before it opens.
        if (!(await isWanted()) || !isGoodMoment()) {
            return false;
        }
        if (isDialogOpen()) {
            return true;
        }
        playing.value = played;
        // Not once it has played, so one that fails to is not in the way at every start.
        await configRepository.setInt(SEEN_KEY, year);
    } catch (err) {
        console.error('Year recap: could not offer it', err);
        retryAt = now.getTime() + RETRY_MS;
    } finally {
        isOffering = false;
    }
    return false;
}

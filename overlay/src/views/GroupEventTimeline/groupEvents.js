/**
 * The calendar events of your groups, a month at a time as VRChat gives them. A month is asked for when a day of it is
 * shown, and again only when it is shown after a few minutes. Until then, and while other months are shown, what it had
 * is kept, so a search finds it.
 */
import { ref } from 'vue';

import { groupRequest } from '../../api';
import { processBulk } from '../../services/request';
import { useGroupStore, useUserStore } from '../../stores';
import { midnightAfter } from './timelineLayout';

const ASK_AGAIN_AFTER_MS = 5 * 60_000;
const PAGE_SIZE = 100;

const REQUESTS = {
    groups: (params) => groupRequest.getGroupCalendars(params),
    following: (params) => groupRequest.getFollowingGroupCalendars(params),
    featured: (params) => groupRequest.getFeaturedGroupCalendars(params)
};

/**
 * `isOutdated` once a newer request for it failed: it is asked for again, and shown if that fails too.
 *
 * @type {Map<string, { askedAt: number; source: string; events: Promise<any[]>; isOutdated?: boolean }>}
 */
const months = new Map();

/**
 * @param {{ from: Date; to: Date }} range
 * @returns {string[]} Its months, as `2026-12`. A day more on each side: VRChat's months do not start at this device's
 *   midnight, and an event from the evening before may still be on.
 */
export function monthsOf({ from, to }) {
    const last = midnightAfter(to, 1);
    const names = [];
    const start = midnightAfter(from, -1);
    for (
        let month = new Date(start.getFullYear(), start.getMonth(), 1);
        month < last;
        month = new Date(month.getFullYear(), month.getMonth() + 1, 1)
    ) {
        names.push(`${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`);
    }
    return names;
}

async function requestMonth(source, month) {
    const { applyGroupEvent } = useGroupStore();
    const events = [];
    let isComplete = false;
    await processBulk({
        fn: REQUESTS[source],
        N: -1,
        // The middle of the month is in it in every time zone.
        params: { n: PAGE_SIZE, offset: 0, date: `${month}-15T00:00:00Z` },
        handle: ({ results }) => events.push(...results.map((event) => applyGroupEvent(event))),
        done: (success) => {
            isComplete = success;
        }
    });
    if (!isComplete) {
        throw new Error(`Could not load the ${source} events of ${month}`);
    }
    return events;
}

/** Another account, or an event created or edited here, makes everything kept out of date. */
const keyStart = () => `${useUserStore().currentUser.id}:${useGroupStore().groupEventRevision}:`;

/**
 * @returns {{ key: string; events: Promise<any[]>; earlier?: Promise<any[]> }} `earlier` is what to show if `events`
 *   fails
 */
function getMonth(source, month, isForced) {
    const key = `${keyStart()}${source}:${month}`;
    const kept = months.get(key);
    if (kept && !isForced && !kept.isOutdated && kept.askedAt >= Date.now() - ASK_AGAIN_AFTER_MS) {
        return { key, events: kept.events };
    }
    const entry = { askedAt: Date.now(), source, events: requestMonth(source, month) };
    months.set(key, entry);
    entry.events.catch(() => {
        if (months.get(key) !== entry) {
            return;
        }
        if (kept) {
            months.set(key, { ...kept, isOutdated: true });
        } else {
            months.delete(key);
        }
    });
    return { key, events: entry.events, earlier: kept?.events };
}

/** What a request has given, or nothing while it is still going on or when it failed. */
const answerSoFar = (events) => Promise.race([events, Promise.resolve([])]).catch(() => []);

/**
 * @param {{ from: Date; to: Date }} range
 * @param {{ withFeatured?: boolean; isForced?: boolean }} [options] `isForced` asks VRChat again for what is kept
 * @returns {Promise<{ events: any[]; followedIds: Set<string>; hasFailed: boolean }>} Every event of the range's
 *   months and of those loaded before, once each. With `hasFailed` some of the range's are missing or from an earlier
 *   answer.
 */
export async function loadGroupEvents(range, { withFeatured = false, isForced = false } = {}) {
    const start = keyStart();
    for (const key of months.keys()) {
        if (!key.startsWith(start)) {
            months.delete(key);
        }
    }
    const sources = withFeatured ? ['groups', 'following', 'featured'] : ['groups', 'following'];
    const asked = sources.flatMap((source) =>
        monthsOf(range).map((month) => ({ source, ...getMonth(source, month, isForced) }))
    );
    let hasFailed = false;
    const answers = await Promise.all(
        asked.map(({ events, earlier = [] }) =>
            events
                .catch(async () => {
                    hasFailed = true;
                    return await earlier;
                })
                .catch(() => [])
        )
    );
    const byId = new Map();
    const followedIds = new Set();
    const add = (source, events) => {
        for (const event of events) {
            if (!byId.has(event.id)) {
                byId.set(event.id, event);
            }
            if (source === 'following') {
                followedIds.add(event.id);
            }
        }
    };
    answers.forEach((answer, index) => add(asked[index].source, answer));

    // An event of two months is as the newer answer has it.
    const inRange = new Set(byId.keys());
    const askedKeys = new Set(asked.map(({ key }) => key));
    const others = [...months].filter(
        ([key, { source }]) => key.startsWith(start) && !askedKeys.has(key) && sources.includes(source)
    );
    const otherAnswers = await Promise.all(others.map(([, { events }]) => answerSoFar(events)));
    otherAnswers.forEach((answer, index) =>
        add(
            others[index][1].source,
            answer.filter(({ id }) => !inRange.has(id))
        )
    );
    return {
        events: [...byId.values()],
        followedIds,
        hasFailed
    };
}

/**
 * Follows an event or stops following it, and keeps what is stored here in step.
 *
 * @param {any} event
 * @param {boolean} isFollowing
 */
export async function setFollowing(event, isFollowing) {
    await groupRequest.followGroupEvent({ groupId: event.ownerId, eventId: event.id, isFollowing });
    keepFollowing(event, isFollowing);
}

/** Goes up when an event was followed, or not any more, from another place in the app. */
export const followedElsewhere = ref(0);

/**
 * For the event cards of the group dialog and the Group Calendar, which ask VRChat themselves.
 *
 * @param {any} event
 * @param {boolean} isFollowing
 */
export function noteFollowing(event, isFollowing) {
    keepFollowing(event, isFollowing);
    followedElsewhere.value++;
}

function keepFollowing(event, isFollowing) {
    for (const entry of months.values()) {
        if (entry.source === 'following') {
            entry.events = entry.events.then((events) => {
                const others = events.filter(({ id }) => id !== event.id);
                return isFollowing ? [...others, event] : others;
            });
            // A month that failed is told to whoever asked for it.
            entry.events.catch(() => {});
        }
    }
}

/** For tests: forgets every month. */
export function forgetGroupEvents() {
    months.clear();
}

/**
 * Fork-owned: what the "While you were away" card shows of a summary (components/AwayCard.vue): the folded line, the
 * rows, and groups in place of rows when there are many.
 *
 * @typedef {import('../services/awaySummary').AwayItem} AwayItem
 *
 * @typedef {import('../services/awaySummary').AwayCard} AwayCard
 *
 * @typedef {'request' | 'friend' | 'unfriend' | 'name' | 'invite'} AwayGroupKind
 */

/** The groups in order, each with the page that lists all of it. Asking to join counts as an invite. */
const GROUPS = [
    { kind: 'request', page: 'notification' },
    { kind: 'friend', page: 'friend-log' },
    { kind: 'unfriend', page: 'friend-log' },
    { kind: 'name', page: 'friend-log' },
    { kind: 'invite', page: 'notification' }
];

/** More entries than this are grouped. */
export const FLAT_ROWS = 6;
/** Rows of an open group, and the most favourites above the groups. */
export const GROUP_ROWS = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

/** @param {AwayItem} item */
const groupOf = (item) => (item.kind === 'join' ? 'invite' : item.kind);
/** @param {string} kind */
const placeOf = (kind) => GROUPS.findIndex((group) => group.kind === kind);

/** @param {AwayCard} card */
export function countAll(card) {
    return Object.values(card.counts).reduce((sum, count) => sum + count, 0);
}

/**
 * @param {AwayCard} card
 * @returns {{
 *     rows: AwayItem[];
 *     groups: { kind: AwayGroupKind; page: string; count: number; rows: AwayItem[] }[];
 * }}
 *   Favourites first; the rest in groups when there are more than {@link FLAT_ROWS} in all
 */
export function layoutAway(card) {
    const favorites = card.items.filter((item) => item.favorite);
    const others = card.items.filter((item) => !item.favorite);
    if (countAll(card) <= FLAT_ROWS) {
        // The server sorts them by time, which stays the order within a kind.
        others.sort((a, b) => placeOf(groupOf(a)) - placeOf(groupOf(b)));
        return { rows: [...favorites, ...others], groups: [] };
    }
    const rows = favorites.slice(0, GROUP_ROWS);
    const rest = [...favorites.slice(GROUP_ROWS), ...others];
    const groups = GROUPS.map(({ kind, page }) => {
        const isOfGroup = (item) => groupOf(item) === kind;
        const total = (card.counts[kind] ?? 0) + (kind === 'invite' ? (card.counts.join ?? 0) : 0);
        return {
            kind,
            page,
            count: total - rows.filter(isOfGroup).length,
            rows: rest.filter(isOfGroup).slice(0, GROUP_ROWS)
        };
    }).filter((group) => group.count > 0);
    return { rows, groups };
}

/**
 * The folded line: a favourite by name, or how many there are of the kind that comes first.
 *
 * @param {AwayCard} card
 * @param {(key: string, ...args: any[]) => string} t
 */
export function awayLine(card, t) {
    const total = countAll(card);
    const favorite = card.items.find((item) => item.favorite);
    let what;
    let told = 1;
    if (favorite) {
        what = t(`new_ui.away.line.${favorite.kind}`, { name: favorite.name });
    } else {
        const kinds = new Set(card.items.map(groupOf));
        const { kind } = GROUPS.find((group) => kinds.has(group.kind));
        told = (card.counts[kind] ?? 0) + (kind === 'invite' ? (card.counts.join ?? 0) : 0);
        what = t(`new_ui.away.counted.${kind}`, { count: told }, told);
    }
    return total > told ? t('new_ui.away.line_more', { what, count: total - told }) : what;
}

/**
 * @param {AwayItem} item
 * @param {(key: string, ...args: any[]) => string} t
 * @returns {string} The second line of a row
 */
export function awayText(item, t) {
    const text = (key, args) => t(`new_ui.away.text.${key}`, args);
    switch (item.kind) {
        case 'name':
            return text('name', { name: item.oldName });
        case 'invite':
            if (item.count > 1) {
                return text('invite_times', { count: item.count });
            }
            return item.worldName ? text('invite_to', { world: item.worldName }) : text('invite');
        case 'join':
            return item.count > 1 ? text('join_times', { count: item.count }) : text('join');
        default:
            return text(item.kind);
    }
}

/** Whether the absence took so long that a day says more than a time. @param {AwayCard} card */
export function isInDays(card) {
    return card.until - card.since >= DAY_MS;
}

/**
 * @param {AwayCard} card
 * @param {(key: string, ...args: any[]) => string} t
 * @returns {string} How long the absence was, in whole hours or days
 */
export function awayLength(card, t) {
    const hours = Math.max(1, Math.round((card.until - card.since) / (DAY_MS / 24)));
    if (hours < 48) {
        return t('new_ui.away.hours', { count: hours }, hours);
    }
    const days = Math.round(hours / 24);
    return t('new_ui.away.days', { count: days }, days);
}

/**
 * @param {AwayCard} card
 * @param {(key: string, ...args: any[]) => string} t
 * @param {(time: number) => string} at A moment as the card writes it
 * @returns {string} What the server may have missed, or nothing
 */
export function outageNote(card, t, at) {
    const { outages } = card;
    if (outages.length === 0) {
        return '';
    }
    const [first] = outages;
    const last = outages.at(-1);
    const args = { from: at(first.from), to: at(last.to ?? card.asOf), count: outages.length };
    let what = outages.length > 1 ? 'several' : first.kind;
    if (outages.length === 1 && first.to === null) {
        what = 'now';
    }
    return `${t(`new_ui.away.outage.${what}`, args)} ${t('new_ui.away.outage.missing')}`;
}

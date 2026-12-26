/** What the New UI says in the Notification Center: which notifications wait for you, and each kind as a sentence. */
import { isNewUi } from './newUi';

const HOUR_MS = 3_600_000;

/** Someone's invite is about now, so once seen it soon stops waiting for an answer. The others wait until answered. */
const SHORT_LIVED = new Set(['invite', 'requestInvite']);
const ANSWERABLE = new Set([...SHORT_LIVED, 'friendRequest', 'group.invite', 'group.joinRequest']);

const SENTENCES = {
    invite: 'invite',
    requestInvite: 'request_invite',
    inviteResponse: 'invite_response',
    requestInviteResponse: 'request_invite_response',
    friendRequest: 'friend_request',
    boop: 'boop',
    'group.invite': 'group_invite'
};

/** VRChat words its answers as whole sentences, too long for a button. Its tooltip still says all of it. */
const SHORT_ANSWERS = [
    { says: /^acknowledge and dismiss\b/i, key: 'dismiss' },
    { says: /^unsubscribe from\b/i, key: 'unsubscribe' }
];

/**
 * @param {any} notification
 * @param {{ isUnseen: boolean; isExpired: boolean; now?: number }} state
 * @returns {boolean} Whether it is drawn as a card at the top
 */
export function needsAnswer(notification, { isUnseen, isExpired, now = Date.now() }) {
    if (isExpired || !ANSWERABLE.has(notification.type)) {
        return false;
    }
    if (isUnseen || !SHORT_LIVED.has(notification.type)) {
        return true;
    }
    return now - new Date(notification.created_at ?? notification.createdAt).getTime() < HOUR_MS;
}

/** As upstream's notification store has it. */
function isExpired({ $isExpired, expiresAt }) {
    return $isExpired ?? (Boolean(expiresAt) && new Date(expiresAt).getTime() <= Date.now());
}

/**
 * @param {any[]} rows Upstream's rows: the unread, a heading, then the last 24 hours
 * @param {(key: string) => string} t
 * @returns {any[]} What needs an answer, then what is new, then the rest, each under its heading; upstream's rows with
 *   the New UI off
 */
export function sectionRows(rows, t) {
    if (!isNewUi.value) {
        return rows;
    }
    const sections = { answer: [], new: [], earlier: [] };
    for (const row of rows) {
        if (row.type !== 'notification') {
            continue;
        }
        const { notification, isUnseen } = row;
        const isCard = needsAnswer(notification, { isUnseen, isExpired: isExpired(notification) });
        sections[isCard ? 'answer' : isUnseen ? 'new' : 'earlier'].push({ ...row, isCard });
    }
    return Object.entries(sections).flatMap(([name, items]) =>
        items.length
            ? [
                  {
                      type: 'section-header',
                      key: `header:${name}`,
                      label: t(`new_ui.notifications.${name}`),
                      count: name === 'earlier' ? undefined : items.length
                  },
                  ...items
              ]
            : []
    );
}

/**
 * @param {string} type
 * @param {string} label Upstream's name for the type
 * @param {(key: string) => string} t
 * @returns {string} What happened, to read after the sender's name; upstream's label for a type without a sentence
 */
export function notificationSentence(type, label, t) {
    return isNewUi.value && SENTENCES[type] ? t(`new_ui.notifications.sentences.${SENTENCES[type]}`) : label;
}

/**
 * @param {{ text?: string }} response One of the answers VRChat offers on a notification
 * @param {(key: string) => string} t
 * @returns {string | undefined} A word for its button; undefined to show VRChat's own text
 */
export function shortAnswer(response, t) {
    const short = isNewUi.value && SHORT_ANSWERS.find(({ says }) => says.test(response.text ?? ''));
    return short ? t(`new_ui.notifications.${short.key}`) : undefined;
}

/**
 * What a pop-up notification says, taken from the toast behind it: a short title, a line under it, and the facts that
 * show under the pointer. The call sites stay as they are, so this reads the texts they write: a request error's
 * `Endpoint: "…"` lines, a failure's `what: why`, and the fixed sentences the server relays
 * (`shared/protocol/relayed-toasts.ts`).
 */

/**
 * @typedef {{ name: string; value: string }} Fact
 *
 * @typedef {'success' | 'info' | 'warning' | 'error' | 'loading'} Tone
 *
 * @typedef {object} Said
 * @property {string} title
 * @property {string} line
 * @property {Fact[]} facts
 */

const TONES = ['success', 'info', 'warning', 'error', 'loading'];

/**
 * @param {unknown} type
 * @returns {Tone}
 */
export function toneOf(type) {
    return /** @type {Tone} */ (TONES.includes(/** @type {string} */ (type)) ? type : 'info');
}

const capitalised = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const unquoted = (text) => text.replace(/^"([\s\S]*)"$/, '$1');

/**
 * @param {string} description
 * @returns {{ line: string; facts: Fact[] }}
 */
export function splitDescription(description) {
    const lines = description
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
    // A request error quotes at least one of its values; without one, a colon is part of a sentence.
    const isPairs = lines.some((line) => /^[^:"]{1,40}: ".*"$/.test(line));
    const facts = [];
    const rest = [];
    for (const line of lines) {
        const pair = isPairs ? /^([^:"]{1,40}): (.+)$/.exec(line) : null;
        if (pair) {
            facts.push({ name: pair[1], value: unquoted(pair[2]) });
        } else {
            rest.push(line);
        }
    }
    if (rest.length === 0 && facts.length > 0) {
        // The first says what went wrong; it is the line, not a fact beside it.
        rest.push(facts.shift().value);
    }
    return { line: rest.join('\n'), facts };
}

/**
 * @param {string} tone
 * @param {string} title
 * @param {string} description
 * @returns {Said}
 */
export function wordsOf(tone, title, description) {
    if (description) {
        return { title, ...splitDescription(description) };
    }
    if (tone === 'error' || tone === 'warning') {
        const parts = /^(.{6,70}?)(?:: |; )(\S[\s\S]*)$/.exec(title);
        if (parts) {
            return { title: parts[1], line: capitalised(parts[2]), facts: [] };
        }
    }
    return { title, line: '', facts: [] };
}

/**
 * What the server did on the user's behalf, for its card to say more about.
 *
 * @param {string} title
 * @returns {{ kind: 'autoInvite' | 'autoDecline' | 'autoStatus'; subject: string } | null}
 */
export function relayedAct(title) {
    const invite = /^Auto invite sent to (.+)$/.exec(title);
    if (invite) {
        return { kind: 'autoInvite', subject: invite[1] };
    }
    const decline = /^Auto declined friend request from (.+)$/.exec(title);
    if (decline) {
        return { kind: 'autoDecline', subject: decline[1] };
    }
    const status = /^Status automatically changed to (.+)$/.exec(title);
    return status ? { kind: 'autoStatus', subject: status[1] } : null;
}

/**
 * Everything a card says, to paste into a report.
 *
 * @param {Said} said
 */
export function copyText({ title, line, facts }) {
    return [title, line, ...facts.map((fact) => `${fact.name}: ${fact.value}`)].filter(Boolean).join('\n');
}

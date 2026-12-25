/**
 * Who was in a game-log session and when, for the bars at the top of the New UI's Game Log.
 */

const toEpoch = (value) => Date.parse(value) || 0;

/**
 * @param {{ created_at: string; duration?: number | null; events?: any[] }} segment One entry of the game log
 *   store's `sessionsSegments` (events newest first, bursts of joins and leaves grouped)
 * @param {{ endsAt?: number; currentUserId?: string }} [options] `endsAt`: when a session with no stored duration
 *   ended (now, for the one you are in); otherwise its last event ends it
 */
export function buildPresence(segment, { endsAt = 0, currentUserId = '' } = {}) {
    const start = toEpoch(segment.created_at);
    const visits = [];
    for (const event of segment.events ?? []) {
        if (event.type === 'JoinGroup' || event.type === 'LeftGroup') {
            for (const member of event.members ?? []) {
                visits.push({ ...member, joined: event.type === 'JoinGroup' });
            }
        } else if (event.type === 'OnPlayerJoined' || event.type === 'OnPlayerLeft') {
            visits.push({ ...event, joined: event.type === 'OnPlayerJoined' });
        }
    }
    visits.sort((a, b) => toEpoch(a.created_at) - toEpoch(b.created_at));

    const lastEvent = visits.length ? toEpoch(visits.at(-1).created_at) : start;
    const end = Math.max(start + 1, segment.duration > 0 ? start + segment.duration : endsAt || lastEvent);
    const clamp = (time) => Math.min(end, Math.max(start, time));

    const people = new Map();
    for (const visit of visits) {
        if (currentUserId && visit.userId === currentUserId) {
            continue;
        }
        const key = visit.userId || visit.displayName;
        if (!people.has(key)) {
            people.set(key, {
                key,
                userId: visit.userId ?? '',
                displayName: visit.displayName ?? '',
                isFriend: Boolean(visit.isFriend),
                spans: [],
                openedAt: null
            });
        }
        const person = people.get(key);
        const at = clamp(toEpoch(visit.created_at));
        if (visit.joined) {
            person.openedAt ??= at;
        } else {
            // A leave with no join before it: they were there when the log began.
            if (person.openedAt !== null || person.spans.length === 0) {
                person.spans.push({ from: person.openedAt ?? start, to: at });
            }
            person.openedAt = null;
        }
    }

    const rows = [...people.values()].map(({ openedAt, ...person }) => {
        const spans = openedAt === null ? person.spans : [...person.spans, { from: openedAt, to: end }];
        return { ...person, spans, total: spans.reduce((sum, span) => sum + span.to - span.from, 0) };
    });
    rows.sort(
        (a, b) =>
            Number(b.isFriend) - Number(a.isFriend) ||
            a.spans[0].from - b.spans[0].from ||
            b.total - a.total ||
            a.displayName.localeCompare(b.displayName)
    );
    return { start, end, people: rows, friendCount: rows.filter((row) => row.isFriend).length };
}

/** A span as the left edge and width of its bar, in percent of the session. */
export function spanStyle(span, { start, end }) {
    const length = end - start;
    return {
        left: `${((span.from - start) / length) * 100}%`,
        width: `${((span.to - span.from) / length) * 100}%`
    };
}

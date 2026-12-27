/**
 * Reads who plays when out of an event's description. VRChat has no field for it, so groups write it as lines such as
 * `6:00PM EST - DJ Name - Genre` or `19:30 CET / 18:30 UTC / 13:30 EST - DJ Name`. A line without a time zone is not
 * guessed at: a wrong time is worse than none, and the description still shows it.
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A first set may be a little before the event itself. */
const EARLY_MS = 60 * MINUTE;
/** One line with a time is a note about the event, not a line-up. */
const MIN_SETS = 2;

/** People write the winter name of their zone all year, so each name means the place's clock on that day. */
const PLACES = {
    'America/New_York': ['EST', 'EDT', 'ET'],
    'America/Chicago': ['CST', 'CDT', 'CT'],
    'America/Denver': ['MST', 'MDT', 'MT'],
    'America/Los_Angeles': ['PST', 'PDT', 'PT'],
    'America/Sao_Paulo': ['BRT'],
    'Europe/London': ['BST'],
    'Europe/Lisbon': ['WET', 'WEST'],
    'Europe/Paris': ['CET', 'CEST'],
    'Europe/Helsinki': ['EET', 'EEST'],
    'Europe/Moscow': ['MSK'],
    'Asia/Tokyo': ['JST'],
    'Asia/Seoul': ['KST'],
    'Australia/Sydney': ['AEST', 'AEDT'],
    'Pacific/Auckland': ['NZST', 'NZDT'],
    UTC: ['UTC', 'GMT']
};
const PLACE_OF = new Map(Object.entries(PLACES).flatMap(([place, names]) => names.map((name) => [name, place])));
/**
 * Zones that are known to be one, but not which: `IST` alone is three. Their times are left out rather than read in
 * another zone. Ones that are words too, such as `CAT` and `PET`, are not here, as they may be a name.
 */
const UNREAD_ZONES =
    'IST HST HDT AKST AKDT AST ADT NST NDT AWST ACST ACDT SGT MYT HKT PHT ICT WIB WITA PKT NPT MMT GST TRT IRST SAST CLT CLST UYT'.split(
        ' '
    );
const longestFirst = (names) => names.toSorted((a, b) => b.length - a.length).join('|');
const NAMES = longestFirst([...PLACE_OF.keys()]);
const UNREAD = longestFirst(UNREAD_ZONES);
/** In a text `WEST` is a direction, as in `US WEST`. It is a zone only right after a time. */
const NAMES_IN_TEXT = longestFirst([...PLACE_OF.keys(), ...UNREAD_ZONES].filter((name) => name !== 'WEST'));

const TIME = /(\d{1,2})(?:([:.h：∶])(\d{2}))?(?:\s*([ap])\.?m\b\.?)?(?!\d)/iy;
const ZONE = new RegExp(
    String.raw`\s*\(?(?:(?:UTC|GMT)([+-]\d{1,2})(?::?(\d{2}))?|(${NAMES})|(${UNREAD}))(?![\p{L}\d])`,
    'uy'
);
const SECOND_NAME = new RegExp(String.raw`\s*/\s*(?:${NAMES}|${UNREAD})(?![\p{L}\d])`, 'uy');
const RANGE = /\s*(?:[-–—~]|to\b)\s*/iy;
const NEXT_TIME = /[\s/|,()]*/y;
const DISCORD_TIME = /<t:(\d{9,11})(?::\w)?>/y;
const LINE_START = /[^\p{L}\p{N}<]*/uy;
const BEFORE_NAME = /^[\s\-–—|:>•~)=\]*]+/;
const BEFORE_NOTE = /\s(?:[-–—|•~]|\/\/)\s/;
/** What a heading for the next day has, and one for another stage has not. */
const DAY_NAMES = [
    /\b(?:day|night)\s*\d/i,
    /\b(?:next|second|last|mon|tues|wednes|thurs|fri|satur|sun)\s?day\b/i,
    /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d/i,
    /\d(?:st|nd|rd|th|\.)?\s*(?:of\s)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i,
    /\d[./-]\d/
];

/**
 * A line that only names a stage, such as `Second stage`, `ROOM 2` or `Main Stage: Techno`, and no remark with the
 * word.
 */
const STAGE_NAME =
    /^[^\p{L}\p{N}]*(?!(?:on|at|in|from|back|live)\b)(?:[\p{L}\p{N}'’&-]+\s+){0,2}(?:stage|room|floor)(?:\s+[\p{L}\p{N}]+)?\s*(?:[:\-–—|(].*|[^\p{L}\p{N}]*)$/imu;

/** @typedef {number | string | null} Zone Minutes ahead of UTC, a place's name, or null for one that is not read */
/**
 * @typedef {{ minutes: number; hour: number; half?: string; isDotted: boolean; zone?: Zone } | { ms: number }} Clock
 *   `half` is `a` or `p`; `isDotted` is `20.30`, which may be a date
 */
/** @typedef {{ startMs: number; endMs: number; name: string; note: string }} SetTime */

/** Reads a line from its start, one pattern after another. */
class Reader {
    constructor(text) {
        this.text = text;
        this.at = 0;
    }
    take(pattern) {
        pattern.lastIndex = this.at;
        const match = pattern.exec(this.text);
        if (match) {
            this.at = pattern.lastIndex;
        }
        return match;
    }
    get rest() {
        return this.text.slice(this.at);
    }
}

/** @returns {Zone | undefined} */
function readZone(reader) {
    const match = reader.take(ZONE);
    if (!match) {
        return undefined;
    }
    const [, hours, minutes, name, unread] = match;
    if (name || unread) {
        while (reader.take(SECOND_NAME)) {
            // `EST/EDT` is one zone.
        }
        return PLACE_OF.get(name) ?? null;
    }
    // By the text's sign, which the number of `-00:30` has lost.
    return Number(hours) * 60 + (hours.startsWith('-') ? -1 : 1) * Number(minutes ?? 0);
}

/** @returns {Clock | null} */
function readClock(reader) {
    const discord = reader.take(DISCORD_TIME);
    if (discord) {
        return { ms: Number(discord[1]) * 1000 };
    }
    const from = reader.at;
    const match = reader.take(TIME);
    const [hour, minute, half] = [Number(match?.[1]), Number(match?.[3] ?? 0), match?.[4]?.toLowerCase()];
    // A bare number is not a time.
    const isTime = match && (match[3] || half) && minute < 60 && (half ? hour >= 1 && hour <= 12 : hour <= 24);
    if (!isTime) {
        reader.at = from;
        return null;
    }
    const hours = half ? (hour % 12) + (half === 'p' ? 12 : 0) : hour;
    return { minutes: hours * 60 + minute, hour, half, isDotted: match[2] === '.', zone: readZone(reader) };
}

/** Gives a time without AM or PM the one of the other end of its span, or the opposite where that is out of order. */
function withHalfOf(clock, other, isInOrder) {
    if (!other.half || clock.half || !(clock.hour >= 1 && clock.hour <= 12)) {
        return clock;
    }
    const inHalf = (half) => ({ ...clock, half, minutes: (clock.minutes % 720) + (half === 'p' ? 720 : 0) });
    const same = inHalf(other.half);
    return isInOrder(same.minutes, other.minutes) ? same : inHalf(other.half === 'p' ? 'a' : 'p');
}

/** @returns {{ start: Clock; end: Clock | null } | null} */
function readSpan(reader) {
    const saidStart = readClock(reader);
    if (!saidStart) {
        return null;
    }
    const from = reader.at;
    const saidEnd = reader.take(RANGE) && readClock(reader);
    if (!saidEnd) {
        reader.at = from;
        return { start: saidStart, end: null };
    }
    // In `10:00-11:00PM` the half is of both, in `11:00-12:00AM` it is not.
    const start = withHalfOf(saidStart, saidEnd, (minutes, endMinutes) => minutes <= endMinutes);
    const end = withHalfOf(saidEnd, saidStart, (minutes, startMinutes) => minutes > startMinutes);
    // In `20:00 - 21:00 CET` the zone is of both.
    return { start: { zone: end.zone, ...definedOf(start) }, end: { zone: start.zone, ...definedOf(end) } };
}

const definedOf = (clock) => Object.fromEntries(Object.entries(clock).filter(([, value]) => value !== undefined));

/** The same moment is often given in several zones; the one that never changes with the season is the safest. */
function pickSpan(spans) {
    return (
        spans.find(({ start }) => 'ms' in start) ??
        spans.find(({ start }) => start.zone === 'UTC' || typeof start.zone === 'number') ??
        spans.find(({ start }) => hasZone(start)) ??
        spans[0]
    );
}

function readLine(line) {
    const reader = new Reader(line);
    reader.take(LINE_START);
    const spans = [];
    for (let span = readSpan(reader); span; span = readSpan(reader)) {
        spans.push(span);
        const from = reader.at;
        reader.take(NEXT_TIME);
        const next = reader.at;
        if (!readClock(reader)) {
            reader.at = from;
            break;
        }
        reader.at = next;
    }
    const [name, ...notes] = reader.rest
        .replace(BEFORE_NAME, '')
        .split(BEFORE_NOTE)
        .map((part) => part.trim())
        .filter(Boolean);
    if (!spans.length || !name) {
        return null;
    }
    const span = pickSpan(spans);
    // `01.12 - Name` is as likely a date.
    const isDate = span.start.isDotted && !span.start.half && span.start.zone === undefined;
    return isDate ? null : { ...span, name, note: notes.join(' - ') };
}

const formats = new Map();
/** Minutes a zone is ahead of UTC at a moment. */
function offsetAt(zone, ms) {
    if (typeof zone === 'number') {
        return zone;
    }
    if (!formats.has(zone)) {
        formats.set(
            zone,
            new Intl.DateTimeFormat('en-US', {
                timeZone: zone,
                hourCycle: 'h23',
                year: 'numeric',
                month: 'numeric',
                day: 'numeric',
                hour: 'numeric',
                minute: 'numeric'
            })
        );
    }
    const parts = Object.fromEntries(
        formats
            .get(zone)
            .formatToParts(ms)
            .map(({ type, value }) => [type, Number(value)])
    );
    const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    return Math.round((local - ms) / MINUTE);
}

/** The moments at which a zone's clock shows `local`: two when daylight saving ends and the hour comes twice. */
function momentsAt(zone, local) {
    const offsets = new Set([offsetAt(zone, local - DAY), offsetAt(zone, local + DAY)]);
    const moments = [...offsets]
        .map((offset) => ({ offset, ms: local - offset * MINUTE }))
        .filter(({ offset, ms }) => offsetAt(zone, ms) === offset)
        .map(({ ms }) => ms);
    // A time that daylight saving skips is read as if the clock had not changed yet.
    return moments.length ? moments : [local - offsetAt(zone, local - DAY) * MINUTE];
}

/** Whether a time says, in a zone that is read, which moment it is. */
const hasZone = (clock) => (clock.zone ?? null) !== null;

/** Every moment from `fromMs` until before `toMs` at which a clock shows this time. */
function momentsOf(clock, fromMs, toMs) {
    if ('ms' in clock) {
        return clock.ms >= fromMs && clock.ms < toMs ? [clock.ms] : [];
    }
    if (!hasZone(clock)) {
        return [];
    }
    const moments = [];
    for (let day = Math.floor(fromMs / DAY) * DAY - DAY; day < toMs + DAY; day += DAY) {
        for (const ms of momentsAt(clock.zone, day + clock.minutes * MINUTE)) {
            if (ms >= fromMs && ms < toMs && !moments.includes(ms)) {
                moments.push(ms);
            }
        }
    }
    return moments;
}

/**
 * The zone the text is about when its times have none, as under `Set times (EST)`; none when it names several.
 *
 * @param {string} text
 * @param {{ start: Clock }[]} lines Its lines with a time
 */
function zoneOfText(text, lines) {
    const inText = [...text.matchAll(new RegExp(String.raw`(?<![\p{L}\d])(?:${NAMES_IN_TEXT})(?![\p{L}\d+-])`, 'gu'))];
    const places = new Set([
        ...inText.map(([name]) => PLACE_OF.get(name)),
        ...lines.map(({ start }) => start.zone).filter((zone) => typeof zone === 'string')
    ]);
    return places.size === 1 ? [...places][0] : undefined;
}

/** The lines with a time, in the runs that other lines divide them into, each with what stands above it. */
function readSections(text) {
    const sections = [];
    let heading = '';
    for (const row of text.split(/\r?\n/).filter((line) => line.trim())) {
        const line = readLine(row);
        if (!line) {
            heading += `${row}\n`;
        } else if (heading || !sections.length) {
            sections.push({ heading, lines: [line] });
            heading = '';
        } else {
            sections.at(-1).lines.push(line);
        }
    }
    return sections;
}

const isNextDay = ({ heading }) => DAY_NAMES.some((pattern) => pattern.test(heading));
const isNamedStage = (section) => STAGE_NAME.test(section.heading) && !isNextDay(section);

/** Whether a section may be for another stage, rather than for the next day or the rest of a list with remarks. */
const mayBeOtherStage = (section, previous) =>
    (section.lines.length > 1 || previous?.lines.length > 1) && !isNextDay(section);

/** Whether a clock's time is earlier in the day than a moment is. */
const isEarlierInDay = ({ minutes, zone }, ms) =>
    minutes * MINUTE < (((ms + offsetAt(zone, ms) * MINUTE) % DAY) + DAY) % DAY;

/** The midnight after a moment, by a zone's clock. */
function midnightOf(zone, ms) {
    const local = ms + offsetAt(zone, ms) * MINUTE;
    return Math.min(...momentsAt(zone, (Math.floor(local / DAY) + 1) * DAY));
}

/**
 * @param {string | undefined} description
 * @param {{ startMs: number; endMs: number }} span When the event is, which says what day a set is on
 * @returns {SetTime[]} In order of time; empty when the description has no line-up. A set ends where the next starts,
 *   unless its line says when
 */
export function parseSetTimes(description, { startMs, endMs }) {
    const sections = readSections(description ?? '');
    const lines = sections.flatMap((section, index) => {
        const mayStartAgain = mayBeOtherStage(section, sections[index - 1]);
        const isStage = isNamedStage(section);
        return section.lines.map((line) => ({
            ...line,
            index,
            isStage,
            mayStartAgain: mayStartAgain || isStage,
            isNextDay: isNextDay(section)
        }));
    });
    if (lines.length < MIN_SETS) {
        return [];
    }
    const commonZone = zoneOfText(description, lines);
    const sets = [];
    let previousMs = startMs;
    let previousIndex = 0;
    /** The first set of the stage or day that is being read. */
    let firstMs;
    /** A moment in the day that is being read. */
    let dayMs = startMs;
    for (const { start, end, name, note, index, isStage, mayStartAgain, isNextDay: isDay } of lines) {
        const clock = { zone: commonZone, ...definedOf(start) };
        if (!('ms' in clock) && !hasZone(clock)) {
            continue;
        }
        /** Where a heading for the next day says that the sets after it start. */
        let dayFromMs = startMs;
        if (index !== previousIndex) {
            // A list that is past its first day has gone through these hours before: what divides it is a remark, unless
            // it names a stage.
            const isInFirstDay = firstMs === undefined || previousMs - firstMs < DAY;
            const startsAgain =
                isStage || (mayStartAgain && isInFirstDay && !('ms' in clock) && isEarlierInDay(clock, previousMs));
            if (startsAgain) {
                previousMs = startMs;
                dayMs = startMs;
            } else if (isDay && !('ms' in clock) && sets.length) {
                dayFromMs = midnightOf(clock.zone, dayMs);
            }
            if (startsAgain || isDay) {
                firstMs = undefined;
            }
            previousIndex = index;
        }
        const during = momentsOf(clock, startMs, endMs);
        // More than one to pick from only in an event longer than a day, or in the hour that comes twice.
        const setMs =
            during.find((ms) => ms >= Math.max(previousMs, dayFromMs)) ??
            during.find((ms) => ms >= previousMs) ??
            during[0] ??
            momentsOf(clock, startMs - EARLY_MS, startMs)[0];
        if (setMs === undefined) {
            continue;
        }
        previousMs = setMs;
        firstMs ??= setMs;
        if (dayFromMs > startMs) {
            dayMs = setMs;
        }
        const saidEnd =
            end && momentsOf({ zone: clock.zone, ...definedOf(end) }, setMs + 1, setMs + DAY).find((ms) => ms > setMs);
        const same = sets.find((set) => set.startMs === setMs);
        if (same) {
            // Two stages, or two who play together on lines of their own.
            same.name += ` & ${name}`;
            same.note = [same.note, note].filter(Boolean).join(' & ');
        } else {
            sets.push({ startMs: setMs, saidEnd, name, note });
        }
    }
    if (sets.length < MIN_SETS) {
        return [];
    }
    sets.sort((a, b) => a.startMs - b.startMs);
    return sets.map(({ saidEnd, ...set }, index) => {
        const nextMs = sets[index + 1]?.startMs ?? endMs;
        return { ...set, endMs: saidEnd ? Math.min(saidEnd, nextMs) : nextMs };
    });
}

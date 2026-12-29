/**
 * The server's log: one line per event, `<time> <LEVEL> <what happened>: <error> key=value …`.
 *
 * An error goes in the detail as `err` (or as the whole detail), never as its
 * `message`: the line then also says its code and what caused it, and at
 * `error`, or for any level while `VRCX_LOG_LEVEL=debug`, where it was thrown.
 *
 * `installConsoleLog` gives what upstream's code prints with `console.*` the
 * same shape and the same threshold.
 */
import { inspect } from 'node:util';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

type Level = keyof typeof LEVELS;

const threshold = LEVELS[process.env.VRCX_LOG_LEVEL] ?? LEVELS.info;

/** Stack lines shown with an error, Node's own left out: enough to find the code, not a page. */
const MAX_STACK_LINES = 6;
/** The longest console argument kept, so an object upstream prints whole cannot fill the log. */
const MAX_CONSOLE_CHARS = 1000;
/** Error types whose name says something the message does not: a bug, not a condition. */
const NAMED_ERRORS = new Set(['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError']);

/** Whether an error looks like a bug rather than a condition its message explains; `fetch failed` is a TypeError too. */
export function isBug(err: unknown): boolean {
    return err instanceof Error && NAMED_ERRORS.has(err.name) && err.cause === undefined;
}

/** The console's own methods while `installConsoleLog` has replaced them. */
let originalConsole: Pick<Console, 'log' | 'error'> | null = null;

function oneLine(text: string): string {
    return text.replace(/\s*[\r\n]+\s*/g, ' | ');
}

/** An error's own text, without its causes. */
function errorHead(err: any): string {
    if (!(err instanceof Error)) {
        return typeof err === 'string' ? err : inspect(err, { depth: 2, breakLength: Infinity });
    }
    const { code, errcode } = err as Error & { code?: unknown; errcode?: unknown };
    const name = isBug(err) ? `${err.name}: ` : '';
    // `code` is a number on a DOMException, where it says nothing; SQLite's own number is `errcode`.
    const codes = [typeof code === 'string' ? code : '', typeof errcode === 'number' ? String(errcode) : ''];
    const missing = codes.filter((value) => value !== '' && !err.message.includes(value));
    const text = `${name}${err.message || err.name}`;
    return missing.length > 0 ? `${text} (${missing.join(' ')})` : text;
}

/** What went wrong and what caused it, on one line: `fetch failed; caused by: connect ETIMEDOUT 1.2.3.4:443`. */
export function describeError(err: unknown): string {
    const parts: string[] = [];
    const seen = new Set<unknown>();
    let current: any = err;
    while (current !== undefined && current !== null && !seen.has(current)) {
        seen.add(current);
        const several = current instanceof AggregateError ? current.errors.map(errorHead).join(', ') : '';
        const head = errorHead(current);
        const text = several && !head.includes(several) ? `${head} [${several}]` : head;
        // A wrapper often repeats its cause's text.
        if (!parts.some((part) => part.includes(text))) {
            parts.push(text);
        }
        current = current instanceof Error ? current.cause : null;
    }
    return parts.length > 0 ? oneLine(parts.join('; caused by: ')) : 'unknown error';
}

function stackOf(err: Error): string {
    const frames = (err.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line) && !line.includes('node:'));
    return frames
        .slice(0, MAX_STACK_LINES)
        .map((line) => `\n    ${line.trim()}`)
        .join('');
}

/** A detail's value: bare when it reads as one word, quoted otherwise, so a line can be read and searched by field. */
function formatValue(value: unknown): string {
    if (value instanceof Error) {
        return JSON.stringify(describeError(value));
    }
    if (typeof value === 'string') {
        return value !== '' && !/[\s"=]/.test(value) ? value : JSON.stringify(value);
    }
    if (typeof value === 'object' && value !== null) {
        try {
            return JSON.stringify(value);
        } catch {
            // A cycle, or a BigInt.
            return oneLine(inspect(value, { depth: 2, breakLength: Infinity }));
        }
    }
    return inspect(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Error);
}

function formatDetail(detail: unknown, withStack: boolean): string {
    if (detail === undefined) {
        return '';
    }
    const { err, message, ...fields } = isPlainObject(detail) ? detail : { err: detail, message: undefined };
    const said = err ?? message;
    let text = said === undefined || said === null || said === '' ? '' : `: ${describeError(said)}`;
    for (const [key, value] of Object.entries(fields)) {
        if (value !== undefined) {
            text += ` ${key}=${formatValue(value)}`;
        }
    }
    return withStack && err instanceof Error ? text + stackOf(err) : text;
}

function write(level: Level, message: string, detail?: unknown) {
    const withStack = level === 'error' || threshold <= LEVELS.debug;
    const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${message}${formatDetail(detail, withStack)}`;
    const target = originalConsole ?? console;
    if (level === 'error' || level === 'warn') {
        target.error(line);
    } else {
        target.log(line);
    }
}

function emit(level: Level, message: string, detail?: unknown) {
    if (LEVELS[level] >= threshold) {
        write(level, message, detail);
    }
}

export const log = {
    debug: (message, detail?) => emit('debug', message, detail),
    info: (message, detail?) => emit('info', message, detail),
    warn: (message, detail?) => emit('warn', message, detail),
    error: (message, detail?) => emit('error', message, detail),
    /** Shown at every level: that the server started, where it listens, that it stops. */
    always: (message, detail?) => write('info', message, detail)
};

/** How long repeats of one warning are held back. */
const REPEAT_WINDOW_MS = 60_000;
/** Kept keys are bounded; past this many, every one is forgotten and may log again. */
const MAX_REPEAT_KEYS = 500;

const repeats: Map<string, { until: number; held: number }> = new Map();

/**
 * Warns once a minute at most for one `key`, for what fails again and again
 * while something is down. The next line says how many were left out.
 */
export function warnSparingly(key: string, message: string, detail: Record<string, unknown> = {}) {
    const now = Date.now();
    const last = repeats.get(key);
    if (last !== undefined && now < last.until) {
        last.held += 1;
        return;
    }
    if (repeats.size >= MAX_REPEAT_KEYS) {
        repeats.clear();
    }
    repeats.set(key, { until: now + REPEAT_WINDOW_MS, held: 0 });
    log.warn(message, last !== undefined && last.held > 0 ? { ...detail, alsoSinceLastLine: last.held } : detail);
}

function consoleText(args: unknown[]): string {
    const text = args
        .map((arg) => (typeof arg === 'string' ? arg : describeError(arg)))
        .join(' ')
        .trim();
    return oneLine(text.length > MAX_CONSOLE_CHARS ? `${text.slice(0, MAX_CONSOLE_CHARS)}…` : text);
}

/** What a `console` method does once it is replaced: its arguments as one line at `level`. */
function through(level: Level) {
    return (...args: unknown[]) => {
        if (LEVELS[level] < threshold) {
            return;
        }
        // An error on its own, or after a label, keeps its stack.
        const last = args.at(-1);
        if (last instanceof Error) {
            const label = consoleText(args.slice(0, -1)).replace(/:$/, '');
            emit(level, label || 'VRCX', { err: last });
        } else {
            emit(level, consoleText(args));
        }
    };
}

/**
 * Sends `console.*` through the log, for `serve`, whose console output is
 * upstream's: undated, over many lines, and at no level. What upstream only
 * notes (`console.log`, `info`, `debug`) is shown at `debug`; its warnings and
 * errors keep their level. Commands print their answers with `console.log`, so
 * they leave it alone.
 *
 * @returns Puts the console back
 */
export function installConsoleLog(): () => void {
    if (originalConsole !== null) {
        return () => {};
    }
    const before = {
        log: console.log,
        info: console.info,
        debug: console.debug,
        warn: console.warn,
        error: console.error
    };
    originalConsole = { log: before.log.bind(console), error: before.error.bind(console) };
    console.log = through('debug');
    console.info = through('debug');
    console.debug = through('debug');
    console.warn = through('warn');
    console.error = through('error');
    return () => {
        Object.assign(console, before);
        originalConsole = null;
    };
}

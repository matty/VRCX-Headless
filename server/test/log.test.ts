/** The log's line format, what it says about an error, and `console.*` sent through it (`server/src/log.ts`). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let out: string[];
let err: string[];

async function load(level = 'info') {
    vi.resetModules();
    vi.stubEnv('VRCX_LOG_LEVEL', level);
    return import('../src/log.ts');
}

/** A line without its time, which is checked once below. */
const said = (line: string) => line.replace(/^\S+ /, '');

beforeEach(() => {
    out = [];
    err = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => void out.push(args.join(' ')));
    vi.spyOn(console, 'error').mockImplementation((...args) => void err.push(args.join(' ')));
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe('a line', () => {
    it('is dated, with its details as fields on the same line', async () => {
        const { log } = await load();
        log.info('Client connected', { client: 'abc', name: 'Two words', gone: undefined, nested: { a: [1] }, n: 0 });
        expect(out).toHaveLength(1);
        expect(out[0]).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z INFO {2}/);
        expect(said(out[0])).toBe('INFO  Client connected client=abc name="Two words" nested={"a":[1]} n=0');
    });

    it('cannot be split in two by a value a client chose', async () => {
        const { log } = await load();
        log.warn('Refused', { from: '1.2.3.4\n2026-01-01T00:00:00Z ERROR fake', message: 'one\ntwo' });
        expect(err[0].split('\n')).toHaveLength(1);
    });

    it('is left out below the level, except those always shown', async () => {
        const { log } = await load('warn');
        log.info('quiet');
        log.always('Serving on x');
        expect(out.map(said)).toEqual(['INFO  Serving on x']);
    });
});

describe('an error', () => {
    const wrapped = () =>
        new TypeError('fetch failed', {
            cause: Object.assign(new Error('connect refused'), { code: 'ECONNREFUSED' })
        });

    it('is logged with its code and its cause, and its stack only at error', async () => {
        const { log } = await load();
        log.warn('No answer', { path: '/x', err: wrapped() });
        expect(said(err[0])).toBe('WARN  No answer: fetch failed; caused by: connect refused (ECONNREFUSED) path=/x');
        log.error('No answer', { err: wrapped() });
        expect(err[1]).toMatch(/\n {4}at .*log\.test\.ts/);
        expect(err[1]).not.toContain('node:internal');
    });

    it('names the type of a bug, and every part of an aggregate', async () => {
        const { describeError } = await load();
        expect(describeError(new TypeError('x is undefined'))).toBe('TypeError: x is undefined');
        expect(
            describeError(new AggregateError([new Error('v4 refused'), new Error('v6 refused')], 'all failed'))
        ).toBe('all failed [v4 refused, v6 refused]');
        expect(describeError('a plain string')).toBe('a plain string');
    });

    it('that causes itself ends', async () => {
        const { describeError } = await load();
        const loop = new Error('loop');
        loop.cause = loop;
        expect(describeError(loop)).toBe('loop');
    });
});

describe('warnSparingly', () => {
    it('says a repeated problem once a minute, with how many were left out', async () => {
        vi.useFakeTimers();
        const { warnSparingly } = await load();
        for (let i = 0; i < 4; i++) {
            warnSparingly('k', 'Down', { path: '/a' });
        }
        warnSparingly('other', 'Also down');
        expect(err.map(said)).toEqual(['WARN  Down path=/a', 'WARN  Also down']);
        vi.advanceTimersByTime(60_000);
        warnSparingly('k', 'Down', { path: '/a' });
        expect(said(err[2])).toBe('WARN  Down path=/a alsoSinceLastLine=3');
    });
});

describe('installConsoleLog', () => {
    it("gives upstream's output the log's shape and levels, and can be undone", async () => {
        const { installConsoleLog } = await load();
        const before = console.log;
        const undo = installConsoleLog();
        try {
            console.log('notification-v2', { id: 1 });
            console.warn('careful', { a: 1 });
            console.error('It failed:', new Error('boom'));
        } finally {
            undo();
        }
        expect(out).toEqual([]);
        expect(said(err[0])).toBe('WARN  careful { a: 1 }');
        expect(said(err[1])).toMatch(/^ERROR It failed: boom\n {4}at /);
        expect(console.log).toBe(before);
    });
});

/**
 * A client's side of "While you were away" (`client-web/shims/away-summary-core.ts`): when it says somebody uses VRCX,
 * when it reads the summary again, dismissing, and a server that does not know the summary.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as desktopShim from '../../client-desktop/shims/away-summary.ts';
import { createServerAwaySummary, REPORT_EVERY_MS } from '../../client-web/shims/away-summary-core.ts';
import * as webShim from '../../client-web/shims/away-summary.ts';

const MINUTE = 60_000;

class Page extends EventTarget {
    visibilityState = 'visible';
    input(type = 'keydown', fields: Record<string, unknown> = {}) {
        this.dispatchEvent(Object.assign(new Event(type), fields));
    }
    show(visibilityState: string) {
        this.visibilityState = visibilityState;
        this.dispatchEvent(new Event('visibilitychange'));
    }
}

function setUp() {
    const page = new Page();
    const server = { revision: 1, card: null as any };
    const call = vi.fn(async (method: string, _args?: unknown[]): Promise<any> => {
        if (method === 'dismiss') {
            server.revision++;
            server.card = null;
        }
        return method === 'get' || method === 'dismiss' ? { ...server } : { revision: server.revision };
    });
    const summary = createServerAwaySummary(call, { page: page as unknown as Document });
    summary.start();
    const sent = (method: string) => call.mock.calls.filter(([name]) => name === method);
    return { page, server, call, summary, sent };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const card = (asOf: number) => ({ asOf, items: [{ name: 'Lumipaw' }] });

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('saying VRCX is in use', () => {
    it('is once a minute at most, and never leaves the last use out', async () => {
        const { page, sent } = setUp();
        page.input();
        await settle();
        expect(sent('used')).toEqual([['used', [0]]]);
        for (let i = 0; i < 10; i++) {
            await vi.advanceTimersByTimeAsync(1000);
            page.input('wheel');
        }
        expect(sent('used')).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(REPORT_EVERY_MS);
        expect(sent('used')[1]).toEqual(['used', [REPORT_EVERY_MS - 10_000]]);
        await vi.advanceTimersByTimeAsync(10 * MINUTE);
        expect(sent('used')).toHaveLength(2);
    });

    it('does not count a mouse that lies still while the page moves under it', async () => {
        const { page, sent } = setUp();
        page.input('pointermove', { screenX: 10, screenY: 20 });
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        page.input('pointermove', { screenX: 10, screenY: 20 });
        await vi.advanceTimersByTimeAsync(2 * MINUTE);
        expect(sent('used')).toHaveLength(1);
        page.input('pointermove', { screenX: 11, screenY: 20 });
        await settle();
        expect(sent('used')).toHaveLength(2);
    });

    it('says a page that shows is seen, and sends the last use before it hides', async () => {
        const { page, sent } = setUp();
        page.input();
        await vi.advanceTimersByTimeAsync(5000);
        page.input();
        page.show('hidden');
        await settle();
        expect(sent('used')).toHaveLength(2);
        expect(sent('seen')).toHaveLength(0);
        page.show('visible');
        await settle();
        expect(sent('seen')).toHaveLength(1);
        expect(sent('used')).toHaveLength(2);
    });

    it('does not say it for a page nobody can see', async () => {
        const { page, summary, sent } = setUp();
        page.visibilityState = 'hidden';
        await summary.connected();
        expect(sent('seen')).toHaveLength(0);
        expect(sent('get')).toHaveLength(1);
    });
});

describe('the summary', () => {
    it('is read on connecting, and again when its revision or a report says it changed', async () => {
        const { page, server, summary, sent } = setUp();
        await summary.connected();
        expect(summary.awayCard.value).toBeNull();
        summary.revisionChanged(1);
        await settle();
        expect(sent('get')).toHaveLength(1);

        Object.assign(server, { revision: 2, card: card(100) });
        // As a `config` message carries it, or a snapshot.
        summary.revisionChanged('2');
        await settle();
        expect(summary.awayCard.value).toEqual(card(100));

        Object.assign(server, { revision: 3, card: card(200) });
        page.input();
        await settle();
        expect(summary.awayCard.value).toEqual(card(200));
    });

    it('is read again when the page comes back on a screen, with no new revision', async () => {
        const { page, server, summary } = setUp();
        await summary.connected();
        expect(summary.awayCard.value).toBeNull();
        page.show('hidden');
        server.card = card(5);
        page.show('visible');
        await settle();
        expect(summary.awayCard.value).toEqual(card(5));
    });

    it('goes at once when dismissed, and is not brought back by an answer from before', async () => {
        const { server, summary, call } = setUp();
        Object.assign(server, { revision: 2, card: card(100) });
        await summary.connected();
        let answerLate = (_answer: unknown) => {};
        call.mockImplementationOnce(() => new Promise((resolve) => (answerLate = resolve)));
        summary.revisionChanged(3);
        await settle();
        const dismissed = summary.dismissAwayCard();
        expect(summary.awayCard.value).toBeNull();
        await dismissed;
        expect(call).toHaveBeenLastCalledWith('dismiss', [100]);
        answerLate({ revision: 3, card: card(150) });
        await settle();
        expect(summary.awayCard.value).toBeNull();
    });

    it('comes back when the server never heard of the dismissal', async () => {
        const { server, summary, call } = setUp();
        Object.assign(server, { revision: 2, card: card(100) });
        await summary.connected();
        call.mockRejectedValueOnce(new Error('Lost the answer'));
        await summary.dismissAwayCard();
        expect(summary.awayCard.value).toEqual(card(100));
        await summary.dismissAwayCard();
        expect(summary.awayCard.value).toBeNull();
    });

    it('stays away with an older server, which is asked again only after the next connection', async () => {
        const { page, call, summary } = setUp();
        call.mockRejectedValue(new Error('Unknown RPC target "awaySummary"'));
        await summary.connected();
        const asked = call.mock.calls.length;
        page.input();
        await vi.advanceTimersByTimeAsync(5 * MINUTE);
        page.input();
        await settle();
        expect(call).toHaveBeenCalledTimes(asked);
        await summary.connected();
        expect(call.mock.calls.length).toBeGreaterThan(asked);
        expect(summary.awayCard.value).toBeNull();
        expect(console.warn).not.toHaveBeenCalled();
    });
});

it('has every export of the module it replaces, on both clients', () => {
    const module = path.resolve(import.meta.dirname, '../../vrcx-patched/src/services/awaySummary.js');
    const names = [...readFileSync(module, 'utf8').matchAll(/^export (?:async )?(?:const|function) (\w+)/gm)];
    expect(names.map(([, name]) => name)).toEqual(['awayCard', 'dismissAwayCard']);
    for (const shim of [webShim, desktopShim]) {
        expect(shim).toMatchObject({ awayCard: expect.anything(), dismissAwayCard: expect.any(Function) });
    }
});

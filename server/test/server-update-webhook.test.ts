/**
 * The "Update server" button's server side: the operator's webhook, called on a local fake, its URL never in a reply
 * or a log line, and one accepted press per five minutes whoever presses.
 */
import { EventEmitter, once } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const release = vi.hoisted(() => ({ serverUpdate: undefined as { version: string } | undefined }));
vi.mock('../src/update-release.ts', () => ({ getUpdateInfo: async () => ({ ...release }) }));

import { ASK_INTERVAL_MS, ASKED_AT_KEY, requestServerUpdate } from '../src/server-update.ts';
import { callUpdateWebhook, updateWebhook, warnInvalidUpdateWebhook } from '../src/update-webhook.ts';

const SECRET = 'a-secret-token';
/** Made for this test: self-signed, for another name, and expired soon after it was made. */
const BAD_CERTIFICATE = {
    key: `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgBm8Ost0hlSiyHRt/
tpxvK2YSgTix3XyUf9rsZuefctGhRANCAARR9MAlfYxZl35AdwuVKD5GhuquU+nj
j3JvOdvauhR01QhyBW2sNxNUWcIYpQV6NM4yGrPF998mwjz14A5cWLJW
-----END PRIVATE KEY-----`,
    cert: `-----BEGIN CERTIFICATE-----
MIIBjDCCATOgAwIBAgIUGw9jTL9XKtziUG8Tli1K9bI5F2UwCgYIKoZIzj0EAwIw
HDEaMBgGA1UEAwwRYW5vdGhlci1uYW1lLnRlc3QwHhcNMjYxMjI3MTU0MzQxWhcN
MjYxMjI4MTU0MzQxWjAcMRowGAYDVQQDDBFhbm90aGVyLW5hbWUudGVzdDBZMBMG
ByqGSM49AgEGCCqGSM49AwEHA0IABFH0wCV9jFmXfkB3C5UoPkaG6q5T6eOPcm85
29q6FHTVCHIFbaw3E1RZwhilBXo0zjIas8X33ybCPPXgDlxYslajUzBRMB0GA1Ud
DgQWBBQ6I4lVn0o0q1ufYTFfWOf7RjR+ZTAfBgNVHSMEGDAWgBQ6I4lVn0o0q1uf
YTFfWOf7RjR+ZTAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BAMCA0cAMEQCIAiO
r1Z9OEzToWa4DbLjmILuvutoPVB7gPWgwJuTXRVXAiAD1uwCyRc95Q5/HMeNFXyk
NX1iUZOeOlURrxFMUUCuTQ==
-----END CERTIFICATE-----`
};
type Answer = (req: http.IncomingMessage, res: http.ServerResponse) => void;

let fake: http.Server;
let requests: { method: string; url: string; body: string; headers: http.IncomingHttpHeaders }[];
let answer: Answer;
let output: string;
let config: Map<string, string>;
const repository = {
    getString: async (key: string, fallback?: string | null) => config.get(key) ?? fallback ?? null,
    setString: async (key: string, value: string) => void config.set(key, value),
    remove: async (key: string) => void config.delete(key)
};

const origin = () => `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
const webhookUrl = () => `${origin()}/api/stacks/webhooks/${SECRET}`;
const webhook = (url = webhookUrl(), env: Record<string, string> = {}) =>
    updateWebhook({ VRCX_UPDATE_WEBHOOK_URL: url, ...env }, '20261114.26.0');

beforeEach(async () => {
    requests = [];
    output = '';
    config = new Map();
    release.serverUpdate = { version: '20261114.26.0' };
    answer = (_req, res) => res.writeHead(204).end();
    fake = http.createServer((req, res) => {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
            requests.push({ method: req.method, url: req.url, body, headers: req.headers });
            answer(req, res);
        });
    });
    fake.listen(0, '127.0.0.1');
    await once(fake, 'listening');
    vi.stubEnv('VRCX_UPDATE_WEBHOOK_URL', webhookUrl());
    vi.stubEnv('VRCX_LOG_LEVEL', 'debug');
    for (const stream of [process.stdout, process.stderr]) {
        vi.spyOn(stream, 'write').mockImplementation((chunk) => {
            output += String(chunk);
            return true;
        });
    }
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
        vi.spyOn(console, method).mockImplementation((...args) => void (output += args.map(String).join(' ')));
    }
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fake.closeAllConnections();
    fake.close();
});

/** Nothing said about the webhook names it, its host included. */
function expectSecretKept(...said: unknown[]) {
    const all = output + JSON.stringify(said);
    expect(all).not.toContain(SECRET);
    expect(all).not.toContain('/api/stacks');
    expect(all).not.toContain('127.0.0.1');
    expect(all).not.toContain('portainer.example');
}

describe('the setting', () => {
    it.each([undefined, '', '  ', 'not a url', 'ftp://portainer.example/hook', 'file:///etc/passwd'])(
        'is off for %j',
        (value) => {
            expect(updateWebhook({ VRCX_UPDATE_WEBHOOK_URL: value })).toBeNull();
        }
    );

    it('takes http and https', () => {
        expect(updateWebhook({ VRCX_UPDATE_WEBHOOK_URL: ' https://portainer.example/hook ' })?.url.host).toBe(
            'portainer.example'
        );
        expect(updateWebhook()?.url.href).toBe(webhookUrl());
    });

    it('is warned about when it cannot be used, without being shown', () => {
        warnInvalidUpdateWebhook({ VRCX_UPDATE_WEBHOOK_URL: `ftp://portainer.example/${SECRET}` });
        expect(output).toContain('VRCX_UPDATE_WEBHOOK_URL is not an http:// or https:// URL');
        expectSecretKept();
        output = '';
        warnInvalidUpdateWebhook({});
        warnInvalidUpdateWebhook();
        expect(output).toBe('');
    });
});

describe('a service that needs more than a plain POST', () => {
    it('gets the method, headers and body set for it, with the version filled in', async () => {
        const configured = webhook(`${origin()}/dispatches?tag={version}`, {
            VRCX_UPDATE_WEBHOOK_METHOD: 'put',
            VRCX_UPDATE_WEBHOOK_HEADERS: `Authorization: Bearer ${SECRET}\n\nX-Time: 10:30\nContent-Length: 999\n`,
            VRCX_UPDATE_WEBHOOK_BODY: '{"ref":"main","inputs":{"version":"{version}","note":"é"}}'
        });
        expect(await callUpdateWebhook(configured)).toEqual({ asked: true });
        expect(requests).toHaveLength(1);
        const [{ method, url, body, headers }] = requests;
        expect({ method, url }).toEqual({ method: 'PUT', url: '/dispatches?tag=20261114.26.0' });
        expect(JSON.parse(body)).toEqual({ ref: 'main', inputs: { version: '20261114.26.0', note: 'é' } });
        expect(headers).toMatchObject({
            authorization: `Bearer ${SECRET}`,
            'x-time': '10:30',
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(body))
        });
    });

    it('can be a GET, and take a name and password in the URL', async () => {
        const url = webhookUrl().replace('http://', 'http://user:pass@');
        await callUpdateWebhook(webhook(url, { VRCX_UPDATE_WEBHOOK_METHOD: 'GET' }));
        expect(requests[0]).toMatchObject({ method: 'GET', body: '' });
        expect(requests[0].headers.authorization).toBe(`Basic ${Buffer.from('user:pass').toString('base64')}`);
    });

    it('keeps the content type set for a body', async () => {
        await callUpdateWebhook(
            webhook(webhookUrl(), {
                VRCX_UPDATE_WEBHOOK_HEADERS: 'content-type: text/plain',
                VRCX_UPDATE_WEBHOOK_BODY: 'update'
            })
        );
        expect(requests[0]).toMatchObject({ body: 'update', headers: { 'content-type': 'text/plain' } });
    });

    it.each([
        ['VRCX_UPDATE_WEBHOOK_METHOD', { VRCX_UPDATE_WEBHOOK_METHOD: `DELETE ${SECRET}` }],
        ['VRCX_UPDATE_WEBHOOK_HEADERS', { VRCX_UPDATE_WEBHOOK_HEADERS: `Bearer ${SECRET}` }],
        ['VRCX_UPDATE_WEBHOOK_HEADERS', { VRCX_UPDATE_WEBHOOK_HEADERS: `Bad Name: ${SECRET}` }],
        ['VRCX_UPDATE_WEBHOOK_BODY', { VRCX_UPDATE_WEBHOOK_METHOD: 'GET', VRCX_UPDATE_WEBHOOK_BODY: SECRET }]
    ])('is off, and warned about without its value, when %s cannot be used', (name, env) => {
        const all = { VRCX_UPDATE_WEBHOOK_URL: webhookUrl(), ...env };
        expect(updateWebhook(all)).toBeNull();
        warnInvalidUpdateWebhook(all);
        expect(output).toContain(name);
        expectSecretKept();
    });

    it('gets the version of the update being offered when someone presses', async () => {
        vi.stubEnv('VRCX_UPDATE_WEBHOOK_BODY', '{"version":"{version}"}');
        expect(await requestServerUpdate(repository)).toEqual({ state: 'asked' });
        expect(JSON.parse(requests[0].body)).toEqual({ version: '20261114.26.0' });
        expectSecretKept();
    });
});

describe('calling the webhook', () => {
    it('POSTs with no body', async () => {
        expect(await callUpdateWebhook(webhook())).toEqual({ asked: true });
        expect(requests).toEqual([
            expect.objectContaining({ method: 'POST', url: `/api/stacks/webhooks/${SECRET}`, body: '' })
        ]);
        expect(requests[0].headers['content-length']).toBe('0');
    });

    it.each([400, 401, 404, 409, 500, 503])('fails on a %i', async (status) => {
        answer = (_req, res) => res.writeHead(status).end(`no such webhook ${SECRET}`);
        const result = await callUpdateWebhook(webhook());
        expect(result).toEqual({ asked: false, reason: 'status', detail: String(status) });
    });

    it.each([301, 302, 307, 308])('does not follow a %i', async (status) => {
        answer = (_req, res) => res.writeHead(status, { Location: `${origin()}/elsewhere/${SECRET}` }).end();
        expect(await callUpdateWebhook(webhook())).toEqual({
            asked: false,
            reason: 'redirect',
            detail: String(status)
        });
        expect(requests).toHaveLength(1);
    });

    it('counts a connection dropped after the request as asked', async () => {
        answer = (req) => req.socket.destroy();
        expect(await callUpdateWebhook(webhook())).toEqual({ asked: true });
        expect(requests).toHaveLength(1);
    });

    it('counts no answer as asked, and leaves the request open', async () => {
        let closed = false;
        answer = (req) => req.socket.on('close', () => (closed = true));
        expect(await callUpdateWebhook(webhook(), { timeoutMs: 100 })).toEqual({ asked: true });
        expect(requests).toHaveLength(1);
        expect(closed).toBe(false);
    });

    it('fails when nothing listens there', async () => {
        const url = webhook();
        fake.close();
        await once(fake, 'close');
        expect(await callUpdateWebhook(url)).toEqual({
            asked: false,
            reason: 'unreachable',
            detail: 'ECONNREFUSED'
        });
    });

    it('fails on an https address that does not speak TLS', async () => {
        const url = webhook(webhookUrl().replace('http:', 'https:'));
        expect(await callUpdateWebhook(url)).toMatchObject({ asked: false, reason: 'tls' });
        expect(requests).toEqual([]);
    });

    it('takes a certificate it cannot verify only when told to', async () => {
        const received: string[] = [];
        const secure = https.createServer(BAD_CERTIFICATE, (req, res) => {
            received.push(req.method);
            res.writeHead(202).end();
        });
        secure.listen(0, '127.0.0.1');
        await once(secure, 'listening');
        try {
            const url = `https://127.0.0.1:${(secure.address() as AddressInfo).port}/hook/${SECRET}`;
            const call = (env?: Record<string, string>) => callUpdateWebhook(webhook(url, env));
            expect(await call()).toMatchObject({ asked: false, reason: 'tls' });
            expect(await call({ VRCX_UPDATE_WEBHOOK_INSECURE_TLS: '0' })).toMatchObject({ reason: 'tls' });
            expect(received).toEqual([]);
            expect(await call({ VRCX_UPDATE_WEBHOOK_INSECURE_TLS: '1' })).toEqual({ asked: true });
            expect(received).toEqual(['POST']);
            // Not remembered for a later call without it.
            expect(await call()).toMatchObject({ reason: 'tls' });
        } finally {
            secure.closeAllConnections();
            secure.close();
        }
    });

    it.each([
        ['ENOTFOUND', 'unreachable', 'ENOTFOUND'],
        ['EAI_AGAIN', 'unreachable', 'EAI_AGAIN'],
        ['ECONNRESET', 'unreachable', 'ECONNRESET'],
        ['DEPTH_ZERO_SELF_SIGNED_CERT', 'tls', 'DEPTH_ZERO_SELF_SIGNED_CERT'],
        ['ERR_TLS_CERT_ALTNAME_INVALID', 'tls', 'ERR_TLS_CERT_ALTNAME_INVALID'],
        [`https://portainer.example/${SECRET}`, 'unreachable', 'unknown error'],
        [undefined, 'unreachable', 'unknown error']
    ])('names an error before the request was sent by its code only (%s)', async (code, reason, detail) => {
        vi.spyOn(https, 'request').mockImplementation((() => {
            const req = Object.assign(new EventEmitter(), { end() {}, destroy() {} });
            const err = Object.assign(new Error(`failed: https://portainer.example/${SECRET}`), { code });
            queueMicrotask(() => req.emit('error', err));
            return req;
        }) as any);
        const result = await callUpdateWebhook(webhook(`https://portainer.example/${SECRET}`));
        expect(result).toEqual({ asked: false, reason, detail });
    });

    it('fails when it cannot connect in time', async () => {
        const destroy = vi.fn();
        vi.spyOn(https, 'request').mockImplementation((() =>
            Object.assign(new EventEmitter(), { end() {}, destroy })) as any);
        const result = await callUpdateWebhook(webhook('https://portainer.example/hook'), { timeoutMs: 20 });
        expect(result).toEqual({ asked: false, reason: 'unreachable', detail: 'timeout' });
        expect(destroy).toHaveBeenCalled();
    });
});

describe('a press', () => {
    const press = () => requestServerUpdate(repository);

    it('asks the webhook and stores when, before calling it', async () => {
        let stored: string | undefined;
        answer = (_req, res) => {
            stored = config.get(ASKED_AT_KEY);
            res.writeHead(204).end();
        };
        expect(await press()).toEqual({ state: 'asked' });
        expect(Math.abs(Number(stored) - Date.now())).toBeLessThan(5000);
        expectSecretKept();
    });

    it('is refused with no webhook, or an unusable one', async () => {
        for (const value of [undefined, `ftp://portainer.example/${SECRET}`]) {
            vi.stubEnv('VRCX_UPDATE_WEBHOOK_URL', value);
            // oxlint-disable-next-line eslint/no-await-in-loop -- one press at a time is the case under test
            expect(await press()).toEqual({ state: 'notConfigured' });
        }
        expect(requests).toEqual([]);
    });

    it('is refused when there is no update', async () => {
        release.serverUpdate = undefined;
        expect(await press()).toEqual({ state: 'noUpdate' });
        expect(requests).toEqual([]);
        expect(config.size).toBe(0);
    });

    it('reaches the webhook once for any number at once, and again only after five minutes', async () => {
        const replies = await Promise.all(Array.from({ length: 20 }, press));
        expect(new Set(replies.map(({ state }) => state))).toEqual(new Set(['asked']));
        expect(await press()).toEqual({ state: 'alreadyAsked' });
        expect(requests).toHaveLength(1);

        config.set(ASKED_AT_KEY, String(Date.now() - ASK_INTERVAL_MS + 5000));
        expect(await press()).toEqual({ state: 'alreadyAsked' });
        config.set(ASKED_AT_KEY, String(Date.now() - ASK_INTERVAL_MS - 1));
        expect(await press()).toEqual({ state: 'asked' });
        expect(requests).toHaveLength(2);
    });

    it('is not blocked by a time from a clock that ran ahead', async () => {
        config.set(ASKED_AT_KEY, String(Date.now() + 86_400_000));
        expect(await press()).toEqual({ state: 'asked' });
    });

    it('may be tried again at once after the webhook refused it', async () => {
        answer = (_req, res) => res.writeHead(404).end();
        const reply = await press();
        expect(reply).toEqual({ state: 'failed', reason: 'status', detail: '404' });
        expect(output).toContain('The update webhook could not be used');
        expectSecretKept(reply);
        answer = (_req, res) => res.writeHead(204).end();
        expect(await press()).toEqual({ state: 'asked' });
    });

    it('keeps the address out of a failure to reach it', async () => {
        fake.close();
        await once(fake, 'close');
        const reply = await press();
        expect(reply).toMatchObject({ state: 'failed', detail: 'ECONNREFUSED' });
        expectSecretKept(reply);
    });
});

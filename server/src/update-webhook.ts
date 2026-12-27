/**
 * The webhook that updates this server (`VRCX_UPDATE_WEBHOOK_URL`): a request the operator configured, to whatever
 * pulls the image and starts the server on it. By default a POST with no body, as Portainer's stack webhooks take; the
 * method, headers and body can be set for services that need others.
 *
 * Whoever knows the URL or a token in a header can redeploy the server, so they are passwords: no log line, error or
 * reply here is built from them, nor from a request error's message, which can hold the host.
 */
import http from 'node:http';
import https from 'node:https';

import { log } from './log.ts';
import type { WebhookFailure } from '../../shared/protocol/update-info.ts';

/** How long the webhook may take to answer, connecting included. */
export const WEBHOOK_TIMEOUT_MS = 10_000;
/** How long an unanswered request is left open: closing it could stop the update it started. */
const ABANDONED_REQUEST_MS = 5 * 60_000;

export type UpdateWebhook = {
    url: URL;
    method: string;
    headers: Record<string, string>;
    body: string;
    insecureTls: boolean;
};

const METHODS = ['POST', 'GET', 'PUT', 'PATCH'];

/** `Name: value` lines. A header the request itself decides (its length and framing) is dropped. Throws on a bad one. */
function parseHeaders(text: string): Headers {
    const headers = new Headers();
    for (const line of text.split(/\r?\n/).filter((entry) => entry.trim())) {
        const colon = line.indexOf(':');
        headers.append(line.slice(0, Math.max(colon, 0)).trim(), line.slice(colon + 1).trim());
    }
    for (const name of ['content-length', 'transfer-encoding', 'connection']) {
        headers.delete(name);
    }
    return headers;
}

/**
 * Reads the `VRCX_UPDATE_WEBHOOK_*` settings. A `problem` never repeats a value, since each may hold a secret.
 *
 * @param version What `{version}` in the URL and the body stands for
 */
function readWebhook(env: NodeJS.ProcessEnv, version: string): UpdateWebhook | { problem: string } | null {
    const address = env.VRCX_UPDATE_WEBHOOK_URL?.trim();
    if (!address) {
        return null;
    }
    const fill = (text: string) => text.replaceAll('{version}', version);
    const url = URL.parse(fill(address));
    if (url?.protocol !== 'http:' && url?.protocol !== 'https:') {
        return { problem: 'VRCX_UPDATE_WEBHOOK_URL is not an http:// or https:// URL' };
    }
    const method = env.VRCX_UPDATE_WEBHOOK_METHOD?.trim().toUpperCase() || 'POST';
    if (!METHODS.includes(method)) {
        return { problem: `VRCX_UPDATE_WEBHOOK_METHOD is not one of ${METHODS.join(', ')}` };
    }
    const body = fill(env.VRCX_UPDATE_WEBHOOK_BODY?.trim() ?? '');
    if (body && method === 'GET') {
        return { problem: 'VRCX_UPDATE_WEBHOOK_BODY is set, but a GET has no body' };
    }
    let headers: Headers;
    try {
        headers = parseHeaders(env.VRCX_UPDATE_WEBHOOK_HEADERS ?? '');
    } catch {
        return { problem: 'VRCX_UPDATE_WEBHOOK_HEADERS is not made of "Name: value" lines' };
    }
    if (body && !headers.has('content-type')) {
        headers.set('content-type', 'application/json');
    }
    if (!headers.has('user-agent')) {
        headers.set('user-agent', 'vrcx-headless-server');
    }
    if (method !== 'GET') {
        headers.set('content-length', String(Buffer.byteLength(body)));
    }
    // Only this request skips the check: NODE_TLS_REJECT_UNAUTHORIZED would skip it for VRChat and GitHub too.
    const insecureTls = env.VRCX_UPDATE_WEBHOOK_INSECURE_TLS?.trim() === '1';
    return { url, method, headers: Object.fromEntries(headers), body, insecureTls };
}

/** The configured webhook, or null when there is none or its settings cannot be used. */
export function updateWebhook(env: NodeJS.ProcessEnv = process.env, version = '0.0.0'): UpdateWebhook | null {
    const webhook = readWebhook(env, version);
    return webhook && 'url' in webhook ? webhook : null;
}

/** Tells the operator at start that the settings cannot be used, without repeating them. */
export function warnInvalidUpdateWebhook(env: NodeJS.ProcessEnv = process.env): void {
    const webhook = readWebhook(env, '0.0.0');
    if (webhook && 'problem' in webhook) {
        log.warn(
            `${webhook.problem}, so the update webhook is ignored and the app offers no "Update server" button. ` +
                'The value is not shown here because it may be a secret.'
        );
    }
}

export type WebhookResult = { asked: true } | ({ asked: false } & WebhookFailure);

const TLS_CODE = /CERT|SELF_SIGNED|UNABLE_TO|TLS|SSL|EPROTO/;

function failureOf(err: unknown): WebhookFailure {
    const code = (err as { code?: unknown } | null)?.code;
    // A code is a constant; anything else could hold the address.
    const detail = typeof code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(code) ? code : 'unknown error';
    return { reason: TLS_CODE.test(detail) ? 'tls' : 'unreachable', detail };
}

/**
 * Sends the webhook's request, following no redirect.
 *
 * The container this runs in may be stopped by the very update it asks for, so once the request has been sent, no
 * answer counts as asked. An answer that says no, and any failure before the request was sent, does not.
 */
export function callUpdateWebhook(
    { url, method, headers, body, insecureTls }: UpdateWebhook,
    { timeoutMs = WEBHOOK_TIMEOUT_MS }: { timeoutMs?: number } = {}
): Promise<WebhookResult> {
    return new Promise((resolve) => {
        let sent = false;
        let req: http.ClientRequest;
        try {
            req =
                url.protocol === 'https:'
                    ? https.request(url, { method, headers, rejectUnauthorized: !insecureTls })
                    : http.request(url, { method, headers });
        } catch (err) {
            resolve({ asked: false, ...failureOf(err) });
            return;
        }
        const timer = setTimeout(() => {
            if (sent) {
                resolve({ asked: true });
                // Nothing may keep the process alive for it, nor hold it open for ever.
                req.socket?.unref();
                setTimeout(() => req.destroy(), ABANDONED_REQUEST_MS).unref();
            } else {
                resolve({ asked: false, reason: 'unreachable', detail: 'timeout' });
                req.destroy();
            }
        }, timeoutMs);
        // Fires once the socket, TLS included, has taken the request.
        req.on('finish', () => {
            sent = true;
        });
        // Stays for the errors after the answer or the timeout.
        req.on('error', (err) => {
            clearTimeout(timer);
            resolve(sent ? { asked: true } : { asked: false, ...failureOf(err) });
        });
        req.on('response', (res) => {
            clearTimeout(timer);
            res.on('error', () => {});
            res.resume();
            const status = res.statusCode ?? 0;
            if (status >= 200 && status < 300) {
                resolve({ asked: true });
            } else {
                const redirected = status >= 300 && status < 400;
                resolve({ asked: false, reason: redirected ? 'redirect' : 'status', detail: String(status) });
            }
        });
        req.end(body);
    });
}

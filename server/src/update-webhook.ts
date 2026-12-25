/**
 * The webhook that updates this server (`VRCX_UPDATE_WEBHOOK_URL`): a URL the operator configured, such as a Portainer
 * stack webhook, that answers a POST by pulling the image and starting the server on it.
 *
 * Whoever knows the URL can redeploy the server, so it is a password: no log line, error or reply here is built from
 * it, nor from a request error's message, which can hold its host.
 */
import http from 'node:http';
import https from 'node:https';

import { log } from './log.ts';
import type { WebhookFailure } from '../../shared/protocol/update-info.ts';

/** How long the webhook may take to answer, connecting included. */
export const WEBHOOK_TIMEOUT_MS = 10_000;
/** How long an unanswered request is left open: closing it could stop the update it started. */
const ABANDONED_REQUEST_MS = 5 * 60_000;

/** The configured webhook, or null when there is none or it is not an http(s) URL. */
export function updateWebhook(env: NodeJS.ProcessEnv = process.env): URL | null {
    const url = URL.parse(env.VRCX_UPDATE_WEBHOOK_URL?.trim() ?? '');
    return url?.protocol === 'http:' || url?.protocol === 'https:' ? url : null;
}

/** Tells the operator at start that the value cannot be used, without repeating it. */
export function warnInvalidUpdateWebhook(env: NodeJS.ProcessEnv = process.env): void {
    if (env.VRCX_UPDATE_WEBHOOK_URL?.trim() && !updateWebhook(env)) {
        log.warn(
            'VRCX_UPDATE_WEBHOOK_URL is not an http:// or https:// URL, so it is ignored and the app offers no ' +
                '"Update server" button. Its value is not shown here because it is a secret.'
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
 * POSTs to the webhook, with no body and following no redirect.
 *
 * The container this runs in may be stopped by the very update it asks for, so once the request has been sent, no
 * answer counts as asked. An answer that says no, and any failure before the request was sent, does not.
 */
export function callUpdateWebhook(
    url: URL,
    { timeoutMs = WEBHOOK_TIMEOUT_MS }: { timeoutMs?: number } = {}
): Promise<WebhookResult> {
    return new Promise((resolve) => {
        let sent = false;
        let req: http.ClientRequest;
        try {
            req = (url.protocol === 'https:' ? https : http).request(url, {
                method: 'POST',
                headers: { 'Content-Length': 0, 'User-Agent': 'vrcx-headless-server' }
            });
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
        req.end();
    });
}

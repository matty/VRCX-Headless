/**
 * What every browser test needs to sign in to the real `serve` and load the
 * app: the settings a real install has stored, a watch on everything that
 * goes wrong on the page, answers for the hosts upstream reaches that are not
 * on loopback, and the sign-in itself.
 */
import { INSECURE_HOST } from '../../../playwright.config.ts';
import { DatabaseSync } from 'node:sqlite';

import { expect, type ConsoleMessage, type Page, type Request, type Response } from '@playwright/test';

import { generateTotpCode } from '../../src/totp.ts';
import type { ServerUnderTest } from '../harness/index.ts';

/** The requests the sign-in page makes whose refusal is its answer: no session yet, and TOTP already set up. */
const SIGN_IN_PROBES: Record<string, number> = { '/api/web/session/refresh': 401, '/api/totp/setup': 403 };

/**
 * Hosts upstream reaches through the server's `webapi` target that are not VRChat's API, answered as they would
 * be: the harness keeps every request on loopback, and a refused one is an upstream unhandled rejection.
 */
const OFF_LOOPBACK_REPLIES: Record<string, string> = {
    'status.vrchat.com': JSON.stringify({
        page: { updated_at: '2026-12-01T00:00:00.000Z' },
        status: { description: 'All Systems Operational', indicator: 'none' }
    }),
    // Upstream's own release check (the fork's updater asks the server): no release named, so it offers nothing.
    'api0.vrcx.app': '{}'
};

/** Writes settings into the template database as a real install stores them. */
export function seedSettings(databasePath: string, settings: Record<string, string>) {
    const db = new DatabaseSync(databasePath);
    try {
        const insert = db.prepare('INSERT OR REPLACE INTO configs (key, value) VALUES (?, ?)');
        for (const [key, value] of Object.entries(settings)) {
            insert.run(`config:${key.toLowerCase()}`, value);
        }
    } finally {
        db.close();
    }
}

/**
 * The address a browser opens the server on. As an owner opens it on their network: plain HTTP on a name that is
 * not localhost, so the page is not a secure context and lacks APIs such as crypto.randomUUID. WebKit has no
 * switch that resolves a name to loopback, so it opens 127.0.0.1, which it treats as secure.
 */
export function serverOrigin(server: ServerUnderTest, browserName: string): string {
    return browserName === 'webkit' ? server.origin : server.origin.replace('127.0.0.1', INSECURE_HOST);
}

export type ProblemWatch = { problems: string[]; signedIn: () => void };

/** Everything that went wrong on the page, collected as it happens. */
export function watchForProblems(page: Page, origin: string): ProblemWatch {
    const problems: string[] = [];
    let signedIn = false;
    const isProbe = (url: string, status?: number) => {
        const { origin: from, pathname } = new URL(url);
        return !signedIn && from === origin && (status === undefined || SIGN_IN_PROBES[pathname] === status);
    };
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('console', (message: ConsoleMessage) => {
        if (message.type() !== 'error') {
            return;
        }
        // The browser's own line for a probe's refusal, which it logs as an error.
        const { url } = message.location();
        if (url && isProbe(url) && /status of (401|403)/.test(message.text())) {
            return;
        }
        problems.push(`console error: ${message.text()}`);
    });
    page.on('response', (response: Response) => {
        if (response.status() >= 400 && !isProbe(response.url(), response.status())) {
            problems.push(`${response.status()} ${response.request().method()} ${response.url()}`);
        }
    });
    page.on('requestfailed', (request: Request) =>
        problems.push(`failed ${request.method()} ${request.url()}: ${request.failure()?.errorText}`)
    );
    return {
        problems,
        signedIn: () => {
            signedIn = true;
        }
    };
}

/** Answers `webapi.Execute` calls to the hosts above in the page, before they reach the server. */
export async function answerOffLoopbackRequests(page: Page, unexpected: string[]) {
    await page.route('**/api/rpc', async (route) => {
        const body = route.request().postDataJSON();
        const url = body?.target === 'webapi' && body.method === 'Execute' ? body.args?.[0]?.url : undefined;
        const host = typeof url === 'string' ? new URL(url).hostname : null;
        if (host === null || host === '127.0.0.1' || host === 'localhost' || host === INSECURE_HOST) {
            await route.continue();
            return;
        }
        if (!(host in OFF_LOOPBACK_REPLIES)) {
            unexpected.push(url);
            await route.continue();
            return;
        }
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true, result: { Item1: 200, Item2: OFF_LOOPBACK_REPLIES[host] } })
        });
    });
}

/** Opens the server's sign-in form (already at `origin`) and signs in with a TOTP code. */
export async function signIn(page: Page, server: ServerUnderTest, watch: ProblemWatch) {
    const code = page.locator('input[autocomplete="one-time-code"]');
    await expect(code).toBeVisible();
    await code.fill(generateTotpCode(server.totpSecret));
    const signedIn = page.waitForResponse((response) => response.url().endsWith('/api/web/login') && response.ok());
    await page.getByRole('button', { name: 'Connect' }).click();
    await signedIn;
    watch.signedIn();
}

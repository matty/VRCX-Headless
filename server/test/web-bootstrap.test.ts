// @vitest-environment jsdom
/**
 * The browser client's entry, client-web/bootstrap.ts: it loads the real app
 * (vrcx-patched/src/app.js) only once the server accepts the session cookie, and shows
 * the TOTP login form otherwise.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ loaded: vi.fn() }));

vi.mock('../../vrcx-patched/src/app.js', () => {
    app.loaded();
    return {};
});
vi.mock('qrcode-generator', () => ({
    default: () => ({ addData() {}, make() {}, createDataURL: () => 'data:image/gif;base64,' })
}));

const syncLink = vi.hoisted(() => ({ start: vi.fn(), installLink: vi.fn() }));
vi.mock('../../client-web/shims/install-link.ts', () => ({
    installLink: syncLink.installLink.mockImplementation(() => ({ start: syncLink.start }))
}));

function stubFetch(routes: Record<string, { status: number; body?: unknown }>) {
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => {
            const route = routes[url] ?? { status: 404 };
            return {
                status: route.status,
                ok: route.status < 400,
                json: async () => route.body ?? {}
            };
        })
    );
}

describe('web client bootstrap', () => {
    beforeEach(() => {
        vi.resetModules();
        app.loaded.mockClear();
        syncLink.start.mockClear();
        syncLink.installLink.mockClear();
        document.body.innerHTML = '<div id="root"></div>';
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('starts the app and the sync link when the session refresh succeeds', async () => {
        stubFetch({ '/api/web/session/refresh': { status: 200 } });
        await import('../../client-web/bootstrap.ts');
        await vi.waitFor(() => expect(app.loaded).toHaveBeenCalledOnce());
        expect(syncLink.installLink).toHaveBeenCalledOnce();
        expect(syncLink.start).toHaveBeenCalledOnce();
    });

    it('installs the link before the app, and connects it only once there is a session', async () => {
        stubFetch({
            '/api/web/session/refresh': { status: 401 },
            '/api/totp/setup': { status: 403 }
        });
        await import('../../client-web/bootstrap.ts');
        await vi.waitFor(() => expect(document.querySelector('#root form')).not.toBeNull());
        expect(syncLink.installLink).toHaveBeenCalledOnce();
        expect(syncLink.start).not.toHaveBeenCalled();
    });

    it('shows the login form, not the app, without a session', async () => {
        stubFetch({
            '/api/web/session/refresh': { status: 401 },
            '/api/totp/setup': { status: 403 }
        });
        await import('../../client-web/bootstrap.ts');
        await vi.waitFor(() => expect(document.querySelector('#root form')).not.toBeNull());
        expect(app.loaded).not.toHaveBeenCalled();
    });

    it.each([
        ['Invalid code', 'Wrong code.'],
        ['This code has already been used.', 'This code has already been used.']
    ])('answers a refused code (%s) with "%s"', async (error, shown) => {
        stubFetch({
            '/api/web/session/refresh': { status: 401 },
            '/api/totp/setup': { status: 403 },
            '/api/web/login': { status: 401, body: { ok: false, error } }
        });
        await import('../../client-web/bootstrap.ts');
        const form = await vi.waitFor(() => {
            const found = document.querySelector<HTMLFormElement>('#root form');
            expect(found).not.toBeNull();
            return found;
        });
        form.querySelector('input').value = '123456';
        form.dispatchEvent(new Event('submit', { cancelable: true }));
        await vi.waitFor(() => expect(document.querySelector('#root form')?.textContent).toContain(shown));
        expect(app.loaded).not.toHaveBeenCalled();
    });

    it.each([
        ['Invalid code', "That code didn't match."],
        ['Already configured', 'Already configured'],
        ['Cross-origin request refused', 'Cross-origin request refused']
    ])('answers a refused enrolment (%s) with "%s"', async (error, shown) => {
        stubFetch({
            '/api/web/session/refresh': { status: 401 },
            '/api/totp/setup': { status: 200, body: { ok: true, secret: 'SECRET', uri: 'otpauth://totp/x' } },
            '/api/web/totp/confirm': { status: 403, body: { ok: false, error } }
        });
        await import('../../client-web/bootstrap.ts');
        const form = await vi.waitFor(() => {
            const found = document.querySelector<HTMLFormElement>('#root form');
            expect(found).not.toBeNull();
            return found;
        });
        form.querySelector('input').value = '123456';
        form.dispatchEvent(new Event('submit', { cancelable: true }));
        await vi.waitFor(() => expect(document.querySelector('#root form')?.textContent).toContain(shown));
        expect(app.loaded).not.toHaveBeenCalled();
    });

    it('shows the login form with the error when the server cannot be reached', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
        await import('../../client-web/bootstrap.ts');
        await vi.waitFor(() => expect(document.querySelector('#root form')?.textContent).toContain('Failed to fetch'));
        expect(app.loaded).not.toHaveBeenCalled();
    });
});

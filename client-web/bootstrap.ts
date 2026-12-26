/**
 * The web client's real entry point (`client-web/index.html`'s
 * `<script type="module" src="./bootstrap.ts">`) — deliberately separate
 * from `src/app.js` (the real, unmodified upstream entry) rather than an
 * edit to it or to `src/App.vue`. `src/app.js` top-level-awaits
 * `initPlugins()`/`initPiniaPlugins()` and creates the real Vue app the
 * moment it's imported — there is no hook inside it to gate on. So instead,
 * this file gates *whether `src/app.js` gets imported at all*: render a
 * minimal TOTP form, and only `import('../vrcx-patched/src/app.js')` once `/api/login`
 * has set a valid session cookie. Everything the real app needs
 * (stores, `App.vue`, the router) stays completely untouched.
 *
 * Originally a static password form; replaced with a TOTP code (RFC 6238,
 * `server/src/totp.ts`) at the user's request. `/api/totp/setup` doubles as
 * a "is this server already enrolled?" probe (its status code *is* the
 * answer — 200 means no, 403 means yes), so first-run enrollment (QR code +
 * confirm code, this file) and every later login (just a code) share the
 * same entry point without a separate "is this the first visit" flag
 * anywhere. Deliberately one-shot: once enrolled, the server refuses both
 * TOTP routes unconditionally (`server/src/http-server.ts`), so this file
 * never has an opportunity to show the secret/QR again after the first
 * successful confirmation — rotating is `setup-totp`-CLI-only from then on.
 *
 * Also puts the page on the sync link before that import
 * (`shims/install-link.ts`): upstream's pipeline socket becomes a stand-in
 * fed by `/api/sync`, and the link is started once the session exists.
 */
// The package's types declare only the default export.
// oxlint-disable-next-line import/no-named-as-default
import qrcode from 'qrcode-generator';

import { installLink } from './shims/install-link.ts';

const root = document.getElementById('root');

const syncLink = installLink({ validate: Boolean(import.meta.env?.DEV) });

/** @param className Styled in index.html, under `.sign-in` */
function create<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className = '', text = '') {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
}

/** Replaces what is shown: the heading, then the form. */
function showScreen(title: string, form: HTMLFormElement) {
    const icon = create('img');
    icon.src = new URL('../vrcx-patched/images/VRCX.png', import.meta.url).href;
    icon.alt = '';
    const words = create('div');
    words.append(create('h1', '', title), create('p', 'muted ellipsis', location.host));
    const heading = create('header', 'heading');
    heading.append(icon, words);
    const screen = create('main', 'screen');
    screen.append(heading, form);
    const page = create('div', 'sign-in');
    page.append(screen);
    root.replaceChildren(page);
}

function createSubmit(text: string) {
    const button = create('button', 'primary', text);
    button.type = 'submit';
    return button;
}

function createField(text: string, input: HTMLInputElement) {
    const label = create('label', '', text);
    label.append(input);
    return label;
}

function createError(message?: string) {
    const error = create('p', 'error', message);
    error.setAttribute('role', 'alert');
    error.hidden = !message;
    return error;
}

/**
 * A 6-digit code input with the exact hints password managers (Bitwarden,
 * 1Password, …) key off of to recognize and autofill a TOTP field.
 */
function createCodeInput(): HTMLInputElement {
    const input = create('input', 'code');
    input.type = 'text';
    input.name = 'otp';
    input.autocomplete = 'one-time-code';
    input.inputMode = 'numeric';
    input.pattern = '[0-9]*';
    input.maxLength = 6;
    return input;
}

function renderLoginForm(error?: string) {
    const input = createCodeInput();
    const field = createField('6-digit code', input);
    const button = createSubmit('Connect');
    const form = create('form', 'panel');
    form.append(field, createError(error), button);

    // When the server has a provider configured (VRCX_OIDC_*) it *replaces*
    // the code: only "Sign in with <provider>" is shown. A plain link: the
    // whole flow is redirects, and the session cookie comes back on the
    // callback like the TOTP route's. Hidden until the answer is in, so the
    // code field never flashes up first.
    form.style.visibility = 'hidden';
    void (async () => {
        try {
            const response = await fetch('/api/oidc/config', { credentials: 'same-origin' });
            const config = response.ok ? await response.json() : null;
            if (config?.enabled && form.isConnected) {
                field.remove();
                const link = create('a', 'primary', `Sign in with ${config.name ?? 'single sign-on'}`);
                link.href = '/api/web/oidc/start';
                button.replaceWith(link);
            }
        } catch {
            // An older server without the route: the code form stays.
        } finally {
            form.style.visibility = '';
            input.focus();
        }
    })();

    form.addEventListener('submit', (submitEvent) => {
        submitEvent.preventDefault();
        button.disabled = true;
        void (async () => {
            try {
                if (await login(input.value)) {
                    startApp();
                } else {
                    renderLoginForm('Wrong code.');
                }
            } catch (err) {
                renderLoginForm(err.message ?? 'Could not reach the server.');
            }
        })();
    });

    showScreen('Sign in to your server', form);
}

/**
 * First-run enrollment: a QR code for `uri` (any TOTP app — Bitwarden,
 * Google Authenticator, 1Password, Authy, …), the raw secret for manual
 * entry, and a confirm-code field proving it was actually scanned/entered
 * correctly before anything is persisted server-side.
 */
function renderSetupForm(secret: string, uri: string, error?: string) {
    const qr = qrcode(0, 'M');
    qr.addData(uri);
    qr.make();
    const qrImage = create('img', 'qr');
    qrImage.src = qr.createDataURL(6, 4);
    qrImage.alt = 'TOTP QR code';

    const input = createCodeInput();
    const button = createSubmit('Confirm');
    const form = create('form', 'panel');
    form.append(
        create('p', '', 'Scan this with a 2FA app, then enter the current code to confirm.'),
        qrImage,
        create('p', 'muted small secret', secret),
        createField('6-digit code', input),
        createError(error),
        button
    );

    form.addEventListener('submit', (submitEvent) => {
        submitEvent.preventDefault();
        button.disabled = true;
        void (async () => {
            try {
                if (await confirmSetup(secret, input.value)) {
                    startApp();
                } else {
                    renderSetupForm(secret, uri, "That code didn't match.");
                }
            } catch (err) {
                renderSetupForm(secret, uri, err.message ?? 'Could not reach the server.');
            }
        })();
    });

    showScreen('Set up your server', form);
    input.focus();
}

/** @throws The server's own words, when it refused a code for more than being wrong */
async function throwUnlessWrongCode(response: Response) {
    if (response.ok) {
        return;
    }
    const body = await response.json().catch(() => null);
    if (body?.error && body.error !== 'Invalid code') {
        throw new Error(body.error);
    }
}

/** @returns Whether the code signed in */
async function login(code: string): Promise<boolean> {
    // /api/web/login, not /api/login: the cookie-only mirror never hands
    // the raw session token back in the response body — the whole point
    // of an HttpOnly cookie is defeated if the same response that sets it
    // also puts the value somewhere this very fetch() call's JS can read
    // it. See server/src/http-server.ts's sendNewSession() doc comment.
    const response = await fetch('/api/web/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
    });
    await throwUnlessWrongCode(response);
    return response.ok;
}

async function confirmSetup(secret: string, code: string): Promise<boolean> {
    const response = await fetch('/api/web/totp/confirm', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret, code })
    });
    await throwUnlessWrongCode(response);
    return response.ok;
}

/**
 * `/api/totp/setup`'s status code doubles as "is this server already
 * enrolled?" — 200 means no (and hands back a fresh secret + QR URI to
 * enroll with), 403 means yes (nothing to do here but log in normally).
 */
async function checkTotpSetupNeeded(): Promise<{ needed: true; secret: string; uri: string } | { needed: false }> {
    const response = await fetch('/api/totp/setup', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
    });
    if (response.status === 403) {
        return { needed: false };
    }
    const body = await response.json();
    if (!response.ok || !body.ok) {
        throw new Error(body.error ?? 'Could not reach the server.');
    }
    return { needed: true, secret: body.secret, uri: body.uri };
}

/**
 * Rotates the existing session cookie (from a previous visit) into a fresh
 * one with a full new expiry (`server/src/http-server.ts`'s
 * `/api/session/refresh`, `server/src/http-auth.ts`'s `SESSION_TTL_MS`) —
 * reusing the request as both "is there still a valid session?" and "reset
 * its clock" rather than a separate read-only probe, so simply reopening
 * the tab within the window keeps sliding it forward instead of counting
 * down from the original login. 401 means no session yet (or it finally
 * expired), anything else means the login form can be skipped entirely.
 * The new cookie is set by the response's `Set-Cookie` header; nothing
 * here needs to touch the token itself.
 */
async function refreshSession(): Promise<boolean> {
    // /api/web/session/refresh — see login()'s comment above. This is the
    // one both clients hit on every single launch, so it's the route
    // where never handing the token to browser JS matters most.
    const response = await fetch('/api/web/session/refresh', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
    });
    return response.status !== 401;
}

function startApp() {
    void syncLink.start();
    import('../vrcx-patched/src/app.js').catch((err) => {
        console.error('Could not load the app:', err);
    });
}

void (async () => {
    try {
        if (await refreshSession()) {
            startApp();
            return;
        }
        const status = await checkTotpSetupNeeded();
        if (status.needed) {
            renderSetupForm(status.secret, status.uri);
        } else {
            renderLoginForm();
        }
    } catch (err) {
        renderLoginForm(err.message ?? 'Could not reach the server.');
    }
})();

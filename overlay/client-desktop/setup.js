/**
 * The desktop client's server-connection gate (phase 5) —
 * `client-desktop/setup.html`'s real entry, loaded by
 * `src-electron/main.js`'s `loadServerSetup()` whenever there's no already-
 * connected, still-valid server session. Same hand-rolled-DOM approach as
 * `client-web/bootstrap.ts`'s login form (no dependency on `src/**`, no
 * Vite build), styled in `setup.html` after the New UI (docs/new-ui.md),
 * plus a server URL step first — "always external" (decided with the user)
 * means there's no same-origin default to assume.
 *
 * Mirrors `client-web/bootstrap.ts`'s TOTP flow exactly (same one-shot
 * enrollment design, same `checkTotpSetupNeeded` status-code convention),
 * just routed through `window.vrcxDesktopAgent` (main-process IPC) instead
 * of same-origin `fetch`, and with a Server URL field first since there's
 * no origin to assume.
 *
 * `qrcode` is a plain global here, not an ES import — this page has no
 * Vite build step (`client-desktop/setup.html`'s own comment explains why
 * a bundler-style bare specifier can't be used).
 */
/* global qrcode */

const root = document.getElementById('root');

/** Lucide's, as in the app. */
const ICONS = {
    server: '<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6 6h.01M6 18h.01"/>',
    open: '<path d="m9 18 6-6-6-6"/>',
    add: '<path d="M5 12h14M12 5v14"/>',
    computer: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8M12 17v4"/>'
};

/** @param {keyof typeof ICONS} name */
function createIcon(name) {
    const template = document.createElement('template');
    template.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
    return template.content.firstChild;
}

/**
 * @param {string} tag
 * @param {string} [className] Styled in setup.html
 * @param {string} [text]
 * @returns {any}
 */
function create(tag, className = '', text = '') {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
}

/**
 * @param {string} text
 * @param {() => void} [onClick] None for a form's own button, which submits it
 * @param {string} [className]
 * @returns {HTMLButtonElement}
 */
function createButton(text, onClick, className) {
    const button = create('button', className, text);
    button.type = onClick ? 'button' : 'submit';
    if (onClick) {
        button.addEventListener('click', onClick);
    }
    return button;
}

/** @param {string} [message] */
function createError(message) {
    const error = create('p', 'error', message);
    error.setAttribute('role', 'alert');
    error.hidden = !message;
    return error;
}

/**
 * Replaces what is shown: the heading, then a panel for each element given.
 *
 * @param {string} title
 * @param {string} detail
 * @param {...HTMLElement} panels
 */
function showScreen(title, detail, ...panels) {
    const words = create('div');
    words.append(create('h1', '', title), create('p', 'muted ellipsis', detail));
    const icon = create('img');
    icon.src = '../images/VRCX.png';
    icon.alt = '';
    const heading = create('header', 'heading');
    heading.append(icon, words);
    const screen = create('main', 'screen');
    screen.append(heading, ...panels);
    root.replaceChildren(screen);
    return screen;
}

/**
 * @param {string} text
 * @param {HTMLInputElement} input
 */
function createField(text, input) {
    const label = create('label', '', text);
    label.append(input);
    return label;
}

/**
 * "Change server" everywhere routes back through the picker (or the first
 * question, if there is no server yet) instead of hardcoding a
 * single previous URL — with multiple stored servers, jumping straight back
 * to whichever one was just being set up isn't necessarily what "change"
 * means anymore.
 */
function createChangeServerButton(text = 'Change server') {
    return createButton(text, () => renderEntry());
}

/** @param {...HTMLElement} buttons */
function createActions(...buttons) {
    const actions = create('div', 'actions');
    actions.append(...buttons);
    return actions;
}

/**
 * @returns {HTMLInputElement}
 */
function createCodeInput() {
    const input = create('input', 'code');
    input.type = 'text';
    input.name = 'otp';
    input.autocomplete = 'one-time-code';
    input.inputMode = 'numeric';
    input.pattern = '[0-9]*';
    input.maxLength = 6;
    return input;
}

/**
 * What these screens offer besides connecting.
 *
 * @param {...HTMLElement} rows
 */
function createOptions(...rows) {
    const options = create('section', 'panel options');
    options.append(...rows);
    return options;
}

/**
 * @param {string} name
 * @param {string} detail
 * @param {HTMLButtonElement} button
 */
function createOption(name, detail, button) {
    const row = create('div', 'option');
    const words = create('div', 'words');
    const detailText = create('p', 'muted small', detail);
    words.append(create('p', '', name), detailText);
    row.append(words, button);
    return { row, words, detailText };
}

/**
 * The "trust a self-signed CA certificate" control — a self-signed server cert that's
 * merely OS-trusted (e.g. imported into the Windows certificate store)
 * still fails here (surfaced as "self-signed and not yet trusted here" —
 * see `describeFetchError` in `src-electron/main.js`), because the
 * connection attempts run in Electron's main process (plain Node), whose
 * `fetch`/`ws` TLS stack only trusts its own bundled CA bundle, not the OS
 * trust store.
 * Importing here writes the cert to disk via `vrcx-import-ca-cert`
 * (`src-electron/main.js`) and requires a restart to take effect — Node
 * only reads `NODE_EXTRA_CA_CERTS` once, at process bootstrap.
 */
function createCaCertOption() {
    const button = create('button');
    button.type = 'button';
    const { row, words, detailText } = createOption('CA certificate', '', button);
    const errorText = createError();
    words.append(errorText);
    // Until the main process has said whether there is one.
    row.style.visibility = 'hidden';

    function showError(message) {
        errorText.textContent = message;
        errorText.hidden = !message;
    }

    /** @param {string} detail @param {string} label @param {() => void} action */
    function show(detail, label, action) {
        detailText.textContent = detail;
        button.textContent = label;
        button.onclick = action;
        row.style.visibility = '';
    }

    const restart = () => window.electron.restartApp();

    function importCert() {
        showError('');
        window.vrcxDesktopAgent.importCaCert().then((result) => {
            if (!result.ok) {
                if (result.error) {
                    showError(result.error);
                }
                return;
            }
            show('Certificate imported. Restart to apply.', 'Restart now', restart);
        });
    }

    function removeCert() {
        showError('');
        window.vrcxDesktopAgent.removeCaCert().then(() => {
            show('Certificate removed. Restart to apply.', 'Restart now', restart);
        });
    }

    window.vrcxDesktopAgent.getCaCertStatus().then(({ imported }) => {
        if (imported) {
            show('Custom CA certificate trusted', 'Remove', removeCert);
        } else {
            show('For a server with a self-signed HTTPS certificate', 'Import…', importCert);
        }
    });
    return row;
}

/**
 * The way out when the server is gone for good: this screen is all the app
 * shows then, so the same choice in the app's settings is out of reach.
 */
function createLocalModeOption() {
    return createOption(
        'Use VRCX without a server',
        'Keep everything on this computer',
        createButton('Local mode…', () => renderLocalMode())
    ).row;
}

/**
 * Restarts the app in local mode.
 *
 * @param {HTMLButtonElement} button The one pressed
 * @param {HTMLElement} errorText
 * @param {string} fallback Said when the main process gives no reason
 */
function startLocalMode(button, errorText, fallback) {
    button.disabled = true;
    const failed = (message) => {
        errorText.textContent = message ?? fallback;
        errorText.hidden = false;
        button.disabled = false;
    };
    window.vrcxDesktopAgent
        .returnKeepingLocal()
        .then((result) => {
            if (!result.ok) {
                failed(result.error);
            }
            // On success the main process restarts the app.
        })
        .catch((err) => failed(err.message));
}

function renderLocalMode() {
    const database = create('p');
    const errorText = createError();
    const button = createButton(
        'Restart in local mode',
        () => startLocalMode(button, errorText, 'Could not go back to local mode.'),
        'primary'
    );

    const panel = create('section', 'panel');
    panel.append(
        database,
        create(
            'p',
            'muted',
            'Nothing recorded on a server comes with it. To bring that along, connect to the server and use "Go back to local mode" in Settings > Advanced. Your saved servers are kept.'
        ),
        errorText,
        createActions(createChangeServerButton('Back'), button)
    );
    showScreen('Use VRCX without a server', 'Keep everything on this computer', panel);

    window.vrcxDesktopAgent.getReturnInfo().then(({ exists, modified }) => {
        database.textContent = exists
            ? `VRCX opens the database already on this computer, last used ${new Date(modified).toLocaleString()}.`
            : 'There is no VRCX database on this computer, so you start with an empty one.';
    });
}

/**
 * @param {string} [url]
 * @param {string} [error]
 */
function renderUrlForm(url, error) {
    const urlInput = create('input');
    urlInput.type = 'text';
    urlInput.placeholder = 'http://192.168.1.5:9000';
    urlInput.value = url ?? '';

    const button = createButton('Continue', undefined, 'primary');
    const form = create('form', 'panel');
    form.append(
        createField('Server URL', urlInput),
        createError(error),
        createActions(createChangeServerButton('Back'), button)
    );

    form.addEventListener('submit', (submitEvent) => {
        submitEvent.preventDefault();
        if (!urlInput.value) {
            renderUrlForm(urlInput.value, 'Server URL is required.');
            return;
        }
        button.disabled = true;
        window.vrcxDesktopAgent
            .checkTotpSetupNeeded(urlInput.value)
            .then((result) => {
                if (!result.ok) {
                    renderUrlForm(urlInput.value, result.error ?? 'Could not connect.');
                    return;
                }
                if (result.needed) {
                    renderSetupForm(urlInput.value, result.secret, result.uri);
                } else {
                    renderLoginForm(urlInput.value);
                }
            })
            .catch((err) => {
                renderUrlForm(urlInput.value, err.message ?? 'Could not connect.');
            });
    });

    showScreen(
        'Connect to a server',
        'Enter the address of your VRCX Headless server',
        form,
        createOptions(createCaCertOption())
    );
    urlInput.focus();
}

/**
 * @param {string} url
 * @param {string} [error]
 */
function renderLoginForm(url, error) {
    const input = createCodeInput();
    const field = createField('6-digit code', input);
    const button = createButton('Connect', undefined, 'primary');
    const form = create('form', 'panel');
    form.append(field, createError(error), createActions(createChangeServerButton(), button));

    // When the server has a provider configured (VRCX_OIDC_*) it *replaces*
    // the code: only "Sign in with <provider>" is shown, as a device login so
    // the approval happens in the user's own browser. Hidden until the
    // answer is in, so the code field never flashes up first.
    form.style.visibility = 'hidden';
    window.vrcxDesktopAgent
        .oidcConfig(url)
        .then((config) => {
            if (config?.enabled && button.isConnected) {
                field.remove();
                const oidcButton = createButton(
                    `Sign in with ${config.name ?? 'single sign-on'}`,
                    () => {
                        oidcButton.disabled = true;
                        startOidcLogin(url);
                    },
                    'primary'
                );
                button.replaceWith(oidcButton);
            }
        })
        .catch(() => {
            // An older server without the route: the code form stays.
        })
        .finally(() => {
            form.style.visibility = '';
            input.focus();
        });

    form.addEventListener('submit', (submitEvent) => {
        submitEvent.preventDefault();
        button.disabled = true;
        window.vrcxDesktopAgent
            .connectToServer(url, input.value)
            .then((result) => {
                if (!result.ok) {
                    renderLoginForm(url, result.error ?? 'Wrong code.');
                }
                // On success the main process itself loads the real app —
                // nothing left to do here.
            })
            .catch((err) => {
                renderLoginForm(url, err.message ?? 'Could not connect.');
            });
    });

    showScreen('Sign in to your server', url, form);
}

/**
 * Device login: the server hands out a link and a code, the main process
 * opens the link in the browser, and this screen shows both while it asks
 * (at the pace the server names) whether it has been approved. On approval
 * the main process loads the real app itself.
 *
 * @param {string} url
 */
async function startOidcLogin(url) {
    const started = await window.vrcxDesktopAgent.oidcDeviceStart(url);
    if (!started.ok) {
        renderLoginForm(url, started.error);
        return;
    }

    let cancelled = false;
    const cancel = createButton('Cancel', () => {
        cancelled = true;
        renderLoginForm(url);
    });
    const panel = create('section', 'panel');
    panel.append(
        create('p', '', 'Approve the sign-in in your browser (it should have opened). The page shows this code:'),
        create('p', 'user-code', started.userCode),
        create('p', 'muted small secret', started.link),
        cancel
    );
    showScreen('Sign in to your server', url, panel);

    const deadline = Date.now() + started.expiresIn * 1000;
    let interval = Math.max(1, started.interval) * 1000;
    // Asking "approved yet?" at the provider's pace is how device login
    // works (RFC 8628); it stops at approval, refusal, expiry or Cancel.
    while (!cancelled && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, interval));
        if (cancelled) {
            return;
        }
        const result = await window.vrcxDesktopAgent.oidcDevicePoll(url, started.deviceCode);
        if (!result.ok) {
            renderLoginForm(url, result.error);
            return;
        }
        if (result.status === 'ok') {
            return; // the main process is loading the real app
        }
        if (result.status === 'slow_down') {
            interval += 5000;
        }
    }
    if (!cancelled) {
        renderLoginForm(url, 'The sign-in link expired.');
    }
}

/**
 * First-run enrollment: a QR code for `uri`, the raw secret for manual
 * entry, and a confirm-code field proving it was actually scanned/entered
 * correctly before anything is persisted server-side. Same one-shot design
 * as `client-web/bootstrap.ts`'s own setup form — once confirmed, the
 * server refuses both TOTP routes unconditionally, so this screen never
 * comes back after the first success.
 *
 * @param {string} url
 * @param {string} secret
 * @param {string} uri
 * @param {string} [error]
 */
function renderSetupForm(url, secret, uri, error) {
    const qr = qrcode(0, 'M');
    qr.addData(uri);
    qr.make();
    const qrImage = create('img', 'qr');
    qrImage.src = qr.createDataURL(6, 4);
    qrImage.alt = 'TOTP QR code';

    const input = createCodeInput();
    const button = createButton('Confirm', undefined, 'primary');
    const form = create('form', 'panel');
    form.append(
        create('p', '', 'Scan this with a 2FA app, then enter the current code to confirm.'),
        qrImage,
        create('p', 'muted small secret', secret),
        createField('6-digit code', input),
        createError(error),
        createActions(createChangeServerButton(), button)
    );

    form.addEventListener('submit', (submitEvent) => {
        submitEvent.preventDefault();
        button.disabled = true;
        window.vrcxDesktopAgent
            .confirmTotpSetup(url, secret, input.value)
            .then((result) => {
                if (!result.ok) {
                    renderSetupForm(url, secret, uri, result.error ?? "That code didn't match.");
                }
                // On success the main process itself loads the real app —
                // nothing left to do here.
            })
            .catch((err) => {
                renderSetupForm(url, secret, uri, err.message ?? 'Could not connect.');
            });
    });

    showScreen('Set up your server', url, form);
    input.focus();
}

/**
 * Attempts an already-known server the same way `renderUrlForm`'s submit
 * handler does — reused so picking a saved entry and typing a brand-new URL
 * both land on the same TOTP-setup-or-login branch.
 *
 * @param {string} url
 * @param {(error: string) => void} onError
 */
function attemptServer(url, onError) {
    window.vrcxDesktopAgent
        .checkTotpSetupNeeded(url)
        .then((result) => {
            if (!result.ok) {
                onError(result.error ?? 'Could not connect.');
                return;
            }
            if (result.needed) {
                renderSetupForm(url, result.secret, result.uri);
            } else {
                renderLoginForm(url);
            }
        })
        .catch((err) => {
            onError(err.message ?? 'Could not connect.');
        });
}

/**
 * Found live (2026-08-28): clicking any entry in the picker — including the
 * one already marked default — always fell through to `attemptServer()`,
 * which unconditionally demands a fresh 6-digit code via
 * `checkTotpSetupNeeded()`/`renderLoginForm()`, even when `VRCX_Servers`
 * already holds a perfectly valid, unexpired token for that exact server.
 * `vrcx-switch-server` (the same IPC target the in-app `HeadlessServerStatus.vue`
 * status-bar switcher already uses) exists precisely to reuse that stored
 * token — it POSTs to `/api/session/refresh` with the saved `Authorization`
 * header, and on success also marks that server default and restarts the
 * whole app straight into it, no code entry needed at all. Tries that first;
 * only falls back to the full re-pairing flow (a stored token can genuinely
 * expire or be revoked server-side) if the refresh itself fails.
 *
 * @param {string} url
 * @param {{ url: string; label: string; isDefault: boolean; signedIn?: boolean }[]} servers Full list, for the onError
 *   re-render
 * @param {HTMLElement} statusEl Shown "Connecting…"/error text alongside this one entry
 */
function connectToServer(url, servers, statusEl) {
    const target = servers.find((server) => server.url === url);
    // Logged out (logout keeps the entry): there is no token to refresh, so
    // go straight to the sign-in form instead of asking the server first.
    if (target?.signedIn === false) {
        attemptServer(url, (message) => renderPicker(servers, message));
        return;
    }
    statusEl.textContent = 'Connecting…';
    statusEl.hidden = false;
    window.vrcxDesktopAgent
        .switchServer(url)
        .then((result) => {
            if (result.ok) {
                // main.js's restartApp() is already tearing this window down
                // — nothing left to do here.
                return;
            }
            attemptServer(url, (message) => renderPicker(servers, message));
        })
        .catch(() => {
            attemptServer(url, (message) => renderPicker(servers, message));
        });
}

/**
 * Shown whenever at least one server is already known — lets a user with a
 * VPN-gated home server or a local-test/live split pick a saved entry
 * instead of retyping a URL that's already stored, and doubles as the
 * post-boot-failure screen: if the default server couldn't be reached at
 * launch, this is what `client-desktop/setup.js`'s own load-time check
 * lands on instead of a bare, already-known-to-be-failing URL field.
 *
 * @param {{ url: string; label: string; isDefault: boolean }[]} servers
 * @param {string} [error]
 */
function renderPicker(servers, error) {
    const list = create('div', 'servers');
    for (const server of servers) {
        const status = create('span', 'muted small', server.signedIn === false ? 'Signed out' : '');
        status.hidden = server.signedIn !== false;
        const words = create('span', 'words');
        words.append(
            create('span', 'name ellipsis', server.label),
            create('span', 'muted small ellipsis', server.url),
            status
        );
        const open = createButton(
            '',
            () => {
                open.disabled = true;
                connectToServer(server.url, servers, status);
            },
            'open'
        );
        open.append(createIcon('server'), words);
        if (server.isDefault && servers.length > 1) {
            open.append(create('span', 'muted small', 'Default'));
        }
        open.append(createIcon('open'));

        const row = create('div', 'server');
        row.append(open);
        if (!server.isDefault) {
            const defaultButton = createButton(
                'Set default',
                () => {
                    defaultButton.disabled = true;
                    window.vrcxDesktopAgent.setDefaultServer(server.url).then(() => renderEntry());
                },
                'set-default'
            );
            row.append(defaultButton);
        }
        list.append(row);
    }

    const addButton = createButton('Add a different server', () => renderUrlForm());
    addButton.prepend(createIcon('add'));

    const panel = create('section', 'panel');
    panel.append(createError(error), list, addButton);
    const options = createOptions(createLocalModeOption(), createCaCertOption());
    showScreen('Connect to a server', 'Pick one of your saved servers', panel, options);
}

/**
 * One side of the first question.
 *
 * @param {keyof typeof ICONS} icon
 * @param {string} title
 * @param {string} text
 * @param {[string, string][]} facts The same questions on both sides, so that they can be compared
 */
function createChoice(icon, title, text, facts) {
    const heading = create('h2');
    heading.append(createIcon(icon), title);
    const list = create('dl');
    for (const [name, value] of facts) {
        const row = create('div');
        row.append(create('dt', 'muted', name), create('dd', '', value));
        list.append(row);
    }
    const side = create('section', 'panel choice');
    side.append(heading, create('p', 'muted', text), list);
    return side;
}

/** @param {boolean} firstRun */
function startWithNewUi(firstRun) {
    // The app's own pages share this storage (src/newui/newUi.js). A choice already made stays.
    const key = 'VRCXHeadless_newUi';
    try {
        if (firstRun && localStorage.getItem(key) === null) {
            localStorage.setItem(key, 'true');
        }
    } catch {
        // Storage blocked: the app opens with the old look.
    }
}

/**
 * With no server on record, which every new install is: run on this computer, or connect to a server. One that
 * already runs here is offered first.
 *
 * @param {string} [error]
 */
async function renderChoice(error) {
    const [{ firstRun, serverUrl }, database] = await Promise.all([
        window.vrcxDesktopAgent.getFirstRun().catch(() => ({ firstRun: false, serverUrl: null })),
        window.vrcxDesktopAgent.getReturnInfo().catch(() => ({ exists: false, modified: null }))
    ]);
    startWithNewUi(firstRun);

    const local = createChoice(
        'computer',
        'On this computer',
        database.exists
            ? `Opens the database already here, last used ${new Date(database.modified).toLocaleDateString()}.`
            : 'Sign in to VRChat and start.',
        [
            ['Records', 'While VRCX is open'],
            ['Your data', 'On this computer'],
            ['Other devices', 'Not in sync']
        ]
    );
    const localError = createError();
    const localButton = createButton(
        'Use this computer',
        () => startLocalMode(localButton, localError, 'Could not start on this computer.'),
        serverUrl ? '' : 'primary'
    );
    local.append(localError, localButton);

    const server = createChoice('server', 'On a server', 'Connect to one that is already running.', [
        ['Records', 'All the time'],
        ['Your data', 'On the server'],
        ['Other devices', 'In sync']
    ]);
    server.append(createError(error));
    if (serverUrl) {
        const found = create('p', 'found');
        found.append(create('strong', '', 'Found on this computer'), create('span', 'muted', new URL(serverUrl).host));
        const connect = createButton(
            'Connect',
            () => {
                connect.disabled = true;
                attemptServer(serverUrl, (message) => renderChoice(message));
            },
            'primary'
        );
        server.append(
            found,
            createActions(
                connect,
                createButton('Use another address', () => renderUrlForm())
            )
        );
    } else {
        server.append(createButton('Connect to a server', () => renderUrlForm()));
    }

    const choices = create('div', 'choices');
    choices.append(local, server);
    const hint = create('p', 'muted small', 'No server yet? Start on this computer, and set one up later from ');
    hint.append(create('strong', '', 'Local'), ' in the status bar.');
    showScreen('Welcome to VRCX', 'Choose where it runs. You can change this later.', choices, hint).classList.add(
        'wide'
    );
}

/**
 * Entry point: a picker when at least one server is already known (whether
 * this is a normal relaunch or the default server just failed to reconnect
 * at boot), otherwise the question where VRCX should run.
 * A pending sign-in hint (just logged out, or "Sign in" picked in the status
 * panel) skips the picker and opens that entry's login form directly.
 */
function renderEntry() {
    Promise.all([window.vrcxDesktopAgent.listServers(), window.vrcxDesktopAgent.takeSignInUrl()])
        .then(([servers, signInUrl]) => {
            if (signInUrl && servers.some((server) => server.url === signInUrl)) {
                renderLoginForm(signInUrl);
            } else if (servers.length > 0) {
                renderPicker(servers);
            } else {
                return renderChoice();
            }
        })
        .catch(() => renderUrlForm());
}

renderEntry();

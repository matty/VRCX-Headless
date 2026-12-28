/**
 * "Run a server on this computer" (`src-electron/localServer.js`): asks who may connect, installs, sets up the
 * sign-in code, and hands over to `transfer.html`. Hand-rolled DOM like `setup.js`, whose `qrcode` global it also uses.
 */
/* global qrcode */

const root = document.getElementById('root');
const agent = window.vrcxDesktopAgent;

/**
 * @param {string} tag
 * @param {string} [className] Styled in local-server.html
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
 * @param {() => void} [onClick] None for a form's own button
 * @param {string} [className]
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

/** @param {...HTMLElement} buttons */
function createActions(...buttons) {
    const actions = create('div', 'actions');
    actions.append(...buttons);
    return actions;
}

/**
 * @param {string} title
 * @param {HTMLElement} panel
 */
function showScreen(title, panel) {
    const icon = create('img');
    icon.src = '../images/VRCX.png';
    icon.alt = '';
    const heading = create('header', 'heading');
    heading.append(icon, create('h1', '', title));
    const screen = create('main', 'screen');
    screen.append(heading, panel);
    root.replaceChildren(screen);
}

const cancel = () => agent.cancelLocalServer();

/** @param {string} [error] */
function renderStart(error) {
    const form = create('form', 'panel');
    const choice = (value, text, checked) => {
        const label = create('label', 'choice');
        const input = create('input');
        input.type = 'radio';
        input.name = 'access';
        input.value = value;
        input.checked = checked;
        label.append(input, create('span', '', text));
        return label;
    };
    form.append(
        create(
            'p',
            '',
            'The server stays signed in to VRChat and keeps recording while VRCX is closed. It starts with this computer and runs in the background.'
        ),
        create('p', 'muted', 'Your data moves to it. The database you have now stays where it is, as a copy.'),
        choice('local', 'Only this computer can connect', true),
        choice('network', 'My phone and other devices on my network can connect too', false),
        createError(error),
        createActions(createButton('Cancel', cancel), createButton('Install the server', undefined, 'primary'))
    );
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const access = new FormData(form).get('access');
        renderInstalling();
        const result = await agent.installLocalServer(access);
        if (!result.ok) {
            renderStart(result.error);
        } else {
            renderCode(result);
        }
    });
    showScreen('Run a server on this computer', form);
}

function renderInstalling() {
    const panel = create('section', 'panel');
    const bar = create('progress');
    bar.setAttribute('aria-label', 'Installing');
    panel.append(
        create('p', '', 'Downloading and installing. This can take a few minutes.'),
        create('p', 'muted', 'Windows asks for your permission once the download is done.'),
        bar
    );
    panel.children[1].hidden = !navigator.userAgent.includes('Windows');
    showScreen('Installing the server', panel);
}

/**
 * A new server shows the QR code to scan; one that was here before asks for the code it already has, and whether to
 * keep its data.
 *
 * @param {{ needed: boolean; secret?: string; uri?: string }} server
 * @param {string} [error]
 */
function renderCode(server, error) {
    const form = create('form', 'panel');
    if (server.needed) {
        const qr = qrcode(0, 'M');
        qr.addData(server.uri);
        qr.make();
        const image = create('img', 'qr');
        image.src = qr.createDataURL(6, 4);
        image.alt = 'QR code for the 2FA app';
        form.append(
            create(
                'p',
                '',
                'Scan this with a 2FA app, then enter the code it shows. Browsers and other devices sign in with it.'
            ),
            image,
            create('p', 'muted small secret', server.secret)
        );
    } else {
        form.append(
            create(
                'p',
                '',
                'This computer already had a server, which is now up to date. Enter its current code from your 2FA app.'
            ),
            create('p', 'muted', 'Moving your data replaces what the server has. It keeps a backup.')
        );
    }

    const input = create('input', 'code');
    input.type = 'text';
    input.autocomplete = 'one-time-code';
    input.inputMode = 'numeric';
    input.pattern = '[0-9]{6}';
    input.maxLength = 6;
    input.required = true;
    const label = create('label', '', '6-digit code');
    label.append(input);

    const send = async (keepServerData) => {
        if (!form.reportValidity()) {
            return;
        }
        for (const button of form.querySelectorAll('button')) {
            button.disabled = true;
        }
        const result = await agent.finishLocalServer({ secret: server.secret, code: input.value, keepServerData });
        // On success the main process replaces this page or relaunches the app.
        if (!result.ok) {
            renderCode(server, result.error);
        }
    };
    const actions = createActions(createButton('Cancel', cancel), createButton('Move my data', undefined, 'primary'));
    if (!server.needed) {
        actions.lastChild.before(createButton("Keep the server's data", () => send(true)));
    }
    form.append(label, createError(error), actions);
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        send(false);
    });
    showScreen('The server is running', form);
    input.focus();
}

renderStart();

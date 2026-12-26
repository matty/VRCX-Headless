/**
 * Progress page for the switch between local mode and headless mode, in
 * either direction (`src-electron/headlessTransfer.js`, `returnToLocal.js`).
 * The main process replaces the app's window with this page so nothing writes
 * to the database while it is copied, then relaunches in the other mode. Hand-rolled
 * DOM like `setup.js`: no `src/**` dependency, no Vite build of its own.
 */
const root = document.getElementById('root');

/**
 * @param {string} tag
 * @param {string} [className] Styled in transfer.html
 * @param {string} [text]
 * @returns {any}
 */
function create(tag, className = '', text = '') {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
}

const icon = create('img');
icon.src = '../images/VRCX.png';
icon.alt = '';
const title = create('h1');
const heading = create('header', 'heading');
heading.append(icon, title);
const box = create('div');
box.id = 'box';
// Outside `box`, which is drawn again with each report: a click must not lose its button half-way.
const cancel = create('button', '', 'Cancel');
cancel.type = 'button';
cancel.hidden = true;
cancel.addEventListener('click', () => {
    cancel.disabled = true;
    window.vrcxDesktopAgent.cancelReturn();
});
const panel = create('section', 'panel');
panel.append(box, cancel);
const screen = create('main', 'screen');
screen.append(heading, panel);
root.append(screen);

/** What the page says while the data moves, by direction and phase. */
const TEXTS = {
    'to-server': {
        title: 'Moving your data to the server',
        snapshot: 'Preparing a copy of your database…',
        upload: 'Uploading',
        waiting: 'Done. The server is restarting to apply it, and VRCX will reopen as its client.'
    },
    'to-local': {
        title: 'Bringing your data to this computer',
        snapshot: 'The server is preparing a copy of its data. This can take a few minutes if there is a lot of it…',
        download: 'Downloading',
        checking: 'Checking the copy…',
        waiting: 'Done. VRCX is restarting in local mode. Sign in to VRChat there.'
    }
};

/**
 * @param {number} bytes
 * @returns {string}
 */
function formatBytes(bytes) {
    if (bytes >= 1024 * 1024) {
        return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    }
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * @param {{ direction: 'to-server' | 'to-local'; phase: string; sent: number; total: number; error: string | null }} state
 */
function render(state) {
    box.replaceChildren();
    // Only the way back can be cancelled: the server may already be applying an upload.
    cancel.hidden = state.direction !== 'to-local' || !['snapshot', 'download'].includes(state.phase);
    const detail = create('p');
    box.append(detail);

    if (state.phase === 'error') {
        title.textContent = 'The transfer did not finish';
        detail.className = 'error';
        detail.setAttribute('role', 'alert');
        detail.textContent = state.error ?? 'Unknown error.';
        const back = create('button', 'primary', 'Back to VRCX');
        back.type = 'button';
        back.addEventListener('click', () => window.vrcxDesktopAgent.abortTransfer());
        box.append(
            create('p', 'muted', 'Nothing on this computer was changed. You can go back to VRCX and try again.'),
            back
        );
        return;
    }

    const texts = TEXTS[state.direction];
    title.textContent = texts.title;
    detail.textContent = texts[state.phase] ?? '';
    if (state.phase === 'upload' || state.phase === 'download') {
        if (state.total > 0) {
            detail.textContent += ` ${formatBytes(state.sent)} of ${formatBytes(state.total)}`;
        }
        const bar = create('progress');
        bar.setAttribute('aria-label', title.textContent);
        bar.max = state.total || 1;
        bar.value = state.sent;
        box.append(bar);
    }
}

window.vrcxDesktopAgent.onTransferProgress(render);
window.vrcxDesktopAgent.getTransferState().then(render);

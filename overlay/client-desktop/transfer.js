/**
 * Progress page for the switch between local mode and headless mode, in
 * either direction (`src-electron/headlessTransfer.js`, `returnToLocal.js`).
 * The main process replaces the app's window with this page so nothing writes
 * to the database while it is copied, then relaunches in the other mode. Hand-rolled
 * DOM like `setup.js`: no `src/**` dependency, no Vite build of its own.
 */
const root = document.getElementById('root');

const BOX_STYLE =
    'display:flex;flex-direction:column;gap:0.75rem;width:26rem;padding:2rem;border-radius:0.5rem;background:#25252b;';
const BUTTON_STYLE = 'padding:0.5rem;border-radius:0.25rem;border:none;background:#4a4af0;color:#fff;cursor:pointer;';

root.style.cssText = 'display:flex;align-items:center;justify-content:center;height:100vh;';
const frame = document.createElement('div');
frame.style.cssText = BOX_STYLE;
const box = document.createElement('div');
box.style.cssText = 'display:flex;flex-direction:column;gap:0.75rem;';
// Outside `box`, which is drawn again with each report: a click must not lose its button half-way.
const cancel = document.createElement('button');
cancel.type = 'button';
cancel.textContent = 'Cancel';
cancel.style.cssText =
    'align-self:center;background:none;border:none;color:#8888ff;font-size:0.8125rem;cursor:pointer;padding:0;';
cancel.hidden = true;
cancel.addEventListener('click', () => {
    cancel.disabled = true;
    window.vrcxDesktopAgent.cancelReturn();
});
frame.append(box, cancel);
root.append(frame);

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
    const title = document.createElement('h1');
    title.style.cssText = 'margin:0;font-size:1.25rem;';
    const detail = document.createElement('p');
    detail.style.cssText = 'margin:0;font-size:0.875rem;color:#bbb;';
    box.append(title, detail);

    if (state.phase === 'error') {
        title.textContent = 'The transfer did not finish';
        detail.style.color = '#f87171';
        detail.textContent = state.error ?? 'Unknown error.';
        const note = document.createElement('p');
        note.style.cssText = 'margin:0;font-size:0.8125rem;color:#bbb;';
        note.textContent = 'Nothing on this computer was changed. You can go back to VRCX and try again.';
        const back = document.createElement('button');
        back.type = 'button';
        back.textContent = 'Back to VRCX';
        back.style.cssText = BUTTON_STYLE;
        back.addEventListener('click', () => window.vrcxDesktopAgent.abortTransfer());
        box.append(note, back);
        return;
    }

    const texts = TEXTS[state.direction];
    title.textContent = texts.title;
    detail.textContent = texts[state.phase] ?? '';
    if (state.phase === 'upload' || state.phase === 'download') {
        if (state.total > 0) {
            detail.textContent += ` ${formatBytes(state.sent)} of ${formatBytes(state.total)}`;
        }
        const bar = document.createElement('progress');
        bar.max = state.total || 1;
        bar.value = state.sent;
        bar.style.cssText = 'width:100%;';
        box.append(bar);
    }
}

window.vrcxDesktopAgent.onTransferProgress(render);
window.vrcxDesktopAgent.getTransferState().then(render);

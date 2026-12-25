// Fork addition: the New UI's window, without the system's title bar (docs/new-ui.md).
//
// The bar is drawn in the page, but put there from here at each load rather than by the app, so that every page the
// window shows can be dragged and closed: the app, the server sign-in page and the screens before the app starts.
//
// A window's frame is fixed when it is created, before any page can say whether the New UI is on. The page reports
// it (src/newui/newUi.js) for the next start.

const FRAME_STORAGE_KEY = 'VRCXHeadless_CustomFrame';

const TITLE_BAR_CSS = `
.window-title-bar {
    position: fixed;
    inset: 0 0 auto;
    display: flex;
    align-items: center;
    height: 36px;
    padding-left: 14px;
    background: var(--window-bar, var(--sidebar, #1a1a1e));
    color: var(--muted-foreground, #a6a6a6);
    font-size: 12px;
    user-select: none;
    app-region: drag;
}
html[data-own-frame] #x-app {
    padding-top: 36px;
}
/* What fills the window's height starts below the bar: a panel that slides in from an edge, such as the notification
   center, and the full-screen image, whose own buttons are in the corner of the window's. */
html[data-own-frame] [data-slot='sheet-content']:is(.inset-y-0, .top-0),
html[data-own-frame] [role='dialog'].fixed.inset-0 {
    top: 36px;
}
html[data-own-frame] [data-slot='sheet-content'].inset-y-0 {
    height: auto;
}
/* Apart from the bar, as a dialog dims the bar and still leaves the window's buttons to press: over every layer of
   src/lib/modalPortalLayers.js. */
.window-buttons {
    position: fixed;
    top: 0;
    right: 0;
    z-index: 2147483000;
    display: flex;
    pointer-events: auto;
    app-region: no-drag;
}
.window-buttons button {
    display: grid;
    place-items: center;
    width: 44px;
    height: 36px;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--muted-foreground, #a6a6a6);
    cursor: default;
}
.window-buttons button:hover {
    background: color-mix(in srgb, var(--foreground, #fff) 10%, transparent);
    color: var(--foreground, #fff);
}
.window-buttons button[data-action='close']:hover {
    background: #c42b1c;
    color: #fff;
}
/* Straight lines are borders, which are drawn on whole pixels at any zoom; in an SVG they blur between two. */
.window-buttons i {
    position: relative;
    box-sizing: border-box;
    width: 10px;
    height: 10px;
}
.window-buttons .is-line {
    height: 0;
    border-top: 1px solid;
}
.window-buttons .is-normal {
    border: 1px solid;
}
.window-buttons .is-maximized::before,
.window-buttons .is-maximized::after {
    content: '';
    position: absolute;
    box-sizing: border-box;
    width: 8px;
    height: 8px;
    border: 1px solid;
}
.window-buttons .is-maximized::before {
    bottom: 0;
    left: 0;
}
.window-buttons .is-maximized::after {
    top: 0;
    right: 0;
    border-bottom: 0;
    border-left: 0;
}
.window-buttons svg {
    width: 10px;
    height: 10px;
    fill: none;
    stroke: currentcolor;
}
html[data-maximized] .window-buttons .is-normal,
html:not([data-maximized]) .window-buttons .is-maximized {
    display: none;
}
`;

/** Runs in the page, so it uses nothing from this file. */
function drawTitleBar() {
    if (document.querySelector('.window-title-bar')) {
        return;
    }
    const icons = {
        minimize: ['Minimize', '<i class="is-line"></i>'],
        maximize: ['Maximize or restore', '<i class="is-normal"></i><i class="is-maximized"></i>'],
        close: ['Close', '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M.5.5l9 9M9.5.5l-9 9" /></svg>']
    };
    const bar = document.createElement('div');
    bar.className = 'window-title-bar';
    bar.textContent = 'VRCX Headless';
    const buttons = document.createElement('div');
    buttons.className = 'window-buttons';
    for (const [action, [label, icon]] of Object.entries(icons)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.tabIndex = -1;
        button.dataset.action = action;
        button.setAttribute('aria-label', label);
        button.innerHTML = icon;
        button.addEventListener('click', () => /** @type {any} */ (window).electron?.windowAction(action));
        buttons.append(button);
    }
    // An open dialog takes a press or focus anywhere else as a wish to close it.
    buttons.addEventListener('pointerdown', (event) => event.stopPropagation());
    buttons.addEventListener('mousedown', (event) => event.preventDefault());
    document.body.prepend(bar, buttons);
    document.documentElement.setAttribute('data-own-frame', '');
}

/**
 * @param {{ Get(key: string): string }} storage
 * @param {string} [platform]
 */
function wantsOwnFrame(storage, platform = process.platform) {
    return platform !== 'darwin' && storage.Get(FRAME_STORAGE_KEY) === 'true';
}

/**
 * The options that give the main window its frame; none leaves upstream's. `hidden`, not `frame: false`, keeps the
 * system's shadow, resizing and, on Windows 11, rounded corners.
 *
 * @param {{ Get(key: string): string }} storage
 * @param {string} [platform]
 */
function windowFrameOptions(storage, platform) {
    return wantsOwnFrame(storage, platform) ? { titleBarStyle: /** @type {const} */ ('hidden') } : {};
}

/**
 * Draws the bar in each page of a window that was created without the system's.
 *
 * @param {import('electron').BrowserWindow} window
 * @param {{ Get(key: string): string }} storage
 * @param {string} [platform]
 */
function installTitleBar(window, storage, platform) {
    if (!wantsOwnFrame(storage, platform)) {
        return;
    }
    const { webContents } = window;
    const run = (code) =>
        webContents.executeJavaScript(code).catch((err) => console.error('Failed to draw the title bar:', err));
    const markMaximized = () =>
        run(`document.documentElement.toggleAttribute('data-maximized', ${window.isMaximized()}); undefined`);

    webContents.on('dom-ready', () => {
        webContents.insertCSS(TITLE_BAR_CSS).catch((err) => console.error('Failed to style the title bar:', err));
        run(`(${drawTitleBar})()`);
        markMaximized();
    });
    window.on('maximize', markMaximized);
    window.on('unmaximize', markMaximized);
}

/**
 * @param {{
 *     ipcMain: Pick<import('electron').IpcMain, 'handle'>;
 *     getVRCXStorage: () => { Get(key: string): string; Set(key: string, value: string): unknown };
 *     getMainWindow: () => import('electron').BrowserWindow | undefined;
 * }} options
 */
function registerWindowFrame({ ipcMain, getVRCXStorage, getMainWindow }) {
    ipcMain.handle('vrcx-window-frame-set', (_event, own) => {
        const storage = getVRCXStorage();
        const value = String(own === true);
        if (storage.Get(FRAME_STORAGE_KEY) !== value) {
            storage.Set(FRAME_STORAGE_KEY, value);
        }
    });

    ipcMain.handle('vrcx-window-action', (_event, action) => {
        const window = getMainWindow();
        if (!window || window.isDestroyed()) {
            return;
        }
        if (action === 'minimize') {
            window.minimize();
        } else if (action === 'maximize') {
            if (window.isMaximized()) {
                window.unmaximize();
            } else {
                window.maximize();
            }
        } else if (action === 'close') {
            window.close();
        }
    });
}

module.exports = {
    FRAME_STORAGE_KEY,
    TITLE_BAR_CSS,
    drawTitleBar,
    windowFrameOptions,
    installTitleBar,
    registerWindowFrame
};

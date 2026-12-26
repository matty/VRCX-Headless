/**
 * Fork-only: the tray icon's right-click menu.
 *
 * The page says what is in it (src/composables/useTrayMenu.js), as plain data with its labels translated, and is told
 * what was picked. What works without a signed-in page (open, restart, quit) is added here.
 *
 * On Windows the menu is a small window in the app's own colours (client-desktop/tray-menu.html). On Linux and macOS
 * the desktop draws tray menus itself, from the same entries: Electron is not told of a right click on Linux.
 */
const path = require('path');
const { createTaskbarMenu, pickedIn } = require('./taskbarMenu');

/**
 * An entry of the menu: one to pick, or a choice or switch when `checked` is given.
 *
 * @typedef {{
 *     id: string;
 *     label: string;
 *     checked?: boolean;
 *     badge?: string;
 *     status?: string;
 *     under?: string;
 *     show?: boolean;
 * }} Item
 *   `show` opens the window as well. `status` is a VRChat status, for its coloured dot. Entries next to each other
 *   with the same `under` stand together under that name.
 *
 * @typedef {{ label?: string; layout: 'list' | 'choices' | 'switches'; taskbar?: boolean; items: Item[] }} Group
 *   `taskbar` puts it in the taskbar button's menu on Windows too (taskbarMenu.js).
 *
 * @typedef {{ title: string; subtitle: string; look: Record<string, string>; groups: Group[] }} Model
 */

const LAYOUTS = ['list', 'choices', 'switches'];
const WIDTH = 296;
/** Room around the menu for its shadow, as in tray-menu.html. */
const MARGIN = 12;

const text = (value, max = 80) => (typeof value === 'string' ? value.slice(0, max) : '');

/**
 * @param {any} raw What the page sent
 * @returns {Model | null}
 */
function readModel(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.groups)) {
        return null;
    }
    const readItem = (item) => ({
        id: text(item?.id),
        label: text(item?.label),
        ...(typeof item?.checked === 'boolean' && { checked: item.checked }),
        ...(item?.badge && { badge: text(item.badge, 8) }),
        ...(item?.status && { status: text(item.status, 16) }),
        ...(item?.under && { under: text(item.under, 40) }),
        ...(item?.show === true && { show: true })
    });
    return {
        title: text(raw.title),
        subtitle: text(raw.subtitle),
        look: Object.fromEntries(
            Object.entries(raw.look ?? {})
                .filter(([name, value]) => /^--[a-z-]+$/.test(name) && typeof value === 'string')
                .map(([name, value]) => [name, text(value, 200)])
        ),
        groups: raw.groups
            .slice(0, 12)
            .map((group) => ({
                label: text(group?.label),
                ...(group?.taskbar === true && { taskbar: true }),
                layout: LAYOUTS.includes(group?.layout) ? group.layout : 'list',
                items: (Array.isArray(group?.items) ? group.items : [])
                    .slice(0, 20)
                    .map(readItem)
                    .filter((item) => item.id && item.label)
            }))
            .filter((group) => group.items.length > 0)
    };
}

/** The entries that need no page. */
const OWN_GROUP = /** @type {const} */ ([
    { id: 'app:restart', label: 'Restart VRCX' },
    { id: 'app:quit', label: 'Quit VRCX Headless Desktop' }
]);
const OPEN = { id: 'app:open', label: 'Open VRCX' };

/**
 * The menu the desktop draws. Counts that change by themselves are left out: a new menu closes one that is open.
 *
 * @param {Model | null} model
 * @param {(item: Item) => void} pick
 * @returns {import('electron').MenuItemConstructorOptions[]}
 */
function nativeTemplate(model, pick) {
    const entry = (item, layout) => ({
        label: item.label,
        ...(layout === 'choices' && { type: /** @type {const} */ ('radio'), checked: item.checked === true }),
        ...(layout === 'switches' && { type: /** @type {const} */ ('checkbox'), checked: item.checked === true }),
        click: () => pick(item)
    });
    const separator = { type: /** @type {const} */ ('separator') };
    /** @param {Group} group @returns {import('electron').MenuItemConstructorOptions[]} */
    const drawGroup = (group) => {
        const entries = group.items.flatMap((item, at) => {
            const isNewName = item.under && item.under !== group.items[at - 1]?.under;
            const name = isNewName ? [...(at > 0 ? [separator] : []), { label: item.under, enabled: false }] : [];
            return [...name, entry(item, group.layout)];
        });
        return group.label ? [{ label: group.label, submenu: entries }] : [separator, ...entries];
    };
    const groups = (model?.groups ?? []).flatMap(drawGroup);
    return [entry(OPEN, 'list'), ...groups, separator, ...OWN_GROUP.map((item) => entry(item, 'list'))];
}

/**
 * Where the menu goes: its corner at the pointer, above it and to its right if there is room, as Windows places tray
 * menus, and always whole on the display.
 *
 * @param {{ x: number; y: number }} pointer
 * @param {{ width: number; height: number }} size Its margins included
 * @param {{ x: number; y: number; width: number; height: number }} area The display's, without the taskbar
 */
function placeMenu(pointer, size, area) {
    const height = Math.min(size.height, area.height);
    const [right, bottom] = [area.x + area.width, area.y + area.height];
    const x = pointer.x - MARGIN + size.width > right ? pointer.x + MARGIN - size.width : pointer.x - MARGIN;
    const above = pointer.y + MARGIN - height;
    const y = above < area.y ? pointer.y - MARGIN : above;
    return {
        x: Math.round(Math.max(area.x, Math.min(x, right - size.width))),
        y: Math.round(Math.max(area.y, Math.min(y, bottom - height))),
        width: size.width,
        height: Math.round(height)
    };
}

/**
 * @param {{
 *     electron: Pick<typeof import('electron'), 'app' | 'BrowserWindow' | 'ipcMain' | 'Menu' | 'screen'>;
 *     rootDir: string;
 *     getMainWindow: () => import('electron').BrowserWindow | undefined;
 *     showMainWindow: () => void;
 *     getIconFile: () => string;
 *     restart: () => void;
 *     quit: () => void;
 *     platform?: string;
 * }} options
 */
function createTrayMenu({
    electron: { app, BrowserWindow, ipcMain, Menu, screen },
    rootDir,
    getMainWindow,
    showMainWindow,
    getIconFile,
    restart,
    quit,
    platform = process.platform
}) {
    const isStyled = platform === 'win32';
    const refreshTaskbar = createTaskbarMenu({ app, platform });
    /** What a taskbar entry asked for before the page could do it. */
    let waiting = '';
    /** @type {import('electron').Tray | null} */
    let tray = null;
    /** @type {Model | null} */
    let model = null;
    let shownNative = '';
    /** @type {import('electron').BrowserWindow | null} */
    let popup = null;
    let pointer = { x: 0, y: 0 };

    /** @param {Item} item */
    function pick(item) {
        switch (item.id) {
            case 'app:open':
                return showMainWindow();
            case 'app:restart':
                return restart();
            case 'app:quit':
                return quit();
            default:
                if (item.show) {
                    showMainWindow();
                }
                return getMainWindow()?.webContents.send('trayMenuPicked', item.id);
        }
    }

    function refreshNative() {
        if (isStyled || !tray || tray.isDestroyed()) {
            return;
        }
        const template = nativeTemplate(model, (item) => {
            pick(item);
            if (typeof item.checked === 'boolean') {
                // The desktop has ticked it already. It is ticked once the page says so.
                shownNative = '';
                refreshNative();
            }
        });
        const next = JSON.stringify(template);
        if (next !== shownNative) {
            shownNative = next;
            tray.setContextMenu(Menu.buildFromTemplate(template));
        }
    }

    /** What the styled menu shows, in order. */
    const styledGroups = () => [
        { label: '', layout: 'list', items: [OPEN] },
        ...(model?.groups ?? []),
        { label: '', layout: 'list', items: [...OWN_GROUP] }
    ];

    function fillPopup() {
        popup?.webContents.send('tray-menu-show', {
            title: model?.title || 'VRCX Headless',
            subtitle: model?.subtitle ?? '',
            look: model?.look ?? {},
            icon: getIconFile(),
            groups: styledGroups()
        });
    }

    function openPopup() {
        pointer = screen.getCursorScreenPoint();
        if (popup && !popup.isDestroyed()) {
            fillPopup();
            return;
        }
        popup = new BrowserWindow({
            width: WIDTH + 2 * MARGIN,
            height: 200,
            show: false,
            frame: false,
            transparent: true,
            hasShadow: false,
            resizable: false,
            minimizable: false,
            maximizable: false,
            skipTaskbar: true,
            alwaysOnTop: true,
            webPreferences: { preload: path.join(__dirname, 'trayMenu-preload.js') }
        });
        popup.setAlwaysOnTop(true, 'pop-up-menu');
        popup.on('blur', () => popup?.hide());
        popup.on('closed', () => (popup = null));
        popup.webContents.once('did-finish-load', fillPopup);
        popup.loadFile(path.join(rootDir, 'client-desktop/tray-menu.html'));
    }

    const isPopup = (event) => popup !== null && event.sender === popup.webContents;

    ipcMain.on('tray-menu-drawn', (event, height) => {
        if (!isPopup(event) || !(height > 0)) {
            return;
        }
        const size = { width: WIDTH + 2 * MARGIN, height: height + 2 * MARGIN };
        popup.setBounds(placeMenu(pointer, size, screen.getDisplayNearestPoint(pointer).workArea));
        popup.show();
        popup.focus();
    });

    ipcMain.on('tray-menu-picked', (event, id) => {
        if (!isPopup(event)) {
            return;
        }
        popup.hide();
        const item = styledGroups()
            .flatMap((group) => /** @type {Item[]} */ (group.items))
            .find((entry) => entry.id === id);
        if (item) {
            pick(item);
        }
    });

    /** @param {string} id Only what the page offers there: anything can start the app with an argument. */
    function pickFromTaskbar(id) {
        waiting = '';
        const item = model?.groups
            .filter((group) => group.taskbar)
            .flatMap((group) => group.items)
            .find((entry) => entry.id === id);
        if (item) {
            pick(item);
        } else {
            showMainWindow();
        }
    }

    const watched = new WeakSet();
    ipcMain.handle('vrcx-tray-menu-set', (event, raw) => {
        if (event.sender !== getMainWindow()?.webContents) {
            return;
        }
        model = readModel(raw);
        refreshNative();
        refreshTaskbar(model);
        if (model && waiting) {
            pickFromTaskbar(waiting);
        }
        if (!watched.has(event.sender)) {
            watched.add(event.sender);
            // Another page (a reload, the server sign-in) has not said what it can do yet.
            event.sender.on('did-navigate', () => {
                model = null;
                refreshNative();
            });
        }
    });

    return {
        /**
         * Takes a start of the app that was made from the taskbar button's menu.
         *
         * @param {string[]} commandLine
         * @returns {boolean} Whether it was one
         */
        takeLaunch(commandLine) {
            const id = pickedIn(commandLine);
            if (!id) {
                return false;
            }
            if (model) {
                pickFromTaskbar(id);
            } else {
                // Still starting, or signed out: once the account's entries are there.
                waiting = id;
                showMainWindow();
            }
            return true;
        },
        /** @param {import('electron').Tray} next */
        attach(next) {
            tray = next;
            shownNative = '';
            if (isStyled) {
                tray.on('right-click', openPopup);
            } else {
                refreshNative();
            }
        }
    };
}

module.exports = { createTrayMenu, nativeTemplate, placeMenu, readModel };

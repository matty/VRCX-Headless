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
 * @typedef {import('electron').Rectangle} Rectangle
 *
 * @typedef {{ title: string; subtitle: string; look: Record<string, string>; groups: Group[] }} Model
 */

const LAYOUTS = ['list', 'choices', 'switches'];
const WIDTH = 296;
/** Room around the menu for its shadow, as in tray-menu.html. */
const MARGIN = 12;
/** Between the menu and the icon, the taskbar or the display's edge. */
const GAP = 4;
/** Windows can report one right click more than once; those this close together are one. */
const SAME_CLICK_MS = 300;
/** How long the menu's first picture at its new size is waited for. */
const PAINT_LIMIT_MS = 150;
/** How long after it opened the click that opened it can still take the focus away: the button's release does. */
const CLICK_END_MS = 1000;
/** Around the pointer at the click, taken for the icon when Windows cannot tell where that is. */
const UNKNOWN_ICON_REACH = 12;
/** Before the focus is taken back, as Windows is still moving it when it says it has gone. */
const REFOCUS_MS = 30;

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
 * Where the menu goes: centred on the icon and on the side of it that is away from the taskbar, always whole on the
 * display.
 *
 * @param {Rectangle} icon
 * @param {{ width: number; height: number }} size Its margins included
 * @param {Rectangle} area The display's, without the taskbar
 * @returns {Rectangle}
 */
function placeMenu(icon, size, area) {
    const height = Math.round(Math.min(size.height, area.height));
    const [right, bottom] = [area.x + area.width, area.y + area.height];
    const above = icon.y + MARGIN - GAP - height;
    const y = above < area.y ? icon.y + icon.height + GAP - MARGIN : above;
    // The margin is only shadow, so it may reach past the display: the menu itself stands GAP from the edge.
    const reach = MARGIN - GAP;
    const within = (value, from, to) => Math.round(Math.max(from, Math.min(value, to)));
    return {
        x: within(icon.x + (icon.width - size.width) / 2, area.x - reach, right + reach - size.width),
        y: within(y, area.y - reach, bottom + reach - height),
        width: size.width,
        height
    };
}

/**
 * @param {{
 *     electron: Pick<typeof import('electron'), 'app' | 'BrowserWindow' | 'ipcMain' | 'Menu' | 'screen'>;
 *     rootDir: string;
 *     getMainWindow: () => import('electron').BrowserWindow | undefined;
 *     showMainWindow: () => void;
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
    let isPopupLoaded = false;
    /** Whether it was asked for and is not up yet. */
    let isOpening = false;
    let openedAt = -Infinity;
    let shownAt = -Infinity;
    /** @type {NodeJS.Timeout | undefined} */
    let paintLimit;
    /** @type {NodeJS.Timeout | undefined} */
    let refocus;
    /** @type {Rectangle} The icon's place at the click. */
    let anchor = { x: 0, y: 0, width: 0, height: 0 };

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

    /** What the styled menu shows, in order, under its header, which opens the window. */
    const styledGroups = () => [...(model?.groups ?? []), { label: '', layout: 'list', items: [...OWN_GROUP] }];

    function fillPopup() {
        popup?.webContents.send('tray-menu-show', {
            title: model?.title || 'VRCX Headless',
            subtitle: model?.subtitle ?? '',
            look: model?.look ?? {},
            open: OPEN,
            groups: styledGroups()
        });
    }

    /** Makes the menu's window, hidden. It takes a new process, so it is done before anyone asks for the menu. */
    function preparePopup() {
        if (!isStyled || (popup && !popup.isDestroyed())) {
            return;
        }
        isPopupLoaded = false;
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
            webPreferences: {
                preload: path.join(__dirname, 'trayMenu-preload.js'),
                // It is drawn while hidden, so that it is not shown empty or with its last content.
                backgroundThrottling: false
            }
        });
        popup.setAlwaysOnTop(true, 'pop-up-menu');
        // Windows can show a transparent window's old picture, or none, before the new one: it comes up unseen first.
        popup.setOpacity(0);
        popup.on('blur', () => {
            if (Date.now() - shownAt < CLICK_END_MS && isPointerOnIcon()) {
                clearTimeout(refocus);
                refocus = setTimeout(takeFocusBack, REFOCUS_MS);
            } else {
                hidePopup();
            }
        });
        popup.on('closed', () => (popup = null));
        // The next right click makes a new one.
        popup.webContents.on('render-process-gone', () => popup?.destroy());
        popup.webContents.once('did-finish-load', () => {
            isPopupLoaded = true;
            if (isOpening) {
                fillPopup();
            }
        });
        popup.loadFile(path.join(rootDir, 'client-desktop/tray-menu.html'));
    }

    function takeFocusBack() {
        if (popup?.isVisible()) {
            popup.focus();
            // Without the focus it would not notice a click elsewhere.
            if (!popup.isFocused()) {
                hidePopup();
            }
        }
    }

    function hidePopup() {
        clearTimeout(paintLimit);
        clearTimeout(refocus);
        isOpening = false;
        popup?.setOpacity(0);
        popup?.hide();
    }

    function isPointerOnIcon() {
        const { x, y } = screen.getCursorScreenPoint();
        const reach = anchor.width > 0 ? 0 : UNKNOWN_ICON_REACH;
        return (
            x >= anchor.x - reach &&
            x < anchor.x + anchor.width + reach &&
            y >= anchor.y - reach &&
            y < anchor.y + anchor.height + reach
        );
    }

    /** @param {Rectangle} [icon] Empty when Windows cannot tell where the icon is */
    function openPopup(icon) {
        const now = Date.now();
        if (now - openedAt < SAME_CLICK_MS) {
            return;
        }
        openedAt = now;
        if (popup?.isVisible()) {
            // The same click once more, at the button's release, or another one: it is open already.
            shownAt = now;
            popup.focus();
            return;
        }
        anchor = icon?.width ? icon : { ...screen.getCursorScreenPoint(), width: 0, height: 0 };
        isOpening = true;
        preparePopup();
        if (isPopupLoaded) {
            fillPopup();
        }
    }

    const isPopup = (event) => popup !== null && event.sender === popup.webContents;

    ipcMain.on('tray-menu-drawn', (event, height) => {
        if (!isPopup(event) || !isOpening || !(height > 0)) {
            return;
        }
        const size = { width: WIDTH + 2 * MARGIN, height: height + 2 * MARGIN };
        const bounds = placeMenu(anchor, size, screen.getDisplayMatching(anchor).workArea);
        // Twice: moving to a display with another scale makes Windows resize it after the first.
        popup.setBounds(bounds);
        popup.setBounds(bounds);
        shownAt = Date.now();
        popup.show();
        popup.webContents.send('tray-menu-placed');
        clearTimeout(paintLimit);
        paintLimit = setTimeout(revealPopup, PAINT_LIMIT_MS);
    });

    function revealPopup() {
        clearTimeout(paintLimit);
        if (isOpening && popup && !popup.isDestroyed()) {
            isOpening = false;
            popup.setOpacity(1);
        }
    }

    ipcMain.on('tray-menu-painted', (event) => {
        if (isPopup(event)) {
            revealPopup();
        }
    });

    ipcMain.on('tray-menu-picked', (event, id) => {
        if (!isPopup(event)) {
            return;
        }
        hidePopup();
        const item = [OPEN, ...styledGroups().flatMap((group) => /** @type {Item[]} */ (group.items))].find(
            (entry) => entry.id === id
        );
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
        preparePopup();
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
                tray.on('right-click', (_event, bounds) => openPopup(bounds));
                // It opens the window, with the pointer still on the icon.
                tray.on('click', hidePopup);
                // Before the app's page has loaded, or without one.
                tray.on('mouse-enter', preparePopup);
            } else {
                refreshNative();
            }
        }
    };
}

module.exports = { createTrayMenu, nativeTemplate, placeMenu, readModel };

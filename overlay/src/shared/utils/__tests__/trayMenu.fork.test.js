import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { APP_ID, jumpList, pickedIn, withoutPick } from '../../../../src-electron/taskbarMenu';
import { exitIfAlreadyRunning } from '../../../../src-electron/singleInstance';
import { createTrayMenu, nativeTemplate, placeMenu, readModel } from '../../../../src-electron/trayMenu';

const OPEN = { id: 'app:open', label: 'Open VRCX' };
const MODEL = {
    title: 'Someone',
    subtitle: 'The Great Pug',
    look: { '--popover': '#fff', 'not-a-variable': 'x' },
    groups: [
        {
            label: 'VRChat Status',
            layout: 'choices',
            items: [
                { id: 'status:active', label: 'Online', status: 'active', checked: true },
                { id: 'status:busy', label: 'Do Not Disturb', status: 'busy', checked: false }
            ]
        },
        {
            label: 'Go to',
            taskbar: true,
            layout: 'list',
            items: [
                { id: 'page:feed', label: 'Feed', show: true, badge: '3' },
                { id: 'page:settings', label: 'Settings', show: true }
            ]
        },
        {
            label: 'Folders',
            layout: 'list',
            items: [
                { id: 'tool:vrc-photos', label: 'Photos', under: 'VRChat' },
                { id: 'tool:vrchat-data', label: 'Data', under: 'VRChat' },
                { id: 'tool:vrcx-data', label: 'Data', under: 'VRCX' }
            ]
        },
        { layout: 'list', items: [] },
        { layout: 'switches', items: [{ id: 'a-switch', label: 'A switch', checked: false }] }
    ]
};

/** The main process around the menu, with what it was made to do in `calls`. */
function setup(platform, jumpListResults = []) {
    const ipc = {};
    const register = (name, fn) => (ipc[name] = fn);
    const page = { send: vi.fn(), on: (name, fn) => (ipc[`page:${name}`] = fn) };
    const popups = [];
    class BrowserWindow {
        constructor(options) {
            this.options = options;
            this.on = register;
            this.webContents = { send: vi.fn(), on: register, once: register };
            Object.assign(this, {
                loadFile: vi.fn(),
                show: vi.fn(() => (this.visible = true)),
                focus: vi.fn(),
                hide: vi.fn(() => (this.visible = false)),
                setBounds: vi.fn(),
                setOpacity: vi.fn((opacity) => (this.opacity = opacity)),
                isVisible: () => this.visible === true,
                isFocused: () => true
            });
            Object.assign(this, { setAlwaysOnTop: vi.fn(), destroy: () => ipc.closed(), isDestroyed: () => false });
            popups.push(this);
        }
    }
    const app = {
        isPackaged: true,
        setAppUserModelId: vi.fn(),
        getJumpListSettings: vi.fn(() => ({ minItems: 10, removedItems: [] })),
        setJumpList: vi.fn(() => jumpListResults.shift() ?? 'ok')
    };
    const pointer = { x: 1800, y: 1050 };
    const calls = { showMainWindow: vi.fn(), restart: vi.fn(), quit: vi.fn() };
    const menu = createTrayMenu({
        electron: /** @type {any} */ ({
            app,
            BrowserWindow,
            ipcMain: { on: register, handle: register },
            Menu: { buildFromTemplate: (template) => template },
            screen: {
                getCursorScreenPoint: () => pointer,
                getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } })
            }
        }),
        rootDir: '/app',
        getMainWindow: () => /** @type {any} */ ({ webContents: page }),
        platform,
        ...calls
    });
    const tray = {
        setContextMenu: vi.fn(),
        on: vi.fn((name, fn) => (ipc[`tray:${name}`] = fn)),
        isDestroyed: () => false
    };
    menu.attach(/** @type {any} */ (tray));
    return {
        ipc,
        page,
        tray,
        popups,
        calls,
        app,
        menu,
        pointer,
        sendModel: (model) => ipc['vrcx-tray-menu-set']({ sender: page }, model)
    };
}

describe('the menu the desktop draws', () => {
    it('works before anyone has signed in', () => {
        const { tray } = setup('linux');
        const labels = tray.setContextMenu.mock.lastCall[0].map((item) => item.label).filter(Boolean);
        expect(labels).toEqual(['Open VRCX', 'Restart VRCX', 'Quit VRCX Headless Desktop']);
    });

    it('puts a named group in a submenu, and leaves out counts', () => {
        const template = nativeTemplate(readModel(MODEL), () => {});
        const status = template.find((item) => item.label === 'VRChat Status');
        expect(status.submenu).toMatchObject([
            { label: 'Online', type: 'radio', checked: true },
            { label: 'Do Not Disturb', type: 'radio', checked: false }
        ]);
        expect(template.find((item) => item.label === 'A switch')).toMatchObject({ type: 'checkbox', checked: false });
        expect(JSON.stringify(template)).not.toContain('"3"');
    });

    it('puts folders under the app they belong to', () => {
        const template = nativeTemplate(readModel(MODEL), () => {});
        const folders = template.find((item) => item.label === 'Folders').submenu;
        expect(folders.map((item) => item.label ?? item.type)).toEqual([
            'VRChat',
            'Photos',
            'Data',
            'separator',
            'VRCX',
            'Data'
        ]);
        expect(folders[0].enabled).toBe(false);
    });

    it('is replaced only when an entry changed, as that closes an open menu', () => {
        const { tray, sendModel } = setup('linux');
        sendModel(MODEL);
        const times = tray.setContextMenu.mock.calls.length;
        sendModel({ ...MODEL, subtitle: 'Another world' });
        expect(tray.setContextMenu).toHaveBeenCalledTimes(times);
    });

    it('tells the page what was picked, opening the window where asked', () => {
        const { tray, page, calls, sendModel } = setup('linux');
        sendModel(MODEL);
        const pick = (group, at) =>
            tray.setContextMenu.mock.lastCall[0].find((item) => item.label === group).submenu[at].click();
        const times = tray.setContextMenu.mock.calls.length;
        pick('VRChat Status', 1);
        expect(page.send).toHaveBeenLastCalledWith('trayMenuPicked', 'status:busy');
        expect(calls.showMainWindow).not.toHaveBeenCalled();
        // The desktop ticked it at once: the tick goes back until VRChat has accepted the status.
        expect(tray.setContextMenu.mock.calls.length).toBeGreaterThan(times);
        pick('Go to', 0);
        expect(page.send).toHaveBeenLastCalledWith('trayMenuPicked', 'page:feed');
        expect(calls.showMainWindow).toHaveBeenCalledOnce();
    });

    it('forgets the entries of a page that is gone, and takes none from another one', () => {
        const { ipc, tray, sendModel } = setup('linux');
        sendModel(MODEL);
        ipc['page:did-navigate']();
        expect(tray.setContextMenu.mock.lastCall[0].some((item) => item.label === 'Go to')).toBe(false);
        ipc['vrcx-tray-menu-set']({ sender: {} }, MODEL);
        expect(tray.setContextMenu.mock.lastCall[0].some((item) => item.label === 'Go to')).toBe(false);
    });
});

/** What the menu's page answers when it is filled. */
function draw(ipc, popup) {
    ipc['tray-menu-drawn']({ sender: popup.webContents }, 500);
    ipc['tray-menu-painted']({ sender: popup.webContents });
}

describe('the styled menu', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    const icon = { x: 1700, y: 1048, width: 24, height: 24 };

    // Why: making its window at the first right click kept the user waiting for a new process.
    it('has its window ready before it is asked for, and hidden', () => {
        const { ipc, popups, sendModel } = setup('win32');
        sendModel(MODEL);
        const [popup] = popups;
        ipc['did-finish-load']();
        draw(ipc, popup);
        expect(popup.show).not.toHaveBeenCalled();
        ipc['tray:right-click']({}, icon);
        expect(popup.webContents.send).toHaveBeenCalledOnce();
        draw(ipc, popup);
        expect(popup.show).toHaveBeenCalledOnce();
        expect(popups).toHaveLength(1);
    });

    // Why: it came up with its last picture first, and again for a click reported twice, as if it opened two times.
    it('opens once per click, and only when it has been drawn at its size', () => {
        const { ipc, popups, sendModel } = setup('win32');
        sendModel(MODEL);
        const [popup] = popups;
        ipc['did-finish-load']();
        ipc['tray:right-click']({}, icon);
        ipc['tray:right-click']({}, icon);
        ipc['tray-menu-drawn']({ sender: popup.webContents }, 500);
        expect(popup.webContents.send).toHaveBeenLastCalledWith('tray-menu-placed');
        expect(popup.opacity).toBe(0);
        ipc['tray-menu-painted']({ sender: popup.webContents });
        expect(popup.opacity).toBe(1);
        ipc['tray:right-click']({}, icon);
        vi.runAllTimers();
        expect(popup.show).toHaveBeenCalledOnce();
        ipc.blur();
        expect([popup.visible, popup.opacity]).toEqual([false, 0]);
        // A page that never says it was drawn does not keep the menu away.
        vi.advanceTimersByTime(1000);
        ipc['tray:right-click']({}, icon);
        ipc['tray-menu-drawn']({ sender: popup.webContents }, 500);
        vi.runAllTimers();
        expect(popup.show).toHaveBeenCalledTimes(2);
        expect(popup.opacity).toBe(1);
    });

    // Why: Electron reports the click when the button goes down; letting go of it took the focus, which closed the
    // menu, and a second report of the click opened it again.
    it.each([
        ['', icon],
        [' where Windows does not say where the icon is', { x: 0, y: 0, width: 0, height: 0 }]
    ])('stays open when the click that opened it ends, and closes for a click elsewhere%s', (_case, bounds) => {
        const { ipc, popups, pointer, sendModel } = setup('win32');
        sendModel(MODEL);
        const [popup] = popups;
        ipc['did-finish-load']();
        Object.assign(pointer, { x: icon.x + 5, y: icon.y + 5 });
        ipc['tray:right-click']({}, bounds);
        draw(ipc, popup);
        vi.advanceTimersByTime(500);
        ipc.blur();
        vi.advanceTimersByTime(100);
        expect(popup.focus).toHaveBeenCalledOnce();
        ipc['tray:right-click']({}, bounds);
        expect(popup.hide).not.toHaveBeenCalled();
        expect(popup.show).toHaveBeenCalledOnce();
        Object.assign(pointer, { x: 10, y: 10 });
        ipc.blur();
        expect(popup.visible).toBe(false);
    });

    it('closes when it cannot have the focus back, and when the icon is clicked to open the window', () => {
        const { ipc, popups, pointer, sendModel } = setup('win32');
        sendModel(MODEL);
        const [popup] = popups;
        ipc['did-finish-load']();
        Object.assign(pointer, { x: icon.x + 5, y: icon.y + 5 });
        const open = () => {
            vi.advanceTimersByTime(1000);
            ipc['tray:right-click']({}, icon);
            draw(ipc, popup);
            expect(popup.visible).toBe(true);
        };
        open();
        ipc['tray:click']();
        expect(popup.visible).toBe(false);
        open();
        popup.isFocused = () => false;
        ipc.blur();
        vi.advanceTimersByTime(100);
        expect(popup.visible).toBe(false);
    });

    it('is made on the way to the icon when no page has loaded, and again after a crash', () => {
        const { ipc, popups } = setup('win32');
        ipc['tray:mouse-enter']();
        expect(popups).toHaveLength(1);
        ipc['render-process-gone']();
        ipc['tray:right-click']({}, icon);
        expect(popups).toHaveLength(2);
        ipc['did-finish-load']();
        expect(popups[1].webContents.send).toHaveBeenCalledOnce();
    });

    it('goes to the icon, or to the pointer when Windows does not say where the icon is', () => {
        const { ipc, popups, sendModel } = setup('win32');
        sendModel(MODEL);
        ipc['did-finish-load']();
        const open = (bounds) => {
            ipc.blur?.();
            vi.advanceTimersByTime(1000);
            ipc['tray:right-click']({}, bounds);
            draw(ipc, popups[0]);
            const { x, width } = popups[0].setBounds.mock.lastCall[0];
            return x + width / 2;
        };
        expect(open({ ...icon, x: 1000 })).toBe(1012);
        expect(open({ x: 0, y: 0, width: 0, height: 0 })).toBeGreaterThan(1700);
    });

    it('is drawn, placed on the display, and reused', () => {
        const { ipc, tray, popups, sendModel } = setup('win32');
        expect(tray.setContextMenu).not.toHaveBeenCalled();
        sendModel(MODEL);
        ipc['tray:right-click']();
        const [popup] = popups;
        ipc['did-finish-load']();
        const [, content] = popup.webContents.send.mock.lastCall;
        expect(content).toMatchObject({ title: 'Someone', look: { '--popover': '#fff' } });
        expect(content.look).not.toHaveProperty('not-a-variable');
        expect(popup.show).not.toHaveBeenCalled();
        draw(ipc, popup);
        expect(popup.show).toHaveBeenCalledOnce();
        const bounds = popup.setBounds.mock.lastCall[0];
        // Its margin of 12 is only shadow.
        expect(bounds.x + bounds.width - 12).toBeLessThanOrEqual(1920);
        expect(bounds.y + bounds.height - 12).toBeLessThanOrEqual(1040);
        vi.advanceTimersByTime(1000);
        ipc['tray:right-click']();
        expect(popups).toHaveLength(1);
    });

    it('does what was picked, and only what it offers', () => {
        const { ipc, page, popups, calls, sendModel } = setup('win32');
        sendModel(MODEL);
        ipc['tray:right-click']();
        const event = { sender: popups[0].webContents };
        ipc['tray-menu-picked'](event, 'status:busy');
        expect(page.send).toHaveBeenLastCalledWith('trayMenuPicked', 'status:busy');
        ipc['tray-menu-picked'](event, 'status:made-up');
        ipc['tray-menu-picked']({ sender: {} }, 'app:quit');
        expect(page.send).toHaveBeenCalledOnce();
        expect(calls.quit).not.toHaveBeenCalled();
        for (const [id, call] of [
            ['app:open', 'showMainWindow'],
            ['app:restart', 'restart'],
            ['app:quit', 'quit']
        ]) {
            ipc['tray-menu-picked'](event, id);
            expect(calls[call]).toHaveBeenCalledOnce();
        }
    });

    it('goes below the icon when the taskbar is at the top, and never past the display', () => {
        const area = { x: 0, y: 40, width: 1920, height: 1000 };
        const top = { x: 100, y: 8, width: 24, height: 24 };
        expect(placeMenu(top, { width: 320, height: 500 }, area)).toMatchObject({ x: -8, y: 32 });
        expect(placeMenu(top, { width: 320, height: 5000 }, area)).toMatchObject({ y: 32, height: 1000 });
    });
});

describe("the taskbar button's menu", () => {
    const start = (id) => ['VRCX.exe', '--vrcx-pick=' + encodeURIComponent(id), '--allow-file-access'];

    it('holds only what the page marks for it', () => {
        const { app, sendModel } = setup('win32');
        sendModel(MODEL);
        const [list] = app.setJumpList.mock.lastCall;
        expect(list.map(({ type, name }) => [type, name])).toEqual([['custom', 'Go to']]);
        expect(list[0].items.map((item) => item.title)).toEqual(['Feed', 'Settings']);
        sendModel({ ...MODEL, subtitle: 'Another world' });
        expect(app.setJumpList).toHaveBeenCalledOnce();
        sendModel(null);
        expect(app.setJumpList).toHaveBeenLastCalledWith(null);
    });

    it('falls back to plain tasks when Windows refuses categories', () => {
        const { app, sendModel } = setup('win32', ['customCategoryAccessDeniedError']);
        sendModel(MODEL);
        const [list] = app.setJumpList.mock.lastCall;
        expect(list).toHaveLength(1);
        expect(list[0]).toMatchObject({ type: 'tasks', items: [{ title: 'Feed' }, { title: 'Settings' }] });
    });

    // Why: Windows leaves out a whole category that has a shortcut in it the user has just removed.
    it('leaves out a shortcut the user removed, and a category with none left', () => {
        const { app, sendModel } = setup('win32');
        const [{ items }] = jumpList(readModel(MODEL), process.execPath);
        app.getJumpListSettings.mockReturnValue({ minItems: 10, removedItems: [items[1]] });
        sendModel(MODEL);
        expect(app.setJumpList.mock.lastCall[0][0].items.map((item) => item.title)).toEqual(['Feed']);
        app.getJumpListSettings.mockReturnValue({ minItems: 10, removedItems: items });
        sendModel({ ...MODEL, groups: MODEL.groups.map((group) => ({ ...group, label: `${group.label}!` })) });
        expect(app.setJumpList.mock.lastCall[0]).toEqual([]);
    });

    it('is only for Windows', () => {
        const { app, sendModel } = setup('linux');
        sendModel(MODEL);
        expect(app.setJumpList).not.toHaveBeenCalled();
        expect(app.setAppUserModelId).not.toHaveBeenCalled();
    });

    it('belongs to the app the installer made shortcuts for', () => {
        const config = readFileSync(
            path.resolve(import.meta.dirname, '../../../../electron-builder.config.js'),
            'utf8'
        );
        expect(config).toContain(`appId: '${APP_ID}'`);
    });

    it('survives its own arguments, and is not repeated by a restart', () => {
        const [{ items }] = jumpList(readModel(MODEL), 'VRCX.exe');
        expect(items.map((item) => pickedIn(['VRCX.exe', item.args]))).toEqual(['page:feed', 'page:settings']);
        expect(items.every((item) => !item.args.includes(' '))).toBe(true);
        expect(pickedIn(['VRCX.exe', '--vrcx-pick=%'])).toBe('');
        expect(withoutPick(['--startup', items[0].args])).toEqual(['--startup']);
    });

    it('opens the page picked, and does nothing it does not offer', () => {
        const { menu, page, calls, sendModel } = setup('win32');
        sendModel(MODEL);
        expect(menu.takeLaunch(['VRCX.exe', 'vrcx://user/x'])).toBe(false);
        expect(menu.takeLaunch(start('page:feed'))).toBe(true);
        expect(page.send).toHaveBeenLastCalledWith('trayMenuPicked', 'page:feed');
        expect(calls.showMainWindow).toHaveBeenCalledOnce();
        // A list from an older version can still have the status in it.
        menu.takeLaunch(start('status:busy'));
        menu.takeLaunch(start('app:quit'));
        expect(page.send).toHaveBeenCalledOnce();
        expect(calls.quit).not.toHaveBeenCalled();
    });

    it('waits for the account when it started the app, and then does it once', () => {
        const { menu, page, sendModel } = setup('win32');
        menu.takeLaunch(start('page:feed'));
        expect(page.send).not.toHaveBeenCalled();
        sendModel(MODEL);
        sendModel({ ...MODEL, subtitle: 'x' });
        expect(page.send).toHaveBeenCalledOnce();
    });
});

describe('a start of the app while it is running', () => {
    // Why: app.quit() let the copy go on to open a window and refresh the session the running app was signed in with.
    it('ends there, before it loads anything', () => {
        const app = { requestSingleInstanceLock: vi.fn(() => false), exit: vi.fn() };
        const exitProcess = vi.fn();
        exitIfAlreadyRunning(app, exitProcess);
        expect(app.exit).toHaveBeenCalledWith(0);
        expect(exitProcess).toHaveBeenCalledWith(0);
        const main = readFileSync(path.resolve(import.meta.dirname, '../../../../src-electron/main.js'), 'utf8');
        const at = main.indexOf('exitIfAlreadyRunning(app)');
        expect(at).toBeGreaterThan(main.indexOf("app.setPath('userData'"));
        expect(at).toBeLessThan(main.indexOf('VRCX-Headless.cjs'));
    });

    it('goes on when it is the only one', () => {
        const app = { requestSingleInstanceLock: () => true, exit: vi.fn() };
        const exitProcess = vi.fn();
        exitIfAlreadyRunning(app, exitProcess);
        expect(app.exit).not.toHaveBeenCalled();
        expect(exitProcess).not.toHaveBeenCalled();
    });
});

describe("the styled menu's page", () => {
    const root = path.resolve(import.meta.dirname, '../../../..');
    const drawn = vi.fn();
    const pick = vi.fn();
    let show;

    beforeEach(() => {
        document.body.innerHTML = '<div id="menu" tabindex="-1"></div>';
        window.vrcxTrayMenu = { onShow: (fn) => (show = fn), onPlaced: vi.fn(), drawn, pick };
        // oxlint-disable-next-line typescript/no-implied-eval -- a plain script of the page, run in this one
        new Function(readFileSync(path.join(root, 'client-desktop/tray-menu.js'), 'utf8'))();
        show({ ...readModel(MODEL), open: OPEN });
    });

    it('draws names as text and marks what is on', () => {
        show({ ...readModel(MODEL), title: '<b>x</b>', open: OPEN });
        expect(document.querySelector('strong').innerHTML).toBe('&lt;b&gt;x&lt;/b&gt;');
        expect(document.querySelector('[data-id="status:active"]').getAttribute('aria-checked')).toBe('true');
        expect(document.querySelector('[data-id="page:feed"] .badge').textContent).toBe('3');
        expect(drawn).toHaveBeenCalled();
    });

    it('opens the window from anywhere in its header', () => {
        for (const part of ['.header img', '.header strong', '.header .open']) {
            pick.mockClear();
            /** @type {HTMLElement} */ (document.querySelector(part)).click();
            expect(pick).toHaveBeenCalledWith('app:open');
        }
        expect(document.querySelectorAll('[data-id="app:open"]')).toHaveLength(1);
    });

    it('puts folders on a line per app', () => {
        const lines = [...document.querySelectorAll('.named')].map((line) =>
            [...line.children].map((child) => child.textContent)
        );
        expect(lines).toEqual([
            ['VRChat', 'Photos', 'Data'],
            ['VRCX', 'Data']
        ]);
    });

    it('is worked with the mouse and with the keyboard', () => {
        /** @type {HTMLElement} */ (document.querySelector('[data-id="page:feed"] .label')).click();
        expect(pick).toHaveBeenLastCalledWith('page:feed');
        const press = (key) => document.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
        const focused = () => /** @type {HTMLElement} */ (document.activeElement).dataset.id;
        document.getElementById('menu').focus();
        press('ArrowUp');
        expect(focused()).toBe('a-switch');
        press('Home');
        expect(focused()).toBe('app:open');
        press('Escape');
        expect(pick).toHaveBeenLastCalledWith('');
    });
});

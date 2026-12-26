import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { APP_ID, jumpList, pickedIn, withoutPick } from '../../../../src-electron/taskbarMenu';
import { createTrayMenu, nativeTemplate, placeMenu, readModel } from '../../../../src-electron/trayMenu';

const MODEL = {
    title: 'Someone',
    subtitle: 'The Great Pug',
    look: { '--popover': '#fff', 'not-a-variable': 'x' },
    groups: [
        {
            label: 'VRChat Status',
            taskbar: true,
            layout: 'choices',
            items: [
                { id: 'status:active', label: 'Online', status: 'active', checked: true },
                { id: 'status:busy', label: 'Do Not Disturb', status: 'busy', checked: false }
            ]
        },
        { label: 'Go to', layout: 'list', items: [{ id: 'page:feed', label: 'Feed', show: true, badge: '3' }] },
        {
            label: 'Folders',
            taskbar: true,
            layout: 'list',
            items: [
                { id: 'tool:vrc-photos', label: 'Photos', under: 'VRChat' },
                { id: 'tool:vrchat-data', label: 'Data', under: 'VRChat' },
                { id: 'tool:vrcx-data', label: 'Data', under: 'VRCX' }
            ]
        },
        { layout: 'list', items: [] },
        { layout: 'switches', items: [{ id: 'dark-icon', label: 'Dark icon', checked: false }] }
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
            this.webContents = { send: vi.fn(), once: register };
            Object.assign(this, {
                loadFile: vi.fn(),
                show: vi.fn(),
                focus: vi.fn(),
                hide: vi.fn(),
                setBounds: vi.fn()
            });
            Object.assign(this, { setAlwaysOnTop: vi.fn(), isDestroyed: () => false });
            popups.push(this);
        }
    }
    const app = {
        isPackaged: true,
        setAppUserModelId: vi.fn(),
        getJumpListSettings: vi.fn(() => ({ minItems: 10, removedItems: [] })),
        setJumpList: vi.fn(() => jumpListResults.shift() ?? 'ok')
    };
    const calls = { showMainWindow: vi.fn(), restart: vi.fn(), quit: vi.fn() };
    const menu = createTrayMenu({
        electron: /** @type {any} */ ({
            app,
            BrowserWindow,
            ipcMain: { on: register, handle: register },
            Menu: { buildFromTemplate: (template) => template },
            screen: {
                getCursorScreenPoint: () => ({ x: 1800, y: 1050 }),
                getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } })
            }
        }),
        rootDir: '/app',
        getMainWindow: () => /** @type {any} */ ({ webContents: page }),
        getIconFile: () => 'VRCX.png',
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
        expect(template.find((item) => item.label === 'Dark icon')).toMatchObject({ type: 'checkbox', checked: false });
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

describe('the styled menu', () => {
    it('is drawn, placed on the display, and reused', () => {
        const { ipc, tray, popups, sendModel } = setup('win32');
        expect(tray.setContextMenu).not.toHaveBeenCalled();
        sendModel(MODEL);
        ipc['tray:right-click']();
        const [popup] = popups;
        ipc['did-finish-load']();
        const [, content] = popup.webContents.send.mock.lastCall;
        expect(content).toMatchObject({ title: 'Someone', icon: 'VRCX.png', look: { '--popover': '#fff' } });
        expect(content.look).not.toHaveProperty('not-a-variable');
        expect(popup.show).not.toHaveBeenCalled();
        ipc['tray-menu-drawn']({ sender: popup.webContents }, 500);
        expect(popup.show).toHaveBeenCalledOnce();
        const bounds = popup.setBounds.mock.lastCall[0];
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(1920);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(1040);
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

    it('goes below the pointer when the taskbar is at the top, and never past the display', () => {
        const area = { x: 0, y: 40, width: 1920, height: 1000 };
        const below = placeMenu({ x: 100, y: 20 }, { width: 320, height: 500 }, area);
        expect(below).toMatchObject({ x: 88, y: 40 });
        expect(placeMenu({ x: 100, y: 20 }, { width: 320, height: 5000 }, area)).toMatchObject({ y: 40, height: 1000 });
    });
});

describe("the taskbar button's menu", () => {
    const start = (id) => ['VRCX.exe', '--vrcx-pick=' + encodeURIComponent(id), '--allow-file-access'];

    it('holds what the page marks for it, with folders among the tasks Windows never cuts', () => {
        const { app, sendModel } = setup('win32');
        sendModel(MODEL);
        const [list] = app.setJumpList.mock.lastCall;
        expect(list.map(({ type, name }) => [type, name])).toEqual([
            ['custom', 'VRChat Status'],
            ['tasks', undefined]
        ]);
        expect(list[1].items.map((item) => item.title)).toEqual(['VRChat Photos', 'VRChat Data', 'VRCX Data']);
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
        expect(list[0].items).toHaveLength(5);
    });

    // Why: Windows leaves out a whole category that has a shortcut in it the user has just removed.
    it('leaves out a shortcut the user removed, and a category with none left', () => {
        const { app, sendModel } = setup('win32');
        const [{ items }] = jumpList(readModel(MODEL), process.execPath);
        app.getJumpListSettings.mockReturnValue({ minItems: 10, removedItems: [items[1]] });
        sendModel(MODEL);
        expect(app.setJumpList.mock.lastCall[0][0].items.map((item) => item.title)).toEqual(['Online']);
        app.getJumpListSettings.mockReturnValue({ minItems: 10, removedItems: items });
        sendModel({ ...MODEL, groups: MODEL.groups.map((group) => ({ ...group, label: `${group.label}!` })) });
        expect(app.setJumpList.mock.lastCall[0].map((category) => category.type)).toEqual(['tasks']);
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
        expect(items.map((item) => pickedIn(['VRCX.exe', item.args]))).toEqual(['status:active', 'status:busy']);
        expect(items.every((item) => !item.args.includes(' '))).toBe(true);
        expect(pickedIn(['VRCX.exe', '--vrcx-pick=%'])).toBe('');
        expect(withoutPick(['--startup', items[0].args])).toEqual(['--startup']);
    });

    it('changes the status without opening the window, and nothing it does not offer', () => {
        const { menu, page, calls, sendModel } = setup('win32');
        sendModel(MODEL);
        expect(menu.takeLaunch(['VRCX.exe', 'vrcx://user/x'])).toBe(false);
        expect(menu.takeLaunch(start('status:busy'))).toBe(true);
        expect(page.send).toHaveBeenLastCalledWith('trayMenuPicked', 'status:busy');
        expect(calls.showMainWindow).not.toHaveBeenCalled();
        menu.takeLaunch(start('dark-icon'));
        menu.takeLaunch(start('app:quit'));
        expect(page.send).toHaveBeenCalledOnce();
        expect(calls.quit).not.toHaveBeenCalled();
    });

    it('waits for the account when it started the app, and then does it once', () => {
        const { menu, page, sendModel } = setup('win32');
        menu.takeLaunch(start('status:busy'));
        expect(page.send).not.toHaveBeenCalled();
        sendModel(MODEL);
        sendModel({ ...MODEL, subtitle: 'x' });
        expect(page.send).toHaveBeenCalledOnce();
    });
});

describe("the styled menu's page", () => {
    const root = path.resolve(import.meta.dirname, '../../../..');
    const drawn = vi.fn();
    const pick = vi.fn();
    let show;

    beforeEach(() => {
        document.body.innerHTML = '<div id="menu" tabindex="-1"></div>';
        window.vrcxTrayMenu = { onShow: (fn) => (show = fn), drawn, pick };
        // oxlint-disable-next-line typescript/no-implied-eval -- a plain script of the page, run in this one
        new Function(readFileSync(path.join(root, 'client-desktop/tray-menu.js'), 'utf8'))();
        show({ ...readModel(MODEL), icon: 'VRCX_dark.png' });
    });

    it('draws names as text and marks what is on', () => {
        show({ ...readModel(MODEL), title: '<b>x</b>', icon: 'VRCX.png' });
        expect(document.querySelector('strong').innerHTML).toBe('&lt;b&gt;x&lt;/b&gt;');
        expect(document.querySelector('[data-id="status:active"]').getAttribute('aria-checked')).toBe('true');
        expect(document.querySelector('[data-id="page:feed"] .badge').textContent).toBe('3');
        expect(drawn).toHaveBeenCalled();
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
        expect(focused()).toBe('dark-icon');
        press('Home');
        expect(focused()).toBe('status:active');
        press('Escape');
        expect(pick).toHaveBeenLastCalledWith('');
    });
});

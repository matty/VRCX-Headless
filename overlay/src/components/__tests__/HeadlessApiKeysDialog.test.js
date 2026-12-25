import { createRequire } from 'node:module';

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

import HeadlessApiKeysDialog from '../HeadlessApiKeysDialog.vue';

vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key) => key })
}));

// Render the dialog inline: the real one portals out of the wrapper.
vi.mock('@/components/ui/dialog', () => ({
    Dialog: { props: ['open'], template: '<div v-if="open"><slot /></div>' },
    DialogContent: { template: '<div><slot /></div>' },
    DialogHeader: { template: '<div><slot /></div>' },
    DialogTitle: { template: '<h2><slot /></h2>' },
    DialogDescription: { template: '<p><slot /></p>' }
}));

const SERVER = 'https://pi.example:9010';
let wrapper;

/** What the server got on `/api/rpc`, and what it answers. */
const rpc = vi.fn();
let agent;
let apiKeysService;

/**
 * The desktop client's real path to the server, with only `electron`, `ws`
 * and the network replaced: the shim, the link, the preload and the main
 * process's `vrcx-rpc` handler. A mocked `rpc` would accept any arguments.
 */
async function loadDesktop() {
    const require = createRequire(import.meta.url);
    const handlers = new Map();
    const exposed = {};
    const replaceModule = (id, exports) => {
        const filename = require.resolve(id);
        require.cache[filename] = { id: filename, filename, loaded: true, exports };
    };
    replaceModule('electron', {
        app: { getVersion: () => '20261114.10.2' },
        shell: {},
        ipcMain: { on() {}, handle: (channel, handler) => handlers.set(channel, handler) },
        ipcRenderer: {
            on() {},
            send() {},
            // Arguments and replies are cloned, as Electron does.
            invoke: async (channel, ...args) =>
                structuredClone(await handlers.get(channel)({}, ...structuredClone(args)))
        },
        contextBridge: { exposeInMainWorld: (name, api) => (exposed[name] = api) }
    });
    replaceModule('ws', { WebSocket: class {} });
    const storage = new Map([['VRCX_Servers', JSON.stringify([{ url: SERVER, token: 'token-1', isDefault: true }])]]);
    const connection = require('../../../src-electron/serverConnection.js').install({
        getMainWindow: () => ({ isDestroyed: () => false, webContents: { send() {} } }),
        getVRCXStorage: () => ({ Get: (key) => storage.get(key) ?? '', Set: (k, v) => storage.set(k, v), Save() {} }),
        loadRealApp() {},
        loadServerSetup() {},
        restartApp() {},
        callDotNetMethodChecked() {}
    });
    require('../../../src-electron/preload.js');
    expect(await connection.connectDefaultServer()).toBe(true);
    agent = exposed.vrcxDesktopAgent;
    ({ apiKeysService } = await import('../../../../client-desktop/shims/api-keys-service.ts'));
}

async function serverFetch(url, init) {
    if (url === `${SERVER}/api/session/refresh`) {
        return Response.json({ ok: true, token: 'token-2' });
    }
    return Response.json(url === `${SERVER}/api/rpc` ? await rpc(JSON.parse(init.body)) : {});
}

async function mountOpen() {
    wrapper = mount(HeadlessApiKeysDialog, { props: { open: false }, attachTo: document.body });
    await wrapper.setProps({ open: true });
    await vi.waitFor(() => expect(wrapper.text()).not.toContain('headless_api_keys_loading'));
    return wrapper;
}

/**
 * @param {object} init MessageEvent fields
 */
function sendMessage(init) {
    window.dispatchEvent(new MessageEvent('message', init));
    return flushPromises();
}

afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    delete window.vrcxDesktopAgent;
    delete window.apiKeysService;
    vi.unstubAllGlobals();
    document.documentElement.classList.remove('dark');
});

describe('HeadlessApiKeysDialog.vue (desktop)', () => {
    beforeAll(async () => {
        vi.stubGlobal('fetch', serverFetch);
        await loadDesktop();
    });

    beforeEach(() => {
        vi.stubGlobal('fetch', serverFetch);
        rpc.mockReset();
        rpc.mockResolvedValue({ ok: true, result: { keys: [], scopes: {} } });
        window.vrcxDesktopAgent = agent;
        window.apiKeysService = apiKeysService;
    });

    it("frames the connected server's own page, passing the theme", async () => {
        document.documentElement.classList.add('dark');
        await mountOpen();
        expect(wrapper.find('iframe').attributes('src')).toMatch(
            new RegExp(`^${SERVER}/admin/api-keys\\?bridge=1&theme=dark(&|$)`)
        );
    });

    it('does not frame anything when the server has the API disabled', async () => {
        rpc.mockResolvedValue({ ok: false, error: 'RPC target not available: apikeys' });
        await mountOpen();
        expect(wrapper.find('iframe').exists()).toBe(false);
        expect(wrapper.text()).toContain('status_bar.headless_api_keys_disabled');
    });

    it('shows an error instead of an empty frame when the probe fails', async () => {
        rpc.mockResolvedValue({ ok: false, error: 'Not authenticated with the VRCX server' });
        await mountOpen();
        expect(wrapper.find('iframe').exists()).toBe(false);
        expect(wrapper.find('[role="alert"]').text()).toContain('Not authenticated');
    });

    it.each([
        ['list', [], { keys: [], scopes: {} }],
        ['create', [{ name: 'n', scopes: ['profile:read'] }], { key: 'vrcx_x_y', record: {} }],
        ['revoke', ['key-1'], true]
    ])('forwards %s from its own frame to the server and answers the frame', async (method, args, result) => {
        await mountOpen();
        expect(rpc.mock.calls).toEqual([[{ target: 'apikeys', method: 'list', args: [] }]]);
        const contentWindow = wrapper.find('iframe').element.contentWindow;
        const post = vi.spyOn(contentWindow, 'postMessage');
        rpc.mockClear();
        rpc.mockResolvedValueOnce({ ok: true, result });

        await sendMessage({
            data: { type: 'vrcx-apikeys-rpc', id: 7, method, args },
            origin: SERVER,
            source: contentWindow
        });
        await vi.waitFor(() => expect(post).toHaveBeenCalled());

        expect(rpc.mock.calls).toEqual([[{ target: 'apikeys', method, args }]]);
        // Answered to the server's origin only, never '*'.
        expect(post).toHaveBeenCalledWith(
            { type: 'vrcx-apikeys-rpc-result', id: 7, result: { ok: true, result } },
            SERVER
        );
    });

    it('turns a failed call into an error reply instead of leaving the frame hanging', async () => {
        await mountOpen();
        const contentWindow = wrapper.find('iframe').element.contentWindow;
        const post = vi.spyOn(contentWindow, 'postMessage');
        rpc.mockResolvedValueOnce({ ok: false, error: 'Unknown scope' });
        await sendMessage({
            data: { type: 'vrcx-apikeys-rpc', id: 1, method: 'list', args: [] },
            origin: SERVER,
            source: contentWindow
        });
        await vi.waitFor(() => expect(post).toHaveBeenCalled());
        expect(post.mock.calls[0][0].result).toEqual({ ok: false, error: 'Unknown scope' });
    });

    it('ignores messages from other windows, other origins, other methods or other shapes', async () => {
        await mountOpen();
        const contentWindow = wrapper.find('iframe').element.contentWindow;
        rpc.mockClear();
        const ok = { type: 'vrcx-apikeys-rpc', id: 1, method: 'list', args: [] };

        await sendMessage({ data: ok, origin: SERVER, source: window }); // not our frame
        await sendMessage({ data: ok, origin: 'https://evil.example', source: contentWindow }); // wrong origin
        await sendMessage({ data: { ...ok, method: 'getString' }, origin: SERVER, source: contentWindow }); // not a key method
        await sendMessage({ data: { ...ok, method: 'constructor' }, origin: SERVER, source: contentWindow });
        await sendMessage({ data: { ...ok, type: 'other' }, origin: SERVER, source: contentWindow });
        await sendMessage({ data: null, origin: SERVER, source: contentWindow });

        // A served one, sent last: once it is answered, any call before it would have reached the server.
        const post = vi.spyOn(contentWindow, 'postMessage');
        await sendMessage({ data: { ...ok, method: 'revoke', args: ['last'] }, origin: SERVER, source: contentWindow });
        await vi.waitFor(() => expect(post).toHaveBeenCalled());
        expect(rpc.mock.calls).toEqual([[{ target: 'apikeys', method: 'revoke', args: ['last'] }]]);
    });

    it('stops serving the frame, and drops it, once closed', async () => {
        await mountOpen();
        const contentWindow = wrapper.find('iframe').element.contentWindow;
        await wrapper.setProps({ open: false });
        await flushPromises();
        const list = vi.spyOn(apiKeysService, 'list');
        await sendMessage({
            data: { type: 'vrcx-apikeys-rpc', id: 1, method: 'list', args: [] },
            origin: SERVER,
            source: contentWindow
        });
        expect(list).not.toHaveBeenCalled();
        list.mockRestore();
        expect(wrapper.find('iframe').exists()).toBe(false);
    });
});

describe('HeadlessApiKeysDialog.vue (web client)', () => {
    it('frames the same-origin page when the API is enabled', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 200, ok: true }));
        await mountOpen();
        expect(fetch).toHaveBeenCalledWith('/api/v1/openapi.json');
        expect(wrapper.find('iframe').attributes('src')).toMatch(/^\/admin\/api-keys\?theme=light(&|$)/);
    });

    it('does not frame the page when the API is disabled (it would frame the web client itself)', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 404, ok: false }));
        await mountOpen();
        expect(wrapper.find('iframe').exists()).toBe(false);
        expect(wrapper.text()).toContain('status_bar.headless_api_keys_disabled');
    });

    it('shows an error when the server cannot be reached', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Failed to fetch')));
        await mountOpen();
        expect(wrapper.find('[role="alert"]').text()).toContain('Failed to fetch');
    });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

import { wsState } from '@/services/websocket';

import HeadlessServerStatus from '../HeadlessServerStatus.vue';

vi.mock('@/services/websocket', async () => {
    const { reactive } = await import('vue');
    return { wsState: reactive({ connected: false }) };
});
vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key) })
}));
vi.mock('@/components/ui/popover', () => ({
    Popover: { props: ['open'], template: '<div><slot /></div>' },
    PopoverTrigger: { template: '<div><slot /></div>' },
    PopoverContent: { template: '<div><slot /></div>' }
}));
vi.mock('@/components/ui/tooltip', () => ({
    TooltipWrapper: { props: ['content'], template: '<div :title="content"><slot /></div>' }
}));
vi.mock('@/components/HeadlessApiKeysDialog.vue', () => ({ default: { template: '<div />' } }));

const SERVER_UPDATE = {
    version: '20261114.26.0',
    url: 'https://github.com/x/y/releases/tag/v20261114.26.0',
    publishedAt: '2026-12-26T00:00:00Z'
};
const infoWith = (serverUpdate) => ({
    serverVersion: '20261114.25.0',
    release: null,
    ...(serverUpdate && { serverUpdate })
});
const AVAILABLE = 'status_bar.server_update_available:{"from":"25.0","to":"26.0"}';

let wrapper;
const notice = () => wrapper.find('[data-testid="server-update"]');
const marker = () => wrapper.find('[data-testid="server-update-marker"]');
const button = (label) =>
    notice()
        .findAll('button')
        .find((b) => b.text() === label);

async function mountStatus() {
    wrapper = mount(HeadlessServerStatus, { attachTo: document.body });
    await flushPromises();
}

beforeEach(() => {
    vi.stubGlobal('AppApi', { OpenLink: vi.fn() });
});

afterEach(() => {
    wrapper?.unmount();
    delete window.vrcxDesktopAgent;
    wsState.connected = false;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('in the browser client', () => {
    const answer = (info) => fetch.mockResolvedValue({ ok: true, json: async () => info });

    beforeEach(() => {
        vi.stubGlobal('location', { origin: 'http://web.example:9000', host: 'web.example:9000' });
        vi.stubGlobal('fetch', vi.fn());
    });

    it('marks the status bar entry and shows the versions and what changed', async () => {
        answer(infoWith(SERVER_UPDATE));
        await mountStatus();
        expect(marker().exists()).toBe(true);
        expect(wrapper.find('[title]').attributes('title')).toContain(AVAILABLE);
        expect(notice().text()).toContain(AVAILABLE);
        await button('status_bar.server_update_changes').trigger('click');
        expect(AppApi.OpenLink).toHaveBeenCalledWith(SERVER_UPDATE.url);
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['an up-to-date server, or one older than the field', infoWith(undefined)],
        ['a field this app cannot read', infoWith({ version: 26 })]
    ])('shows nothing for %s', async (_name, info) => {
        answer(info);
        await mountStatus();
        expect(marker().exists()).toBe(false);
        expect(notice().exists()).toBe(false);
        expect(wrapper.find('[title]').attributes('title')).not.toContain('server_update');
    });

    it('goes away once the server is back on the new version', async () => {
        wsState.connected = true;
        answer(infoWith(SERVER_UPDATE));
        await mountStatus();
        wsState.connected = false;
        await flushPromises();
        answer({ ...infoWith(undefined), serverVersion: '20261114.26.0' });
        wsState.connected = true;
        await flushPromises();
        expect(marker().exists()).toBe(false);
    });
});

describe('in the desktop client', () => {
    let reportStatus;

    function desktopAgent(getServerUpdateInfo) {
        window.vrcxDesktopAgent = {
            getServerStatus: vi.fn().mockResolvedValue({ url: 'https://pi:9010', label: 'pi:9010', reachable: true }),
            listServers: vi.fn().mockResolvedValue([]),
            getCaCertStatus: vi.fn().mockResolvedValue({ imported: false }),
            onServerStatusChanged: (callback) => {
                reportStatus = callback;
                return () => {};
            },
            getServerUpdateInfo
        };
    }

    it('reads the update info through the main process', async () => {
        vi.stubGlobal('fetch', vi.fn());
        desktopAgent(vi.fn().mockResolvedValue({ ok: true, result: infoWith(SERVER_UPDATE) }));
        await mountStatus();
        expect(marker().exists()).toBe(true);
        expect(notice().text()).toContain(AVAILABLE);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('keeps the notice while the server is away, and drops it when it returns updated', async () => {
        const getServerUpdateInfo = vi.fn().mockResolvedValue({ ok: true, result: infoWith(SERVER_UPDATE) });
        desktopAgent(getServerUpdateInfo);
        await mountStatus();
        getServerUpdateInfo.mockResolvedValue({ ok: false, error: 'offline' });
        reportStatus({ reachable: false });
        await flushPromises();
        expect(marker().exists()).toBe(true);
        getServerUpdateInfo.mockResolvedValue({ ok: true, result: infoWith(undefined) });
        reportStatus({ reachable: true });
        await flushPromises();
        expect(marker().exists()).toBe(false);
    });
});

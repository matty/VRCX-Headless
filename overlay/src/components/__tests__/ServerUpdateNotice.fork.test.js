import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

import { dismissServerUpdate, serverUpdateProgress, UPDATE_DEADLINE_MS } from '@/composables/useServerUpdate';
import { toast } from 'vue-sonner';
import { wsState } from '@/services/websocket';

import HeadlessServerStatus from '../HeadlessServerStatus.vue';

vi.mock('@/services/websocket', async () => {
    const { reactive } = await import('vue');
    return { wsState: reactive({ connected: false }) };
});
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key) })
}));
vi.mock('@/components/ui/popover', () => ({
    Popover: { name: 'Popover', props: ['open'], template: '<div><slot /></div>' },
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
    delete window.serverUpdateService;
    serverUpdateProgress.phase = 'idle';
    dismissServerUpdate();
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

describe('the "Update server" button', () => {
    const UPDATE = { ...SERVER_UPDATE, canUpdateFromApp: true };
    const UPDATE_NOW = 'status_bar.server_update_now';
    const versions = '{"from":"25.0","to":"26.0"}';
    let request;

    const answer = (info) => fetch.mockResolvedValue({ ok: true, json: async () => info });
    const newVersion = () => answer({ ...infoWith(undefined), serverVersion: '20261114.26.0' });

    async function press() {
        await button(UPDATE_NOW).trigger('click');
        await button(UPDATE_NOW).trigger('click');
        await vi.advanceTimersByTimeAsync(0);
    }

    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
        vi.stubGlobal('location', { origin: 'http://web.example:9000', host: 'web.example:9000' });
        vi.stubGlobal('fetch', vi.fn());
        sessionStorage.clear();
        toast.success.mockClear();
        toast.error.mockClear();
        request = vi.fn().mockResolvedValue({ state: 'asked' });
        window.serverUpdateService = { request };
        answer(infoWith(UPDATE));
        await mountStatus();
    });

    it('is not there unless the server says it can', async () => {
        expect(button(UPDATE_NOW)).toBeDefined();
        wrapper.unmount();
        answer(infoWith(SERVER_UPDATE));
        await mountStatus();
        expect(button(UPDATE_NOW)).toBeUndefined();
        expect(button('status_bar.server_update_changes')).toBeDefined();
    });

    it('asks first, and does nothing when cancelled', async () => {
        await button(UPDATE_NOW).trigger('click');
        expect(notice().text()).toContain('status_bar.server_update_confirm_detail');
        await button('status_bar.headless_cancel').trigger('click');
        expect(notice().text()).toContain(AVAILABLE);
        expect(request).not.toHaveBeenCalled();
    });

    it.each([['asked'], ['alreadyAsked'], ['lost']])(
        'follows the update through the server going away (%s)',
        async (state) => {
            request.mockResolvedValue({ state });
            await press();
            expect(request).toHaveBeenCalledExactlyOnceWith();
            expect(notice().text()).toContain('status_bar.server_update_updating');
            expect(button(UPDATE_NOW)).toBeUndefined();
            fetch.mockRejectedValue(new TypeError('Failed to fetch'));
            await vi.advanceTimersByTimeAsync(20_000);
            expect(notice().text()).toContain('status_bar.server_update_updating');
            newVersion();
            await vi.advanceTimersByTimeAsync(5000);
            expect(notice().exists()).toBe(false);
            expect(marker().exists()).toBe(false);
            expect(toast.success).toHaveBeenCalledExactlyOnceWith(`status_bar.server_update_updated:${versions}`);
            const asked = fetch.mock.calls.length;
            await vi.advanceTimersByTimeAsync(UPDATE_DEADLINE_MS);
            expect(fetch).toHaveBeenCalledTimes(asked);
        }
    );

    it('says so when the server is on the same version after five minutes', async () => {
        await press();
        await vi.advanceTimersByTimeAsync(UPDATE_DEADLINE_MS - 1000);
        expect(notice().text()).toContain('status_bar.server_update_updating');
        await vi.advanceTimersByTimeAsync(1000);
        expect(notice().text()).toContain(`status_bar.server_update_unchanged:${versions}`);
        expect(notice().text()).toContain('status_bar.server_update_by_hand');
        expect(toast.error).toHaveBeenCalledTimes(1);
        // A slow download that finishes after all.
        newVersion();
        wsState.connected = true;
        await vi.advanceTimersByTimeAsync(0);
        expect(notice().exists()).toBe(false);
        expect(toast.success).toHaveBeenCalledTimes(1);
    });

    it('says how it ended in the panel while that is open, until it is closed', async () => {
        const setOpen = async (isOpen) => {
            wrapper.findComponent({ name: 'Popover' }).vm.$emit('update:open', isOpen);
            await vi.advanceTimersByTimeAsync(0);
        };
        await setOpen(true);
        await press();
        await setOpen(false);
        await setOpen(true);
        expect(notice().text()).toContain('status_bar.server_update_updating');
        newVersion();
        await vi.advanceTimersByTimeAsync(5000);
        expect(notice().text()).toContain(`status_bar.server_update_updated:${versions}`);
        expect(toast.success).not.toHaveBeenCalled();
        await setOpen(false);
        expect(notice().exists()).toBe(false);
    });

    it.each([
        ['status', '404'],
        ['redirect', '302'],
        ['tls', 'DEPTH_ZERO_SELF_SIGNED_CERT'],
        ['unreachable', 'ECONNREFUSED']
    ])('says why it failed (%s)', async (reason, detail) => {
        request.mockResolvedValue({ state: 'failed', reason, detail });
        await press();
        expect(notice().text()).toContain('status_bar.server_update_failed');
        expect(notice().text()).toContain(`status_bar.server_update_failed_${reason}:{"code":"${detail}"}`);
        expect(notice().text()).toContain('status_bar.server_update_by_hand');
    });

    it('says why a server that updates itself did not, and offers it again unless it was undone', async () => {
        await press();
        answer(infoWith({ ...UPDATE, failure: { reason: 'download', detail: '503' } }));
        await vi.advanceTimersByTimeAsync(5000);
        expect(notice().text()).toContain('status_bar.server_update_failed_download:{"code":"503"}');
        expect(toast.error).toHaveBeenCalledTimes(1);
        await press();
        expect(request).toHaveBeenCalledTimes(2);
        answer(infoWith({ ...SERVER_UPDATE, failure: { reason: 'rolledBack', detail: '' } }));
        await vi.advanceTimersByTimeAsync(5000);
        expect(notice().text()).toContain('status_bar.server_update_failed_rolled_back');
        expect(button(UPDATE_NOW)).toBeUndefined();
        // Another device, or this one later, is told as well.
        dismissServerUpdate();
        await vi.advanceTimersByTimeAsync(0);
        expect(notice().text()).toContain(`status_bar.server_update_rolled_back:${versions}`);
    });

    it('says when the server could not be asked at all', async () => {
        request.mockRejectedValue(new Error('Could not reach the VRCX server'));
        await press();
        expect(notice().text()).toContain('status_bar.server_update_failed_not_sent');
    });

    it('shows the server as it is now when there is nothing to update', async () => {
        request.mockResolvedValue({ state: 'noUpdate' });
        answer(infoWith(undefined));
        await press();
        await vi.advanceTimersByTimeAsync(0);
        expect(notice().exists()).toBe(false);
    });

    it('is still followed after the page reloads for the new version, for the time that is left', async () => {
        await press();
        const stored = sessionStorage.getItem('vrcx_server_update');
        wrapper.unmount();
        serverUpdateProgress.phase = 'idle';
        sessionStorage.setItem('vrcx_server_update', stored);
        await vi.advanceTimersByTimeAsync(60_000);
        await mountStatus();
        expect(notice().text()).toContain('status_bar.server_update_updating');
        await vi.advanceTimersByTimeAsync(UPDATE_DEADLINE_MS - 60_000);
        expect(notice().text()).toContain('status_bar.server_update_unchanged');
        expect(sessionStorage.getItem('vrcx_server_update')).toBeNull();
    });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';

import { dismissServerUpdate, POLL_MS, serverUpdateProgress } from '@/composables/useServerUpdate';

import ForkUpdateSettings from '../ForkUpdateSettings.vue';

const mocks = vi.hoisted(() => ({ store: {}, openExternalLink: vi.fn(), attached: true }));

vi.mock('pinia', () => ({ storeToRefs: (store) => store }));
vi.mock('@/stores', () => ({ useVRCXUpdaterStore: () => mocks.store }));
vi.mock('@/shared/utils', () => ({
    openExternalLink: mocks.openExternalLink,
    formatDateFilter: (date) => `at ${date}`
}));
vi.mock('@/shared/utils/serverAttached.js', () => ({ isServerAttached: () => mocks.attached }));
vi.mock('vue-i18n', () => ({
    useI18n: () => ({
        t: (key, params) => {
            const name = key.split('.').pop();
            return params && Object.keys(params).length ? `${name}:${JSON.stringify(params)}` : name;
        }
    })
}));

const REPO = 'https://github.com/operator/fork';
let wrapper;

const button = (label) => wrapper.findAll('button').find((b) => b.text() === label);

function show(state = {}) {
    for (const [key, value] of Object.entries(state)) {
        mocks.store[key].value = value;
    }
    wrapper = mount(ForkUpdateSettings);
}

beforeEach(() => {
    mocks.attached = true;
    mocks.openExternalLink.mockClear();
    mocks.store = {
        forkUpdateStatus: ref('idle'),
        forkUpdateError: ref(''),
        forkUpdateVersion: ref(''),
        forkUpdateCheckedAt: ref(''),
        forkUpdateRepoUrl: ref(REPO),
        forkServerVersion: ref(''),
        installedForkVersion: ref('1.2.0'),
        updateProgress: ref(0),
        checkForForkUpdate: vi.fn(),
        showChangeLogDialog: vi.fn(),
        updateProgressText: () => '40%'
    };
});

afterEach(() => {
    wrapper?.unmount();
    serverUpdateProgress.phase = 'idle';
    dismissServerUpdate();
    delete window.vrcxDesktopAgent;
    delete window.serverUpdateService;
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('ForkUpdateSettings', () => {
    it('says a check may restart the app, and checks past the server cache', async () => {
        show();
        expect(wrapper.text()).toContain('idle_detail:{"version":"1.2.0"}');
        await button('check_now').trigger('click');
        expect(mocks.store.checkForForkUpdate).toHaveBeenCalledWith({ force: true });
    });

    it('cannot be pressed twice while it checks', () => {
        show({ forkUpdateStatus: 'checking' });
        expect(button('check_now').attributes('disabled')).toBeDefined();
    });

    it('says when it last found nothing newer', () => {
        show({ forkUpdateStatus: 'in-sync', forkUpdateCheckedAt: 'noon' });
        expect(wrapper.text()).toContain('in_sync_detail:{"version":"1.2.0","time":"at noon"}');
        expect(button('check_again')).toBeDefined();
    });

    it('shows the download, with nothing to press', () => {
        show({ forkUpdateStatus: 'installing', forkUpdateVersion: '1.2.1', updateProgress: 40 });
        expect(wrapper.text()).toContain('installing:{"version":"1.2.1"}');
        expect(wrapper.find('[role="progressbar"]').attributes('aria-valuenow')).toBe('40');
        expect(button('check_now')).toBeUndefined();
    });

    it.each([
        [
            { forkUpdateVersion: '1.2.1', forkUpdateError: 'bad hash' },
            'install_failed_detail:{"client":"1.2.0","version":"1.2.1","error":"bad hash"}'
        ],
        [{ forkUpdateError: 'offline', forkServerVersion: '1.2.0' }, 'check_failedoffline'],
        [{ forkServerVersion: '1.3.0' }, 'no_release_detail:{"client":"1.2.0","server":"1.3.0"}']
    ])('tells apart what went wrong: %o', async (state, expected) => {
        show({ forkUpdateStatus: 'mismatch-offline', ...state });
        expect(wrapper.text()).toContain(expected);
        expect(button('retry')).toBeDefined();
        await button('download_manually').trigger('click');
        expect(mocks.openExternalLink).toHaveBeenCalledWith(`${REPO}/releases`);
    });

    it('offers a build that cannot update itself only the manual download', () => {
        show({ forkUpdateStatus: 'unsupported' });
        expect(button('download_manually')).toBeDefined();
        expect(button('check_now')).toBeUndefined();
    });

    it('links the repository and says who chose it', async () => {
        show();
        expect(wrapper.text()).toContain('source_server');
        await button('operator/fork').trigger('click');
        expect(mocks.openExternalLink).toHaveBeenCalledWith(REPO);
        wrapper.unmount();
        mocks.attached = false;
        show();
        expect(wrapper.text()).toContain('source_local');
    });

    it('opens the changelog', async () => {
        show();
        await button('changelog_open').trigger('click');
        expect(mocks.store.showChangeLogDialog).toHaveBeenCalled();
    });
});

describe("the server's own update", () => {
    const UPDATE = { version: '20261114.26.0', url: `${REPO}/releases/tag/v20261114.26.0`, canUpdateFromApp: true };
    const AVAILABLE = 'server_update_available:{"from":"25.0","to":"26.0"}';
    const UPDATE_NOW = 'server_update_now';
    let answer;
    let linkIsBack;

    const server = (version, serverUpdate) => ({
        ok: true,
        result: { serverVersion: version, release: null, ...(serverUpdate && { serverUpdate }) }
    });

    async function showWith(reply, state) {
        answer = reply;
        show(state);
        await flushPromises();
    }

    async function press() {
        await button(UPDATE_NOW).trigger('click');
        await button(UPDATE_NOW).trigger('click');
        await vi.advanceTimersByTimeAsync(0);
    }

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
        window.vrcxDesktopAgent = { getServerUpdateInfo: vi.fn(async () => answer) };
        window.serverUpdateService = { request: vi.fn().mockResolvedValue({ state: 'asked' }) };
        linkIsBack = vi.fn().mockResolvedValue(true);
        vi.stubGlobal('updateService', { linkIsBack });
    });

    it('is offered, and the app is not called up to date meanwhile', async () => {
        await showWith(server('20261114.25.0', UPDATE), { forkUpdateStatus: 'in-sync' });
        expect(wrapper.text()).toContain(AVAILABLE);
        expect(wrapper.find('[role="status"]').text()).toBe('in_sync_with_server');
        expect(button('server_guide')).toBeUndefined();
    });

    it('is looked up again after a check, which refreshes what the server knows', async () => {
        await showWith(server('20261114.25.0'));
        expect(wrapper.text()).not.toContain('server_update');
        mocks.store.checkForForkUpdate.mockImplementation(async () => {
            answer = server('20261114.25.0', UPDATE);
        });
        await button('check_now').trigger('click');
        await flushPromises();
        expect(wrapper.text()).toContain(AVAILABLE);
    });

    it('links the guide when the server cannot be updated from the app', async () => {
        await showWith(server('20261114.25.0', { ...UPDATE, canUpdateFromApp: undefined }));
        expect(button(UPDATE_NOW)).toBeUndefined();
        await button('server_guide').trigger('click');
        expect(mocks.openExternalLink).toHaveBeenCalledWith(expect.stringContaining('docs/guide/updating.md'));
    });

    it('is started once confirmed, and the app then looks for its own', async () => {
        await showWith(server('20261114.25.0', UPDATE));
        await press();
        expect(window.serverUpdateService.request).toHaveBeenCalledTimes(1);
        expect(wrapper.text()).toContain('server_update_updating');

        answer = { ok: false, error: 'offline' };
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(mocks.store.checkForForkUpdate).not.toHaveBeenCalled();

        answer = server('20261114.26.0');
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(mocks.store.checkForForkUpdate).toHaveBeenCalledExactlyOnceWith({ force: true });
    });

    it('leaves the app to the version-mismatch screen when the two no longer understand each other', async () => {
        linkIsBack.mockResolvedValue(false);
        await showWith(server('20261114.25.0', UPDATE));
        await press();
        answer = server('20261114.26.0');
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(linkIsBack).toHaveBeenCalled();
        expect(mocks.store.checkForForkUpdate).not.toHaveBeenCalled();
    });

    it('shows why it failed, and does not touch the app', async () => {
        window.serverUpdateService.request.mockResolvedValue({ state: 'failed', reason: 'status', detail: '404' });
        await showWith(server('20261114.25.0', UPDATE));
        await press();
        expect(wrapper.text()).toContain('server_update_failed_status:{"code":"404"}');
        expect(mocks.store.checkForForkUpdate).not.toHaveBeenCalled();
    });

    it('is not asked for in local mode', async () => {
        mocks.attached = false;
        await showWith(server('20261114.25.0', UPDATE));
        expect(window.vrcxDesktopAgent.getServerUpdateInfo).not.toHaveBeenCalled();
        expect(wrapper.text()).not.toContain('server_update');
    });
});

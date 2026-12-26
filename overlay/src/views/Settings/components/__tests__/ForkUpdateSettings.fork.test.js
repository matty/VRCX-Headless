import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { ref } from 'vue';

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

afterEach(() => wrapper?.unmount());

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

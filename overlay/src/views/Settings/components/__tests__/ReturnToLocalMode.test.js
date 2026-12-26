import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

import ReturnToLocalMode from '../ReturnToLocalMode.vue';

vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key) })
}));

// In place instead of teleported to the body, so the wrapper finds what it shows.
vi.mock('@/components/ui/dialog', () => {
    const slot = { template: '<div><slot /></div>' };
    return {
        Dialog: { props: ['open'], template: '<div v-if="open"><slot /></div>' },
        DialogContent: slot,
        DialogDescription: slot,
        DialogFooter: slot,
        DialogHeader: slot,
        DialogTitle: slot
    };
});

let wrapper;
let agent;
let waitUntilSent;

const buttonByText = (needle) => wrapper.findAll('button').find((b) => b.text().includes(needle));
const text = () => wrapper.text();

beforeEach(() => {
    agent = {
        mode: 'headless',
        getReturnInfo: vi.fn().mockResolvedValue({ exists: true, modified: '2026-01-02T12:00:00.000Z' }),
        returnWithServerData: vi.fn().mockResolvedValue({ ok: true }),
        returnKeepingLocal: vi.fn().mockResolvedValue({ ok: true })
    };
    waitUntilSent = vi.fn().mockResolvedValue(0);
    window.vrcxDesktopAgent = agent;
    window.deviceOutboxService = { waitUntilSent };
});

afterEach(() => {
    wrapper?.unmount();
    delete window.vrcxDesktopAgent;
    delete window.deviceOutboxService;
});

/** @param {'with_data' | 'keep'} choice */
async function openChoice(choice) {
    wrapper = mount(ReturnToLocalMode);
    await buttonByText('local_mode_return.open').trigger('click');
    await buttonByText(`local_mode_return.${choice}`).trigger('click');
    await flushPromises();
}

const confirm = () => wrapper.find('input[type="checkbox"]').setValue(true);

async function submit() {
    await wrapper.find('form').trigger('submit');
    await flushPromises();
}

describe('ReturnToLocalMode.vue', () => {
    it('brings the data only once the replacement is confirmed', async () => {
        await openChoice('with_data');
        expect(text()).toContain('local_mode_return.replaces');
        expect(text()).toContain('2026');
        expect(text()).toContain('local_mode_return.sign_in');
        expect(text()).toContain('local_mode_return.server_stays');
        expect(buttonByText('local_mode_return.start').attributes('disabled')).toBeDefined();
        await submit();
        expect(agent.returnWithServerData).not.toHaveBeenCalled();

        await confirm();
        await submit();
        expect(waitUntilSent).toHaveBeenCalledOnce();
        expect(agent.returnWithServerData).toHaveBeenCalledOnce();
        expect(agent.returnKeepingLocal).not.toHaveBeenCalled();
    });

    it('is offered only by a desktop in headless mode, and starts closed', () => {
        wrapper = mount(ReturnToLocalMode);
        expect(text()).toContain('open_label');
        expect(text()).not.toContain('caution');
        wrapper.unmount();
        agent.mode = 'local';
        wrapper = mount(ReturnToLocalMode);
        expect(wrapper.find('[data-testid="return-to-local"]').exists()).toBe(false);
        wrapper.unmount();
        delete window.vrcxDesktopAgent;
        wrapper = mount(ReturnToLocalMode);
        expect(wrapper.find('[data-testid="return-to-local"]').exists()).toBe(false);
    });

    it('warns before it offers the choices', async () => {
        wrapper = mount(ReturnToLocalMode);
        await buttonByText('local_mode_return.open').trigger('click');
        expect(text()).toContain('local_mode_return.caution');
        expect(agent.getReturnInfo).not.toHaveBeenCalled();
    });

    it('goes back to the database already here only once that is confirmed', async () => {
        await openChoice('keep');
        expect(text()).toContain('local_mode_return.keep_hint');
        await submit();
        expect(agent.returnKeepingLocal).not.toHaveBeenCalled();
        await confirm();
        await submit();
        expect(agent.returnKeepingLocal).toHaveBeenCalledOnce();
        expect(agent.returnWithServerData).not.toHaveBeenCalled();
    });

    it('says so when this computer has no database', async () => {
        agent.getReturnInfo.mockResolvedValue({ exists: false, modified: null });
        await openChoice('keep');
        expect(text()).toContain('local_mode_return.keep_none');
        await buttonByText('cancel_button').trigger('click');
        await buttonByText('local_mode_return.open').trigger('click');
        await buttonByText('local_mode_return.with_data').trigger('click');
        await flushPromises();
        expect(text()).not.toContain('local_mode_return.replaces');
    });

    it('asks before leaving game log events unsent', async () => {
        waitUntilSent.mockResolvedValue(3);
        await openChoice('keep');
        await confirm();
        await submit();
        expect(text()).toContain('local_mode_return.unsent:{"count":3}');
        expect(agent.returnKeepingLocal).not.toHaveBeenCalled();

        expect(buttonByText('local_mode_return.anyway')).toBeDefined();
        await submit();
        expect(agent.returnKeepingLocal).toHaveBeenCalledOnce();
        expect(waitUntilSent).toHaveBeenCalledOnce();
    });

    it('does not go on once cancelled or closed while the events are sent', async () => {
        for (const leave of [() => buttonByText('cancel_button').trigger('click'), () => wrapper.unmount()]) {
            let sent;
            waitUntilSent.mockReturnValue(new Promise((resolve) => (sent = resolve)));
            await openChoice('keep');
            await confirm();
            await submit();
            expect(text()).toContain('local_mode_return.sending');
            await leave();
            sent(0);
            await flushPromises();
            expect(agent.returnKeepingLocal).not.toHaveBeenCalled();
        }
    });

    it('shows why it could not, and can be tried again', async () => {
        agent.returnKeepingLocal.mockResolvedValue({ ok: false, error: 'Already in local mode.' });
        await openChoice('keep');
        await confirm();
        await submit();
        expect(text()).toContain('Already in local mode.');
        expect(buttonByText('local_mode_return.keep_start').attributes('disabled')).toBeUndefined();
    });
});

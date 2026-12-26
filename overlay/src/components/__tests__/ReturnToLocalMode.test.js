import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

import ReturnToLocalMode from '../ReturnToLocalMode.vue';

vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key) })
}));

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
    await buttonByText('return_local_open').trigger('click');
    await buttonByText(`return_local_${choice}`).trigger('click');
    await flushPromises();
}

async function submit() {
    await wrapper.find('form').trigger('submit');
    await flushPromises();
}

describe('ReturnToLocalMode.vue', () => {
    it('brings the data only once the replacement is confirmed', async () => {
        await openChoice('with_data');
        expect(text()).toContain('return_local_replaces');
        expect(text()).toContain('2026');
        expect(text()).toContain('return_local_sign_in');
        expect(text()).toContain('return_local_server_stays');
        expect(buttonByText('return_local_start').attributes('disabled')).toBeDefined();
        await submit();
        expect(agent.returnWithServerData).not.toHaveBeenCalled();

        await wrapper.find('input[type="checkbox"]').setValue(true);
        await submit();
        expect(waitUntilSent).toHaveBeenCalledOnce();
        expect(agent.returnWithServerData).toHaveBeenCalledOnce();
        expect(agent.returnKeepingLocal).not.toHaveBeenCalled();
    });

    it('says when it needs the room of the sections above it', async () => {
        await openChoice('keep');
        expect(wrapper.emitted('active').at(-1)).toEqual([true]);
        await buttonByText('headless_cancel').trigger('click');
        expect(wrapper.emitted('active').at(-1)).toEqual([false]);
    });

    it('goes back to the database already here without a confirmation', async () => {
        await openChoice('keep');
        expect(text()).toContain('return_local_keep_hint');
        await submit();
        expect(agent.returnKeepingLocal).toHaveBeenCalledOnce();
        expect(agent.returnWithServerData).not.toHaveBeenCalled();
    });

    it('says so when this computer has no database', async () => {
        agent.getReturnInfo.mockResolvedValue({ exists: false, modified: null });
        await openChoice('keep');
        expect(text()).toContain('return_local_keep_none');
        await buttonByText('headless_cancel').trigger('click');
        await buttonByText('return_local_open').trigger('click');
        await buttonByText('return_local_with_data').trigger('click');
        await flushPromises();
        expect(text()).not.toContain('return_local_replaces');
    });

    it('asks before leaving game log events unsent', async () => {
        waitUntilSent.mockResolvedValue(3);
        await openChoice('keep');
        await submit();
        expect(text()).toContain('return_local_unsent:{"count":3}');
        expect(agent.returnKeepingLocal).not.toHaveBeenCalled();

        expect(buttonByText('return_local_anyway')).toBeDefined();
        await submit();
        expect(agent.returnKeepingLocal).toHaveBeenCalledOnce();
        expect(waitUntilSent).toHaveBeenCalledOnce();
    });

    it('does not go on once cancelled or closed while the events are sent', async () => {
        for (const leave of [() => buttonByText('headless_cancel').trigger('click'), () => wrapper.unmount()]) {
            let sent;
            waitUntilSent.mockReturnValue(new Promise((resolve) => (sent = resolve)));
            await openChoice('keep');
            await submit();
            expect(text()).toContain('return_local_sending');
            await leave();
            sent(0);
            await flushPromises();
            expect(agent.returnKeepingLocal).not.toHaveBeenCalled();
        }
    });

    it('shows why it could not, and can be tried again', async () => {
        agent.returnKeepingLocal.mockResolvedValue({ ok: false, error: 'Already in local mode.' });
        await openChoice('keep');
        await submit();
        expect(text()).toContain('Already in local mode.');
        expect(buttonByText('return_local_keep_start').attributes('disabled')).toBeUndefined();
    });
});

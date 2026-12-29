// @vitest-environment jsdom
/**
 * An app of another version than its server: the link that closed for it
 * opens the update prompt, and the prompt and Settings' update check
 * (`window.updateService`) both read the server's update info through the
 * main process, sending no RPC. What a person sees and can do is tested on
 * the built app (`../browser/desktop-upgrade.browser.ts`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLink } from '../../../shared/link/link.ts';
import { createElectronTransport, type SyncEvent } from '../../../shared/link/transport-electron.ts';
import { CLOSE_CODES, PROTOCOL } from '../../../shared/protocol/version.ts';
import { fakeActions, quietLog } from './fakes.ts';

const { setRpcLink } = await import('../../../client-desktop/shims/agent-rpc.ts');
const { buildDesktopLinkActions } = await import('../../../client-desktop/shims/link-actions.ts');
const { updateService } = await import('../../../client-desktop/shims/update-service.ts');
const { offerAppUpdate, RECHECK_MS } = await import('../../../client-desktop/shims/version-mismatch-prompt.ts');

const ASSET = 'https://github.com/WentTheFox/VRCX-Headless/releases/download/v20261114.11.0/VRCX';
const INFO = {
    serverVersion: '20261114.11.0',
    release: {
        tag: 'v20261114.11.0',
        assets: ['x64.AppImage', 'win-x64.exe'].map((suffix) => ({
            name: `VRCX-${suffix}`,
            digest: `sha256:${'a'.repeat(64)}`,
            size: 10,
            downloadUrl: `${ASSET}-${suffix}`
        }))
    },
    repo: 'a/b',
    repoLocked: false
};

function fakeAgent() {
    let listener: ((event: SyncEvent) => void) | null = null;
    const agent = {
        connects: [] as string[],
        syncConnect: vi.fn((query: string) => agent.connects.push(query)),
        syncClose: vi.fn(),
        syncAck: vi.fn(),
        onSyncEvent: (callback: (event: SyncEvent) => void) => {
            listener = callback;
        },
        rpc: vi.fn(async () => ({ httpStatus: 200, body: JSON.stringify({ ok: true, result: INFO }) })),
        getServerUpdateInfo: vi.fn(async (): Promise<any> => ({ ok: true, result: INFO })),
        requestServerUpdate: vi.fn(async (): Promise<any> => ({ ok: true, result: { state: 'asked' } })),
        emit: (event: SyncEvent) => listener?.(event)
    };
    return agent;
}

async function linkOn(agent: ReturnType<typeof fakeAgent>) {
    (window as any).vrcxDesktopAgent = agent;
    const { onProtocolMismatch, onServerVersion } = buildDesktopLinkActions({ standIn: {} as any });
    const link = createLink({
        transport: createElectronTransport(agent),
        actions: fakeActions({ onProtocolMismatch, onServerVersion }),
        clientId: 'client-aaaa',
        log: quietLog
    });
    setRpcLink(link);
    await link.start();
    return link;
}

const prompt = () => document.querySelector('[role="alertdialog"]');
const mismatch = (agent: ReturnType<typeof fakeAgent>, client: 'older' | 'newer') =>
    agent.emit({
        type: 'versionMismatch',
        query: agent.connects.at(-1),
        client,
        serverVersion: client === 'older' ? INFO.serverVersion : '20261114.9.0'
    });

beforeEach(() => {
    vi.stubGlobal('AppApi', { GetVersion: vi.fn(async () => 'VRCX 20261114.10.0') });
    (window as any).electron = { getCanSelfUpdate: async () => true, getArch: async () => 'x64', restartApp: vi.fn() };
});

afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    delete (window as any).electron;
    delete (window as any).vrcxDesktopAgent;
});

describe('an app older than its server', () => {
    it('is asked to update, reading the update info through the main process', async () => {
        const agent = fakeAgent();
        const link = await linkOn(agent);
        const query = agent.connects.at(-1);
        agent.emit({ type: 'open', query });
        agent.emit({
            type: 'close',
            query,
            code: CLOSE_CODES.protocol,
            reason: JSON.stringify({ client: 'older', serverVersion: INFO.serverVersion })
        });

        await vi.waitFor(() => expect(prompt()?.textContent).toContain('Version 20261114.11.0 is ready to install.'));
        expect(link.state).toBe('versionMismatch');
        // Settings' Retry takes the same path.
        expect(await updateService.getUpdateInfo({ force: true })).toEqual(INFO);
        expect(agent.getServerUpdateInfo).toHaveBeenCalledTimes(2);
        expect(agent.rpc).not.toHaveBeenCalled();
        await expect(link.rpc('db', 'anything')).rejects.toThrow(/versionMismatch/);
    });

    it('is told when the update info cannot be read', async () => {
        const agent = fakeAgent();
        agent.getServerUpdateInfo.mockResolvedValue({ ok: false, error: 'The server answered 500' });
        await linkOn(agent);
        mismatch(agent, 'older');
        await vi.waitFor(() => expect(prompt()?.textContent).toContain('The server answered 500'));
        await expect(updateService.getUpdateInfo()).rejects.toThrow(/update info: The server answered 500/);
        expect(agent.rpc).not.toHaveBeenCalled();
    });

    it.each([
        ['no newer release', { release: { ...INFO.release, tag: 'v20261114.10.0' } }, 'is not newer than this app'],
        ['no file for this computer', { release: { ...INFO.release, assets: [] } }, 'has no installer'],
        [
            'a file whose hash cannot be checked',
            { release: { ...INFO.release, assets: INFO.release.assets.map((asset) => ({ ...asset, digest: '' })) } },
            'no verifiable sha256 digest'
        ]
    ])('is not offered %s', async (_name, change, why) => {
        const agent = fakeAgent();
        agent.getServerUpdateInfo.mockResolvedValue({ ok: true, result: { ...INFO, ...change } });
        await linkOn(agent);
        mismatch(agent, 'older');
        await vi.waitFor(() => expect(prompt()?.textContent).toContain(why));
        expect(prompt()?.textContent).not.toContain('Update and restart');
    });
});

describe('a server of a newer release that speaks the same protocol', () => {
    const text = () => prompt()?.textContent ?? '';
    const press = (label: string) =>
        [...document.querySelectorAll('button')].find((node) => node.textContent === label)?.click();
    const settle = () => vi.advanceTimersByTimeAsync(0);
    let agent: ReturnType<typeof fakeAgent>;
    let link: Awaited<ReturnType<typeof linkOn>>;

    /** The server (re)starts on `serverVersion`, and the link connects to it. */
    async function serverRuns(serverVersion: string) {
        if (link.state === 'connected') {
            agent.emit({ type: 'close', query: agent.connects.at(-1), code: CLOSE_CODES.shuttingDown, reason: '' });
            await vi.advanceTimersByTimeAsync(2000);
        }
        agent.emit({ type: 'open', query: agent.connects.at(-1) });
        const hello = { t: 'hello', protocol: PROTOCOL, epoch: 'e', seq: 0, resumed: false, server: 'test' };
        agent.emit({ type: 'message', data: JSON.stringify({ ...hello, serverVersion }) });
        await settle();
    }

    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        document.body.innerHTML = '<div id="root"></div>';
        agent = fakeAgent();
        link = await linkOn(agent);
    });

    afterEach(async () => {
        vi.useRealTimers();
        // The module outlives the test: no server is connected for the next one.
        await offerAppUpdate('');
    });

    it('asks when the server is updated while the app is open, and not before', async () => {
        await serverRuns('20261114.10');
        expect(prompt()).toBeNull();
        await serverRuns('20261114.11');
        expect(text()).toContain('Update VRCX to match your server');
        expect(text()).toContain('Version 20261114.11.0 is ready to install.');
        expect(await updateService.linkIsBack()).toBe(false);
    });

    it('leaves the app working when put off, and asks again for the next version only', async () => {
        await serverRuns('20261114.12');
        press('Not now');
        expect(prompt()).toBeNull();
        expect(document.getElementById('root')?.hasAttribute('inert')).toBe(false);
        expect(link.state).toBe('connected');
        await serverRuns('20261114.12');
        expect(prompt()).toBeNull();
        await serverRuns('20261114.13');
        expect(prompt()).not.toBeNull();
    });

    it('shows how far the download is, and why it failed', async () => {
        const download = Promise.withResolvers<void>();
        vi.stubGlobal('AppApi', {
            GetVersion: async () => 'VRCX 20261114.10.0',
            CheckUpdateProgress: async () => 78,
            DownloadUpdate: () => download.promise
        });
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
        await serverRuns('20261114.20');
        const bar = prompt()?.querySelector('progress');
        expect(bar?.hidden).toBe(true);
        press('Update and restart');
        await vi.advanceTimersByTimeAsync(500);
        expect(bar?.hidden).toBe(false);
        expect(bar?.value).toBe(78);
        expect(text()).toContain('78%');
        download.reject(new Error('Disk full'));
        await settle();
        expect(text()).toContain('The update failed: Disk full');
        expect(bar?.hidden).toBe(true);
    });

    it("keeps the window's own title bar usable, and gives it back", async () => {
        const bar = document.createElement('div');
        bar.className = 'window-title-bar';
        const buttons = document.createElement('div');
        buttons.className = 'window-buttons';
        document.body.prepend(bar);
        await serverRuns('20261114.21');
        expect(prompt()?.contains(bar)).toBe(true);
        // Drawn while the screen is already up.
        document.body.prepend(buttons);
        await settle();
        expect(prompt()?.contains(buttons)).toBe(true);
        press('Not now');
        expect([bar.parentElement, buttons.parentElement]).toEqual([document.body, document.body]);
    });

    it('finds the update by itself once its release is out', async () => {
        agent.getServerUpdateInfo.mockResolvedValue({ ok: true, result: { ...INFO, release: null } });
        await serverRuns('20261114.14');
        expect(text()).toContain('found no published release');
        await vi.advanceTimersByTimeAsync(RECHECK_MS);
        expect(text()).toContain('found no published release');
        agent.getServerUpdateInfo.mockResolvedValue({ ok: true, result: INFO });
        await vi.advanceTimersByTimeAsync(RECHECK_MS);
        expect(text()).toContain('is ready to install.');
    });

    it('can no longer be put off once the protocols differ', async () => {
        await serverRuns('20261114.15');
        expect(text()).toContain('Not now');
        const reason = JSON.stringify({ client: 'older', serverVersion: '20261114.16' });
        agent.emit({ type: 'close', query: agent.connects.at(-1), code: CLOSE_CODES.protocol, reason });
        await settle();
        expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
        expect(text()).toContain('Update VRCX to continue');
        expect(text()).toContain('20261114.16');
        expect(text()).not.toContain('Not now');
        expect(text()).toContain('Sign out of this server');
    });

    it.each([
        ['the same protocol', () => serverRuns('20261114.19')],
        [
            'another protocol',
            async () => {
                const reason = JSON.stringify({ client: 'older', serverVersion: '20261114.19' });
                agent.emit({ type: 'close', query: agent.connects.at(-1), code: CLOSE_CODES.protocol, reason });
                await settle();
            }
        ]
    ])('offers the release of the server as it is now, updated again on %s', async (_name, updateAgain) => {
        const lookup = Promise.withResolvers<any>();
        agent.getServerUpdateInfo.mockReturnValueOnce(lookup.promise);
        await serverRuns('20261114.18');
        const release = { ...INFO.release, tag: 'v20261114.19.0' };
        agent.getServerUpdateInfo.mockResolvedValue({ ok: true, result: { ...INFO, release } });
        await updateAgain();
        expect(text()).toContain('Version 20261114.19.0 is ready to install.');
        // The answer for the version before comes too late to count.
        lookup.resolve({ ok: true, result: INFO });
        await settle();
        expect(text()).toContain('Version 20261114.19.0 is ready to install.');
    });

    it('says nothing in a build without a version', async () => {
        vi.stubGlobal('AppApi', { GetVersion: async () => 'VRCX Nightly Build' });
        await serverRuns('20261114.17');
        expect(prompt()).toBeNull();
    });
});

it('shows one prompt however often the mismatch is reported, with the app behind it inert', async () => {
    document.body.innerHTML = '<div id="root"></div>';
    const agent = fakeAgent();
    await linkOn(agent);
    mismatch(agent, 'newer');
    buildDesktopLinkActions({ standIn: {} as any }).onProtocolMismatch({
        client: 'newer',
        serverVersion: '20261114.9.0'
    });
    await vi.waitFor(() => expect(prompt()?.textContent).toContain('Restart VRCX'));
    // Not by itself: the versions already match, so a restart that does not help would repeat for ever.
    expect((window as any).electron.restartApp).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
    expect(document.getElementById('root')?.hasAttribute('inert')).toBe(true);
});

it('asks the server over RPC while the link is not in a mismatch', async () => {
    const agent = fakeAgent();
    await linkOn(agent);
    expect(await updateService.getUpdateInfo({ force: true })).toEqual(INFO);
    expect(agent.rpc).toHaveBeenCalledTimes(1);
    expect(agent.getServerUpdateInfo).not.toHaveBeenCalled();
    expect(prompt()).toBeNull();
});

describe('an app newer than its server', () => {
    const OLD = '20261114.9.0';
    const UPDATE = { version: '20261114.10.0', url: 'https://github.com/x', publishedAt: '', canUpdateFromApp: true };
    const serverSays = (serverVersion: string, serverUpdate?: object) => ({
        ok: true,
        result: { serverVersion, release: null, ...(serverUpdate && { serverUpdate }) }
    });
    const text = () => prompt()?.textContent;
    const press = (label: string) =>
        [...document.querySelectorAll('button')].find((node) => node.textContent.startsWith(label))?.click();
    const restartApp = () => (window as any).electron.restartApp;

    async function open(reply: object) {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        const agent = fakeAgent();
        agent.getServerUpdateInfo.mockResolvedValue(reply);
        await linkOn(agent);
        mismatch(agent, 'newer');
        await vi.advanceTimersByTimeAsync(0);
        return agent;
    }

    afterEach(() => vi.useRealTimers());

    it('updates the server from the screen and restarts once it is back', async () => {
        const agent = await open(serverSays(OLD, UPDATE));
        expect(text()).toContain('Your VRCX server is out of date');
        expect(text()).toContain('20261114.10.0');
        expect(text()).toContain(OLD);
        press('Update server to 20261114.10.0');
        await vi.advanceTimersByTimeAsync(3000);
        expect(agent.requestServerUpdate).toHaveBeenCalledTimes(1);
        expect(text()).toContain('is downloading 20261114.10.0');
        agent.getServerUpdateInfo.mockResolvedValue({ ok: false, error: 'offline' });
        await vi.advanceTimersByTimeAsync(3000);
        expect(text()).toContain('is restarting');
        expect(restartApp()).not.toHaveBeenCalled();
        agent.getServerUpdateInfo.mockResolvedValue(serverSays('20261114.10.0'));
        await vi.advanceTimersByTimeAsync(3000);
        expect(text()).toContain('now runs 20261114.10.0');
        expect(restartApp()).toHaveBeenCalledTimes(1);
        // Never as an ordinary call, which a newer app must not make.
        expect(agent.rpc).not.toHaveBeenCalled();
    });

    it('says how to update by hand when the server cannot do it', async () => {
        const agent = await open(serverSays(OLD, { ...UPDATE, canUpdateFromApp: undefined }));
        expect(text()).toContain('docker compose pull');
        expect(text()).not.toContain('Update server to');
        agent.getServerUpdateInfo.mockResolvedValue(serverSays(OLD, UPDATE));
        press('Check again');
        await vi.advanceTimersByTimeAsync(0);
        expect(text()).toContain('Update server to');
    });

    it('offers a failed download again, but not a version that was undone', async () => {
        const agent = await open(serverSays(OLD, UPDATE));
        press('Update server');
        const failure = { reason: 'download', detail: '503' };
        agent.getServerUpdateInfo.mockResolvedValue(serverSays(OLD, { ...UPDATE, failure }));
        await vi.advanceTimersByTimeAsync(3000);
        expect(text()).toContain('could not download the new version (503)');
        press('Try again');
        const undone = { ...UPDATE, canUpdateFromApp: undefined, failure: { reason: 'rolledBack', detail: '' } };
        agent.getServerUpdateInfo.mockResolvedValue(serverSays(OLD, undone));
        await vi.advanceTimersByTimeAsync(3000);
        expect(agent.requestServerUpdate).toHaveBeenCalledTimes(2);
        expect(text()).toContain('put back the old one and its data');
        expect(text()).not.toContain('Try again');
        // By hand it would be the same version that did not start.
        expect(text()).not.toContain('docker compose');
    });

    it('stops at a release that is still older than the app, and at five minutes without one', async () => {
        const agent = await open(serverSays('20261114.8.0', { ...UPDATE, version: OLD }));
        press('Update server');
        agent.getServerUpdateInfo.mockResolvedValue(serverSays(OLD));
        await vi.advanceTimersByTimeAsync(3000);
        expect(text()).toContain('still older than this app');
        agent.getServerUpdateInfo.mockResolvedValue(serverSays(OLD, UPDATE));
        press('Check again');
        await vi.advanceTimersByTimeAsync(0);
        press('Update server');
        await vi.advanceTimersByTimeAsync(5 * 60_000 + 6000);
        expect(text()).toContain('after five minutes');
        expect(restartApp()).not.toHaveBeenCalled();
        // A large database takes longer than that to migrate.
        agent.getServerUpdateInfo.mockResolvedValue(serverSays(UPDATE.version));
        await vi.advanceTimersByTimeAsync(3000);
        expect(restartApp()).toHaveBeenCalledTimes(1);
    });

    it.each([
        [{ ok: false, error: 'The server answered 401' }, 'The server answered 401'],
        [{ ok: true, result: { state: 'failed', reason: 'unreachable', detail: 'ECONNREFUSED' } }, 'ECONNREFUSED'],
        [{ ok: true, result: { state: 'notConfigured' } }, 'Update server to']
    ])('says why the server did not take the request', async (reply, expected) => {
        const agent = await open(serverSays(OLD, UPDATE));
        agent.requestServerUpdate.mockResolvedValue(reply);
        press('Update server');
        await vi.advanceTimersByTimeAsync(0);
        expect(text()).toContain(expected);
    });
});

describe('whether the server is back after its own update', () => {
    const linkIn = (state: string) => setRpcLink({ state } as any);

    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it.each([
        ['connected', true],
        ['versionMismatch', false],
        ['stopped', false]
    ])('waits for the link, which ends up %s', async (state, back) => {
        linkIn('reconnecting');
        const settled = vi.fn();
        void updateService.linkIsBack().then(settled);
        await vi.advanceTimersByTimeAsync(5000);
        expect(settled).not.toHaveBeenCalled();
        linkIn(state);
        await vi.advanceTimersByTimeAsync(1000);
        expect(settled).toHaveBeenCalledWith(back);
    });

    it('gives up on a link that stays away', async () => {
        linkIn('reconnecting');
        const settled = vi.fn();
        void updateService.linkIsBack().then(settled);
        await vi.advanceTimersByTimeAsync(3 * 60_000);
        expect(settled).toHaveBeenCalledWith(false);
    });
});

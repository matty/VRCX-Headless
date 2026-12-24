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
import { CLOSE_CODES } from '../../../shared/protocol/version.ts';
import { fakeActions, quietLog } from './fakes.ts';

const { setRpcLink } = await import('../../../client-desktop/shims/agent-rpc.ts');
const { buildDesktopLinkActions } = await import('../../../client-desktop/shims/link-actions.ts');
const { updateService } = await import('../../../client-desktop/shims/update-service.ts');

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
        emit: (event: SyncEvent) => listener?.(event)
    };
    return agent;
}

async function linkOn(agent: ReturnType<typeof fakeAgent>) {
    (window as any).vrcxDesktopAgent = agent;
    const { onProtocolMismatch } = buildDesktopLinkActions({ standIn: {} as any });
    const link = createLink({
        transport: createElectronTransport(agent),
        actions: fakeActions({ onProtocolMismatch }),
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
    (window as any).electron = { getCanSelfUpdate: async () => true, getArch: async () => 'x64' };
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

/** The server's end of updating itself: what it offers the app, and what a press sends the bootstrap. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const githubGet = vi.hoisted(() => vi.fn());
vi.mock('../src/github-api.ts', () => ({ githubGet }));
vi.mock('../src/container-image.ts', () => ({
    imageOfRepo: () => 'image',
    runningImage: () => 'image',
    isImagePublished: async () => true
}));

import { checkoutVersion, versionAt } from './harness/fake-releases.ts';

const NEW = versionAt(1);
const repository = { getString: async () => '0', setString: vi.fn(), remove: vi.fn() };
let sent: any[];
let tell: (message: unknown) => void;
let realSend: typeof process.send;
let realConnected: boolean;

const release = (version: string, archive: boolean) => ({
    tag_name: `v${version}`,
    html_url: 'https://github.com/x/y',
    published_at: '2026-12-26T00:00:00Z',
    assets: archive ? [{ name: `VRCX-Headless-Server_${version}.tar.gz`, state: 'uploaded' }] : []
});

/** Fresh, since what the server knows of its update lives in the module. */
async function load(child: string | undefined = '') {
    vi.resetModules();
    vi.stubEnv('VRCX_SELF_UPDATE_CHILD', child);
    const { getUpdateInfo } = await import('../src/update-release.ts');
    const { requestServerUpdate } = await import('../src/server-update.ts');
    const { reportStarted } = await import('../src/self-update.ts');
    return {
        offer: async () => (await getUpdateInfo()).serverUpdate,
        press: () => requestServerUpdate(repository),
        reportStarted
    };
}

beforeEach(() => {
    sent = [];
    realSend = process.send?.bind(process);
    realConnected = process.connected;
    process.send = ((message: unknown) => sent.push(message)) as any;
    process.connected = true;
    vi.spyOn(process, 'on').mockImplementation(((event: string, listener: any) => {
        if (event === 'message') {
            tell = listener;
        }
        return process;
    }) as any);
    githubGet.mockResolvedValue([release(NEW, true), release(checkoutVersion(), true)]);
});

afterEach(() => {
    process.send = realSend;
    process.connected = realConnected;
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
});

describe('a server the bootstrap runs', () => {
    it('asks the bootstrap once, and again after a failure', async () => {
        const server = await load();
        expect(await server.offer()).toMatchObject({ version: NEW, canUpdateFromApp: true });
        expect(await server.press()).toEqual({ state: 'asked' });
        expect(await server.press()).toEqual({ state: 'alreadyAsked' });
        expect(sent).toEqual([{ type: 'update', version: NEW }]);
        const failure = { reason: 'download', detail: '503' };
        tell({ type: 'updateFailed', failure: { version: NEW, ...failure } });
        expect(await server.offer()).toMatchObject({ canUpdateFromApp: true, failure });
        expect(await server.press()).toEqual({ state: 'asked' });
        expect(await server.offer()).not.toHaveProperty('failure');
        // The five-minute rule and its key are the webhook's.
        expect(repository.setString).not.toHaveBeenCalled();
    });

    it('does not offer a version that was undone, but offers the next', async () => {
        const undone = { version: NEW, reason: 'rolledBack', detail: '' };
        const server = await load(JSON.stringify(undone));
        const offered = await server.offer();
        expect(offered).toMatchObject({ version: NEW, failure: { reason: 'rolledBack' } });
        expect(offered).not.toHaveProperty('canUpdateFromApp');
        expect(await server.press()).toEqual({ state: 'noUpdate' });
        githubGet.mockResolvedValue([release(versionAt(2), true)]);
        const later = await load(JSON.stringify(undone));
        expect(await later.offer()).toEqual(expect.objectContaining({ version: versionAt(2), canUpdateFromApp: true }));
    });

    it('offers no button for a release without the archive', async () => {
        githubGet.mockResolvedValue([release(NEW, false)]);
        const server = await load();
        expect(await server.offer()).toEqual(expect.not.objectContaining({ canUpdateFromApp: true }));
        expect(await server.press()).toEqual({ state: 'noUpdate' });
        expect(sent).toEqual([]);
    });

    it('reports that it started, only to a bootstrap', async () => {
        (await load()).reportStarted();
        expect(sent).toEqual([{ type: 'started' }]);
        // Another parent with a channel, such as a process manager.
        const alone = await load(undefined);
        vi.stubEnv('VRCX_SELF_UPDATE_CHILD', undefined);
        alone.reportStarted();
        expect(sent).toHaveLength(1);
        expect(await alone.press()).toEqual({ state: 'notConfigured' });
    });
});

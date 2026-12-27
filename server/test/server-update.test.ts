/**
 * `serverUpdate` in the update info: the release a server should be updated to, offered once its container image is
 * on GHCR. GitHub and GHCR are both answered here.
 */
import { EventEmitter } from 'node:events';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:https', () => ({ default: { get: vi.fn() } }));
vi.mock('../src/globals.ts', () => ({
    readVersion: () => '2026.11.14',
    readForkVersion: () => '25.0',
    readForkMinorVersion: (forkVersion: string) => forkVersion.split('.')[0],
    buildServerVersion: (forkVersion: string, vrcxVersion: string) =>
        `${vrcxVersion.replaceAll('.', '')}.${forkVersion}`
}));

import https from 'node:https';

import { imageOfRepo, isImagePublished } from '../src/container-image.ts';
import { getUpdateInfo, IMAGE_WAIT_MS } from '../src/update-release.ts';

const IMAGE = 'ghcr.io/someone/vrcx-headless-server';

type Reply = { status?: number; body?: unknown } | 'fails' | 'hangs';

let releases: Record<string, unknown>[];
let token: Reply;
let manifest: Reply;
let requests: { method: string; url: string; headers: Record<string, string> }[];

const release = (version: string, extra = {}) => ({
    tag_name: `v${version}`,
    html_url: `https://github.com/x/y/releases/tag/v${version}`,
    published_at: '2026-12-26T00:00:00Z',
    assets: [],
    ...extra
});
const toRegistry = () => requests.filter(({ url }) => url.startsWith('https://ghcr.io/'));

beforeEach(() => {
    releases = [];
    token = { body: { token: 'anonymous' } };
    manifest = {};
    requests = [];
    vi.stubEnv('VRCX_SERVER_IMAGE', IMAGE);
    vi.stubEnv('VRCX_UPDATE_REPO', undefined);
    (https.get as any).mockImplementation((url: string, options: any, callback: (res: any) => void) => {
        requests.push({ method: options.method ?? 'GET', url, headers: options.headers });
        const reply = url.includes('/manifests/') ? manifest : url.includes('/token') ? token : { body: releases };
        const req: any = new EventEmitter();
        req.destroy = (err: Error) => req.emit('error', err);
        if (reply === 'fails') {
            queueMicrotask(() => req.emit('error', new Error('getaddrinfo ENOTFOUND')));
        } else if (reply !== 'hangs') {
            queueMicrotask(() => {
                const res: any = new EventEmitter();
                res.statusCode = reply.status ?? 200;
                callback(res);
                res.emit('data', JSON.stringify(reply.body ?? ''));
                res.emit('end');
            });
        }
        return req;
    });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
});

describe('which release a server is told to update to', () => {
    it.each([
        ['the same version', ['20261114.25.0'], undefined],
        ['only a newer PATCH, which is client-only', ['20261114.25.7', '20261114.25.0'], undefined],
        ['only older releases', ['20261114.24.9', '20260718.40.0'], undefined],
        ['a newer MINOR', ['20261114.26.0', '20261114.25.0'], '20261114.26.0'],
        ['a newer MINOR of two digits against one of three', ['20261114.99.0', '20261114.100.0'], '20261114.100.0'],
        ['a newer VRCX date, whose MINOR starts again', ['20261201.1.0', '20261114.26.0'], '20261201.1.0'],
        ["the newest one's newest PATCH", ['20261114.26.0', '20261114.26.2', '20261114.25.0'], '20261114.26.2']
    ])('%s', async (_name, versions, expected) => {
        releases = versions.map((version) => release(version));
        expect((await getUpdateInfo({ force: true })).serverUpdate?.version).toBe(expected);
    });

    it('skips drafts, prereleases and tags that are not versions', async () => {
        releases = [
            release('20261114.28.0', { draft: true }),
            release('20261114.27.0', { prerelease: true }),
            release('test-5e203f0'),
            release('20261114.26.0-rc.1')
        ];
        expect(await getUpdateInfo({ force: true })).not.toHaveProperty('serverUpdate');
        expect(toRegistry()).toEqual([]);
    });

    it("offers clients no draft or prerelease of the server's own MINOR", async () => {
        releases = [
            release('20261114.25.9', { draft: true }),
            release('20261114.25.8', { prerelease: true }),
            release('20261114.25.7')
        ];
        expect((await getUpdateInfo({ force: true })).release?.tag).toBe('v20261114.25.7');
    });

    it('gives the version, and its page, and leaves the other fields as they were', async () => {
        releases = [release('20261114.30.0'), release('20261114.25.1')];
        const { serverUpdate, ...rest } = await getUpdateInfo({ force: true });
        expect(serverUpdate).toEqual({
            version: '20261114.30.0',
            url: 'https://github.com/x/y/releases/tag/v20261114.30.0',
            publishedAt: '2026-12-26T00:00:00Z'
        });
        expect(rest).toEqual({
            serverVersion: '20261114.25.0',
            release: expect.objectContaining({ tag: 'v20261114.25.1' }),
            repo: 'WentTheFox/VRCX-Headless',
            repoLocked: true
        });
    });
});

describe('the container image', () => {
    it("is the running container's own, looked up with an anonymous token", async () => {
        releases = [release('20261114.31.0')];
        await getUpdateInfo({ force: true });
        expect(toRegistry()).toEqual([
            expect.objectContaining({
                method: 'GET',
                url: 'https://ghcr.io/token?service=ghcr.io&scope=repository%3Asomeone%2Fvrcx-headless-server%3Apull'
            }),
            expect.objectContaining({
                method: 'HEAD',
                url: 'https://ghcr.io/v2/someone/vrcx-headless-server/manifests/20261114.31.0',
                headers: expect.objectContaining({
                    Authorization: 'Bearer anonymous',
                    Accept: expect.stringContaining('application/vnd.oci.image.index.v1+json')
                })
            })
        ]);
    });

    it.each([undefined, ''])('is the update repository owner’s for a server not from an image (%j)', async (value) => {
        vi.stubEnv('VRCX_SERVER_IMAGE', value);
        vi.stubEnv('VRCX_UPDATE_REPO', 'Another-Owner/VRCX-Headless');
        const version = value === '' ? '20261114.32.0' : '20261114.33.0';
        releases = [release(version)];
        expect((await getUpdateInfo({ force: true })).serverUpdate).toMatchObject({ version });
        expect(toRegistry().at(-1).url).toContain('/v2/another-owner/vrcx-headless-server/');
    });

    it.each<[string, () => void]>([
        ['is not published yet', () => (manifest = { status: 404 })],
        ['cannot be looked up', () => (manifest = 'fails')],
        ['is refused', () => (manifest = { status: 403 })],
        ['belongs to a private package', () => (token = { status: 403, body: { errors: [] } })],
        ['has no registry to ask', () => (token = 'fails')],
        ['is on another registry', () => vi.stubEnv('VRCX_SERVER_IMAGE', 'registry.example/x/y')]
    ])('offers nothing when it %s', async (_name, arrange) => {
        releases = [release('20261114.40.0')];
        arrange();
        const info = await getUpdateInfo({ force: true });
        expect(info).not.toHaveProperty('serverUpdate');
        expect(info.serverVersion).toBe('20261114.25.0');
    });

    it('is looked up again after a while, not on every request, until it is there', async () => {
        vi.useFakeTimers();
        releases = [release('20261114.41.0')];
        manifest = { status: 404 };
        await getUpdateInfo({ force: true });
        await getUpdateInfo();
        expect(toRegistry()).toHaveLength(2);
        manifest = {};
        vi.advanceTimersByTime(31 * 60_000);
        expect((await getUpdateInfo()).serverUpdate?.version).toBe('20261114.41.0');
        // Published once is published for good.
        vi.advanceTimersByTime(31 * 60_000);
        await getUpdateInfo();
        expect(toRegistry()).toHaveLength(4);
    });

    it('does not hold up the answer when the registry hangs', async () => {
        vi.useFakeTimers();
        releases = [release('20261114.42.0')];
        token = 'hangs';
        const pending = getUpdateInfo({ force: true });
        await vi.advanceTimersByTimeAsync(IMAGE_WAIT_MS);
        expect(await pending).not.toHaveProperty('serverUpdate');
    });

    it('is named after the owner in lower case', async () => {
        expect(imageOfRepo('WentTheFox/VRCX-Headless')).toBe('ghcr.io/wentthefox/vrcx-headless-server');
        await expect(isImagePublished('ghcr.io/a/b/../c', '1')).rejects.toThrow('Not an image on ghcr.io');
    });
});

it('offers nothing when GitHub cannot be asked', async () => {
    (https.get as any).mockImplementation(() => {
        const req = new EventEmitter();
        queueMicrotask(() => req.emit('error', new Error('offline')));
        return req;
    });
    expect(await getUpdateInfo({ force: true })).toMatchObject({ release: null, serverVersion: '20261114.25.0' });
    expect(await getUpdateInfo()).not.toHaveProperty('serverUpdate');
});

/**
 * Covers `update-release.js`'s `getUpdateInfo()` — the server-driven half
 * of the desktop client's own updater (distinct from `update-check.js`,
 * which tracks upstream VRCX sync freshness, not fork releases). Mocks
 * `node:https` the same way `update-check.test.ts` does, since both go
 * through the shared `github-api.js` helper.
 */
import { EventEmitter } from 'node:events';

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:https', () => ({
    default: { get: vi.fn() }
}));

vi.mock('../src/globals.ts', () => ({
    readVersion: () => '2026.07.18',
    readForkVersion: () => '11.0',
    readForkMinorVersion: (forkVersion) => forkVersion.split('.')[0],
    buildServerVersion: (forkVersion, vrcxVersion) => `${vrcxVersion.replaceAll('.', '')}.${forkVersion}`
}));

import https from 'node:https';

import { getUpdateInfo, parseRepoSlug, resolveRepo } from '../src/update-release.ts';

/**
 * @param responses Keyed by request path
 */
function mockGithubResponses(responses: Record<string, any>) {
    (https.get as any).mockImplementation((url, _options, callback) => {
        const path = new URL(url).pathname + new URL(url).search;
        const matchKey = Object.keys(responses).find((key) => path.startsWith(key));
        const body = responses[matchKey];
        const res: any = new EventEmitter();
        res.statusCode = body === undefined ? 404 : 200;
        res.statusMessage = 'OK';
        callback(res);
        res.emit('data', JSON.stringify(body ?? { message: 'Not found' }));
        res.emit('end');
        const req = new EventEmitter();
        return req;
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.VRCX_UPDATE_REPO;
});

describe('getUpdateInfo', () => {
    it('returns the matching release when a tag exists for this server MINOR', async () => {
        mockGithubResponses({
            '/repos/WentTheFox/VRCX-Headless/releases': [
                {
                    tag_name: 'v20260718.11.0',
                    html_url: 'https://github.com/WentTheFox/VRCX-Headless/releases/tag/v20260718.11.0',
                    published_at: '2026-08-23T21:00:00Z',
                    assets: [
                        {
                            name: 'VRCX.Headless.Setup.20260718.11.0.win-x64.exe',
                            content_type: 'application/octet-stream',
                            size: 1234,
                            digest: 'sha256:abcdef',
                            state: 'uploaded',
                            browser_download_url:
                                'https://github.com/WentTheFox/VRCX-Headless/releases/download/v20260718.11.0/VRCX.Headless.Setup.20260718.11.0.win-x64.exe'
                        },
                        {
                            name: 'not-yet-uploaded.exe',
                            content_type: 'application/octet-stream',
                            size: 1,
                            state: 'starter',
                            browser_download_url: 'https://example.invalid/x'
                        }
                    ]
                }
            ]
        });

        const result = await getUpdateInfo({ force: true });

        expect(result.serverVersion).toBe('20260718.11.0');
        expect(result.release).not.toBeNull();
        expect(result.release.tag).toBe('v20260718.11.0');
        // only the uploaded asset should survive the filter
        expect(result.release.assets).toHaveLength(1);
        expect(result.release.assets[0]).toEqual({
            name: 'VRCX.Headless.Setup.20260718.11.0.win-x64.exe',
            contentType: 'application/octet-stream',
            size: 1234,
            digest: 'sha256:abcdef',
            downloadUrl:
                'https://github.com/WentTheFox/VRCX-Headless/releases/download/v20260718.11.0/VRCX.Headless.Setup.20260718.11.0.win-x64.exe'
        });
    });

    it("offers the newest PATCH under this server's MINOR even though the server itself is still on an older PATCH", async () => {
        // The running server reports 20260718.11.0 (mocked readForkVersion
        // above), but two client-only releases have shipped since without
        // anyone needing to redeploy the server — the client should be
        // offered the newest one, .2, not an exact match of .0.
        mockGithubResponses({
            '/repos/WentTheFox/VRCX-Headless/releases': [
                {
                    tag_name: 'v20260718.11.2',
                    html_url: 'https://example.invalid/2',
                    published_at: '2026-08-25T00:00:00Z',
                    assets: []
                },
                {
                    tag_name: 'v20260718.11.1',
                    html_url: 'https://example.invalid/1',
                    published_at: '2026-08-24T00:00:00Z',
                    assets: []
                },
                {
                    tag_name: 'v20260718.11.0',
                    html_url: 'https://example.invalid/0',
                    published_at: '2026-08-23T00:00:00Z',
                    assets: []
                },
                {
                    // a different MINOR (server change) must never be picked
                    tag_name: 'v20260718.12.0',
                    html_url: 'https://example.invalid/12',
                    published_at: '2026-08-26T00:00:00Z',
                    assets: []
                }
            ]
        });

        const result = await getUpdateInfo({ force: true });

        expect(result.serverVersion).toBe('20260718.11.0');
        expect(result.release.tag).toBe('v20260718.11.2');
    });

    it('reports no release when nothing has been published yet for this MINOR', async () => {
        mockGithubResponses({
            '/repos/WentTheFox/VRCX-Headless/releases': []
        });

        const result = await getUpdateInfo({ force: true });

        expect(result.serverVersion).toBe('20260718.11.0');
        expect(result.release).toBeNull();
    });

    it('finds a release that newer MINORs have pushed off the first page', async () => {
        const all = [
            ...Array.from({ length: 130 }, (_, i) => ({ tag_name: `v20260718.12.${129 - i}`, assets: [] })),
            { tag_name: 'v20260718.11.1', assets: [] },
            { tag_name: 'v20260718.11.0', assets: [] },
            ...Array.from({ length: 200 }, (_, i) => ({ tag_name: `v20260718.10.${199 - i}`, assets: [] }))
        ];
        (https.get as any).mockImplementation((address, _options, callback) => {
            const { searchParams } = new URL(address);
            const perPage = Math.min(100, Number(searchParams.get('per_page') ?? 30));
            const from = (Number(searchParams.get('page') ?? 1) - 1) * perPage;
            const res: any = new EventEmitter();
            res.statusCode = 200;
            callback(res);
            res.emit('data', JSON.stringify(all.slice(from, from + perPage)));
            res.emit('end');
            return new EventEmitter();
        });

        const result = await getUpdateInfo({ force: true });

        expect(result.release?.tag).toBe('v20260718.11.1');
        // Older MINORs follow it, so there is no need to read on to the end.
        const listings = (https.get as any).mock.calls.filter(([address]) => address.includes('/releases?'));
        expect(listings).toHaveLength(2);
    });

    it('caches the result and does not re-fetch within the TTL', async () => {
        mockGithubResponses({
            '/repos/WentTheFox/VRCX-Headless/releases': [
                {
                    tag_name: 'v20260718.11.0',
                    html_url: 'https://example.invalid',
                    published_at: '2026-08-23T21:00:00Z',
                    assets: []
                }
            ]
        });

        await getUpdateInfo({ force: true });
        await getUpdateInfo();

        expect(https.get).toHaveBeenCalledTimes(1);
    });

    it('keeps the last answer when a lookup fails, and asks again a minute later', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            const releases = (patch: number) => ({
                '/repos/WentTheFox/VRCX-Headless/releases': [{ tag_name: `v20260718.11.${patch}`, assets: [] }]
            });
            mockGithubResponses(releases(1));
            await getUpdateInfo({ force: true });

            mockGithubResponses({});
            expect((await getUpdateInfo({ force: true })).release?.tag).toBe('v20260718.11.1');

            mockGithubResponses(releases(2));
            expect((await getUpdateInfo()).release?.tag).toBe('v20260718.11.1');
            vi.advanceTimersByTime(60_000);
            expect((await getUpdateInfo()).release?.tag).toBe('v20260718.11.2');
        } finally {
            vi.useRealTimers();
        }
    });
});

it('asks again within minutes for a release that was not out yet', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
        const releases = (minor: number) => ({
            '/repos/WentTheFox/VRCX-Headless/releases': [{ tag_name: `v20260718.${minor}.0`, assets: [] }]
        });
        mockGithubResponses(releases(10));
        expect((await getUpdateInfo({ force: true })).release).toBeNull();
        mockGithubResponses(releases(11));
        expect((await getUpdateInfo()).release).toBeNull();
        vi.advanceTimersByTime(2 * 60_000);
        expect((await getUpdateInfo()).release?.tag).toBe('v20260718.11.0');
    } finally {
        vi.useRealTimers();
    }
});

describe('repo selection', () => {
    it('parses URLs and owner/name, rejects junk', () => {
        expect(parseRepoSlug('https://github.com/a/b')).toBe('a/b');
        expect(parseRepoSlug('github.com/a/b.git')).toBe('a/b');
        expect(parseRepoSlug('a/b')).toBe('a/b');
        expect(parseRepoSlug('https://evil.example/a/b')).toBeNull();
        expect(parseRepoSlug('a/../b')).toBeNull();
        expect(parseRepoSlug('nope')).toBeNull();
    });

    it("is this fork's own, and says so as locked", async () => {
        expect(resolveRepo()).toBe('WentTheFox/VRCX-Headless');
        mockGithubResponses({ '/repos/WentTheFox/VRCX-Headless/releases': [] });
        const info = await getUpdateInfo({ force: true });
        expect(info).toMatchObject({ repo: 'WentTheFox/VRCX-Headless', repoLocked: true });
        for (const [url] of (https.get as any).mock.calls) {
            expect(new URL(url).pathname).toMatch(/^\/repos\/WentTheFox\/VRCX-Headless\//);
        }
    });

    it('is VRCX_UPDATE_REPO when the operator sets it', async () => {
        process.env.VRCX_UPDATE_REPO = 'https://github.com/forced/repo';
        expect(resolveRepo()).toBe('forced/repo');
        mockGithubResponses({ '/repos/forced/repo/releases': [] });
        const info = await getUpdateInfo({ force: true });
        expect(info).toMatchObject({ repo: 'forced/repo', repoLocked: true });
    });

    it('errors on an invalid VRCX_UPDATE_REPO instead of falling back', async () => {
        process.env.VRCX_UPDATE_REPO = 'not a repo';
        expect(() => resolveRepo()).toThrow(/VRCX_UPDATE_REPO/);
        await expect(getUpdateInfo({ force: true })).rejects.toThrow(/VRCX_UPDATE_REPO/);
    });
});

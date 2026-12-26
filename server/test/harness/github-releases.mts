/**
 * A test-only preload (`startServer({ preloads: [GITHUB_RELEASES] })`) that
 * answers the server's GitHub release lookups from `VRCX_TEST_RELEASES`, a
 * JSON array of releases in GitHub's own shape, so `/api/update-info` is the
 * server's real answer without the internet. `fake-releases.ts` makes them.
 *
 * It answers GHCR as well: the server's container image exists at the versions
 * in `VRCX_TEST_IMAGES`, a JSON array, whoever publishes it. Release files in
 * `VRCX_TEST_DOWNLOADS` (JSON, address to local file) can be downloaded.
 */
import { EventEmitter } from 'node:events';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';

const releases: unknown[] = JSON.parse(process.env.VRCX_TEST_RELEASES ?? '[]');
const images: string[] = JSON.parse(process.env.VRCX_TEST_IMAGES ?? '[]');
const downloads: Record<string, string> = JSON.parse(process.env.VRCX_TEST_DOWNLOADS ?? '{}');
const realGet = https.get;

function answer(callback: any, statusCode: number, body: string | Buffer) {
    const response = Object.assign(Readable.from([Buffer.from(body)]), { statusCode, headers: {} });
    setImmediate(() => callback(response));
    return Object.assign(new EventEmitter(), { end() {}, destroy() {}, setTimeout() {} });
}

https.get = ((url: any, options: any, callback: any) => {
    const { origin, pathname, searchParams } = new URL(String(url));
    if (origin === 'https://ghcr.io') {
        const version = /\/manifests\/(.+)$/.exec(pathname)?.[1];
        return version
            ? answer(callback, images.includes(version) ? 200 : 404, '')
            : answer(callback, 200, JSON.stringify({ token: 'test' }));
    }
    const file = downloads[String(url)];
    if (file) {
        return answer(callback, 200, readFileSync(file));
    }
    const tag = origin === 'https://api.github.com' && /\/releases\/tags\/(.+)$/.exec(pathname)?.[1];
    if (tag) {
        const release = releases.find((entry: any) => entry.tag_name === tag);
        return answer(callback, release ? 200 : 404, JSON.stringify(release ?? { message: 'Not Found' }));
    }
    if (origin !== 'https://api.github.com' || !/^\/repos\/[^/]+\/[^/]+\/releases$/.test(pathname)) {
        return realGet(url, options, callback);
    }
    // Paged as GitHub does it, 30 to a page unless asked.
    const perPage = Number(searchParams.get('per_page') ?? 30);
    const start = (Number(searchParams.get('page') ?? 1) - 1) * perPage;
    const body = JSON.stringify(releases.slice(start, start + perPage));
    return answer(callback, 200, body);
}) as typeof https.get;

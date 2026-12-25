/**
 * A test-only preload (`startServer({ preloads: [GITHUB_RELEASES] })`) that
 * answers the server's GitHub release lookups from `VRCX_TEST_RELEASES`, a
 * JSON array of releases in GitHub's own shape, so `/api/update-info` is the
 * server's real answer without the internet. `fake-releases.ts` makes them.
 */
import { EventEmitter } from 'node:events';
import https from 'node:https';
import { Readable } from 'node:stream';

const releases: unknown[] = JSON.parse(process.env.VRCX_TEST_RELEASES ?? '[]');
const realGet = https.get;

https.get = ((url: any, options: any, callback: any) => {
    const { origin, pathname, searchParams } = new URL(String(url));
    if (origin !== 'https://api.github.com' || !/^\/repos\/[^/]+\/[^/]+\/releases$/.test(pathname)) {
        return realGet(url, options, callback);
    }
    // Paged as GitHub does it, 30 to a page unless asked.
    const perPage = Number(searchParams.get('per_page') ?? 30);
    const start = (Number(searchParams.get('page') ?? 1) - 1) * perPage;
    const body = JSON.stringify(releases.slice(start, start + perPage));
    const response = Object.assign(Readable.from([Buffer.from(body)]), { statusCode: 200, headers: {} });
    setImmediate(() => callback(response));
    return Object.assign(new EventEmitter(), { end() {}, destroy() {}, setTimeout() {} });
}) as typeof https.get;

/**
 * A test-only preload (`startServer({ preloads: [GITHUB_RELEASES] })`) that
 * answers the server's GitHub release lookups from `VRCX_TEST_RELEASES`, a
 * JSON array of releases in GitHub's own shape, so `/api/update-info` is the
 * server's real answer without the internet. `fake-releases.ts` makes them.
 */
import { EventEmitter } from 'node:events';
import https from 'node:https';
import { Readable } from 'node:stream';

const releases = process.env.VRCX_TEST_RELEASES ?? '[]';
const realGet = https.get;

https.get = ((url: any, options: any, callback: any) => {
    if (!/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+\/releases$/.test(String(url))) {
        return realGet(url, options, callback);
    }
    const response = Object.assign(Readable.from([Buffer.from(releases)]), { statusCode: 200, headers: {} });
    setImmediate(() => callback(response));
    return Object.assign(new EventEmitter(), { end() {}, destroy() {}, setTimeout() {} });
}) as typeof https.get;

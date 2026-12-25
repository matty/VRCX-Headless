/**
 * `createHttpServer`'s optional startup gate. `serve` starts listening before
 * the database is open (during the startup backup), so requests have to wait
 * on `options.ready` instead of hitting an unopened handle - or, worse, the
 * client getting ECONNREFUSED. This covers both outcomes: held then served,
 * and 503 when startup fails.
 */
import { mkdirSync, mkdtempSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { brotliDecompressSync } from 'node:zlib';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createHttpServer, sendFile, serveWebClient } from '../src/http-server.ts';

let servers: import('node:http').Server[] = [];

function deferred(): { promise: Promise<void>; resolve: (value?: any) => void; reject: (reason?: any) => void } {
    let resolve: (value?: any) => void;
    let reject: (reason?: any) => void;
    const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

/**
 * @returns Origin
 */
async function startGatedServer(ready: Promise<void>): Promise<string> {
    // Avoids `hasServerTotp` needing a real database once the gate opens.
    process.env.VRCX_SERVER_TOTP_SECRET = 'JBSWY3DPEHPK3PXP';
    const handle = {
        databasePath: '/tmp/VRCX.sqlite3',
        configRepository: null
    };
    const { server } = await createHttpServer(handle as any, { ready });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    servers.push(server);
    return `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
}

afterEach(async () => {
    delete process.env.VRCX_SERVER_TOTP_SECRET;
    for (const server of servers) {
        await new Promise((resolve) => server.close(resolve));
    }
    servers = [];
});

describe('createHttpServer startup gate', () => {
    it('holds a request until ready resolves, then serves it', async () => {
        const gate = deferred();
        const origin = await startGatedServer(gate.promise);

        let settled = false;
        const pending = fetch(`${origin}/definitely-not-a-route`, { method: 'POST' }).finally(() => {
            settled = true;
        });

        await new Promise((resolve) => setTimeout(resolve, 150));
        expect(settled).toBe(false);

        gate.resolve();
        const response = await pending;
        expect(settled).toBe(true);
        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({ ok: false, error: 'Not found' });
    });

    it('refuses a request line that is no URL instead of crashing', async () => {
        const gate = deferred();
        const origin = new URL(await startGatedServer(gate.promise));
        const status = () =>
            new Promise((resolve, reject) => {
                http.get({ host: origin.hostname, port: origin.port, path: '//' }, (res) => {
                    res.resume();
                    resolve(res.statusCode);
                }).on('error', reject);
            });
        expect(await status()).toBe(400);
        gate.resolve();
        await gate.promise;
        expect(await status()).toBe(400);
    });

    it('answers held requests with 503 when startup fails', async () => {
        const gate = deferred();
        const origin = await startGatedServer(gate.promise);

        const pending = fetch(`${origin}/definitely-not-a-route`);
        await new Promise((resolve) => setTimeout(resolve, 50));
        gate.reject(new Error('database unavailable'));

        const response = await pending;
        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ ok: false, error: 'Server failed to start' });
    });
});

describe('sendFile', () => {
    const file = path.join(os.tmpdir(), `vrcx-send-file-${process.pid}`);
    afterEach(() => rmSync(file, { force: true }));

    async function serveFile(filePath: string) {
        const server = http.createServer((_req, res) => sendFile(res, filePath, { 'Content-Type': 'text/plain' }));
        servers.push(server);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
        return (server.address() as import('node:net').AddressInfo).port;
    }

    it.skipIf(process.platform !== 'linux')('closes the file when the client goes away mid-download', async () => {
        writeFileSync(file, Buffer.alloc(32 * 1024 * 1024));
        const port = await serveFile(file);
        const openCopies = () =>
            readdirSync('/proc/self/fd').filter((fd) => {
                try {
                    return readlinkSync(`/proc/self/fd/${fd}`) === file;
                } catch {
                    return false;
                }
            }).length;
        await new Promise<void>((resolve) => {
            const request = http.get({ host: '127.0.0.1', port, agent: false }, (res) => {
                expect(openCopies()).toBe(1);
                res.once('data', () => {
                    request.destroy();
                    resolve();
                });
            });
            request.on('error', () => {});
        });
        await vi.waitFor(() => expect(openCopies()).toBe(0));
    });

    it('survives a file that cannot be opened', async () => {
        const port = await serveFile(`${file}-missing`);
        await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow('fetch failed');
    });
});

describe('serveWebClient', () => {
    const page = `<!doctype html>${'<p>hello</p>'.repeat(200)}`;
    const chunk = 'export const a = 1;\n'.repeat(200);
    let root: string;
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    async function start() {
        root = mkdtempSync(path.join(os.tmpdir(), 'vrcx-serve-web-'));
        mkdirSync(path.join(root, 'assets'));
        writeFileSync(path.join(root, 'index.html'), page);
        writeFileSync(path.join(root, 'assets', 'app-abc12345.js'), chunk);
        const server = http.createServer((req, res) => void serveWebClient(req, res, [root]));
        servers.push(server);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
        const { port } = server.address() as import('node:net').AddressInfo;
        // Not `fetch`, which decodes the body and hides how it was sent.
        return (pathname: string, headers: http.OutgoingHttpHeaders = {}) =>
            new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
                http.get({ host: '127.0.0.1', port, path: pathname, headers, agent: false }, (res) => {
                    const chunks: Buffer[] = [];
                    res.on('data', (data) => chunks.push(data));
                    res.on('end', () =>
                        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })
                    );
                }).on('error', reject);
            });
    }

    it('compresses text for a client that accepts it, and sends it plain to one that does not', async () => {
        const get = await start();
        const compressed = await get('/assets/app-abc12345.js', { 'accept-encoding': 'gzip, br' });
        expect(compressed.headers).toMatchObject({
            'content-encoding': 'br',
            'content-type': 'text/javascript;charset=utf-8',
            'cache-control': 'public, max-age=31536000, immutable',
            'content-length': String(compressed.body.length),
            vary: 'Accept-Encoding'
        });
        expect(brotliDecompressSync(compressed.body).toString()).toBe(chunk);
        const plain = await get('/assets/app-abc12345.js');
        expect(plain.headers['content-encoding']).toBeUndefined();
        expect(plain.body.toString()).toBe(chunk);
    });

    it('answers 304 until the page changes, even to one of the same size', async () => {
        const get = await start();
        const first = await get('/user/usr_1');
        expect(first.body.toString()).toBe(page);
        expect(first.headers['cache-control']).toBe('no-cache');
        const { etag } = first.headers;
        const again = await get('/', { 'if-none-match': etag, 'accept-encoding': 'br' });
        expect([again.status, again.body.length, again.headers.etag]).toEqual([304, 0, etag]);

        await new Promise((resolve) => setTimeout(resolve, 20));
        writeFileSync(path.join(root, 'index.html'), page.replace('hello', 'jello'));
        const changed = await get('/', { 'if-none-match': etag });
        expect(changed.status).toBe(200);
        expect(changed.body.toString()).toContain('jello');
        expect(changed.headers.etag).not.toBe(etag);
    });
});

/** Compression of served files and RPC replies (`server/src/http/compression.ts`). */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliDecompressSync, gunzipSync, zstdDecompressSync } from 'node:zlib';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
    chooseEncoding,
    CompressedFiles,
    compressReply,
    REPLY_MIN_BYTES,
    replyEncoding
} from '../src/http/compression.ts';

describe('chooseEncoding', () => {
    it.each([
        [undefined, null],
        ['', null],
        ['identity', null],
        ['gzip, deflate', 'gzip'],
        ['gzip, deflate, br, zstd', 'zstd'],
        ['GZIP;q=0.5, br;q=0', 'gzip'],
        ['zstd; q=0, br; q=0.1', 'br'],
        ['*', 'zstd'],
        ['gzip;q=0, *;q=0', null]
    ] as const)('%s -> %s', (header, expected) => {
        expect(chooseEncoding(header, ['zstd', 'br', 'gzip'])).toBe(expected);
    });
});

describe('CompressedFiles', () => {
    let dir: string;
    const text = 'const hello = "world";\n'.repeat(500);
    const file = (name: string, content: string | Buffer = text) => {
        const target = path.join(dir, name);
        writeFileSync(target, content);
        return target;
    };

    beforeAll(() => {
        dir = mkdtempSync(path.join(tmpdir(), 'vrcx-headless-compression-'));
    });
    afterAll(() => rmSync(dir, { recursive: true, force: true }));

    it('gives the file back in the encoding asked for', async () => {
        const files = new CompressedFiles();
        const target = file('a.js');
        const br = await files.get(target, text.length, '1', 'gzip, br');
        expect(br?.encoding).toBe('br');
        expect(brotliDecompressSync(br.body).toString()).toBe(text);
        const gz = await files.get(target, text.length, '1', 'gzip');
        expect(gz?.encoding).toBe('gzip');
        expect(gunzipSync(gz.body).toString()).toBe(text);
    });

    it('compresses once per version of a file', async () => {
        const files = new CompressedFiles();
        const target = file('b.js');
        const [first, second] = await Promise.all([
            files.get(target, text.length, '1', 'br'),
            files.get(target, text.length, '1', 'br')
        ]);
        expect(second?.body).toBe(first?.body);
        const changed = 'let other = 1;\n'.repeat(500);
        file('b.js', changed);
        const third = await files.get(target, changed.length, '2', 'br');
        expect(brotliDecompressSync(third.body).toString()).toBe(changed);
        expect(files.bytes).toBe(third.body.length);
    });

    it('leaves images, small files and unreadable files to be sent as they are', async () => {
        const files = new CompressedFiles();
        expect(await files.get(file('c.png'), text.length, '1', 'br')).toBeNull();
        expect(await files.get(file('c.js', 'x'), 1, '1', 'br')).toBeNull();
        expect(await files.get(file('d.js'), text.length, '1', undefined)).toBeNull();
        expect(await files.get(path.join(dir, 'missing.js'), 5000, '1', 'br')).toBeNull();
        expect(files.bytes).toBe(0);
    });

    it('serves many files asked for at once, an unreadable one among them', async () => {
        const files = new CompressedFiles();
        const names = Array.from({ length: 12 }, (_, i) => `many${i}.js`);
        const targets = names.map((name, i) => (i === 1 ? path.join(dir, 'gone.js') : file(name, `${name};${text}`)));
        const results = await Promise.all(targets.map((target) => files.get(target, text.length, '1', 'br')));
        results.forEach((result, i) => {
            expect(result && brotliDecompressSync(result.body).toString()).toBe(i === 1 ? null : `${names[i]};${text}`);
        });
        // The places were given back: another file still gets its turn.
        expect(await files.get(file('later.js'), text.length, '1', 'br')).not.toBeNull();
    });

    it('keeps to its bound, dropping the least recently used', async () => {
        const probe = await new CompressedFiles().get(file('e0.js'), text.length, '1', 'br');
        const size = probe.body.length;
        const files = new CompressedFiles(size * 2);
        const [a, b, c] = ['e1.js', 'e2.js', 'e3.js'].map((name) => file(name));
        const get = (target: string) => files.get(target, text.length, '1', 'br');
        const first = await get(a);
        await get(b);
        await get(a);
        await get(c);
        await vi.waitFor(() => expect(files.bytes).toBe(size * 2));
        expect((await get(a))?.body).toBe(first?.body);
    });
});

describe('RPC replies', () => {
    const request = (remoteAddress: string, headers: Record<string, string> = {}) =>
        ({
            socket: { remoteAddress },
            headers: { 'accept-encoding': 'gzip, br', ...headers }
        }) as unknown as IncomingMessage;

    it('compresses a large reply to another machine, or through a proxy on this one', () => {
        expect(replyEncoding(request('192.168.1.5'), REPLY_MIN_BYTES)).toBe('br');
        expect(replyEncoding(request('127.0.0.1', { 'x-forwarded-for': '203.0.113.9' }), REPLY_MIN_BYTES)).toBe('br');
    });

    it('sends a small reply, or one to a client on this machine, as it is', () => {
        expect(replyEncoding(request('192.168.1.5'), REPLY_MIN_BYTES - 1)).toBeNull();
        for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
            expect(replyEncoding(request(address), REPLY_MIN_BYTES)).toBeNull();
        }
    });

    it('round-trips text outside ASCII in every encoding', async () => {
        const payload = JSON.stringify({ name: 'ぶいちゃ ✨'.repeat(100) });
        const decode = { zstd: zstdDecompressSync, br: brotliDecompressSync, gzip: gunzipSync };
        for (const encoding of ['zstd', 'br', 'gzip'] as const) {
            expect(decode[encoding](await compressReply(payload, encoding)).toString()).toBe(payload);
        }
    });
});

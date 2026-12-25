/**
 * Compression of what the server sends: the web client's files, and large
 * `/api/rpc` replies.
 *
 * Both run on zlib's thread pool, never on the event loop. A file is
 * compressed once and kept, within a bound; a reply is compressed at the
 * fastest level, so that it costs less than the bytes it saves even on a
 * wired home network. Nothing smaller than a few packets is compressed.
 */
import { readFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip, zstdCompress } from 'node:zlib';

export type Encoding = 'zstd' | 'br' | 'gzip';

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);
const zstdAsync = promisify(zstdCompress);

/**
 * The first of `preferred` the request accepts, or null to send the bytes as
 * they are. Browsers offer `br` and `zstd` only over HTTPS.
 */
export function chooseEncoding(header: string | string[] | undefined, preferred: readonly Encoding[]): Encoding | null {
    const accepted = new Map<string, number>();
    for (const part of String(header ?? '').split(',')) {
        const [name, ...params] = part.trim().toLowerCase().split(';');
        const q = params.map((param) => /^\s*q=([\d.]+)\s*$/.exec(param)?.[1]).find((value) => value !== undefined);
        accepted.set(name.trim(), q === undefined ? 1 : Number(q));
    }
    return preferred.find((encoding) => (accepted.get(encoding) ?? accepted.get('*') ?? 0) > 0) ?? null;
}

// #region | Files

/** Extensions worth compressing; images and woff2 fonts already are. */
const COMPRESSIBLE_FILE = /\.(?:html|js|css|json|svg|map)$/;
const FILE_MIN_BYTES = 1024;
/** Files past this are streamed as they are. */
const FILE_MAX_BYTES = 16 * 1024 * 1024;
/** All of one web client compresses to under 2 MiB per encoding. */
const FILE_CACHE_BYTES = 6 * 1024 * 1024;
const FILE_ENCODINGS: readonly Encoding[] = ['br', 'gzip'];

/**
 * Files read and compressed at once; the rest wait their turn. A cold page load
 * asks for dozens together, and each holds its whole text until it is done.
 */
const FILES_AT_ONCE = 2;

type CachedFile = { tag: string; bytes: number; body: Promise<Buffer | null> };

/** Compressed copies of served files, least recently used dropped first. */
export class CompressedFiles {
    readonly #maxBytes: number;
    readonly #entries = new Map<string, CachedFile>();
    #bytes = 0;
    #running = 0;
    readonly #waiting: (() => void)[] = [];

    constructor(maxBytes = FILE_CACHE_BYTES) {
        this.#maxBytes = maxBytes;
    }

    /** Bytes held, for tests. */
    get bytes(): number {
        return this.#bytes;
    }

    /**
     * @param tag Changes when the file does
     * @returns The compressed file, or null when it should be sent as it is
     */
    async get(
        filePath: string,
        size: number,
        tag: string,
        acceptEncoding: string | string[] | undefined
    ): Promise<{ body: Buffer; encoding: Encoding } | null> {
        if (!COMPRESSIBLE_FILE.test(filePath) || size < FILE_MIN_BYTES || size > FILE_MAX_BYTES) {
            return null;
        }
        const encoding = chooseEncoding(acceptEncoding, FILE_ENCODINGS);
        if (encoding === null) {
            return null;
        }
        const key = `${encoding}:${filePath}`;
        let entry = this.#entries.get(key);
        if (entry?.tag === tag) {
            this.#entries.delete(key);
            this.#entries.set(key, entry);
        } else {
            this.#drop(key);
            entry = { tag, bytes: 0, body: this.#compress(filePath, encoding) };
            this.#entries.set(key, entry);
            this.#account(key, entry);
        }
        const body = await entry.body;
        return body === null ? null : { body, encoding };
    }

    async #compress(filePath: string, encoding: Encoding): Promise<Buffer | null> {
        if (this.#running >= FILES_AT_ONCE) {
            // Resolved by a file that is done, which passes its place on.
            await new Promise<void>((resolve) => this.#waiting.push(resolve));
        } else {
            this.#running++;
        }
        try {
            const raw = await readFile(filePath);
            return await (encoding === 'br'
                ? brotliAsync(raw, {
                      params: {
                          [constants.BROTLI_PARAM_QUALITY]: 5,
                          [constants.BROTLI_PARAM_SIZE_HINT]: raw.length
                      }
                  })
                : gzipAsync(raw));
        } catch {
            return null;
        } finally {
            const next = this.#waiting.shift();
            if (next) {
                next();
            } else {
                this.#running--;
            }
        }
    }

    #account(key: string, entry: CachedFile): void {
        void entry.body.then((body) => {
            if (this.#entries.get(key) !== entry) {
                return;
            }
            if (body === null) {
                this.#entries.delete(key);
                return;
            }
            entry.bytes = body.length;
            this.#bytes += body.length;
            for (const oldest of this.#entries.keys()) {
                if (this.#bytes <= this.#maxBytes) {
                    break;
                }
                this.#drop(oldest);
            }
        });
    }

    #drop(key: string): void {
        const entry = this.#entries.get(key);
        if (entry) {
            this.#bytes -= entry.bytes;
            this.#entries.delete(key);
        }
    }
}

// #endregion

// #region | RPC replies

/** Smaller replies take a few packets either way. */
export const REPLY_MIN_BYTES = 16 * 1024;
const REPLY_ENCODINGS: readonly Encoding[] = ['zstd', 'br', 'gzip'];

/** A client on this machine, not a reverse proxy passing on someone else's request. */
function isDirectLoopback(req: IncomingMessage): boolean {
    const address = req.socket.remoteAddress ?? '';
    return (
        (address === '::1' || address.startsWith('127.') || address.startsWith('::ffff:127.')) &&
        req.headers['x-forwarded-for'] === undefined &&
        req.headers.forwarded === undefined
    );
}

/** The encoding to send a reply of `bytes` with, or null to send it as it is. */
export function replyEncoding(req: IncomingMessage, bytes: number): Encoding | null {
    return bytes < REPLY_MIN_BYTES || isDirectLoopback(req)
        ? null
        : chooseEncoding(req.headers['accept-encoding'], REPLY_ENCODINGS);
}

export function compressReply(payload: string, encoding: Encoding): Promise<Buffer> {
    switch (encoding) {
        case 'zstd':
            return zstdAsync(payload, { params: { [constants.ZSTD_c_compressionLevel]: 1 } });
        case 'br':
            return brotliAsync(payload, { params: { [constants.BROTLI_PARAM_QUALITY]: 1 } });
        default:
            return gzipAsync(payload, { level: 1 });
    }
}

// #endregion

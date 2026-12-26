#!/usr/bin/env node
/**
 * Unpacks a server release archive as a server that updates itself does, and starts it as the bootstrap does: it must
 * create a database, report that it started, and stop cleanly.
 *
 * Usage: node server/scripts/smoke-server-archive.ts <archive> <version>
 */
import { spawn, type StdioOptions } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { MAX_EXTRACTED } from '../src/bootstrap/install.ts';
import { SELF_UPDATE_ENV } from '../src/bootstrap/messages.ts';
import { neededNode, versionOf } from '../src/bootstrap/versions.ts';
import { extractTarGz } from '../src/web-bundle.ts';

const LIMIT_MS = 120_000;

const [archive, version] = process.argv.slice(2);
const dir = mkdtempSync(path.join(tmpdir(), 'vrcx-server-archive-'));
const root = path.join(dir, 'server');
const data = path.join(dir, 'data');

function run(args: string[], stdio: StdioOptions) {
    return spawn(
        process.execPath,
        [
            '--import',
            pathToFileURL(path.join(root, 'server', 'register-hooks.mts')).href,
            path.join(root, 'server', 'src', 'cli.ts'),
            ...args
        ],
        {
            stdio,
            env: {
                ...process.env,
                VRCX_DATA_DIR: data,
                VRCX_SERVER_HOST: '127.0.0.1',
                VRCX_SERVER_PORT: '0',
                VRCX_WEB_BUNDLE_UPDATE: '0',
                [SELF_UPDATE_ENV]: ''
            }
        }
    );
}

function check(ok: boolean, problem: string) {
    if (!ok) {
        throw new Error(problem);
    }
}

try {
    mkdirSync(root);
    mkdirSync(data);
    const files = extractTarGz(archive, root, MAX_EXTRACTED);
    check(versionOf(root) === version, `The archive holds ${versionOf(root)}, not ${version}`);
    check(neededNode(root) === null, `It needs Node ${neededNode(root)}`);
    check(files.includes('build/html-web/index.html'), 'It has no web client');
    const [migrated] = await once(run(['migrate', '--create'], 'inherit'), 'exit');
    check(migrated === 0, `migrate exited ${migrated}`);

    const server = run(['serve'], ['ignore', 'inherit', 'inherit', 'ipc']);
    const timer = setTimeout(() => server.kill('SIGKILL'), LIMIT_MS);
    const ended = once(server, 'exit');
    const started = await Promise.race([
        new Promise<true>((resolve) => {
            server.on('message', (message: { type?: string }) => message.type === 'started' && resolve(true));
        }),
        ended.then(() => false)
    ]);
    server.kill('SIGTERM');
    const [code] = await ended;
    clearTimeout(timer);
    check(started, `serve ended with ${code} before it reported that it started`);
    check(code === 0, `serve exited ${code} when told to stop`);
    console.log(`${path.basename(archive)}: ${files.length} files; it starts and stops.`);
} finally {
    rmSync(dir, { recursive: true, force: true });
}

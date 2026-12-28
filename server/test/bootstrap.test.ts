/**
 * A container that updates itself (`server/src/bootstrap/`): the real bootstrap and installer as processes, on an
 * image and releases whose server is a stand-in that starts, crashes or hangs as told. GitHub is the harness's.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GITHUB_RELEASES } from './harness/fake-releases.ts';
import { clientEnv, repoRoot } from './harness/launcher.ts';

const IMAGE = '20261114.28.0';
const NEW = '20261114.29.0';
const NEWER = '20261114.30.0';

/** Asks for the version in `ask`, and notes each start, failure and change of the database. */
const FAKE_SERVER = `
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..', '..');
const data = process.env.VRCX_DATA_DIR;
const behaviour = fs.readFileSync(path.join(root, 'behaviour'), 'utf8');
const version = fs.readFileSync(path.join(root, 'server', 'VERSION'), 'utf8');
fs.appendFileSync(data + '/runs', version + ' ' + process.argv.slice(2).join(' ') + '\\n');
if (process.argv[2] === 'migrate') {
    try {
        process.kill(Number(fs.readFileSync(data + '/pid', 'utf8')), 0);
        console.log('a server runs');
    } catch {}
    fs.writeFileSync(data + '/VRCX.sqlite3', 'created');
    process.exit(0);
}
if (process.argv[2] === 'login') {
    process.once('message', (m) => {
        console.log('answered ' + m.answer);
        process.exit(m.answer === null ? 1 : 0);
    });
    process.send({ type: 'prompt', question: 'Name: ', hidden: false });
} else if (process.argv[2] === 'import') {
    console.log(process.argv[3] + ' has ' + fs.readFileSync(process.argv[3], 'utf8'));
    process.exit(0);
} else if (!process.argv.includes('serve')) process.exit(3);
else {
fs.writeFileSync(data + '/pid', String(process.pid));
fs.writeFileSync(data + '/failure', process.env.VRCX_SELF_UPDATE_CHILD);
process.on('message', (m) => {
    if (m.type === 'stop') {
        fs.writeFileSync(data + '/asked-to-stop', version);
        process.exit(0);
    }
    fs.writeFileSync(data + '/failure', JSON.stringify(m.failure));
});
if (behaviour !== 'starts') {
    fs.writeFileSync(data + '/VRCX.sqlite3', 'migrated');
    fs.writeFileSync(data + '/VRCX.sqlite3-wal', 'migrated');
}
if (behaviour === 'crashes') process.exit(1);
process.on('SIGTERM', () => behaviour === 'hangs' || process.exit(0));
if (behaviour === 'starts') process.send({ type: 'started' });
setInterval(() => {
    for (const [file, act] of [
        ['ask', (text) => process.send({ type: 'update', version: text })],
        ['exit', (text) => process.exit(Number(text))]
    ]) {
        try {
            const text = fs.readFileSync(data + '/' + file, 'utf8');
            fs.rmSync(data + '/' + file);
            act(text);
        } catch {}
    }
}, 20);
}
`;

let dir: string;
let data: string;
let image: string;
let releases: Record<string, any>[];
let downloads: Record<string, string>;
let bootstrap: ChildProcess;
let output: string;

const at = (...names: string[]) => path.join(data, ...names);
const read = (name: string) => (existsSync(at(name)) ? readFileSync(at(name), 'utf8') : null);
const runs = () => (read('runs') ?? '').trim().split('\n');
const state = () => JSON.parse(readFileSync(at('server-versions', 'state.json'), 'utf8'));
const installed = () =>
    readdirSync(at('server-versions'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
const until = (check: () => void) => vi.waitFor(check, { timeout: 20_000, interval: 25 });

function makeServer(root: string, version: string, behaviour: string, node = '24.0.0') {
    const [major, ...fork] = version.split('.');
    mkdirSync(path.join(root, 'server', 'src'), { recursive: true });
    mkdirSync(path.join(root, 'vrcx-patched'), { recursive: true });
    writeFileSync(path.join(root, 'behaviour'), behaviour);
    writeFileSync(path.join(root, 'server', 'VERSION'), fork.join('.'));
    writeFileSync(path.join(root, 'vrcx-patched', 'Version'), major);
    writeFileSync(
        path.join(root, 'server', 'package.json'),
        JSON.stringify({ type: 'module', engines: { node: `>=${node}` } })
    );
    writeFileSync(path.join(root, 'server', 'register-hooks.mts'), '');
    writeFileSync(path.join(root, 'server', 'src', 'cli.ts'), FAKE_SERVER);
}

function publish(version: string, behaviour: string, { node = '24.0.0', digest = '' } = {}) {
    const root = path.join(dir, `release-${version}`);
    makeServer(root, version, behaviour, node);
    const file = `${root}.tar.gz`;
    spawnSync('tar', ['-czf', file, '-C', root, '.']);
    const url = `https://github.com/x/y/releases/download/v${version}/server`;
    downloads[url] = file;
    releases.push({
        tag_name: `v${version}`,
        assets: [
            {
                name: `VRCX-Headless-Server_${version}.tar.gz`,
                state: 'uploaded',
                digest: `sha256:${digest || createHash('sha256').update(readFileSync(file)).digest('hex')}`,
                browser_download_url: url
            }
        ]
    });
}

function start(args = ['serve'], env: NodeJS.ProcessEnv = {}) {
    bootstrap = spawn(process.execPath, [path.join(image, 'server', 'src', 'bootstrap', 'main.ts'), ...args], {
        env: clientEnv({
            VRCX_DATA_DIR: data,
            VRCX_TEST_RELEASES: JSON.stringify(releases),
            VRCX_TEST_DOWNLOADS: JSON.stringify(downloads),
            NODE_OPTIONS: `--import=${GITHUB_RELEASES}`,
            ...env
        }),
        stdio: 'pipe'
    });
    output = '';
    bootstrap.stdout.on('data', (chunk) => (output += chunk));
    bootstrap.stderr.on('data', (chunk) => (output += chunk));
    return bootstrap;
}

const ended = (child = bootstrap) =>
    child.exitCode === null && child.signalCode === null
        ? new Promise<number | null>((resolve) => child.once('exit', resolve))
        : Promise.resolve(child.exitCode);

async function stop() {
    bootstrap.kill('SIGTERM');
    return ended();
}

beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'vrcx-bootstrap-'));
    data = path.join(dir, 'data');
    image = path.join(dir, 'image');
    mkdirSync(data);
    writeFileSync(at('VRCX.sqlite3'), 'original');
    // The bootstrap knows the image by its own place in it.
    for (const folder of ['server/src', 'shared']) {
        cpSync(path.join(repoRoot, folder), path.join(image, folder), { recursive: true });
    }
    makeServer(image, IMAGE, 'starts');
    releases = [];
    downloads = {};
});

afterEach(async () => {
    if (bootstrap) {
        bootstrap.kill('SIGTERM');
        await ended();
    }
    rmSync(dir, { recursive: true, force: true });
});

// A child gets no SIGTERM on Windows.
describe.skipIf(process.platform === 'win32')('a server that updates itself', () => {
    it('installs the version asked for, keeps it across restarts, and gives way to a newer image', async () => {
        publish(NEW, 'starts');
        start();
        await until(() => expect(runs()).toEqual(['28.0 serve']));
        writeFileSync(at('ask'), NEW);
        await until(() => expect(state()).toEqual({ current: NEW }));
        expect(runs()).toEqual(['28.0 serve', '29.0 serve']);
        expect(read('VRCX.sqlite3')).toBe('original');
        expect(installed()).toEqual([NEW]);
        await until(() => expect(read('VRCX.sqlite3.before-update')).toBeNull());
        expect(await stop()).toBe(0);

        // A command run beside it knows the same database, and its exit code is the container's.
        expect(await ended(start(['tables', '--json']))).toBe(3);
        expect(runs().at(-1)).toBe('29.0 tables --json');
        start();
        await until(() => expect(runs().at(-1)).toBe('29.0 serve'));
        await stop();

        makeServer(image, NEWER, 'starts');
        start();
        await until(() => expect(runs().at(-1)).toBe('30.0 serve'));
        expect(installed()).toEqual([]);
    });

    it.each([
        ['crashes', {}],
        ['hangs', { VRCX_SELF_UPDATE_START_LIMIT_MS: '300', VRCX_SELF_UPDATE_STOP_LIMIT_MS: '300' }]
    ])('goes back to the old version and its database when the new one %s', async (behaviour, env) => {
        publish(NEW, behaviour);
        writeFileSync(at('VRCX.sqlite3-wal'), 'original log');
        start(['serve'], env);
        await until(() => expect(runs()).toHaveLength(1));
        writeFileSync(at('ask'), NEW);
        await until(() => expect(runs()).toEqual(['28.0 serve', '29.0 serve', '28.0 serve']));
        expect(read('VRCX.sqlite3')).toBe('original');
        expect(read('VRCX.sqlite3-wal')).toBe('original log');
        await until(() => expect(JSON.parse(read('failure'))).toMatchObject({ version: NEW, reason: 'rolledBack' }));
        expect(installed()).toEqual([]);
        expect(read('VRCX.sqlite3.before-update')).toBeNull();
    });

    it('asks the server to stop instead of ending it on Windows, for an update and at the end', async () => {
        const windows = path.join(dir, 'windows.mjs');
        writeFileSync(windows, "Object.defineProperty(process, 'platform', { value: 'win32' });");
        publish(NEW, 'starts');
        start(['serve'], { NODE_OPTIONS: `--import=${GITHUB_RELEASES} --import=${windows}` });
        await until(() => expect(runs()).toEqual(['28.0 serve']));
        writeFileSync(at('ask'), NEW);
        await until(() => expect(state()).toEqual({ current: NEW }));
        expect(read('asked-to-stop')).toBe('28.0');
        expect(await stop()).toBe(0);
        expect(read('asked-to-stop')).toBe('29.0');
    });

    it.each([
        ['a wrong checksum', () => publish(NEW, 'starts', { digest: '0'.repeat(64) }), 'download', 'checksum'],
        ['no such release', () => {}, 'download', '404'],
        ['a Node newer than the image has', () => publish(NEW, 'starts', { node: '99.1.0' }), 'node', '99.1.0']
    ])('leaves the server running on %s', async (_name, prepare, reason, detail) => {
        prepare();
        start();
        await until(() => expect(runs()).toHaveLength(1));
        writeFileSync(at('ask'), NEW);
        await until(() => expect(JSON.parse(read('failure') || '{}')).toEqual({ version: NEW, reason, detail }));
        expect(runs()).toEqual(['28.0 serve']);
        expect(installed()).toEqual([]);
    });

    it('never installs an older version, or a name that is not one', async () => {
        publish('20261114.27.0', 'starts');
        start();
        await until(() => expect(runs()).toHaveLength(1));
        for (const version of ['20261114.27.0', '../../x']) {
            writeFileSync(at('ask'), version);
            // oxlint-disable-next-line eslint/no-await-in-loop -- one at a time
            await until(() =>
                expect(JSON.parse(read('failure') || '{}')).toMatchObject({ version, reason: 'download' })
            );
        }
        expect(output).not.toContain('Downloading');
    });

    it('finishes a restore that was cut off, and gives up a trial that never gets to start', async () => {
        const trial = { version: NEW, databasePath: at('VRCX.sqlite3') };
        for (const left of [
            { ...trial, starts: 1, undo: true },
            { ...trial, starts: 3 }
        ]) {
            makeServer(at('server-versions', NEW), NEW, 'starts');
            writeFileSync(at('server-versions', 'state.json'), JSON.stringify({ trial: left }));
            writeFileSync(at('VRCX.sqlite3'), 'migrated');
            writeFileSync(at('VRCX.sqlite3.before-update'), 'original');
            rmSync(at('runs'), { force: true });
            start();
            // oxlint-disable-next-line eslint/no-await-in-loop -- one container at a time
            await until(() => expect(runs()).toEqual(['28.0 serve']));
            expect(read('VRCX.sqlite3')).toBe('original');
            expect(state()).toEqual({ failed: { version: NEW, reason: 'rolledBack', detail: '' } });
            // oxlint-disable-next-line eslint/no-await-in-loop
            await stop();
        }
    });

    it('puts the database back when a newer image takes over from a restore that was cut off', async () => {
        makeServer(at('server-versions', NEW), NEW, 'starts');
        const trial = { version: NEW, databasePath: at('VRCX.sqlite3'), starts: 1, undo: true };
        writeFileSync(at('server-versions', 'state.json'), JSON.stringify({ trial }));
        writeFileSync(at('VRCX.sqlite3'), 'half');
        writeFileSync(at('VRCX.sqlite3.before-update'), 'original');
        makeServer(image, NEWER, 'starts');
        start();
        await until(() => expect(runs()).toEqual(['30.0 serve']));
        expect(read('VRCX.sqlite3')).toBe('original');
        expect(read('VRCX.sqlite3.before-update')).toBeNull();
    });

    it('takes up a trial that was interrupted', async () => {
        makeServer(at('server-versions', NEW), NEW, 'starts');
        const trial = { version: NEW, databasePath: at('VRCX.sqlite3'), starts: 1 };
        writeFileSync(at('server-versions', 'state.json'), JSON.stringify({ trial }));
        writeFileSync(at('VRCX.sqlite3.before-update'), 'original');
        start();
        await until(() => expect(state()).toEqual({ current: NEW }));
        // Dropped only once the new version is on record.
        await until(() => expect(read('VRCX.sqlite3.before-update')).toBeNull());
    });

    it('refuses to run beside another one, and leaves its trial alone', async () => {
        // On trial for as long as it takes the second one to look.
        publish(NEW, 'hangs');
        start();
        await until(() => expect(runs()).toHaveLength(1));
        writeFileSync(at('ask'), NEW);
        await until(() => expect(read('VRCX.sqlite3')).toBe('migrated'));
        const first = bootstrap;
        try {
            const second = start();
            await until(() => expect(second.exitCode).toBe(1));
            expect(output).toContain('stop the other one first');
            expect(runs()).toEqual(['28.0 serve', '29.0 serve']);
            expect(read('VRCX.sqlite3')).toBe('migrated');
            expect(read('VRCX.sqlite3.before-update')).toBe('original');
            expect(installed()).toEqual([NEW]);
        } finally {
            process.kill(Number(read('pid')), 'SIGKILL');
            first.kill('SIGKILL');
            await ended(first);
        }
    });

    it('knows `serve` after an option that takes a value', async () => {
        publish(NEW, 'starts');
        start(['--db', at('VRCX.sqlite3'), 'serve']);
        await until(() => expect(runs()).toHaveLength(1));
        writeFileSync(at('ask'), NEW);
        await until(() => expect(state()).toEqual({ current: NEW }));
    });

    it('starts the server again for an imported database, and leaves any other exit to Docker', async () => {
        start();
        await until(() => expect(runs()).toHaveLength(1));
        writeFileSync(at('exit'), '75');
        await until(() => expect(runs()).toEqual(['28.0 serve', '28.0 serve']));
        writeFileSync(at('exit'), '9');
        expect(await ended()).toBe(9);
    });

    it('runs the image when what is on the volume is damaged', async () => {
        mkdirSync(at('server-versions', NEW), { recursive: true });
        writeFileSync(at('server-versions', 'state.json'), JSON.stringify({ current: NEW }));
        start();
        await until(() => expect(runs()).toEqual(['28.0 serve']));
        await stop();
        writeFileSync(at('server-versions', 'state.json'), '{"curr');
        start();
        await until(() => expect(runs()).toHaveLength(2));
    });
});

describe.skipIf(process.platform === 'win32')('commands that the service runs for an administrator', () => {
    const channel = () => JSON.parse(readFileSync(at('command-channel.json'), 'utf8'));

    /** `vrcx-headless <args>`, with `input` typed. */
    async function command(args: string[], input = '') {
        const script = path.join(image, 'server', 'src', 'bootstrap', 'command.ts');
        const child = spawn(process.execPath, [script, ...args], {
            env: clientEnv({ VRCX_DATA_DIR: data, VRCX_IMPORT_FOLDER: path.join(dir, 'import') }),
            stdio: 'pipe'
        });
        let shown = '';
        child.stdout.on('data', (chunk) => (shown += chunk));
        child.stderr.on('data', (chunk) => (shown += chunk));
        child.stdin.end(input);
        const code = await new Promise((resolve) => child.once('close', resolve));
        return { code, shown };
    }

    async function startService() {
        start(['serve'], { VRCX_COMMAND_CHANNEL: '1' });
        await until(() => expect(channel().port).toBeGreaterThan(0));
    }

    it('creates the database, runs commands with their prompts, and passes on their exit codes', async () => {
        rmSync(at('VRCX.sqlite3'));
        await startService();
        expect(read('VRCX.sqlite3')).toBe('created');
        await until(() => expect(runs()).toEqual(['28.0 migrate', '28.0 serve']));

        expect(await command(['login'], 'someone\n')).toEqual({ code: 0, shown: 'Name: answered someone\n' });
        expect(await command(['login'])).toMatchObject({ code: 1, shown: expect.stringContaining('answered null') });
        expect((await command(['info'])).code).toBe(3);
        expect(await command(['serve'])).toMatchObject({ code: 1, shown: expect.stringContaining('start') });

        await stop();
        expect(existsSync(at('command-channel.json'))).toBe(false);
    });

    it('stops the server for a command that needs the database for itself, and starts it again', async () => {
        await startService();
        await until(() => expect(runs()).toEqual(['28.0 serve']));
        await until(() => expect(read('pid')).toBeTruthy());
        expect(await command(['migrate'])).toEqual({ code: 0, shown: '' });
        await until(() => expect(runs()).toEqual(['28.0 serve', '28.0 migrate', '28.0 serve']));
    });

    it('hands over a copy of a file to import, and removes it', async () => {
        await startService();
        const file = path.join(dir, 'mine.sqlite3');
        writeFileSync(file, 'my data');
        const { code, shown } = await command(['import', file]);
        expect(code).toBe(0);
        expect(shown).toContain(path.join(dir, 'import'));
        expect(shown).toContain('has my data');
        expect(readdirSync(path.join(dir, 'import'))).toEqual([]);
    });

    it('runs nothing for a program that cannot read the secret', async () => {
        await startService();
        const socket = connect(channel().port, '127.0.0.1');
        const answers: string[] = [];
        socket.on('data', (chunk) => answers.push(String(chunk)));
        socket.write('{"nonce":"a"}\n{"proof":"' + '0'.repeat(64) + '","args":["info"]}\n');
        await new Promise((resolve) => socket.once('close', resolve));
        expect(answers).toHaveLength(1);
        expect(read('runs') ?? '').not.toContain('info');
    });

    it('asks nothing of the administrator for a program that took the port', async () => {
        const secrets: string[] = [];
        const impostor = createServer((socket) => {
            socket.on('error', () => {});
            socket.on('data', (chunk) => {
                secrets.push(String(chunk));
                socket.write(
                    '{"nonce":"b","proof":"' + '0'.repeat(64) + '"}\n{"type":"prompt","question":"Password: "}\n'
                );
            });
        });
        await new Promise<void>((resolve) => impostor.listen(0, '127.0.0.1', resolve));
        const { port } = impostor.address() as AddressInfo;
        writeFileSync(at('command-channel.json'), JSON.stringify({ port, secret: 'the real one' }));
        const window = spawn(
            process.execPath,
            [path.join(image, 'server', 'src', 'bootstrap', 'command.ts'), 'login', '--username=me'],
            { env: clientEnv({ VRCX_DATA_DIR: data }), stdio: 'pipe' }
        );
        let shown = '';
        window.stdout.on('data', (chunk) => (shown += chunk));
        await until(() => expect(secrets.length).toBeGreaterThan(1));
        window.kill();
        impostor.close();
        expect(shown).toBe('');
        expect(secrets.join('')).not.toMatch(/the real one|--username/);
    });
});

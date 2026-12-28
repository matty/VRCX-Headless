/**
 * CI's check of "Run a server on this computer" from end to end, on a machine it may change: the desktop app's own code
 * installs the real server, sets up the sign-in code, moves a database to it and connects again. VRChat is the test
 * harness's fake, which the moved database is signed in to; the release is the files in a folder.
 *
 * Node packaging/server/verify-app.mts <folder with the installers and the server archive>
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
    checkoutVersion,
    connect,
    nextLoginCode,
    prepareTemplateDatabase,
    startFakeVRChat,
    waitFor
} from '../../server/test/harness/index.ts';

const files = path.resolve(process.argv[2]);
const version = checkoutVersion();
const isWindows = process.platform === 'win32';
const command = isWindows
    ? path.join(process.env.ProgramFiles, 'VRCX-Headless-Server', 'vrcx-headless.cmd')
    : path.join(os.homedir(), '.local/bin/vrcx-headless');
assert(!existsSync(command), 'A server is installed here already.');

let last = Date.now();
function done(what: string) {
    console.log(`${((Date.now() - last) / 1000).toFixed(1).padStart(6)} s  ${what}`);
    last = Date.now();
}

/** Runs `vrcx-headless`, answering each prompt when it shows. */
function run(args: string[], answers: Record<string, string> = {}): Promise<{ code: number | null; shown: string }> {
    return new Promise((resolve, reject) => {
        const child = isWindows
            ? spawn(`"${command}" ${args.join(' ')}`, { shell: true, stdio: 'pipe' })
            : spawn(command, args, { stdio: 'pipe' });
        let shown = '';
        const left = new Map(Object.entries(answers));
        const onData = (chunk: unknown) => {
            shown += String(chunk);
            for (const [prompt, answer] of left) {
                if (shown.includes(prompt)) {
                    left.delete(prompt);
                    child.stdin.write(`${answer}\n`);
                }
            }
        };
        child.stdout.on('data', onData);
        child.stderr.on('data', onData);
        child.once('error', reject);
        child.once('close', (code) => resolve({ code, shown }));
    });
}

// #region | The app: its main-process modules, with a stand-in for Electron and the .NET part

const require = createRequire(import.meta.url);
const app = path.resolve(import.meta.dirname, '../../vrcx-patched/src-electron');
const handlers = new Map<string, (...args: any[]) => any>();
const electron = createRequire(path.join(app, 'main.js')).resolve('electron');
require.cache[electron] = {
    id: electron,
    filename: electron,
    loaded: true,
    exports: {
        app: { getVersion: () => version, whenReady: () => new Promise(() => {}), on: () => {} },
        ipcMain: { handle: (channel, handler) => handlers.set(channel, handler), on: () => {} },
        shell: {},
        dialog: {}
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the parts of a module that `require` reads
} as unknown as NodeJS.Module;
const invoke = (channel: string, ...args: unknown[]) => handlers.get(channel)({}, ...args);

const fake = await startFakeVRChat();
const template = await prepareTemplateDatabase(fake);
const own = new DatabaseSync(template.scratch.databasePath);
own.exec("INSERT OR REPLACE INTO configs (key, value) VALUES ('config:vrcx_installertest', 'moved')");
done('made the database of a desktop that is signed in to (a fake) VRChat');

const settings = new Map<string, string>();
let restarts = 0;
const host = {
    getMainWindow: () => ({ isDestroyed: () => true, loadFile: () => {} }),
    getVRCXStorage: () => ({
        Get: (key: string) => settings.get(key) ?? '',
        Set: (key: string, value: string) => settings.set(key, value),
        Save: () => {}
    }),
    loadRealApp: () => {},
    loadServerSetup: () => {},
    restartApp: () => restarts++,
    callDotNetMethodChecked: async (_class: string, method: string, [sql]: string[]) => {
        if (method === 'ExecuteNonQuery') {
            own.exec(sql);
        }
    },
    rootDir: path.dirname(app),
    vrcxPath: mkdtempSync(path.join(os.tmpdir(), 'vrcx-app-'))
};
const connection = require(path.join(app, 'serverConnection.js')).install(host);
require(path.join(app, 'headlessTransfer.js')).install(host, connection);

const installerName: string = require(path.join(app, 'localServer.js')).installerName(
    process.platform,
    process.arch,
    version
);
let installer = readFileSync(path.join(files, installerName));
if (!isWindows) {
    // The release is not published, so the script gets the archive that belongs to it.
    const archive = path.join(files, `VRCX-Headless-Server_${version}.tar.gz`);
    installer = Buffer.from(`bash '${path.join(files, installerName)}' "$@" --archive='${archive}'\n`);
}
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url.startsWith('https://api.github.com/')) {
        assert(url.endsWith(`/releases/tags/v${version}`), url);
        const digest = `sha256:${createHash('sha256').update(installer).digest('hex')}`;
        return Response.json({ assets: [{ name: installerName, digest, browser_download_url: 'https://download/' }] });
    }
    return url === 'https://download/' ? new Response(installer) : realFetch(input, init);
};

// #endregion

const installed = await invoke('vrcx-local-server-install', 'local');
assert(installed.ok, installed.error);
assert(installed.needed, 'The new server has a sign-in code already.');
done(`installed the server: ${installed.url}`);

const server = { origin: installed.url, totpSecret: installed.secret, scratch: { databasePath: '' } };
const wrong = await invoke('vrcx-local-server-finish', { secret: installed.secret, code: '000000' });
assert(!wrong.ok && restarts === 0, 'A wrong code was accepted.');
const finished = await invoke('vrcx-local-server-finish', { secret: installed.secret, code: nextLoginCode(server) });
assert(finished.ok, finished.error);
await waitFor(() => {
    const { phase, error } = invoke('vrcx-transfer-state');
    assert(phase !== 'error', error);
    return restarts === 1;
}, 60_000);
assert.equal(settings.get('VRCX_DesktopMode'), 'headless');
done('set up the sign-in code and sent the database');

// What the app does when it opens again.
assert(await connection.connectDefaultServer(), 'The app could not connect again after the move.');
done('the app connected again after its restart');

async function checkConnected() {
    const client = await connect(server);
    const setting = async (key: string) => (await client.rpc('config', 'getString', [key, ''])).value;
    assert.equal(await setting('lastUserLoggedIn'), fake.account.id);
    assert.equal(await setting('VRCX_InstallerTest'), 'moved');
    let sync = null;
    await waitFor(async () => {
        sync = await client.connectSync().catch((err) => {
            // Until the server is signed in to VRChat.
            assert.match(String(err), /refused: 503/);
            return null;
        });
        return sync !== null && fake.sockets() > 0;
    }, 90_000);
    fake.pushFrame({ type: 'friend-delete', content: { userId: 'usr_installer-test' } });
    await sync.waitForFrame((message) => message?.t === 'vrc' && message.raw.includes('usr_installer-test'), 10_000);
    await client.close();
}
await checkConnected();
done('it has the data, is signed in to VRChat, and passes its events on');

const page = await realFetch(installed.url);
assert.match(await page.text(), /<script/);
done('the browser client loads');

const out = await run(['logout']);
assert.equal(out.code, 0, out.shown);
const login = await run(['login', `--endpoint=${fake.apiBase}`, `--websocket=${fake.wsBase}`], {
    'username or email:': fake.account.username,
    'password:': fake.account.password
});
assert.equal(login.code, 0, login.shown);
assert(!login.shown.includes(fake.account.password), 'The password was shown.');
assert.match(login.shown, /Logged in as/);
done('signed out of VRChat and in again with the command');
await waitFor(() => realFetch(installed.url).then(Boolean, () => false), 60_000);
await checkConnected();
done('and it works as before');

const again = await invoke('vrcx-local-server-install', 'local');
assert(again.ok, again.error);
assert.deepEqual([again.url, again.needed], [installed.url, false]);
await checkConnected();
done('installing it again updated it, and kept its address, code and data');

await fake.close();
own.close();
template.scratch.remove();
console.log('The app installs a server, moves to it and works with it.');
process.exit(0);

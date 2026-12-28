/**
 * "Run a server on this computer" (`src-electron/localServer.js`), with a stand-in for the release's Linux installer,
 * and the names of the server's installers, which installed desktop apps must not take for their own update.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const VERSION = '20261114.40.0';
const repoRoot = path.resolve(import.meta.dirname, '../..');

const handlers: Map<string, (...args: any[]) => any> = new Map();
require.cache[require.resolve('electron')] = {
    id: 'electron',
    filename: 'electron',
    loaded: true,
    exports: {
        app: { getVersion: () => VERSION },
        ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) }
    }
} as any;

const localServer = require('../../vrcx-patched/src-electron/localServer.js');
const { updateAssetSuffix } = require('../../vrcx-patched/src-electron/updateDownloadGuard.js');

const TARGETS = ['win32', 'linux'].flatMap((platform) => ['x64', 'arm64'].map((arch) => ({ platform, arch })));

describe("the installers' names", () => {
    it.each(TARGETS)('no desktop on $platform $arch takes one for its own update', ({ platform, arch }) => {
        for (const other of TARGETS) {
            const name = localServer.installerName(other.platform, other.arch, VERSION);
            expect(name.endsWith(updateAssetSuffix(platform, arch)), name).toBe(false);
        }
    });

    it('is what the release builds', () => {
        const build = readFileSync(path.join(repoRoot, 'packaging/server/windows/build-setup.sh'), 'utf8');
        // oxlint-disable-next-line eslint/no-template-curly-in-string -- bash's
        const pattern = 'VRCX-Headless-Server-Setup_${version}_${arch}.exe';
        expect(build).toContain(pattern);
        expect(localServer.installerName('win32', 'x64', VERSION)).toBe(
            pattern.replace('${version}', VERSION).replace('${arch}', 'x64')
        );
        expect(localServer.installerName('darwin', 'arm64', VERSION)).toBeNull();
    });
});

it('asks Windows for permission and passes the choices on', () => {
    const { file, env } = localServer.installerCommand('win32', 'C:\\Temp folder\\Setup.exe', {
        access: 'local',
        port: 9001,
        version: VERSION
    });
    expect(file).toBe('powershell.exe');
    expect(env).toEqual({ VRCX_INSTALLER: 'C:\\Temp folder\\Setup.exe', VRCX_INSTALLER_ARGS: '/S /LOCAL /PORT=9001' });
});

describe.runIf(process.platform === 'linux')('installing', () => {
    let home: string;
    let script: string;
    let digest: string | undefined;
    let connection;
    let moves;

    const installHandler = (access = 'local') => handlers.get('vrcx-local-server-install')({}, access);
    const finish = (answer) => handlers.get('vrcx-local-server-finish')({}, answer);

    beforeEach(() => {
        handlers.clear();
        home = mkdtempSync(path.join(tmpdir(), 'vrcx-local-server-'));
        vi.stubEnv('HOME', home);
        vi.stubEnv('LD_LIBRARY_PATH', '/tmp/.mount_app/usr/lib');
        script = [
            'place="$HOME/.local/share/vrcx-headless-server/program"',
            'mkdir -p "$place"',
            'echo "$LD_LIBRARY_PATH|$*" >"$HOME/ran"',
            'echo "http://127.0.0.1:9005" >"$place/url"'
        ].join('\n');
        digest = undefined;
        vi.stubGlobal('fetch', async (url: string) => {
            if (url.startsWith('https://api.github.com/')) {
                if (!url.endsWith(`/releases/tags/v${VERSION}`)) return new Response('', { status: 404 });
                const sha256 = digest ?? createHash('sha256').update(script).digest('hex');
                return Response.json({
                    assets: [
                        { name: 'install-server.sh', digest: `sha256:${sha256}`, browser_download_url: 'https://dl/x' }
                    ]
                });
            }
            return new Response(script);
        });
        connection = {
            checkTotpSetupNeeded: vi.fn().mockResolvedValue({ needed: true, secret: 'S', uri: 'otpauth://x' }),
            requestTotpEnrolment: vi.fn().mockResolvedValue({ ok: true, url: 'u', token: 'new' }),
            requestLoginToken: vi.fn().mockResolvedValue({ ok: true, url: 'u', token: 'known' })
        };
        moves = { refusal: vi.fn(() => null), beginTransfer: vi.fn(), joinServer: vi.fn() };
        localServer.install({}, connection, moves);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        rmSync(home, { recursive: true, force: true });
    });

    it("runs this version's installer without the AppImage's libraries, then moves the data", async () => {
        expect(await installHandler('network')).toEqual({
            ok: true,
            url: 'http://127.0.0.1:9005',
            needed: true,
            secret: 'S',
            uri: 'otpauth://x'
        });
        const ran = readFileSync(path.join(home, 'ran'), 'utf8').trim();
        expect(ran).toMatch(new RegExp(`^\\|--user --yes --network --version=${VERSION} --port=90\\d\\d$`));

        expect(await finish({ secret: 'S', code: '123456' })).toEqual({ ok: true });
        expect(connection.requestTotpEnrolment).toHaveBeenCalledWith('http://127.0.0.1:9005', 'S', '123456');
        expect(moves.beginTransfer).toHaveBeenCalledWith({ ok: true, url: 'u', token: 'new' });
    });

    it('takes the next port when another program has the default one', async () => {
        const other = net.createServer();
        const taken = await new Promise((resolve) => {
            other.once('error', () => resolve(false));
            other.listen(9000, '0.0.0.0', () => resolve(true));
        });
        try {
            await installHandler();
            expect(readFileSync(path.join(home, 'ran'), 'utf8')).not.toContain('--port=9000');
        } finally {
            if (taken) {
                other.close();
            }
        }
    });

    it('keeps the port of a server that is already here, and can keep its data', async () => {
        await installHandler();
        connection.checkTotpSetupNeeded.mockResolvedValue({ needed: false });
        await installHandler();
        expect(readFileSync(path.join(home, 'ran'), 'utf8')).not.toContain('--port');

        expect(await finish({ code: '123456', keepServerData: true })).toEqual({ ok: true });
        expect(moves.joinServer).toHaveBeenCalledWith({ ok: true, url: 'u', token: 'known' });
        expect(moves.beginTransfer).not.toHaveBeenCalled();
    });

    it('never runs a download that does not match the release', async () => {
        digest = '0'.repeat(64);
        expect(await installHandler()).toEqual({ ok: false, error: 'The download is damaged. Try again.' });
        expect(existsSync(path.join(home, 'ran'))).toBe(false);
    });

    it('works although the download cannot be deleted, as while a virus scanner reads it', async () => {
        vi.spyOn(require('node:fs').promises, 'rm').mockRejectedValue(new Error('EPERM'));
        expect(await installHandler()).toMatchObject({ ok: true });
    });

    it("shows the installer's own reason", async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        script = 'echo "noise" >&2; echo "Error: This needs systemd." >&2; exit 1';
        expect(await installHandler()).toEqual({ ok: false, error: 'This needs systemd.' });
    });

    it('does not move anything on a wrong code', async () => {
        await installHandler();
        connection.requestTotpEnrolment.mockResolvedValue({ ok: false, error: 'Invalid code' });
        expect(await finish({ secret: 'S', code: '000000' })).toEqual({ ok: false, error: 'Invalid code' });
        expect(moves.beginTransfer).not.toHaveBeenCalled();
    });
});

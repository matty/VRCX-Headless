import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// CommonJS modules of the Electron main process
const require = createRequire(import.meta.url);
const { removeOldExtractions } = require('../../vrcx-patched/src-electron/extractedAppImages.js');
const { quoteExecArgument, refreshLauncherCaCert } = require('../../vrcx-patched/src-electron/launcherEntry.js');

let root: string;
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'vrcx-linux-files-'));
});
afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
});

describe.skipIf(process.platform === 'win32')('folders older versions left in the temporary folder', () => {
    const HOUR = 3_600_000;

    function extraction(name: string, { own = true, ageMs = HOUR } = {}) {
        const dir = path.join(root, 'tmp', name);
        fs.mkdirSync(path.join(dir, 'resources'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'VRCX'), '');
        fs.writeFileSync(path.join(dir, own ? 'VRCX-Headless.desktop' : 'other.desktop'), '');
        const time = new Date(Date.now() - ageMs);
        fs.utimesSync(dir, time, time);
        return dir;
    }

    function run(execPath: string, running: string[] = []) {
        const procDir = path.join(root, 'proc');
        running.forEach((exe, i) => {
            fs.mkdirSync(path.join(procDir, `${100 + i}`), { recursive: true });
            fs.symlinkSync(exe, path.join(procDir, `${100 + i}`, 'exe'));
        });
        fs.mkdirSync(path.join(procDir, 'self-less'), { recursive: true });
        return removeOldExtractions({ execPath, tmpDir: path.join(root, 'tmp'), procDir });
    }

    it('removes an older version and keeps the running one', async () => {
        const current = extraction('appimage_extracted_aa');
        const old = extraction('appimage_extracted_bb');
        expect(await run(path.join(current, 'VRCX'))).toEqual([old]);
        expect(fs.existsSync(old)).toBe(false);
        expect(fs.existsSync(current)).toBe(true);
    });

    it("keeps another app's folder, one in use, one just made and other names", async () => {
        const kept = [
            extraction('appimage_extracted_aa', { own: false }),
            extraction('appimage_extracted_bb'),
            extraction('appimage_extracted_cc', { ageMs: 1000 }),
            extraction('appimage_extracted_mine')
        ];
        expect(await run('/opt/VRCX', [path.join(kept[1], 'VRCX')])).toEqual([]);
        expect(kept.every((dir) => fs.existsSync(dir))).toBe(true);
    });

    it('does not follow a link', async () => {
        const target = extraction('elsewhere');
        fs.symlinkSync(target, path.join(root, 'tmp', 'appimage_extracted_dd'));
        expect(await run('/opt/VRCX')).toEqual([]);
        expect(fs.existsSync(path.join(target, 'VRCX'))).toBe(true);
    });
});

describe('the CA certificate in the launcher entry', () => {
    const entry = (exec: string) => `[Desktop Entry]\nName=VRCX\nExec=${exec}\n\n[Desktop Action x]\nExec=other\n`;

    it('follows the certificate being imported and removed, keeping the rest of the line', () => {
        const file = path.join(root, 'VRCX-Headless.desktop');
        const cert = path.join(root, 'custom-ca.pem');
        const command = '/home/me/Applications/VRCX-Headless.AppImage --x11';
        fs.writeFileSync(file, entry(command));

        fs.writeFileSync(cert, 'pem');
        refreshLauncherCaCert(file, cert);
        refreshLauncherCaCert(file, cert);
        expect(fs.readFileSync(file, 'utf8')).toBe(entry(`env NODE_EXTRA_CA_CERTS=${cert} ${command}`));

        fs.rmSync(cert);
        refreshLauncherCaCert(file, cert);
        expect(fs.readFileSync(file, 'utf8')).toBe(entry(command));
    });

    it('quotes a path with a space, and replaces the line an older version wrote', () => {
        const file = path.join(root, 'VRCX-Headless.desktop');
        const cert = path.join(root, 'my certs', 'custom-ca.pem');
        fs.mkdirSync(path.dirname(cert));
        fs.writeFileSync(cert, 'pem');
        const command = `${quoteExecArgument('/home/me/My Apps/VRCX.AppImage')} --x11`;
        expect(command).toBe('"/home/me/My Apps/VRCX.AppImage" --x11');
        fs.writeFileSync(file, entry(`env NODE_EXTRA_CA_CERTS=${cert} ${command}`));

        refreshLauncherCaCert(file, cert);
        expect(fs.readFileSync(file, 'utf8')).toBe(entry(`env "NODE_EXTRA_CA_CERTS=${cert}" ${command}`));

        fs.rmSync(cert);
        refreshLauncherCaCert(file, cert);
        expect(fs.readFileSync(file, 'utf8')).toBe(entry(command));
    });

    it('leaves a plain path as it is and escapes what the specification asks for', () => {
        expect(quoteExecArgument('/home/me/VRCX.AppImage')).toBe('/home/me/VRCX.AppImage');
        expect(quoteExecArgument('/a/50%/x')).toBe('/a/50%%/x');
        expect(quoteExecArgument('/a/$b')).toBe('"/a/\\\\$b"');
    });

    it('creates no entry for an app that was never installed', () => {
        const file = path.join(root, 'VRCX-Headless.desktop');
        refreshLauncherCaCert(file, path.join(root, 'custom-ca.pem'));
        expect(fs.existsSync(file)).toBe(false);
    });
});

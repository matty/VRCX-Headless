/** The release workflows run scripts/set-update-repo.mts, so a constant it no longer finds would fail a release. */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FILES = [
    'server/src/update-release.ts',
    'overlay/src-electron/updateDownloadGuard.js',
    'overlay/src-electron/localUpdateSource.js',
    'packaging/server/linux/install-server.sh',
    'patches/branding-and-versioning/nav-menu-fork-links.patch'
];
let dir: string;

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(repo: string) {
    dir = mkdtempSync(path.join(tmpdir(), 'vrcx-update-repo-'));
    for (const file of ['scripts/set-update-repo.mts', ...FILES]) {
        cpSync(path.join(ROOT, file), path.join(dir, file), { recursive: true });
    }
    execFileSync(process.execPath, [path.join(dir, 'scripts/set-update-repo.mts'), repo], { stdio: 'pipe' });
    return FILES.map((file) => readFileSync(path.join(dir, file), 'utf8'));
}

it('changes every default update repository, and nothing else', () => {
    const changed = run('someone/their-fork');
    for (const [index, text] of changed.entries()) {
        const original = readFileSync(path.join(ROOT, FILES[index]), 'utf8');
        expect(text).toContain('someone/their-fork');
        expect(text.replace('someone/their-fork', 'WentTheFox/VRCX-Headless')).toBe(original);
    }
});

it('refuses anything that is not owner/name', () => {
    expect(() => run("a/b'; evil")).toThrow(/Usage/);
});

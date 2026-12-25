/**
 * This checkout's version, versions older and newer than it, and GitHub
 * releases for the `github-releases.mts` preload: what the tests of updating
 * from one version to another start from.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { repoRoot } from './launcher.ts';

export const GITHUB_RELEASES = fileURLToPath(new URL('./github-releases.mts', import.meta.url));

/** The version `serve` reports when run from this checkout. */
export function checkoutVersion(): string {
    const vrcx = readFileSync(path.join(repoRoot, 'vrcx-patched', 'Version'), 'utf8').trim();
    const fork = readFileSync(path.join(repoRoot, 'server', 'VERSION'), 'utf8').trim();
    return `${vrcx.replaceAll('.', '')}.${fork}`;
}

/** This checkout's version with its MINOR moved by `minor` and, if given, another PATCH. */
export function versionAt(minor: number, patch = 0): string {
    const [major, current] = checkoutVersion().split('.').map(Number);
    return `${major}.${current + minor}.${patch}`;
}

export type FakeAsset = { name: string; size: number; hash: string; url: string };

const ASSET_NAMES = ['x64.AppImage', 'arm64.AppImage', 'win-x64.exe', 'win-arm64.exe'];

/** The desktop files of a release, as the server and the updaters should read them. */
export function releaseAssets(version: string): FakeAsset[] {
    return ASSET_NAMES.map((suffix, index) => {
        const name = `VRCX-Headless-${version}-${suffix}`;
        return {
            name,
            size: 1_000_000 + index,
            hash: createHash('sha256').update(name).digest('hex'),
            url: `https://github.com/WentTheFox/VRCX-Headless/releases/download/v${version}/${name}`
        };
    });
}

/** The environment that has the preload answer with these versions' releases, their container images published too. */
export function releasesEnv(versions: string[]): NodeJS.ProcessEnv {
    const releases = versions.map((version) => ({
        tag_name: `v${version}`,
        html_url: `https://github.com/WentTheFox/VRCX-Headless/releases/tag/v${version}`,
        published_at: '2026-12-01T00:00:00Z',
        assets: releaseAssets(version).map(({ name, size, hash, url }) => ({
            name,
            size,
            state: 'uploaded',
            content_type: 'application/octet-stream',
            digest: `sha256:${hash}`,
            browser_download_url: url
        }))
    }));
    return { VRCX_TEST_RELEASES: JSON.stringify(releases), VRCX_TEST_IMAGES: JSON.stringify(versions) };
}

/**
 * `node install.ts <version>`: downloads a release's server archive into `server-versions/<version>`. A process of its
 * own, so the bootstrap, which runs for as long as the server, never holds an archive or this module's imports.
 *
 * The archive comes from the operator's repository only (`VRCX_UPDATE_REPO`, else the one this build belongs to):
 * whoever chose another would pick the code the server runs.
 *
 * Exits 0, or 1 after printing the failure as JSON on the last line.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, statfsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { SelfUpdateFailure } from '../../../shared/protocol/update-info.ts';
import { githubGet } from '../github-api.ts';
import { DEFAULT_FORK_REPO, parseRepoSlug } from '../update-release.ts';
import { downloadToFile, extractTarGz, parseSha256Digest } from '../web-bundle.ts';
import { serverArchiveOf } from './archive.ts';
import { isVersion, neededNode, versionOf, versionRoot, versionsRoot } from './versions.ts';

const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
export const MAX_EXTRACTED = { maxBytes: 768 * 1024 * 1024, maxEntries: 50_000 };
/** The archive and its files, with room to grow. */
const NEEDED_BYTES = 400 * 1024 * 1024;

export class InstallError extends Error {
    override name = 'InstallError';
    failure: SelfUpdateFailure;

    constructor(failure: SelfUpdateFailure, cause?: unknown) {
        super(`${failure.reason}: ${failure.detail}`, { cause });
        this.failure = failure;
    }
}

export async function installVersion(version: string): Promise<void> {
    if (!isVersion(version)) {
        throw new InstallError({ reason: 'download', detail: 'version' });
    }
    const root = versionsRoot();
    const staging = path.join(root, `${version}.staging`);
    mkdirSync(root, { recursive: true });
    rmSync(staging, { recursive: true, force: true });
    const { bavail, bsize } = statfsSync(root);
    if (bavail * bsize < NEEDED_BYTES) {
        throw new InstallError({ reason: 'space', detail: `${NEEDED_BYTES / 1024 / 1024} MB` });
    }
    mkdirSync(staging);
    try {
        const files = path.join(staging, 'files');
        mkdirSync(files);
        await fetchArchive(version, path.join(staging, 'archive.tar.gz'), files);
        const needed = neededNode(files);
        if (needed) {
            throw new InstallError({ reason: 'node', detail: needed });
        }
        const target = versionRoot(version);
        rmSync(target, { recursive: true, force: true });
        renameSync(files, target);
        // Thousands of small files: written out together, before anything depends on them.
        spawnSync('sync');
    } catch (err) {
        throw toInstallError(err);
    } finally {
        rmSync(staging, { recursive: true, force: true });
    }
}

async function fetchArchive(version: string, archive: string, files: string) {
    const repo = parseRepoSlug(process.env.VRCX_UPDATE_REPO) ?? DEFAULT_FORK_REPO;
    const release = await githubGet(`/repos/${repo}/releases/tags/v${version}`);
    const asset = serverArchiveOf(release);
    if (release.tag_name !== `v${version}` || release.draft || typeof asset?.browser_download_url !== 'string') {
        throw new InstallError({ reason: 'download', detail: 'no archive' });
    }
    const expectedSha256 = parseSha256Digest(asset.digest, asset.name);
    await downloadToFile(asset.browser_download_url, archive, { expectedSha256, maxBytes: MAX_ARCHIVE_BYTES });
    extractTarGz(archive, files, MAX_EXTRACTED);
    if (versionOf(files) !== version || !existsSync(path.join(files, 'server', 'src', 'cli.ts'))) {
        throw new InstallError({ reason: 'download', detail: 'wrong content' });
    }
}

function toInstallError(err: unknown): InstallError {
    if (err instanceof InstallError) {
        return err;
    }
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOSPC') {
        return new InstallError({ reason: 'space', detail: code }, err);
    }
    const status = / returned (?:HTTP )?(\d{3})\b/.exec(err instanceof Error ? err.message : '')?.[1];
    const checksum = err instanceof Error && /sha256/.test(err.message) ? 'checksum' : null;
    return new InstallError({ reason: 'download', detail: code ?? status ?? checksum ?? 'unknown error' }, err);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    installVersion(process.argv[2]).then(
        // Not left to end by itself: an idle keep-alive socket would hold it open.
        () => process.exit(0),
        (err) => {
            const error = toInstallError(err);
            console.error(error.cause instanceof Error ? error.cause.message : error.message);
            process.stdout.write(`${JSON.stringify(error.failure)}\n`, () => process.exit(1));
        }
    );
}

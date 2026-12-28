#!/usr/bin/env node
/**
 * Points a build's updater at the repository that publishes it.
 *
 * The default update repository is a constant in the server, the desktop app and the client. Built unchanged in another
 * repository, a release would replace itself with this one's releases: the desktop app installs its installers, the
 * server its web bundle, and the server's own installers this repository's server. The release workflows run this in
 * their throwaway checkout, before `vrcx:apply`, so the constants stay the same in every repository's source. It does
 * nothing in the repository the source names.
 *
 * Usage: node scripts/set-update-repo.mts <owner/name>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SOURCE_REPO = 'WentTheFox/VRCX-Headless';

/** The text around the repository in each file; server/test/update-download-guard.test.ts keeps the values equal. */
const PLACES: [file: string, before: string, after: string][] = [
    ['server/src/update-release.ts', "const DEFAULT_FORK_REPO = '", "'"],
    ['overlay/src-electron/updateDownloadGuard.js', "const DEFAULT_UPDATE_REPO = '", "'"],
    ['overlay/src-electron/localUpdateSource.js', "const UPDATE_REPO = '", "'"],
    ['packaging/server/linux/install-server.sh', "REPO='", "'"],
    ['patches/branding-and-versioning/nav-menu-fork-links.patch', "+    github: 'https://github.com/", "'"]
];

/** `text` with the one occurrence of the default repository between `before` and `after` replaced by `repo`. */
export function replaceRepo(text: string, before: string, after: string, repo: string): string {
    const parts = text.split(`${before}${SOURCE_REPO}${after}`);
    if (parts.length !== 2) {
        throw new Error(`Expected "${before}${SOURCE_REPO}${after}" once, found it ${parts.length - 1} times`);
    }
    return parts.join(`${before}${repo}${after}`);
}

function main(repo: string | undefined) {
    if (!repo || !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
        throw new Error('Usage: node scripts/set-update-repo.mts <owner/name>');
    }
    const root = new URL('../', import.meta.url);
    const edits = PLACES.map(([file, before, after]): [URL, string] => {
        const url = new URL(file, root);
        try {
            return [url, replaceRepo(readFileSync(url, 'utf8'), before, after, repo)];
        } catch (err) {
            throw new Error(`${file}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
        }
    });
    // Written only once every place was found, so a moved constant cannot leave half the build pointing elsewhere.
    for (const [url, text] of edits) {
        writeFileSync(url, text);
    }
    console.log(`This build updates from ${repo}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main(process.argv[2]);
}

/**
 * Fork (VRCX-Headless): which file of a release this desktop installs, and
 * whether the release is newer. Shared by the updater store
 * (`src/stores/vrcxUpdaterFork.js`) and the version-mismatch prompt
 * (`client-desktop/shims/version-mismatch-prompt.ts`), which has to work when
 * no store can be created, so this imports nothing that needs one.
 */
import { isHostLinux } from './hostOs.js';

/**
 * `Dotnet/Update.cs`'s `DownloadUpdate` treats a missing/empty hash as
 * "skip the check" and downloads anyway — reasonable for upstream's own
 * permanently-dormant flow, not acceptable for something that installs
 * with no confirmation click. Rather than silently falling back to "no
 * hash" whenever `digest` isn't in the expected shape, this throws —
 * GitHub could in principle change its digest algorithm (or stop
 * populating it) at some point, and a silent fallback would then look
 * *exactly* like "nothing to update," forever, with no signal anything
 * had changed. A thrown error surfaces through `installForkUpdate`'s own
 * try/catch instead, as a specific, readable failure.
 *
 * @param {string | undefined} digest GitHub's `asset.digest`, expected `sha256:<64 lowercase hex chars>`
 * @param {string} assetName Only used to make the thrown message useful
 * @returns {string} The bare hex hash
 */
export function parseSha256Digest(digest, assetName) {
    const match = /^sha256:([0-9a-f]{64})$/i.exec(digest ?? '');
    if (!match) {
        throw new Error(
            `Release asset ${assetName} has no verifiable sha256 digest (got ${JSON.stringify(digest ?? null)}) — GitHub's digest format may have changed`
        );
    }
    return match[1];
}

/**
 * Found live (2026-08-28, in the desktop main process's own equivalent
 * of this check): `update-release.js`'s `getUpdateInfo()` caches its
 * GitHub releases lookup server-side for 30 minutes, so a client can
 * connect to a server whose cache was populated *between* two PATCH
 * releases cut in quick succession and get confidently told the older
 * one is the newest available — `targetVersion === installedVersion`
 * alone doesn't catch that, since both are real, valid version strings,
 * just not the *same* one. Plain string comparison isn't safe here
 * either once MINOR or PATCH reaches double digits (`"24.10" < "24.9"`
 * as strings) — this compares each dot-separated component as a number.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number} Negative if `a` is older than `b`, positive if newer, 0 if equal
 */
export function compareForkVersions(a, b) {
    const partsA = a.split('.').map(Number);
    const partsB = b.split('.').map(Number);
    for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
        const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0);
        if (diff !== 0) {
            return diff;
        }
    }
    return 0;
}

/**
 * `LINUX` (this store's build flag) only means "this is the Electron
 * build" (CLAUDE.md's "Desktop client OS support"), not the actual host
 * OS — the Electron client also runs on Windows now, hence `isHostLinux()`
 * (`src/shared/utils/hostOs.js`). The Linux suffix matches upstream's own
 * `getAssetOfInterest`'s `.AppImage` logic (this file's untouched
 * upstream branch above) — `Dotnet/Update.cs`'s AppImage in-place-swap
 * path and `installForkUpdate`'s `restartVRCX` call below already work
 * unmodified regardless of which asset URL/hash they're given, since
 * `Update.Init(appImagePath)` is already wired up by `installVRCX()`
 * (src-electron/main.js) by the time this can ever run — this function
 * only had the wrong suffix to search for.
 *
 * @param {{ name: string; digest?: string; size: number; downloadUrl: string }[]} assets
 * @param {string} archValue
 * @returns {{ downloadUrl: string; hashString: string; size: number } | null}
 * @throws When a matching asset exists but `parseSha256Digest` rejects its digest
 */
export function getForkAssetOfInterest(assets, archValue) {
    const isRealLinux = isHostLinux();
    const suffix = isRealLinux ? `${archValue}.AppImage` : `win-${archValue}.exe`;
    const asset = assets.find((a) => a.name.endsWith(suffix));
    if (!asset) {
        return null;
    }
    return {
        downloadUrl: asset.downloadUrl,
        hashString: parseSha256Digest(asset.digest, asset.name),
        size: asset.size
    };
}

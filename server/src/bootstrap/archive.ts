/** The server's release asset, `VRCX-Headless-Server_<version>.tar.gz` (`.github/workflows/desktop-release.yaml`). */
export const SERVER_ARCHIVE_PREFIX = 'VRCX-Headless-Server_';

type Asset = { name?: string; state?: unknown; digest?: unknown; browser_download_url?: unknown };

/** The archive among a raw GitHub release's assets, or undefined. */
export function serverArchiveOf(release: Record<string, any>): Asset | undefined {
    const name = `${SERVER_ARCHIVE_PREFIX}${String(release.tag_name).replace(/^v/, '')}.tar.gz`;
    return (release.assets ?? []).find((asset: Asset) => asset?.name === name && asset.state === 'uploaded');
}

export const hasServerArchive = (release: Record<string, any>) => serverArchiveOf(release) !== undefined;
